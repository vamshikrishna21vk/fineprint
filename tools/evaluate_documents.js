const path=require('path');
const FP=require(path.join(__dirname,'..','src','engine.js'));const fs=require('fs');const ROOT=path.join(__dirname,'..');const D=path.join(ROOT,'data',process.argv.find(a=>a.startsWith('gold'))||'gold')+'/';
const m=FP.train(FP.parseDataset(fs.readFileSync(path.join(ROOT,'data','clauses_raw.txt'),'utf8')));
const G=JSON.parse(fs.readFileSync(D+'gold.json','utf8'));
const num=v=>v?parseInt(String(v).replace(/[^\d]/g,''),10):null;
const term=(A,l)=>{const t=A.terms.find(x=>x.label===l);return t?num(t.value):null};
const ymd=d=>{if(!d)return null;const x=new Date(d);return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`};
let fOk=0,fAll=0,tp=0,fn=0,fp=0,tn=0;const verbose=process.argv[2]==='-v';
for(const [f,g] of Object.entries(G)){
 const A=FP.analyse(fs.readFileSync(D+f,'utf8'),m); const res=[];
 const chk=(k,ok,got)=>{fAll++;if(ok)fOk++;else res.push(`  FIELD ${k}: got ${JSON.stringify(got)}`)};
 chk('type',A.docType.type===g.type,A.docType.type); chk('state',A.state.code===g.state,A.state.code);
 g.parties.forEach(([n,s])=>{const p=A.parties.parties.find(p=>p.name.toLowerCase().includes(n));chk('party '+n,p&&p.side===s,A.parties.parties.map(p=>p.name+'/'+p.side))});
 if(g.term) chk('term',A.facts.termMonths===g.term,A.facts.termMonths);
 if(g.start) chk('start',ymd(A.facts.start)===g.start,ymd(A.facts.start));
 if(g.rent) chk('rent',term(A,'Monthly rent')===g.rent,term(A,'Monthly rent'));
 if(g.deposit) chk('deposit',term(A,'Security deposit')===g.deposit,term(A,'Security deposit'));
 if(g.loan) chk('loan',term(A,'Loan amount')===g.loan,term(A,'Loan amount'));
 if(g.emi) chk('emi',term(A,'Monthly EMI')===g.emi,term(A,'Monthly EMI'));
 if(g.salary) chk('salary',term(A,'Fixed salary')===g.salary,term(A,'Fixed salary'));
 const flagged=c=>c.risk.level!=='low'&&(c.risk.lex.hits.some(h=>!h.good)||c.risk.level==='high');
 const byNum=n=>A.clauses.find(c=>String(c.num).replace(/\.$/,'')===n);
 g.flag.forEach(n=>{const c=byNum(n); if(c&&flagged(c))tp++; else {fn++;res.push(`  MISSED clause ${n} [${c?c.risk.level:'not found'}]: ${c?c.text.slice(0,80):''}`)}});
 g.ok.forEach(n=>{const c=byNum(n); if(c&&!flagged(c))tn++; else {fp++;res.push(`  FALSE ALARM clause ${n} [${c?c.risk.level:'not found'}] ${c?c.risk.lex.hits.map(h=>h.tag).join(','):''}: ${c?c.text.slice(0,70):''}`)}});
 console.log(f, res.length?'':'all correct'); if(verbose) res.forEach(r=>console.log(r));
}
console.log(`\nREADING (fields): ${fOk}/${fAll} = ${(100*fOk/fAll).toFixed(0)}%`);
console.log(`PROBLEM CLAUSES caught: ${tp}/${tp+fn} = ${(100*tp/(tp+fn)).toFixed(0)}%   fair clauses left alone: ${tn}/${tn+fp} = ${(100*tn/(tn+fp)).toFixed(0)}%`);
