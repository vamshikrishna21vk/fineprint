// Trains the logistic-regression models on all labelled clauses and writes:
//   dist/model/lr-weights.js  (self.FP_LR = compact weights, loaded by the site in the background)
//   data/model_cv.json        (5-fold cross-validation results shown in the project demo)
// Usage: node tools/train_model.js
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const FP = require(path.join(ROOT, 'src', 'engine.js'));
const raw = fs.readFileSync(path.join(ROOT, 'data', 'clauses_raw.txt'), 'utf8');
const key = crypto.createHash('sha1').update(raw).update(fs.readFileSync(path.join(ROOT, 'src', 'engine.js'))).digest('hex');
const cacheF = path.join(ROOT, 'data', '.model_cache.json');
const outDir = path.join(ROOT, 'dist', 'model'); fs.mkdirSync(outDir, { recursive: true });
let cache = null; try { cache = JSON.parse(fs.readFileSync(cacheF, 'utf8')); } catch (e) {}
if (cache && cache.key === key) {
  fs.writeFileSync(path.join(outDir, 'lr-weights.js'), cache.weightsJs);
  console.log('Model unchanged: reused cached weights and cross-validation.');
  process.exit(0);
}
const rows = FP.parseDataset(raw);
console.log('Training on', rows.length, 'clauses...');
const m = FP.train(rows);
// compact form: per feature "class:weight×1000" pairs; weights below 0.01 are dropped (no change in predictions)
const compact = lr => { const o = lr.toJSON(0.01), lines = [];
  for (const k in o.f) lines.push(k + '\t' + o.f[k].map((w, i) => w ? i + ':' + Math.round(w * 1000) : '').filter(Boolean).join(','));
  return { classes: o.classes, b: o.b, f: lines.join('\n') }; };
const weightsJs = 'self.FP_LR=' + JSON.stringify({ topic: compact(m.lrTopic), risk: compact(m.lrRisk), n: rows.length, trained: new Date().toISOString().slice(0, 10) }) + ';';
fs.writeFileSync(path.join(outDir, 'lr-weights.js'), weightsJs);
console.log('Weights:', Math.round(weightsJs.length / 1024), 'KB. Cross-validating (takes a few minutes)...');
const cv = FP.crossValidate(rows, 5, 42, { lr: true });
fs.writeFileSync(path.join(ROOT, 'data', 'model_cv.json'), JSON.stringify(cv));
fs.writeFileSync(cacheF, JSON.stringify({ key, weightsJs }));
console.log('Topic', (cv.category.acc * 100).toFixed(1) + '%', '· Risk', (cv.riskHybrid.acc * 100).toFixed(1) + '%');
