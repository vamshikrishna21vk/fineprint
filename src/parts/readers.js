  async function readPdf(file) {
    if (!window.pdfjsLib) throw new Error('The PDF reader has not loaded yet. Wait a second and try again.');
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
    const pages = []; let chars = 0;
    for (let p = 1; p <= pdf.numPages; p++) {
      status(`Reading page ${p} of ${pdf.numPages}…`, '', true);
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const lines = []; let cur = null;
      for (const it of tc.items) {
        if (typeof it.str !== 'string') continue;
        const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || it.height || 10;
        if (!cur || Math.abs(cur.y - y) > h * 0.5) { cur = { y, h, text: '', end: x }; lines.push(cur); }
        if (cur.text && x - cur.end > h * 0.15 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' ';
        cur.text += it.str; cur.end = x + (it.width || 0);
        if (it.hasEOL) cur = null;
      }
      const ls = lines.filter(l => l.text.trim());
      if (p === 1 && ls.reduce((n, l) => n + l.text.trim().length, 0) < 40) getEngine().catch(() => {});
      const gaps = ls.slice(1).map((l, i) => Math.abs(ls[i].y - l.y)).filter(g => g > 0).sort((a, b) => a - b);
      const med = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 12;
      let out = '';
      ls.forEach((l, i) => { if (i && Math.abs(ls[i - 1].y - l.y) > med * 1.45) out += '\n'; out += l.text.trim() + '\n'; chars += l.text.length; });
      pages.push(out);
    }
    if (chars < 40 * pdf.numPages) return await ocrPdf(pdf);   // scanned: no text layer, so recognise the page images
    // Kannada PDFs made with old Nudi or Baraha fonts store letters as symbols such as "ªÀiÁ°PÀgÀ":
    // the text layer is unreadable, so read the page images instead
    const all = pages.join('\n'), legacy = (all.match(/[\u00A1-\u00FF]/g) || []).length;
    if (legacy > 0.06 * all.replace(/\s/g, '').length) { status('This PDF uses an old Kannada font. Reading the pages as images…', '', true); return await ocrPdf(pdf, true); }
    return { text: all, pages: pdf.numPages };
  }
  async function readDocx(file) {
    if (!window.JSZip) throw new Error('The Word reader did not load.');
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const f = zip.file('word/document.xml'); if (!f) throw new Error('This does not look like a Word .docx file.');
    const xml = new DOMParser().parseFromString(await f.async('string'), 'application/xml');
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    // numbering can live on the paragraph or on its style (e.g. "List Number")
    const styleNum = {};
    const sf = zip.file('word/styles.xml');
    if (sf) {
      const sx = new DOMParser().parseFromString(await sf.async('string'), 'application/xml');
      for (const st of sx.getElementsByTagNameNS(W, 'style')) {
        const np = st.getElementsByTagNameNS(W, 'numPr')[0];
        if (np) styleNum[st.getAttribute('w:styleId')] = np;
      }
    }
    const counters = {}; const paras = [];
    for (const p of xml.getElementsByTagNameNS(W, 'p')) {
      let t = '';
      const walk = n => { for (const c of n.childNodes) { if (c.namespaceURI === W && c.localName === 't') t += c.textContent; else if (c.namespaceURI === W && c.localName === 'tab') t += ' '; else if (c.namespaceURI === W && (c.localName === 'br' || c.localName === 'cr')) t += '\n'; else if (c.nodeType === 1 && c.localName !== 'p') walk(c); } };
      walk(p);
      if (!t.trim()) continue;
      const ps = p.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttribute('w:val');
      const np = p.getElementsByTagNameNS(W, 'numPr')[0] || (ps && styleNum[ps]);
      if (np && !/^\s*(\d+(\.\d+)*[.)]|\([a-z0-9]+\))/i.test(t)) {        // Word auto-numbering is not part of the text
        const id = np.getElementsByTagNameNS(W, 'numId')[0]?.getAttribute('w:val') || '0';
        const lvl = +(np.getElementsByTagNameNS(W, 'ilvl')[0]?.getAttribute('w:val') || 0);
        const key = id + ':' + lvl; counters[key] = (counters[key] || 0) + 1;
        if (lvl === 0) Object.keys(counters).forEach(k => { if (k.startsWith(id + ':') && k !== key) counters[k] = 0; });
        t = (lvl === 0 ? counters[key] + '. ' : '(' + String.fromCharCode(96 + Math.min(26, counters[key])) + ') ') + t;
      }
      paras.push(t.trim());
    }
    return { text: paras.join('\n\n'), pages: null };
  }

  /* ---------- OCR (text recognition) for scanned PDFs and photos ----------
     The Tesseract engine (tesseract.js-core, Apache-2.0) and the English language data ship with
     the site in the ocr/ folder, so nothing is downloaded from other websites.
     - Hosted site: runs in a background worker (ocr/ocr-worker.js); the page stays responsive.
     - Opened as a local file: browsers block workers there, so it runs on the page itself. */
  const OCR_DIR = 'ocr/';
  const abs = p => new URL(p, location.href).href;
  const SIMD = (() => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } })();
  const loaded = {};
  function loadScript(src) {
    if (loaded[src]) return loaded[src];
    loaded[src] = new Promise((res, rej) => {
      const sc = document.createElement('script'); sc.src = src; sc.async = true;
      sc.onload = () => res(); sc.onerror = () => { delete loaded[src]; rej(new Error('load')); };
      document.head.appendChild(sc);
    });
    return loaded[src];
  }
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  const STAGE_TEXT = { engine: 'Starting the text-recognition engine', language: 'Loading English language data', kannada: 'Loading Kannada language data' };

  function workerEngine() {
    return new Promise((resolve, reject) => {
      let w;
      try { w = new Worker(abs(OCR_DIR + 'ocr-worker.js')); } catch (e) { reject(e); return; }
      let seq = 0; const pending = new Map();
      const failAll = err => { pending.forEach(p => p.reject(err)); pending.clear(); };
      w.onmessage = e => {
        const m = e.data, p = pending.get(m.id); if (!p) return;
        if (m.stage) { if (p.onProgress) p.onProgress(m); return; }
        pending.delete(m.id); m.error ? p.reject(new Error(m.error)) : p.resolve(m);
      };
      w.onerror = ev => { if (ev && ev.preventDefault) ev.preventDefault(); failAll(new Error('worker')); reject(new Error('worker')); };
      const call = (msg, onProgress, transfer) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej, onProgress }); w.postMessage(Object.assign({ id }, msg), transfer || []); });
      const core = SIMD ? { core: abs(OCR_DIR + 'tesseract-core-simd-lstm.js'), wasm: abs(OCR_DIR + 'tesseract-core-simd-lstm.wasm') }
                        : { core: abs(OCR_DIR + 'tesseract-core-lstm.wasm.js'), wasm: null };
      call(Object.assign({ cmd: 'init', lang: abs(OCR_DIR + 'eng-data.js') }, core), m => { if (STAGE_TEXT[m.stage]) status(STAGE_TEXT[m.stage] + '…', '', true); })
        .then(() => resolve({ lang: 'eng', setLang(code) { if (this.lang === code) return Promise.resolve(); return call({ cmd: 'lang', code, kan: abs(OCR_DIR + 'kan-data.js') }, m => { if (STAGE_TEXT[m.stage]) status(STAGE_TEXT[m.stage] + '…', '', true); }).then(() => { this.lang = code; }); }, recognize: (png, onP) => call({ cmd: 'recognize', image: png }, onP, [png]), terminate: () => w.terminate() }),
              err => { w.terminate(); reject(err); });
    });
  }
  async function pageEngine() {
    status('Starting the text-recognition engine…', '', true);
    await loadScript(OCR_DIR + (SIMD ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'));
    const Mod = await window.TesseractCore({});
    status('Loading English language data…', '', true);
    await loadScript(OCR_DIR + 'eng-data.js');
    const gz = Uint8Array.from(atob(window.FP_ENG_GZ_B64), c => c.charCodeAt(0));
    const data = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    window.FP_ENG_GZ_B64 = null;
    Mod.FS.writeFile('./eng.traineddata', data);
    let api = new Mod.TessBaseAPI();
    if (api.Init(null, 'eng', 1) === -1) throw new Error('init');
    return {
      lang: 'eng',
      async setLang(code) {
        if (this.lang === code) return;
        if (/kan/.test(code) && !window.FP_KAN_LOADED) {
          status('Loading Kannada language data…', '', true);
          await loadScript(OCR_DIR + 'kan-data.js');
          const kz = Uint8Array.from(atob(window.FP_KAN_GZ_B64), c => c.charCodeAt(0));
          Mod.FS.writeFile('./kan.traineddata', new Uint8Array(await new Response(new Blob([kz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
          window.FP_KAN_GZ_B64 = null; window.FP_KAN_LOADED = true;
        }
        api.End(); api = new Mod.TessBaseAPI();
        if (api.Init(null, code, 1) === -1) throw new Error('init');
        this.lang = code;
      },
      recognize: async png => {
        await new Promise(r => setTimeout(r, 40));            // let the progress message paint first
        Mod.FS.writeFile('/input', new Uint8Array(png));
        api.SetVariable('tessedit_pageseg_mode', '3');
        if (api.SetImageFile(1, 0) === 1) throw new Error('image');
        api.Recognize(null);
        const r = { text: api.GetUTF8Text(), conf: api.MeanTextConf() };
        api.Clear();
        return r;
      }
    };
  }
  let enginePromise = null;
  function getEngine() {
    if (enginePromise) return enginePromise;
    enginePromise = (async () => {
      if (location.protocol !== 'file:' && typeof Worker !== 'undefined') {
        try { return await withTimeout(workerEngine(), 25000); } catch (e) { /* try on the page instead */ }
      }
      try { return await withTimeout(pageEngine(), 25000); }
      catch (e) { throw new Error('Text recognition could not start in this browser. Use the latest Chrome, Edge or Firefox, or copy the text from your scan with Google Lens and paste it here.'); }
    })();
    enginePromise.catch(() => { enginePromise = null; });
    return enginePromise;
  }
  function prewarmOcr() { /* the engine is loaded only when a scan is uploaded */ }
  const canvasPng = cv => new Promise((res, rej) => cv.toBlob(b => b ? b.arrayBuffer().then(res, rej) : rej(new Error('image')), 'image/png'));
  // 'auto' reads page 1 in English and switches to Kannada + English when that reads as noise
  const ocrLangPref = () => { const el = document.getElementById('ocrLang'); return el ? el.value : 'auto'; };
  const looksUnread = r => { const t = (r.text || '').replace(/\s+/g, ''); if (t.length < 40) return true; const latin = (t.match(/[A-Za-z0-9]/g) || []).length; return r.conf < 62 || latin / t.length < 0.55; };
  async function ocrSmart(canvas, label, first) {
    const engine = await getEngine(), pref = ocrLangPref();
    const want = pref === 'kan' ? 'kan+eng' : pref === 'eng' ? 'eng' : engine.lang;
    await engine.setLang(want);
    let r = await ocrCanvas(canvas, label);
    if (first && pref === 'auto' && engine.lang === 'eng' && looksUnread(r)) {
      status('This looks like Kannada. Reading it again in Kannada and English…', '', true);
      await engine.setLang('kan+eng');
      const k = await ocrCanvas(canvas, label + ' (Kannada)');
      if (k.conf >= r.conf - 5) r = k; else await engine.setLang('eng');
    }
    return r;
  }
  async function ocrCanvas(canvas, label) {
    const engine = await getEngine();
    status(label + '…', '', true);
    const png = await canvasPng(canvas);
    const r = await withTimeout(engine.recognize(png, m => { if (m.stage === 'recognizing') status(`${label} · ${Math.round(m.progress * 100)}%`, '', true); }), 120000)
      .catch(e => { throw new Error(e.message === 'timeout' ? 'Recognising this page took too long. Try a clearer scan, or paste the text.' : 'Text recognition failed on this page. Try a clearer scan, or paste the text.'); });
    return { text: r.text || '', conf: r.conf || 0 };
  }
  async function renderPage(page) {
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, Math.max(1, 2000 / Math.max(base.width, base.height)));   // ~2000 px: sharp enough, quick to read
    const vp = page.getViewport({ scale });
    const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return cv;
  }
  async function ocrPdf(pdf, kannada) {
    if (kannada) { const el = document.getElementById('ocrLang'); if (el && el.value === 'auto') el.value = 'kan'; }
    const n = Math.min(pdf.numPages, 40), out = []; let conf = 0;
    getEngine().catch(() => {});                               // start the engine while the first page renders
    for (let p = 1; p <= n; p++) {
      status(`Scanned document: preparing page ${p} of ${n}…`, '', true);
      const cv = await renderPage(await pdf.getPage(p));
      const r = await ocrSmart(cv, `Reading page ${p} of ${n}`, p === 1);
      out.push(r.text); conf += r.conf;
    }
    return { text: out.join('\n\n'), pages: pdf.numPages, ocr: true, confidence: conf / n };
  }
  async function readImage(file) {
    getEngine().catch(() => {});
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error('This image could not be opened. Try a JPG or PNG photo.'); }
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.filter = 'grayscale(1) contrast(1.2)'; ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const r = await ocrSmart(cv, 'Reading the photo', true);
    return { text: r.text, pages: null, ocr: true, confidence: r.conf };
  }
