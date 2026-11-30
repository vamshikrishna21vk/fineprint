// Combines InLegalBERT's out-of-fold predictions (from training/train_inlegalbert_muril.ipynb)
// with FinePrint's legal-rule lexicon, and compares the result with the browser model.
// Usage: node tools/hybrid_with_bert.js path/to/oof_inlegalbert.csv
// The lexicon is hand-written (not trained), so mixing it with out-of-fold BERT scores is a fair test.
const fs = require('fs'), path = require('path');
const FP = require(path.join(__dirname, '..', 'src', 'engine.js'));
const ROOT = path.join(__dirname, '..');
const file = process.argv[2] || 'oof_inlegalbert.csv';
const rows = FP.parseDataset(fs.readFileSync(path.join(ROOT, 'data', 'clauses_raw.txt'), 'utf8'));
const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/), head = lines[0].split(',');
const oof = lines.slice(1).map(l => { const v = l.split(',').map(Number), o = {}; head.forEach((h, i) => o[h] = v[i]); return o; });
if (oof.length !== rows.length) { console.error(`Row count differs: CSV ${oof.length}, dataset ${rows.length}. Re-run the notebook on the current data/clauses_raw.txt.`); process.exit(1); }
const cats = Object.keys(FP.CATEGORIES), lex = rows.map(r => FP.lexicon(r.text));
const acc = (pred, gold) => pred.filter((p, i) => p === gold[i]).length / gold.length;
const recall = (pred, gold, c) => { const idx = gold.map((g, i) => g === c ? i : -1).filter(i => i >= 0); return idx.filter(i => pred[i] === c).length / idx.length; };
const prec = (pred, gold, c) => { const idx = pred.map((p, i) => p === c ? i : -1).filter(i => i >= 0); return idx.length ? idx.filter(i => gold[i] === c).length / idx.length : 0; };
const gT = rows.map(r => r.category), gR = rows.map(r => r.risk);
const pT = oof.map(o => cats.reduce((b, c) => (o['cat_' + c] ?? -1) > (o['cat_' + b] ?? -1) ? c : b, cats[0]));
const riskOf = (W, TM, TH) => oof.map((o, i) => {
  const ml = o.p_high + 0.5 * o.p_medium, lx = lex[i];
  const lexPart = lx.sum >= 0 ? lx.score : -Math.min(0.3, 0.12 * -lx.sum);
  let s = Math.max(0, Math.min(1, W * ml + (1 - W) * lexPart)), lv = s >= TH ? 'high' : s >= TM ? 'medium' : 'low';
  if (lv !== 'high' && lx.hits.some(h => !h.good && h.w >= 3) && lx.sum >= 3) lv = 'high';
  return lv; });
const report = (name, p) => console.log(`${name.padEnd(34)} accuracy ${(acc(p, gR) * 100).toFixed(1)}%  high recall ${(recall(p, gR, 'high') * 100).toFixed(1)}%  high precision ${(prec(p, gR, 'high') * 100).toFixed(1)}%  medium recall ${(recall(p, gR, 'medium') * 100).toFixed(1)}%`);
console.log(`InLegalBERT topic accuracy (5-fold): ${(acc(pT, gT) * 100).toFixed(1)}%`);
report('InLegalBERT risk alone', oof.map(o => ['low', 'medium', 'high'].reduce((b, c) => o['p_' + c] > o['p_' + b] ? c : b, 'low')));
report('InLegalBERT + rules (same settings)', riskOf(0.7, 0.24, 0.42));
let best = null;
for (let W = 0.4; W <= 0.91; W += 0.05) for (let TM = 0.14; TM <= 0.4; TM += 0.02) for (let TH = TM + 0.08; TH <= 0.6; TH += 0.02) {
  const p = riskOf(W, TM, TH), a = acc(p, gR), r = recall(p, gR, 'high');
  if (r >= 0.9 && (!best || a > best.a)) best = { a, W, TM, TH, p }; }
if (best) report(`  tuned W=${best.W.toFixed(2)} ${best.TM.toFixed(2)}/${best.TH.toFixed(2)} (optimistic)`, best.p);
try { const cv = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'model_cv.json'), 'utf8'));
  console.log(`\nBrowser model now: topic ${(cv.category.acc * 100).toFixed(1)}%, risk ${(cv.riskHybrid.acc * 100).toFixed(1)}%, high recall ${(cv.riskHybrid.per.high.r * 100).toFixed(1)}%`);
} catch (e) {}
console.log('Switch to BERT only if it beats the browser model by a clear margin (2+ points) without losing high-risk recall.');
