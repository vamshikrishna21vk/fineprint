// Scores the land check against hand-labelled sets of papers.
// Usage: node tools/evaluate_landcheck.js [land_sets|land_blind] [-v]
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), FP = require(path.join(ROOT, 'src', 'engine.js'));
const dir = process.argv.find(a => /^land_/.test(a)) || 'land_sets', verbose = process.argv.includes('-v');
const D = path.join(ROOT, 'data', dir), G = JSON.parse(fs.readFileSync(path.join(D, 'gold.json'), 'utf8'));
global.self = global.self || {}; try { eval(fs.readFileSync(path.join(ROOT, 'dist', 'model', 'lr-weights.js'), 'utf8')); } catch (e) {}
const m = FP.train(FP.parseDataset(fs.readFileSync(path.join(ROOT, 'data', 'clauses_raw.txt'), 'utf8')), self.FP_LR || null, { lr: !!self.FP_LR });
const norm = s => String(s || '').toUpperCase().replace(/[\s.]/g, '');
let vOk = 0, n = 0, litFound = 0, litAll = 0, litExtra = 0, stOk = 0, stAll = 0, cnOk = 0, cnAll = 0, isFound = 0, isAll = 0, isExtra = 0;
for (const [set, g] of Object.entries(G)) {
  const files = fs.readdirSync(path.join(D, set)).sort();
  const docs = files.map(f => { const text = fs.readFileSync(path.join(D, set, f), 'utf8'); const site = g.search[f];
    return site ? { name: f, text, search: true, site, A: { record: { id: 'search', label: 'Court search', fields: [], flags: [] } } } : { name: f, text, A: FP.analyse(text, m) }; });
  const R = FP.landCheck(docs, g.extra || {}); n++;
  const out = [];
  if (R.verdict.level === g.verdict) vOk++; else out.push(`  VERDICT got ${R.verdict.level}, want ${g.verdict} (${R.verdict.title})`);
  const used = new Set();
  for (const want of g.lit) {
    litAll++;
    const i = R.litigation.findIndex((x, j) => !used.has(j) && x.k === want.k && (want.possible == null || !!x.possible === want.possible));
    if (i < 0) { out.push(`  MISSED litigation ${JSON.stringify(want)}; found ${JSON.stringify(R.litigation.map(x => x.k + ':' + x.status))}`); continue; }
    used.add(i); litFound++; const x = R.litigation[i];
    if (want.status) { stAll++; if (x.status === want.status) stOk++; else out.push(`  STATUS ${want.k}: got ${x.status}, want ${want.status}`); }
    if (want.caseNo) { cnAll++; if (norm(x.caseNo) === norm(want.caseNo)) cnOk++; else out.push(`  CASE NO ${want.k}: got ${x.caseNo}, want ${want.caseNo}`); }
  }
  R.litigation.forEach((x, j) => { if (!used.has(j)) { litExtra++; out.push(`  FALSE ALARM litigation ${x.k}:${x.status} "${(x.quote || '').slice(0, 90)}"`); } });
  const blk = R.issues.filter(x => x.block);
  for (const k of g.issues) { isAll++; if (blk.some(x => x.k === k)) isFound++; else out.push(`  MISSED issue ${k}; got ${JSON.stringify(blk.map(x => x.k + ':' + x.title))}`); }
  blk.forEach(x => { if (!g.issues.includes(x.k)) { isExtra++; out.push(`  EXTRA blocker ${x.k}: ${x.title}`); } });
  console.log(set + (out.length ? '' : ' all correct') + (verbose ? `  [${R.verdict.level}] ${R.verdict.title}` : '')); out.forEach(l => console.log(l));
}
const p = (a, b) => b ? `${a}/${b} = ${Math.round(100 * a / b)}%` : 'n/a';
console.log(`\nVERDICT: ${p(vOk, n)}\nLITIGATION found: ${p(litFound, litAll)}   false alarms: ${litExtra}\nCASE STATUS: ${p(stOk, stAll)}   CASE NUMBER: ${p(cnOk, cnAll)}\nPAPER MISMATCHES found: ${p(isFound, isAll)}   extra blockers: ${isExtra}`);
