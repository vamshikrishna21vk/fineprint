(function () {
  'use strict';
  /* ============================================================
     helpers
     ============================================================ */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const val = id => { const v = parseFloat($(id).value); return isFinite(v) ? v : null; };
  const icon = (id, extra) => `<svg class="icon"${extra ? ' ' + extra : ''}><use href="#i-${id}"/></svg>`;
  const inFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
  const store = {
    get(k, d) { try { const v = localStorage.getItem('fineprint:' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('fineprint:' + k, JSON.stringify(v)); } catch (e) {} }
  };
  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
  }
  async function copyText(text, fallbackEl) {
    try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); if (fallbackEl) fallbackEl.innerHTML = ''; }
    catch (e) {
      if (fallbackEl) { fallbackEl.innerHTML = `<textarea class="copybox" readonly>${esc(text)}</textarea>`; fallbackEl.querySelector('textarea').select(); toast('Select the text and copy it'); }
    }
  }
  // Downloads: inside the Claude viewer use its downloads capability; on a normal website use a file link.
  let dlCap = null;
  try { if (window.claude && typeof window.claude.use === 'function') window.claude.use('downloads').then(d => { dlCap = d; }).catch(() => {}); } catch (e) {}
  async function downloadText(name, text) {
    if (dlCap) { try { await dlCap.save({ filename: name, data: text }); return; } catch (e) { toast('Download was cancelled.'); return; } }
    if (inFrame && window.claude) { copyText(text); toast('Downloads are not available here, so the corrections were copied instead.'); return; }
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000); toast('Download started');
    } catch (e) { toast('Download is not available here.'); }
  }
  async function download(name, html) {
    const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(name)}</title>
      <style>body{font-family:"Times New Roman",serif;font-size:12pt;line-height:1.5} h1{font-size:15pt;text-align:center;letter-spacing:1px} h2{font-size:13pt;margin-top:18pt} p{margin:0 0 8pt} td{padding:4pt 8pt;vertical-align:top} .r{border:1px solid #999;padding:10pt;margin-bottom:12pt}</style></head><body>${html}</body></html>`;
    const safeName = name.replace(/[\\/:*?"<>|]+/g, ' ').trim();
    if (dlCap) {
      try { await dlCap.save({ filename: safeName, data: '\ufeff' + doc }); return; }
      catch (e) { toast('Download was cancelled.'); return; }
    }
    if (inFrame && window.claude) { toast('Downloads are not available in this preview. Use Copy instead.'); return; }
    try {
      const url = URL.createObjectURL(new Blob(['\ufeff', doc], { type: 'application/msword' }));
      const a = document.createElement('a'); a.href = url; a.download = safeName; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('Download started');
    } catch (e) { toast('Download is not available here. Use Copy instead.'); }
  }
  function printPage() {
    try { window.print(); } catch (e) { toast('Printing is blocked in this preview. Download the file and print it.'); }
    if (inFrame) setTimeout(() => toast('If the print window did not open, download the file and print it.'), 400);
  }
  function words(n) {
    n = Math.round(n); if (!n) return 'Zero';
    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const two = x => x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : '');
    const three = x => (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : '');
    const p = [], cr = Math.floor(n / 1e7), l = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1e3) % 100, r = n % 1000;
    if (cr) p.push(three(cr) + ' Crore'); if (l) p.push(two(l) + ' Lakh'); if (th) p.push(two(th) + ' Thousand'); if (r) p.push(three(r));
    return p.join(' ');
  }
  const ordinal = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
  const today = new Date();
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const ym = d => ymd(d).slice(0, 7);
  const longDate = d => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  $('#yr').textContent = today.getFullYear();

  /* ============================================================
     routing
     ============================================================ */
  const ROUTES = ['home', 'check', 'landcheck', 'land', 'create', 'register', 'calculators', 'checklists', 'help', 'privacy'];
  const onShow = { land: () => renderLand() };
  function route() {
    let r = location.hash.slice(1) || 'home';
    if (!ROUTES.includes(r)) r = 'home';
    ROUTES.forEach(x => { const el = $('#page-' + x); el.hidden = x !== r; el.classList.remove('enter'); });
    const pg = $('#page-' + r); void pg.offsetWidth; pg.classList.add('enter');
    $$('#nav a').forEach(a => { if (a.getAttribute('href') === '#' + r) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.title = $('#page-' + r).dataset.title;
    closeMenu();
    window.scrollTo(0, 0);
    if (onShow[r]) onShow[r]();
  }
  window.addEventListener('hashchange', route);
  const menuBtn = $('#menuBtn'), nav = $('#nav');
  function closeMenu() { nav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }
  menuBtn.addEventListener('click', () => { const o = !nav.classList.contains('open'); nav.classList.toggle('open', o); menuBtn.setAttribute('aria-expanded', String(o)); });
  function go(r) { if (location.hash === '#' + r) route(); else location.hash = r; }

  /* ============================================================
     model
     ============================================================ */
  // Corrections people make on this device teach the model (saved only in this browser)
  const BASE_ROWS = FP.parseDataset(FP_DATA.dataset);
  const TEACH_KEY = 'fineprint.corrections.v1';
  let taught = [];
  try { taught = JSON.parse(localStorage.getItem(TEACH_KEY) || '[]'); if (!Array.isArray(taught)) taught = []; } catch (e) { taught = []; }
  const saveTaught = () => { try { localStorage.setItem(TEACH_KEY, JSON.stringify(taught)); } catch (e) {} };
  const teachKey = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // Start with the quick Naive Bayes model; the stronger logistic-regression weights (trained ahead of time
  // on the same clauses) load in the background and take over as soon as they arrive.
  const taughtRows = () => taught.map(t => ({ category: t.category, risk: t.risk, text: t.text }));
  let model = FP.train(BASE_ROWS.concat(taughtRows()), null, { lr: false });
  function retrain() {
    model = FP.train(BASE_ROWS.concat(taughtRows()), self.FP_LR || null, { lr: !!self.FP_LR });
    if (self.FP_LR) taughtRows().forEach(r => FP.learnCorrection(model, r));
  }
  (function loadStrongModel() {
    const s = document.createElement('script'); s.src = 'model/lr-weights.js'; s.async = true;
    s.onload = () => { if (!self.FP_LR) return; try { retrain(); document.documentElement.dataset.model = 'lr';
      if (typeof window.__fpRecheck === 'function') window.__fpRecheck(); } catch (e) { console.warn('Model load failed; staying on the basic model', e); } };
    s.onerror = () => console.warn('Could not load model/lr-weights.js; using the basic model');
    document.head.appendChild(s);
  })();
  // an exact clause you corrected keeps your answer; similar clauses learn from it through the model
  function applyTaught(R) {
    if (!taught.length) return;
    const map = new Map(taught.map(t => [teachKey(t.text), t]));
    R.clauses.forEach(c => {
      const t = map.get(teachKey(c.text)); if (!t || c.intro) return;
      c.category = t.category; c.risk.level = t.risk; c.risk.score = { low: 0.1, medium: 0.32, high: 0.6 }[t.risk]; c.taught = true;
    });
    const sc = R.clauses.filter(c => !c.intro);
    R.counts = { high: 0, medium: 0, low: 0 }; sc.forEach(c => R.counts[c.risk.level]++);
    const top = sc.map(c => c.risk.score).sort((a, b) => b - a).slice(0, 5), avg = top.reduce((a, b) => a + b, 0) / Math.max(1, top.length);
    R.docScore = Math.round(100 * (0.6 * avg + 0.4 * (R.counts.high / Math.max(1, sc.length))));
    R.verdict = (R.docScore >= 55 || R.counts.high >= 4) ? { level: 'high', text: 'Do not sign this as it is' } : (R.docScore >= 35 || R.counts.high >= 1) ? { level: 'medium', text: 'Negotiate a few clauses first' } : { level: 'low', text: 'Looks broadly fair' };
  }
  const CAT = FP.CATEGORIES;
  const RISK = { high: 'High risk', medium: 'Review', low: 'OK' };
  const RISK_ICON = { high: 'x-circle', medium: 'alert', low: 'ok-circle' };

  /* ============================================================
     CHECK: reading files
     ============================================================ */
  const status = (msg, cls, busy) => { const el = $('#status'); el.className = 'status ' + (cls || ''); el.innerHTML = (busy ? '<span class="spin"></span>' : '') + esc(msg); };
/*__READERS__*/
  async function handleFile(file) {
    if (!file) return;
    if (location.hash !== '#check') go('check');
    showEmpty();
    const name = file.name, lower = name.toLowerCase();
    status(`Opening ${name}…`, '', true);
    try {
      let res;
      if (lower.endsWith('.pdf') || file.type === 'application/pdf') res = await readPdf(file);
      else if (lower.endsWith('.docx')) res = await readDocx(file);
      else if (/\.(txt|md|text)$/.test(lower) || (file.type || '').startsWith('text/')) res = { text: await file.text(), pages: null };
      else if (lower.endsWith('.doc')) throw new Error('Older .doc files cannot be read. Open the file in Word and save it as .docx or PDF.');
      else if ((file.type || '').startsWith('image/') || /\.(jpe?g|png|webp|bmp|gif)$/.test(lower)) res = await readImage(file);
      else throw new Error('This file type is not supported. Upload a PDF, Word (.docx), text file or a photo.');
      if (res.text.trim().split(/\s+/).length < 12) throw new Error(res.ocr ? 'Very little text could be recognised. Use a sharper, well-lit scan or photo, with the page flat and filling the frame.' : 'Very little text was found in this file.');
      const meta = [res.pages ? `${res.pages} page${res.pages > 1 ? 's' : ''}` : null, res.ocr ? 'scanned, text recognised' : null].filter(Boolean).join(' · ');
      runCheck(res.text, name, meta || null);
      if (res.ocr) { const ep = $('.edit-panel'); if (ep) ep.open = true; toast(res.confidence && res.confidence < 70 ? 'Scan quality is low. Check the recognised text below the clauses.' : 'Text recognised from the scan. You can correct it below the clauses.'); }
      status('');
    } catch (err) { status(err.message || String(err), 'err'); }
  }
  $('#fileIn').addEventListener('change', e => { handleFile(e.target.files[0]); e.target.value = ''; });
  $('#analyseBtn').addEventListener('click', () => {
    const t = $('#pasteText').value.trim();
    if (t.split(/\s+/).length < 12) { status('Paste the full document text to check it.', 'err'); $('#pasteText').focus(); return; }
    runCheck(t, 'Pasted text', null);
  });
  const drop = $('#drop'), overlay = $('#overlay'); let depth = 0;
  window.addEventListener('dragenter', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { depth++; overlay.classList.add('on'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) overlay.classList.remove('on'); });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { e.preventDefault(); depth = 0; overlay.classList.remove('on'); drop.classList.remove('over'); if (location.hash === '#landcheck') { const fs = [...(e.dataTransfer?.files || [])]; $('#lcDrop').classList.remove('over'); if (fs.length) window.__fpLandCheck.files(fs); return; } const f = e.dataTransfer?.files?.[0]; if (f) handleFile(f); });
  drop.addEventListener('dragover', () => drop.classList.add('over'));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));

  /* ============================================================
     CHECK: report
     ============================================================ */
  let A = null, srcName = '', srcMeta = '', filter = 'all', textView = 'both';
  function showEmpty() { $('#checkEmpty').hidden = false; $('#checkReport').hidden = true; $('#checkHead').hidden = false; }
  function runCheck(text, name, meta, live) {
    A = FP.analyse(text, model); A.source = text; applyTaught(A);
    srcName = name; srcMeta = meta || '';
    const n = A.clauses.filter(c => !c.intro).length;
    if (n < 2 && A.mode === 'contract') { status('Could not find separate clauses in this text. Check that it is the full document.', 'err'); return; }
    $('#checkEmpty').hidden = true; $('#checkReport').hidden = false; $('#checkHead').hidden = true;
    $('#repName').textContent = name;
    $('#repMeta').textContent = [isRec() ? A.record.label : A.docType.label, srcMeta, A.mode === 'contract' || A.mode === 'deed' ? `${n} clauses` : ''].filter(Boolean).join(' · ');
    if (!live) { $('#editText').value = text; filter = 'all'; syncFilter(); resetChat(); window.scrollTo(0, 0); }
    setStepLabels(); renderSummary(); renderGlance(); renderLaw(); renderTerms(); renderFix(); renderDuties(); renderMissing(); renderNext(); renderClauses();
  }
  window.__fpRecheck = () => { if (A && A.source) runCheck(A.source, srcName, srcMeta, true); };
  $('#btnNew').addEventListener('click', () => { A = null; $('#pasteText').value = ''; status(''); showEmpty(); window.scrollTo(0, 0); });
  let editTimer;
  $('#editText').addEventListener('input', () => { clearTimeout(editTimer); editTimer = setTimeout(() => { const t = $('#editText').value; if (t.trim().split(/\s+/).length >= 12) runCheck(t, srcName, srcMeta, true); }, 400); });

  const scored = () => A.clauses.filter(c => !c.intro);
  const clauseName = c => (c.num ? 'Clause ' + c.num : 'Clause') + (c.heading ? ': ' + c.heading : '');
  /* ---------- any document: land records, deeds, notices, court papers ---------- */
  const isRec = () => !!(A && A.mode && A.mode !== 'contract');
  const LEVEL_WORD = { high: 'Serious', warn: 'Check', info: 'Good to know', good: 'Good sign' };
  const LEVEL_CLS = { high: 'high', warn: 'medium', info: 'info', good: 'good' };
  const FIELD_NOTE = {
    'Survey number': 'The government number of this piece of land. Use it on Bhoomi to see the official record.',
    'Hissa number': 'The part (sub-division) of the survey number.',
    'Kharab (unusable) area': 'Part of the land that cannot be farmed (paths, rocks, tanks). It is not counted as usable land.',
    'Total extent': 'The size of the land. 1 acre = 40 guntas, and 1 gunta is about 1,089 sq ft.',
    'Mutation entries (MR)': 'Each MR number is an official entry that changed the owner name. Check them on Bhoomi to see how the owner got the land.',
    'Property ID': 'The unique number of this property in the city or panchayat records.',
    'SAS tax ID': 'Your Bengaluru property tax number. Use it to download the e-Khata.',
    'Price (consideration)': 'The price written in the deed. Stamp duty is paid on this price or the government guidance value, whichever is higher.',
    'Period searched': 'The years this EC checked. Transactions outside these years are not shown.',
    'Transactions found': 'Every registered deal on the property in this period. Each one should match the title documents.',
    'Next court date': 'The day you or your lawyer must be in court.',
    'Reply by (about)': 'Count the days from the date you received the notice, not the date printed on it.',
    'Case number': 'Use this on eCourts to see the case status and orders.',
    'CNR number': 'A unique number that finds this case on eCourts directly.',
    'Registration number': 'The number given when the deed was registered. Use it to get a certified copy from Kaveri.'
  };
  function textProof(at, len, title, note) {
    const t = A.source, a = Math.max(0, at - 220), b = Math.min(t.length, at + len + 220);
    return `<span class="proof-k">From your document</span><h2 id="proofTitle">${esc(title)}</h2>
      <blockquote class="proof-quote text-ctx">${esc((a > 0 ? '…' : '') + t.slice(a, at))}<mark>${esc(t.slice(at, at + len))}</mark>${esc(t.slice(at + len, b) + (b < t.length ? '…' : ''))}</blockquote>
      ${note ? `<div class="plain"><span class="label">What this means</span>${esc(note)}</div>` : ''}
      <p class="small muted proof-note">The highlighted words are exactly where FinePrint read this. It is a guide, not legal advice.</p>`;
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-tproof],[data-copy]'); if (!t) return;
    if (t.hasAttribute('data-copy')) { copyText(t.dataset.copy); toast('Copied. Paste it on the official site.'); return; }
    if (!A) return;
    const k = t.dataset.tproof, i = +k.slice(1), item = k[0] === 'f' ? A.record.fields[i] : A.record.flags[i];
    if (item && item.at != null) openProof(textProof(item.at, item.len || 1, item.k ? `${item.k}: ${item.v}` : item.title, item.k ? FIELD_NOTE[item.k] || null : item.text + (item.law ? ' (' + item.law + ')' : '')));
  });
  function setStepLabels() {
    const rec = isRec(), lab = rec ? ['What it is', 'What to check', 'Ask', 'Next steps', 'Full text'] : ['What it says', 'Watch out', 'Ask and get advice', 'Next steps', 'Full details'];
    ['s1', 's2', 's3', 'sN', 's4'].forEach((id, i) => { const a = $(`#steps [data-step="${id}"] .st`); if (a) a.textContent = lab[i]; });
    $('#s1h').textContent = rec ? 'What this document is' : 'What this agreement says';
    $('#s2h').textContent = rec ? 'What to check' : 'Watch out';
    const sum = $('#s4 summary b'); if (sum) sum.textContent = rec && A.mode !== 'deed' ? 'Full text' : 'Full details';
  }
  function renderRecordSummary() {
    const F = A.record.flags, h = F.filter(f => f.level === 'high').length, w = F.filter(f => f.level === 'warn').length, g = F.filter(f => f.level === 'good').length;
    const lvl = h ? 'high' : w ? 'medium' : 'low';
    $('#summary').innerHTML = `<div class="verdict">
        <span class="badge ${lvl}">${icon(RISK_ICON[lvl])}${h ? 'Serious points found' : w ? 'A few things to check' : 'Looks in order'}</span>
        <h2>${esc(A.record.label)}</h2><p>${esc(h ? `${h} serious point${h > 1 ? 's' : ''} to check before you rely on this document. See step 2.` : w ? 'Nothing serious, but check the points in step 2.' : 'Nothing worrying found. Still follow the next steps.')}</p></div>
      <div class="stats"><div class="stat high"><span class="n">${h}</span><span class="l">Serious</span></div><div class="stat medium"><span class="n">${w}</span><span class="l">To check</span></div><div class="stat low"><span class="n">${g}</span><span class="l">Good signs</span></div></div>`;
  }
  function renderRecordFix() {
    const FL = A.record.flags, order = { high: 0, warn: 1, info: 2, good: 3 };
    const list = FL.map((f, i) => ({ f, i })).sort((a, b) => order[a.f.level] - order[b.f.level]);
    let clauseHtml = '';
    if (A.mode === 'deed' && importantList().length) { renderFixContract(); clauseHtml = `<h3 class="sub">Also in the clauses</h3>` + $('#fixCard').innerHTML; }
    $('#s2n').textContent = String(FL.filter(f => f.level === 'high' || f.level === 'warn').length + (A.mode === 'deed' ? importantList().length : 0) || '');
    $('#fixCard').innerHTML = (list.length ? `<ol class="clean fix2">${list.map(({ f, i }, n) => `<li class="fx ${LEVEL_CLS[f.level]}">
        <div class="fx-top"><span class="fx-n">${n + 1}</span><div><h3>${esc(f.title)}</h3></div><span class="badge ${LEVEL_CLS[f.level]}">${LEVEL_WORD[f.level]}</span></div>
        <p class="fx-text">${esc(f.text)}</p>
        ${f.law ? `<p class="ans-law">${icon('landmark')}<span>${esc(f.law)}</span></p>` : ''}
        ${f.at != null ? `<div class="fx-foot">${proofBtn(`data-tproof="g${i}"`, 'Show where it says this')}</div>` : ''}</li>`).join('')}</ol>`
      : `<div class="all-good">${icon('ok-circle')}<p><b>Nothing worrying found.</b> Still follow the next steps before you rely on this document.</p></div>`) + clauseHtml;
  }
  function recordValues() {
    const v = Object.assign({}, landSaved());
    const f = k => (A && A.record ? (A.record.fields.find(x => x.k === k) || {}).v : null);
    if (A && A.record) { ['District', 'Taluk', 'Hobli', 'Village', 'Survey number', 'Hissa number', 'SAS tax ID', 'Case number', 'CNR number', 'Registration number'].forEach(k => { if (f(k)) v[k] = f(k); }); }
    return v;
  }
  function yoursFor(id, v) {
    const pick = keys => keys.filter(k => v[k]).map(k => `${k}: ${v[k]}`).join(' · ');
    if (['bhoomi', 'mutation', 'irtc', 'mojini', 'eswathu'].includes(id)) return pick(['District', 'Taluk', 'Hobli', 'Village', 'Survey number', 'Hissa number']);
    if (id === 'kaveri') return pick(['District', 'Taluk', 'Village', 'Survey number', 'SAS tax ID', 'Registration number']);
    if (id === 'eaasthi' || id === 'bbmptax') return pick(['SAS tax ID']);
    if (id === 'ecourts') return pick(['District', 'Case number', 'CNR number']);
    return '';
  }
  function portalCard(p, v) {
    const have = v ? yoursFor(p.id, v) : '';
    return `<div class="portal"><h4>${esc(p.name)}</h4><p class="pg">${esc(p.gives)}</p>
      <div class="pk">You will need</div><ul>${p.needs.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
      ${have ? `<div class="yours"><b>Your details:</b> ${esc(have)}</div>` : ''}
      <div class="pk">How</div><ol>${p.how.map(h => `<li>${esc(h)}</li>`).join('')}</ol>
      ${p.note ? `<p class="pnote">${esc(p.note)}</p>` : ''}
      <div class="pfoot">${p.url ? `<a class="btn btn-primary btn-sm" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Open official site</a>` : ''}${have ? `<button type="button" class="btn btn-ghost btn-sm" data-copy="${esc(have)}">${icon('copy')}Copy my details</button>` : ''}<span class="pnote">${esc(p.cost || '')}</span></div></div>`;
  }
  function renderNext() {
    const R0 = A.record, v = recordValues();
    $('#nextCard').innerHTML = `${R0.steps && R0.steps.length ? `<h3 class="sub">What to do now</h3><ol class="next-steps">${R0.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${R0.portals.length ? `<h3 class="sub">Official sources</h3><div class="portals">${R0.portals.map(p => portalCard(p, v)).join('')}</div>` : ''}
      <p class="small muted" style="margin-top:14px">Downloaded a record from one of these sites? Upload it here and FinePrint will explain it. For more land records, open <a href="#land">Land records</a>.</p>`;
  }
  const RECORD_NEEDS = {
    rtc: [['Who owns this land?', /owner/i], ['Is there a loan on it?', /loan|bank|liabil/i], ['Can I build a house here?', /farm land|conversion|convert/i], ['How big is the land?', /extent|kharab/i], ['Is there a dispute or government claim?', /court|dispute|government|granted/i], ['Is the owner name up to date?', /mutation|\bMR\b|pending/i]],
    ec: [['Is there a loan on this property?', /loan|mortgage|release/i], ['Has anyone agreed to buy it?', /agreement/i], ['Is this EC enough?', /years|period/i], ['What deals are listed?', /transactions?/i]],
    khata: [['Whose name is it in?', /owner/i], ['Is it A-Khata or B-Khata?', /\b[ab]-khata/i], ['Is any tax due?', /tax/i], ['Is it final?', /draft|final/i]],
    mutation: [['Has the owner name changed?', /status|complete|approved|pending/i], ['Why was it changed?', /reason/i]],
    conversion: [['What can I build here?', /use/i], ['Are there conditions?', /condition|time limit/i]],
    saledeed: [['What was the price?', /price/i], ['Was money paid in cash?', /cash/i], ['Are the boundaries clear?', /boundar/i], ['How did the seller own it?', /seller got|how the seller/i], ['Did I get possession?', /possession/i]],
    giftdeed: [['Is the gift complete?', /accept/i], ['Can it be cancelled?', /cancel|condition/i]],
    partition: [['Who gets which share?', /schedule/i], ['Are daughters included?', /daughter/i]],
    poa: [['What can the agent do?', /power|agent|sell/i], ['Can it be cancelled?', /cancel/i]],
    will: [['Who gets the property?', /receive|leaves/i], ['Is it valid?', /witness|sound mind/i], ['Who is the executor?', /executor/i]],
    affidavit: [['Who is swearing?', /deponent|swearing/i], ['Is it notarised?', /notary/i]],
    notice: [['What do they want?', /amount|on behalf|cheque/i], ['How long do I have?', /time given|reply|respond/i], ['Is this about a cheque?', /cheque/i]],
    court: [['When must I go to court?', /court date|be in court/i], ['Who filed the case?', /filed by|against/i], ['Is there a stay order?', /stay|injunction/i], ['Do I have to file anything?', /written/i]]
  };
  function recordAnswer(re) {
    const R0 = A.record;
    const fs = R0.fields.map((f, i) => ({ f, i })).filter(x => re.test(x.f.k + ' ' + x.f.v));
    const gs = R0.flags.map((g, i) => ({ g, i })).filter(x => re.test(x.g.title + ' ' + x.g.text));
    if (!fs.length && !gs.length) return null;
    const lv = gs.some(x => x.g.level === 'high') ? 'high' : gs.some(x => x.g.level === 'warn') ? 'medium' : gs.some(x => x.g.level === 'good') ? 'low' : 'info';
    const head = { high: ['x-circle', 'Careful. This needs checking.'], medium: ['alert', 'Check this.'], low: ['ok-circle', 'Good sign.'], info: ['file', 'Here is what the document says.'] }[lv];
    let h = `<p class="ans-v ${lv === 'info' ? 'low' : lv}">${icon(head[0])}<b>${head[1]}</b></p>`;
    if (fs.length) h += `<p class="ans-k">What the document says</p>${fs.map(({ f, i }) => `<p><b>${esc(f.k)}:</b> ${esc(rupee(f.v))} ${f.at != null ? proofBtn(`data-tproof="f${i}"`, 'Proof') : ''}</p>`).join('')}`;
    if (gs.length) h += gs.map(({ g, i }) => `<p class="ans-k">${esc(LEVEL_WORD[g.level])}</p><p><b>${esc(g.title)}.</b> ${esc(g.text)} ${g.at != null ? proofBtn(`data-tproof="g${i}"`, 'Proof') : ''}</p>${g.law ? `<p class="ans-law">${icon('landmark')}<span>${esc(g.law)}</span></p>` : ''}`).join('');
    return h;
  }
  function recordFallback() {
    const P = A.record.portals.filter(p => p.url).slice(0, 2);
    return `<p class="ans-v none">${icon('alert')}<b>The document does not say this clearly.</b></p><p class="ans-k">What you should do</p><p>${P.length ? `Check the official record: ${P.map(p => `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.name)}</a>`).join(' or ')}. ` : ''}For a big decision, ask a lawyer to check it.</p>`;
  }
  function recordAsk(label) {
    const q = label.toLowerCase(), R0 = A.record;
    if (/what is (this|it)|what kind|which document/.test(q)) return `<p>${esc(R0.what)}</p><p>${esc(A.overview)}</p>`;
    if (/what should i check|what to check|problems?|risks?|should i (sign|rely|buy)/.test(q)) {
      const top = R0.flags.filter(f => f.level === 'high' || f.level === 'warn');
      return top.length ? `<p>Check these first:</p><ul class="ans-list">${top.map(f => `<li><b>${esc(f.title)}.</b> ${esc(f.text)} ${f.at != null ? proofBtn(`data-tproof="g${R0.flags.indexOf(f)}"`, 'Proof') : ''}</li>`).join('')}</ul>` : `<p>Nothing serious was found. Follow the next steps before you rely on it.</p>`;
    }
    if (/next|what do i do|what now|where.*(get|download)|official/.test(q)) return `<p>What to do now:</p><ol class="ans-list">${R0.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><p class="small muted">Official links are in step 4.</p>`;
    const words = (q.match(/[a-z]{4,}/g) || []).filter(w => !/^(what|when|where|which|this|that|there|have|does|with|about|from|will|they|their|should|could|would|land|property|document)$/.test(w));
    if (!words.length) return null;
    return recordAnswer(new RegExp('\\b(?:' + words.map(w => w.slice(0, Math.max(4, w.length - 2))).join('|') + ')', 'i'));
  }

  /* ---------- Land records hub ---------- */
  const KA_DISTRICTS = ['Bagalkote', 'Ballari', 'Belagavi', 'Bengaluru Rural', 'Bengaluru South (Ramanagara)', 'Bengaluru Urban', 'Bidar', 'Chamarajanagar', 'Chikkaballapura', 'Chikkamagaluru', 'Chitradurga', 'Dakshina Kannada', 'Davanagere', 'Dharwad', 'Gadag', 'Hassan', 'Haveri', 'Kalaburagi', 'Kodagu', 'Kolar', 'Koppal', 'Mandya', 'Mysuru', 'Raichur', 'Shivamogga', 'Tumakuru', 'Udupi', 'Uttara Kannada', 'Vijayanagara', 'Vijayapura', 'Yadgir'];
  const LAND_KEY = 'fineprint.land.v1', DD_KEY = 'fineprint.dd.v1';
  const LAND_FIELDS = [['ld-district', 'District'], ['ld-taluk', 'Taluk'], ['ld-hobli', 'Hobli'], ['ld-village', 'Village'], ['ld-survey', 'Survey number'], ['ld-hissa', 'Hissa number'], ['ld-sas', 'SAS tax ID'], ['ld-area', 'area']];
  function landSaved() { try { return JSON.parse(localStorage.getItem(LAND_KEY) || '{}') || {}; } catch (e) { return {}; } }
  const GOALS = [
    { id: 'owner', t: 'Who owns this land?', s: 'RTC / Pahani', portals: () => ['bhoomi', 'irtc'], intro: 'The RTC shows the owners, size, type of land, crops and any loans. View it free on Bhoomi; buy a signed copy on i-RTC when a bank or court needs it.' },
    { id: 'loan', t: 'Is there a loan or claim on it?', s: 'Encumbrance certificate', portals: () => ['kaveri'], intro: 'The EC lists every registered sale, mortgage and agreement to sell. Ask for 30 years: online from 2004, earlier years at the Sub-Registrar office.' },
    { id: 'mutation', t: 'Has the owner name changed?', s: 'Mutation status', portals: () => ['mutation', 'bhoomi'], intro: 'After a sale, gift or inheritance, the land record is updated by mutation. Check whether it is approved or still pending.' },
    { id: 'khata', t: 'Khata for a house or site', s: 'e-Khata, Form 9, Form 3', portals: a => a === 'blr' ? ['eaasthi', 'bbmptax'] : a === 'town' ? ['eaasthiTown'] : a === 'village' ? ['eswathu'] : ['eaasthi', 'eaasthiTown', 'eswathu'], intro: 'The Khata shows the property is assessed for tax in the owner\'s name. Banks, building plans and registration need it. Which site you use depends on where the property is.' },
    { id: 'where', t: 'Which survey number is this land?', s: 'Dishaank app', portals: () => ['dishaank', 'bhoomi'], intro: 'Stand on the land with the Dishaank app to get its survey number, then open the RTC on Bhoomi.' },
    { id: 'sketch', t: 'Survey sketch or dividing land', s: 'Mojini', portals: () => ['mojini'], intro: 'Get the official sketch of a survey number, or the 11E sketch needed before selling part of it.' },
    { id: 'value', t: 'Government value for stamp duty', s: 'Guidance value', portals: () => ['kaveri'], intro: 'Stamp duty is paid on the guidance value or the price, whichever is higher. Look up the guidance value on Kaveri, then use the stamp duty calculator.', more: '<a class="btn btn-secondary btn-sm" href="#calculators">Open stamp duty calculator</a>' },
    { id: 'deed', t: 'Copy of a registered deed', s: 'Certified copy', portals: () => ['kaveri'], intro: 'Get a certified copy of a sale deed, gift deed, partition deed or other registered document.' },
    { id: 'builder', t: 'Is the builder\'s project approved?', s: 'RERA', portals: () => ['rera'], intro: 'Most apartment and plotted projects must be registered with RERA Karnataka. Check the registration, approvals and promised completion date.' },
    { id: 'case', t: 'Is there a court case on it?', s: 'Land check + eCourts', portals: () => ['ecourts', 'legalaid'], intro: 'Upload the land papers on "Can I buy this land?": FinePrint finds cases written in them and guides the eCourts, High Court and revenue court searches.', more: '<a class="btn btn-secondary btn-sm" href="#landcheck">Open "Can I buy this land?"</a>' }
  ];
  const DD = [
    ['RTC in the seller\'s name, current and old years', 'Bhoomi', 'bhoomi'], ['Mutation history showing how the seller got the land', 'Bhoomi', 'mutation'], ['Encumbrance certificate for 30 years', 'Kaveri, plus the Sub-Registrar office before 2004', 'kaveri'],
    ['Certified copies of the earlier title deeds', 'Kaveri', 'kaveri'], ['Survey sketch matches the land on the ground', 'Mojini and Dishaank', 'mojini'], ['Land conversion order, if it is not for farming', 'Deputy Commissioner order; RTC shows it', 'bhoomi'],
    ['Approved layout plan and A-Khata or final e-Khata', 'e-Aasthi or e-Swathu', 'eaasthi'], ['Property tax paid, no dues', 'Tax receipt or portal', 'bbmptax'], ['RERA registration for a builder project', 'RERA Karnataka', 'rera'],
    ['No court case on the land', 'eCourts', 'ecourts'], ['All owners and legal heirs sign; no minor\'s share without court permission', 'Family tree and RTC owners', null], ['Pay by bank transfer, register the deed, then apply for mutation and Khata transfer', 'Sub-Registrar, Bhoomi, e-Aasthi', 'kaveri']
  ];
  let landReady = false, landGoalId = null;
  function landValues() { const s = landSaved(), v = {}; LAND_FIELDS.forEach(([, k]) => { if (s[k] && k !== 'area') v[k] = s[k]; }); return v; }
  function showGoal(id) {
    landGoalId = id; const g = GOALS.find(x => x.id === id), area = landSaved().area || 'farm', v = landValues();
    $$('#landGoals button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.g === id)));
    $('#landGoal').innerHTML = `<p class="goal-intro">${esc(g.intro)}</p><div class="portals">${g.portals(area).map(pid => portalCard({ id: pid, ...FP.PORTALS[pid] }, v)).join('')}</div>
      <div class="land-form-foot" style="margin-top:14px">${g.more || ''}<a class="btn btn-gold btn-sm" href="#check">${icon('upload')}Upload what you downloaded</a></div>`;
  }
  function renderLand() {
    if (!landReady) {
      landReady = true;
      $('#ld-district').innerHTML = '<option value="">Choose district</option>' + KA_DISTRICTS.map(d => `<option>${esc(d)}</option>`).join('');
      const s = landSaved(); LAND_FIELDS.forEach(([id, k]) => { if (s[k]) $('#' + id).value = s[k]; });
      const save = () => { const o = {}; LAND_FIELDS.forEach(([id, k]) => { const v = $('#' + id).value.trim(); if (v) o[k] = v; }); try { localStorage.setItem(LAND_KEY, JSON.stringify(o)); } catch (e) {} if (landGoalId) showGoal(landGoalId); };
      LAND_FIELDS.forEach(([id]) => { $('#' + id).addEventListener('input', save); $('#' + id).addEventListener('change', save); });
      $('#ldCopy').addEventListener('click', () => { const v = landValues(); const t = Object.entries(v).map(([k, x]) => `${k}: ${x}`).join('\n'); if (!t) { toast('Fill in some details first.'); return; } copyText(t); toast('Details copied.'); });
      $('#ldClear').addEventListener('click', () => { LAND_FIELDS.forEach(([id]) => { const el = $('#' + id); el.value = el.tagName === 'SELECT' && id === 'ld-area' ? 'farm' : ''; }); try { localStorage.removeItem(LAND_KEY); } catch (e) {} if (landGoalId) showGoal(landGoalId); });
      $('#landGoals').innerHTML = GOALS.map(g => `<button type="button" role="tab" data-g="${g.id}" aria-selected="false">${esc(g.t)}<small>${esc(g.s)}</small></button>`).join('');
      $$('#landGoals button').forEach(b => b.addEventListener('click', () => showGoal(b.dataset.g)));
      let done = {}; try { done = JSON.parse(localStorage.getItem(DD_KEY) || '{}') || {}; } catch (e) {}
      $('#ddList').innerHTML = DD.map(([t, where, pid], i) => `<li class="${done[i] ? 'done' : ''}"><input type="checkbox" id="dd${i}" ${done[i] ? 'checked' : ''}><label class="ddt" for="dd${i}"><b>${esc(t)}</b><span>${esc(where)}</span></label>${pid && FP.PORTALS[pid].url ? `<a class="btn btn-ghost btn-sm" href="${esc(FP.PORTALS[pid].url)}" target="_blank" rel="noopener noreferrer">Open</a>` : ''}</li>`).join('');
      $$('#ddList input').forEach((cb, i) => cb.addEventListener('change', () => { done[i] = cb.checked; cb.closest('li').classList.toggle('done', cb.checked); try { localStorage.setItem(DD_KEY, JSON.stringify(done)); } catch (e) {} }));
      showGoal('owner');
    }
  }

  function renderSummary() {
    if (isRec()) { renderRecordSummary(); return; }
    const lvl = A.verdict.level, n = scored().length, toFix = importantList().length;
    const line = lvl === 'high' ? `${toFix} clause${toFix === 1 ? '' : 's'} could cost you money or rights. Ask for changes before you sign.`
      : lvl === 'medium' ? `Mostly reasonable, but ${toFix} point${toFix === 1 ? '' : 's'} should be changed. See step 2.`
      : `No serious problems found in ${n} clauses.`;
    $('#summary').innerHTML = `<div class="verdict">
        <span class="badge ${lvl}">${icon(RISK_ICON[lvl])}${lvl === 'high' ? 'Changes needed' : lvl === 'medium' ? 'Review before signing' : 'Looks fair'}</span>
        <h2>${esc(A.verdict.text)}</h2><p>${esc(line)}</p>
        <div class="meter"><div class="meter-track"><div class="meter-fill ${lvl}" style="width:0%" data-w="${Math.max(3, A.docScore)}"></div></div>
        <div class="meter-labels"><span>Risk score <b class="tnum">${A.docScore}</b> / 100</span><span>Lower is better</span></div></div>
      </div>
      <div class="stats">${['high', 'medium', 'low'].map(k => `<button type="button" class="stat ${k}" data-f="${k}"><span class="n">${A.counts[k]}</span><span class="l">${RISK[k]}</span></button>`).join('')}</div>`;
    requestAnimationFrame(() => requestAnimationFrame(() => { const f = $('#summary .meter-fill'); if (f) f.style.width = f.dataset.w + '%'; }));
    if (window.__fpCountUp) $$('#summary .stat .n').forEach(el => window.__fpCountUp(el, +el.textContent, 900));
    $$('#summary .stat').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; syncFilter(); renderClauses(); $('#s4').open = true; $('#clauses').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  }
  const fmtD = d => d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
  /* ---------- names, used everywhere so the report talks about real people ---------- */
  function people() {
    const P = A.parties.parties, youP = P.find(p => p.side === 'you'), themP = P.find(p => p.side === 'them');
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const youRole = youP && youP.role ? youP.role : A.docType.you[0];
    const themRole = themP && themP.role && !/^(we|us)$/.test(themP.role) ? themP.role : A.docType.themName.replace(/^the /, '');
    const short = n => n ? n.replace(/^(Mr|Mrs|Ms|Miss|Shri|Sri|Smt|Dr|Thiru|Kum|Kumari)\.?\s+/i, '').replace(/\s*\(through[^)]*\)/, '') : '';
    return {
      you: { name: youP ? youP.name : 'You', short: youP ? short(youP.name) : 'You', role: youRole, Role: cap(youRole) },
      them: { name: themP ? themP.name : cap(themRole), short: themP ? short(themP.name) : 'the ' + themRole, role: themRole, Role: cap(themRole) }
    };
  }
  const proofBtn = (attrs, label) => `<button type="button" class="proof-chip" ${attrs}>${icon('file')}<span>${esc(label || 'Proof')}</span></button>`;
  const byId = id => A.clauses.find(c => c.id === +id);
  const clauseLabel = c => c.num ? 'Clause ' + c.num : (c.heading || 'Clause');
  const rupee = s => String(s).replace(/\b(?:Rs|RS|INR)\.?\s?(?=\d)/g, '₹').replace(/(\d)\/-/g, '$1');

  /* ---------- step 1: what this agreement says ---------- */
  function renderGlance() {
    const P = A.parties.parties, F = A.facts, N = people();
    const row = (k, v, cid) => v ? `<div class="gl-row"><dt>${k}</dt><dd>${v}${cid != null ? ' ' + proofBtn(`data-proof="${cid}"`, '') : ''}</dd></div>` : '';
    const party = p => `<div class="party ${p.side}"><span class="role">${esc(p.roleLabel)}${p.side === 'you' ? ' · likely you' : ''}</span><b>${esc(p.name)}</b>${p.relation ? `<span>${esc(p.relation)}${p.age ? ', aged ' + p.age : ''}</span>` : p.age ? `<span>Aged ${p.age}</span>` : ''}${p.address ? `<span>${esc(p.address)}</span>` : ''}</div>`;
    if (isRec()) {
      const R0 = A.record;
      let ovr = esc(rupee(A.overview)); P.forEach(p => { ovr = ovr.split(esc(p.name)).join(`<b>${esc(p.name)}</b>`); });
      $('#stateBadge').innerHTML = `<span class="state-badge ${A.state.code === 'KA' ? 'ka' : ''}">${icon('landmark')}${A.state.code === 'IN' ? 'Indian law' : esc(A.state.name) + ' + Indian law'}</span>`;
      $('#glanceCard').innerHTML = `<div class="what-box">${icon('file')}<div><b>What is this?</b> ${esc(R0.what)}</div></div>
        <p class="overview">${ovr}</p>
        ${R0.fields.length ? `<h3 class="sub">Key details read from the document</h3><div class="kv">${R0.fields.map((f, i) => `<div class="kvi"><div class="kvk">${esc(f.k)}</div><div class="kvv">${esc(rupee(f.v))}</div>${f.at != null ? proofBtn(`data-tproof="f${i}"`, '') : ''}</div>`).join('')}</div>` : `<p class="small muted">FinePrint could not read clear details. If this is a scan, try a sharper photo or paste the text.</p>`}
        ${P.length ? `<h3 class="sub">People named</h3><div class="parties">${P.map(party).join('')}</div>` : ''}`;
      return;
    }
    let ov = esc(rupee(A.overview));
    P.forEach(p => { ov = ov.split(esc(p.name)).join(`<b>${esc(p.name)}</b>`); });
    const notFound = [];
    if (!P.length) notFound.push('names of the parties');
    if (A.docType.type === 'rental' && !F.property) notFound.push('property address');
    if (A.docType.type === 'rental' && !F.start) notFound.push('start date');
    if (!F.signedOn) notFound.push('date of signing');
    const termC = A.clauses.find(c => !c.intro && /\b(period|term|months?|years?)\b/i.test(c.text) && F.termText && c.text.includes(String(F.termMonths)));
    $('#stateBadge').innerHTML = `<span class="state-badge ${A.state.code === 'KA' ? 'ka' : ''}">${icon('landmark')}${A.state.code === 'IN' ? 'Indian law' : esc(A.state.name) + ' + Indian law'}</span>`;
    $('#glanceCard').innerHTML = `<p class="overview">${ov}</p>
      ${P.length ? `<h3 class="sub">Who is who</h3><div class="parties">${P.map(party).join('')}</div>` : ''}
      <dl class="glance">${row('Property', F.property ? esc(F.property) : '')}${row('Signed at', [F.place, fmtD(F.signedOn)].filter(Boolean).map(esc).join(', '))}${row('Starts', fmtD(F.start))}${row('Duration', F.termText ? esc(F.termText) + (F.end ? ' · ends ' + fmtD(F.end) : '') : '', termC ? termC.id : null)}${row('Position', F.position ? esc(F.position) : '')}${row('Witnesses', A.parties.witnesses.length ? A.parties.witnesses.map(esc).join(', ') : '')}</dl>
      ${notFound.length ? `<p class="small muted nf">${icon('alert')}<span>Not written in the document: ${notFound.join(', ')}. Get these filled in before you sign.</span></p>` : ''}`;
  }
  function renderDuties() {
    if (isRec() && A.mode !== 'deed') { $('#dutyCard').hidden = true; $('#dutyCard').innerHTML = ''; return; }
    const D = A.duties, el = $('#dutyCard'), N = people();
    el.hidden = D.length < 2;
    if (D.length < 2) { el.innerHTML = ''; return; }
    const KIND = { must: 'Must do', can: 'Is allowed to', mustnot: 'Must not do' };
    const col = (side, who) => {
      const items = D.filter(d => d.side === side && !/^(?:forfeit|lose|be liable to forfeit)\b/i.test(d.text));
      if (!items.length) return `<div class="duty-col ${side} empty"><h4 class="duty-who">${esc(who.short === 'You' ? 'You' : who.short)} <span>${esc(who.Role)}${side === 'you' ? ' · you' : ''}</span></h4><p class="duty-none">${icon('alert')}<span>The agreement does not clearly say what ${side === 'you' ? 'you have' : esc(who.short) + ' has'} to do. ${side === 'them' ? 'Most duties fall on you. Ask for the owner’s duties (repairs, refund date, receipts) to be written in.' : ''}</span></p></div>`;
      return `<div class="duty-col ${side}"><h4 class="duty-who">${esc(who.short === 'You' ? 'You' : who.short)} <span>${esc(who.Role)}${side === 'you' ? ' · you' : ''}</span></h4>${['must', 'mustnot', 'can'].map(k => {
        const L = items.filter(d => d.kind === k); if (!L.length) return '';
        return `<h5 class="dk ${k}">${KIND[k]}</h5><ul class="clean">${L.map(d => `<li class="duty ${d.level}"><span class="dot"></span><span class="dt">${esc(rupee(d.text.charAt(0).toUpperCase() + d.text.slice(1)))}</span>${proofBtn(`data-proof="${d.clause}"`, '')}</li>`).join('')}</ul>`;
      }).join('')}</div>`;
    };
    el.innerHTML = `<h3 class="sub">Who does what</h3><div class="duties">${col('you', N.you)}${col('them', N.them)}</div>`;
  }
  function renderTerms() {
    if (isRec()) { $('#termsCard').innerHTML = ''; return; }
    const terms = A.terms.slice();
    if (!terms.length && !A.apr) { $('#termsCard').innerHTML = ''; return; }
    let h = `<h3 class="sub">The numbers</h3><div class="terms">${terms.map(t => `<button type="button" class="term${t.flag ? ' flag' : ''}" data-proof="${t.clause}"><div class="k">${esc(t.label)}</div><div class="v">${esc(rupee(t.value))}</div><span class="tp">${icon('file')}Proof</span></button>`).join('')}
      ${A.apr ? `<div class="term flag"><div class="k">Real yearly cost (APR)</div><div class="v">${(A.apr.apr * 100).toFixed(0)}%</div></div>` : ''}</div>`;
    if (A.apr) {
      const quoted = A.terms.find(t => t.label === 'Interest rate');
      h += `<p class="apr-note">After the processing fee and GST you receive ${inr(A.apr.net)} and repay ${A.apr.months} instalments. That is like paying about <b>${(A.apr.apr * 100).toFixed(0)}% a year</b>${quoted ? `, much more than the ${esc(quoted.value)} written in the agreement` : ''}.</p>`;
    }
    $('#termsCard').innerHTML = h;
  }
  function topIssue(c) { return c.risk.lex.hits.filter(h => !h.good).sort((x, y) => y.w - x.w)[0] || null; }
  // the sentence that actually caused the warning (plain version if it still matches, else the original)
  function issueSentence(c, h) {
    const split = t => t.split(/(?<=[.;])\s+(?=[A-Z(])/);
    if (h) {
      const p = split(c.plain.text).find(x => h.re.test(FP.lexNorm(x).t)); if (p) return p;
      const o = split(c.text).find(x => h.re.test(FP.lexNorm(x).t)); if (o) return o;
    }
    return split(c.plain.text)[0];
  }
  const shortTxt = t => t.length > 220 ? t.slice(0, 215).replace(/\s\S*$/, '') + '…' : t;
  function requestMsg(c, h) {
    const N = people();
    const greet = N.them.short && !/^the /.test(N.them.short) ? `Dear ${N.them.short},` : 'Hello,';
    return `${greet}\n\nI have read the ${A.docType.label.toLowerCase()}. Before I sign, I request one change in ${clauseLabel(c)}:\n${h && h.ask ? h.ask : 'Please make this clause fair to both sides.'}\n\nThank you,\n${N.you.short !== 'You' ? N.you.name : ''}`.trim();
  }
  /* ---------- step 2: watch out ---------- */
  // in a deed, promises made by the seller or giver protect you; they are not problems
  const SELLER_PROMISE = /\b(?:vendor|seller|donor|executant|transferor)s?\b[^.]{0,40}\b(?:indemnif|assure|warrant|guarantee|undertake)/i;
  function importantList() { return scored().filter(c => c.risk.level !== 'low' && (topIssue(c) || c.risk.level === 'high') && !(A.mode === 'deed' && SELLER_PROMISE.test(c.text))).sort((a, b) => b.risk.score - a.risk.score); }
  function renderFix() { if (isRec()) renderRecordFix(); else renderFixContract(); }
  function renderFixContract() {
    const all = importantList(), list = all.slice(0, 5);
    $('#s2n').textContent = all.length ? String(all.length) : '';
    $('#fixCard').innerHTML = list.length
      ? `<ol class="clean fix2">${list.map((c, i) => { const h = topIssue(c); return `<li class="fx ${c.risk.level}">
          <div class="fx-top"><span class="fx-n">${i + 1}</span><div><span class="fx-cl">${esc(clauseLabel(c))}${c.heading ? ' · ' + esc(c.heading) : ''}</span><h3>${esc(h ? h.tag : 'Read this clause carefully')}</h3></div><span class="badge ${c.risk.level}">${RISK[c.risk.level]}</span></div>
          <dl class="fx-body">
            <div><dt>What it says</dt><dd>${esc(rupee(shortTxt(issueSentence(c, h))))}</dd></div>
            <div><dt>Why it matters</dt><dd>${esc(h ? h.why : 'The wording may favour the other side.')}</dd></div>
            ${h && h.ask ? `<div class="ask-row2"><dt>What to ask for</dt><dd>${esc(h.ask)}</dd></div>` : ''}
          </dl>
          <div class="fx-foot">${proofBtn(`data-proof="${c.id}"`, 'Show proof')}${h && h.ask ? `<button type="button" class="btn btn-ghost btn-sm" data-req="${c.id}">${icon('copy')}Copy request</button>` : ''}</div>
        </li>`; }).join('')}</ol>${all.length > list.length ? `<p class="small muted more-note">${all.length - list.length} smaller point${all.length - list.length > 1 ? 's are' : ' is'} listed under Full details.</p>` : ''}`
      : `<div class="all-good">${icon('ok-circle')}<p><b>Nothing serious found.</b> No clause works strongly against you. Still read the full agreement once before you sign.</p></div>`;
  }
  // which clause a law note is about, so the proof can show both
  function lawClause(n) {
    const t = (n.title + ' ' + n.text).toLowerCase(), term = l => { const x = A.terms.find(k => k.label === l); return x ? byId(x.clause) : null; };
    if (/deposit/.test(t)) return term('Security deposit');
    if (/receipt|proof of every payment/.test(t)) return term('Monthly rent');
    if (/repair/.test(t)) return scored().find(c => c.category === 'maintenance' && /repair/i.test(c.text)) || null;
    if (/throw you out|evict|lock/.test(t)) return scored().find(c => c.risk.lex.hits.some(h => /Lock-out|No reason needed/.test(h.key || h.tag))) || null;
    if (/registered|stamp|rental of up to/.test(t)) return scored().find(c => /\b(period|term)\b/i.test(c.text) && /months?|years?/i.test(c.text)) || null;
    if (/penalt/.test(t)) return scored().find(c => c.category === 'penalty' && c.risk.level !== 'low') || null;
    if (/non-compete/.test(t)) return scored().find(c => c.risk.lex.hits.some(h => (h.key || h.tag) === 'Non-compete')) || null;
    if (/court/.test(t)) return scored().find(c => c.category === 'dispute') || null;
    if (/data|consent/.test(t)) return scored().find(c => c.category === 'privacy') || null;
    if (/harass|recovery/.test(t)) return scored().find(c => c.risk.lex.hits.some(h => (h.key || h.tag) === 'Contacts others')) || null;
    if (/leave/.test(t)) return scored().find(c => /leave/i.test(c.text)) || null;
    return null;
  }
  function renderLaw() {
    if (isRec()) { $('#lawCard').hidden = true; $('#lawCard').innerHTML = ''; return; }
    const N = A.lawNotes, el = $('#lawCard');
    el.hidden = !N.length;
    if (!N.length) { el.innerHTML = ''; return; }
    const warn = N.filter(n => n.level === 'warn'), info = N.filter(n => n.level !== 'warn');
    const li = (n, i) => `<li class="law ${n.level}"><span class="law-ic">${icon(n.level === 'warn' ? 'alert' : 'landmark')}</span><div><b>${esc(n.title)}</b><p>${esc(n.text)}</p><div class="law-foot"><cite>${esc(n.cite)}</cite>${proofBtn(`data-law="${N.indexOf(n)}"`, 'Show rule')}</div></div></li>`;
    el.innerHTML = `<h3 class="sub">${A.state.code === 'KA' ? 'What Karnataka and Indian law says' : 'What the law says'}</h3>
      <ul class="clean law-list">${warn.map(li).join('')}</ul>
      ${info.length ? `<details class="law-more"><summary>${info.length} more thing${info.length > 1 ? 's' : ''} worth knowing</summary><ul class="clean law-list">${info.map(li).join('')}</ul></details>` : ''}`;
  }
  function renderMissing() {
    if (isRec()) { $('#missingCard').hidden = true; $('#missingCard').innerHTML = ''; return; }
    const el = $('#missingCard');
    el.hidden = !A.missing.length;
    el.innerHTML = A.missing.length ? `<h3 class="sub">Not written in your agreement</h3><p class="small muted" style="margin:2px 0 8px">These are normal protections. Ask for them to be added.</p>
      <ul class="clean missing-list">${A.missing.map(m => `<li>${icon('alert')}<span>${esc(m)}</span></li>`).join('')}</ul>` : '';
  }

  /* ---------- proof panel ---------- */
  const proofEl = $('#proof'), proofBody = $('#proofBody');
  document.body.appendChild(proofEl); // keep it outside animated pages so it always covers the screen
  let proofReturn = null;
  function openProof(html) {
    proofReturn = document.activeElement;
    proofBody.innerHTML = html; proofEl.hidden = false;
    requestAnimationFrame(() => proofEl.classList.add('open'));
    document.body.classList.add('noscroll');
    const x = proofEl.querySelector('.proof-x'); if (x) x.focus();
  }
  function closeProof() {
    proofEl.classList.remove('open'); document.body.classList.remove('noscroll');
    setTimeout(() => { proofEl.hidden = true; }, 220);
    if (proofReturn && proofReturn.focus) proofReturn.focus();
  }
  function clauseProof(c) {
    const bad = c.risk.lex.hits.filter(h => !h.good), good = c.risk.lex.hits.filter(h => h.good), N = people();
    const laws = bad.filter(h => h.law).map(h => h.law);
    return `<span class="proof-k">From your agreement</span>
      <h2 id="proofTitle">${esc(clauseLabel(c))}${c.heading ? ' · ' + esc(c.heading) : ''}</h2>
      <div class="proof-meta"><span class="cat">${esc(CAT[c.category].label)}</span>${c.intro ? '' : `<span class="badge ${c.risk.level}">${icon(RISK_ICON[c.risk.level])}${RISK[c.risk.level]}</span>`}</div>
      <blockquote class="proof-quote">${highlight(c)}</blockquote>
      <div class="plain"><span class="label">In simple words</span>${esc(rupee(c.plain.text))}</div>
      ${bad.length ? `<h3>Why FinePrint flagged it</h3><ul class="clean proof-rules">${bad.map(h => `<li>${icon(h.w >= 3 ? 'x-circle' : 'alert')}<span><b>${esc(h.tag)}.</b> ${esc(h.why)}<em class="rule-words">Words found: “${esc(h.match)}”</em></span></li>`).join('')}</ul>` : ''}
      ${good.length ? `<h3>Good for you</h3><ul class="clean proof-rules good">${good.map(h => `<li>${icon('ok-circle')}<span><b>${esc(h.tag)}.</b> ${esc(h.why)}</span></li>`).join('')}</ul>` : ''}
      ${laws.length ? `<h3>The law</h3>${laws.map(l => `<p class="proof-law">${icon('landmark')}<span>${esc(l)}</span></p>`).join('')}` : ''}
      ${bad.find(h => h.ask) ? `<h3>What to ask ${esc(N.them.short)}</h3><p>${esc(bad.find(h => h.ask).ask)}</p>` : ''}
      <div class="proof-actions">${bad.find(h => h.ask) ? `<button type="button" class="btn btn-primary btn-sm" data-req="${c.id}">${icon('copy')}Copy request message</button>` : ''}<button type="button" class="btn btn-secondary btn-sm" data-full="${c.id}">See it in the full agreement</button></div>
      <p class="small muted proof-note">FinePrint highlights the exact words it used. It is a guide, not legal advice.</p>`;
  }
  function lawProof(n) {
    const c = lawClause(n);
    return `<span class="proof-k">${esc(n.scope === 'Karnataka' ? 'Karnataka law' : n.scope === 'India' ? 'Indian law' : 'Law')}</span>
      <h2 id="proofTitle">${esc(n.title)}</h2>
      <p class="proof-law big">${icon('landmark')}<span><b>${esc(n.cite)}</b></span></p>
      <p>${esc(n.text)}</p>
      ${c ? `<h3>The part of your agreement this is about</h3><blockquote class="proof-quote">${highlight(c)}</blockquote><div class="proof-actions"><button type="button" class="btn btn-secondary btn-sm" data-full="${c.id}">See ${esc(clauseLabel(c))} in the full agreement</button></div>` : ''}
      <p class="small muted proof-note">Laws change and some rules depend on your exact situation. For a big decision, check with a lawyer or the official department.</p>`;
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-proof],[data-law],[data-req],[data-full],[data-close]');
    if (!t || !A) return;
    if (t.hasAttribute('data-close')) { closeProof(); return; }
    if (t.hasAttribute('data-proof')) { const c = byId(t.dataset.proof); if (c) openProof(clauseProof(c)); return; }
    if (t.hasAttribute('data-law')) { const n = A.lawNotes[+t.dataset.law]; if (n) openProof(lawProof(n)); return; }
    if (t.hasAttribute('data-req')) { const c = byId(t.dataset.req); if (c) { copyText(requestMsg(c, topIssue(c))); toast('Request message copied. Paste it in WhatsApp or email.'); } return; }
    if (t.hasAttribute('data-full')) { const id = +t.dataset.full; if (!proofEl.hidden) closeProof(); setTimeout(() => gotoClause(id), 230); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !proofEl.hidden) closeProof(); });

  /* ---------- step navigation ---------- */
  $$('#steps [data-step]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault(); const s = $('#' + a.dataset.step); if (!s) return;
    if (s.tagName === 'DETAILS') s.open = true;
    const y = s.getBoundingClientRect().top + window.scrollY - 130; window.scrollTo({ top: y, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }));
  if ('IntersectionObserver' in window) {
    const spy = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) $$('#steps [data-step]').forEach(a => a.classList.toggle('on', a.dataset.step === en.target.id)); }), { rootMargin: '-140px 0px -60% 0px' });
    ['s1', 's2', 's3', 'sN', 's4'].forEach(id => { const el = $('#' + id); if (el) spy.observe(el); });
  }
  function highlight(c) {
    const t = c.text, N = FP.lexNorm(t), lower = N.t, spans = [];
    c.risk.lex.hits.forEach(h => { const m = lower.match(h.re); if (m) spans.push({ s: N.map[m.index], e: N.map[m.index + m[0].length] ?? t.length, cls: h.good ? 'm-ok' : h.w >= 3 ? 'm-high' : '', tip: h.tag + ': ' + h.why }); });
    spans.sort((a, b) => a.s - b.s);
    let out = '', pos = 0;
    spans.forEach(sp => { if (sp.s < pos) return; out += esc(t.slice(pos, sp.s)) + `<mark class="${sp.cls}" title="${esc(sp.tip)}">${esc(t.slice(sp.s, sp.e))}</mark>`; pos = sp.e; });
    return out + esc(t.slice(pos));
  }
  function clauseHTML(c) {
    const lvl = c.intro ? 'low' : c.risk.level;
    const bad = c.risk.lex.hits.filter(h => !h.good), good = c.risk.lex.hits.filter(h => h.good);
    const issues = (lvl === 'low' ? good.slice(0, 2) : bad.slice(0, 4)).map(h => `<div class="issue ${h.good ? 'good' : h.w >= 3 ? 'bad' : 'warn'}">${icon(h.good ? 'ok-circle' : h.w >= 3 ? 'x-circle' : 'alert')}<span><b>${esc(h.tag)}.</b> ${esc(h.why)}${h.law && !h.good ? `<em class="law-line">${esc(h.law)}</em>` : ''}</span></div>`).join('');
    const ask = lvl !== 'low' ? (bad.find(h => h.ask) || {}).ask : null;
    return `<article class="clause ${lvl}" id="cl-${c.id}">
      <div class="clause-top"><span class="no">${c.intro ? 'Opening' : c.num ? 'Clause ' + esc(c.num) : 'Clause'}${c.heading ? ' · ' + esc(c.heading) : ''}</span><span class="cat">${c.intro ? 'Parties' : esc(CAT[c.category].label)}</span>${c.intro ? '' : `<span class="badge ${lvl}">${icon(RISK_ICON[lvl])}${RISK[lvl]}</span>`}</div>
      <p class="orig">${highlight(c)}</p>
      <div class="plain"><span class="label">In plain English</span>${esc(c.plain.text)}</div>
      ${issues && !c.intro ? `<div class="issues">${issues}</div>` : ''}
      ${ask ? `<div class="ask"><span class="label">What to ask for</span>${esc(ask)}</div>` : ''}
      ${c.intro ? '' : `<details class="teach"${c.taught ? ' data-taught' : ''}><summary>${c.taught ? icon('ok-circle') + 'Corrected by you' : 'Is this wrong? Correct it'}</summary>
        <div class="teach-row"><label>Topic<select data-tcat>${Object.entries(CAT).map(([k, v]) => `<option value="${k}"${k === c.category ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
        <label>Risk<select data-trisk>${['low', 'medium', 'high'].map(r => `<option value="${r}"${r === c.risk.level ? ' selected' : ''}>${RISK[r]}</option>`).join('')}</select></label>
        <button type="button" class="btn btn-sm" data-teach="${c.id}">Save and retrain</button></div>
        <p class="small muted">FinePrint remembers your answer for this clause and learns from it for similar clauses. Saved only on this device.</p></details>`}
    </article>`;
  }
  function renderTeachBar() {
    const el = $('#teachBar'); if (!el) return;
    el.hidden = !taught.length;
    el.innerHTML = taught.length ? `${icon('ok-circle')}<span>You have taught FinePrint <b>${taught.length}</b> correction${taught.length > 1 ? 's' : ''}. The model has been retrained with them.</span>
      <button type="button" class="btn btn-sm" id="teachExport">Download as training data</button><button type="button" class="btn btn-sm btn-ghost" id="teachClear">Remove all</button>` : '';
    if (!taught.length) return;
    $('#teachExport').addEventListener('click', () => {
      const txt = '# FinePrint corrections: category|risk|text. Add these lines to data/clauses_raw.txt and run build.py\n' + taught.map(t => `${t.category}|${t.risk}|${t.text.replace(/\s+/g, ' ').replace(/\|/g, '/')}`).join('\n') + '\n';
      downloadText('fineprint-corrections.txt', txt);
    });
    $('#teachClear').addEventListener('click', () => { taught = []; saveTaught(); retrain(); runCheck(A.source, srcName, srcMeta, true); toast('Corrections removed'); });
  }
  $('#clauses').addEventListener('click', e => {
    const b = e.target.closest('[data-teach]'); if (!b) return;
    const c = A.clauses.find(x => String(x.id) === b.dataset.teach); if (!c) return;
    const box = b.closest('.teach'), cat = box.querySelector('[data-tcat]').value, risk = box.querySelector('[data-trisk]').value;
    const k = teachKey(c.text); taught = taught.filter(t => teachKey(t.text) !== k);
    taught.push({ category: cat, risk, text: c.text.replace(/\s+/g, ' ').trim(), at: Date.now() });
    saveTaught(); retrain();
    const id = c.id; runCheck(A.source, srcName, srcMeta, true);
    toast('Saved. FinePrint retrained with your correction.');
    const el = $('#cl-' + id); if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  });
  function renderClauses() {
    const plainDoc = isRec() && A.mode !== 'deed';
    ['#filter', '#textview'].forEach(sel => { const el = $(sel); if (el) el.hidden = plainDoc; });
    if (plainDoc) { $('#teachBar').hidden = true; $('#clauses').className = ''; $('#clauses').innerHTML = `<pre class="fulltext">${esc(A.source)}</pre>`; return; }
    renderTeachBar();
    const list = A.clauses.filter(c => filter === 'all' || (!c.intro && c.risk.level === filter));
    const el = $('#clauses');
    el.className = textView === 'plain' ? 'view-plain' : '';
    el.innerHTML = list.length ? list.map(clauseHTML).join('') : `<p class="empty-note">No clauses in this group.</p>`;
  }
  function syncFilter() { $$('#filter button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.f === filter))); }
  $$('#filter button').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; syncFilter(); renderClauses(); }));
  $$('#textview button').forEach(b => b.addEventListener('click', () => { textView = b.dataset.v; $$('#textview button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); renderClauses(); }));
  function gotoClause(id) {
    const s4 = $('#s4'); if (s4 && !s4.open) s4.open = true;
    if (filter !== 'all') { filter = 'all'; syncFilter(); renderClauses(); }
    const el = $('#cl-' + id); if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }

  /* report actions */
  function asksText() {
    const items = scored().filter(c => c.risk.level !== 'low').sort((a, b) => b.risk.score - a.risk.score)
      .map(c => { const h = c.risk.lex.hits.find(x => !x.good && x.ask); return h ? `${clauseName(c)}. ${h.ask}` : null; }).filter(Boolean);
    const miss = A.missing.map(m => 'Please add: ' + m);
    const all = items.concat(miss);
    if (!all.length) return 'I have read the agreement and have no changes to request.';
    return `Before signing, I would like the following changes to the agreement:\n\n` + all.map((x, i) => `${i + 1}. ${x}`).join('\n');
  }
  $('#btnCopyAsks').addEventListener('click', () => copyText(asksText(), $('#copyFallback')));
  $('#btnDownloadReport').addEventListener('click', () => {
    const rows = scored().map(c => { const h = topIssue(c); return `<div class="r"><p><b>${esc(clauseName(c))}</b> (${RISK[c.risk.level]})</p><p><i>${esc(c.text)}</i></p><p><b>In plain English:</b> ${esc(c.plain.text)}</p>${c.risk.level !== 'low' && h ? `<p><b>Why it matters:</b> ${esc(h.why)}</p>${h.ask ? `<p><b>What to ask for:</b> ${esc(h.ask)}</p>` : ''}` : ''}</div>`; }).join('');
    const html = `<h1>FINEPRINT AGREEMENT REPORT</h1><p><b>Document:</b> ${esc(srcName)}<br><b>Type:</b> ${esc(A.docType.label)}<br><b>Checked on:</b> ${longDate(new Date())}<br><b>Result:</b> ${esc(A.verdict.text)} (risk score ${A.docScore}/100: ${A.counts.high} high risk, ${A.counts.medium} to review, ${A.counts.low} OK)</p>
      ${A.terms.length ? `<h2>Key terms</h2><table>${A.terms.map(t => `<tr><td>${esc(t.label)}</td><td><b>${esc(t.value)}</b></td></tr>`).join('')}</table>` : ''}
      ${A.missing.length ? `<h2>Missing from the agreement</h2>${A.missing.map(m => `<p>• ${esc(m)}</p>`).join('')}` : ''}
      <h2>Changes to request</h2>${asksText().split('\n').filter(Boolean).map(l => `<p>${esc(l)}</p>`).join('')}
      <h2>Clause by clause</h2>${rows}<p style="font-size:9pt;color:#666">Prepared with FinePrint. General information, not legal advice.</p>`;
    download('FinePrint report - ' + srcName.replace(/\.[a-z0-9]+$/i, '') + '.doc', html);
  });

  /* assistant: step 3 */
  const SUGGEST = {
    rental: ['Should I sign this?', 'Who are the parties?', 'What does the law say?', 'Will I get my deposit back?', 'Who pays for repairs?', 'What is missing?'],
    loan: ['Should I sign this?', 'What is the real interest rate?', 'Can they contact my family?', 'What does the law say?'],
    app: ['Should I agree?', 'Will they share my data?', 'Do they own my photos?', 'What does the law say?'],
    job: ['Should I sign this?', 'Is there a bond?', 'What does the law say?', 'What is missing?']
  };
  // "Tell us what you need": real-life situations, answered from the agreement
  const NEEDS = {
    rental: [['I may leave before the term ends', 'Can I leave early? lock-in notice vacate terminate', /lock-?in|vacat|terminat|end (?:this|the) (?:agreement|tenancy)|leave (?:the|before)/i, /(?:vacat|leav|terminat|quit)\w*[^.]{0,40}(?:during|before|within)[^.]{0,40}(?:lock-?in|expiry|end of|completing)|lock-?in[^.]{0,80}(?:forfeit|pay|charge|deduct|lose)/i],
      ['I want my full deposit back quickly', 'deposit refund return deduct', /deposit|advance/i],
      ['I have a pet', 'pets animals', /\bpets?\b|animals?|\bdogs?\b|\bcats?\b/i],
      ['Family or friends will stay with me', 'guests visitors stay overnight', /guests?|visitors?|overnight|relatives|friends|occupied only by|family members/i],
      ['I want to paint or fix things', 'alterations changes paint nails', /alteration|paint|nails?|drill|fixture|modif|changes? (?:to|in) the/i],
      ['I may pay rent a few days late', 'late delay rent penalty', /\blate\b|delay|after the due|beyond the due|not paid by|interest on (?:the )?(?:rent|arrears)/i],
      ['The owner may want me out', 'owner terminate vacate evict notice', /terminat|evict|vacate|end (?:this|the) (?:agreement|tenancy)|possession/i, /(?:owner|lessor|landlord|licensor|either party)[^.]{0,60}(?:terminat|end|evict|vacate|notice)/i]],
    loan: [['I may miss an EMI', 'delay default missed instalment penal', /delay|default|overdue|penal|late|miss/i],
      ['I want to close the loan early', 'foreclose prepay repay early', /foreclos|prepay|pre-pay|repay[^.]{0,20}early|part.?payment/i],
      ['No calls to my family', 'contact family references recovery', /family|references|relatives|employer|contacts/i],
      ['Can the interest go up?', 'revise interest rate change', /(?:revise|change|vary|increase|reset|floating)[^.]{0,60}(?:interest|rate)|(?:interest|rate)[^.]{0,60}(?:revise|change|vary|increase|reset)/i],
      ['What will I really pay?', 'cost', null]],
    job: [['I may leave within a year', 'resign leave bond minimum period', /bond|minimum period|leave before|liquidated|serve the company|leaves? within/i],
      ['I want to join another company later', 'non-compete competitor after leaving', /compet|after leaving|after you leave/i],
      ['I want my certificates back', 'original documents certificates', /certificates?|original (?:documents|degree)/i],
      ['Will I be paid for extra work?', 'weekends holidays overtime compensation', /weekends?|holidays|overtime|extra hours|beyond (?:normal|office)/i],
      ['How much notice must I give?', 'notice period resign', /notice/i, /either party|resign|you (?:may|can|must|shall) (?:give|resign|terminate)|notice period/i]],
    app: [['I want my data deleted', 'delete account data', /delet|erase|remove (?:your|my) (?:data|account)|close (?:your|my) account/i],
      ['Can they read my messages or contacts?', 'permissions contacts sms location', /contacts|sms|messages|location|camera|microphone|gallery|permission/i],
      ['Can they close my account?', 'suspend terminate account', /suspend|terminat|close|block/i],
      ['Can I get my money back?', 'refund cancel', /refund|cancel|money back/i]]
  };
  const TIPS = [
    [/\b(?:pets?|animals?|cat|dog|puppy|kitten)\b/i, 'If you have a pet, get written permission added to the agreement before you sign.'],
    [/guest|visitor|stay|friends|family will/i, 'If people will stay with you, ask for a line that allows guests for a reasonable time.'],
    [/paint|fix|alteration|change/i, 'For small changes like nails or an AC, take written permission and photos before and after.'],
    [/deposit/i, 'Take dated photos of the home on the day you move in and the day you leave. Ask for the refund date in writing.'],
    [/late|delay/i, 'Pay by bank transfer or UPI so you have proof of the date you paid.'],
    [/leave|resign|close the loan|foreclose/i, 'Plan your exit date around the notice period and any lock-in, and give notice in writing.'],
    [/family|calls|harass/i, 'If recovery agents threaten you or call your family, complain to the lender’s grievance officer, then the RBI Ombudsman (cms.rbi.org.in).'],
    [/certificate|original/i, 'Give only self-attested copies of certificates. Originals should be checked and returned the same day.']
  ];
  const msgs = $('#msgs');
  function addMsg(html, who) {
    const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; msgs.appendChild(d);
    if (who === 'bot') d.classList.add('in');
    msgs.scrollTop = msgs.scrollHeight;
  }
  function resetChat() {
    msgs.innerHTML = '';
    const N = people();
    if (isRec()) {
      const RN = RECORD_NEEDS[A.record.id] || [];
      addMsg(`<p>I have read this ${esc(A.record.label.replace(/\s*\(.*\)$/, '').toLowerCase())}. Tap a question or type your own. Every answer points to the exact words in the document.</p>`, 'bot');
      $('#needs').innerHTML = RN.map(([l], i) => `<button type="button" data-n="${i}">${esc(l)}</button>`).join('');
      $('#sugg').innerHTML = ['What is this document?', 'What should I check?', 'What do I do next?'].map(q => `<button type="button">${esc(q)}</button>`).join('');
      $$('#needs button').forEach(b => b.addEventListener('click', () => { const n = RN[+b.dataset.n]; addMsg(esc(n[0]), 'me'); addMsg(recordAnswer(n[1]) || recordFallback(), 'bot'); }));
      $$('#sugg button').forEach(b => b.addEventListener('click', () => ask(b.textContent)));
      return;
    }
    addMsg(`<p>Hi${N.you.short !== 'You' ? ' ' + esc(N.you.short.split(' ')[0]) : ''}. I have read all ${scored().length} clauses of this ${esc(A.docType.label.toLowerCase())}. Tap what applies to you, or type any question. Every answer shows the exact clause as proof.</p>`, 'bot');
    $('#needs').innerHTML = (NEEDS[A.docType.type] || NEEDS.rental).map(([l, q], i) => `<button type="button" data-n="${i}">${esc(l)}</button>`).join('');
    $('#sugg').innerHTML = (SUGGEST[A.docType.type] || SUGGEST.rental).map(q => `<button type="button">${esc(q)}</button>`).join('');
    $$('#needs button').forEach(b => b.addEventListener('click', () => { const n = (NEEDS[A.docType.type] || NEEDS.rental)[+b.dataset.n]; ask(n[0], n[1], n[2], n[3]); }));
    $$('#sugg button').forEach(b => b.addEventListener('click', () => ask(b.textContent)));
  }
  function answerCard(c, q, must, prefer) {
    const N = people(); let bad = c ? topIssue(c) : null;
    let lvl = !c ? 'none' : c.risk.level === 'high' ? 'high' : c.risk.level === 'medium' && bad ? 'medium' : 'low';
    let sent = c ? issueSentence(c, bad) : '';
    if (c && must) {
      const sp = t => t.split(/(?<=[.;])\s+(?=[A-Z(])/), cands = sp(c.plain.text).concat(sp(c.text));
      const pick = (prefer && cands.find(x => prefer.test(x) && must.test(x))) || (must.test(sent) ? sent : cands.find(x => must.test(x)));
      if (pick) sent = pick;
      // judge the sentence that answers the question, not the whole clause
      if (bad && !bad.re.test(FP.lexNorm(sent).t)) {
        const lx = FP.lexicon(sent), b2 = lx.hits.filter(h => !h.good).sort((x, y) => y.w - x.w)[0] || null;
        bad = b2; lvl = b2 ? (b2.w >= 3 || c.risk.level === 'high' ? 'high' : 'medium') : 'low';
      }
    }
    // a fair clause can still be a "no" for your situation (e.g. no pets)
    const perm = /\b(?:without|with)\b[^.]{0,40}\b(?:consent|permission|approval)\b|\bprior (?:written )?(?:consent|permission)\b/i.test(sent);
    const forbids = /\b(?:shall not|must not|will not be allowed|not (?:be )?(?:allowed|permitted)|prohibited|is not allowed|are not allowed|no [a-z ]{1,20} (?:is|are|shall be) allowed)\b/i.test(sent);
    const isNeed = /\b(?:can i|may i|am i allowed|i have|i want|i may|i will|will i|i need|stay with me|keep a)\b/i.test(q);
    if (c && lvl === 'low' && isNeed && (forbids || perm)) lvl = perm ? 'perm' : 'no';
    const verdict = { high: ['x-circle', 'Careful. This part works against you.'], medium: ['alert', 'Check this. It is not fully fair or clear.'], low: ['ok-circle', 'This part looks fair to you.'], none: ['alert', 'Your agreement does not say anything about this.'],
      no: ['x-circle', 'No. Your agreement does not allow this.'], perm: ['alert', `Only with permission from ${N.them.short}.`] }[lvl];
    const tip = lvl === 'no' ? '' : (TIPS.find(([re]) => re.test(q)) || [null, ''])[1];
    let todo = lvl === 'none' ? 'Ask for it to be written into the agreement before you sign, so there is no argument later.'
      : lvl === 'no' ? `If you need this, ask ${N.them.short} to change this clause in writing before you sign. Doing it anyway could break the agreement.`
      : lvl === 'perm' ? `Get that permission in writing (a WhatsApp message or email is enough) before you do it.`
      : (lvl === 'high' || lvl === 'medium') && bad && bad.ask ? bad.ask : 'Nothing to change here. Keep a signed copy of the agreement.';
    let h = `<p class="ans-v ${lvl}">${icon(verdict[0])}<b>${verdict[1]}</b></p>`;
    if (c) h += `<p class="ans-k">What your agreement says</p><p>${esc(rupee(shortTxt(sent)))}</p>${proofBtn(`data-proof="${c.id}"`, 'Proof: ' + clauseLabel(c))}`;
    if (lvl !== 'low' && bad) h += `<p class="ans-k">Why it matters</p><p>${esc(bad.why)}</p>`;
    if (bad && bad.law && lvl !== 'low') h += `<p class="ans-law">${icon('landmark')}<span>${esc(bad.law)}</span></p>`;
    h += `<p class="ans-k">What you should do</p><p>${esc(todo)}${tip ? ' ' + esc(tip) : ''}</p>`;
    if (c && bad && bad.ask && lvl !== 'low') h += `<button type="button" class="btn btn-secondary btn-sm ans-req" data-req="${c.id}">${icon('copy')}Copy a polite request to ${esc(N.them.short)}</button>`;
    const orig = c ? topIssue(c) : null;
    if (c && orig && (!bad || orig.tag !== bad.tag) && (lvl === 'low' || lvl === 'perm' || lvl === 'no')) h += `<p class="ans-also">${icon('alert')}<span>The same clause also has a problem: <b>${esc(orig.tag)}</b>. ${esc(orig.why)}</span></p>`;
    return h;
  }
  function ask(label, query, must, prefer) {
    label = String(label).trim(); if (!label || !A) return;
    addMsg(esc(label), 'me');
    if (isRec() && !must) {
      const rh = recordAsk(label);
      if (rh) { addMsg(rh, 'bot'); return; }
      if (A.mode !== 'deed') { addMsg(recordFallback(), 'bot'); return; }
    }
    const q = query || label;
    const r = FP.answer(q, A, model);
    let h;
    if (r.special === 'hello') h = `<p>Hello. Ask me about any part of this agreement.</p>`;
    else if (r.special === 'verdict') {
      const top = importantList().slice(0, 3);
      h = `<p class="ans-v ${A.verdict.level}">${icon(RISK_ICON[A.verdict.level])}<b>${esc(A.verdict.text)}.</b></p>` + (top.length ? `<p>Get these changed first:</p><ul class="ans-list">${top.map(c => `<li><b>${esc((topIssue(c) || { tag: clauseLabel(c) }).tag)}</b> ${proofBtn(`data-proof="${c.id}"`, clauseLabel(c))}</li>`).join('')}</ul><p class="ans-k">What you should do</p><p>Send the requests to ${esc(people().them.short)} and sign only after the changes are written in.</p>` : '<p>No clause needs urgent changes. Read it once fully, then sign and keep a copy.</p>');
    } else if (r.special === 'law') {
      h = A.lawNotes.length ? `<p>What ${A.state.code === 'KA' ? 'Karnataka and Indian' : 'Indian'} law says about this agreement:</p><ul class="ans-list">${A.lawNotes.map((n, i) => `<li><b>${esc(n.title)}.</b> ${esc(n.text)} ${proofBtn(`data-law="${i}"`, n.cite)}</li>`).join('')}</ul>` : `<p>I did not find a specific legal rule to point out for this agreement.</p>`;
    } else if (r.special === 'who') {
      const P = A.parties.parties;
      h = P.length ? `<p>${esc(rupee(A.overview))}</p><ul class="ans-list">${P.map(p => `<li><b>${esc(p.name)}</b>: ${esc(p.roleLabel.toLowerCase())}${p.side === 'you' ? ' (likely you)' : ''}${p.relation ? ', ' + esc(p.relation) : ''}${p.age ? ', aged ' + p.age : ''}</li>`).join('')}</ul>` : `<p>The names are not clearly written in this document. Make sure both full names and addresses are filled in before signing.</p>`;
    } else if (r.special === 'missing') {
      h = A.missing.length ? `<p>These normal protections are not written in:</p><ul class="ans-list">${A.missing.map(m => `<li>${esc(m)}</li>`).join('')}</ul><p class="ans-k">What you should do</p><p>Ask for each of these to be added before you sign.</p>` : `<p>I did not find any common protection missing.</p>`;
    } else if (r.special === 'cost') {
      if (A.apr) h = `<p>You receive ${inr(A.apr.net)} after fees and repay ${A.apr.months} EMIs. That is like paying about <b>${(A.apr.apr * 100).toFixed(0)}% a year</b>.</p><p class="ans-k">What you should do</p><p>Ask the lender for the Key Fact Statement. RBI rules say it must show this yearly rate (APR).</p>`;
      else h = A.terms.length ? `<p>The amounts in this agreement:</p><ul class="ans-list">${A.terms.map(t => `<li>${esc(t.label)}: <b>${esc(rupee(t.value))}</b> ${proofBtn(`data-proof="${t.clause}"`, '')}</li>`).join('')}</ul>` : `<p>I could not find clear amounts in this document.</p>`;
    } else {
      let hits = r.hits.map(x => x.c).filter(c => !c.intro);
      if (must) {
        const ok = hits.filter(c => must.test(c.text));
        // nothing in the top answers: look at every clause, most serious first
        hits = ok.length ? ok : scored().filter(c => must.test(c.text)).sort((a, b) => b.risk.score - a.risk.score);
        if (prefer) { const pr = scored().filter(c => prefer.test(c.text) && must.test(c.text)); if (pr.length) hits = pr.sort((a, b) => hits.indexOf(a) - hits.indexOf(b)).concat(hits.filter(c => !pr.includes(c))); }
      }
      const c = hits[0] || null;
      h = answerCard(c, label + ' ' + q, must, prefer);
      if (c && hits[1] && hits[1].risk.level !== 'low') h += `<p class="small muted">Also related: ${proofBtn(`data-proof="${hits[1].id}"`, clauseLabel(hits[1]))}</p>`;
    }
    addMsg(h, 'bot');
  }
  $('#askForm').addEventListener('submit', e => { e.preventDefault(); const i = $('#askInput'); ask(i.value); i.value = ''; });

  /* ============================================================
     CREATE
     ============================================================ */
  const nm = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  $('#m-start').value = ymd(nm);
  function buildAgreement() {
    const g = id => $(id).value.trim();
    const F = {
      owner: g('#m-owner'), tenant: g('#m-tenant'), address: g('#m-address'), city: g('#m-city'),
      rent: val('#m-rent'), due: val('#m-due') || 5, dep: val('#m-dep') ?? 2, refund: val('#m-refund') || 15,
      hike: val('#m-hike') ?? 5, lock: val('#m-lock') ?? 0, notice: val('#m-notice') || 1, repair: val('#m-repair') ?? 1000
    };
    const start = g('#m-start') ? new Date(g('#m-start') + 'T00:00:00') : nm;
    const end = new Date(start); end.setMonth(end.getMonth() + 11); end.setDate(end.getDate() - 1);
    const furn = { unfurnished: 'unfurnished', semi: 'semi-furnished', full: 'fully furnished' }[$('#m-furn').value];
    const money = n => n ? `Rs. ${Math.round(n).toLocaleString('en-IN')} (Rupees ${words(n)} only)` : null;
    // tokens: {k:'label'} are filled from F or shown as placeholders
    const T = { owner: [F.owner, "owner's name"], tenant: [F.tenant, "tenant's name"], address: [F.address, 'property address'], city: [F.city, 'city'],
      rent: [money(F.rent), 'monthly rent'], deposit: [F.rent ? money(F.rent * F.dep) : null, 'deposit amount'] };
    const C = [
      ['Term', `This agreement is for a period of 11 months, from ${longDate(start)} to ${longDate(end)}. It may be renewed by a fresh written agreement signed by both parties.`],
      ['Rent', `The Tenant shall pay a monthly rent of {rent} on or before the ${ordinal(F.due)} day of each month by bank transfer or UPI. The Owner shall issue a receipt for every payment.`],
      ['Security deposit', `The Tenant has paid an interest-free refundable security deposit of {deposit}. The Owner shall refund it within ${F.refund} days of the Tenant handing over the keys, after deducting only unpaid rent, unpaid utility bills and the cost of damage beyond normal wear and tear, supported by bills.`],
      ['Utilities and maintenance', `Electricity and water charges shall be paid by the Tenant as per actual bills. The monthly society maintenance charges shall be paid by the ${$('#m-maint').value === 'owner' ? 'Owner' : 'Tenant'}.`],
      ['Repairs', `Minor repairs costing up to Rs. ${Math.round(F.repair).toLocaleString('en-IN')} each shall be done by the Tenant. Major and structural repairs, including plumbing, wiring and seepage, shall be carried out by the Owner at his own cost within 7 days of being informed in writing.`],
      ['Lock-in and notice', (F.lock ? `Neither party shall end this agreement during the first ${F.lock} month${F.lock > 1 ? 's' : ''}, except for a breach of its terms. ` : '') + `After that, either party may end this agreement by giving ${F.notice} month${F.notice > 1 ? 's' : ''}' prior written notice to the other party.`],
      ['Renewal', `On renewal, the rent may be increased by not more than ${F.hike}%, by mutual agreement of both parties in writing.`],
      ['Inspection', `The Owner may inspect the premises at a reasonable time after giving 24 hours' notice to the Tenant, except in an emergency.`],
      ['Use of premises', 'The premises shall be used only for residential purposes by the Tenant and family. The Tenant may receive guests in a reasonable manner.' + ($('#m-pets').checked ? ' Pets are allowed, provided they do not cause nuisance to neighbours.' : ' Pets may be kept only with the written consent of the Owner.')],
      ['Subletting', $('#m-sublet').checked ? 'The Tenant may sublet part of the premises only with the prior written consent of the Owner.' : 'The Tenant shall not sublet the premises.'],
      ['Furnishing', `The premises are let ${furn}. The fittings and furniture are listed in Annexure A, signed by both parties at the time of handover.`],
      ['Breach', 'If either party breaks a term of this agreement, the other party shall give written notice, and the agreement may be ended only if the breach is not remedied within 15 days of that notice.']
    ];
    if ($('#m-police').checked) C.push(['Police verification', 'The Owner shall complete the police verification of the Tenant as required in the city, and the Tenant shall provide ID proof and photographs for it.']);
    const isKA = /karnataka|bengaluru|bangalore|mysuru|mysore|mangaluru|mangalore|hubballi|hubli|dharwad|belagavi|kalaburagi|tumakuru|udupi|shivamogga|davanagere/i.test(F.city + ' ' + F.address);
    if (isKA) C.push(['Rent receipts', 'The Owner shall give the Tenant a written receipt for every payment of rent and other charges, or confirm each bank or UPI transfer in writing.']);
    C.push(['Stamp duty', (isKA ? 'This agreement is executed on e-stamp paper as required under the Karnataka Stamp Act, 1957. ' : '') + 'The stamp duty and registration charges, if any, for this agreement shall be shared equally by the Owner and the Tenant.']);
    C.push(['Jurisdiction', 'This agreement shall be governed by the laws of India, and the courts at {city} shall have jurisdiction.']);
    const intro = `This Rental Agreement is made on ${longDate(today)} between {owner} (the "Owner") and {tenant} (the "Tenant") in respect of the premises at {address} (the "premises").`;
    const fill = (s, html) => s.replace(/\{(\w+)\}/g, (m, k) => T[k][0] ? (html ? esc(T[k][0]) : T[k][0]) : (html ? `<span class="ph">${esc(T[k][1])}</span>` : `[${T[k][1]}]`));
    const fillHtml = s => fill(esc(s).replace(/\{(\w+)\}/g, '{$1}'), true);
    const missing = Object.keys(T).filter(k => !T[k][0]);
    return {
      F, missing,
      text: `RENTAL AGREEMENT\n\n${fill(intro)}\n\n` + C.map(([h, t], i) => `${i + 1}. ${h}: ${fill(t)}`).join('\n\n') + `\n\nSigned by the parties on the date written above.\n\nOwner: ${F.owner || '________________'}\nTenant: ${F.tenant || '________________'}\nWitness 1: ________________\nWitness 2: ________________`,
      html: `<h3>RENTAL AGREEMENT</h3><p>${fillHtml(intro)}</p>` + C.map(([h, t], i) => `<p><b>${i + 1}. ${esc(h)}.</b> ${fillHtml(t)}</p>`).join('') +
        `<p>Signed by the parties on the date written above.</p><div class="sig"><div>Owner${F.owner ? ': ' + esc(F.owner) : ''}</div><div>Tenant${F.tenant ? ': ' + esc(F.tenant) : ''}</div><div>Witness 1</div><div>Witness 2</div></div>`,
      word: `<h1>RENTAL AGREEMENT</h1><p>${esc(fill(intro))}</p>` + C.map(([h, t], i) => `<p><b>${i + 1}. ${esc(h)}.</b> ${esc(fill(t))}</p>`).join('') +
        `<p>Signed by the parties on the date written above.</p><br><table width="100%"><tr><td>Owner: ${esc(F.owner)}<br><br>Signature: ______________</td><td>Tenant: ${esc(F.tenant)}<br><br>Signature: ______________</td></tr><tr><td><br>Witness 1: ______________</td><td><br>Witness 2: ______________</td></tr></table>`
    };
  }
  function renderCreate() {
    const ag = buildAgreement();
    $('#makeDoc').innerHTML = ag.html;
    const st = $('#makeStatus');
    if (ag.missing.length) { st.className = 'badge medium'; st.innerHTML = `${icon('alert')}${ag.missing.length} detail${ag.missing.length > 1 ? 's' : ''} still to fill`; }
    else {
      const R = FP.analyse(ag.text, model);
      st.className = 'badge ' + R.verdict.level;
      st.innerHTML = `${icon(RISK_ICON[R.verdict.level])}${R.verdict.level === 'low' ? 'Balanced for both sides' : R.verdict.level === 'medium' ? 'Some terms favour one side' : 'Unbalanced terms'}`;
    }
    const notes = [];
    if (ag.F.dep > 2) notes.push('The Model Tenancy Act, 2021 caps residential deposits at two months’ rent in states that have adopted it.');
    if (ag.F.lock > 6) notes.push('A lock-in longer than 6 months is unusual for an 11-month agreement.');
    $('#makeNote').innerHTML = notes.map(n => `<p class="warnline">${icon('alert')}<span>${esc(n)}</span></p>`).join('');
  }
  $('#makeForm').addEventListener('input', renderCreate);
  $('#makeForm').addEventListener('submit', e => e.preventDefault());
  const needFilled = () => { const ag = buildAgreement(); if (ag.missing.length) { toast('Fill in all the details first'); return null; } return ag; };
  $('#makeCopy').addEventListener('click', () => { const ag = needFilled(); if (ag) copyText(ag.text, $('#makeNote')); });
  $('#makeDownload').addEventListener('click', () => { const ag = needFilled(); if (ag) download('Rental agreement - ' + ag.F.tenant + '.doc', ag.word); });
  $('#makePrint').addEventListener('click', () => { if (needFilled()) printPage(); });
  $('#makeCheck').addEventListener('click', () => { const ag = needFilled(); if (ag) { go('check'); runCheck(ag.text, 'Rental agreement (created here)', null); } });
  /* ============================================================
     LAND CHECK: can I buy this land?
     ============================================================ */
  async function readAny(file) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.pdf') || file.type === 'application/pdf') return readPdf(file);
    if (lower.endsWith('.docx')) return readDocx(file);
    if (/\.(txt|md|text)$/.test(lower) || (file.type || '').startsWith('text/')) return { text: await file.text(), pages: null };
    if (lower.endsWith('.doc')) throw new Error('Older .doc files cannot be read. Save it as .docx or PDF.');
    if ((file.type || '').startsWith('image/') || /\.(jpe?g|png|webp|bmp|gif)$/.test(lower)) return readImage(file);
    throw new Error('This file type is not supported. Use a PDF, Word (.docx), text file or a photo.');
  }
  const LC = { docs: [], ai: [], aiNote: '', seq: 0, R: null };
  const lcStatus = (msg, cls, busy) => { const el = $('#lcStatus'); el.className = 'status ' + (cls || ''); el.innerHTML = (busy ? '<span class="spin"></span>' : '') + esc(msg); };
  const LC_STATUS = { pending: ['Still pending', 'high'], closed: ['Closed', 'good'], unknown: ['Status not written', 'medium'], 'n/a': ['Type of land', 'high'] };
  function lcAdd(name, text, meta, opt = {}) {
    const d = { id: ++LC.seq, name, text, meta: meta || '', search: !!opt.search, site: opt.site || null };
    d.A = d.search ? { record: { id: 'search', label: 'Court search result', fields: [], flags: [] }, parties: { parties: [] } } : FP.analyse(text, model);
    LC.docs.push(d); LC.ai = []; LC.aiNote = ''; lcRun();
  }
  async function lcFiles(files) {
    for (const f of files) {
      lcStatus(`Reading ${f.name}…`, '', true);
      try { const r = await readAny(f); if (r.text.trim().split(/\s+/).length < 8) throw new Error(r.ocr ? 'very little text could be read from this scan; try a sharper photo' : 'very little text was found');
        lcAdd(f.name, r.text, [r.pages ? `${r.pages} page${r.pages > 1 ? 's' : ''}` : null, r.ocr ? 'scan read' : null].filter(Boolean).join(' · '));
      } catch (e) { lcStatus(`${f.name}: ${e.message || e}`, 'err'); return; }
    }
    lcStatus('');
  }
  function lcRun() {
    const box = $('#lcResult');
    $('#lcClear').hidden = !LC.docs.length;
    $('#lcDocs').innerHTML = LC.docs.length ? LC.docs.map(d => `<li><span class="ic">${icon(d.search ? 'shield' : 'file')}</span><div class="dn"><b>${esc(d.name)}</b><span>${esc(d.search ? 'Court search result' : (d.A.record && d.A.record.family !== 'contract' ? d.A.record.label : 'Other paper'))}${d.meta ? ' · ' + esc(d.meta) : ''}</span></div><button type="button" data-lcrm="${d.id}" aria-label="Remove ${esc(d.name)}">×</button></li>`).join('') : '<li class="muted small">No papers added yet.</li>';
    if (!LC.docs.length) { box.innerHTML = ''; LC.R = null; return; }
    const R = LC.R = FP.landCheck(LC.docs.map(d => ({ name: d.name, text: d.text, A: d.A, search: d.search, site: d.site })), Object.assign(landValues(), { aiItems: LC.ai }));
    const V = R.verdict, L = R.litigation, hi = R.issues.filter(x => x.level === 'high'), wa = R.issues.filter(x => x.level === 'warn'), inf = R.issues.filter(x => x.level === 'info');
    const docName = i => esc(LC.docs[i] ? LC.docs[i].name : '');
    const proof = (kind, i, label) => `<button type="button" class="proof-chip" data-lcproof="${kind}${i}">${icon('file')}<span>${esc(label || 'Show where it says this')}</span></button>`;
    const caseLink = x => { const c = (x.court || '') + ' ' + (x.caseNo || ''); const s = /high\s+court|w\.?p\.?|w\.?a\.?|r\.?s\.?a\.?|m\.?f\.?a\.?/i.test(c) ? 'hc' : /tahsildar|commissioner|rrt|rts|revenue/i.test(c) || x.k === 'mutation' ? 'rccms' : 'ecourts'; const S = R.searches.find(y => y.id === s); return S ? `<a class="btn btn-ghost btn-sm" href="${esc(S.url)}" target="_blank" rel="noopener noreferrer">${icon('ext')}Check it on ${esc(S.name.replace(/\s*\(.*\)/, ''))}</a>` : ''; };
    const litHtml = L.length ? L.map((x, i) => { const st = x.possible ? ['Possible match', 'medium'] : LC_STATUS[x.status] || LC_STATUS.unknown;
      return `<article class="lc-item ${x.level}"><h3>${esc(x.t)}<span class="badge ${st[1]}">${esc(st[0])}</span></h3><p>${esc(x.p)}</p>
        <div class="lc-meta">${x.caseNo ? `<span><b>Case:</b> ${esc(x.caseNo)}</span>` : ''}${x.court ? `<span><b>Court:</b> ${esc(x.court)}</span>` : ''}<span><b>Found in:</b> ${[...new Set(x.seen || [x.doc])].map(docName).join(', ')}${x.source === 'claude' ? ' (found by Claude, words checked)' : ''}</span></div>
        ${x.status === 'closed' ? `<p class="small">Get a certified copy of the final order. Check who won, and that no appeal was filed afterwards (an appeal is usually allowed within 30 to 90 days).</p>` : x.status === 'unknown' && !x.possible && x.k !== 'govt' && x.k !== 'ptcl' ? `<p class="small">The papers do not say whether this is over. Treat it as pending until you see the latest order.</p>` : ''}
        ${x.law ? `<p class="lc-law">${icon('landmark')}<span>${esc(x.law)}</span></p>` : ''}
        <div class="lc-foot">${x.at != null ? proof('L', i) : ''}${x.k !== 'govt' && x.k !== 'ptcl' ? caseLink(x) : ''}</div></article>`; }).join('')
      : `<p class="lc-none">${icon('ok-circle')} No court case, stay, attachment, acquisition or government claim is written in these papers.</p>`;
    const issueHtml = list => list.map(x => { const i = R.issues.indexOf(x); return `<article class="lc-item ${x.level}"><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p>${x.law ? `<p class="lc-law">${icon('landmark')}<span>${esc(x.law)}</span></p>` : ''}<div class="lc-foot"><span class="small muted">In ${docName(x.doc)}</span>${x.at != null ? proof('I', i) : ''}</div></article>`; }).join('');
    const S = R.searches.map((s, i) => { const res = s.result; const none = res.length && res.every(r => r.none), hits = res.reduce((a, r) => a + r.hits, 0);
      return `<div class="lc-search"><h4>${esc(s.name)}</h4><div class="who">${esc(s.who)}</div><p class="small">${esc(s.what)}</p>
        ${s.copy.length ? `<div class="chips">${s.copy.map(c => `<button type="button" class="lc-chip" data-copy="${esc(c)}" title="Copy">${esc(c)}</button>`).join('')}</div>` : ''}
        <div class="lc-foot"><a class="btn btn-primary btn-sm" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${icon('ext')}Open</a>${['ecourts', 'hc', 'rccms', 'ecindia'].includes(s.id) ? `<button type="button" class="btn btn-ghost btn-sm" data-lcnone="${s.id}">It showed no case</button>` : ''}</div>
        ${['ecourts', 'hc', 'rccms', 'ecindia', 'kanoon'].includes(s.id) ? `<textarea data-lcpaste="${s.id}" placeholder="Paste what the site showed (select all, copy, paste)"></textarea><button type="button" class="btn btn-secondary btn-sm" data-lcadd="${s.id}">Add this result</button>` : ''}
        ${res.length ? `<div class="lc-res ${none ? 'ok' : hits ? 'bad' : 'todo'}">${none ? 'Checked: no case found' : hits ? `${hits} possible case${hits > 1 ? 's' : ''} found. See above` : 'Result added. FinePrint could not tell; read it yourself'}</div>` : ''}</div>`; }).join('');
    const counts = [[L.filter(x => x.block).length, 'serious court or land claims', 'high'], [hi.length, 'serious paper problems', 'high'], [wa.length + L.filter(x => !x.block).length, 'things to check', 'medium'], [R.need.length, 'papers missing', 'info']].filter(c => c[0]);
    box.innerHTML = `<div class="lc-verdict ${V.level}"><span class="vk">${V.level === 'red' ? 'Not safe yet' : V.level === 'amber' ? 'Check first' : 'Looks good'}</span><h2>${esc(V.title)}</h2><p>${esc(V.text)}</p>
        <div class="lc-counts">${counts.map(c => `<span class="badge ${c[2]}">${c[0]} ${esc(c[1])}</span>`).join('')}${R.facts.survey ? `<span class="badge info">Survey ${esc(R.facts.survey)}${R.facts.village ? ', ' + esc(R.facts.village) : ''}</span>` : ''}</div></div>
      <section class="lc-sec"><h2>Court cases and claims on the land</h2><p class="muted small">Read from every paper you added, in English and Kannada.</p>${litHtml}
        ${R.assurances.length ? `<p class="small muted">${icon('alert')} The deed says there is no litigation. That is the seller's promise, not proof. The court searches below are how you check it. ${proof('S', 0, 'Show the promise')}</p>` : ''}</section>
      ${hi.length || wa.length ? `<section class="lc-sec"><h2>Problems in the papers</h2><p class="muted small">Do the papers agree with each other, and is anything else wrong?</p>${issueHtml(hi)}${issueHtml(wa)}</section>` : ''}
      ${R.need.length ? `<section class="lc-sec"><h2>Papers still missing</h2><p class="muted small">Add these to make the check complete.</p><ul class="clean missing-list">${R.need.map(n => `<li>${icon('alert')}<span>${esc(n.t)}</span>${FP.PORTALS[n.portal] && FP.PORTALS[n.portal].url ? ` <a class="btn btn-ghost btn-sm" href="${esc(FP.PORTALS[n.portal].url)}" target="_blank" rel="noopener noreferrer">Get it</a>` : ''}</li>`).join('')}</ul></section>` : ''}
      ${inf.length ? `<section class="lc-sec"><h2>Good to know</h2>${issueHtml(inf)}</section>` : ''}
      <section class="lc-sec"><h2>Search the courts</h2><p class="muted small">Many cases, especially in district and taluk courts, are never written on the RTC or EC. These sites have a captcha, so open each one, search with the details below (tap to copy), then paste what it showed. FinePrint adds it to the verdict.</p><div class="lc-searches">${S}</div></section>
      <section class="lc-sec" id="lcAiSec" hidden><div class="lc-ai"><h2 class="h3">Ask Claude to read the papers again</h2><p class="small">Claude reads every paper once more for anything about cases or claims that the rules missed, such as unusual wording or a poor scan. FinePrint keeps a finding only if its exact words are found in your paper. This uses your Claude account.</p><div class="lc-foot"><button type="button" class="btn btn-secondary btn-sm" id="lcAiBtn">Double-check with Claude</button><span class="small" id="lcAiNote">${esc(LC.aiNote)}</span></div></div></section>`;
    lcSampler().then(s => { const sec = $('#lcAiSec'); if (sec) sec.hidden = !s; });
  }
  let lcSampleP = null;
  function lcSampler() { if (!lcSampleP) lcSampleP = (window.claude && typeof window.claude.use === 'function') ? Promise.resolve(window.claude.use('sample')).catch(() => null) : Promise.resolve(null); return lcSampleP; }
  // where are these exact words in the paper? (ignores spacing and case)
  function findQuote(text, quote) {
    const map = []; let flat = '';
    for (let i = 0; i < text.length; i++) { const c = text[i]; if (/\s/.test(c)) { if (flat && flat[flat.length - 1] !== ' ') { flat += ' '; map.push(i); } } else { flat += c.toLowerCase(); map.push(i); } }
    const q = String(quote || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/^["'“‘]+|["'”’.…]+$/g, '');
    if (q.length < 8) return null;
    for (const part of [q, q.slice(0, 60), q.slice(-60)]) { const k = flat.indexOf(part); if (k >= 0 && part.length >= 12) return { at: map[k], len: Math.max(1, map[Math.min(k + part.length, map.length - 1)] - map[k]) }; }
    return null;
  }
  async function lcAskClaude() {
    const sample = await lcSampler(), btn = $('#lcAiBtn'), note = $('#lcAiNote'); if (!sample || !btn) return;
    const papers = LC.docs.map((d, i) => ({ d, i })).filter(x => !x.d.search);
    const kinds = FP.LIT_KINDS.map(k => k.k).join('|');
    const prompt = `You are checking land papers from Karnataka, India, for a buyer. Find every place where a paper says there is a court case, revenue court dispute, stay or injunction, attachment, lis pendens, land acquisition notification, government/granted/PTCL/inam land, bank recovery (SARFAESI/DRT/auction), tenancy claim, partition suit, specific performance suit, title challenge, police case or caveat about this land. Papers may be in English or Kannada.
Rules: report only what is actually written. Do NOT report promises that there is no case (for example "free from litigation"). Copy the quote exactly as written in the paper, 8 to 40 words, without changing spelling. If nothing is found, return {"findings": []}.
Reply with only JSON: {"findings":[{"doc": <paper number>, "quote": "<exact words>", "kind": "<one of ${kinds}>", "case_number": "<or empty>", "court": "<or empty>", "status": "pending|closed|unknown", "why": "<one short sentence in simple English>"}]}

${papers.map(({ d, i }) => `=== PAPER ${i + 1}: ${d.name} ===\n${d.text.slice(0, 14000)}`).join('\n\n')}`;
    btn.disabled = true; note.textContent = 'Claude is reading the papers… this can take up to a minute.';
    try {
      const out = await sample.json(prompt, { modelTier: 'default' });
      const list = Array.isArray(out && out.findings) ? out.findings : [];
      let kept = 0, dropped = 0, dup = 0; const items = [];
      for (const f of list) {
        const di = (+f.doc || 0) - 1, d = LC.docs[di]; if (!d || d.search) { dropped++; continue; }
        const loc = findQuote(d.text, f.quote); if (!loc) { dropped++; continue; }
        const known = LC.R && LC.R.litigation.some(x => x.doc === di && x.at != null && Math.abs(x.at - loc.at) < 220);
        if (known) { dup++; continue; }
        const k = FP.LIT_KINDS.some(x => x.k === f.kind) ? f.kind : 'case';
        items.push(FP.litItem(k, { doc: di, at: loc.at, len: loc.len, caseNo: f.case_number ? String(f.case_number).slice(0, 40) : null, court: f.court ? String(f.court).slice(0, 80) : null, status: f.status, quote: String(f.quote).slice(0, 300), why: f.why ? String(f.why).slice(0, 200) : null })); kept++;
      }
      LC.ai = items;
      LC.aiNote = `Claude found ${list.length} point${list.length === 1 ? '' : 's'}: ${kept} new, ${dup} already found, ${dropped} dropped because the words were not in the paper.`;
      lcRun();
    } catch (e) {
      const c = e && e.code;
      note.textContent = c === 'not_granted' || c === 'sampling_disabled' ? 'Claude is not available here.' : c === 'rate_limited' ? 'Too many requests. Try again in a few minutes.' : c === 'cancelled' ? '' : 'Claude could not finish. Try again.';
      if (c === 'not_granted' || c === 'sampling_disabled') { const s = $('#lcAiSec'); if (s) s.hidden = true; }
    } finally { if ($('#lcAiBtn')) $('#lcAiBtn').disabled = false; }
  }
  function lcProofHtml(text, at, len, title, note) {
    const a = Math.max(0, at - 220), b = Math.min(text.length, at + len + 220);
    return `<blockquote class="proof-quote text-ctx">${esc((a > 0 ? '…' : '') + text.slice(a, at))}<mark>${esc(text.slice(at, at + len))}</mark>${esc(text.slice(at + len, b) + (b < text.length ? '…' : ''))}</blockquote>`;
  }
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-lcproof],[data-lcrm],[data-lcadd],[data-lcnone],#lcAiBtn'); if (!t) return;
    if (t.id === 'lcAiBtn') { lcAskClaude(); return; }
    if (t.dataset.lcrm) { LC.docs = LC.docs.filter(d => d.id !== +t.dataset.lcrm); LC.ai = []; lcRun(); return; }
    if (t.dataset.lcadd || t.dataset.lcnone) {
      const id = t.dataset.lcadd || t.dataset.lcnone, S = FP.SEARCHES.find(s => s.id === id);
      const txt = t.dataset.lcnone ? `No records found (you checked ${S.name} and it showed no case).` : (document.querySelector(`[data-lcpaste="${id}"]`) || {}).value || '';
      if (txt.trim().length < 6) { toast('Paste what the site showed first.'); return; }
      lcAdd(`${S.name}: search result`, txt, t.dataset.lcnone ? 'you said: no case' : 'pasted', { search: true, site: id }); toast('Added to the check.'); return;
    }
    const k = t.dataset.lcproof, i = +k.slice(1), R = LC.R; if (!R) return;
    const it = k[0] === 'L' ? R.litigation[i] : k[0] === 'I' ? R.issues[i] : R.assurances[i]; if (!it || it.at == null) return;
    const d = LC.docs[it.doc]; if (!d) return;
    let html = `<span class="proof-k">From ${esc(d.name)}</span><h2 id="proofTitle">${esc(it.t || it.title || 'The seller\'s promise')}</h2>` + lcProofHtml(d.text, it.at, it.len || 1);
    if (it.also && LC.docs[it.also.doc]) html += `<span class="proof-k" style="margin-top:12px;display:block">Compare with ${esc(LC.docs[it.also.doc].name)}</span>` + lcProofHtml(LC.docs[it.also.doc].text, it.also.at, it.also.len || 1);
    const note = it.p || it.text || (k[0] === 'S' ? 'A promise in the deed that there is no case. It does not prove there is none.' : '');
    if (note) html += `<div class="plain"><span class="label">What this means</span>${esc(note)}${it.why ? ' Claude: ' + esc(it.why) : ''}</div>`;
    html += `<p class="small muted proof-note">The highlighted words are exactly where FinePrint read this. It is a guide, not legal advice.</p>`;
    openProof(html);
  });
  $('#lcFiles').addEventListener('change', e => { lcFiles([...e.target.files]); e.target.value = ''; });
  $('#lcPasteAdd').addEventListener('click', () => { const t = $('#lcPaste').value.trim(); if (t.split(/\s+/).length < 8) { lcStatus('Paste the full text of the paper.', 'err'); return; } lcAdd($('#lcPasteName').value.trim() || `Pasted paper ${LC.docs.length + 1}`, t, 'pasted'); $('#lcPaste').value = ''; $('#lcPasteName').value = ''; lcStatus(''); });
  $('#lcClear').addEventListener('click', () => { LC.docs = []; LC.ai = []; lcRun(); });
  const lcDrop = $('#lcDrop'); lcDrop.addEventListener('dragover', () => lcDrop.classList.add('over')); lcDrop.addEventListener('dragleave', () => lcDrop.classList.remove('over'));
  window.__fpLandCheck = { add: lcAdd, files: lcFiles, state: LC };

  onShow.create = renderCreate;
  onShow.landcheck = () => setTimeout(() => { try { prewarmOcr(); } catch (e) {} }, 1500);
  onShow.check = () => setTimeout(() => { try { prewarmOcr(); } catch (e) {} }, 1500);

  /* ============================================================
     STATE DATA (typical rates, November 2026)
     ============================================================ */
  const STATES = {
    DL: { name: 'Delhi', m: 6, f: 4, j: 5, reg: 1, note: 'Women 4%, joint (man and woman) 5%.',
      igr: 'https://revenue.delhi.gov.in', rera: 'https://rera.delhi.gov.in', rent: 'Register the agreement if it is for more than 11 months. Registered rent agreements attract stamp duty of about 2% of the average annual rent.' },
    GJ: { name: 'Gujarat', m: 4.9, f: 4.9, reg: 1, regF: 0, note: 'No registration fee for women buyers.',
      igr: 'https://garvi.gujarat.gov.in', rera: 'https://gujrera.gujarat.gov.in', rent: 'Register the agreement if it is for more than 11 months.' },
    KA: { name: 'Karnataka', m: 5, f: 5, reg: 2, slab: true, cess: 0.12, note: 'Stamp duty is 2% up to \u20b920 lakh, 3% from \u20b920 to 45 lakh and 5% above \u20b945 lakh, plus about 12% of the duty as cess and surcharge. The registration fee is 2% from 31 August 2025.',
      igr: 'https://kaveri.karnataka.gov.in', rera: 'https://rera.karnataka.gov.in', rent: 'Up to 11 months: use an e-stamp certificate; stamp duty for a home rental of up to one year is capped at \u20b9500 (Karnataka Stamp Act, Article 30) and registration is optional. More than one year: registration on Kaveri 2.0 at the Sub-Registrar office is compulsory. Karnataka sets no legal limit on the deposit. The Karnataka Rent Act covers only homes rented at up to \u20b93,500 a month in cities (\u20b92,000 elsewhere), so for most city flats your agreement decides your rights.' },
    KL: { name: 'Kerala', m: 8, f: 8, reg: 2, note: 'Among the highest rates in India.',
      igr: 'https://keralaregistration.gov.in', rera: 'https://rera.kerala.gov.in', rent: 'Register the agreement if it is for more than 11 months.' },
    MH: { name: 'Maharashtra', m: 6, f: 5, reg: 1, regCap: 30000, note: 'Includes the 1% metro cess that applies in Mumbai and most cities. Women buying in their own name get a 1% concession. Registration fee is capped at ₹30,000.',
      igr: 'https://igrmaharashtra.gov.in', rera: 'https://maharera.maharashtra.gov.in', rent: 'Every leave-and-licence agreement must be registered, whatever its length. Online registration with Aadhaar is available on the IGR portal.' },
    TN: { name: 'Tamil Nadu', m: 7, f: 7, reg: 1, note: 'Sources differ on the current registration fee; confirm it on TNREGINET.',
      igr: 'https://tnreginet.gov.in', rera: 'https://rera.tn.gov.in', rent: 'Every tenancy agreement must be registered with the Rent Authority under the Tamil Nadu tenancy law, whatever its length.' },
    TG: { name: 'Telangana', m: 4, f: 4, reg: 0.5, note: 'A transfer duty of about 1.5% may also apply in urban areas.',
      igr: 'https://registration.telangana.gov.in', rera: 'https://rera.telangana.gov.in', rent: 'Register the agreement if it is for more than 11 months.' },
    UP: { name: 'Uttar Pradesh', m: 7, f: 6, reg: 1, note: 'Women get a 1% concession, subject to conditions.',
      igr: 'https://igrsup.gov.in', rera: 'https://www.up-rera.in', rent: 'Under the Uttar Pradesh Urban Premises Tenancy Act, 2021, agreements for more than 11 months must be registered.' },
    OT: { name: 'Other state', m: null, f: null, reg: null, note: 'Enter your state’s rates. Most states charge 4% to 8% stamp duty and about 1% registration fee.',
      igr: null, rera: null, rent: 'Register the agreement if it is for more than 11 months (Registration Act, 1908, Section 17). Your state may have additional rules.' }
  };
  const stateOpts = '<option value="">Select your state</option>' + Object.entries(STATES).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join('');
  const extLink = (u, label) => `<a class="extlink" href="${u}" target="_blank" rel="noopener">${esc(label || u.replace(/^https?:\/\/(www\.)?/, ''))}${icon('ext')}</a>`;

  /* ============================================================
     REGISTER
     ============================================================ */
  $('#regState').innerHTML = stateOpts;
  function renderReg() {
    const k = $('#regState').value, st = STATES[k];
    if (!st) { $('#regInfo').innerHTML = `<dd class="muted" style="margin-top:14px">Choose a state to see its registration rules and official websites.</dd>`; return; }
    $('#regInfo').innerHTML = `<dt>Rental agreements</dt><dd>${esc(st.rent)}</dd>
      <dt>Stamp duty and registration</dt><dd>${st.igr ? extLink(st.igr) : 'Search for your state’s IGR (Inspector General of Registration) website.'}</dd>
      <dt>RERA, for new projects</dt><dd>${st.rera ? extLink(st.rera) : 'Search for your state’s RERA website.'}</dd>
      ${st.m != null ? `<dt>Stamp duty on buying</dt><dd>About ${st.m}% for men, ${st.f}% for women, plus about ${st.reg}% registration. ${esc(st.note)} <a href="#calculators">Estimate the cost</a>.</dd>` : ''}`;
    store.set('state', k);
  }
  $('#regState').addEventListener('change', renderReg);
  $$('#regTabs button').forEach(b => b.addEventListener('click', () => {
    $$('#regTabs button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    $('#regRent').hidden = b.dataset.t !== 'rent'; $('#regBuy').hidden = b.dataset.t !== 'buy';
  }));

  /* ============================================================
     CALCULATORS
     ============================================================ */
  $$('#calcTabs button').forEach(b => b.addEventListener('click', () => {
    $$('#calcTabs button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    $$('[data-calc]').forEach(p => { p.hidden = p.dataset.calc !== b.dataset.c; });
  }));
  const rows = list => `<dl class="rows">${list.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const waiting = (title, msg) => `<div class="eyebrow">${title}</div><p class="placeholder-result">${msg}</p>`;

  // stamp duty
  $('#sd-state').innerHTML = stateOpts;
  const kaSlab = v => v <= 2000000 ? 2 : v <= 4500000 ? 3 : 5;
  let sdManual = false;
  $('#sd-rate').addEventListener('input', () => { sdManual = true; });
  function presetSD() {
    sdManual = false;
    const st = STATES[$('#sd-state').value], b = $('#sd-buyer').value;
    if (st && st.m != null) {
      $('#sd-rate').value = b === 'm' ? st.m : b === 'f' ? st.f : (st.j ?? +((st.m + st.f) / 2).toFixed(2));
      $('#sd-reg').value = b === 'f' && st.regF !== undefined ? st.regF : st.reg;
    } else if (st) { $('#sd-rate').value = ''; $('#sd-reg').value = ''; }
    calcSD();
  }
  function calcSD() {
    const st = STATES[$('#sd-state').value];
    const price = val('#sd-price'), circle = val('#sd-circle') || 0, rate = val('#sd-rate'), regp = val('#sd-reg');
    if (!st || !price || rate == null || regp == null) { $('#sd-out').innerHTML = waiting('Total payable', 'Select your state and enter the price of the property.'); return; }
    let base = Math.max(price, circle), r = rate;
    if (st.slab && !sdManual) { r = kaSlab(base); $('#sd-rate').value = r; }
    const sd = base * r / 100, cess = st.cess ? sd * st.cess : 0;
    let reg = base * regp / 100; if (st.regCap) reg = Math.min(reg, st.regCap);
    $('#sd-out').innerHTML = `<div class="eyebrow">Stamp duty + registration${cess ? ' + cess' : ''}</div><div class="big">${inr(sd + reg + cess)}</div>
      ${rows([['Value used' + (circle > price ? ' (government value is higher)' : ''), inr(base)], [`Stamp duty at ${r}%`, inr(sd)]].concat(cess ? [['Cess and surcharge (about)', inr(cess)]] : []).concat([['Registration fee at ' + regp + '%' + (st.regCap && base * regp / 100 > st.regCap ? ' (capped)' : ''), inr(reg)], ['Total cost of the property', inr(price + sd + reg + cess)]]))}
      ${st.note ? `<p class="fineprint-note">${esc(st.note)}</p>` : ''}
      <p class="fineprint-note">Typical rates as of November 2026. Confirm the exact amount on ${st.igr ? extLink(st.igr, 'the official portal') : 'your state’s official portal'} before paying.</p>`;
  }
  $('#sd-state').addEventListener('change', presetSD); $('#sd-buyer').addEventListener('change', presetSD);
  ['#sd-price', '#sd-circle', '#sd-rate', '#sd-reg'].forEach(id => $(id).addEventListener('input', calcSD));

  // EMI
  function calcEMI() {
    const P = val('#emi-p'), R = val('#emi-r'), Y = val('#emi-y');
    if (!P || R == null || !Y) { $('#emi-out').innerHTML = waiting('Monthly EMI', 'Enter the loan amount, interest rate and tenure.'); return; }
    const r = R / 1200, n = Math.round(Y * 12);
    const emi = r ? P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : P / n, total = emi * n, interest = total - P;
    $('#emi-out').innerHTML = `<div class="eyebrow">Monthly EMI</div><div class="big">${inr(emi)}</div>
      <div class="split" role="img" aria-label="Principal ${Math.round(P / total * 100)} percent, interest ${Math.round(interest / total * 100)} percent"><i class="a" style="width:${P / total * 100}%"></i><i class="b" style="width:${interest / total * 100}%"></i></div>
      <div class="legend"><span>Principal ${Math.round(P / total * 100)}%</span><span class="b">Interest ${Math.round(interest / total * 100)}%</span></div>
      ${rows([['Loan amount', inr(P)], ['Total interest', inr(interest)], ['Total amount payable', inr(total)], ['Suggested take-home pay', inr(emi / 0.4) + ' a month']])}
      <p class="fineprint-note">Suggested take-home pay keeps the EMI under 40% of income, a limit many banks use.</p>`;
  }
  ['#emi-p', '#emi-r', '#emi-y'].forEach(id => $(id).addEventListener('input', calcEMI));

  // APR
  function calcAPR() {
    const P = val('#apr-p'), fee = val('#apr-fee') || 0, emi = val('#apr-emi'), n = val('#apr-n');
    if (!P || !emi || !n) { $('#apr-out').innerHTML = waiting('Real yearly rate (APR)', 'Enter the loan amount, EMI and number of EMIs.'); return; }
    const r = FP.computeAPR(P, emi, Math.round(n), fee);
    if (!r) { $('#apr-out').innerHTML = `<div class="eyebrow">Real yearly rate (APR)</div><p class="placeholder-result">The EMIs add up to less than the amount you receive. Check the numbers.</p>`; return; }
    const apr = r.apr * 100, cls = apr > 36 ? 'high' : apr > 18 ? 'medium' : 'low';
    $('#apr-out').innerHTML = `<div class="eyebrow">Real yearly rate (APR)</div><div class="big">${apr.toFixed(1)}% <small>a year</small></div>
      ${rows([['You receive (after fee and 18% GST)', inr(r.net)], ['You repay in total', inr(emi * n)], ['Total cost of borrowing', inr(emi * n - r.net)]])}
      <div class="callout ${cls}">${cls === 'high' ? 'Very expensive. Compare with a bank personal loan before you sign.' : cls === 'medium' ? 'On the expensive side. Check whether your bank offers a lower rate.' : 'Within the usual range for personal loans.'}</div>
      <p class="fineprint-note">RBI-regulated lenders must show the APR in a Key Fact Statement before you sign. If they do not, ask for it.</p>`;
  }
  ['#apr-p', '#apr-fee', '#apr-emi', '#apr-n'].forEach(id => $(id).addEventListener('input', calcAPR));

  // deposit
  function calcDep() {
    const rent = val('#dep-rent'), d = val('#dep-amt');
    if (!rent || d == null) { $('#dep-out').innerHTML = waiting('Deposit', 'Enter the monthly rent and the deposit you have been asked for.'); return; }
    const m = d / rent, cls = m > 6 ? 'high' : m > 3 ? 'medium' : 'low';
    $('#dep-out').innerHTML = `<div class="eyebrow">Deposit equals</div><div class="big">${m.toFixed(1)} <small>months of rent</small></div>
      <div class="callout ${cls}">${cls === 'high' ? 'Very high. Try to bring it down to two or three months’ rent.' : cls === 'medium' ? 'Above the two-month limit in the Model Tenancy Act. Common in some cities, but worth negotiating.' : 'Fair.'}</div>
      ${rows([['Two months’ rent', inr(rent * 2)], ['Difference from your deposit', d > rent * 2 ? inr(d - rent * 2) + ' more' : 'Within limit']])}
      <p class="fineprint-note">The Model Tenancy Act, 2021 caps residential deposits at two months’ rent in states that adopt it. Whatever you pay, get a receipt and a refund deadline in writing.</p>`;
  }
  ['#dep-rent', '#dep-amt'].forEach(id => $(id).addEventListener('input', calcDep));

  // rent receipts
  const fy = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  $('#rr-from').value = `${fy}-04`; $('#rr-to').value = ym(today);
  function rrMonths() {
    if (!$('#rr-from').value || !$('#rr-to').value) return [];
    let [y, m] = $('#rr-from').value.split('-').map(Number); const [ty, tm] = $('#rr-to').value.split('-').map(Number);
    const out = []; while ((y < ty || (y === ty && m <= tm)) && out.length < 24) { out.push(new Date(y, m - 1, 1)); m++; if (m > 12) { m = 1; y++; } }
    return out;
  }
  function rrData() {
    const g = id => $(id).value.trim();
    return { tenant: g('#rr-tenant'), owner: g('#rr-owner'), pan: g('#rr-pan').toUpperCase(), rent: val('#rr-rent'), addr: g('#rr-addr'), mode: $('#rr-mode').value, months: rrMonths() };
  }
  const monthName = d => d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  function renderRR() {
    const D = rrData(), warn = [];
    if (D.rent && D.rent * 12 > 100000 && !/^[A-Z]{5}\d{4}[A-Z]$/.test(D.pan)) warn.push('Yearly rent is above ₹1 lakh, so the owner’s PAN is needed for HRA. If the owner has no PAN, attach a signed declaration from them.');
    if (D.mode === 'Cash' && D.rent > 5000) warn.push('For cash payments above ₹5,000, the owner should sign across a ₹1 revenue stamp on each receipt.');
    $('#rr-warn').innerHTML = warn.map(w => `<p class="warnline">${icon('alert')}<span>${esc(w)}</span></p>`).join('');
    if (!D.tenant || !D.owner || !D.rent || !D.addr || !D.months.length) { $('#rr-out').innerHTML = `<div class="card card-pad"><p class="placeholder-result">Fill in the tenant, owner, rent, address and months to generate receipts.</p></div>`; return; }
    $('#rr-out').innerHTML = D.months.map((d, i) => `<div class="receipt"><div class="rh"><b>Rent receipt</b><span>No. ${String(i + 1).padStart(2, '0')} · ${monthName(d)}</span></div>
      <p>Received from <b>${esc(D.tenant)}</b> the sum of</p><div class="amt">${inr(D.rent)}</div><p>(Rupees ${words(D.rent)} only) by ${esc(D.mode.toLowerCase())}, towards rent for <b>${monthName(d)}</b> for the property at ${esc(D.addr)}.</p>
      <div class="sign"><span>Date</span>${D.mode === 'Cash' && D.rent > 5000 ? '<div class="stampbox">Revenue stamp</div>' : ''}<span>${esc(D.owner)}${D.pan ? '<br>PAN ' + esc(D.pan) : ''}</span></div></div>`).join('');
  }
  ['#rr-tenant', '#rr-owner', '#rr-pan', '#rr-rent', '#rr-addr', '#rr-from', '#rr-to', '#rr-mode'].forEach(id => $(id).addEventListener('input', renderRR));
  const rrReady = () => { const D = rrData(); if (!D.tenant || !D.owner || !D.rent || !D.addr || !D.months.length) { toast('Fill in all the details first'); return null; } return D; };
  $('#rr-print').addEventListener('click', () => { if (rrReady()) printPage(); });
  $('#rr-copy').addEventListener('click', () => {
    const D = rrReady(); if (!D) return;
    copyText(D.months.map((d, i) => `RENT RECEIPT No. ${i + 1}\nReceived from ${D.tenant} the sum of Rs. ${D.rent.toLocaleString('en-IN')} (Rupees ${words(D.rent)} only) by ${D.mode.toLowerCase()} towards rent for ${monthName(d)} for the property at ${D.addr}.\n\nOwner: ${D.owner}${D.pan ? ' (PAN ' + D.pan + ')' : ''}\nSignature: ____________    Date: ____________`).join('\n\n-----\n\n'), $('#rr-note'));
  });
  $('#rr-download').addEventListener('click', () => {
    const D = rrReady(); if (!D) return;
    download('Rent receipts - ' + D.tenant + '.doc', D.months.map((d, i) => `<div class="r"><p><b>RENT RECEIPT</b> &nbsp; No. ${i + 1}</p><p>Received from <b>${esc(D.tenant)}</b> the sum of <b>Rs. ${D.rent.toLocaleString('en-IN')}</b> (Rupees ${words(D.rent)} only) by ${esc(D.mode.toLowerCase())} towards rent for <b>${monthName(d)}</b> for the property at ${esc(D.addr)}.</p><p>Owner: ${esc(D.owner)}${D.pan ? ' &nbsp; PAN: ' + esc(D.pan) : ''}</p><p>Signature: ______________ &nbsp;&nbsp; Date: ______________</p></div>`).join(''));
  });

  /* ============================================================
     CHECKLISTS
     ============================================================ */
  const LISTS = {
    rent: { label: 'Renting a home', groups: [
      ['Before you pay anything', [
        ['Meet the actual owner', 'Ask for the owner’s ID and a recent electricity bill or property tax receipt in their name. Be careful with anyone who wants an advance by UPI before showing the home.'],
        ['Visit at different times of day', 'Check water supply, mobile network, parking and noise in the morning and evening.'],
        ['Agree the deposit in writing', 'Two to three months’ rent is fair in most cities. Make sure the refund deadline is in the agreement.']]],
      ['The agreement', [
        ['Check it with FinePrint', 'Upload it on the Check agreement page and ask for changes to high-risk clauses.'],
        ['Lock-in binds both sides', 'If you cannot leave for six months, the owner should not be able to ask you to leave either.'],
        ['Notice before visits', 'The owner should give notice, such as 24 hours, before entering.'],
        ['Repairs are clearly divided', 'Owner: major and structural repairs. Tenant: small day-to-day repairs.'],
        ['Correct stamp paper and signatures', 'Both parties sign every page, with two witnesses. Register it if your state requires it.']]],
      ['Moving in', [
        ['Inventory with photos', 'List every fan, light and appliance, and photograph walls and floors. Both parties sign the list.'],
        ['Meter readings', 'Photograph electricity, water and gas meters on the first day.'],
        ['Pay by bank transfer or UPI', 'Avoid cash. Keep monthly rent receipts for your HRA claim.'],
        ['Police verification', 'The owner usually files it. Keep a copy of the acknowledgement.']]],
      ['Moving out', [
        ['Give written notice on time', 'Email or WhatsApp is fine as proof. Keep a copy.'],
        ['Joint inspection', 'Walk through the home with the owner and compare with the move-in photos.'],
        ['Deposit refund in writing', 'Ask for an itemised list of deductions with bills, and the refund date.']]]
    ] },
    owner: { label: 'Renting out your home', groups: [
      ['Choosing a tenant', [
        ['Verify identity and work', 'Aadhaar or passport, an employer ID or offer letter, and a previous landlord’s contact.'],
        ['Police verification', 'Required in many cities. File it online on your state or city police portal before move-in.']]],
      ['Paperwork', [
        ['Use a fair agreement', 'Balanced terms lead to fewer disputes. You can create one on this site.'],
        ['Correct stamp duty and registration', 'An under-stamped agreement can attract a penalty and is weak evidence in court.'],
        ['Inventory annexure', 'List furniture and fittings with photos, signed by the tenant.'],
        ['Rent receipts and income tax', 'Give receipts every month. Rental income is taxable; tenants paying over ₹1 lakh a year need your PAN.']]],
      ['During the tenancy', [
        ['Give notice before visits', 'Visiting without notice is the most common complaint from tenants.'],
        ['Fix major repairs quickly', 'Structural, plumbing and wiring repairs are normally the owner’s responsibility.'],
        ['Refund the deposit on time', 'Deduct only unpaid dues and real damage, with bills.']]]
    ] },
    buy: { label: 'Buying a flat or house', groups: [
      ['The project and builder', [
        ['RERA registration', 'Find the project on your state’s RERA website. Match the registration number, completion date and builder’s name with the brochure.'],
        ['Builder’s track record', 'Visit earlier projects and check complaints and delays on the RERA website.'],
        ['Approvals', 'Approved building plan and commencement certificate; for ready flats, the occupancy or completion certificate.']]],
      ['The title', [
        ['Title deed chain', 'Ideally 30 years of ownership history, showing how the property passed from each owner to the next.'],
        ['Encumbrance certificate', 'From the Sub-Registrar office. It shows any loans or legal charges registered on the property.'],
        ['Property tax and khata in the seller’s name', 'Paid up to date, with no dues.'],
        ['Society NOC for a resale flat', 'And confirmation that there are no pending maintenance dues.'],
        ['Lawyer’s title report', 'A title search by an advocate costs little compared with the price of the home.']]],
      ['Money', [
        ['Loan sanction before signing', 'The bank’s own legal check of the property is a useful second opinion.'],
        ['Budget for stamp duty, registration and GST', 'Use the stamp duty calculator. GST applies only to flats under construction.'],
        ['Pay only by bank transfer', 'Never in cash. Keep every receipt.']]],
      ['Registration and after', [
        ['Check the agreement for sale', 'Look for penalties, delay compensation and cancellation terms. Upload it to FinePrint.'],
        ['Register the sale deed', 'At the Sub-Registrar office with two witnesses, Aadhaar and PAN.'],
        ['Mutation and utilities', 'Move property tax, electricity and water connections to your name.']]]
    ] }
  };
  let listKey = 'rent';
  $('#clTabs').innerHTML = Object.entries(LISTS).map(([k, v]) => `<button role="tab" type="button" data-k="${k}" aria-selected="${k === listKey}">${esc(v.label)}</button>`).join('');
  $$('#clTabs button').forEach(b => b.addEventListener('click', () => { listKey = b.dataset.k; $$('#clTabs button').forEach(x => x.setAttribute('aria-selected', String(x === b))); renderList(); }));
  function renderList() {
    const L = LISTS[listKey], done = store.get('cl-' + listKey, {});
    let total = 0, n = 0;
    $('#clBody').innerHTML = L.groups.map(([g, items], gi) => `<div class="cl-group"><h3>${esc(g)}</h3>${items.map(([t, d], ii) => {
      const id = gi + '-' + ii; total++; if (done[id]) n++;
      return `<label class="cl-item${done[id] ? ' done' : ''}"><input type="checkbox" data-id="${id}"${done[id] ? ' checked' : ''}><span><b>${esc(t)}</b><p>${esc(d)}</p></span></label>`;
    }).join('')}</div>`).join('');
    $('#clProgress').innerHTML = `<span><b>${n}</b> of ${total} done</span><div class="meter-track"><div class="meter-fill" style="width:${total ? n / total * 100 : 0}%"></div></div>`;
    $$('#clBody input').forEach(cb => cb.addEventListener('change', () => { const d = store.get('cl-' + listKey, {}); d[cb.dataset.id] = cb.checked; store.set('cl-' + listKey, d); renderList(); }));
  }
  $('#clReset').addEventListener('click', () => { store.set('cl-' + listKey, {}); renderList(); toast('Ticks cleared'); });

  /* ============================================================
     HELP
     ============================================================ */
  const HELP = [
    ['Builder delay, defective product or poor service', '1915', 'National Consumer Helpline (also 1800-11-4000). Register a complaint at ' + extLink('https://consumerhelpline.gov.in', 'consumerhelpline.gov.in') + '. Formal cases go to the Consumer Commission through e-Daakhil.'],
    ['Complaint against a builder or project', 'RERA', 'File a complaint on your state’s RERA website. Links are on the <a href="#register">Registration</a> page.'],
    ['Bank, NBFC or loan app problem', '14448', 'RBI Integrated Ombudsman. Complain to the lender first; if it is not resolved in 30 days, file at ' + extLink('https://cms.rbi.org.in', 'cms.rbi.org.in') + '.'],
    ['Money lost to an online or rental scam', '1930', 'National cyber fraud helpline, 24 hours. Call as soon as possible and report at ' + extLink('https://cybercrime.gov.in', 'cybercrime.gov.in') + '.'],
    ['Deposit not returned', 'Notice', 'Send a written notice with a copy of the agreement and receipts. If it is still unpaid, approach the Rent Authority or Rent Controller in your district, or file a civil case.'],
    ['Locked out or threatened by the owner', '112', 'Emergency number. An owner cannot evict a tenant without due legal process.']
  ];
  $('#helpGrid').innerHTML = HELP.map(([t, n, d]) => `<div class="card help-card"><div class="num">${n}</div><h3>${esc(t)}</h3><p>${d}</p></div>`).join('');
  const GLOSS = [
    ['Advance (Bengaluru)', 'In Bengaluru, "advance" usually means the refundable security deposit, often several months of rent.'],
    ['Kaveri 2.0', 'Karnataka\u2019s online system for property and document registration and stamp duty.'],
    ['e-Khata', 'The digital property record (khata) issued by the local body in Karnataka, such as BBMP in Bengaluru.'],
    ['Rent Controller', 'The officer who decides rent disputes under the Karnataka Rent Act. The Act covers only low-rent homes (up to \u20b93,500 a month in cities) in buildings more than 15 years old.'],
    ['Lease deed', 'Another name for a rental or lease agreement, common in Karnataka.'],
    ['Schedule property', 'The property described in the schedule at the end of the agreement, with its address and boundaries.'],
    ['Agreement for sale', 'The contract signed when you agree to buy a property and pay an advance. Ownership has not passed yet.'],
    ['APR', 'Annual percentage rate. The true yearly cost of a loan, including fees.'],
    ['Arbitration', 'A private way of settling disputes outside court. Both sides should agree on who the arbitrator is.'],
    ['Carpet area', 'The usable floor area inside the walls of a flat. Under RERA, flats must be sold on carpet area.'],
    ['Circle rate / ready reckoner / guidance value', 'The minimum government value of a property. Stamp duty is charged on this value or the price, whichever is higher.'],
    ['Completion certificate', 'Confirms that a building was built according to the approved plan.'],
    ['E-stamp', 'Stamp duty paid online and printed as a certificate. It has replaced stamp paper in most states.'],
    ['Encumbrance certificate', 'Shows whether a property has any registered loans, mortgages or legal charges on it.'],
    ['Escalation clause', 'Sets how much the rent can go up, and when.'],
    ['Forfeit', 'To lose money already paid, as a penalty.'],
    ['Indemnity', 'A promise to pay for the other side’s losses. It should be limited to losses you actually cause.'],
    ['Jurisdiction', 'Which city’s courts will hear a dispute.'],
    ['Key Fact Statement', 'A one-page summary that RBI-regulated lenders must give before a loan, showing the APR and all charges.'],
    ['Khata / mutation', 'Updating the local body’s records and property tax account to the new owner’s name.'],
    ['Leave and licence', 'An agreement that lets you use a property without creating a tenancy. Common in Maharashtra.'],
    ['Lessor / licensor', 'The owner who gives the property on rent.'],
    ['Lessee / licensee', 'The tenant who takes the property on rent.'],
    ['Lock-in period', 'The time during which the agreement cannot be ended without a penalty. Fair only if it applies to both sides.'],
    ['Normal wear and tear', 'Ordinary ageing from everyday use, such as faded paint. Tenants should not pay for it.'],
    ['Notarised agreement', 'Signed in front of a notary, who confirms identities. It is not the same as registration.'],
    ['Notice period', 'How much warning one side must give before ending the agreement.'],
    ['Occupancy certificate', 'Issued by the local authority when a building is complete and fit to live in.'],
    ['Power of attorney', 'Authority given to someone to sign or act on your behalf.'],
    ['RERA', 'The Real Estate (Regulation and Development) Act, 2016. Builders must register projects with the state RERA, and buyers can complain to it.'],
    ['Registration', 'Recording a document at the Sub-Registrar office so that it becomes a public, legally strong record.'],
    ['Sale deed', 'The registered document that transfers ownership of a property to the buyer.'],
    ['Security deposit', 'Money held by the owner to cover unpaid rent or damage, refundable when you leave.'],
    ['Sole discretion', 'Only one side decides. A warning sign in any agreement.'],
    ['Stamp duty', 'A state tax on agreements and property transfers. Documents without proper stamp duty are weak evidence.'],
    ['Sub-Registrar office', 'The government office where agreements and sale deeds are registered.'],
    ['Title deed', 'The document that proves who owns a property.']
  ];
  function renderGloss() {
    const q = $('#gSearch').value.trim().toLowerCase();
    const L = GLOSS.filter(([t, d]) => !q || (t + ' ' + d).toLowerCase().includes(q));
    $('#gloss').innerHTML = L.length ? L.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join('') : `<div><dd>No matching term.</dd></div>`;
  }
  $('#gSearch').addEventListener('input', renderGloss);
  const FAQ = [
    ['Why are rental agreements usually for 11 months?', 'Under Section 17 of the Registration Act, 1908, a lease for more than a year must be registered. An 11-month agreement avoids compulsory registration in most states. Maharashtra and Tamil Nadu require registration for every agreement.'],
    ['Is a notarised agreement enough?', 'Notarisation only confirms who signed. It does not replace stamp duty, or registration where registration is required.'],
    ['How much security deposit is fair?', 'Two to three months’ rent is fair in most cities. The Model Tenancy Act, 2021 caps it at two months for homes in states that adopt it.'],
    ['Is a 10-month deposit legal in Bengaluru?', 'Karnataka has not adopted the Model Tenancy Act, and no Karnataka law sets a maximum deposit. Ten months is a Bengaluru custom, not a legal rule, so you are free to negotiate it down.'],
    ['What stamp paper do I need for an 11-month rental in Karnataka?', 'An e-stamp certificate. For a home rental of up to one year, stamp duty is capped at \u20b9500 under Article 30 of the Karnataka Stamp Act. Registration is optional for up to one year, and compulsory for longer leases.'],
    ['Can the owner enter my home whenever they want?', 'A fair agreement requires notice before visits, commonly 24 hours, except in an emergency.'],
    ['Can the owner keep my whole deposit?', 'Only unpaid dues and the cost of real damage should be deducted, backed by bills. Ask for an itemised list.'],
    ['Who pays the stamp duty on a rental agreement?', 'Whoever the agreement says. Sharing it equally is common and fair.'],
    ['Do I need the owner’s PAN to claim HRA?', 'Yes, if you pay more than ₹1 lakh in rent in a year. If the owner has no PAN, get a signed declaration from them.'],
    ['Can FinePrint read scanned documents and photos?', 'Yes. Scanned PDFs and photos (JPG or PNG) are read with text recognition on your device. The first time, the recognition engine is downloaded (about 5 MB), so you need an internet connection. For best results, use a flat, well-lit, sharp image. You can correct the recognised text after the check.'],
    ['Is my agreement safe?', 'Yes. Files are read in your browser on your own device and are never uploaded.']
  ];
  $('#faq').innerHTML = FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('');

  /* ============================================================
     MOTION: guilloche hero, 3D tilt, scroll reveal, count-up
     ============================================================ */
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Guilloche: the engraved wave pattern of stamp paper, drawn as slowly shifting sine bands
  (function guilloche() {
    const cv = $('#guilloche'); if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d'); let w = 0, h = 0, t = 0, running = true, last = 0;
    function size() { const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); w = r.width; h = r.height; cv.width = w * d; cv.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
    function draw() {
      ctx.clearRect(0, 0, w, h);
      const bands = [[h * 0.30, 26], [h * 0.72, 22]];
      bands.forEach(([cy, n], bi) => {
        for (let i = 0; i < n; i++) {
          const k = i / n;
          ctx.beginPath();
          ctx.strokeStyle = `rgba(212,178,122,${0.06 + 0.12 * Math.sin(k * Math.PI)})`;
          ctx.lineWidth = 0.8;
          for (let x = 0; x <= w; x += 4) {
            const y = cy + Math.sin(x * 0.0065 + k * 6.283 + t * (bi ? -1 : 1)) * (38 + 26 * Math.sin(x * 0.0021 + t * 0.6)) + Math.sin(x * 0.019 + k * 12.5) * 6;
            x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.stroke();
        }
      });
      // a rosette, as on banknotes and stamp paper
      const rx = w * 0.86, ry = h * 0.18, R = Math.min(140, w * 0.12);
      for (let j = 0; j < 18; j++) {
        ctx.beginPath(); ctx.strokeStyle = 'rgba(212,178,122,.10)';
        for (let a = 0; a <= 6.3; a += 0.02) {
          const r = R * (0.62 + 0.3 * Math.sin(9 * a + j * 0.35 + t * 0.5));
          const x = rx + r * Math.cos(a), y = ry + r * Math.sin(a);
          a ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
    }
    function loop(ts) {
      if (!running) return;
      if (ts - last > 40) { t += 0.012; draw(); last = ts; }
      requestAnimationFrame(loop);
    }
    size(); draw();
    window.addEventListener('resize', () => { size(); draw(); });
    if (reduceMotion) return;
    const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
      const vis = es[0].isIntersecting && !$('#page-home').hidden;
      if (vis && !running) { running = true; requestAnimationFrame(loop); } else if (!vis) running = false;
    }) : null;
    if (io) io.observe(cv);
    requestAnimationFrame(loop);
  })();

  // 3D tilt of the document stack, following the pointer
  (function tilt() {
    const hero = $('.hero2'), doc = $('#doc3d'); if (!hero || !doc || reduceMotion) return;
    hero.addEventListener('pointermove', e => {
      const r = hero.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      doc.style.setProperty('--ry', (-18 + x * 22).toFixed(2) + 'deg');
      doc.style.setProperty('--rx', (12 - y * 16).toFixed(2) + 'deg');
    });
    hero.addEventListener('pointerleave', () => { doc.style.setProperty('--ry', '-18deg'); doc.style.setProperty('--rx', '12deg'); });
  })();

  // Scroll reveal: elements are visible at rest; they play an entrance the first time they scroll into view
  const revealIO = (!reduceMotion && 'IntersectionObserver' in window) ? new IntersectionObserver(es => {
    es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('play'); revealIO.unobserve(en.target); } });
  }, { rootMargin: '0px 0px -8% 0px' }) : null;
  if (revealIO) $$('.rv').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.top > window.innerHeight) revealIO.observe(el);   // only below-the-fold elements animate
  });

  // Count-up for report numbers
  function countUp(el, to, ms) {
    if (reduceMotion || !to) { el.textContent = to; return; }
    const t0 = performance.now();
    (function step(now) { const p = Math.min(1, (now - t0) / ms); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); })(t0);
  }
  window.__fpCountUp = countUp;

  /* ============================================================
     start
     ============================================================ */
  const savedState = store.get('state', '') || 'KA';
  if (savedState && STATES[savedState]) { $('#regState').value = savedState; $('#sd-state').value = savedState; presetSD(); }
  renderReg(); calcSD(); calcEMI(); calcAPR(); calcDep(); renderRR(); renderList(); renderGloss();
  route();
})();
