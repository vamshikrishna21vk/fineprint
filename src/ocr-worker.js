/* FinePrint OCR worker.
 * Drives the Tesseract OCR engine (tesseract.js-core, Apache-2.0) directly in a background thread,
 * so the page stays responsive. Everything it needs ships with the site: no CDN, no internet.
 *
 * Messages in:  {id, cmd:'init', core, wasm, lang}   {id, cmd:'lang', code:'kan+eng', kan}   {id, cmd:'recognize', image:ArrayBuffer(PNG)}
 * Messages out: {id, stage, progress} while working, then {id, done:true, ...} or {id, error}
 */
'use strict';
let Mod = null, api = null, job = null;
const send = m => self.postMessage(m);

async function gunzipB64(b64) {
  const gz = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

self.onmessage = async e => {
  const m = e.data;
  try {
    if (m.cmd === 'init') {
      send({ id: m.id, stage: 'engine', progress: 0.1 });
      importScripts(m.core);                                   // defines TesseractCore
      Mod = await TesseractCore({
        locateFile: (path) => (m.wasm && /\.wasm$/.test(path) ? m.wasm : path),
        TesseractProgress: (pct) => { if (job) send({ id: job, stage: 'recognizing', progress: Math.max(0, (pct - 30) / 70) }); }
      });
      send({ id: m.id, stage: 'language', progress: 0.6 });
      importScripts(m.lang);                                   // defines FP_ENG_GZ_B64
      const data = await gunzipB64(self.FP_ENG_GZ_B64);
      self.FP_ENG_GZ_B64 = null;
      Mod.FS.writeFile('./eng.traineddata', data);
      api = new Mod.TessBaseAPI();
      if (api.Init(null, 'eng', 1) === -1) throw new Error('The English language data could not be loaded.');
      send({ id: m.id, done: true });
    } else if (m.cmd === 'lang') {
      // switch languages, e.g. 'kan+eng' for Kannada documents (Kannada data loads only when needed)
      if (/kan/.test(m.code) && !self.FP_KAN_LOADED) {
        send({ id: m.id, stage: 'kannada', progress: 0.2 });
        importScripts(m.kan);                                  // defines FP_KAN_GZ_B64
        Mod.FS.writeFile('./kan.traineddata', await gunzipB64(self.FP_KAN_GZ_B64));
        self.FP_KAN_GZ_B64 = null; self.FP_KAN_LOADED = true;
      }
      api.End(); api = new Mod.TessBaseAPI();
      if (api.Init(null, m.code, 1) === -1) throw new Error('The language data could not be loaded.');
      send({ id: m.id, done: true });
    } else if (m.cmd === 'recognize') {
      job = m.id;
      Mod.FS.writeFile('/input', new Uint8Array(m.image));
      api.SetVariable('tessedit_pageseg_mode', '3');           // automatic page layout
      if (api.SetImageFile(1, 0) === 1) throw new Error('The page image could not be read.');
      api.Recognize(null);
      const text = api.GetUTF8Text();
      const conf = api.MeanTextConf();
      api.Clear();
      job = null;
      send({ id: m.id, done: true, text, conf });
    }
  } catch (err) {
    job = null;
    send({ id: m.id, error: String((err && err.message) || err) });
  }
};
