/* FinePrint NLP engine
 * Pure JavaScript, no libraries. Runs in the browser and in Node (for testing).
 * Pipeline: segmentation -> normalisation -> tokenisation -> stopword removal -> stemming
 *           -> n-gram features -> Multinomial Naive Bayes (category + risk)
 *           -> risk lexicon (explainable rules) -> hybrid risk score
 *           -> named entities (money, %, durations, dates, parties)
 *           -> plain-language rewriting -> TF-IDF / BM25 retrieval for Q&A -> TextRank summary
 */
(function (root) {
  'use strict';

  /* ---------------- 1. Category metadata ---------------- */
  const CATEGORIES = {
    payment:      { label: 'Payment',              q: 'pay rent emi fee price salary cost charge interest amount money kiraya paisa' },
    deposit:      { label: 'Deposit',              q: 'deposit advance refund back return security caution wapas mungada' },
    termination:  { label: 'Leaving / ending',     q: 'leave quit vacate exit cancel end terminate notice early resign foreclose close lock ban suspend block fire chhod' },
    penalty:      { label: 'Penalties & late fees', q: 'late delay miss default penalty fine charge bounce overdue deri' },
    changes:      { label: 'Changes & renewal',    q: 'increase hike change raise go up renew renewal modify revise transfer badal' },
    liability:    { label: 'Liability',            q: 'liable responsible damage theft injury loss blame indemnify compensate' },
    privacy:      { label: 'Privacy & data',       q: 'data privacy share contacts location photos track personal information sell advertisers' },
    dispute:      { label: 'Disputes',             q: 'dispute court sue complain complaint arbitration legal case challenge jurisdiction' },
    maintenance:  { label: 'Repairs & upkeep',     q: 'repair repairs fix broken maintenance paint leak plumbing enter inside inspect inspection visit come marammat' },
    restrictions: { label: 'Restrictions on you', q: 'allowed guests pets sublet friends visitors another job compete competitor rules restrict' },
    ownership:    { label: 'Ownership & secrecy',  q: 'own owns content photos invention idea certificates documents confidential secret salary disclose' },
    general:      { label: 'General terms',        q: 'copy stamp signed signature' }
  };

  /* ---------------- 2. Text normalisation & tokenisation ---------------- */
  // Domain-specific stopword list. Words such as "not", "no", "without", "any", "all", "only", "entire"
  // are deliberately KEPT because in contracts they flip or widen the meaning of a clause.
  const STOP = new Set(('a an the and or of to in on at by for with from as is are was were be been being this that these ' +
    'those it its into such which who whom whose shall will would may can could should must has have had do does did ' +
    'he she his her him they them their there here we us our you your i me my so than then also each per same other ' +
    'said under over upon after before during between both either herein hereto thereof whereas hereinafter mr ms mrs ' +
    'party parties agreement day month').split(/\s+/));

  function normalise(text) {
    return text
      .toLowerCase()
      .replace(/\btenantable\b/g, 'habitable').replace(/\blessees?\b/g, 'tenant').replace(/\blessors?\b/g, 'owner')
      .replace(/₹/g, ' rs ')
      .replace(/\brs\.?\s*/g, ' rs ')
      .replace(/\binr\b/g, ' rs ')
      .replace(/rs\s*[\d,]+(\.\d+)?(\s*\/-)?(\s*(lakh|lakhs|crore|crores))?/g, ' _money_ ')
      .replace(/\d+(\.\d+)?\s*%/g, ' _pct_ ')
      .replace(/\b\d+(st|nd|rd|th)\b/g, ' _ord_ ')
      .replace(/\d+([.,]\d+)*/g, ' _num_ ')
      .replace(/[‘’']/g, '')
      .replace(/[^a-z_\s-]/g, ' ')
      .replace(/-/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenize(text) {
    const n = normalise(text);
    return n ? n.split(' ') : [];
  }

  // Light suffix-stripping stemmer (a simplified Porter step 1 + common derivational suffixes)
  function stem(w) {
    if (w.length < 4 || w[0] === '_') return w;
    let s = w;
    if (/ies$/.test(s) && s.length > 4) s = s.slice(0, -3) + 'y';
    else if (/sses$/.test(s)) s = s.slice(0, -2);
    else if (/[^s]s$/.test(s) && !/(us|is|ss)$/.test(s)) s = s.slice(0, -1);
    s = s.replace(/(ational|ation)$/, 'ate')
         .replace(/(iveness|ive)$/, '')
         .replace(/(ments?|ness)$/, '')
         .replace(/ingly$/, '')
         .replace(/edly$/, '');
    if (/ing$/.test(s) && s.length > 5) s = s.slice(0, -3);
    else if (/ed$/.test(s) && s.length > 4) s = s.slice(0, -2);
    if (/able$/.test(s) && s.length > 6) s = s.slice(0, -4);
    if (/(.)\1$/.test(s) && !/(ll|ss|zz)$/.test(s)) s = s.slice(0, -1);
    if (/e$/.test(s) && s.length > 4) s = s.slice(0, -1);
    return s;
  }

  // Full preprocessing trace (used by the "Under the hood" view)
  function preprocess(text) {
    const tokens = tokenize(text);
    const kept = tokens.filter(t => !STOP.has(t) && t.length > 1);
    const stems = kept.map(stem);
    const bigrams = [];
    for (let i = 0; i < stems.length - 1; i++) bigrams.push(stems[i] + ' ' + stems[i + 1]);
    return { tokens, kept, stems, bigrams, features: stems.concat(bigrams) };
  }
  const features = text => preprocess(text).features;
  // Gazetteer features: topic keywords act as strong extra evidence for the category model
  let KWSTEMS = null;
  function catFeatures(text) {
    if (!KWSTEMS) { KWSTEMS = {}; for (const c in CATEGORIES) KWSTEMS[c] = new Set(CATEGORIES[c].q.split(' ').map(stem)); }
    const p = preprocess(text); const out = p.features.slice();
    for (const c in KWSTEMS) if (p.stems.some(s => KWSTEMS[c].has(s))) out.push('KW_' + c, 'KW_' + c, 'KW_' + c);
    return out;
  }
  // Lexicon features: rule hits become tokens the risk model can learn weights for
  function riskFeatures(text) {
    const out = preprocess(text).features.slice();
    lexicon(text).hits.forEach(h => { const t = 'LEX_' + (h.good ? 'good' : h.w >= 3 ? 'strong' : 'weak'); out.push(t, t, t); });
    return out;
  }

  /* ---------------- 3b. Logistic regression on words + character n-grams ----------------
     Character pieces (3 to 5 letters) make the model robust to OCR mistakes and spelling variants.
     It is trained once at build time and shipped as pruned weights; user corrections update it online. */
  function charGrams(text) {
    const n = ' ' + normalise(text).replace(/\s+/g, ' ') + ' ', o = [];
    for (const k of [3, 4, 5]) for (let i = 0; i + k <= n.length; i++) o.push('#' + n.slice(i, i + k));
    return o;
  }
  let LR_MIN_DF = 1;
  const setMinDf = n => { LR_MIN_DF = n; };
  const topicFeaturesLR = text => catFeatures(text).concat(charGrams(text));
  const riskFeaturesLR = text => riskFeatures(text).concat(charGrams(text));
  class LogReg {
    constructor(classes) { this.classes = classes; this.W = {}; this.b = {}; classes.forEach(c => { this.W[c] = new Map(); this.b[c] = 0; }); }
    static vec(x) { const v = new Map(); x.forEach(f => v.set(f, (v.get(f) || 0) + 1)); let n = 0; for (const c of v.values()) n += c * c; n = Math.sqrt(n) || 1; for (const [k, c] of v) v.set(k, c / n); return v; }
    probsV(v) {
      const z = {}; let mx = -1e9;
      for (const c of this.classes) { let t = this.b[c]; const Wc = this.W[c]; for (const [k, x] of v) { const w = Wc.get(k); if (w) t += w * x; } z[c] = t; if (t > mx) mx = t; }
      let S = 0; for (const c of this.classes) { z[c] = Math.exp(z[c] - mx); S += z[c]; } for (const c of this.classes) z[c] /= S; return z;
    }
    step(v, y, a, l2) { const p = this.probsV(v); for (const c of this.classes) { const g = p[c] - (y === c ? 1 : 0); this.b[c] -= a * g; const Wc = this.W[c]; for (const [k, x] of v) Wc.set(k, (Wc.get(k) || 0) * (1 - a * l2) - a * g * x); } }
    static train(X, y, classes, { ep = 30, lr = 1, l2 = 1e-4, seed = 7, minDf = 1 } = {}) {
      if (minDf > 1) { const df = new Map(); X.forEach(x => new Set(x).forEach(f => df.set(f, (df.get(f) || 0) + 1))); X = X.map(x => x.filter(f => df.get(f) >= minDf)); }
      const m = new LogReg(classes), V = X.map(LogReg.vec), idx = V.map((_, i) => i); let sd = seed;
      const rnd = () => ((sd = (sd * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (let e = 0; e < ep; e++) { for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; } const a = lr / (1 + e * 0.1); idx.forEach(i => m.step(V[i], y[i], a, l2)); }
      return m;
    }
    predict(x) { const probs = this.probsV(LogReg.vec(x)); const label = this.classes.reduce((a, c) => (probs[c] > probs[a] ? c : a), this.classes[0]); return { label, probs }; }
    // a correction from the person: a few small steps towards their answer
    learn(x, y, steps = 8, a = 0.5) { const v = LogReg.vec(x); for (let i = 0; i < steps; i++) this.step(v, y, a, 0); }
    // compact form for shipping: drop tiny weights, round the rest
    toJSON(minW = 0.004) {
      const feats = {}; this.classes.forEach((c, ci) => { for (const [k, w] of this.W[c]) if (Math.abs(w) >= minW) (feats[k] = feats[k] || new Array(this.classes.length).fill(0))[ci] = Math.round(w * 1000) / 1000; });
      return { classes: this.classes, b: this.classes.map(c => Math.round(this.b[c] * 1000) / 1000), f: feats };
    }
    // the shipped compact form: per feature line "feature<TAB>class:weight×1000,…"
    static fromCompact(o) {
      const m = new LogReg(o.classes); o.classes.forEach((c, ci) => { m.b[c] = o.b[ci]; });
      for (const line of o.f.split('\n')) { const t = line.indexOf('\t'), k = line.slice(0, t); for (const p of line.slice(t + 1).split(',')) { const j = p.indexOf(':'); m.W[o.classes[+p.slice(0, j)]].set(k, +p.slice(j + 1) / 1000); } }
      return m;
    }
    static fromJSON(o) { const m = new LogReg(o.classes); o.classes.forEach((c, ci) => { m.b[c] = o.b[ci]; }); for (const k in o.f) o.f[k].forEach((w, ci) => { if (w) m.W[o.classes[ci]].set(k, w); }); return m; }
  }

  /* ---------------- 3. Multinomial Naive Bayes ---------------- */
  class NaiveBayes {
    constructor(alpha = 0.5) { this.alpha = alpha; }
    fit(docs, labels) {
      this.classes = [...new Set(labels)];
      this.vocab = new Set();
      this.counts = {}; this.totals = {}; this.prior = {};
      for (const c of this.classes) { this.counts[c] = new Map(); this.totals[c] = 0; this.prior[c] = 0; }
      docs.forEach((d, i) => {
        const c = labels[i]; this.prior[c]++;
        for (const f of d) {
          this.vocab.add(f);
          this.counts[c].set(f, (this.counts[c].get(f) || 0) + 1);
          this.totals[c]++;
        }
      });
      const N = docs.length;
      for (const c of this.classes) this.prior[c] = Math.log(this.prior[c] / N);
      this.V = this.vocab.size;
      return this;
    }
    logLik(f, c) { return Math.log(((this.counts[c].get(f) || 0) + this.alpha) / (this.totals[c] + this.alpha * this.V)); }
    predict(doc) {
      const known = doc.filter(f => this.vocab.has(f));
      const scores = {};
      for (const c of this.classes) {
        let s = this.prior[c];
        for (const f of known) s += this.logLik(f, c);
        scores[c] = s;
      }
      const mx = Math.max(...Object.values(scores));
      let z = 0; const probs = {};
      for (const c of this.classes) { probs[c] = Math.exp(scores[c] - mx); z += probs[c]; }
      for (const c of this.classes) probs[c] /= z;
      const label = this.classes.reduce((a, b) => (probs[a] >= probs[b] ? a : b));
      return { label, probs, known };
    }
    // Word-level explanation: how much each feature pushed towards class c vs the average other class
    explain(doc, c) {
      const others = this.classes.filter(k => k !== c);
      const seen = new Set(); const out = [];
      for (const f of doc) {
        if (!this.vocab.has(f) || seen.has(f)) continue; seen.add(f);
        const lc = this.logLik(f, c);
        const lo = others.reduce((s, k) => s + this.logLik(f, k), 0) / others.length;
        out.push({ f, w: lc - lo });
      }
      return out.sort((a, b) => b.w - a.w);
    }
    topFeatures(c, k = 8) {
      const others = this.classes.filter(x => x !== c);
      const arr = [];
      for (const [f, n] of this.counts[c]) {
        if (n < 2) continue;
        const lo = others.reduce((s, x) => s + this.logLik(f, x), 0) / others.length;
        arr.push({ f, w: this.logLik(f, c) - lo });
      }
      return arr.sort((a, b) => b.w - a.w).slice(0, k);
    }
  }

  /* ---------------- 4. Risk lexicon (explainable rules) ---------------- */
  // w > 0 adds risk, w < 0 is a protective phrase that lowers risk.
  const LEX = [
    { re: /sole (discretion|opinion)|deems? fit|in (its|his|her) opinion/, w: 3, tag: 'One-sided power', why: 'Only the other side decides. You get no say.', ask: 'Ask that this is decided by mutual written agreement or against clear written criteria.' },
    { re: /without (any )?(prior |further )?notice/, w: 3, flip: true, tag: 'No warning', why: 'They can act without warning you first.', ask: 'Ask for a minimum written notice period (24 hours for visits, 30 days for changes).' },
    { re: /at any time|whenever (he|she|they|it) (wishes|wants|likes)/, w: 2, flip: true, tag: 'Any time', why: 'There is no limit on when this can happen.', ask: 'Ask for fixed dates or a reasonable notice period.' },
    { re: /non-?refundable|not (be )?refundable|not be refunded|no refunds?\b|will not refund/, w: 3, tag: 'No refund', why: 'You will not get this money back.', ask: 'Ask for a pro-rata refund if you cancel or the service is not delivered.' },
    { re: /forfeit/, w: 3, tag: 'Lose your money', why: 'You lose money you have already paid.', ask: 'Ask to limit the deduction to the actual loss, or one month’s rent at most.' },
    { re: /without (assigning|giving) any reason|for any reason|unilaterally/, w: 3, flip: true, tag: 'No reason needed', why: 'They can end it without any valid reason.', ask: 'Ask that termination is allowed only for listed reasons, with notice and a chance to fix the problem.' },
    { re: /indemnif/, w: 2, tag: 'Pay their losses', why: 'You may have to pay for losses the other side suffers.', ask: 'Limit it to losses directly caused by your own fault.' },
    { re: /whether or not caused|whatsoever|of any nature|whatever the cause|regardless of the outcome|even if (the|it|he|she|you|caused)|including (damage|injuries|those) caused by/, w: 2, tag: 'Very wide wording', why: 'The wording also covers things that are not your fault.', ask: 'Ask to narrow it to specific, listed situations.' },
    { re: /(not|no longer) (be )?(responsible|liable)|no liability|in no event|liability[^.]*(not exceed|limited to)|without liability/, w: 2, tag: 'Escapes blame', why: 'They avoid responsibility even when something goes wrong on their side.', ask: 'Ask that they remain liable for their own negligence.' },
    { re: /perpetual|irrevocable/, w: 2, tag: 'Forever', why: 'This permission never ends and cannot be taken back.', ask: 'Ask for a licence that ends when you delete your content or close your account.' },
    { re: /royalty-?free|without any payment/, w: 1, tag: 'Unpaid use', why: 'They can profit from it without paying you.', ask: 'Ask for opt-in consent, or payment, before any commercial use.' },
    { re: /(share|sell|transfer|disclose)\w* (your |the |its |his |her )?(\w+'s )?(personal )?(information|data|details)|(information|data|details) (may|will|shall) be (shared|sold|disclosed|transferred)|advertisers/, w: 2, tag: 'Data shared', why: 'Your personal data can go to other companies.', ask: 'Ask for opt-in consent and a named list of who receives your data.' },
    { re: /contact list|contacts|photo gallery|call logs/, w: 3, tag: 'Phone access', why: 'They can read your contacts or photos. Loan apps have misused this to shame borrowers.', ask: 'Refuse these permissions. RBI’s digital lending rules bar lending apps from accessing contacts, files and call logs.' },
    { re: /in the background|continuously|indefinitely/, w: 2, tag: 'Always on', why: 'Collection continues even when you are not using it.', ask: 'Allow location only while the app is in use.' },
    { re: /(contact|call|approach|inform|reach out to|visit|message)\w*[^.]{0,60}(family|relatives|friends|references|employer|colleagues|phone contacts|contact list)/, w: 2, tag: 'Contacts others', why: 'People close to you may be contacted about your matter.', ask: 'Ask that recovery calls go only to you, as RBI’s fair practice rules expect.' },
    { re: /automatically renew|auto-?renew/, w: 2, tag: 'Auto-renewal', why: 'You will be charged again unless you remember to cancel.', ask: 'Ask for a reminder before renewal, or switch renewal off on day one.' },
    { re: /then-current price|may be higher/, w: 1, tag: 'Price may rise', why: 'The renewal price can be higher than what you paid.', ask: 'Ask to lock the price for at least the first renewal.' },
    { re: /modify these terms|change these terms|revise the rate|increase the rent|may (change|increase|modify)/, w: 2, tag: 'Can change the deal', why: 'They can change the deal after you sign.', ask: 'Ask that changes need your written agreement, or let you exit without penalty.' },
    { re: /retrospective/, w: 3, tag: 'Backdated', why: 'Changes can apply to the past.', ask: 'Insist that changes apply only to future payments.' },
    { re: /per day/, w: 2, tag: 'Daily charge', why: 'The charge grows every single day.', ask: 'Ask for a small one-time late fee instead.' },
    { re: /compound/, w: 2, tag: 'Compounding', why: 'Charges are added on top of charges.', ask: 'Ask for simple (non-compounding) charges.' },
    { re: /entire outstanding|entire (security )?deposit|whole deposit/, w: 2, tag: 'On the full amount', why: 'It applies to the full amount, not just the part that is overdue.', ask: 'Ask that charges apply only to the overdue amount.' },
    { re: /original loan amount/, w: 3, tag: 'Flat interest', why: 'Interest on the original amount (flat rate) makes the real yearly cost almost double what it looks like.', ask: 'Ask for interest on the reducing balance and for the APR in the Key Fact Statement.' },
    { re: /without any (upper )?limit|unlimited|without (any )?limit|no maximum|no upper limit/, w: 3, tag: 'No cap', why: 'There is no upper limit on what you may have to pay.', ask: 'Ask for a fixed maximum amount.' },
    { re: /conclusive proof|final and binding|cannot be challenged|waives? (the|his|her|your|all|any) (right|claims?)|waive your right|shall not approach|not to file any complaint|shall not object|shall not ask for|gives up all rights|permanently barred/, w: 3, tag: 'Gives up rights', why: 'You give up your right to question or challenge them.', ask: 'Strike this out. You should always be able to dispute errors.' },
    { re: /class action|binding arbitration/, w: 2, tag: 'No court', why: 'You cannot go to court or join others with the same complaint.', ask: 'Ask to keep the option of a consumer forum or court.' },
    { re: /arbitrator appointed by the (lender|company|owner|landlord)/, w: 3, tag: 'They pick the judge', why: 'The other side alone chooses who decides any dispute.', ask: 'Ask for an arbitrator chosen by both sides. The Supreme Court (CORE, 2024) has ruled against one-sided appointments.' },
    { re: /regardless of where|(?:governed by|subject to|construed (?:in accordance with|under)) (?:the )?laws? of (?!india\b|the republic of india|the state of )[a-z]{3,}/, w: 2, tag: 'Far-away disputes', why: 'You may have to fight a dispute far from home or under foreign law.', ask: 'Ask for disputes to be heard where you live, under Indian law.' },
    { re: /structural repairs?[^.]*(by the (tenant|licensee)|tenant)|(tenant|licensee)[^.]*(structural repairs?|major repairs|all repairs|waterproofing|cracks in the walls|age of the building)|regardless of the (duration|condition)|irrespective of the condition/, w: 2, tag: 'Unfair costs', why: 'You pay for things that are normally the other side’s job, or regardless of condition.', ask: 'Ask that major and structural repairs stay with the owner.' },
    { re: /lock-?in/, w: 1, tag: 'Lock-in', why: 'You cannot leave during this period without a penalty.', ask: 'Ask for a shorter lock-in, or one that applies to both sides equally.' },
    { re: /\bbond\b|liquidated damages/, w: 2, tag: 'Exit fee', why: 'You pay a large fixed amount if you leave early.', ask: 'Ask that it reduces month by month, or is limited to actual, receipted training costs.' },
    { re: /(certificates|original documents)[^.]*retained|retain[^.]*(certificates|original)/, w: 3, tag: 'Holds your documents', why: 'Keeping your original certificates is a pressure tactic.', ask: 'Offer copies only. Originals should be verified and returned.' },
    { re: /shall not work for|not work for any company|same industry|(?:after leaving|after you leave|after (?:the )?(?:termination|cessation|separation))[^.]{0,80}(?:not|never) (?:join|work (?:for|with)|be employed)|not (?:join|work (?:for|with)) any (?:competitor|client)[^.]{0,60}after (?:leaving|you leave|the end)/, w: 2, tag: 'Non-compete', why: 'It tries to stop you working in your field after you leave.', ask: 'In India, post-employment non-competes are generally void under Section 27 of the Indian Contract Act. Ask to remove it.' },
    { re: /(?:belong|vest|property of|owned by|assign)[^.]{0,80}(?:outside (?:working|office) hours|unrelated to the business|(?:your|his|her) own time)|(?:outside (?:working|office) hours|unrelated to the business|(?:your|his|her) own time)[^.]{0,80}(?:belong|vest|property of|owned by)/, w: 3, tag: 'Claims side projects', why: 'They claim even your personal projects made in your own time.', ask: 'Limit it to work done for the company, on company time or with company resources.' },
    { re: /personal devices|social media accounts|personal email/, w: 2, tag: 'Watches private life', why: 'They can monitor your private accounts and devices.', ask: 'Limit monitoring to company devices and accounts.' },
    { re: /recovered from (his|her|your|the employee.s) salary|withhold salary/, w: 2, tag: 'Salary cuts', why: 'Money can be cut from your salary.', ask: 'Ask for deductions only with your written consent and as allowed by wage law.' },
    { re: /whereas the company may terminate|with immediate effect without notice|(?:company|employer|management|owner|lender|bank) (?:may|can|shall be entitled to) terminate[^.]{0,50}without (?:any )?(?:prior )?notice/, w: 2, tag: 'One-way notice', why: 'You must give long notice, but they need not give any.', ask: 'Ask for the same notice period on both sides.' },
    { re: /overnight guests|(?:visitors|guests|friends) of the opposite|opposite (?:sex|gender)|non-vegetarian|bachelor|(?:return|come back|be back)[^.]{0,30}before \d{1,2}(?::\d\d)?\s*(?:pm|p\.m)|curfew/, w: 2, tag: 'Personal life', why: 'It controls your private life in your own home.', ask: 'Ask to remove restrictions on guests in your own home.' },
    { re: /(painting|paint|cleaning|whitewash)[^.]{0,40}(equivalent to|equal to|of)\s+(one|1|two|2|half)\s+months?'?\s+(rent|deposit)|deduct(ed|ing)?[^.]{0,30}\b(one|1|two|2)\s+months?'?\s+(rent|deposit)|(equal to|equivalent to)\s+(one|1|two|2)\s+months?'?s?\s+rent[^.]{0,40}deduct/, w: 3, tag: 'Fixed deposit cut', why: 'A fixed amount is cut from your deposit whatever the condition of the home.', ask: 'Ask that only actual, proven costs are deducted, with bills shown to you.' },
    { re: /(?:weekends?|holidays|sundays|extra hours|beyond (?:normal|office) hours)[^.]{0,60}without (?:any )?(?:additional|extra|separate|overtime) (?:compensation|pay|payment|salary|wages)/, w: 2, tag: 'Unpaid extra work', why: 'You may have to work extra days or hours without being paid for it.', ask: 'Ask for overtime pay or a day off in return, written in the letter.' },
    { re: /(?:foreclos|prepay|pre-pay|repay (?:the loan )?early)\w*[^.]{0,40}not (?:be )?(?:permitted|allowed)|no (?:foreclosure|prepayment|part-payment) (?:is |shall be )?(?:permitted|allowed)/, w: 3, tag: 'Cannot repay early', why: 'You are not allowed to close the loan early, even if you have the money.', ask: 'Ask for the right to prepay at any time. For floating-rate loans to individuals, banks and NBFCs cannot charge for this.' },
    { re: /not (?:been )?(?:given|provided|handed|supplied) (?:with )?a copy|without (?:giving|providing) (?:a|any) copy|copy of (?:the|this) agreement (?:will|shall) not be (?:given|provided)/, w: 3, tag: 'No copy for you', why: 'You do not get your own copy of what you signed.', ask: 'Always keep a signed copy. Do not sign without one.' },
    { re: /convenient to the (?:owner|lessor|landlord|licensor)|after (?:a|the|another) new tenant|only (?:after|when) (?:a|the) (?:new|next) tenant/, w: 2, tag: 'No refund date', why: 'There is no deadline for returning your money.', ask: 'Ask for a refund within 7 to 30 days of handing over the keys.' },
    { re: /(ten|10|eight|six|nine|twelve) months.? (rent|license fee)/, w: 2, tag: 'Huge deposit', why: 'This deposit is far above normal. The Model Tenancy Act, 2021 caps residential deposits at two months’ rent in states that adopt it.', ask: 'Ask to reduce it to two or three months’ rent.' },
    { re: /borne entirely by the (tenant|licensee|borrower|employee|customer)|brokerage/, w: 1, tag: 'All costs on you', why: 'All the paperwork costs fall on you.', ask: 'Ask to share these costs equally.' },
    { re: /cash only|not obliged to issue a receipt/, w: 2, tag: 'No receipt', why: 'You will have no proof of payment.', ask: 'Pay by bank transfer or UPI so there is a record.' },
    { re: /without (his|her|your|further|seeking further) (consent|permission)|without seeking/, w: 2, tag: 'No consent', why: 'This is done without asking you.', ask: 'Ask that your consent is needed.' },
    { re: /lock the premises|remove the tenant.s belongings|(?:disconnect|cut off|stop|withhold)[^.]{0,30}(?:water|electricity|power|essential)(?: and (?:water|electricity|power))?(?: supply| supplies| connection)?/, w: 3, tag: 'Lock-out', why: 'The owner can lock you out on their own, without any court order.', ask: 'Remove this. Eviction should follow due legal process.' },
    { re: /on demand/, w: 1, tag: 'Recall', why: 'They can ask for all the money back at once.', ask: 'Ask that recall is allowed only on a defined default.' },
    { re: /debit any (bank )?account|as many times as required/, w: 3, tag: 'Open access to accounts', why: 'They can take money from any of your accounts, repeatedly.', ask: 'Allow auto-debit only from one account and only for the EMI amount.' },
    { re: /outside india/, w: 1, tag: 'Data abroad', why: 'Your data may be stored in another country.', ask: 'Ask where it is stored and which law protects it.' },
    { re: /\bas is\b|as-is/, w: 1, tag: 'No promises', why: 'They do not promise the service will work.', ask: 'Check what happens if the service fails.' },
    { re: /in india or abroad|any of its offices/, w: 1, tag: 'Can relocate you', why: 'You can be moved to another city or country.', ask: 'Ask for consent before any transfer out of your city.' },
    { re: /terminated immediately|terminate[^.]*immediate/, w: 1, tag: 'Instant dismissal', why: 'A small breach could cost you your job straight away.', ask: 'Ask for a warning and a chance to explain first.' },
    { re: /pay (the )?rent for the remaining period|three times the monthly rent|double the rent|twice the rent|rent for the full period/, w: 3, tag: 'Heavy penalty', why: 'The penalty is far larger than any real loss.', ask: 'Ask to limit it to one month’s rent.' },
      { re: /publish the name|photograph of the (?:defaulting )?borrower|in the locality/, w: 3, tag: 'Public shaming', why: 'Publicly shaming a borrower.', ask: 'Remove this.' },
    { re: /for (?:his|her|its|their) own use|requires the premises/, w: 1, tag: 'Own-use eviction', why: 'They can ask you to leave to use the home themselves.', ask: 'Ask for at least two to three months\u2019 notice in that case.' },
    { re: /arrears[^.]*previous occupants|previous occupants/, w: 2, tag: 'Old dues on you', why: 'You pay old dues.', ask: 'Remove this.' },
    { re: /immediately due|become due at once/, w: 2, tag: 'Whole amount due', why: 'One slip makes the entire remaining amount payable at once.', ask: 'Ask for a grace period and a written reminder before any recall.' },
    { re: /passport|aadhaar|blank cheques?/, w: 2, tag: 'Sensitive documents', why: 'Your identity documents or blank cheques could be misused.', ask: 'Never hand over originals or blank cheques. Share masked copies only.' },
    { re: /microphone|sms messages|messages and emails|cameras inside|(?:keep|retain|hold|have) (?:a |the )?duplicate keys?|borrower.s sms|\bsms\b/, w: 3, tag: 'Surveillance', why: 'This lets them see or hear your private life.', ask: 'Refuse this. It goes far beyond what the service needs.' },
    { re: /without the prior approval of the (lender|company|owner)|shall not (marry|change his job)/, w: 2, tag: 'Controls your life', why: 'You need their permission for personal decisions.', ask: 'Limit this to informing them, not asking permission.' },
    { re: /no obligation to repair|have no obligation/, w: 2, tag: 'No duty on them', why: 'The other side takes on no responsibility at all.', ask: 'Ask that the owner remains responsible for major repairs.' },
    { re: /amounts? demanded|as determined by the (lender|company|owner)/, w: 2, tag: 'Their numbers only', why: 'They decide the amount you owe and you cannot check it.', ask: 'Ask for an itemised statement you can verify.' },
    // protective phrases
    { re: /do(es)? not share|never share|will not share|only (when|to|for) you/, w: -3, tag: 'Limited use', why: 'Your information is used only for a narrow purpose.', good: true },
    { re: /nothing in (this|these) [a-z ]+ limits/, w: -3, tag: 'Your rights kept', why: 'Your basic legal rights are protected.', good: true },
    { re: /(owner|landlord|licensor|lessor|company|lender) (shall|will) (carry out|repair|insure|compensate|be responsible|fix|get the)|(carried out|borne|repaired) by the (owner|landlord|licensor|lessor)/, w: -2, tag: 'Duty on them', why: 'The other side has to take care of this.', good: true },
    { re: /\beither party/, w: -1, tag: 'Applies to both', why: 'This applies equally to both sides.', good: true },
    { re: /mutual(ly)? (consent|agreement|appointed)|signed by both parties|by both parties/, w: -2, tag: 'Needs both to agree', why: 'Both sides must agree.', good: true },
    { re: /normal wear and tear/, w: -2, tag: 'Wear and tear excluded', why: 'You do not pay for normal ageing of the property.', good: true },
    { re: /(refunded|returned|delete[a-z]*)[^.]*within \d+ days|within \d+ days of (vacating|the end|handover|the handover)/, w: -1, tag: 'Clear deadline', why: 'There is a clear deadline.', good: true },
    { re: /reasonable time|after giving|days.? (prior )?(written )?notice|at least \d+ days|in advance/, w: -1, tag: 'Advance notice', why: 'You get a warning first.', good: true },
    { re: /shall not exceed \d+(\.\d+)?\s*%|not exceed 1%/, w: -1, tag: 'Capped', why: 'There is a cap on the amount.', good: true },
    { re: /itemised|with bills/, w: -1, tag: 'Proof needed', why: 'Deductions must be backed by bills.', good: true },
    { re: /consumer forum|grievance officer|statutory rights/, w: -1, tag: 'Way to complain', why: 'You keep a way to complain.', good: true },
    { re: /withdraw consent|opt-in|do(es)? not sell/, w: -2, tag: 'Your control', why: 'You stay in control of your data.', good: true },
    { re: /laws of india/, w: -1, tag: 'Indian law', why: 'Indian law and courts apply.', good: true }
  ];

  /* ---------- Plain-language text for every rule (written for a Class 10 reader) ----------
     title: short heading · why: what it means for you · ask: what to request · law: the rule behind it (all-India) */
  const SIMPLE = {
    'One-sided power': { title: 'Only they get to decide', why: 'The other side can decide this alone. You get no say in it.', ask: 'Ask that both sides must agree in writing, or that a clear rule is written in.' },
    'No warning': { title: 'They can act without telling you', why: 'They can do this without warning you first.', ask: 'Ask for written notice first: at least 24 hours for visits and 30 days for big changes.' },
    'Any time': { title: 'This can happen at any time', why: 'There is no fixed time for this, so it can happen whenever they like.', ask: 'Ask for fixed dates, or a notice period before it happens.' },
    'No refund': { title: 'You will not get this money back', why: 'Money you pay here is gone, even if you cancel or the service is not given.', ask: 'Ask for a part refund if you cancel early or the service is not given.' },
    'Lose your money': { title: 'You can lose money you already paid', why: 'If this happens, they keep money you have already paid them.', ask: 'Ask them to cut only the real loss, not the whole amount. For a deposit, one month’s rent at most.', law: 'Indian Contract Act, 1872, Sec. 74: courts allow only reasonable compensation, not the full penalty written in the agreement.' },
    'No reason needed': { title: 'They can end it without a reason', why: 'They can end the agreement or your account without giving any reason.', ask: 'Ask that they can end it only for clear reasons, with notice and time to fix the problem.' },
    'Pay their losses': { title: 'You may have to pay for their losses', why: 'If they lose money, you may have to pay them back, even for things you did not do.', ask: 'Ask that you pay only for damage that you yourself caused.' },
    'Very wide wording': { title: 'The words cover too much', why: 'The wording is so wide that it also covers things that are not your fault.', ask: 'Ask them to list the exact situations instead.' },
    'Escapes blame': { title: 'They take no responsibility', why: 'Even if something goes wrong because of them, they say they are not responsible.', ask: 'Ask that they stay responsible for their own mistakes and carelessness.' },
    'Forever': { title: 'This permission never ends', why: 'The permission you give lasts forever, and you cannot take it back.', ask: 'Ask that it ends when you delete your content or close the account.' },
    'Unpaid use': { title: 'They can earn from it without paying you', why: 'They can use your things to make money without paying you.', ask: 'Ask that they need your permission, or must pay you, before using it to make money.' },
    'Data shared': { title: 'Your personal data goes to others', why: 'Your personal details can be given to other companies, such as advertisers.', ask: 'Ask that they share your data only if you say yes, and that they name who gets it.', law: 'Digital Personal Data Protection Act, 2023: your data should be used only with your clear consent and for a stated purpose.' },
    'Phone access': { title: 'They can read your contacts and photos', why: 'The app can see your contacts, photos or call history. Some loan apps have used this to shame borrowers.', ask: 'Do not give these permissions.', law: 'RBI digital lending rules: lending apps must not access your contacts, files, photos or call logs.' },
    'Always on': { title: 'They track you all the time', why: 'They keep collecting information even when you are not using the app.', ask: 'Allow location only while you are using the app.' },
    'Contacts others': { title: 'They may call your family or office', why: 'They may contact your family, friends or employer about your matter.', ask: 'Ask that they contact only you.', law: 'RBI fair practice rules: recovery agents must not harass you or the people close to you.' },
    'Auto-renewal': { title: 'It renews and charges you again on its own', why: 'You will be charged again automatically unless you remember to cancel.', ask: 'Ask for a reminder before renewal, or turn off auto-renewal on day one.' },
    'Price may rise': { title: 'The price can go up later', why: 'When it renews, you may pay more than you paid the first time.', ask: 'Ask them to keep the same price for at least one more renewal.' },
    'Can change the deal': { title: 'They can change the deal after you sign', why: 'They can change the terms, rent or interest after you have signed.', ask: 'Ask that any change needs your written agreement, or lets you leave without a penalty.' },
    'Backdated': { title: 'Changes can apply to the past', why: 'A change made today can be charged for months that have already gone.', ask: 'Ask that changes apply only to future payments.' },
    'Daily charge': { title: 'The fine grows every day', why: 'The fine is charged for every day of delay, so a short delay becomes a big amount.', ask: 'Ask for one small, fixed late fee instead.', law: 'Indian Contract Act, 1872, Sec. 74: a penalty much bigger than the real loss can be challenged.' },
    'Compounding': { title: 'Fines are added on top of fines', why: 'Charges keep adding up on top of earlier charges.', ask: 'Ask for simple charges that do not grow on themselves.' },
    'On the full amount': { title: 'Charged on the whole amount', why: 'The charge is on the full amount, not only on the part you have not paid.', ask: 'Ask that charges apply only to the amount that is overdue.' },
    'Flat interest': { title: 'The real interest is much higher', why: 'Interest is charged on the full loan the whole time, even as you repay. The real yearly rate is almost double what it looks like.', ask: 'Ask for interest on the balance you still owe, and the APR in writing.', law: 'RBI rules: lenders must give a Key Fact Statement that shows the APR (the true yearly cost) before you sign.' },
    'No cap': { title: 'There is no limit on what you pay', why: 'There is no upper limit, so the amount you may have to pay can keep growing.', ask: 'Ask for a fixed maximum amount.' },
    'Gives up rights': { title: 'You give up your right to complain', why: 'This stops you from questioning their numbers or going to a court or authority.', ask: 'Remove this. You should always be able to raise a complaint.', law: 'Indian Contract Act, 1872, Sec. 28: a clause that stops you from going to court is void.' },
    'No court': { title: 'You cannot go to court', why: 'You must use private arbitration and cannot join others with the same problem.', ask: 'Ask to keep the right to go to a consumer court.', law: 'Consumer Protection Act, 2019: consumers can still approach the Consumer Commission over unfair terms.' },
    'They pick the judge': { title: 'They choose the judge for any dispute', why: 'Only the other side chooses the person (arbitrator) who will decide any fight.', ask: 'Ask that both sides choose the arbitrator together.', law: 'Supreme Court (CORE case, 2024): one side alone should not appoint the arbitrator.' },
    'Far-away disputes': { title: 'Disputes will be far from you', why: 'You may have to fight a case in another city, or even under a foreign country’s law.', ask: 'Ask that cases are heard where you live, under Indian law.' },
    'Unfair costs': { title: 'You pay for the owner’s repairs', why: 'You are asked to pay for big repairs or work that is normally the owner’s job.', ask: 'Ask that major and structural repairs stay with the owner.' },
    'Lock-in': { title: 'You cannot leave for a fixed time', why: 'For this period you cannot leave without paying a penalty.', ask: 'Ask for a shorter lock-in, and that the same rule applies to the owner too.' },
    'Exit fee': { title: 'You pay a big amount if you leave early', why: 'If you leave before the time written here, you must pay a large fixed amount.', ask: 'Ask that the amount reduces every month, or covers only real training costs with bills.', law: 'Indian Contract Act, 1872, Sec. 74: only a reasonable amount can be recovered, not any figure written in.' },
    'Holds your documents': { title: 'They keep your original certificates', why: 'Keeping your original certificates is a way to stop you from leaving.', ask: 'Give copies only. Originals should be checked and returned the same day.' },
    'Non-compete': { title: 'Stops you working elsewhere later', why: 'It tries to stop you from working in the same field after you leave.', ask: 'Ask them to remove it.', law: 'Indian Contract Act, 1872, Sec. 27: a ban on working elsewhere after you leave is generally not valid.' },
    'Claims side projects': { title: 'They claim your personal projects', why: 'They say they own even the things you make in your own free time.', ask: 'Ask that they own only work done for them, during work hours or with their equipment.' },
    'Watches private life': { title: 'They can watch your private accounts', why: 'They can check your personal phone, email or social media.', ask: 'Ask that monitoring is only on office devices and office accounts.' },
    'Salary cuts': { title: 'They can cut your salary', why: 'Money can be taken out of your salary.', ask: 'Ask that nothing is cut from your salary without your written consent.' },
    'One-way notice': { title: 'Different notice rules for you and them', why: 'You must give a long notice to leave, but they can remove you without any notice.', ask: 'Ask for the same notice period for both sides.' },
    'Personal life': { title: 'Rules about your private life', why: 'It controls who can visit you or what you can do in your own home.', ask: 'Ask them to remove rules about guests and personal life.' },
    'No refund date': { title: 'No date for returning your deposit', why: 'There is no deadline, so the deposit can be returned whenever they like.', ask: 'Ask for the deposit back within 7 to 30 days of handing over the keys.' },
    'Huge deposit': { title: 'The deposit is very high', why: 'This deposit is much more than usual. The national Model Tenancy Act suggests two months’ rent.', ask: 'Ask to bring it down to two or three months’ rent.' },
    'All costs on you': { title: 'You pay all the paperwork costs', why: 'All costs such as stamp duty or brokerage are put on you.', ask: 'Ask to share these costs equally.' },
    'No receipt': { title: 'No proof that you paid', why: 'You may not get a receipt, so you cannot prove you paid.', ask: 'Pay by bank transfer or UPI, and ask for a receipt every month.' },
    'No consent': { title: 'Done without asking you', why: 'This can be done without your permission.', ask: 'Ask that your permission is needed.' },
    'Lock-out': { title: 'They can lock you out', why: 'The owner can lock the home or remove your things without going to court.', ask: 'Remove this. Eviction must follow the legal process.' },
    'Recall': { title: 'They can ask for all the money at once', why: 'They can demand the whole loan back at any time.', ask: 'Ask that this applies only if you miss payments.' },
    'Open access to accounts': { title: 'They can take money from any account', why: 'They can take money from any of your bank accounts, again and again.', ask: 'Allow auto-debit only from one account and only for the EMI amount.' },
    'Data abroad': { title: 'Your data may be stored abroad', why: 'Your data may be kept on computers outside India.', ask: 'Ask where it is stored and how it is protected.' },
    'No promises': { title: 'No promise that it will work', why: 'They do not promise that the service will work properly.', ask: 'Check what happens and what you get back if it fails.' },
    'Can relocate you': { title: 'They can move you to another city', why: 'You can be transferred to another city or country.', ask: 'Ask that a transfer out of your city needs your consent.' },
    'Instant dismissal': { title: 'You can lose your job at once', why: 'A small mistake could mean losing your job straight away.', ask: 'Ask for a warning and a chance to explain first.' },
    'Heavy penalty': { title: 'A very heavy penalty', why: 'The penalty is much bigger than any real loss.', ask: 'Ask to limit it to one month’s rent.', law: 'Indian Contract Act, 1872, Sec. 74: courts allow only reasonable compensation.' },
    'Whole amount due': { title: 'One missed payment makes everything due', why: 'If you miss one payment, the whole remaining amount must be paid at once.', ask: 'Ask for a grace period and a written reminder first.' },
    'Sensitive documents': { title: 'They ask for very sensitive documents', why: 'Your passport, Aadhaar or blank cheques could be misused.', ask: 'Never give originals or blank cheques. Share masked copies only.' },
    'Surveillance': { title: 'They can watch or listen to you', why: 'This lets them see or hear your private life.', ask: 'Refuse this. It is far more than they need.' },
    'Controls your life': { title: 'You need their permission for personal choices', why: 'You must ask them before making personal decisions, such as changing jobs or address.', ask: 'Ask that you only need to inform them, not ask permission.' },
    'No duty on them': { title: 'They take no responsibility at all', why: 'The other side does not have to do anything for you.', ask: 'Ask that the owner stays responsible for major repairs.' },
    'Their numbers only': { title: 'Only their numbers count', why: 'They decide how much you owe, and you cannot check it.', ask: 'Ask for a clear statement with every charge listed.' },
    'Public shaming': { title: 'They can shame you in public', why: 'They may publish your name or photo, or tell your neighbours, if you miss a payment.', ask: 'Remove this. Shaming is not an allowed way to recover a loan.', law: 'RBI fair practice rules forbid humiliating borrowers. In Karnataka, coercive recovery by microfinance firms and private lenders is a crime.' },
    'Own-use eviction': { title: 'They can ask you to leave for their own use', why: 'The owner can ask you to leave if they want to live in the home themselves.', ask: 'Ask for at least two to three months\u2019 notice in that case, with the deposit returned on the same day.' },
    'Old dues on you': { title: 'You pay someone else\u2019s old bills', why: 'You are asked to pay unpaid bills or taxes left by earlier tenants.', ask: 'Remove this. Get the meter readings and bills cleared before you move in.' },
    'Limited use': { title: 'Your information is used only for this', why: 'Your information is used only for a narrow, stated purpose.' },
    'Your rights kept': { title: 'Your basic rights are protected', why: 'The agreement keeps your basic legal rights safe.' },
    'Duty on them': { title: 'The other side has to do this', why: 'This is the other side’s job, not yours.' },
    'Applies to both': { title: 'Same rule for both sides', why: 'This rule applies equally to both sides.' },
    'Needs both to agree': { title: 'Both sides must agree', why: 'Nothing changes unless both sides agree.' },
    'Wear and tear excluded': { title: 'Normal wear is not charged', why: 'You do not pay for normal ageing of the home, like faded paint.' },
    'Clear deadline': { title: 'There is a clear deadline', why: 'There is a fixed date, so you know when it will happen.' },
    'Advance notice': { title: 'You get notice first', why: 'You will be told in advance.' },
    'Capped': { title: 'There is a limit', why: 'The amount has an upper limit.' },
    'Proof needed': { title: 'They must show proof', why: 'Any cut must be backed by bills.' },
    'Way to complain': { title: 'You can complain', why: 'You keep a way to raise a complaint.' },
    'Your control': { title: 'You stay in control', why: 'You can say no, or change your mind later.' },
    'Indian law': { title: 'Indian law applies', why: 'Indian law and Indian courts apply.' }
  };
  LEX.forEach(l => { const s = SIMPLE[l.tag]; if (s) { l.key = l.tag; l.tag = s.title; l.why = s.why; if (s.ask) l.ask = s.ask; if (s.law) l.law = s.law; } });

  // Who holds the power in this clause? If the reader ("you", "the Tenant"...) is the one who
  // "may/can" do something, phrases like "at any time" give them flexibility instead of taking it away.
  const READER = /\b(you|the (tenant|lessee|licensee|borrower|user|customer|employee|student|buyer|client|member|resident))\b( alone)? (may|can|is free to|are free to|is entitled to|are entitled to|has the right to|have the right to)\b/;
  function actor(text) {
    const t = text.toLowerCase();
    const m = t.match(READER);
    const first = t.search(/\b(may|can|shall|must|will)\b/);
    return m && (first === -1 || m.index <= first + 2) ? 'reader' : 'other';
  }
  // Lessee/Lessor style documents use the same rules as Tenant/Owner. Keeps a map back to the original positions.
  const LEX_SWAP = { tenantable: 'habitable', lessee: 'tenant', lessees: 'tenants', lessor: 'owner', lessors: 'owners' };
  function lexNorm(text) {
    const src = text.toLowerCase().replace(/[‘’]/g, "'");
    let t = '', last = 0, m; const map = [], re = /\b(?:tenantable|lessees?|lessors?)\b/g;
    while ((m = re.exec(src))) {
      t += src.slice(last, m.index); for (let i = last; i < m.index; i++) map.push(i);
      const r = LEX_SWAP[m[0]]; t += r; for (let i = 0; i < r.length; i++) map.push(m.index + Math.min(i, m[0].length - 1));
      last = m.index + m[0].length;
    }
    t += src.slice(last); for (let i = last; i <= src.length; i++) map.push(i);
    return { t, map };
  }
  function lexicon(text) {
    const t = lexNorm(text).t;
    const who = actor(text);
    const hits = [];
    for (const r of LEX) {
      const m = t.match(r.re);
      if (!m) continue;
      if (r.flip && who === 'reader') hits.push({ ...r, w: -1, good: true, tag: 'This choice is yours', why: 'This freedom is given to you, not taken away from you.', ask: null, match: m[0], index: m.index });
      else hits.push({ ...r, match: m[0], index: m.index });
    }
    const sum = hits.reduce((s, h) => s + h.w, 0);
    const score = sum > 0 ? 1 - Math.exp(-sum / 3) : 0; // squashes 0..inf into 0..1
    return { hits, sum, score, actor: who };
  }

  /* ---------------- 5. Named entity recognition (rule-based) ---------------- */
  const NUMWORDS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|thirty|sixty|ninety';
  const ENT_PATTERNS = [
    { type: 'MONEY', re: /(?:rs\.?|₹|inr)\s?\d(?:[\d,]*\d)?(?:\.\d+)?(?:\s?\/-)?(?:\s?(?:lakh|lakhs|crore|crores))?/gi },
    { type: 'PERCENT', re: /\d+(?:\.\d+)?\s?%(?:\s(?:per|a)\s(?:annum|month|year|day))?/gi },
    { type: 'DURATION', re: new RegExp('\\b(?:\\d+|' + NUMWORDS + ')(?:\\s?\\(\\d+\\))?\\s(?:calendar\\s|working\\s)?(?:days?|weeks?|months?|years?)(?:.?\\s(?:rent|notice|salary))?', 'gi') },
    { type: 'DATE', re: /\b\d{1,2}(?:st|nd|rd|th)?\s(?:day\sof\s)?(?:january|february|march|april|may|june|july|august|september|october|november|december)\s\d{4}\b|\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b\d{1,2}(?:st|nd|rd|th)\s(?:day\s)?of\s(?:every|each)\s(?:calendar\s)?month/gi },
    { type: 'PARTY', re: /\b(?:the\s)?(?:owner|landlord|tenant|lessor|lessee|licensor|licensee|borrower|lender|guarantor|employee|employer|company|user|customer)\b/gi },
    { type: 'LAW', re: /\b[A-Z][a-zA-Z]+(?:\s(?:and|of|[A-Z][a-zA-Z]+))*\sAct,?\s\d{4}\b/g },
    { type: 'PLACE', re: /\b(?:Bengaluru|Bangalore|Mumbai|New Delhi|Delhi|Chennai|Hyderabad|Pune|Kolkata|Singapore|India)\b/g }
  ];
  function entities(text) {
    const out = [];
    for (const p of ENT_PATTERNS) {
      p.re.lastIndex = 0; let m;
      while ((m = p.re.exec(text))) out.push({ type: p.type, text: m[0].trim(), start: m.index, end: m.index + m[0].length });
    }
    // remove overlaps: keep the longest span
    out.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
    const res = []; let lastEnd = -1;
    for (const e of out) { if (e.start >= lastEnd) { res.push(e); lastEnd = e.end; } }
    return res;
  }

  function moneyValue(s) {
    const m = s.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
    if (!m) return null;
    let v = parseFloat(m[1]);
    if (/lakh/i.test(s)) v *= 1e5; if (/crore/i.test(s)) v *= 1e7;
    return v;
  }

  /* ---------------- 6. Clause segmentation ---------------- */
  const ABBR = /\b(rs|no|nos|mr|mrs|ms|dr|pvt|ltd|co|i\.e|e\.g|etc|vs|sr|jr|st|art|sec|cl)\.$/i;
  function sentences(text) {
    const parts = []; let cur = '';
    const toks = text.split(/(\s+)/);
    for (const t of toks) {
      cur += t;
      if (/[.!?]["')]?$/.test(t) && !ABBR.test(t) && !/^\d+\.$/.test(t) && !/\b[A-Z]\.$/.test(t)) { parts.push(cur.trim()); cur = ''; }
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts.filter(Boolean);
  }

  // Lines that are layout noise in real documents: page numbers, signature lines, running headers
  const NOISE = /^\s*(?:(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?|[-_.…\s]{3,}|(?:signature|signed|witness(?:es)?|place|date|name)\s*(?:of [a-z ]+)?\s*[:\-]?\s*[_.\s]*|page \d+ of \d+.*)\s*$/i;
  function segment(doc) {
    // text copied from PDFs often has every clause on one line: "...notice. 2. The Owner..."
    const lines = doc.replace(/\r/g, '').replace(/ /g, ' ')
      .replace(/^(\s*\d{1,2})[,;](\s+[A-Z(])/gm, '$1.$2')     // OCR often reads "4." as "4,"
      .replace(/_{3,}/g, ' ')                                 // signature lines
      .replace(/(\w)-\n(\w)/g, '$1$2')                      // re-join words hyphenated across lines
      .replace(/([.;:])\s+(\(?\d{1,2}(?:\.\d+)?[.)]|\([a-z]\))\s+(?=[A-Z])/g, '$1\n$2 ')
      .split(/\n/);
    const blocks = []; let buf = [];
    const NUM = /^\s*(?:(?:clause|article|section)\s+)?(?:\d+(?:\.\d+)*[.):]?(?=\s+[A-Z(])|\d+(?:\.\d+)*[.)]|\([a-z0-9]+\)|[a-z][.)]|[ivx]+[.)])\s+/i;
    const flush = () => { if (buf.length) { blocks.push(buf.join(' ').replace(/\s+/g, ' ').trim()); buf = []; } };
    const isHeadLine = ln => {
      const t = ln.trim().replace(NUM, '');
      const w = (t.match(/[A-Za-z]+/g) || []);
      if (!w.length || w.length > 7 || /[.;,]$/.test(t)) return false;
      const caps = w.filter(x => /^[A-Z]/.test(x)).length;
      return t === t.toUpperCase() || caps >= Math.ceil(w.length * 0.6);
    };
    for (const ln of lines) {
      if (!ln.trim() || NOISE.test(ln) || /witnesseth|in witness whereof/i.test(ln)) { flush(); continue; }
      if (isHeadLine(ln)) { flush(); blocks.push(ln.trim()); continue; }   // a heading on its own line
      if (NUM.test(ln)) flush();
      buf.push(ln.trim());
    }
    flush();
    const clauses = []; let title = null; let pendingHead = null;
    const words = t => (t.match(/[A-Za-z]+/g) || []).length;
    for (const b of blocks) {
      const upper = b === b.toUpperCase() && /[A-Z]{3}/.test(b);
      const numbered = NUM.test(b);
      // standalone headings: ALL CAPS lines, or short lines without a full stop ("Security Deposit")
      if (b.length < 90 && !/[.;]$/.test(b) && (upper || (!numbered && words(b) <= 6)) || (numbered && words(b) <= 5 && !/[.;]$/.test(b))) {
        const h = b.replace(NUM, '').replace(/[:\-–]\s*$/, '').trim();
        if (!title && !clauses.length && upper) title = b; else pendingHead = h.length < 60 ? h : null;
        if (numbered) pendingHead = { num: b.match(/^\s*(?:(?:clause|article|section)\s+)?([^\s]+?)[.):]?\s/i)[1].replace(/[().:]/g, ''), h };
        continue;
      }
      if (words(b) < 4) continue;   // stray fragments, initials, stamps
      let body = b.replace(NUM, '');
      let heading = null;
      const hm = body.match(/^([A-Z][A-Za-z'’ &/-]{2,40})\s*[:–—]\s+/);
      if (hm && words(hm[1]) <= 5) { heading = hm[1]; body = body.slice(hm[0].length); }
      let num = numbered ? b.match(/^\s*(?:(?:clause|article|section)\s+)?([^\s]+?)[.):]?\s/i)[1].replace(/[().:]/g, '') : null;
      if (pendingHead) {
        if (typeof pendingHead === 'object') { num = num || pendingHead.num; heading = heading || pendingHead.h; }
        else heading = heading || pendingHead.replace(/\b([A-Z])([A-Z]+)\b/g, (m, a, r) => a + r.toLowerCase());
        pendingHead = null;
      }
      const sents = sentences(body);
      if (!numbered && !heading && sents.length > 3) {
        sents.forEach(t => { if (words(t) >= 4) clauses.push({ num: null, heading: null, text: t, intro: false }); });
      } else {
        clauses.push({ num, heading, text: body, intro: !numbered && !heading && clauses.length === 0 });
      }
    }
    clauses.forEach((c, i) => {
      c.id = i;
      if (c.heading && c.heading === c.heading.toUpperCase()) c.heading = c.heading.toLowerCase().replace(/(^|[\s/&])([a-z])/g, (m, a, b) => a + b.toUpperCase());
    });
    return { title, clauses };
  }

  /* ---------------- 7. Document type & perspective ---------------- */
  const DOCTYPES = {
    rental: { label: 'Rental agreement', you: ['tenant', 'lessee', 'licensee'], them: ['owner', 'landlord', 'lessor', 'licensor'], themName: 'the owner',
      cues: /\b(rent|tenant|landlord|owner|lessee|lessor|licensee|licensor|premises|flat|vacate|tenancy)\b/g },
    loan: { label: 'Loan agreement', you: ['borrower'], them: ['lender'], themName: 'the lender',
      cues: /\b(loan|borrower|lender|instalments?|emi|interest|foreclos\w*|disburs\w*|repay\w*|credit)\b/g },
    app: { label: 'App terms & privacy', you: ['user', 'customer'], them: ['company'], themName: 'the company',
      cues: /\b(app|service|account|users?|subscription|content|privacy|cookies|upload\w*|data)\b/g },
    job: { label: 'Job offer / employment', you: ['employee'], them: ['company', 'employer'], themName: 'the company',
      cues: /\b(employee|employment|salary|probation|offer|resign\w*|designation|joining|notice period|working hours)\b/g }
  };
  function docType(text) {
    const t = text.toLowerCase(); const scores = {};
    for (const k in DOCTYPES) scores[k] = (t.match(DOCTYPES[k].cues) || []).length;
    const tot = Object.values(scores).reduce((a, b) => a + b, 0) || 1;
    const best = Object.keys(scores).reduce((a, b) => (scores[a] >= scores[b] ? a : b));
    const probs = {}; for (const k in scores) probs[k] = scores[k] / tot;
    return { type: best, probs, ...DOCTYPES[best] };
  }

  /* ---------------- 8. Plain-language rewriting ---------------- */
  // ordered list: longer phrases first
  const PLAIN = [
    [/\(hereinafter[^)]*\)/gi, ''], [/,?\s*(hereinafter|herein after) (referred to as|called|known as)\s+(the\s+)?["\u201c]?[A-Za-z ]+?["\u201d]?(?=\s+of the (one|other|first|second) part|[,.;)]|\s+and\b)(\s+of the (one|other|first|second) part)?/gi, ''], [/\(referred to as[^)]*\)/gi, ''], [/\(the "[^"]*"\)/gi, ''],
    [/notwithstanding anything contained herein,?\s*/gi, 'regardless of anything else in this agreement, '],
    [/it is hereby agreed that\s*/gi, ''],
    [/in the event that/gi, 'if'], [/in the event of/gi, 'if there is'], [/in case of/gi, 'if there is'],
    [/prior to/gi, 'before'], [/subsequent to/gi, 'after'], [/pursuant to/gi, 'under'], [/in accordance with/gi, 'as per'],
    [/on or before/gi, 'by'],
    [/at (his|her|its|their) sole discretion/gi, 'whenever they alone decide'], [/at the sole discretion of management/gi, 'only if management decides'],
    [/in (its|his|her) (sole )?opinion/gi, 'as they alone judge'], [/as and when demanded/gi, 'whenever asked'],
    [/any amount (he|she|it) deems fit/gi, 'any amount they choose'], [/deems? fit/gi, 'chooses'],
    [/without assigning any reason/gi, 'without giving any reason'],
    [/shall stand forfeited/gi, 'will be taken away from you'], [/stand forfeited/gi, 'be taken away'],
    [/forfeiture of/gi, 'loss of'],
    [/indemnify (the \w+) against/gi, 'pay $1 back for'], [/indemnify/gi, 'cover the losses of'],
    [/liquidated damages/gi, 'a fixed penalty'], [/jointly and severally/gi, 'each fully'],
    [/perpetual/gi, 'permanent'], [/irrevocable/gi, 'non-cancellable'], [/royalty-free/gi, 'free-of-charge'],
    [/supersedes all prior discussions/gi, 'replaces anything agreed earlier'],
    [/constitutes the entire agreement/gi, 'is the complete agreement'],
    [/conclusive proof/gi, 'final proof'], [/waives? the right to/gi, 'gives up the right to'], [/waive your right to/gi, 'give up your right to'],
    [/the seat of arbitration/gi, 'the place of arbitration'], [/sole arbitrator/gi, 'single private judge (arbitrator)'],
    [/shall have jurisdiction/gi, 'will hear any court case'], [/shall be governed by/gi, 'follows'], [/are governed by/gi, 'follow'],
    [/with immediate effect/gi, 'immediately'], [/forthwith/gi, 'immediately'],
    [/foreclose/gi, 'repay early (foreclose)'], [/disbursal/gi, 'payout'], [/statutory deductions/gi, 'tax and PF deductions'],
    [/per annum/gi, 'per year'], [/whatsoever/gi, 'at all'], [/aforesaid/gi, 'mentioned above'],
    [/herein(after)?/gi, 'in this agreement'], [/thereof/gi, 'of it'], [/therein/gi, 'in it'], [/hereby/gi, ''],
    [/whereas/gi, 'while'], [/expiry/gi, 'end'], [/commence(ment)?/gi, 'start'], [/\bterminated\b/gi, 'dismissed'], [/\bterminates\b/gi, 'ends'], [/\bterminate\b/gi, 'end'], [/\btermination\b/gi, 'ending'],
    [/vacate the premises/gi, 'move out'], [/vacates the premises/gi, 'moves out'], [/the premises/gi, 'the home'],
    [/shall not/gi, 'must not'], [/shall be/gi, 'will be'], [/shall/gi, 'must'],
    [/is payable/gi, 'must be paid'], [/shall attract/gi, 'will lead to'], [/attract/gi, 'lead to'], [/levied/gi, 'charged'],
    [/reserves the right to/gi, 'can'], [/is not obliged to/gi, 'does not have to'],
    [/as required by law/gi, 'when the law requires']
  ];
  function capFirst(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function plainify(text, dt) {
    let s = text; const changes = [];
    for (const [re, rep] of PLAIN) {
      s = s.replace(re, function (m) {
        const r = typeof rep === 'string' ? rep.replace(/\$1/g, arguments[1] || '') : rep;
        changes.push({ from: m, to: r.trim() || '(removed)' });
        return r;
      });
    }
    if (dt) {
      // perspective shift: the reader's party becomes "you"
      const you = dt.you.join('|');
      const them = dt.them.join('|');
      // the reader's party: "the Tenant" / "Tenant" (capitalised) -> you
      const both = arr => arr.map(n => n + '|' + capFirst(n)).join('|');
      const youRe = '(?:\\b[Tt]he (?:' + both(dt.you) + ')|\\b(?:' + dt.you.map(capFirst).join('|') + '))';
      const themRe = '(?:\\b[Tt]he (?:' + both(dt.them) + ')|\\b(?:' + dt.them.map(capFirst).join('|') + '))';
      s = s.replace(new RegExp(youRe + "['’]s\\b", 'g'), 'your')
           .replace(new RegExp(youRe + '\\b', 'g'), 'you')
           .replace(new RegExp(themRe + "['’]s\\b", 'g'), dt.themName + '’s')
           .replace(new RegExp(themRe + '\\b', 'g'), dt.themName);
      // pronouns that refer back to the reader (only after "you" has appeared in the clause)
      const yi = s.search(/\byour?\b/i);
      if (yi >= 0) {
        const head = s.slice(0, yi), tail = s.slice(yi);
        s = head + tail.replace(/\b(his|her) (own|salary|family|job|work|residence|actions|belongings|guests|login|credentials)\b/gi, 'your $2')
                       .replace(/\b(he|she) (has|must|may|shall|will|pays|leaves|is)\b/gi, (m, p, v) => 'you ' + v)
                       .replace(/\bto (him|her)\b/gi, 'to you');
      }
      s = s.replace(/\b(account|accounts) of you\b/gi, '$1 of yours');
      // subject-verb agreement after "you"
      const fix = { has: 'have', is: 'are', was: 'were', does: 'do', confirms: 'confirm', agrees: 'agree', permits: 'permit', authorises: 'authorise', authorizes: 'authorize', pays: 'pay', waives: 'give up', gives: 'give', vacates: 'vacate', leaves: 'leave', fails: 'fail', commits: 'commit', grants: 'grant', resides: 'live', owns: 'own', moves: 'move', overstays: 'overstay', finds: 'find', joins: 'join', assigns: 'assign', keeps: 'keep' };
      s = s.replace(/\byou (has|is|was|does|confirms|agrees|permits|authorises|authorizes|pays|waives|gives|vacates|leaves|fails|commits|grants|resides|owns|moves|overstays|finds|joins|assigns|keeps)\b/gi, (m, v) => 'you ' + fix[v.toLowerCase()]);
      s = s.replace(/you give up the right/gi, 'you give up the right').replace(/and gives up the right/gi, 'and give up the right');
    }
    s = s.replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').replace(/\s+\./g, '.').replace(/,\s*,/g, ',').trim();
    s = s.replace(/(?<!\b(?:Ltd|Pvt|Rs|No|Mr|Mrs|Ms|Dr|Co|R|K))([.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
    return { text: capFirst(s), changes };
  }

  /* ---------------- 9. Readability ---------------- */
  function syllables(w) {
    w = w.toLowerCase().replace(/[^a-z]/g, '');
    if (!w) return 0; if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const m = w.match(/[aeiouy]{1,2}/g);
    return m ? m.length : 1;
  }
  function readability(text) {
    const sents = sentences(text.replace(/\n+/g, ' ')).filter(s => /[a-z]/i.test(s));
    const words = text.match(/[A-Za-z][A-Za-z'-]*/g) || [];
    if (!words.length) return { flesch: 0, words: 0, sentences: 0, wps: 0 };
    const syl = words.reduce((s, w) => s + syllables(w), 0);
    const S = Math.max(1, sents.length);
    const flesch = 206.835 - 1.015 * (words.length / S) - 84.6 * (syl / words.length);
    return { flesch: Math.round(Math.max(0, Math.min(100, flesch))), words: words.length, sentences: S, wps: +(words.length / S).toFixed(1) };
  }
  function fleschLabel(f) {
    if (f >= 70) return 'Easy'; if (f >= 60) return 'Plain English'; if (f >= 50) return 'Fairly hard';
    if (f >= 30) return 'Hard (college level)'; return 'Very hard (graduate level)';
  }

  /* ---------------- 10. TF-IDF, BM25 and TextRank ---------------- */
  function buildIdf(docsFeats) {
    const df = new Map(); const N = docsFeats.length;
    docsFeats.forEach(d => new Set(d).forEach(f => df.set(f, (df.get(f) || 0) + 1)));
    const idf = new Map(); for (const [f, n] of df) idf.set(f, Math.log((N + 1) / (n + 1)) + 1);
    return { idf, N, df };
  }
  function tfidfVec(feats, idf) {
    const tf = new Map(); feats.forEach(f => tf.set(f, (tf.get(f) || 0) + 1));
    const v = new Map(); let norm = 0;
    for (const [f, n] of tf) { const w = (1 + Math.log(n)) * (idf.get(f) || 1); v.set(f, w); norm += w * w; }
    norm = Math.sqrt(norm) || 1; for (const [f, w] of v) v.set(f, w / norm);
    return v;
  }
  function cosine(a, b) { let s = 0; for (const [f, w] of a) if (b.has(f)) s += w * b.get(f); return s; }

  function bm25Index(docsFeats, k1 = 1.4, b = 0.75) {
    const { df, N } = buildIdf(docsFeats);
    const avg = docsFeats.reduce((s, d) => s + d.length, 0) / Math.max(1, N);
    return function score(qFeats, i) {
      const d = docsFeats[i]; const tf = new Map(); d.forEach(f => tf.set(f, (tf.get(f) || 0) + 1));
      let s = 0;
      for (const q of new Set(qFeats)) {
        const n = tf.get(q); if (!n) continue;
        const idf = Math.log(1 + (N - (df.get(q) || 0) + 0.5) / ((df.get(q) || 0) + 0.5));
        s += idf * (n * (k1 + 1)) / (n + k1 * (1 - b + b * d.length / avg));
      }
      return s;
    };
  }

  function textRank(vecs, d = 0.85, iters = 40) {
    const n = vecs.length; if (!n) return [];
    const W = vecs.map((a, i) => vecs.map((b, j) => (i === j ? 0 : cosine(a, b))));
    const out = W.map(r => r.reduce((s, x) => s + x, 0) || 1);
    let pr = new Array(n).fill(1 / n);
    for (let t = 0; t < iters; t++) {
      pr = pr.map((_, i) => (1 - d) / n + d * W.reduce((s, row, j) => s + (row[i] / out[j]) * pr[j], 0));
    }
    return pr;
  }

  /* ---------------- 11. Model training & evaluation ---------------- */
  function parseDataset(raw) {
    return raw.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
      const [category, risk, ...rest] = l.split('|');
      return { category, risk, text: rest.join('|') };
    });
  }

  // weights and thresholds tuned by cross-validation (high-risk recall kept at 92% or more)
  const RISK_W = 0.7, T_MED = 0.24, T_HIGH = 0.42;          // with the logistic-regression model
  const RISK_W_NB = 0.5, T_MED_NB = 0.2, T_HIGH_NB = 0.45;  // fallback: Naive Bayes only
  function hybridRisk(text, m) {
    const useLR = m && m.lrRisk, W = useLR ? RISK_W : RISK_W_NB, TM = useLR ? T_MED : T_MED_NB, TH = useLR ? T_HIGH : T_HIGH_NB;
    const p = useLR ? m.lrRisk.predict(riskFeaturesLR(text)) : (m.risk || m).predict(riskFeatures(text));
    const ml = p.probs.high + 0.5 * (p.probs.medium || 0);
    const lx = lexicon(text);
    // Lexicon can also pull the score down when protective phrases are present
    const lexPart = lx.sum >= 0 ? lx.score : -Math.min(0.3, 0.12 * -lx.sum);
    let score = W * ml + (1 - W) * lexPart;
    score = Math.max(0, Math.min(1, score));
    let level = score >= TH ? 'high' : score >= TM ? 'medium' : 'low';
    // without any warning phrase, the statistical model alone may only say "high" when it is fairly sure
    if (useLR && level === 'high' && lx.sum <= 0 && p.probs.high < 0.3) { level = 'medium'; score = Math.min(score, TH - 0.001); }
    // one strong red flag (weight 3+) is enough on its own
    if (level !== 'high' && lx.hits.some(h => !h.good && h.w >= 3) && lx.sum >= 3) { level = 'high'; score = Math.max(score, TH); }
    return { score, level, ml, mlProbs: p.probs, lex: lx, lexPart };
  }

  // pre: shipped logistic-regression weights {topic, risk}; opts.lr = false keeps the old Naive Bayes-only model
  function train(rows, pre, opts = {}) {
    const feats = rows.map(r => features(r.text));
    const cat = new NaiveBayes(0.3).fit(rows.map(r => catFeatures(r.text)), rows.map(r => r.category));
    const risk = new NaiveBayes(0.3).fit(rows.map(r => riskFeatures(r.text)), rows.map(r => r.risk));
    const riskPlain = new NaiveBayes(0.3).fit(feats, rows.map(r => r.risk));
    const m = { cat, risk, riskPlain, rows, feats };
    if (opts.lr === false) return m;
    if (pre && pre.topic && pre.risk) { const load = o => typeof o.f === 'string' ? LogReg.fromCompact(o) : LogReg.fromJSON(o); m.lrTopic = load(pre.topic); m.lrRisk = load(pre.risk); }
    else {
      m.lrTopic = LogReg.train(rows.map(r => topicFeaturesLR(r.text)), rows.map(r => r.category), Object.keys(CATEGORIES), { minDf: LR_MIN_DF });
      m.lrRisk = LogReg.train(rows.map(r => riskFeaturesLR(r.text)), rows.map(r => r.risk), ['low', 'medium', 'high'], { minDf: LR_MIN_DF });
    }
    return m;
  }
  // a person's correction updates the shipped models without retraining from scratch
  function learnCorrection(m, row) { if (m.lrTopic) m.lrTopic.learn(topicFeaturesLR(row.text), row.category); if (m.lrRisk) m.lrRisk.learn(riskFeaturesLR(row.text), row.risk); }

  function metrics(yTrue, yPred, classes) {
    const cm = {}; classes.forEach(a => { cm[a] = {}; classes.forEach(b => (cm[a][b] = 0)); });
    yTrue.forEach((t, i) => cm[t][yPred[i]]++);
    const per = {}; let f1s = 0;
    classes.forEach(c => {
      const tp = cm[c][c];
      const fp = classes.reduce((s, k) => s + (k !== c ? cm[k][c] : 0), 0);
      const fn = classes.reduce((s, k) => s + (k !== c ? cm[c][k] : 0), 0);
      const p = tp + fp ? tp / (tp + fp) : 0, r = tp + fn ? tp / (tp + fn) : 0;
      const f = p + r ? (2 * p * r) / (p + r) : 0; per[c] = { p, r, f, n: tp + fn }; f1s += f;
    });
    const acc = yTrue.filter((t, i) => t === yPred[i]).length / yTrue.length;
    return { acc, macroF1: f1s / classes.length, per, cm, classes };
  }

  // Stratified k-fold cross-validation with a fixed seed so results are reproducible
  // opts.lr = false: old Naive Bayes-only model (fast, for comparison)
  function crossValidate(rows, k = 5, seed = 42, opts = {}) {
    let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
    const folds = rows.map((r, i) => i);
    const byCat = {}; rows.forEach((r, i) => (byCat[r.category] = byCat[r.category] || []).push(i));
    const foldOf = new Array(rows.length);
    Object.values(byCat).forEach(idx => {
      for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      idx.forEach((ix, n) => (foldOf[ix] = n % k));
    });
    const tC = [], pC = [], pCnb = [], tR = [], pRnb = [], pRlex = [], pRhyb = [];
    for (let f = 0; f < k; f++) {
      const tr = rows.filter((_, i) => foldOf[i] !== f), te = rows.filter((_, i) => foldOf[i] === f);
      const m = train(tr, null, { lr: opts.lr !== false });
      te.forEach(r => {
        const nbC = m.cat.predict(catFeatures(r.text)).label; pCnb.push(nbC);
        tC.push(r.category); pC.push(m.lrTopic ? m.lrTopic.predict(topicFeaturesLR(r.text)).label : nbC);
        tR.push(r.risk); pRnb.push(m.riskPlain.predict(features(r.text)).label);
        const lx = lexicon(r.text); pRlex.push(lx.sum >= 3 ? 'high' : lx.sum >= 1 ? 'medium' : 'low');
        pRhyb.push(hybridRisk(r.text, m).level);
      });
    }
    const cats = Object.keys(CATEGORIES), risks = ['low', 'medium', 'high'];
    return {
      category: metrics(tC, pC, cats),
      categoryNB: metrics(tC, pCnb, cats),
      riskNB: metrics(tR, pRnb, risks),
      riskLex: metrics(tR, pRlex, risks),
      riskHybrid: metrics(tR, pRhyb, risks),
      k, n: rows.length
    };
  }

  /* ---------------- 12. Key terms & missing protections ---------------- */
  const KEYTERMS = {
    rental: [
      { label: 'Monthly rent', clause: /\brent of|monthly rent|monthly (?:charges?|fees?|rental)|license fee of|rent (?:shall be|is|amount)|monthly (?:license|licence) fee/i, ent: 'MONEY' },
      { label: 'Security deposit', clause: /security deposit of|deposit of|advance (?:amount )?of|refundable advance|sum of [^.]{0,80}(?:security )?deposit|as (?:an? )?(?:interest[- ]free |refundable )*(?:security )?deposit/i, ent: 'MONEY' },
      { label: 'Lock-in period', clause: /lock-?in/i, ent: 'DURATION' },
      { label: 'Your notice period', clause: /tenant may terminate|licensee may terminate|giving .* notice/i, ent: 'DURATION' },
      { label: 'Late fee', clause: /\bdelay|\blate\b/i, ent: 'MONEY' }
    ],
    loan: [
      { label: 'Loan amount', clause: /sum of|loan amount|lend/i, ent: 'MONEY' },
      { label: 'Monthly EMI', clause: /instalments? of/i, ent: 'MONEY', pick: 1 },
      { label: 'Interest rate', clause: /interest/i, ent: 'PERCENT' },
      { label: 'Processing fee', clause: /processing fee/i, ent: 'PERCENT' },
      { label: 'Penal charges', clause: /\bpenal|\blate\b/i, ent: 'PERCENT' },
      { label: 'Foreclosure charge', clause: /foreclos/i, ent: 'PERCENT' }
    ],
    app: [
      { label: 'Price', clause: /costs|subscription fee|price/i, ent: 'MONEY' },
      { label: 'Liability cap', clause: /liability/i, ent: 'MONEY' },
      { label: 'Data deletion', clause: /delet/i, ent: 'DURATION' },
      { label: 'Governing law', clause: /governed by/i, ent: 'PLACE' }
    ],
    job: [
      { label: 'Fixed salary', clause: /salary will be|fixed salary|gross salary|cost to (?:the )?company|\bctc\b|annual (?:compensation|remuneration|package)/i, ent: 'MONEY' },
      { label: 'Probation', clause: /probation/i, ent: 'DURATION' },
      { label: 'Your notice period', clause: /notice period/i, ent: 'DURATION' },
      { label: 'Bond amount', clause: /bond|liquidated/i, ent: 'MONEY' },
      { label: 'Bond / non-compete period', clause: /leaves within|after leaving/i, ent: 'DURATION' }
    ]
  };
  const MISSING = {
    rental: [
      { need: /wear and tear/i, msg: 'Nothing says normal wear and tear is excluded, so the owner could charge you for ordinary ageing of the home.' },
      { need: /(refund(ed)?|returned)[^.]*within \d+ days|within \d+ days of (vacating|handover)/i, msg: 'There is no fixed deadline for refunding your deposit.' },
      { need: /(owner|landlord|licensor|lessor) (shall|will) (carry out|be responsible|repair|bear)|(carried out|borne|done|repaired) by the (owner|landlord|licensor|lessor)/i, msg: 'Nothing makes the owner responsible for major repairs.' },
      { need: /receipt/i, msg: 'No mention of rent receipts. Pay by bank transfer or UPI so you have proof.' }
    ],
    loan: [
      { need: /annual percentage rate|\bapr\b|key fact/i, msg: 'No APR or Key Fact Statement is mentioned. RBI-regulated lenders must give you one before you sign.' },
      { need: /cooling[- ]off|look[- ]up period/i, msg: 'No cooling-off period. RBI’s digital lending rules require one so you can exit the loan early without a penalty.' },
      { need: /grievance|nodal officer/i, msg: 'No grievance officer or complaint process is named.' }
    ],
    app: [
      { need: /delet/i, msg: 'There is no way to delete your data.' },
      { need: /grievance/i, msg: 'No grievance officer is named for complaints.' },
      { need: /withdraw consent|opt[- ]?out/i, msg: 'No way to withdraw consent or opt out of data sharing.' }
    ],
    job: [
      { need: /\bleave\b(?! the company| within)|holiday/i, msg: 'Your leave entitlement (paid leave, sick leave) is not mentioned.' },
      { need: /working hours|hours of work/i, msg: 'Working hours are not mentioned.' },
      { need: /gratuity|provident fund|\bpf\b/i, msg: 'No mention of PF or gratuity.' }
    ]
  };

  // Real yearly cost of a flat-rate loan, via internal rate of return (bisection)
  function computeAPR(amount, emi, n, feePct) {
    const net = amount * (1 - (feePct || 0) * 1.18 / 100); // fee + 18% GST deducted upfront
    const pv = r => { let s = 0; for (let t = 1; t <= n; t++) s += emi / Math.pow(1 + r, t); return s; };
    let lo = 0, hi = 1;
    if (pv(0) < net) return null;
    for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (pv(mid) > net) lo = mid; else hi = mid; }
    const r = (lo + hi) / 2;
    return { monthly: r, apr: r * 12, effective: Math.pow(1 + r, 12) - 1, net };
  }

  /* ---------------- 12b. Reading the agreement in detail: state, parties, property, dates, duties, law ---------------- */
  const KA_PLACES = /\b(karnataka|bengaluru|bangalore|mysuru|mysore|mangaluru|mangalore|hubballi|hubli|dharwad|belagavi|belgaum|kalaburagi|gulbarga|tumakuru|tumkur|udupi|shivamogga|shimoga|davanagere|ballari|bellary|hassan|mandya|bbmp|bescom|bwssb|kaveri|e-?khata|whitefield|koramangala|jayanagar|indiranagar|hsr layout|electronic city|yelahanka|marathahalli|btm layout|jp nagar|rajajinagar|malleshwaram|hebbal)\b/gi;
  const OTHER_STATES = [
    ['MH', 'Maharashtra', /\b(maharashtra|mumbai|pune|thane|nagpur|nashik|navi mumbai)\b/gi],
    ['TN', 'Tamil Nadu', /\b(tamil nadu|chennai|coimbatore|madurai|trichy|salem)\b/gi],
    ['TG', 'Telangana', /\b(telangana|hyderabad|secunderabad|warangal)\b/gi],
    ['DL', 'Delhi', /\b(new delhi|delhi)\b/gi],
    ['UP', 'Uttar Pradesh', /\b(uttar pradesh|noida|lucknow|ghaziabad|kanpur|varanasi)\b/gi],
    ['KL', 'Kerala', /\b(kerala|kochi|ernakulam|thiruvananthapuram|kozhikode)\b/gi],
    ['GJ', 'Gujarat', /\b(gujarat|ahmedabad|surat|vadodara|gandhinagar)\b/gi]
  ];
  function detectState(text) {
    const core = text.split(/(?<=[.;])\s+/).filter(x => !/arbitrat|jurisdiction|courts? (?:at|in|of)|governed by/i.test(x)).join(' ');
    text = core.trim() ? core : text;
    const ka = (text.match(KA_PLACES) || []).length;
    let best = ka ? { code: 'KA', name: 'Karnataka', hits: ka } : null;
    OTHER_STATES.forEach(([code, name, re]) => { const n = (text.match(re) || []).length; if (n > (best ? best.hits : 0)) best = { code, name, hits: n }; });
    return best || { code: 'IN', name: 'India', hits: 0 };
  }

  const NUMWORD = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, eighteen: 18, twenty: 20, 'twenty-four': 24, thirty: 30, 'thirty-six': 36, sixty: 60 };
  const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';
  const DATE_RE = new RegExp('(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:day\\s+of\\s+)?(' + MONTHS + ')[a-z]*,?\\s+(\\d{4})|(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4})|(' + MONTHS + ')[a-z]*\\s+(\\d{1,2}),?\\s+(\\d{4})', 'i');
  function parseDate(s) {
    const m = s && s.match(DATE_RE); if (!m) return null;
    let d;
    if (m[1]) d = new Date(`${m[2]} ${m[1]}, ${m[3]}`);
    else if (m[4]) d = new Date(+m[6], +m[5] - 1, +m[4]);
    else d = new Date(`${m[7]} ${m[8]}, ${m[9]}`);
    return isNaN(d) ? null : d;
  }
  const fmtDate = d => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

  const ROLE_SIDE = {
    owner: 'them', landlord: 'them', lessor: 'them', licensor: 'them', lender: 'them', company: 'them', employer: 'them', bank: 'them', 'service provider': 'them', developer: 'them', builder: 'them', seller: 'them', vendor: 'them', promoter: 'them',
    tenant: 'you', guest: 'you', 'paying guest': 'you', occupant: 'you', inmate: 'you', lessee: 'you', licensee: 'you', borrower: 'you', employee: 'you', user: 'you', customer: 'you', guarantor: 'other', buyer: 'you', purchaser: 'you', vendee: 'you', allottee: 'you', candidate: 'you', donor: 'them', donee: 'you', testator: 'them', testatrix: 'them', executant: 'them', plaintiff: 'other', defendant: 'you', petitioner: 'other', respondent: 'you', deponent: 'you'
  };
  const ROLE_WORDS = Object.keys(ROLE_SIDE).sort((a, b) => b.length - a.length).join('|');
  const HON = '(?:Mrs|MRS|Miss|MISS|Mr|MR|Ms|MS|Shri|SHRI|Sri|SRI|Smt|SMT|Kumari|Kum|KUM|Dr|DR|Mx|Prof|Thiru|THIRU|Tmt|TMT|Selvi|Sh|Km)(?![A-Za-z])';
  const PERSON_RE = new RegExp('\\b' + HON + '\\.?\\s+((?:[A-Z][A-Za-z\'-]*\\.?)(?:[ \\t]+(?:[A-Z][A-Za-z\'-]*\\.?)){0,5})', 'g');
  const COMPANY_RE = /\b(?:M\/s\.?\s+)?([A-Z][A-Za-z0-9&'-]*(?:\s+[A-Z][A-Za-z0-9&'-]*){0,5}\s+(?:Pvt\.?\s*Ltd\.?|PVT\.?\s*LTD\.?|Private\s+Limited|PRIVATE\s+LIMITED|Pvt\.? Limited|Ltd\.?|LTD\.?|Limited|LIMITED|LLP))(?![A-Za-z])/g;
  const NOT_NAME = new RegExp('^(?:' + ROLE_WORDS + '|the|this|agreement|party|parties|india|witness|signature|schedule|annexure)$', 'i');
  function cleanName(n) {
    n = n.replace(/\s+/g, ' ').replace(/[,.;:]+$/, '').trim();
    const words = n.split(' ');
    while (words.length && NOT_NAME.test(words[words.length - 1].replace(/\.$/, ''))) words.pop();
    while (words.length > 1 && /^[A-Z]{2,}$/.test(words[0]) && words.slice(1).some(w => /[a-z]/.test(w))) words.shift();
    n = words.join(' ');
    if (n === n.toUpperCase() && /[A-Z]{3}/.test(n)) n = n.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
    return n;
  }

  function extractParties(text) {
    const flat = text.replace(/\s+/g, ' ');
    const cands = [];
    let m;
    PERSON_RE.lastIndex = 0;
    while ((m = PERSON_RE.exec(flat))) { const nm = cleanName(m[1]); if (nm.split(' ').length >= 1 && nm.length > 2) cands.push({ name: (m[0].match(new RegExp('^' + HON + '\\.?', 'i'))[0].replace(/\.?$/, '.').replace(/^([A-Z])([A-Z]+)/, (x, a, r) => a + r.toLowerCase()) + ' ' + nm).replace(/^(\w+)\.\./, '$1.'), at: m.index, end: m.index + m[0].length, kind: 'person' }); }
    cands.forEach(c => { if (/(?:\b[SDWC]\/o|\bson of|\bdaughter of|\bwife of|\bhusband of|\bcare of)\s*$/i.test(flat.slice(Math.max(0, c.at - 16), c.at))) c.relative = true; });
    for (let i = cands.length - 1; i >= 0; i--) if (cands[i].relative) cands.splice(i, 1);
    COMPANY_RE.lastIndex = 0;
    while ((m = COMPANY_RE.exec(flat))) { const nm = cleanName(m[1]); for (let i = cands.length - 1; i >= 0; i--) if (cands[i].kind === 'person' && cands[i].at >= m.index - 1 && cands[i].at < m.index + m[0].length && cands[i].end <= m.index + m[0].length + 2) cands.splice(i, 1); if (!cands.some(c => m.index >= c.at && m.index < c.end)) cands.push({ name: nm, at: m.index, end: m.index + m[0].length, kind: 'company' }); }
    // a name immediately followed by (the "Company") / (referred to as "we") also counts
    const aliasRe = /([A-Z][A-Za-z0-9&'-]+(?:\s+[A-Z][A-Za-z0-9&'-]+){0,4})\s*\((?:referred to as\s+)?(?:the\s+)?["“]([A-Za-z ]{2,24})["”]/g;
    while ((m = aliasRe.exec(flat))) { if (!cands.some(c => Math.abs(c.at - m.index) < 30)) cands.push({ name: cleanName(m[1]), at: m.index, end: m.index + m[1].length, kind: 'company' }); }
    cands.sort((a, b) => a.at - b.at);
    // role markers: hereinafter called the "OWNER" / (the "Tenant") / referred to as the "LICENSEE"
    const roleRe = new RegExp('(?:hereinafter|herein after|referred to as|called|known as|\\()\\s*(?:jointly\\s+|collectively\\s+)?(?:referred to as\\s+|called\\s+)?(?:jointly\\s+|collectively\\s+)?(?:["“‘\']\\s*)?(?:the\\s+)?["“‘\']?(' + ROLE_WORDS + '|we|us)(s)?\\b["”’\']?', 'gi');
    const parties = [];
    while ((m = roleRe.exec(flat))) {
      const role = m[1].toLowerCase();
      if (m[2]) { // plural role: all unused names after the previous party
        const lastAt = parties.length ? Math.max(...parties.map(p => p.at)) : -1;
        const grp = cands.filter(c => c.end <= m.index && c.at > lastAt && !c.used && m.index - c.end < 600);
        if (grp.length && !parties.some(p => p.role === role)) { grp.forEach(c => { c.used = true; parties.push({ name: c.name, role, side: ROLE_SIDE[role] || 'other', at: c.at, kind: c.kind }); }); continue; }
      }
      const prev = cands.filter(c => c.end <= m.index && m.index - c.end < 260 && !c.used).pop();
      if (prev && !parties.some(p => p.role === role)) {
        prev.used = true;
        // "Sri Sai Comforts PG, represented by its proprietor Mr. X" -> the business is the party, acting through X
        const rep = flat.slice(Math.max(0, prev.at - 160), prev.at).match(/(?:between|and)\s+(?:M\/s\.?\s+)?([A-Z][A-Za-z0-9&'.-]*(?:\s+[A-Z0-9][A-Za-z0-9&'.-]*){0,6}),?\s+(?:a [^,]{0,40},\s*)?represented by (?:its|their|the)\s+(?:proprietor|proprietrix|partner|managing partner|director|managing director|authori[sz]ed signatory|manager)\s*$/);
        if (rep) { prev.name = cleanName(rep[1]) + ' (through ' + prev.name + ')'; prev.kind = 'company'; }
        parties.push({ name: prev.name, role, side: ROLE_SIDE[role] || (role === 'we' || role === 'us' ? 'them' : 'other'), at: prev.at, kind: prev.kind });
      }
    }
    // fall back to "between X ... and Y" when roles are not spelled out
    if (parties.length < 2) {
      const bw = flat.search(/\bbetween\b/i);
      if (bw >= 0) {
        const after = cands.filter(c => c.at > bw && !c.used).slice(0, 2);
        after.forEach((c, i) => { if (parties.length < 2) parties.push({ name: c.name, role: null, side: i === 0 ? 'them' : 'you', at: c.at, kind: c.kind }); });
      }
    }
    if (!parties.some(p => p.side === 'them')) { // "operated by X Private Limited ("X", "we", "us")"
      const comp = cands.find(c => c.kind === 'company' && !c.used && /\(\s*["“][^"”]{1,40}["”]\s*,\s*["“](?:we|us|company)["”]/i.test(flat.slice(c.end, c.end + 160)));
      if (comp) { comp.used = true; parties.unshift({ name: comp.name, role: 'company', side: 'them', at: comp.at, kind: 'company' }); }
    }
    if (parties.length < 2 && /\b(?:dear|to,)\s/i.test(flat)) {
      const comp = cands.find(c => c.kind === 'company' && !c.used);
      const sal = flat.match(/\b(?:To,?|Dear)\s+((?:Mr|Mrs|Ms|Miss|Shri|Sri|Smt|Dr)\.?\s+[A-Z][A-Za-z.]*(?:\s+[A-Z][A-Za-z.]*){0,3})/);
      const per = sal && cands.find(c => c.kind === 'person' && !c.used && flat.slice(c.at, c.at + sal[1].length + 2).startsWith(sal[1].split(' ')[0]));
      if (comp && !parties.some(p => p.side === 'them')) { comp.used = true; parties.push({ name: comp.name, role: 'company', side: 'them', at: comp.at, kind: 'company' }); }
      if (per && !parties.some(p => p.side === 'you')) { per.used = true; parties.push({ name: per.name, role: /\b(?:salary|employ|appoint|joining)\b/i.test(flat) ? 'employee' : 'addressee', side: 'you', at: per.at, kind: 'person' }); }
    }
    // describe each party: relation, age, address
    parties.forEach(p => {
      // read only this party's own description: stop at "hereinafter" or where the next party starts
      let cut = p.at + 420; const h = flat.slice(p.at, cut).search(/\bhereinafter\b|\bherein after\b/i); if (h > 0) cut = p.at + h;
      parties.forEach(q => { if (q !== p && q.at > p.at && q.at < cut) cut = q.at; });
      const seg = flat.slice(p.at, cut);
      const rel = seg.match(/\b(S\/o|D\/o|W\/o|son of|daughter of|wife of)\s+((?:Mr\.?|Shri|Sri|Late)?\s*[A-Z][A-Za-z.]*(?:\s+[A-Z][A-Za-z.]*){0,3})/);
      if (rel) p.relation = rel[1].replace(/^S\/o$/i, 'son of').replace(/^D\/o$/i, 'daughter of').replace(/^W\/o$/i, 'wife of') + ' ' + cleanName(rel[2]);
      const age = seg.match(/aged\s+(?:about\s+)?(\d{2})\s+years/i); if (age) p.age = +age[1];
      const addr = seg.match(/(?:residing at|resident of|r\/o|having (?:its|their) (?:registered )?office at|address[: ]+)\s*([^;()]{6,160}?)(?=,?\s*(?:hereinafter|herein after|which expression|\(|of the (?:one|other|first|second) part)|\.\s|;|$)/i);
      if (addr) p.address = addr[1].trim().replace(/,$/, '');
      p.roleLabel = p.role ? p.role.charAt(0).toUpperCase() + p.role.slice(1) : (p.side === 'them' ? 'First party' : 'Second party');
    });
    // witnesses
    const witnesses = [];
    const wre = /witness(?:es)?\s*(?:\d|no\.?\s*\d)?\s*[:\-]\s*((?:Mr|Mrs|Ms|Shri|Smt|Dr)\.?\s+[A-Z][A-Za-z.]*(?:\s+[A-Z][A-Za-z.]*){0,3})/gi;
    while ((m = wre.exec(flat))) witnesses.push(cleanName(m[1]));
    return { parties, witnesses, names: cands.map(c => c.name) };
  }

  function extractFacts(text, A) {
    const flat = text.replace(/\s+/g, ' ');
    const F = {};
    const made = flat.match(/\b(?:[Mm]ade|[Ee]xecuted|[Ee]ntered into|[Ss]igned)(?:\s+and\s+executed)?\s+(?:at\s+([A-Z][A-Za-z]+(?:\s[A-Z][a-z]+)?)\s+)?(?:on\s+)?(?:this\s+)?(?:the\s+)?([^.;]{0,60})/);
    if (made) { if (made[1]) F.place = made[1]; const d = parseDate(made[2]); if (d) F.signedOn = d; }
    if (!F.place) { const p = flat.match(/\bat\s+(Bengaluru|Bangalore|Mysuru|Mysore|Mangaluru|Hubballi|Mumbai|Pune|Chennai|Hyderabad|Delhi|New Delhi|Noida|Kolkata|Kochi|Ahmedabad)\b/); if (p) F.place = p[1]; }
    const st = flat.match(/\b(?:commencing|starting|beginning|with effect|effective)\s+(?:from|on)\s+([^;]{0,40})/i) || flat.match(/\b(?:months?|years?)\s+(?:from|w\.e\.f\.?)\s+((?:\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:day of\s+)?[A-Z][a-z]+,?\s+\d{4})[^.;]{0,10})/i);
    if (st) F.start = parseDate(st[1]);
    const termRe = /\b(?:(?:period|term|duration) of (?:the |this )?(?:tenancy|lease|licen[cs]e|agreement|this agreement) (?:is|shall be|will be)(?: for)?|period of|for a (?:term|period) of|for)\s+([a-z-]+|\d+)\s*(?:\((\d+|[a-z-]+)\))?\s*(months?|years?)\b/gi;
    let term = null, tm;
    while ((tm = termRe.exec(flat))) {
      const before = flat.slice(Math.max(0, tm.index - 40), tm.index).toLowerCase();
      if (/lock-?\s?in|notice|probation|bond|training|moratorium|non-?compete|cooling|interest|within|delay|last\s*$/.test(before)) continue;
      if (/^\d+$/.test(tm[1]) || NUMWORD[tm[1].toLowerCase()]) { term = tm; break; }
    }
    if (term && A.docType.type === 'rental') {
      let n = /^\d+$/.test(term[1]) ? +term[1] : (term[2] && /^\d+$/.test(term[2]) ? +term[2] : NUMWORD[term[1].toLowerCase()]);
      if (n) { F.termMonths = /year/i.test(term[3]) ? n * 12 : n; F.termText = `${n} ${term[3].toLowerCase().replace(/s?$/, n > 1 ? 's' : '')}`; }
    }
    if (F.start && F.termMonths) { const e = new Date(F.start); e.setMonth(e.getMonth() + F.termMonths); e.setDate(e.getDate() - 1); F.end = e; }
    const prop = flat.match(/\b((?:Flat|House|Door|Plot|Site|Shop|Apartment|Unit|Villa)\s+No\.?\s*[\w\/-]+[^.;()]{0,150})/i)
      || flat.match(/\b(?:premises|property|schedule property|house|flat|portion)\s+(?:situated at|located at|bearing|at)\s+((?:(?:Door |Flat |Site |House )?No\.\s*)?[^.;()]{8,160})/i);
    const looksLikeAddress = t => /\d|road|rd\b|street|layout|nagar|cross|main|sector|block|colony|apartments?|hills|enclave|phase|stage|village|taluk|district|pin\b|bengaluru|bangalore|mumbai|delhi|chennai|hyderabad|pune|noida/i.test(t);
    if (prop && looksLikeAddress(prop[1]) && !/\b(time|notice|hours?|days?|reason|inspection|purpose)\b/i.test(prop[1])) F.property = prop[1].trim().replace(/[,\s]+(?:hereinafter.*|which expression.*|more fully.*|morefully.*|described.*)$/i, '').replace(/,$/, '');
    const pos = flat.match(/\bposition of\s+([A-Z][A-Za-z ]{2,40}?)(?=\s+(?:on|with|at|in)\b|[,.])/);
    if (pos) F.position = pos[1];
    const due = flat.match(/\bon or before the\s+(\d{1,2})(?:st|nd|rd|th)?\s+(?:day\s+)?of\s+(?:each|every)/i); if (due) F.dueDay = +due[1];
    return F;
  }

  // Who must do what: subject + modal verb, active ("The Tenant shall pay ...") and passive ("... shall be paid by the Tenant")
  const PART = { paid: 'pay', 'carried out': 'carry out', done: 'do', borne: 'bear', refunded: 'refund', deducted: 'deduct', given: 'give', made: 'make', provided: 'provide', kept: 'keep', returned: 'return', completed: 'complete', maintained: 'maintain', issued: 'issue', repaired: 'repair', shared: 'share', handed: 'hand', cleaned: 'clean', painted: 'paint', serviced: 'service', informed: 'inform', recovered: 'recover', charged: 'charge', levied: 'levy' };
  function extractDuties(A) {
    const dt = A.docType, out = [];
    const partyRe = new RegExp('\\b(?:the\\s+)?(' + ROLE_WORDS + '|you|we)\\b', 'i');
    const modalRe = new RegExp('\\b(?:the\\s+)?(' + ROLE_WORDS + '|you|we)\\b((?:\\s+(?:and|or|alone|also|hereby|further)\\b)*)\\s+(shall not|must not|will not|cannot|may not|shall|must|will|may|is entitled to|are entitled to|has the right to|agrees? to|undertakes? to|is liable to|is bound to)\\s+([^.;]{4,170})', 'gi');
    const passiveRe = new RegExp('([A-Z][^.;]{3,110}?)\\s+(?:shall|will|must)\\s+be\\s+(paid|carried out|done|borne|refunded|deducted|given|made|provided|kept|returned|completed|maintained|issued|repaired|shared|cleaned|painted|serviced)\\s+(?:out\\s+)?by\\s+(?:the\\s+)?(' + ROLE_WORDS + ')\\b([^.;]{0,80})', 'g');
    const sideOf = w => { w = w.toLowerCase(); if (w === 'you') return 'you'; if (w === 'we') return 'them'; return ROLE_SIDE[w] || 'other'; };
    const clean = (s, side) => {
      s = s.replace(/\u00b7/g, '.');
      if (side === 'you') s = s.replace(/\b(his|her)\b/g, 'your').replace(/\b(he|she) (may|will|shall|must)\b/g, 'you $2');
      const p = plainify(s.replace(/\s+/g, ' ').trim(), dt).text;
      return p.charAt(0).toLowerCase() + p.slice(1).replace(/[,:;]$/, '');
    };
    A.clauses.forEach(c => {
      if (c.intro) return;
      sentences(c.text).forEach(s0 => {
        const s = s0.replace(/\bRs\.\s?/g, 'Rs ').replace(/\bNo\.\s?/g, 'No ').replace(/(\d)\.(\d)/g, '$1\u00b7$2');
        let m; modalRe.lastIndex = 0;
        while ((m = modalRe.exec(s))) {
          const verb = m[3].toLowerCase();
          const kind = /not|cannot/.test(verb) ? 'mustnot' : /may|entitled|right/.test(verb) ? 'can' : 'must';
          let act = m[4].replace(/\s+(?:and|but)\s+the\s+(?:owner|tenant|landlord|licensor|licensee|lessor|lessee|company|employee|lender|borrower)\b.*$/i, '');
          if (act.split(' ').length < 2) continue;
          out.push({ side: sideOf(m[1]), role: m[1].toLowerCase(), kind, text: clean(act, sideOf(m[1])), clause: c.id, level: c.risk.level });
        }
        passiveRe.lastIndex = 0;
        while ((m = passiveRe.exec(s))) {
          const obj = m[1].replace(/^(?:all|any|the)\s+/i, '').replace(/^\w/, x => x.toLowerCase());
          out.push({ side: sideOf(m[3]), role: m[3].toLowerCase(), kind: 'must', text: clean(`${PART[m[2].toLowerCase()] || m[2]} ${obj}${m[4] || ''}`, sideOf(m[3])), clause: c.id, level: c.risk.level });
        }
      });
    });
    const seen = new Set();
    return out.filter(d => { const k = d.side + d.kind + d.text.slice(0, 50); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // State and all-India law notes, written in simple language
  function lawNotes(A) {
    const N = [], st = A.state.code, dt = A.docType.type, hits = new Set();
    A.clauses.forEach(c => c.risk.lex.hits.forEach(h => { if (!h.good) hits.add(h.key || h.tag); }));
    const has = k => hits.has(k);
    const ratio = A.depositMonths;
    const term = A.facts.termMonths;
    const regMention = /\bregist(er|ered|ration)\b/i.test(A.source || '');
    if (st === 'KA' && dt === 'rental') {
      const rt = (A.terms || []).find(t => t.label === 'Monthly rent');
      const rent = rt ? parseInt(String(rt.value).replace(/[^\d]/g, ''), 10) || null : null;
      // Karnataka Rent Act, Sec 2(3)(e): does not apply where rent is above Rs 3,500 (Part A areas such as Bengaluru) or Rs 2,000 (other areas).
      // Sec 2(3)(f) also leaves out buildings built or substantially renovated in the last 15 years.
      const rentAct = rent !== null && rent <= 3500;
      if (rent !== null && !rentAct) N.push({ scope: 'Karnataka', level: 'info', title: 'The Karnataka Rent Act probably does not cover this home', text: `The Rent Act does not apply to homes rented above ₹3,500 a month in cities like Bengaluru (₹2,000 in other areas), or to buildings less than 15 years old. At ₹${rent.toLocaleString('en-IN')} a month, your rights come mainly from this agreement and from central laws, so what is written here matters a lot.`, cite: 'Karnataka Rent Act, 1999, Sec. 2(3)' });
      if (ratio && ratio > 3) N.push({ scope: 'Karnataka', level: 'warn', title: 'No legal limit on deposit in Karnataka, so negotiate', text: `Your deposit is about ${ratio.toFixed(1)} months of rent. Karnataka has not adopted the Model Tenancy Act, so no law fixes a maximum deposit. Ten months is only a Bengaluru custom, not a rule, so you can ask for less, and ask for the refund date to be written in.`, cite: 'No state cap (Model Tenancy Act, 2021 not adopted)' });
      if (rentAct) {
        N.push({ scope: 'Karnataka', level: has('No receipt') ? 'warn' : 'info', title: 'You have a right to a rent receipt', text: 'Every time you pay rent, you can ask for a written receipt. If the owner refuses, you can apply to the Rent Controller within two months, and the owner can be ordered to pay you up to double the amount.', cite: 'Karnataka Rent Act, 1999, Sec. 16' });
        if (has('Unfair costs') || has('No duty on them')) N.push({ scope: 'Karnataka', level: 'warn', title: 'Repairs are normally the owner’s job', text: 'Under the Rent Act the owner must keep the home in the condition it was let out, apart from normal wear and tear. This agreement puts that on you, so ask to change it.', cite: 'Karnataka Rent Act, 1999, Sec. 47' });
        if (has('Lock-out') || has('No reason needed')) N.push({ scope: 'Karnataka', level: 'warn', title: 'The owner cannot just throw you out', text: 'The owner can evict you only for the reasons listed in the law, through the court. Cutting off water or electricity to force you out is not allowed.', cite: 'Karnataka Rent Act, 1999, Sec. 27 and 49' });
      } else {
        N.push({ scope: 'India', level: has('No receipt') ? 'warn' : 'info', title: 'Keep proof of every payment', text: 'Pay rent and deposit by bank transfer or UPI, not cash, so you always have proof. If you must pay cash, ask for a signed receipt each time.', cite: 'Good practice' });
        if (has('Unfair costs') || has('No duty on them')) N.push({ scope: 'India', level: 'warn', title: 'Major repairs are usually the owner’s job', text: 'Central law says that if the owner fails, after notice, to make repairs they are bound to make, you may get the work done and deduct the cost from rent. This agreement makes you pay for repairs, so ask that major and structural repairs stay with the owner.', cite: 'Transfer of Property Act, 1882, Sec. 108' });
        if (has('Lock-out') || has('No reason needed')) N.push({ scope: 'India', level: 'warn', title: 'The owner cannot throw you out by force', text: 'Even when the Rent Act does not apply, an owner must go to court to remove a tenant. Changing locks, removing your things or cutting off water and electricity is not allowed, and you can go to court to get back in.', cite: 'Specific Relief Act, 1963, Sec. 6' });
      }
      if (term && term > 12) N.push({ scope: 'Karnataka', level: regMention ? 'info' : 'warn', title: 'This agreement must be registered', text: `It runs for ${term} months. A lease of more than one year must be registered at the Sub-Registrar office (Kaveri 2.0). If it is not, it may not be accepted as proof in court.`, cite: 'Registration Act, 1908, Sec. 17' });
      else N.push({ scope: 'Karnataka', level: 'info', title: 'Stamp paper for a rental of up to one year', text: 'For a home rental of up to one year, Karnataka stamp duty is 0.5% of the rent plus deposit, capped at ₹500. Use an e-stamp certificate. Registration is not compulsory for one year or less.', cite: 'Karnataka Stamp Act, 1957, Article 30' });
    }
    if (st === 'KA' && dt === 'loan') {
      N.push({ scope: 'Karnataka', level: (has('Contacts others') || has('Phone access')) ? 'warn' : 'info', title: 'Harassment for recovery is a crime in Karnataka', text: 'Microfinance companies and private money lenders cannot threaten, harass or pressure you or your family to recover a loan. This law does not cover banks and RBI-registered NBFCs, but RBI rules protect you there.', cite: 'Karnataka Micro Loan and Small Loan (Prevention of Coercive Actions) Act, 2025' });
    }
    if (st === 'KA' && dt === 'job') {
      const leave = /\b(earned|privilege|paid|annual|sick)\s+leave\b/i.test(A.source || '');
      N.push({ scope: 'Karnataka', level: leave ? 'info' : 'warn', title: leave ? 'Your leave under Karnataka law' : 'Your leave is not written in the offer', text: 'In Karnataka shops and offices, you earn 1 day of paid leave for every 20 days you work (about 18 days a year), plus sick leave. Working hours are limited to 9 a day and 48 a week.', cite: 'Karnataka Shops and Commercial Establishments Act, 1961' });
    }
    // all-India
    if (dt === 'rental' && st !== 'KA' && term && term > 12 && !regMention) N.push({ scope: 'India', level: 'warn', title: 'This agreement must be registered', text: `It runs for ${term} months. A lease of more than one year must be registered, or it may not hold up in court.`, cite: 'Registration Act, 1908, Sec. 17' });
    if (dt === 'rental' && st !== 'KA' && ratio && ratio > 2) N.push({ scope: 'India', level: 'info', title: 'Deposit limit depends on your state', text: `Your deposit is about ${ratio.toFixed(1)} months of rent. The Model Tenancy Act suggests two months for homes, but it applies only in states that have adopted it.`, cite: 'Model Tenancy Act, 2021' });
    if (has('Exit fee') || has('Heavy penalty') || has('Lose your money') || has('Daily charge')) N.push({ scope: 'India', level: 'info', title: 'Penalties must be reasonable', text: 'Even if a big penalty is written in, courts usually allow only a reasonable amount that matches the real loss.', cite: 'Indian Contract Act, 1872, Sec. 74' });
    if (has('Gives up rights')) N.push({ scope: 'India', level: 'warn', title: 'You cannot be stopped from going to court', text: 'A clause that stops you from approaching a court is not valid in India.', cite: 'Indian Contract Act, 1872, Sec. 28' });
    if (has('Non-compete')) N.push({ scope: 'India', level: 'info', title: 'Non-compete after leaving is usually not valid', text: 'An agreement that stops you from working in your field after you leave is generally not enforceable in India.', cite: 'Indian Contract Act, 1872, Sec. 27' });
    if (dt === 'loan') N.push({ scope: 'India', level: has('Flat interest') ? 'warn' : 'info', title: 'Ask for the Key Fact Statement', text: 'RBI-regulated lenders must give you a one-page Key Fact Statement with the APR (true yearly cost) and all charges before you sign.', cite: 'RBI digital lending rules' });
    if (dt === 'app' && (has('Data shared') || has('Always on'))) N.push({ scope: 'India', level: 'info', title: 'Your data needs your consent', text: 'Companies should use your personal data only for a clear purpose and with your consent, and you can ask them to correct or erase it.', cite: 'Digital Personal Data Protection Act, 2023' });
    return N;
  }

  function overview(A) {
    const P = A.parties.parties, F = A.facts, T = {}; A.terms.forEach(t => (T[t.label] = t.value.replace(/\/-$/, '')));
    const them = P.find(p => p.side === 'them'), you = P.find(p => p.side === 'you');
    const who = p => p ? `${p.name} (${p.roleLabel.toLowerCase()})` : null;
    const s = [];
    const youLabel = you ? who(you) : (them ? `you (the ${A.docType.you[0]})` : null);
    const pair = [who(them), youLabel].filter(Boolean).join(' and ');
    const kind = A.docType.label.toLowerCase();
    if (A.docType.type === 'rental') {
      s.push(`This is a ${kind}${pair ? ' between ' + pair : ''}${F.property ? ' for ' + F.property : ''}.`);
      if (F.start || F.termText) s.push(`It ${F.start ? 'starts on ' + fmtDate(F.start) : 'runs'}${F.termText ? (F.start ? ' and runs for ' : ' for ') + F.termText : ''}${F.end ? ', until ' + fmtDate(F.end) : ''}.`);
      if (T['Monthly rent']) s.push(`Rent is ${T['Monthly rent']} a month${F.dueDay ? `, due by the ${F.dueDay}${F.dueDay === 1 ? 'st' : F.dueDay === 2 ? 'nd' : F.dueDay === 3 ? 'rd' : 'th'} of each month` : ''}.`);
      if (T['Security deposit']) s.push(`The security deposit is ${T['Security deposit']}${A.depositMonths ? ` (about ${A.depositMonths.toFixed(1)} months of rent)` : ''}.`);
    } else if (A.docType.type === 'loan') {
      s.push(`This is a ${kind}${pair ? ' between ' + pair : ''}.`);
      if (T['Loan amount']) s.push(`The loan is ${T['Loan amount']}${T['Monthly EMI'] ? `, repaid in EMIs of ${T['Monthly EMI']}` : ''}${T['Interest rate'] ? ` at a quoted ${T['Interest rate']}` : ''}.`);
      if (A.apr) s.push(`The real yearly cost works out to about ${(A.apr.apr * 100).toFixed(0)}%.`);
    } else if (A.docType.type === 'job') {
      s.push(`This is a job offer${them ? ' from ' + them.name : ''}${you ? ' to ' + you.name : ''}${F.position ? ' for the position of ' + F.position : ''}.`);
      if (T['Fixed salary']) s.push(`The fixed salary is ${T['Fixed salary']}.`);
      if (T['Bond amount']) s.push(`It includes a bond of ${T['Bond amount']}.`);
    } else {
      s.push(`These are the terms of use${them ? ' of ' + them.name : ''}.`);
    }
    if (F.place || F.signedOn) s.push(`It was made${F.place ? ' at ' + F.place : ''}${F.signedOn ? ' on ' + fmtDate(F.signedOn) : ''}.`);
    return s.join(' ');
  }

  /* ---------------- 13. Analyse a whole document ---------------- */
  function analyse(docText, model) {
    const seg = segment(docText);
    const dt = docType(docText);
    const clauses = seg.clauses.map(c => {
      const full = (c.heading ? c.heading + ': ' : '') + c.text;
      const pre = preprocess(full);
      const cf = catFeatures(full);
      const cp = model.lrTopic ? model.lrTopic.predict(topicFeaturesLR(full)) : model.cat.predict(cf);
      const rk = hybridRisk(full, model);
      const ents = entities(c.text);
      const plain = plainify(c.text, dt);
      const why = model.cat.explain(cf, cp.label).filter(x => x.w > 0).slice(0, 6);
      return { ...c, full, pre, category: cp.label, catProbs: cp.probs, catWhy: why, risk: rk, entities: ents, plain };
    });
    // Party descriptions, WHEREAS recitals, "AND", schedules and witness lines are background, not obligations
    const BG = /^(?:and|between|by and between|whereas\b|now (?:this|therefore)|this (?:rental |lease |leave and licen[cs]e |loan )?(?:agreement|deed)[^.]{0,40}\b(?:is )?(?:made|executed|entered)|in witness whereof|all that piece|schedule\b)/i;
    const PARTY_DESC = /\b(?:s\/o|d\/o|w\/o|son of|daughter of|wife of|aged (?:about )?\d{2}|residing at|resident of)\b[\s\S]*\b(?:hereinafter|herein after|of the (?:one|other|first|second) part)/i;
    clauses.forEach(c => { if (/^(?:and|between|by and between)$/i.test((c.heading || '').trim())) c.heading = null; });
    clauses.forEach(c => { if (BG.test(c.text.trim()) || BG.test((c.heading || '').trim()) || PARTY_DESC.test(c.text)) c.intro = true; });
    // Intro paragraphs (party descriptions) are not obligations: keep them low risk
    clauses.forEach(c => { if (c.intro && c.risk.lex.sum <= 0) { c.risk.level = 'low'; c.risk.score = Math.min(c.risk.score, 0.15); c.category = 'general'; } });

    // Key terms
    const terms = [];
    (KEYTERMS[dt.type] || []).forEach(k => {
      const cl = clauses.find(c => k.clause.test(c.full) && c.entities.some(e => e.type === k.ent));
      if (cl) {
        const es = cl.entities.filter(e => e.type === k.ent);
        const at = cl.text.search(k.clause);
        const after = at >= 0 ? es.filter(e => e.start >= at) : [];
        const pick = after.length ? (after[k.pick || 0] || after[0]) : (es[k.pick || 0] || es[0]);
        terms.push({ label: k.label, value: pick.text.replace(/\/-$/, '').trim(), clause: cl.id });
      }
    });
    // APR calculation for loans
    let apr = null;
    if (dt.type === 'loan') {
      const amt = terms.find(t => t.label === 'Loan amount'), emi = terms.find(t => t.label === 'Monthly EMI');
      const fee = terms.find(t => t.label === 'Processing fee');
      const nm = docText.match(/(\d+)\s+(?:monthly\s+)?(?:instalments|emis)/i);
      if (amt && emi && nm) {
        apr = computeAPR(moneyValue(amt.value), moneyValue(emi.value), +nm[1], fee ? parseFloat(fee.value) : 0);
        if (apr) apr.months = +nm[1];
      }
    }
    // Deposit-to-rent ratio for rentals
    if (dt.type === 'rental') {
      const r = terms.find(t => t.label === 'Monthly rent'), d = terms.find(t => t.label === 'Security deposit');
      if (r && d) { const ratio = moneyValue(d.value) / moneyValue(r.value); if (ratio) terms.push({ label: 'Deposit = months of rent', value: ratio.toFixed(1) + ' months', clause: d.clause, flag: ratio > 3 }); }
    }

    const flat = docText.replace(/\s+/g, ' ');
    const missing = (MISSING[dt.type] || []).filter(m => !m.need.test(flat)).map(m => m.msg);

    // TextRank over clause TF-IDF vectors
    const allFeats = clauses.map(c => c.pre.features);
    const { idf } = buildIdf(allFeats.concat(model.feats));
    const vecs = allFeats.map(f => tfidfVec(f, idf));
    const tr = textRank(vecs); clauses.forEach((c, i) => (c.textrank = tr[i]));

    const scored = clauses.filter(c => !c.intro);
    const counts = { high: 0, medium: 0, low: 0 }; scored.forEach(c => counts[c.risk.level]++);
    const top = scored.map(c => c.risk.score).sort((a, b) => b - a).slice(0, 5);
    const topAvg = top.reduce((a, b) => a + b, 0) / Math.max(1, top.length);
    const docScore = Math.round(100 * (0.6 * topAvg + 0.4 * (counts.high / Math.max(1, scored.length))));
    const verdict = (docScore >= 55 || counts.high >= 4) ? { level: 'high', text: 'Do not sign this as it is' } : (docScore >= 35 || counts.high >= 1) ? { level: 'medium', text: 'Negotiate a few clauses first' } : { level: 'low', text: 'Looks broadly fair' };

    const plainDoc = clauses.map(c => c.plain.text).join(' ');
    const readBefore = readability(clauses.map(c => c.text).join(' '));
    const readAfter = readability(plainDoc);
    const jargon = clauses.reduce((s, c) => s + c.plain.changes.length, 0);

    const bm25 = bm25Index(allFeats);
    const R = { title: seg.title, docType: dt, clauses, counts, docScore, verdict, terms, apr, missing, readBefore, readAfter, jargon, bm25, idf, source: docText };
    // read the agreement in detail
    R.state = detectState(docText);
    R.parties = extractParties(docText);
    R.facts = extractFacts(docText, R);
    const dr = terms.find(t => t.label === 'Deposit = months of rent');
    R.depositMonths = dr ? parseFloat(dr.value) : null;
    R.duties = extractDuties(R);
    R.lawNotes = lawNotes(R);
    R.overview = overview(R);
    // any document: land records, deeds, notices, court papers
    R.record = readRecord(docText, R);
    R.mode = R.record.family === 'contract' ? 'contract' : R.record.family;
    if (R.mode !== 'contract') R.overview = recordOverview(R);
    return R;
  }


  /* ---------------- 14. Question answering (intent + retrieval) ---------------- */
  const SPECIAL = [
    { id: 'law', re: /\b(law|legal|illegal|karnataka|rent act|my rights|allowed by law|section)\b/i },
    { id: 'who', re: /\b(who are the parties|who is the (owner|landlord|tenant|lender|employer|company)|names?|between whom|parties)\b/i },
    { id: 'verdict', re: /should i sign|is (this|it) (fair|safe|ok)|overall|biggest risk|worst|summary|summari[sz]e|red flags?|kya sign/i },
    { id: 'missing', re: /missing|not mention|left out|anything else/i },
    { id: 'cost', re: /real (cost|interest)|apr|how much (will|does) (it|this) cost|total cost|true cost/i },
    { id: 'hello', re: /^(hi|hello|hey|namaste)\b/i }
  ];
  function intent(question, model) {
    for (const s of SPECIAL) if (s.re.test(question)) return { special: s.id, scores: {} };
    const q = question.toLowerCase(); const qs = preprocess(question).stems;
    const scores = {};
    for (const c in CATEGORIES) {
      const kw = CATEGORIES[c].q.split(' ');
      let s = 0; kw.forEach(k => { if (new RegExp('\\b' + k + '\\b').test(q)) s += 1; else if (qs.includes(stem(k))) s += 0.8; });
      scores[c] = s;
    }
    const nb = model.cat.predict(catFeatures(question));
    for (const c in scores) scores[c] += 1.2 * (nb.probs[c] || 0);
    const best = Object.keys(scores).reduce((a, b) => (scores[a] >= scores[b] ? a : b));
    return { category: best, scores, nb: nb.probs };
  }

  function answer(question, A, model) {
    const it = intent(question, model);
    if (it.special) return { intent: it, special: it.special, hits: [] };
    const qf = features(question);
    const expanded = features(CATEGORIES[it.category].q);
    const ranked = A.clauses.map((c, i) => {
      // the user's own words count most; topic keywords help when the wording differs from the contract
      const bm = 2 * A.bm25(qf, i) + 0.5 * A.bm25(expanded, i);
      const s = bm + (c.category === it.category ? 3 : 0) + (c.intro ? -5 : 0);
      return { c, s, bm };
    }).sort((a, b) => b.s - a.s);
    const hits = ranked.filter(r => r.s > 1.5).slice(0, 2);
    return { intent: it, hits, ranked: ranked.slice(0, 5) };
  }

  /* ---------------- 15. Kannada: labels, numerals, transliteration ---------------- */
  // Kannada land records and court papers use fixed field names. We turn those (and Kannada numerals)
  // into the English words the rules already understand, keeping a map back to the original
  // characters so every Proof still highlights the Kannada text the person uploaded.
  const KN_TERMS = [
    ['ಹಕ್ಕು, ಹಿಡುವಳಿ ಮತ್ತು ಬೆಳೆ ಪಹಣಿ ಪತ್ರಿಕೆ', 'Record of Rights, Tenancy and Crops (Pahani)'], ['ಹಕ್ಕು, ಹಿಡುವಳಿ ಮತ್ತು ಬೆಳೆ ಪಹಣಿ', 'Record of Rights, Tenancy and Crops (Pahani)'],
    ['ಪಹಣಿ', 'Pahani'], ['ಆರ್.ಟಿ.ಸಿ', 'RTC'], ['ನಮೂನೆ', 'Form No.'], ['ಕರ್ನಾಟಕ ಸರ್ಕಾರ', 'Government of Karnataka'],
    ['ಜಿಲ್ಲೆ', 'District'], ['ತಾಲ್ಲೂಕು', 'Taluk'], ['ತಾಲೂಕು', 'Taluk'], ['ಹೋಬಳಿ', 'Hobli'], ['ಗ್ರಾಮ ಪಂಚಾಯಿತಿ', 'Gram Panchayat'], ['ಗ್ರಾಮ', 'Village'],
    ['ಸರ್ವೆ ನಂಬರ್', 'Survey No'], ['ಸರ್ವೇ ನಂಬರ್', 'Survey No'], ['ಸರ್ವೆ ನಂ', 'Survey No'], ['ಸರ್ವೇ ನಂ', 'Survey No'], ['ಸ.ನಂ', 'Survey No'],
    ['ಹಿಸ್ಸಾ ನಂ', 'Hissa No'], ['ಹಿಸ್ಸಾ', 'Hissa No'], ['ಸುರ್ನೋಕ್', 'Surnoc'], ['ವಿಸ್ತೀರ್ಣ', 'Extent'], ['ಎಕರೆ', 'Acres'], ['ಗುಂಟೆ', 'Guntas'], ['ಖರಾಬು', 'Kharab'], ['ಖರಾಬ್', 'Kharab'],
    ['ಮಾಲೀಕರ ಹೆಸರು', 'Owner'], ['ಖಾತೆದಾರರ ಹೆಸರು', 'Owner'], ['ಖಾತೆದಾರರು', 'Owner'], ['ಮಾಲೀಕರು', 'Owner'], ['ಬಿನ್ ತ್', 'D/o'], ['ಬಿನ್ತ್', 'D/o'], ['ಬಿನ್', 'S/o'], ['ಕೋಂ', 'W/o'], ['ತಂದೆ', 'S/o'],
    ['ಎಂ.ಆರ್ ನಂ', 'MR No'], ['ಎಂ.ಆರ್.ನಂ', 'MR No'], ['ಎಂ.ಆರ್', 'MR'], ['ನಂಬರ್', 'No'], ['ನಂ', 'No'], ['ಋಣಗಳು', 'Liabilities'], ['ಖುಣಗಳು', 'Liabilities'], ['ಋಣ', 'Liabilities'],
    ['ಸಾಲದ', 'loan'], ['ಸಾಲ', 'loan'], ['ಬ್ಯಾಂಕ್', 'Bank'], ['ಸಹಕಾರ ಸಂಘ', 'co-operative society'], ['ರೂ.', 'Rs.'], ['ರೂ', 'Rs.'],
    ['ಬೆಳೆ', 'Crop'], ['ಗೇಣಿ', 'Tenancy'], ['ಇಲ್ಲ', 'Nil'], ['ಸರ್ಕಾರಿ', 'government land'], ['ಗೋಮಾಳ', 'gomala'], ['ಇನಾಂ', 'inam'], ['ಅರಣ್ಯ', 'forest land'], ['ದರಖಾಸ್ತು', 'darkhast'],
    ['ಖುಷ್ಕಿ', 'dry land (kushki)'], ['ಬಾಗಾಯ್ತು', 'garden land'], ['ತರಿ', 'wet land'], ['ಕೃಷಿ', 'agricultural'], ['ಭೂ ಪರಿವರ್ತನೆ', 'conversion'], ['ಅಕೃಷಿ', 'non-agricultural'],
    ['ನ್ಯಾಯಾಲಯದಲ್ಲಿ', 'court'], ['ನ್ಯಾಯಾಲಯದ', 'court'], ['ನ್ಯಾಯಾಲಯ', 'court'], ['ತಡೆಯಾಜ್ಞೆ', 'stay order'], ['ವ್ಯಾಜ್ಯ', 'dispute'], ['ತಕರಾರು', 'objection'], ['ಬಾಕಿ', 'pending'],
    ['ಉಚ್ಚ ನ್ಯಾಯಾಲಯ', 'High Court'], ['ದಾವೆ', 'suit'], ['ದಾವೆಯ', 'suit'], ['ದಾವೆಯು', 'suit'], ['ಪ್ರಕರಣ', 'case'], ['ಪ್ರಕರಣದ', 'case'], ['ಪ್ರಕರಣವು', 'case'], ['ಪ್ರಕರಣಗಳು', 'cases'],
    ['ಜಪ್ತಿ ಆದೇಶ', 'attachment order'], ['ಜಪ್ತಿ', 'attachment'], ['ಡಿಕ್ರಿ', 'decree'], ['ಆದೇಶದ', 'order'], ['ಆದೇಶ', 'order'], ['ವಿಲೇವಾರಿಯಾಗಿದೆ', 'disposed'], ['ವಿಲೇವಾರಿ', 'disposed'],
    ['ವಜಾಗೊಳಿಸಲಾಗಿದೆ', 'dismissed'], ['ವಜಾ', 'dismissed'], ['ಭೂಸ್ವಾಧೀನ', 'land acquisition'], ['ಭೂ ಸ್ವಾಧೀನ', 'land acquisition'], ['ಪ್ರಾಥಮಿಕ ಅಧಿಸೂಚನೆ', 'preliminary notification'],
    ['ಅಂತಿಮ ಅಧಿಸೂಚನೆ', 'final notification'], ['ಅಧಿಸೂಚನೆ', 'notification'], ['ಮೇಲ್ಮನವಿ', 'appeal'], ['ತಹಶೀಲ್ದಾರ್', 'Tahsildar'], ['ತಹಸೀಲ್ದಾರ್', 'Tahsildar'], ['ತಹಶೀಲ್ದಾರರ', 'Tahsildar'],
    ['ಉಪವಿಭಾಗಾಧಿಕಾರಿ', 'Assistant Commissioner'], ['ಉಪವಿಭಾಗಾಧಿಕಾರಿಗಳ', 'Assistant Commissioner'], ['ಸಹಾಯಕ ಆಯುಕ್ತರು', 'Assistant Commissioner'], ['ಜಿಲ್ಲಾಧಿಕಾರಿ', 'Deputy Commissioner'], ['ಜಿಲ್ಲಾಧಿಕಾರಿಗಳು', 'Deputy Commissioner'], ['ಜಿಲ್ಲಾಧಿಕಾರಿಗಳ', 'Deputy Commissioner'],
    ['ಹಿರಿಯ ಸಿವಿಲ್ ನ್ಯಾಯಾಧೀಶರು', 'Senior Civil Judge'], ['ಸಿವಿಲ್ ನ್ಯಾಯಾಧೀಶರು', 'Civil Judge'], ['ಸಿವಿಲ್ ನ್ಯಾಯಾಧೀಶರ', 'Civil Judge'], ['ಯಥಾಸ್ಥಿತಿ', 'status quo'], ['ವಿವಾದಿತ', 'disputed'], ['ವಿವಾದ', 'dispute'],
    ['ಭೂ ನ್ಯಾಯ ಮಂಡಳಿ', 'Land Tribunal'], ['ಪಿ.ಟಿ.ಸಿ.ಎಲ್', 'PTCL'], ['ಮಂಜೂರಾದ ಜಮೀನು', 'granted land'], ['ಮುಂದಿನ ದಿನಾಂಕ', 'next date'], ['ಇತರೆ ಹಕ್ಕುಗಳು', 'Other rights'], ['ಇತರ ಹಕ್ಕುಗಳು', 'Other rights'],
    ['ಮ್ಯುಟೇಷನ್', 'mutation'], ['ಪೌತಿ', 'inheritance'], ['ಮಂಜೂರು', 'approved'], ['ಅನುಮೋದಿತ', 'approved'], ['ತಿರಸ್ಕೃತ', 'rejected'],
    ['ಋಣಭಾರ ಪ್ರಮಾಣ ಪತ್ರ', 'Encumbrance Certificate'], ['ಖುಣಭಾರ ಪ್ರಮಾಣ ಪತ್ರ', 'Encumbrance Certificate'], ['ಖುಣಭಾರ ಪ್ರಮಾಣಪತ್ರ', 'Encumbrance Certificate'], ['ಖುಣಭಾರ', 'encumbrance'], ['ಋಣಭಾರ ಪ್ರಮಾಣಪತ್ರ', 'Encumbrance Certificate'], ['ಯಾವುದೇ ಋಣಭಾರ ಇಲ್ಲ', 'nil encumbrance'], ['ಋಣಭಾರ ಇಲ್ಲ', 'nil encumbrance'], ['ಋಣಭಾರ', 'encumbrance'],
    ['ಆಸ್ತಿ ವಿವರ', 'Property details'], ['ಅವಧಿ', 'period'], ['ರಿಂದ', ' to'], ['ರವರೆಗೆ', ''], ['ದಸ್ತಾವೇಜು ಸಂಖ್ಯೆ', 'Document No'], ['ದಸ್ತಾವೇಜು ನಂ', 'Document No'],
    ['ಕ್ರಯ ಪತ್ರ', 'sale deed'], ['ಕ್ರಯಪತ್ರ', 'sale deed'], ['ಕ್ರಯದ ಕರಾರು', 'agreement of sale'], ['ಕ್ರಯ ಕರಾರು', 'agreement of sale'], ['ಅಡಮಾನದ', 'mortgage'], ['ಅಡಮಾನ', 'mortgage'],
    ['ದಾನ ಪತ್ರ', 'gift deed'], ['ದಾನಪತ್ರ', 'gift deed'], ['ವಿಭಾಗ ಪತ್ರ', 'partition deed'], ['ವಿಭಾಗಪತ್ರ', 'partition deed'], ['ಬಿಡುಗಡೆ ಪತ್ರ', 'release deed'], ['ಹಕ್ಕು ಬಿಡುಗಡೆ ಪತ್ರ', 'release deed'],
    ['ಜನರಲ್ ಪವರ್ ಆಫ್ ಅಟಾರ್ನಿ', 'general power of attorney'], ['ಮುಖ್ತಾರ್ ನಾಮೆ', 'power of attorney'], ['ಉಯಿಲು', 'will'], ['ಮರಣ ಶಾಸನ', 'will'], ['ಪ್ರಮಾಣ ಪತ್ರ', 'certificate'],
    ['ಖಾತಾ ಪ್ರಮಾಣ ಪತ್ರ', 'Khata certificate'], ['ಇ-ಖಾತಾ', 'e-Khata'], ['ಇ-ಖಾತೆ', 'e-Khata'], ['ಖಾತಾ', 'Khata'], ['ಆಸ್ತಿ ಸಂಖ್ಯೆ', 'Property ID'], ['ತೆರಿಗೆ ಬಾಕಿ', 'tax due'], ['ಕರಡು', 'draft'],
    ['ಪ್ರತಿವಾದಿ', 'Defendant'], ['ವಾದಿ', 'Plaintiff'], ['ಅರ್ಜಿದಾರ', 'Petitioner'], ['ಎದುರುದಾರ', 'Respondent'], ['ಸಮನ್ಸ್', 'summons'], ['ಮೂಲ ದಾವೆ ಸಂಖ್ಯೆ', 'O.S. No.'],
    ['ಮುಂದಿನ ವಿಚಾರಣೆ ದಿನಾಂಕ', 'next date of hearing'], ['ದಿನಾಂಕ', 'Date'], ['ವಕೀಲರು', 'Advocate'], ['ವಕೀಲ', 'Advocate'], ['ಕಾನೂನು ನೋಟೀಸ್', 'legal notice'], ['ಲೀಗಲ್ ನೋಟೀಸ್', 'legal notice'],
    ['ನನ್ನ ಕಕ್ಷಿದಾರರ ಪರವಾಗಿ', 'on behalf of my client'], ['ಕಕ್ಷಿದಾರರು', 'client'], ['ಚೆಕ್', 'cheque'], ['ಅಮಾನ್ಯವಾಗಿದೆ', 'dishonoured'], ['ಅಮಾನ್ಯ', 'dishonoured'], ['ಸೆಕ್ಷನ್', 'section'], ['ಕಲಂ', 'section'], ['ಶ್ರೀಮತಿ', 'Smt.'], ['ಶ್ರೀ', 'Sri.']
  ];
  const KN_MAP = Object.fromEntries(KN_TERMS);
  const KN_DIG = '೦೧೨೩೪೫೬೭೮೯';
  const KN_RE = new RegExp('([0-9೦-೯]+)\\s*ದಿನಗಳ\\s*(?:ೊಳಗೆ|ಒಳಗೆ)|(?<![\\u0C80-\\u0CFF])(?:' + KN_TERMS.map(x => x[0]).sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\u0C80-\\u0CFF])|[\\u200C\\u200D]|[೦-೯]', 'g');
  const knShare = s => { const k = (s.match(/[ಀ-೿]/g) || []).length, l = (s.match(/[A-Za-z]/g) || []).length; return k / Math.max(1, k + l); };
  function knNorm(src) {
    if (!/[ಀ-೿]/.test(src)) return { t: src, map: null };
    // invisible joiners (left by OCR) go first, so terms like ಎಂ.ಆರ್‌ ನಂ still match
    const orig = src, m0 = []; src = '';
    for (let i = 0; i < orig.length; i++) if (!/[‌‍]/.test(orig[i])) { src += orig[i]; m0.push(i); }
    m0.push(orig.length);
    let t = '', last = 0, m; const map = []; KN_RE.lastIndex = 0;
    while ((m = KN_RE.exec(src))) {
      for (let i = last; i < m.index; i++) { t += src[i]; map.push(i); }
      let rep;
      if (m[1]) rep = 'within ' + m[1].replace(/[೦-೯]/g, d => KN_DIG.indexOf(d)) + ' days';
      else if (/^[‌‍]$/.test(m[0])) rep = '';
      else if (/^[೦-೯]$/.test(m[0])) rep = String(KN_DIG.indexOf(m[0]));
      else rep = KN_MAP[m[0]];
      for (let i = 0; i < rep.length; i++) { t += rep[i]; map.push(m.index + Math.min(m[0].length - 1, Math.floor(i * m[0].length / rep.length))); }
      last = m.index + m[0].length;
    }
    for (let i = last; i < src.length; i++) { t += src[i]; map.push(i); }
    map.push(src.length);
    return { t, map: map.map(i => m0[i]) };
  }
  // Kannada to readable Roman letters (for people and offices that use English spellings)
  const KN_V = { 'ಅ': 'a', 'ಆ': 'aa', 'ಇ': 'i', 'ಈ': 'ee', 'ಉ': 'u', 'ಊ': 'oo', 'ಋ': 'ru', 'ಎ': 'e', 'ಏ': 'e', 'ಐ': 'ai', 'ಒ': 'o', 'ಓ': 'o', 'ಔ': 'au' };
  const KN_C = { 'ಕ': 'k', 'ಖ': 'kh', 'ಗ': 'g', 'ಘ': 'gh', 'ಙ': 'n', 'ಚ': 'ch', 'ಛ': 'chh', 'ಜ': 'j', 'ಝ': 'jh', 'ಞ': 'n', 'ಟ': 't', 'ಠ': 'th', 'ಡ': 'd', 'ಢ': 'dh', 'ಣ': 'n', 'ತ': 't', 'ಥ': 'th', 'ದ': 'd', 'ಧ': 'dh', 'ನ': 'n', 'ಪ': 'p', 'ಫ': 'ph', 'ಬ': 'b', 'ಭ': 'bh', 'ಮ': 'm', 'ಯ': 'y', 'ರ': 'r', 'ಱ': 'r', 'ಲ': 'l', 'ಳ': 'l', 'ವ': 'v', 'ಶ': 'sh', 'ಷ': 'sh', 'ಸ': 's', 'ಹ': 'h', 'ೞ': 'l' };
  const KN_M = { 'ಾ': 'aa', 'ಿ': 'i', 'ೀ': 'ee', 'ು': 'u', 'ೂ': 'oo', 'ೃ': 'ru', 'ೆ': 'e', 'ೇ': 'e', 'ೈ': 'ai', 'ೊ': 'o', 'ೋ': 'o', 'ೌ': 'au' };
  function knTranslit(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const c = s[i], n = s[i + 1];
      if (KN_C[c]) { out += KN_C[c]; if (n === '್') { i++; } else if (KN_M[n]) { out += KN_M[n]; i++; } else out += 'a'; }
      else if (KN_V[c]) out += KN_V[c];
      else if (c === 'ಂ') out += KN_C[n] && !/[ಪಫಬಭಮ]/.test(n) ? 'n' : 'm';
      else if (c === 'ಃ') out += 'h';
      else if (KN_M[c]) out += KN_M[c];
      else if (/[೦-೯]/.test(c)) out += KN_DIG.indexOf(c);
      else if (!/[‌‍]/.test(c)) out += c;
    }
    return out.replace(/(^|[\s(\-\/])([a-z])/g, (x, a, b) => a + b.toUpperCase());
  }
  const withRoman = v => /[ಀ-೿]/.test(v) ? `${v} (${knTranslit(v)})` : v;
  /* ---------------- 14. Any legal document: land records, deeds, notices, court papers ---------------- */
  // Official Karnataka sources. FinePrint cannot fetch from them (captcha, login, no public API),
  // so it tells people exactly where to go and what to type, then explains what they bring back.
  const PORTALS = {
    bhoomi: { name: 'Bhoomi: View RTC and MR', url: 'https://landrecords.karnataka.gov.in/', gives: 'RTC (Pahani), Mutation Register (MR) and Khata extract for farm land', needs: ['District, taluk, hobli and village', 'Survey number, Surnoc and Hissa'], how: ['Open "View RTC and MR"', 'Choose current year (or old year for history)', 'Pick district, taluk, hobli, village; type the survey number; pick Surnoc and Hissa', 'Click Fetch details, check the owner name, then View'], cost: 'Free to view' },
    irtc: { name: 'i-RTC: signed RTC copy', url: 'https://rtc.karnataka.gov.in/', gives: 'Digitally signed RTC that banks and courts accept', needs: ['Bhoomi account and wallet', 'Survey number details'], how: ['Log in, top up the wallet', 'Enter the survey details', 'Download the signed RTC'], cost: 'Small fee per copy' },
    mutation: { name: 'Bhoomi: mutation status', url: 'https://landrecords.karnataka.gov.in/Service12/MutationStatus.aspx', gives: 'Whether a sale, inheritance or gift has been entered in the land record', needs: ['District, taluk, hobli, village', 'Survey number'], how: ['Pick the location', 'Enter the survey number', 'See pending or approved mutations'], cost: 'Free' },
    mojini: { name: 'Mojini: survey sketches', url: 'https://bhoomojini.karnataka.gov.in/', gives: 'Survey sketch, 11E sketch for selling part of a survey number, Tatkal Podi, measurement requests', needs: ['Survey number', 'Owner details'], how: ['Choose the service (11E, Tatkal Podi, Hadbastu)', 'Apply online and pay', 'A surveyor visits; download the sketch'], cost: 'Fee depends on the service' },
    dishaank: { name: 'Dishaank app (GPS)', url: null, gives: 'The survey number of the land you are standing on, on the official survey map', needs: ['A phone with location on'], how: ['Install "Dishaank" (Karnataka Survey Department) from the Play Store or App Store', 'Stand on the land and tap the blue dot', 'Note the survey and hissa number, then check the RTC on Bhoomi'], cost: 'Free' },
    kaveri: { name: 'Kaveri 2.0: registration records', url: 'https://kaveri.karnataka.gov.in/', gives: 'Encumbrance certificate (EC), certified copies of registered deeds, guidance value, registration appointments', needs: ['Login with mobile OTP', 'District, taluk, village and survey, site or khata number', 'Search period (years)'], how: ['Log in and open Online EC (or Certified Copy)', 'Enter property details and period', 'Pay the fee and download the digitally signed copy'], cost: 'Fee per EC or copy', note: 'Online EC covers 1 April 2004 onwards. For earlier years apply at the Sub-Registrar office. Kaveri helpdesk 080-68265316.' },
    eaasthi: { name: 'e-Aasthi: Bengaluru e-Khata', url: 'https://bbmpeaasthi.karnataka.gov.in/', gives: 'Draft and final e-Khata for Bengaluru (Greater Bengaluru Authority) properties', needs: ['Mobile OTP login', 'SAS property tax ID (on your tax receipt), or ward and owner name'], how: ['Log in with OTP', 'Search by SAS ID or ward', 'Download the e-Khata, or apply for the final e-Khata'], cost: 'Small fee for the final e-Khata', note: 'GBA e-Khata helpline 94806 83695.' },
    bbmptax: { name: 'Bengaluru property tax: find your SAS ID', url: 'https://bbmptax.karnataka.gov.in/', gives: 'SAS property tax ID, tax paid and dues', needs: ['Ward, owner name or address'], how: ['Search your property', 'Note the SAS application number', 'Check that tax is paid up to date'], cost: 'Free to search' },
    eaasthiTown: { name: 'e-Aasthi: other cities and towns', url: 'https://eaasthi.karnataka.gov.in/', gives: 'Khata (Form 3) for properties in city corporations, municipalities and town panchayats outside Bengaluru', needs: ['City or town, ward', 'Property or owner details'], how: ['Pick your urban local body', 'Search the property', 'Download or apply for the Khata'], cost: 'Small fee' },
    eswathu: { name: 'e-Swathu: village panchayat properties', url: 'https://eswathu.karnataka.gov.in/', gives: 'Form 9 and Form 11B (rural e-Khata) for non-farm properties in gram panchayats', needs: ['District, taluk, gram panchayat, village', 'Property or owner details'], how: ['Search your property', 'Check Form 9 and 11B details', 'Apply at the gram panchayat if it is missing'], cost: 'Small fee' },
    rera: { name: 'RERA Karnataka', url: 'https://rera.karnataka.gov.in/', gives: 'Whether a builder project or agent is registered, approvals, promised completion date, complaints', needs: ['Project name, promoter name or RERA number'], how: ['Open Registered Projects', 'Search the project', 'Check the completion date and approval documents'], cost: 'Free' },
    ecourts: { name: 'eCourts: case status', url: 'https://services.ecourts.gov.in/', gives: 'Case status, orders and next hearing date in district courts', needs: ['State Karnataka, district, court complex', 'Party name, case number or CNR number'], how: ['Open Case Status', 'Search by party name or case number', 'Read the latest order and next date'], cost: 'Free' },
    legalaid: { name: 'Free legal aid (Legal Services Authority)', url: null, gives: 'Free lawyer and advice for eligible people (women, children, SC/ST, low income and others)', needs: ['Your documents and ID'], how: ['Call the national legal aid helpline 15100', 'Or visit the District Legal Services Authority at your district court'], cost: 'Free for eligible people' }
  };

  const LAND_WORDS = /\b(?:agricultur\w*|dry land|wet land|garden land|kushki|khushki|bagayat|tari|ಖುಷ್ಕಿ|ಬಾಗಾಯ್ತು)\b/i;
  const CONVERTED = /\b(?:convert\w*|non-agricultur\w*|n\.?\s?a\.?\s+order|residential purpose|layout approv\w*|alienat\w*)\b/i;
  const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90 };

  // one field = label, value, and where it sits in the text (the proof)
  function grab(t, re, label, clean) {
    const m = t.match(re); if (!m) return null;
    const g = m[1] != null ? m[1] : m[0];
    let v = g.replace(/\s+/g, ' ').replace(/^[\s:.\-–]+|[\s,;:.\-–]+$/g, '');
    v = v.replace(/(\d)\s*\/-?$/, '$1');
    if (clean) v = clean(v, m);
    if (!v) return null;
    const at = m.index + Math.max(0, m[0].indexOf(g));
    return { k: label, v, at, len: g.length };
  }
  function grabAll(t, re, max = 6) {
    const out = []; let m; const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    while ((m = r.exec(t)) && out.length < max) { const g = m[1] != null ? m[1] : m[0]; out.push({ v: g.replace(/\s+/g, ' ').trim().replace(/[.,;]+$/, ''), at: m.index + Math.max(0, m[0].indexOf(g)), len: g.length, m }); }
    return out;
  }
  const flag = (t, re, level, title, text, law) => { const m = t.match(re); return m ? { level, title, text, law: law || null, at: m.index, len: m[0].length } : null; };
  const dateIn = (s) => { const d = parseDate(s || ''); return d ? fmtDate(d) : null; };
  const NAMEISH = "(?:(?:Mr|Mrs|Ms|Smt|Sri|Shri|Dr|Kum|Thiru)\\.?[ \\t]+)?[A-Z][A-Za-z.]*(?:[ \\t]+[A-Z][A-Za-z.]*){0,4}";

  const RECORDS = [
    { id: 'rtc', noun: 'an RTC (Pahani) land record', family: 'land', label: 'RTC / Pahani (land record)',
      sig: [/record of rights|pahani|ಪಹಣಿ|\b[i-]?rtc\b/i, /survey\s*(?:no|number)|ಸರ್ವೆ|hissa|surnoc/i, /\bextent\b|acres?\b|guntas?\b|kharab|cultivat|ಬೆಳೆ|crop/i], need: 3,
      what: 'An RTC (also called Pahani) is the government record of a piece of farm land. It shows who owns it, how big it is, what kind of land it is, who cultivates it, which crop is grown, and any loans or government rights on it.',
      read(t) {
        const F = [
          grab(t, /survey\s*(?:no|number)\.?\s*[:.\-]?\s*([0-9]+[A-Za-z]?(?:\/[0-9A-Za-z*]+)?)/i, 'Survey number'),
          grab(t, /hissa\s*(?:no|number)?\.?\s*[:.\-]?\s*([0-9A-Za-z*\/]+)/i, 'Hissa number'),
          grab(t, /village\s*[:.\-]\s*([A-Za-z\u0C80-\u0CFF][A-Za-z\u0C80-\u0CFF .]{1,30}?)(?=\s{2,}|[\s.]*(?:hobli|taluk|district|survey|\n|,|$))/i, 'Village'),
          grab(t, /hobli\s*[:.\-]\s*([A-Za-z\u0C80-\u0CFF][A-Za-z\u0C80-\u0CFF .]{1,30}?)(?=\s{2,}|[\s.]*(?:taluk|district|village|\n|,|$))/i, 'Hobli'),
          grab(t, /taluk\s*[:.\-]\s*([A-Za-z\u0C80-\u0CFF][A-Za-z\u0C80-\u0CFF .]{1,30}?)(?=\s{2,}|[\s.]*(?:district|hobli|village|\n|,|$))/i, 'Taluk'),
          grab(t, /district\s*[:.\-]\s*([A-Za-z\u0C80-\u0CFF][A-Za-z\u0C80-\u0CFF .]{1,30}?)(?=\s{2,}|[\s.]*(?:taluk|hobli|village|\n|,|$))/i, 'District'),
          grab(t, /(?:total\s+)?extent\s*[:.\-]?\s*((?:acres?\s*)?\d+(?:\.\d+)?\s*(?:acres?|a)?[\s\-–]*(?:guntas?\s*)?\d*(?:\.\d+)?\s*(?:guntas?|g)?)/i, 'Total extent'),
          grab(t, /(?:land\s*(?:type|class(?:ification)?)|soil\s*type)\s*[:.\-]?\s*([A-Za-z ]{3,30}?)(?=\s{2,}|\n|,|$)/i, 'Type of land'),
          grab(t, /kharab\s*(?:\(?\s*a\s*\)?)?\s*[:.\-]?\s*([0-9.\-]+)/i, 'Kharab (unusable) area')
        ];
        const owners = grabAll(t, new RegExp('(' + NAMEISH + ')\\s*,?\\s*(?:S\\/o|W\\/o|D\\/o|bin|son of|wife of|daughter of)', 'g'), 8)
          .concat(grabAll(t, /([\u0C80-\u0CFF]+(?:[ \t]+[\u0C80-\u0CFF]+){0,2})[ \t]*,?[ \t]*(?:S\/o|W\/o|D\/o)/g, 8)).sort((a, b) => a.at - b.at);
        const seen = new Set(); for (let i = owners.length - 1; i >= 0; i--) { const k = owners[i].v.toLowerCase(); if (seen.has(k)) owners.splice(i, 1); }
        owners.forEach(o => seen.add(o.v.toLowerCase())); const uniq = []; owners.forEach(o => { if (!uniq.some(u => u.v.toLowerCase() === o.v.toLowerCase())) uniq.push(o); }); owners.length = 0; uniq.forEach(o => owners.push(o));
        if (owners.length) F.push({ k: owners.length > 1 ? `Owners (${owners.length})` : 'Owner', v: owners.map(o => o.v).join(', '), at: owners[0].at, len: owners[0].len });
        const mr = grabAll(t, /\b(MR\s*(?:No\.?)?\s*[:.]?\s*[\w\/-]*\d[\w\/-]*)/gi, 6);
        if (mr.length) F.push({ k: 'Mutation entries (MR)', v: [...new Set(mr.map(x => x.v))].join(', '), at: mr[0].at, len: mr[0].len });
        const crop = grab(t, /crop(?:s)?\s*(?:name|details)?\s*[:.\-]\s*([A-Za-z\u0C80-\u0CFF ,]{3,40}?)(?=\s{2,}|\n|$)/i, 'Crop recorded'); if (crop) F.push(crop);
        const fl = [
          flag(t, /\b(?:bank|co-?operative society|pldb|sbi|canara|loan|mortgage|charge|ಸಾಲ)\b[^\n]{0,60}(?:rs\.?|₹)?\s*[\d,]{3,}/i, 'high', 'There is a loan on this land', 'The record shows a bank or society loan against the land. The buyer can inherit this problem.', 'Ask for a loan closure letter and check the EC for the discharge.'),
          flag(t, /\b(?:government\s+land|govt\.?\s+land|sarkari|ಸರ್ಕಾರಿ|gomala|gomal|inam|ptcl|forest\s+land|darkhast|grant(?:ed)?\s+land|saguvali|form\s*53|form\s*57)\b/i, 'high', 'Government or granted land words found', 'Words like government, gomala, inam, PTCL or granted land mean there may be limits on selling this land.', 'Granted SC/ST land cannot be sold without government permission (Karnataka SC/ST PTCL Act, 1978).'),
          flag(t, /\b(?:court|stay|dispute|injunction|o\.?s\.?\s*no|case)\b/i, 'high', 'A court case or dispute is mentioned', 'The record refers to a case or stay. Check the case status before any deal.', null),
          flag(t, /\b(?:tenant|gaini|ಗೇಣಿ)\b|\btenancy\s*[:\-]\s*(?!nil\b|none\b|-|no\b)\w/i, 'warn', 'Someone else may cultivate this land', 'A tenant or cultivator other than the owner may have rights on this land.', 'Karnataka Land Reforms Act, 1961'),
          flag(t, /\b(?:pending|objection|disputed mutation)\b/i, 'warn', 'A change of owner is pending', 'A mutation (change of owner) is pending or objected. The record may not show the latest owner yet.', null)
        ].filter(Boolean);
        if (owners.length > 1) fl.push({ level: 'warn', title: `${owners.length} owners are recorded`, text: 'Every owner listed must sign any sale or loan. One missing signature can make the deal unsafe.', at: owners[1].at, len: owners[1].len });
        if (LAND_WORDS.test(t) || /\bacres?\b|\bguntas?\b/i.test(t)) fl.push({ level: 'info', title: 'This is farm land', text: 'Building a house or layout on farm land needs land-use conversion first. Since 2020 non-farmers may buy farm land in Karnataka, but the land use must still be correct.', law: 'Karnataka Land Revenue Act, 1964, Sec. 95', at: null });
        return { fields: F.filter(Boolean), flags: fl };
      },
      steps: ['Match every owner name here with the seller or borrower.', 'Get old-year RTCs and the mutation history to see how the owner got the land.', 'Get an encumbrance certificate (EC) for at least 30 years.', 'Find the land on the Dishaank app and get the survey sketch.'],
      portals: ['bhoomi', 'mutation', 'irtc', 'dishaank', 'mojini', 'kaveri'] },

    { id: 'ec', noun: 'an encumbrance certificate', family: 'land', label: 'Encumbrance certificate (EC)',
      sig: [/encumbrance|ಋಣಭಾರ/i, /certificate|form\s*1[56]\b|period|from\s+\d/i], need: 2,
      what: 'An encumbrance certificate (EC) lists every registered transaction on a property for a period: sales, gifts, mortgages, leases, agreements to sell. A "nil" EC means nothing was registered in that period.',
      read(t) {
        const F = [];
        const pi = t.search(/\b(?:period|search(?:ed)?\s+from|from)\b/i);
        const ds = pi >= 0 ? grabAll(t.slice(pi, pi + 160), new RegExp(DATE_RE.source, 'gi'), 2) : [];
        const per = ds.length === 2 ? { index: pi + ds[0].at, len: ds[1].at + ds[1].len - ds[0].at } : null;
        if (per) { const a = parseDate(ds[0].v), b = parseDate(ds[1].v); F.push({ k: 'Period searched', v: `${a ? fmtDate(a) : ds[0].v} to ${b ? fmtDate(b) : ds[1].v}`, at: per.index, len: per.len }); if (a && b) F.yrs = (b - a) / 3.156e10; }
        F.push(grab(t, /(?:property|schedule)\s*(?:details|description)?\s*[:.\-]\s*([^\n]{8,140})/i, 'Property'));
        F.push(grab(t, /survey\s*(?:no|number)\.?\s*[:.\-]?\s*([0-9]+[A-Za-z]?(?:\/[0-9A-Za-z*]+)?)/i, 'Survey number'));
        const kinds = {}; let first = null;
        grabAll(t, /\b(sale deed|deed of sale|mortgage|deposit of title deeds|equitable mortgage|release deed|discharge|gift deed|partition deed|settlement deed|lease deed|agreement (?:of|for) sale|sale agreement|power of attorney|rectification deed|will|attachment|lis pendens|court order)\b/gi, 40)
          .forEach(x => { const k = x.v.toLowerCase().replace('deed of sale', 'sale deed').replace('sale agreement', 'agreement of sale').replace('agreement for sale', 'agreement of sale'); kinds[k] = (kinds[k] || 0) + 1; if (!first) first = x; });
        const nil = /\bnil\s+encumbrance|no\s+encumbrance|no\s+(?:documents?|transactions?)\s+(?:are\s+)?(?:found|registered)|ಯಾವುದೇ\s+ಋಣಭಾರ/i.test(t);
        F.push({ k: 'Transactions found', v: nil && !first ? 'None (nil EC)' : Object.entries(kinds).map(([k, n]) => `${k} × ${n}`).join(', ') || 'Not clear from the text', at: first ? first.at : null, len: first ? first.len : 0 });
        const fl = [];
        if ((kinds.mortgage || kinds['deposit of title deeds'] || kinds['equitable mortgage']) && !(kinds['release deed'] || kinds.discharge)) fl.push({ ...flag(t, /mortgage|deposit of title deeds/i), level: 'high', title: 'A loan is registered and no release is shown', text: 'The property was given as security for a loan, and the EC does not show the loan being closed. Ask for the bank\'s release deed or closure letter.' });
        if (kinds['agreement of sale']) fl.push({ ...flag(t, /agreement (?:of|for) sale|sale agreement/i), level: 'high', title: 'Someone has an agreement to buy this property', text: 'A registered agreement of sale gives another person a claim. Make sure it was cancelled before you buy.' });
        if (kinds.attachment || kinds['lis pendens'] || kinds['court order']) fl.push({ ...flag(t, /attachment|lis pendens|court order/i), level: 'high', title: 'A court attachment or case is recorded', text: 'The property is linked to a court matter. Do not buy until a lawyer checks the case.' });
        if (kinds['power of attorney']) fl.push({ ...flag(t, /power of attorney/i), level: 'warn', title: 'A power of attorney was used', text: 'Check that the power of attorney was valid and that the owner was alive when it was used.' });
        if (F.yrs && F.yrs < 29) fl.push({ level: 'warn', title: `This EC covers only about ${Math.round(F.yrs)} years`, text: 'Banks and lawyers usually check 30 years. Get the earlier years too (before 2004 from the Sub-Registrar office).', at: per ? per.index : null, len: per ? per.len : 0 });
        if (nil) fl.push({ ...flag(t, /nil\s+encumbrance|no\s+encumbrance|no\s+(?:documents?|transactions?)/i), level: 'good', title: 'Nil EC for this period', text: 'No registered transaction was found. Note: unregistered deals and some court cases do not appear in an EC.' });
        return { fields: F.filter(Boolean), flags: fl.filter(f => f && f.title) };
      },
      steps: ['Check that the last owner in the EC is the person selling to you.', 'Make sure every mortgage has a matching release or discharge.', 'Cover 30 years: online EC from 2004, earlier years from the Sub-Registrar office.', 'Compare survey and site numbers with the sale deed and RTC or Khata.'],
      portals: ['kaveri', 'bhoomi', 'ecourts'] },

    { id: 'khata', noun: 'a Khata (property tax) record', family: 'land', label: 'Khata / e-Khata (property tax record)',
      sig: [/\b(?:e-?\s?khata|khata\s*(?:certificate|extract)|a-?\s?khata|b-?\s?khata|form\s*(?:no\.?\s*)?(?:3|9|11b?)\b|e-?aasthi|e-?swathu)/i, /\b(?:property\s*(?:id|tax)|epid|e-?pid|sas|assessment|ward|panchayat)\b/i], need: 2,
      what: 'A Khata is the city or panchayat record that a property is assessed for property tax in the owner\'s name. In Bengaluru it is the e-Khata; in villages it is Form 9 and 11B; in other towns, Form 3. It is not a title deed, but you need it for building plans, utilities, loans and registration.',
      read(t) {
        const F = [
          grab(t, /(?:e-?pid|epid|e-?property\s*id|property\s*id|pid)\s*(?:no\.?|number)?\s*[:.\-]?\s*([0-9A-Za-z\/-]{5,})/i, 'Property ID'),
          grab(t, /sas\s*(?:application|property\s*tax)?\s*(?:id|no\.?|number)\s*[:.\-]?\s*([0-9A-Za-z\/-]{4,})/i, 'SAS tax ID'),
          grab(t, /owner(?:'s)?\s*name\s*[:.\-]\s*([^\n,;]{3,60})/i, 'Owner'),
          grab(t, /(?:site|plot|land|built[- ]?up|total)\s*area\s*[:.\-]?\s*([\d.,]+\s*(?:sq\.?\s*ft|sqft|sq\.?\s*m(?:tr)?s?|sqm|square\s*(?:feet|metres?)))/i, 'Area'),
          grab(t, /ward\s*(?:no\.?|number|name)?\s*[:.\-]\s*([^\n,;]{1,40})/i, 'Ward'),
          grab(t, /(?:gram\s*panchayat|grama\s*panchayat)\s*[:.\-]?\s*([A-Za-z][^\n,;]{1,40})/i, 'Gram panchayat'),
          grab(t, /(?:address|property\s*address)\s*[:.\-]\s*([^\n]{8,140})/i, 'Address')
        ];
        const fl = [];
        const b = flag(t, /\bb[\s-]?khata\b|\bb[\s-]?register\b|form\s*b\b/i, 'high', 'This is a B-Khata', 'A B-Khata usually means the layout or building is not fully approved. Banks may refuse loans and building plans may not be sanctioned.', 'Bengaluru now lets eligible B-Khata properties apply for conversion to A-Khata on e-Aasthi.');
        const a = !b && flag(t, /\ba[\s-]?khata\b|form\s*a\b/i, 'good', 'This is an A-Khata', 'An A-Khata means the property is on the main tax register of an approved layout.');
        if (b) fl.push(b); if (a) fl.push(a);
        fl.push(flag(t, /\bdraft\b/i, 'warn', 'This is a draft e-Khata', 'A draft is not final. Apply for the final e-Khata on e-Aasthi before you sell or take a loan.'));
        fl.push(flag(t, /(?:arrears|tax\s*due|balance\s*due|dues)\s*[:.\-]?\s*(?:rs\.?|₹)\s*[1-9][\d,]*/i, 'warn', 'Property tax is due', 'Unpaid tax stays with the property. Ask the seller to clear it before the sale.'));
        return { fields: F.filter(Boolean), flags: fl.filter(Boolean) };
      },
      steps: ['Check that the owner name matches the sale deed.', 'Check A-Khata or B-Khata and whether the e-Khata is final.', 'Check property tax is paid up to date.', 'After buying, apply to transfer the Khata to your name.'],
      portals: ['eaasthi', 'bbmptax', 'eaasthiTown', 'eswathu'] },

    { id: 'mutation', noun: 'a mutation record', family: 'land', label: 'Mutation order / extract',
      sig: [/\bmutation\b|ಮ್ಯುಟೇಷನ್|\bm\.?\s?r\.?\s*(?:no|number)\b|form\s*(?:no\.?\s*)?(?:12|21)\b/i, /order|register|entry|extract|approved|certified/i], need: 2,
      what: 'A mutation is the change of owner name in the land record after a sale, inheritance, gift or partition. Until the mutation is approved, the RTC still shows the old owner.',
      read(t) {
        const F = [
          grab(t, /(?:m\.?\s?r\.?|mutation)\s*(?:no\.?|number)\s*[:.\-]?\s*((?:MR\s*)?[\w\/-]*\d[\w\/-]*)/i, 'MR number'),
          grab(t, /village\s*[:.\-]\s*([A-Za-z\u0C80-\u0CFF][A-Za-z\u0C80-\u0CFF .]{1,30}?)(?=\s{2,}|\s*(?:hobli|taluk|district|\n|,|$))/i, 'Village'),
          grab(t, /taluk\s*[:.\-]\s*([A-Za-z\u0C80-\u0CFF][A-Za-z\u0C80-\u0CFF .]{1,30}?)(?=\s{2,}|\s*(?:village|district|\n|,|$))/i, 'Taluk'),
          grab(t, /survey\s*(?:no|number)\.?\s*[:.\-]?\s*([0-9]+[A-Za-z]?(?:\/[0-9A-Za-z*]+)?)/i, 'Survey number'),
          grab(t, /\b(sale|purchase|inheritance|varasu|pouti|ಪೌತಿ|gift|partition|court decree|grant|conversion)\b/i, 'Reason for change'),
          grab(t, /\b(approved|certified|pending|rejected|under objection|objection filed)\b/i, 'Status'),
          grab(t, new RegExp('(?:order|dated?)\\s*[:.\\-]?\\s*(' + DATE_RE.source + ')', 'i'), 'Date', v => dateIn(v) || v)
        ];
        const fl = [flag(t, /\bpending|objection|rejected\b/i, 'high', 'The change of owner is not complete', 'The mutation is pending, objected or rejected. The land record may still show the old owner.')].filter(Boolean);
        const ok = flag(t, /\bapproved|certified\b/i, 'good', 'Mutation approved', 'The new owner name has been accepted in the land record.'); if (ok && !fl.length) fl.push(ok);
        return { fields: F.filter(Boolean), flags: fl };
      },
      steps: ['Check the RTC now shows the new owner.', 'If objected, find out who objected and why before any deal.'],
      portals: ['mutation', 'bhoomi'] },

    { id: 'conversion', noun: 'a land conversion order', family: 'land', label: 'Land conversion order',
      sig: [/\bconversion\b|non-agricultur|ಭೂ\s*ಪರಿವರ್ತನೆ|alienation/i, /section\s*95|land revenue act|deputy commissioner|tahsildar|order/i], need: 2,
      what: 'A conversion order allows farm land to be used for something else, like houses or a shop. Without it, building on farm land is not allowed.',
      read(t) {
        const F = [
          grab(t, /(?:order|ref(?:erence)?)\s*(?:no\.?|number)\s*[:.\-]?\s*([\w\/.\- ]{4,40}?\d)(?=\s|,|$)/i, 'Order number'),
          grab(t, /survey\s*(?:no|number)\.?\s*[:.\-]?\s*([0-9]+[A-Za-z]?(?:\/[0-9A-Za-z*]+)?)/i, 'Survey number'),
          grab(t, /(?:extent|area)\s*(?:of)?\s*[:.\-]?\s*(\d+[^\n,;]{0,25}(?:acres?|guntas?|sq\.?\s*(?:ft|m)))/i, 'Area converted'),
          grab(t, /\b(residential|commercial|industrial|educational)\s+(?:purpose|use)/i, 'Allowed use') || grab(t, /for\s+(non-agricultural)\s*(?:purpose|use)?/i, 'Allowed use')
        ];
        const fl = [flag(t, /\bwithin\s+(?:a period of\s+)?\w+\s*\(?\d*\)?\s*(?:years?|months?)\b/i, 'warn', 'There is a time limit', 'The order must be used within a time limit, or it can lapse.'),
          flag(t, /\bsubject to\b|\bconditions?\b/i, 'info', 'The order has conditions', 'Read each condition. Breaking one can cancel the conversion.')].filter(Boolean);
        return { fields: F.filter(Boolean), flags: fl };
      },
      steps: ['Check the RTC shows the land as converted.', 'Check the use (residential or commercial) matches what you plan.', 'For a layout, also check the approved layout plan from the planning authority.'],
      portals: ['bhoomi', 'mojini'] },

    { id: 'saledeed', noun: 'a sale deed', family: 'deed', label: 'Sale deed',
      sig: [/\bsale\s+deed\b|deed\s+of\s+(?:absolute\s+)?sale|absolute sale|conveyance deed/i, /\bvendor|vendee|purchaser|seller|buyer\b/i, /consideration|sold|convey/i], need: 3,
      what: 'A sale deed is the registered document that transfers ownership of a property from the seller (vendor) to the buyer (purchaser). It should say how the seller got the property, the price, and the exact property with its boundaries.',
      read(t) {
        const F = [
          grab(t, /(?:sale\s+|total\s+)?consideration\s*(?:amount)?\s*(?:of|is|:)?\s*((?:rs\.?|₹)\s*[\d,]+(?:\.\d+)?(?:\s*\/-)?)/i, 'Price (consideration)'),
          grab(t, /survey\s*(?:no|number)\.?\s*[:.\-]?\s*([0-9]+[A-Za-z]?(?:\/[0-9A-Za-z*]+)?)/i, 'Survey number'),
          grab(t, /(?:site|plot|flat|house|khata|property)\s*(?:no|number)\.?\s*[:.\-]?\s*([0-9][\w\/-]*)/i, 'Site / khata number'),
          grab(t, /(?:measuring|extent|area)\s*[:.\-]?\s*([\d.,]+\s*(?:sq\.?\s*ft|sqft|sq\.?\s*m|acres?|guntas?|square\s*feet)[^\n,;]{0,20})/i, 'Size'),
        ];
        const regs = grabAll(t, /(?:document|doc)\s*(?:no|number)\.?\s*[:.\-]?\s*([\w\/-]*\d[\w\/-]*)/gi, 10);
        if (regs.length) { const r0 = regs.at(-1); /* the registration endorsement comes last; earlier numbers are older deeds */ F.push({ k: 'Registration number', v: r0.v, at: r0.at, len: r0.len }); }
        if (!F[3]) F[3] = grab(t, /(?:measuring|extent|area)\s*[:.\-]?\s*(\d+\s*(?:x|×|\*)\s*\d+\s*(?:feet|ft|metres?|m)\b[^\n,;]{0,25})/i, 'Size');
        const sides = ['east', 'west', 'north', 'south'].map(s => grab(t, new RegExp('\\b' + s + '\\s*(?:by|:|-)\\s*([^\\n,;]{3,50})', 'i'), s.charAt(0).toUpperCase() + s.slice(1)));
        const bd = sides.filter(Boolean);
        if (bd.length) F.push({ k: 'Boundaries', v: bd.map(b => `${b.k}: ${b.v}`).join(' · '), at: bd[0].at, len: bd[0].len });
        const fl = [
          flag(t, /\b(?:in\s+cash|by\s+(?:way\s+of\s+)?cash|cash\s+payment)\b/i, 'high', 'Money paid in cash', 'Paying a large part of the price in cash is risky and leaves no proof.', 'Income Tax Act, Sec. 269SS: no one may accept Rs 20,000 or more in cash for a property deal.'),
          flag(t, /\b(?:general\s+)?power\s+of\s+attorney|\bgpa\b|attorney\s+holder/i, 'high', 'Sold through a power of attorney', 'A power of attorney by itself does not transfer ownership. Check that the owner signed or that the attorney had a valid, registered power to sell.', 'Supreme Court, Suraj Lamp & Industries v. State of Haryana (2011)'),
          flag(t, /\bminor\b|\bguardian\b/i, 'high', 'A minor\'s share is involved', 'Selling a child\'s share of property needs court permission.', 'Hindu Minority and Guardianship Act, 1956, Sec. 8'),
          flag(t, /free\s+from\s+(?:all\s+)?encumbrances?/i, 'good', 'Seller promises no loans or claims', 'The seller states the property is free from loans and claims.'),
          flag(t, /possession[^.]{0,60}(?:delivered|handed\s+over|given)|(?:delivered|handed\s+over|given)[^.]{0,40}possession/i, 'good', 'Possession is handed over', 'The deed records that you got possession.')
        ].filter(Boolean);
        if (!/\b(?:acquired|purchased|inherited|devolved|allotted|by\s+virtue\s+of|under\s+a\s+(?:registered\s+)?(?:sale|gift|partition|settlement)\s+deed|title\s+deed)\b/i.test(t)) fl.push({ level: 'warn', title: 'How the seller got the property is not stated', text: 'A good sale deed says how the seller became the owner (earlier sale deed, inheritance, gift). Ask for those earlier documents too.', at: null });
        if (bd.length < 4) fl.push({ level: 'warn', title: 'Boundaries are incomplete', text: `Only ${bd.length} of 4 boundaries are written. Unclear boundaries lead to disputes.`, at: null });
        if (LAND_WORDS.test(t) && !CONVERTED.test(t)) fl.push({ ...flag(t, LAND_WORDS), level: 'warn', title: 'Farm land without a conversion mentioned', text: 'For a house or layout, the land must be converted from farm use first.', law: 'Karnataka Land Revenue Act, 1964, Sec. 95' });
        return { fields: F.filter(Boolean), flags: fl };
      },
      steps: ['Get the earlier title deeds and a 30-year EC.', 'Check the RTC or Khata is in the seller\'s name.', 'After registration, apply for mutation or Khata transfer to your name.', 'Keep a certified copy from Kaveri.'],
      portals: ['kaveri', 'bhoomi', 'eaasthi', 'mutation'] },

    { id: 'giftdeed', noun: 'a gift deed', family: 'deed', label: 'Gift deed',
      sig: [/\bgift\s+deed|deed\s+of\s+gift|settlement\s+deed\b/i, /\bdonor|donee\b/i], need: 2,
      what: 'A gift deed transfers property to someone without payment, usually within the family. It must be registered and the person receiving it must accept it while the giver is alive.',
      read(t) {
        const F = [grab(t, /survey\s*(?:no|number)\.?\s*[:.\-]?\s*([0-9]+[A-Za-z]?(?:\/[0-9A-Za-z*]+)?)/i, 'Survey number'),
          grab(t, /(?:donor'?s?|his|her)\s+(son|daughter|wife|husband|brother|sister|father|mother|grandson|granddaughter|nephew|niece)\b/i, 'Relation'),
          grab(t, /(?:value|market\s+value)\s*(?:of)?\s*[:.\-]?\s*((?:rs\.?|₹)\s*[\d,]+)/i, 'Value stated')];
        const fl = [flag(t, /right\s+to\s+(?:reside|live|stay|enjoy)|life\s+interest|during\s+(?:his|her|their)\s+life\s*time/i, 'warn', 'The giver keeps some rights', 'The giver keeps a right (for example, to live in the house) for life. The receiver cannot fully use or sell it freely until then. This is a condition on the gift.', null), flag(t, /\brevoke|revocable|cancel\s+(?:this|the)\s+gift|subject\s+to\s+the\s+condition/i, 'warn', 'The gift has conditions or can be cancelled', 'Some gifts can be cancelled if a condition is broken. Read the condition carefully.', 'Transfer of Property Act, 1882, Sec. 126')].filter(Boolean);
        if (!/\baccept/i.test(t)) fl.push({ level: 'warn', title: 'Acceptance by the receiver is not written', text: 'A gift is complete only when the receiver accepts it during the giver\'s lifetime. Make sure acceptance is recorded.', law: 'Transfer of Property Act, 1882, Sec. 122', at: null });
        return { fields: F.filter(Boolean), flags: fl };
      },
      steps: ['Register the gift deed at the Sub-Registrar office.', 'Apply for mutation or Khata transfer after registration.'],
      portals: ['kaveri', 'bhoomi', 'eaasthi'] },

    { id: 'partition', noun: 'a partition deed', family: 'deed', label: 'Partition deed',
      sig: [/\bpartition\b/i, /\bschedule\b|coparcener|share|allotted/i], need: 2,
      what: 'A partition deed divides family property among its members. Each person gets a defined share, usually listed as Schedule A, B, C.',
      read(t) {
        const shares = grabAll(t, /schedule\s*['"‘“]?([A-H])['"’”]?\s*property[^\n]{0,80}?(?:allotted|given|goes)\s+to\s+((?:(?:Mr|Mrs|Ms|Smt|Sri|Shri|Kum)\.?[ \t]+)?[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})/gi, 8);
        const F = shares.map(s => ({ k: 'Schedule ' + s.m[1].toUpperCase(), v: s.m[2].trim(), at: s.at, len: s.m[0].length }));
        const fl = [];
        if (!/\b(?:daughter|sister)\b/i.test(t)) fl.push({ level: 'warn', title: 'Daughters are not mentioned', text: 'Daughters have the same share as sons in Hindu family property. A partition that leaves them out can be challenged.', law: 'Hindu Succession (Amendment) Act, 2005; Supreme Court, Vineeta Sharma (2020)', at: null });
        fl.push({ level: 'info', title: 'A partition deed must be registered', text: 'An unregistered partition of land or a house cannot be used as proof of your share.', law: 'Registration Act, 1908, Sec. 17', at: null });
        return { fields: F, flags: fl };
      },
      steps: ['Make sure every family member with a share signs.', 'Register the deed, then apply for separate RTCs or Khatas for each share.', 'Get an 11E sketch if a survey number is being divided.'],
      portals: ['kaveri', 'mojini', 'bhoomi'] },

    { id: 'poa', noun: 'a power of attorney', family: 'deed', label: 'Power of attorney',
      sig: [/power\s+of\s+attorney|\bgpa\b|\bspa\b/i, /appoint|constitute|nominate|attorney/i], need: 2,
      what: 'A power of attorney lets one person (the attorney or agent) act for another (the principal). A general power allows many acts; a special power allows only the acts listed.',
      read(t) {
        const powers = ['sell', 'mortgage', 'lease', 'let out', 'collect rent', 'sign', 'register', 'appear before', 'represent', 'bank', 'court', 'gift', 'borrow'].filter(w => new RegExp('\\b' + w + '\\b', 'i').test(t));
        const F = [grab(t, /\bI,?\s+((?:Mr|Mrs|Ms|Smt|Sri|Shri)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})/i, 'Owner giving the power (principal)'), grab(t, /(?:hereby|do)\s+(?:appoint|constitute|nominate)\s+(?:and\s+(?:appoint|constitute)\s+)?(?:my\s+\w+\s+)?((?:Mr|Mrs|Ms|Smt|Sri|Shri)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})/i, 'Attorney (agent)')];
        if (powers.length) F.push({ k: 'Powers given', v: powers.join(', '), at: t.search(new RegExp('\\b' + powers[0] + '\\b', 'i')), len: powers[0].length });
        const fl = [];
        if (powers.includes('sell') || powers.includes('mortgage') || powers.includes('gift')) fl.push({ ...flag(t, /\b(?:sell|mortgage|gift)\b/i), level: 'high', title: 'The agent can sell or mortgage your property', text: 'This is a very wide power. Give it only to someone you fully trust, and only for a specific property.' });
        fl.push(flag(t, /\birrevocable\b/i, 'high', 'It says it cannot be cancelled', 'An "irrevocable" power is hard to cancel. Normally you can cancel a power of attorney at any time.', 'Indian Contract Act, 1872, Sec. 201 and 202'));
        fl.push({ level: 'info', title: 'A power of attorney is not ownership', text: 'Buying property through a power of attorney alone does not make you the owner. A registered sale deed is needed.', law: 'Supreme Court, Suraj Lamp & Industries (2011)', at: null });
        return { fields: F.filter(Boolean), flags: fl.filter(Boolean) };
      },
      steps: ['Keep the powers as narrow as possible and name the property.', 'Register or notarise it as required, and keep the original safe.', 'To cancel it, sign a revocation deed and inform the agent and offices in writing.'],
      portals: ['kaveri'] },

    { id: 'will', noun: 'a will', family: 'deed', label: 'Will',
      sig: [/\blast\s+will|\bwill\s+and\s+testament|\btestator|\btestatrix|\bbequeath/i, /executor|witness|after\s+my\s+death|bequeath/i], need: 2,
      what: 'A will says who gets a person\'s property after they die. It must be signed by the person making it (the testator) and witnessed by at least two people. Registration is optional.',
      read(t) {
        const bene = grabAll(t, /(?:bequeath|give|devolve)\w*\s+[^\n]{0,120}?\bto\s+(?:my\s+\w+\s*,?\s*)?((?:Mr|Mrs|Ms|Smt|Sri|Shri|Kum)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})/gi, 8);
        const F = [];
        if (bene.length) F.push({ k: 'People who receive property', v: [...new Set(bene.map(b => b.v))].join(', '), at: bene[0].at, len: bene[0].len });
        F.unshift(grab(t, /\bI,?\s+((?:Mr|Mrs|Ms|Smt|Sri|Shri|Kum)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})/i, 'Person making the will'));
        F.push(grab(t, /appoint\s+((?:Mr|Mrs|Ms|Smt|Sri|Shri)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})\s+as\s+(?:the\s+)?executor/i, 'Executor') || grab(t, /executor\s*(?:of this will)?\s*(?:is|shall be|:)?\s*((?:Mr|Mrs|Ms|Smt|Sri|Shri)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})/i, 'Executor'));
        const wit = (t.match(/\bwitness(?:es)?\b/gi) || []).length;
        const fl = [];
        if (wit < 2) fl.push({ level: 'high', title: 'Two witnesses may be missing', text: 'A will needs two witnesses who saw it being signed. Without them it can fail.', law: 'Indian Succession Act, 1925, Sec. 63', at: null });
        fl.push(flag(t, /\bsound\s+(?:and\s+disposing\s+)?mind|free\s+will|without\s+(?:any\s+)?(?:coercion|pressure)/i, 'good', 'States the person was of sound mind', 'This helps if the will is ever challenged.'));
        return { fields: F.filter(Boolean), flags: fl.filter(Boolean) };
      },
      steps: ['Keep the original safe and tell the executor where it is.', 'Registration is optional but makes the will harder to dispute.', 'After death, heirs use the will for mutation or Khata transfer.'],
      portals: ['kaveri', 'bhoomi', 'eaasthi'] },

    { id: 'affidavit', noun: 'an affidavit', family: 'deed', label: 'Affidavit',
      sig: [/\baffidavit\b/i, /solemnly\s+(?:affirm|swear)|deponent|verification|state\s+on\s+oath/i], need: 2,
      what: 'An affidavit is a written statement you swear is true, signed before a notary or oath commissioner. It is used as evidence, so every line must be correct.',
      read(t) {
        const F = [grab(t, /\bI,?\s+((?:Mr|Mrs|Ms|Smt|Sri|Shri|Kum)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})/i, 'Person swearing (deponent)'),
          grab(t, /(?:for\s+the\s+purpose\s+of|in\s+support\s+of|to\s+be\s+produced\s+before)\s+([^.\n]{5,100})/i, 'Purpose')];
        const fl = [{ level: 'warn', title: 'Everything here is under oath', text: 'Giving false information in an affidavit is a crime. Read every line before signing.', law: 'Bharatiya Nyaya Sanhita, 2023 (false evidence)', at: null }];
        if (!/notar|oath\s+commissioner|attested|sworn\s+before/i.test(t)) fl.push({ level: 'info', title: 'Notary or oath commissioner not shown', text: 'An affidavit usually needs to be sworn before a notary or oath commissioner.', at: null });
        return { fields: F.filter(Boolean), flags: fl };
      },
      steps: ['Check names, dates and numbers match your ID and documents.', 'Sign in front of the notary, who stamps and signs it.'],
      portals: [] },

    { id: 'notice', noun: 'a legal notice', family: 'court', label: 'Legal notice',
      sig: [/legal\s+notice|notice\s+(?:is\s+hereby\s+given|under\s+section)|under\s+instructions?\s+from\s+(?:my|our)\s+client|on\s+behalf\s+of\s+(?:my|our)\s+client/i, /advocate|counsel|failing\s+which|within\s+\w+\s*\(?\d*\)?\s*days/i], need: 2,
      what: 'A legal notice is a formal letter, usually from a lawyer, telling you what the other side wants and warning that they may go to court if you do not respond. It is not a court order, but you should not ignore it.',
      read(t) {
        const F = [
          grab(t, /(?:my|our)\s+client\s*,?\s*((?:M\/s\.?|Mr|Mrs|Ms|Smt|Sri|Shri)\.?\s+[A-Z][\w.&]*(?:[ \t]+[A-Z][\w.&]*){0,4})/i, 'Sent on behalf of'),
          grab(t, /\bTo,?\s*\n?\s*((?:M\/s\.?|Mr|Mrs|Ms|Smt|Sri|Shri)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})/, 'Sent to'),
          grab(t, /((?:Mr|Mrs|Ms|Smt|Sri|Shri)\.?\s+[A-Z][\w.]*(?:[ \t]+[A-Z][\w.]*){0,3})\s*,?\s*\n?\s*(?:B\.?A\.?,?\s*)?(?:LL\.?B\.?,?\s*)?\s*Advocate/i, 'Lawyer'),
          grab(t, /((?:rs\.?|₹)\s*[\d,]{3,}(?:\.\d+)?(?:\s*\/-)?)/i, 'Amount demanded'),
          grab(t, /within\s+((?:\d+|\w+)\s*(?:\(\s*\w+\s*\))?\s*days)/i, 'Time given')
        ];
        const dt = t.match(new RegExp('(?:date[d]?\\s*[:.\\-]?\\s*)(' + DATE_RE.source + ')', 'i')) || t.match(new RegExp(DATE_RE.source, 'i'));
        const days = (() => { const m = t.match(/within\s+(\d+|\w+)\s*(?:\(\s*(\w+)\s*\))?\s*days/i); if (!m) return null; return /^\d+$/.test(m[1]) ? +m[1] : (m[2] && /^\d+$/.test(m[2]) ? +m[2] : NUMW[m[1].toLowerCase()] || null); })();
        const nd = dt ? parseDate(dt[1] || dt[0]) : null;
        if (nd) F.push({ k: 'Notice date', v: fmtDate(nd), at: dt.index, len: dt[0].length });
        if (nd && days) F.push({ k: 'Reply by (about)', v: fmtDate(new Date(nd.getTime() + days * 864e5)) + ' (count from the day you received it)', at: null, len: 0 });
        const fl = [{ level: 'high', title: days ? `Respond within ${days} days` : 'Respond in time', text: 'Ignoring a legal notice can lead to a court case where your side is not heard. Reply in writing, ideally through a lawyer, before the deadline.', at: null }];
        fl.push(flag(t, /\bcheque\b[^.]{0,80}(?:dishonou?r|bounce|returned)|section\s*138|negotiable\s+instruments/i, 'high', 'This is about a bounced cheque', 'For a bounced cheque you have 15 days from receiving the notice to pay. After that a criminal case can be filed.', 'Negotiable Instruments Act, 1881, Sec. 138'));
        fl.push(flag(t, /\bvacate|eviction|possession\b/i, 'warn', 'It asks you to leave a property', 'Only a court can order eviction. Do not move out or hand over keys under pressure; get advice first.', null));
        return { fields: F.filter(Boolean), flags: fl.filter(Boolean) };
      },
      steps: ['Note the date you received it and keep the envelope.', 'Collect every document about the matter (agreement, receipts, messages).', 'Send a written reply before the deadline, ideally through a lawyer.', 'If you cannot afford a lawyer, call free legal aid on 15100.'],
      portals: ['legalaid', 'ecourts'] },

    { id: 'court', noun: 'a court paper', family: 'court', label: 'Court summons / order',
      sig: [/in\s+the\s+court\s+of|before\s+the\s+[^\n]{0,40}court|high\s+court|tribunal|summons/i, /plaintiff|defendant|petitioner|respondent|accused|complainant|o\.?\s?s\.?\s*no|case\s*no|cnr/i], need: 2,
      what: 'This is a court paper. A summons tells you a case has been filed and when to appear. An order or judgment is the court\'s decision. Missing a court date can lead to a decision without you.',
      read(t) {
        const F = [
          grab(t, /in\s+the\s+court\s+of\s+(?:the\s+)?([^\n]{5,90})/i, 'Court') || grab(t, /before\s+the\s+([^\n]{0,60}court[^\n]{0,40})/i, 'Court'),
          grab(t, /\b((?:O\.?\s?S|O\.?\s?A|M\.?\s?C|C\.?\s?C|W\.?\s?P|R\.?\s?F\.?\s?A|R\.?\s?A|M\.?\s?V\.?\s?C|Crl\.?\s*(?:P|M\.?\s?C)|Ex\.?\s?P|C\.?\s?S|Misc\.?)\s*\.?\s*(?:No\.?)?\s*\d+\s*\/\s*\d{2,4})/i, 'Case number'),
          grab(t, /\bcnr\s*(?:no\.?|number)?\s*[:.\-]?\s*([A-Z]{4}\d{6,}\d*)/i, 'CNR number'),
          grab(t, new RegExp('(' + NAMEISH + ')\\s*\\.{0,}\\s*(?:\\.\\.\\.|…|-|–)?\\s*(?:plaintiff|petitioner|complainant|applicant)s?\\b', 'i'), 'Filed by'),
          grab(t, new RegExp('(' + NAMEISH + ')\\s*\\.{0,}\\s*(?:\\.\\.\\.|…|-|–)?\\s*(?:defendant|respondent|accused|opponent)s?\\b', 'i'), 'Against'),
          grab(t, new RegExp('(?:next\\s+date(?:\\s+of\\s+hearing)?|appear[^.]{0,60}?\\bon|hearing\\s+on|posted\\s+(?:to|on)|fixed\\s+(?:for|on))\\s*[:.\\-]?\\s*(?:the\\s+)?(' + DATE_RE.source + ')', 'i'), 'Next court date', v => dateIn(v) || v)
        ];
        const fl = [];
        const hd = F.find(f => f && f.k === 'Next court date');
        fl.push({ level: 'high', title: hd ? `Be in court on ${hd.v}` : 'Note the court date', text: 'Appear yourself or through a lawyer. If nobody appears, the court can decide without hearing you (ex parte).', at: hd ? hd.at : null, len: hd ? hd.len : 0 });
        fl.push(flag(t, /written\s+statement/i, 'high', 'You must file a written reply', 'In a civil case the defendant usually has 30 days to file a written statement, extendable only up to 90 days.', 'Code of Civil Procedure, Order VIII Rule 1'));
        fl.push(flag(t, /injunction|status\s+quo|stay(?:ed)?\b|restrain/i, 'high', 'There is a stay or injunction', 'The court has ordered someone not to do something (for example, not to sell or build). Breaking it is contempt of court.'));
        return { fields: F.filter(Boolean), flags: fl.filter(Boolean) };
      },
      steps: ['Check the case on eCourts using the case or CNR number.', 'Meet a lawyer well before the court date with all your papers.', 'If you cannot afford a lawyer, call free legal aid on 15100.'],
      portals: ['ecourts', 'legalaid'] }
  ];

  const CONTRACT_INFO = {
    rental: { family: 'contract', portals: ['kaveri', 'eaasthi'], steps: ['Get the changes you need written into the agreement before signing.', 'Use e-stamp paper of the right value; register it if it is longer than one year.', 'Keep a signed copy and proof of every payment.'] },
    loan: { family: 'contract', portals: ['legalaid'], steps: ['Ask the lender for the Key Fact Statement with the yearly rate (APR).', 'Check the lender is RBI-registered.', 'Keep copies of everything you sign.'] },
    job: { family: 'contract', portals: [], steps: ['Ask for changes to the bond, notice and non-compete before you accept.', 'Keep the signed offer and appointment letter.'] },
    app: { family: 'contract', portals: [], steps: ['Turn off app permissions you do not need.', 'Use the grievance officer contact if something goes wrong.'] }
  };

  // Which kind of document is this? Strong signatures first; contracts are the fallback.
  function identifyDoc(text, dt) {
    const head = text.slice(0, 600);
    let best = null;
    RECORDS.forEach(r => {
      const hits = r.sig.filter(re => re.test(text)).length;
      if (hits < r.need) return;
      const title = r.sig[0].test(head) ? 2 : 0;
      const strong = r.id === 'ec' && /encumbrance\s+certificate/i.test(head) ? 3 : 0;
      const score = hits + title + strong;
      if (!best || score > best.score) best = { r, score };
    });
    // a rental or sale agreement that merely mentions a survey number should stay a contract
    if (best && best.r.family === 'land' && best.score < 4 && dt && dt.type === 'rental' && /\b(?:tenant|lessee|licensee|rent)\b/i.test(head)) best = null;
    if (best && best.r.id === 'partition' && !/partition\s+deed|deed\s+of\s+partition/i.test(head)) best = best.score >= 4 ? best : null;
    return best ? best.r : null;
  }
  function kannadaGeneral(t) {
    const F = [];
    const sv = grab(t, /survey\s*(?:no|number)\.?\s*[:.\-]?\s*([0-9]+[A-Za-z]?(?:\/[0-9A-Za-z*]+)?)/i, 'Survey number'); if (sv) F.push(sv);
    grabAll(t, /((?:rs\.?|₹)\s*[\d,]{3,}(?:\.\d+)?)/gi, 4).forEach((x, i) => F.push({ k: i ? 'Amount ' + (i + 1) : 'Amount', v: x.v, at: x.at, len: x.len }));
    grabAll(t, new RegExp(DATE_RE.source, 'gi'), 4).forEach((x, i) => { const d = parseDate(x.v); F.push({ k: i ? 'Date ' + (i + 1) : 'Date', v: d ? fmtDate(d) : x.v, at: x.at, len: x.len }); });
    return { id: 'kannada', noun: 'a document in Kannada', family: 'general', label: 'Document in Kannada',
      what: 'This document is mostly in Kannada. FinePrint reads Kannada land records (RTC, EC, Khata, mutation) in full. For other Kannada documents it shows the key facts it can find: survey numbers, amounts and dates.',
      fields: F, flags: [{ level: 'info', title: 'Clause-by-clause advice is in English only for now', text: 'For a full review of a Kannada agreement, ask for the English copy, or translate the text and paste it here.', at: null }],
      steps: ['Check every name, survey number and amount against your own documents.', 'For a big decision, ask a lawyer who reads Kannada to go through it with you.'], portals: ['bhoomi', 'kaveri', 'legalaid'] };
  }
  function readRecord(text, A) {
    const N = knNorm(text), t = N.t;
    const back = x => { if (x && x.at != null && N.map) { const a = N.map[x.at], b = N.map[Math.min(x.at + (x.len || 1), N.map.length - 1)]; x.at = a; x.len = Math.max(1, b - a); } return x; };
    let r = identifyDoc(t, A.docType), out, info;
    if (!r && knShare(text) > 0.35) info = kannadaGeneral(t);
    if (!r && !info) { const c = CONTRACT_INFO[A.docType.type] || CONTRACT_INFO.rental; return { id: A.docType.type, family: 'contract', label: A.docType.label, fields: [], flags: [], steps: c.steps, portals: c.portals.map(id => ({ id, ...PORTALS[id] })) }; }
    if (info) { out = info; r = info; } else out = r.read(t);
    out.fields.forEach(f => { back(f); f.v = withRoman(f.v); });
    out.flags.forEach(back);
    return { id: r.id, noun: r.noun, family: r.family, label: r.label, what: r.what, fields: out.fields, flags: out.flags, steps: r.steps, portals: r.portals.map(id => ({ id, ...PORTALS[id] })), kannada: knShare(text) > 0.2 };
  }
  // one plain sentence or two, with real names and the key facts
  function recordOverview(A) {
    const r = A.record; if (r.family === 'contract') return null;
    const f = k => (r.fields.find(x => x.k === k) || {}).v;
    const P = A.parties.parties, by = side => P.filter(p => p.side === side).map(p => `${p.name} (${p.roleLabel.toLowerCase()})`);
    const s = [`This looks like ${r.noun || 'a ' + r.label.toLowerCase()}.`];
    if (r.id === 'saledeed' && P.length) s.push(`${by('them').join(' and ') || 'The seller'} sell${by('them').length > 1 ? '' : 's'} the property to ${by('you').join(' and ') || 'the buyer'}${f('Price (consideration)') ? ' for ' + f('Price (consideration)') : ''}.`);
    else if (P.length && !['notice', 'court', 'poa', 'will'].includes(r.id)) s.push(`It names ${P.map(p => `${p.name} (${p.roleLabel.toLowerCase()})`).join(', ')}.`);
    const loc = [f('Survey number') && 'survey number ' + f('Survey number'), f('Village'), f('Taluk') && f('Taluk') + ' taluk', f('District') && f('District') + ' district'].filter(Boolean);
    if (loc.length) s.push(`It is about ${loc.join(', ')}.`);
    if (f('Total extent')) s.push(`The total area is ${f('Total extent')}.`);
    if (r.id === 'khata' && f('Owner')) s.push(`It is in the name of ${f('Owner')}${f('Area') ? ', for ' + f('Area') : ''}.`);
    if (r.id === 'poa' && f('Attorney (agent)')) s.push(`${f('Owner giving the power (principal)') || 'The owner'} gives ${f('Attorney (agent)')} the power to act for them${f('Powers given') ? ': ' + f('Powers given') : ''}.`);
    if (r.id === 'will' && f('People who receive property')) s.push(`${f('Person making the will') || 'The person'} leaves property to ${f('People who receive property')}.`);
    if (r.id === 'notice' && f('Sent on behalf of')) s.push(`It is sent for ${f('Sent on behalf of')}${f('Sent to') ? ' to ' + f('Sent to') : ''}.`);
    if (r.id === 'court' && f('Case number')) s.push(`Case ${f('Case number')}${f('Court') ? ' in ' + f('Court').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : ''}${f('Filed by') ? ', filed by ' + f('Filed by') : ''}${f('Against') ? ' against ' + f('Against') : ''}.`);
    if (r.id === 'mutation' && f('Status')) s.push(`The change of owner (${(f('Reason for change') || 'reason not clear').toLowerCase()}) is ${f('Status').toLowerCase()}.`);
    const own = r.fields.find(x => /^Owners?\b/.test(x.k)); if (own && r.id === 'rtc') s.push(`The record shows ${own.v} as ${/\(/.test(own.k) ? 'owners' : 'owner'}.`);
    if (f('Period searched')) s.push(`It covers ${f('Period searched')}. Transactions: ${f('Transactions found')}.`);
    if (f('Next court date')) s.push(`The next court date is ${f('Next court date')}.`);
    if (f('Time given')) s.push(`It gives ${f('Time given')} to respond${f('Amount demanded') ? ' and demands ' + f('Amount demanded') : ''}.`);
    const high = r.flags.filter(x => x.level === 'high').length;
    s.push(high ? `FinePrint found ${high} serious point${high > 1 ? 's' : ''} to check.` : 'FinePrint found nothing serious, but check the points below.');
    return s.join(' ');
  }
  /* ---------------- 17. Land check: litigation + all papers together ---------------- */
  // Reads every paper about one piece of land together. Finds court cases, stays, attachments,
  // acquisition, government claims and revenue-court disputes (English and Kannada), checks that the
  // papers agree with each other (survey number, owners, seller), and gives one plain verdict.
  // Everything it reports points to the exact words in the uploaded papers.
  const CASE_TYPES = String.raw`O\.?\s?S|O\.?\s?A|R\.?\s?S\.?\s?A|R\.?\s?F\.?\s?A|M\.?\s?F\.?\s?A|F\.?\s?D\.?\s?P|R\.?\s?A|E\.?\s?P|Ex\.?\s?P|Ex\.?\s?No|Misc\.?(?:\s*Petition)?|M\.?\s?A|W\.?\s?P(?:\s*\(\s*C\s*\))?|W\.?\s?A|C\.?\s?R\.?\s?P|R\.?\s?P|S\.?\s?A|P\.?\s?C\.?\s?R|C\.?\s?C|Crl\.?\s*(?:R\.?\s?P|M\.?\s?C|P|A)|L\.?\s?A\.?\s?C|R\.?\s?R\.?\s?T(?:\s*\(\s*[A-Za-z]{2,8}\s*\))?(?:\s*(?:CR|SR|Appeal))?|R\.?\s?T\.?\s?S(?:\s*\(\s*A(?:ppeal)?\s*\))?|LRF|LRM|LRY|PTCL|KLR|H\.?\s?R\.?\s?C|C\.?\s?M\.?\s?P|I\.?\s?A|M\.?\s?V\.?\s?C|O\.?\s?P|Case|Suit|Appeal|Petition`;
  const CASE_RE = new RegExp(String.raw`\b(` + CASE_TYPES + String.raw`)\s*[.\/]{0,2}\s*(?:No\.?s?|Number)?\s*[:.\/]?\s*(\d{1,6}(?:\s*-\s*[A-Z]{1,4})?)\s*(?:\/|of|OF)\s*((?:19|20)\d{2}(?:\s*-\s*\d{2,4})?)\b`, 'gi');
  const COURT_RE = /(?:hon'?ble\s+)?(?:high\s+court\s+of\s+karnataka(?:\s+at\s+\w+)?|high\s+court|supreme\s+court(?:\s+of\s+india)?|(?:(?:principal|prl\.?|addl\.?|additional|[ivx]+\s+addl\.?)\s+)?(?:senior\s+|junior\s+)?civil\s+judge(?:\s*\((?:sr|jr)\.?\s*dn\.?\))?(?:\s+(?:and|&)\s+jmfc)?(?:\s*,?\s+at\s+[a-z]+)?|(?:principal\s+)?(?:city\s+civil|district)\s+(?:and\s+sessions\s+)?(?:judge|court)(?:\s*,?\s+(?:at\s+)?[a-z]+)?|jmfc(?:\s*,?\s+[a-z]+)?|karnataka\s+appellate\s+tribunal|land\s+tribunal(?:\s*,?\s+[a-z]+)?|debts?\s+recovery\s+tribunal(?:[-\s]+[ivx\d]+)?(?:\s*,?\s+[a-z]+)?|(?:court\s+of\s+the\s+)?(?:special\s+)?(?:tahsildar|assistant\s+commissioner|deputy\s+commissioner)(?:\s*,\s*[a-z]+(?:\s+(?:sub[-\s]?division|taluk|district))?|\s+[a-z]+\s+(?:sub[-\s]?division|taluk|district))?|lok\s+adalat)/i;
  const CLOSED_RE = /\b(?:final\s+decree(?!\s+proceedings?)|decree\s+dated|as\s+per\s+(?:the\s+)?(?:final\s+)?decree|disposed(?:\s+of)?|dismissed|withdrawn|decreed|compromised|settled|closed|abated|allowed|rejected|denotified|de-?notified|dropped|lapsed|quashed|set\s+aside|vacated|lifted|released|discharged|ended)\b/gi;
  const PENDING_RE = /\b(?:pending|sub[\s-]?judice|next\s+date|posted\s+(?:to|for|on)|adjourned|interim|for\s+hearing|under\s+(?:enquiry|inquiry|consideration|adjudication)|in\s+force|in\s+operation|continues?\s+to|is\s+filed|has\s+been\s+filed|have\s+filed|filed\s+(?:a|an|the|before)|issued\s+notice|is\s+(?:being\s+)?heard|stay\s+(?:is\s+)?granted|granted\s+(?:a\s+)?stay)\b/gi;
  // a phrase that says there is NO case ("not subject to any litigation", "Court cases: Nil")
  const NEG_BEFORE = /\b(?:no|not|nor|never|neither|free\s+(?:from|of)|without|any|none\s+of)\b[^.\n]{0,45}$/i;
  const NEG_LIST = /\b(?:free\s+(?:from|of)|not\s+(?:subject|involved|a\s+party|aware|affected|the\s+subject)|no\s+(?:\w+\s+){0,3}(?:pending|exists?|filed)|there\s+(?:is|are|was|were)\s+no|nor|neither|without\s+any|clear\s+of)\b/i;
  const NEG_AFTER = /^[^.\n]{0,6}(?::|-|–)?\s*(?:nil|none|no\b|not\s+(?:found|applicable)|n\.?a\.?\b|-+\s*$)/i;

  // kind: what kind of trouble; block: true = do not buy while it lasts
  const LIT_KINDS = [
    { k: 'injunction', re: /\b(?:(?:temporary|permanent|interim|ad[\s-]?interim)\s+)?injunction|status\s*quo|stay\s+order|order\s+of\s+stay|\b(?:interim\s+)?stay\s+(?:is\s+|was\s+|has\s+been\s+)?(?:granted|operating|in\s+force|on\s+(?:the\s+)?(?:sale|alienation|registration|construction))|\bstayed\b|restrain(?:ed|ing)\s+(?:the\s+)?(?:defendants?|respondents?|owners?|vendors?|from)/i,
      t: 'A court has stopped dealings on this land', p: 'A court order (stay, injunction or status quo) says the land must not be sold, changed or built on until the case ends. Buying while it lasts can make your purchase useless and can be contempt of court.', law: 'Code of Civil Procedure, 1908, Order 39', block: true },
    { k: 'attachment', re: /\battach(?:ment)\b(?!\s+(?:of\s+)?(?:photo|copy|xerox|sheet|list|herewith))|\b(?:property|land|schedule)\s+(?:is|was|has\s+been|stands)\s+attached\b|\battached\s+(?:by|under)\s+(?:the\s+)?(?:court|order|tahsildar|bank|income\s+tax)|order\s*(?:38|xxxviii)\s*rule\s*5|order\s*(?:21|xxi)\s*rule\s*54|\bjapti\b/i,
      t: 'The land is attached by a court or an authority', p: 'An attachment means the land is held as security for a claim. A sale made after attachment does not hold against that claim, so the buyer can lose the land.', law: 'Code of Civil Procedure, 1908, Sec. 64', block: true },
    { k: 'lis_pendens', re: /lis\s+pendens|section\s*52\s+of\s+the\s+transfer\s+of\s+property/i,
      t: 'A case on this land is pending (lis pendens)', p: 'Anyone who buys land while a case about it is pending is bound by the result of that case, even if they did not know.', law: 'Transfer of Property Act, 1882, Sec. 52', block: true },
    { k: 'acquisition', re: /\b(?:land\s+)?acquisition\b(?!\s+(?:by|through)\s+(?:purchase|sale|inheritance))|acquir(?:ed|e|ing)\s+(?:by|for)\s+(?:the\s+)?(?:government|state|kiadb|bda|bmrda|bmrcl|nhai|kiadb|ksiidc|kptcl|railways?)|preliminary\s+notification|final\s+notification|\bkiadb\b|\bnhai\b|\bbmrcl\b|section\s*(?:4\s*\(\s*1\s*\)|6\s*\(\s*1\s*\)|28\s*\(\s*[14]\s*\))/i,
      t: 'The government has notified this land for acquisition', p: 'Once land is notified for acquisition (for roads, industry, metro or a layout), the owner cannot sell it freely and the buyer will only get compensation, not the land.', law: 'Right to Fair Compensation in Land Acquisition Act, 2013, Sec. 11; Karnataka Industrial Areas Development Act, 1966, Sec. 28', block: true },
    { k: 'ptcl', re: /\bptcl\b|prohibition\s+of\s+transfer\s+of\s+certain\s+lands|\bgranted\s+land|\bland\s+(?:was\s+)?granted\s+(?:to|under)|darkhast|saguvali\s+chit|land\s+grant\s+rules|\bform\s*(?:no\.?\s*)?(?:53|57)\b|depressed\s+class(?:es)?\s+(?:land|grant)/i,
      t: 'This may be granted (PTCL) land', p: 'Land the government granted to SC/ST families cannot be sold without government permission. A sale without it is void and the land can be taken back, even years later.', law: 'Karnataka SC and ST (Prohibition of Transfer of Certain Lands) Act, 1978, Sec. 4 and 5', block: true },
    { k: 'govt', re: /\bgovernment\s+land\b|\bgovt\.?\s+land\b|\bsarkari\b|\bgomala\b|\bgomal\b|\bgairan\b|\bb[\s-]?kharab\b|\bkere\s+(?:land|angala|bed)\b|\btank\s+bed\b|\b(?:reserved\s+)?forest\s+land\b|\binam\s+land\b|\binam\b|\bmuzrai\b|\bwakf\b/i,
      t: 'Government or public land words found', p: 'Words like gomala, B-kharab, tank bed, forest or inam mean the land may belong to the government or be meant for public use. Such land cannot be bought from a private person.', law: 'Karnataka Land Revenue Act, 1964, Sec. 67 and 192A', block: true },
    { k: 'bank', re: /\bsarfaesi\b|securiti[sz]ation\s+and\s+reconstruction|section\s*13\s*\(\s*[24]\s*\)|debts?\s+recovery\s+tribunal|\bdrt\b|recovery\s+certificate|(?:e-?\s?)?auction\s+(?:sale|notice)|symbolic\s+possession|possession\s+notice/i,
      t: 'A bank or lender is recovering a loan through this land', p: 'The lender can take possession and auction the land. Buying now means the bank\'s claim comes first.', law: 'SARFAESI Act, 2002, Sec. 13', block: true },
    { k: 'mutation', re: /\b(?:r\.?\s?r\.?\s?t|r\.?\s?t\.?\s?s)\b(?:\s*\(\s*(?:dis|appeal|a)\s*\))?|disputed\s+(?:mutation|case|entry|khata)|mutation[^.\n]{0,60}(?:objection|objected|disputed|takrar|kept\s+pending|stayed)|\btakrar\b|objection\s+(?:was\s+)?(?:filed|raised|received)|revenue\s+court|section\s*(?:129|136)\s*(?:\(\s*\d\s*\))?\s+of\s+(?:the\s+)?(?:karnataka\s+)?land\s+revenue/i,
      t: 'There is a dispute about the owner\'s name (revenue court)', p: 'Someone has objected to the change of owner in the land record, or a case is before the Tahsildar, Assistant Commissioner or Deputy Commissioner. Until it is decided, the RTC owner name is not final.', law: 'Karnataka Land Revenue Act, 1964, Sec. 129 and 136', block: true },
    { k: 'tenancy', re: /land\s+tribunal|occupancy\s+rights?|form\s*(?:no\.?\s*)?7\b|section\s*48\s*-?\s*a\b|\blr[fmy]\b/i,
      t: 'A tenant may have claimed this land', p: 'A claim for occupancy rights before the Land Tribunal means a tenant or cultivator says the land should go to them.', law: 'Karnataka Land Reforms Act, 1961, Sec. 45 and 48A', block: true },
    { k: 'partition', re: /\bpartition\s+suit|\(\s*partition\s*\)|partition\s+(?:case|o\.?\s?s\.?)|suit\s+for\s+(?:the\s+)?partition|final\s+decree\s+proceedings?|\bf\.?\s?d\.?\s?p\b|separate\s+possession/i,
      t: 'Family members have asked a court to divide this land', p: 'In a partition case each heir claims a share. Until the court decides, no one person can sell the whole land.', law: 'Hindu Succession Act, 1956; Code of Civil Procedure, Order 20 Rule 18', block: true },
    { k: 'agreement', re: /specific\s+performance|suit[^.\n]{0,60}agreement\s+(?:of|for|to)\s+sale|agreement\s+(?:of|for|to)\s+sale[^.\n]{0,80}(?:suit|case|court|plaintiff)/i,
      t: 'Someone says the owner agreed to sell to them', p: 'A suit for specific performance means another person claims an earlier agreement to buy this land. If they win, they get the land, not you.', law: 'Specific Relief Act, 1963, Sec. 10 and 19', block: true },
    { k: 'title', re: /declaration\s+(?:of\s+)?(?:title|ownership)|suit\s+for\s+declaration|cancellation\s+of\s+(?:the\s+)?(?:registered\s+)?(?:sale|gift|partition|settlement)?\s*deed|(?:declare|declared|declaring)[^.\n]{0,40}(?:null\s+and\s+void|void|not\s+binding)/i,
      t: 'Someone is challenging who owns this land', p: 'A suit for declaration or cancellation of a deed means someone says the seller is not the true owner, or an earlier deed was wrong.', law: 'Specific Relief Act, 1963, Sec. 31 and 34', block: true },
    { k: 'criminal', re: /\bf\.?i\.?r\.?\b|first\s+information\s+report|police\s+(?:complaint|case)|cheating\s+case|forg(?:ery|ed)\s+(?:document|deed|signature)|criminal\s+case|\bcrime\s+no\b/i,
      t: 'A police case is linked to this land', p: 'A police complaint about fraud or forgery around the land is a serious warning sign about the papers.', law: null, block: false },
    { k: 'caveat', re: /\bcaveat\b/i,
      t: 'Someone has filed a caveat', p: 'A caveat means a person expects a case about this land and wants to be heard first. Find out who and why.', law: 'Code of Civil Procedure, 1908, Sec. 148A', block: false },
    { k: 'case', re: /\bcivil\s+suit|\bcourt\s+case|\blitigation\b|\bpending\s+before\b|\bfiled\s+(?:a\s+)?(?:suit|case|petition|appeal)\b|\bin\s+the\s+court\s+of\b|\bbefore\s+the\s+hon'?ble\b|\blegal\s+proceedings?\b|\bdisputes?\b|\bdisputed\b|\bwrit\s+petition\b|\bcourt\s+order\b|\bdecree\b/i,
      t: 'A court case or dispute is mentioned', p: 'The papers mention a case or dispute about the land. Find the case, read the latest order and confirm it is over before any deal.', law: null, block: true }
  ];

  // sentence-ish boundaries: blank lines, a new "Label:" line, or a full stop that is not an abbreviation (O.S. No., Sy. No., Sri.)
  const BOUND = /\n\s*\n|\n(?=\s*[A-Z][A-Za-z ()\/.]{1,32}:)|(?<!\b(?:[A-Z]|No|Nos|Sy|Sri|Smt|Shri|Dr|Mr|Mrs|Ms|vs|Rs|St|Jr|Sr|Dn|Addl|Prl|Hon|ble|Dt|Ltd|Pvt|Co|Govt|Dept|Ref|Sec|Art|Vol|dt|Sl|Spl|Asst|Dy|Ex|Misc|Crl|Ors|Anr)|\d)\.\s+(?=[A-Z(\d])/g;
  const DOTTED = new Set(['OS', 'OA', 'RSA', 'RFA', 'MFA', 'FDP', 'RA', 'EP', 'MA', 'WP', 'WA', 'CRP', 'RP', 'SA', 'PCR', 'CC', 'LAC', 'HRC', 'CMP', 'IA', 'MVC', 'OP']);
  function caseType(x) { const u = x.toUpperCase().replace(/\s+/g, ''), bare = u.replace(/\./g, ''); if (DOTTED.has(bare)) return bare.split('').join('.') + '.'; return u.replace(/^R\.?R\.?T/, 'RRT').replace(/^R\.?T\.?S/, 'RTS'); }
  function segAround(t, at, len) {
    let a = Math.max(0, at - 300), b = Math.min(t.length, at + len + 340), m;
    BOUND.lastIndex = a; while ((m = BOUND.exec(t)) && m.index < at) a = m.index + m[0].length;
    BOUND.lastIndex = at + len; m = BOUND.exec(t); if (m && m.index < b) b = m.index + 1;
    return { a, b, s: t.slice(a, b) };
  }
  function statusIn(s) {
    let last = null, m;
    for (const [re, v] of [[CLOSED_RE, 'closed'], [PENDING_RE, 'pending']]) { re.lastIndex = 0; while ((m = re.exec(s))) if (!last || m.index >= last.i) last = { i: m.index, v, w: m[0] }; }
    return last;
  }
  // find all litigation signals in one text (already normalised to English by knNorm)
  function findLitigation(t, opts = {}) {
    const out = [], assurances = [];
    const push = (it) => {
      const same = out.find(o => (it.caseNo && o.caseNo === it.caseNo) || (Math.abs(o.at - it.at) < 160 && (o.k === it.k || o.k === 'case' || it.k === 'case') && !(o.caseNo && it.caseNo && o.caseNo !== it.caseNo)) || (o.k === it.k && !o.caseNo && !it.caseNo && it.k !== 'case'));
      if (!same) { out.push(it); return; }
      // keep the more specific kind and any details either one found
      const rank = k => LIT_KINDS.findIndex(x => x.k === k);
      if (it.k !== 'case' && (same.k === 'case' || rank(it.k) < rank(same.k))) Object.assign(same, { k: it.k, t: it.t, p: it.p, law: it.law, block: it.block });
      same.caseNo = same.caseNo || it.caseNo; same.court = same.court || it.court;
      if (!same.status || same.status === 'unknown') { same.status = it.status; same.statusWord = it.statusWord; }
    };
    const make = (K, at, len) => {
      const g = segAround(t, at, len), seg = g.s;
      const CR = new RegExp(CASE_RE.source, 'gi'); let cm, best = null; while ((cm = CR.exec(seg))) { if (!/^(?:case|suit|appeal|petition)$/i.test(cm[1]) || !best) best = cm; }
      const cn = best ? `${caseType(best[1])} ${best[2].replace(/\s+/g, '')}/${best[3].replace(/\s+/g, '')}` : null;
      const nx = t.slice(g.b, g.b + 140).split(/\n\s*\n/)[0], ct = seg.match(COURT_RE), st = statusIn(seg) || statusIn(nx);
      return { k: K.k, t: K.t, p: K.p, law: K.law, block: K.block, at, len, caseNo: cn, court: ct ? ct[0].replace(/^hon'?ble\s+/i, '').replace(/\s+/g, ' ').trim() : null,
        status: st ? st.v : 'unknown', statusWord: st ? st.w : null, quote: seg.replace(/\s+/g, ' ').trim().slice(0, 300) };
    };
    for (const K of (opts.casesOnly ? [] : LIT_KINDS)) {
      const re = new RegExp(K.re.source, 'gi'); let m;
      while ((m = re.exec(t))) {
        if (m[0].length === 0) { re.lastIndex++; continue; }
        const before = t.slice(Math.max(0, m.index - 170), m.index), after = t.slice(m.index + m[0].length, m.index + m[0].length + 24);
        // "Government of Karnataka" is a letterhead, not government land
        if (K.k === 'govt' && /\bgovernment\b/i.test(m[0]) && /^\s*of\b/i.test(after)) continue;
        // "any dispute shall be referred to arbitration / courts at Mysuru" is a promise about the future, not a case
        if (K.k === 'case' && /\b(?:any|all|in\s+case\s+of|if\s+(?:any|there\s+is)|arising|shall\s+be\s+(?:referred|subject|settled|resolved)|jurisdiction|arbitrat\w*|resolve)\b/i.test(segAround(t, m.index, m[0].length).s) && !new RegExp(CASE_RE.source, 'i').test(segAround(t, m.index, m[0].length).s)) continue;
        if (K.k === 'case' && /\bdecree\b/i.test(m[0]) && /\b(?:partition|by\s+virtue|under\s+(?:a|the))\b/i.test(before) && !/\bsuit\b/i.test(before)) continue;
        const clause = before.replace(/\s*\n\s*(?=[a-z(])/g, ' ').split(/[.;]\s|\n\s*\n|\n(?=\s*[A-Z0-9])|\bbut\b|\bhowever\b|\bexcept\b/i).pop(); // a line wrap inside a sentence is not a break
        if (NEG_LIST.test(clause) || NEG_BEFORE.test(clause.slice(-60)) || NEG_AFTER.test(after)) { assurances.push({ at: m.index, len: m[0].length, quote: segAround(t, m.index, m[0].length).s.replace(/\s+/g, ' ').trim().slice(0, 200) }); continue; }
        push(make(K, m.index, m[0].length));
      }
    }
    // a bare case number with no other words around it is still a case
    CASE_RE.lastIndex = 0; let cm;
    while ((cm = CASE_RE.exec(t))) { if (!opts.casesOnly && /^(?:case|suit|appeal|petition)$/i.test(cm[1]) && !/\b(?:court|suit|case|filed|pending)\b/i.test(t.slice(Math.max(0, cm.index - 80), cm.index))) continue; const kk = /^(?:r\.?\s?r\.?\s?t|r\.?\s?t\.?\s?s)/i.test(cm[1]) ? 'mutation' : 'case'; push(make(LIT_KINDS.find(x => x.k === kk), cm.index, cm[0].length)); }
    // one case number in the whole paper: every mention without its own number belongs to it
    const nums = [...new Set(out.map(o => o.caseNo).filter(Boolean))];
    if (nums.length === 1) out.forEach(o => { if (!o.caseNo) o.caseNo = nums[0]; });
    const rank = k => LIT_KINDS.findIndex(x => x.k === k);
    for (let i = out.length - 1; i >= 0; i--) { const o = out[i], j = out.findIndex((p, jj) => jj < i && p.caseNo && p.caseNo === o.caseNo); if (j < 0) continue;
      const p = out[j]; if (o.k !== 'case' && (p.k === 'case' || rank(o.k) < rank(p.k))) Object.assign(p, { k: o.k, t: o.t, p: o.p, law: o.law, block: o.block, at: o.at, len: o.len });
      if (p.status === 'unknown' || (o.status !== 'unknown' && o.at > p.at)) { p.status = o.status; p.statusWord = o.statusWord; } p.court = p.court || o.court; out.splice(i, 1); }
    // a closed acquisition, attachment or case is a warning, not a stop sign; granted/government land never "closes"
    out.forEach(o => {
      if (o.k === 'ptcl' && /permission[^.\n]{0,80}(?:granted|obtained|accorded)|section\s*4\s*\(\s*2\s*\)/i.test(o.quote)) { o.block = false; o.status = 'closed'; o.statusWord = 'permission'; }
      if (o.k === 'govt' || o.k === 'ptcl') { if (o.status !== 'closed' || o.statusWord !== 'permission') o.status = 'n/a'; }
      else if (o.status === 'closed') o.block = false;
      o.level = o.block ? 'high' : 'warn';
    });
    return { items: out.sort((a, b) => a.at - b.at), assurances };
  }

  /* --- comparing papers --- */
  const TITLES = /^(?:mr|mrs|ms|miss|smt|sri|shri|shrimathi|srimathi|dr|kum|kumari|late|thiru|m\/s)\.?$/i;
  function nameTokens(n) {
    const roman = (String(n).match(/\(([^)]+)\)/) || [])[1];
    return (roman || String(n)).toLowerCase().replace(/[^a-z\s.]/g, ' ').split(/[\s.]+/).filter(w => w && !TITLES.test(w) && w.length > 1);
  }
  // Indian names are spelt many ways in English (Ramaiah / Ramayya, Lakshmamma / Laxmamma, Shivanna / Sivanna)
  const nameKey = w => w.replace(/([bcdgjkpst])h/g, '$1').replace(/ks/g, 'x').replace(/sh/g, 's').replace(/w/g, 'v').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/y/g, 'i').replace(/h$/, '').replace(/(.)\1+/g, '$1');
  function sameName(a, b) {
    const A = nameTokens(a).map(nameKey), B = nameTokens(b).map(nameKey); if (!A.length || !B.length) return false;
    const eq = (x, y) => x === y || (x.length >= 5 && y.length >= 5 && (x.startsWith(y.slice(0, 5)) && y.startsWith(x.slice(0, 5))));
    const hit = A.filter(x => x.length >= 3 && B.some(y => eq(x, y))).length;
    return hit >= Math.min(2, Math.min(A.filter(x => x.length >= 3).length, B.filter(x => x.length >= 3).length)) && hit > 0;
  }
  const splitNames = v => String(v || '').split(/\s*,\s*|\s+and\s+/i).map(s => s.trim()).filter(s => nameTokens(s).length);
  function surveyKey(v) { const m = String(v || '').replace(/\s+/g, '').match(/^(\d+[A-Za-z]?)(?:[\/\-*](\w+))?/); return m ? { base: m[1].toLowerCase(), hissa: m[2] ? m[2].toLowerCase() : null, raw: v } : null; }
  function extentGuntas(v) { const s = String(v || '').toLowerCase(); const a = s.match(/(\d+(?:\.\d+)?)\s*(?:acres?|a\b|ಎಕರೆ)/), g = s.match(/(\d+(?:\.\d+)?)\s*(?:guntas?|g\b|ಗುಂಟೆ)/); if (!a && !g) return null; return (a ? +a[1] * 40 : 0) + (g ? +g[1] : 0); }

  const SELLER_ROLES = /^(?:vendor|seller|donor|executant|owner|first\s+party|transferor|lessor|licensor)s?$/i, BUYER_ROLES = /^(?:vendee|purchaser|buyer|donee|transferee|second\s+party|claimant)s?$/i;
  // docs: [{ name, text, A }] where A = analyse(text) result (A.record from readRecord)
  function landCheck(docs, extra = {}) {
    const D = docs.map((d, i) => {
      const N = knNorm(d.text), lit = d.search ? (NONE_RE.test(N.t) ? { items: [], assurances: [] } : findLitigation(N.t, { casesOnly: true })) : findLitigation(N.t), back = x => { if (x && x.at != null && N.map) { const a = N.map[x.at], b = N.map[Math.min(x.at + (x.len || 1), N.map.length - 1)]; x.at = a; x.len = Math.max(1, b - a); } return x; };
      lit.items.forEach(it => { back(it); it.doc = i; }); lit.assurances.forEach(x => { back(x); x.doc = i; });
      const R = d.A && d.A.record ? d.A.record : readRecord(d.text, { docType: { type: 'rental' } });
      const f = k => { const x = (R.fields || []).find(y => y.k === k || (k === 'Owner' && /^Owners?\b/.test(y.k))); return x ? { ...x, doc: i } : null; };
      return { i, name: d.name, text: d.text, R, lit, f, parties: (d.A && d.A.parties && d.A.parties.parties) || [], search: !!d.search, searchSite: d.site || null };
    });
    const papers = D.filter(d => !d.search);
    const issues = [], litigation = [], add = x => issues.push(x);

    // 1. litigation from every paper (court papers count as litigation by themselves)
    D.forEach(d => d.lit.items.forEach(it => litigation.push({ ...it, source: d.search ? 'search' : 'paper', site: d.searchSite })));
    (extra.aiItems || []).forEach(x => litigation.push({ ...x, source: 'claude' }));
    papers.filter(d => d.R.id === 'court').forEach(d => {
      if (!litigation.some(x => x.doc === d.i)) {
        const cn = d.f('Case number'), ct = d.f('Court');
        litigation.push({ k: 'case', t: 'You uploaded a court paper about this land', p: 'A case has been filed. Read the latest order and check whether it is still pending before any deal.', law: null, block: true, level: 'high', at: cn ? cn.at : 0, len: cn ? cn.len : 1, doc: d.i, caseNo: cn ? cn.v : null, court: ct ? ct.v : null, status: 'unknown', source: 'paper' });
      }
    });
    // the same case seen in two papers is one case
    const lits = []; litigation.forEach(x => { const s = x.caseNo && lits.find(y => y.caseNo && y.caseNo.replace(/\s/g, '') === x.caseNo.replace(/\s/g, '')); if (!s) lits.push({ ...x, seen: [x.doc] }); else { s.seen.push(x.doc); if (s.status === 'unknown' || (x.status === 'pending')) { s.status = x.status; s.statusWord = x.statusWord; } if (x.k !== 'case' && s.k === 'case') Object.assign(s, { k: x.k, t: x.t, p: x.p, law: x.law }); s.block = s.block || x.block; s.level = s.block ? 'high' : 'warn'; } });
    // search-site hits are "possible" cases (a name match may be another person) unless they name this land
    const facts0 = {};
    // 2. facts across papers
    const pick = (k, ids) => papers.filter(d => !ids || ids.includes(d.R.id)).map(d => d.f(k)).filter(Boolean);
    const surveys = pick('Survey number'), hissas = pick('Hissa number');
    const sv = surveys.map(s => { const h = !/\//.test(s.v) && hissas.find(x => x.doc === s.doc); return { ...s, key: surveyKey(h ? s.v + '/' + h.v : s.v) }; }).filter(s => s.key);
    const loc = k => (pick(k)[0] || {}).v || extra[k] || null;
    const facts = Object.assign(facts0, { survey: sv[0] ? sv[0].v : extra['Survey number'] || null, hissa: (hissas[0] || {}).v || extra['Hissa number'] || null,
      village: loc('Village'), hobli: loc('Hobli'), taluk: loc('Taluk'), district: loc('District') });
    // survey numbers must agree
    for (let a = 0; a < sv.length; a++) for (let b = a + 1; b < sv.length; b++) {
      const x = sv[a].key, y = sv[b].key; if (sv[a].doc === sv[b].doc) continue;
      if (x.base !== y.base || (x.hissa && y.hissa && x.hissa !== y.hissa)) { add({ level: 'high', block: true, k: 'mismatch', title: 'The papers are about different survey numbers', text: `${D[sv[a].doc].name} says survey number ${sv[a].v}, but ${D[sv[b].doc].name} says ${sv[b].v}. Make sure every paper is about the same piece of land.`, doc: sv[b].doc, at: sv[b].at, len: sv[b].len, also: { doc: sv[a].doc, at: sv[a].at, len: sv[a].len } }); a = sv.length; break; }
    }
    // owners on the land record vs sellers in the deed
    const ownerRecs = papers.filter(d => ['rtc', 'khata'].includes(d.R.id)).map(d => ({ d, o: d.f('Owner') })).filter(x => x.o);
    const owners = ownerRecs.length ? splitNames(ownerRecs[0].o.v) : [];
    const mutated = papers.filter(d => d.R.id === 'mutation');
    const sellers = [], buyers = [];
    papers.filter(d => ['saledeed', 'giftdeed', 'poa'].includes(d.R.id)).forEach(d => d.parties.forEach(p => { const r = (p.role || '').toLowerCase(); if (SELLER_ROLES.test(r) || (p.side === 'them' && d.R.id === 'saledeed')) sellers.push({ name: p.name, doc: d.i, at: p.at, len: p.len }); else if (BUYER_ROLES.test(r) || p.side === 'you') buyers.push({ name: p.name, doc: d.i }); }));
    facts.owners = owners; facts.sellers = [...new Set(sellers.map(s => s.name))]; facts.buyers = [...new Set(buyers.map(s => s.name))];
    if (owners.length && sellers.length) {
      const notOwner = sellers.filter(s => !owners.some(o => sameName(o, s.name)));
      const mrText = mutated.map(d => d.text).join(' ');
      notOwner.forEach(s => {
        const viaMR = mrText && nameTokens(s.name).some(w => w.length >= 4 && new RegExp('\\b' + w + '\\b', 'i').test(mrText));
        if (!viaMR) add({ level: 'high', block: true, k: 'seller', title: `${s.name} is not shown as owner in the land record`, text: `The ${D[ownerRecs[0].d.i].R.id === 'rtc' ? 'RTC' : 'Khata'} shows ${owners.join(', ')} as owner. A person who is not the recorded owner cannot give you good title unless they show how they became owner (deed, inheritance, mutation).`, doc: s.doc, at: s.at, len: s.len, also: { doc: ownerRecs[0].d.i, at: ownerRecs[0].o.at, len: ownerRecs[0].o.len } });
      });
      const notSelling = owners.filter(o => !sellers.some(s => sameName(o, s.name)));
      if (notSelling.length && notSelling.length < owners.length + 1 && sellers.some(s => owners.some(o => sameName(o, s.name))))
        add({ level: 'high', block: true, k: 'coowner', title: `${notSelling.join(', ')} ${notSelling.length > 1 ? 'are' : 'is'} also an owner but not selling`, text: 'Every recorded owner must sign the sale. Without them you get only part of the land, and they can challenge the sale.', doc: ownerRecs[0].d.i, at: ownerRecs[0].o.at, len: ownerRecs[0].o.len });
    }
    // extent: the deed should not sell more than the record shows
    const rtcExt = pick('Total extent', ['rtc']).map(x => ({ ...x, g: extentGuntas(x.v) })).find(x => x.g), dExt = pick('Size', ['saledeed']).map(x => ({ ...x, g: extentGuntas(x.v) })).find(x => x.g);
    if (rtcExt && dExt && dExt.g > rtcExt.g + 0.5) add({ level: 'high', block: true, k: 'extent', title: 'The deed sells more land than the RTC shows', text: `The sale deed says ${dExt.v}, but the RTC shows ${rtcExt.v}. Get the land measured (Mojini) before paying.`, doc: dExt.doc, at: dExt.at, len: dExt.len, also: { doc: rtcExt.doc, at: rtcExt.at, len: rtcExt.len } });

    // 3. each paper's own warnings (court words are handled above)
    const SKIP = /court case or dispute|court attachment or case|stay or injunction|government or granted land words|be in court|note the court date|written reply|respond within|respond in time|this is farm land|a partition deed must be registered|power of attorney is not ownership/i;
    papers.forEach(d => (d.R.flags || []).forEach(g => { if (!g || !g.title || SKIP.test(g.title) || !['high', 'warn'].includes(g.level)) return;
      if (g.at != null && /court|dispute|stay|case|attach|objection|pending|injunction/i.test(g.title) && lits.some(x => x.doc === d.i && x.at != null && Math.abs(x.at - g.at) < 200)) return; // the court finding already explains it
      if (/owners are recorded/i.test(g.title) && sellers.length && owners.every(o => sellers.some(x => sameName(o, x.name)))) return;
      if (/farm land without a conversion/i.test(g.title)) { add({ level: 'info', block: false, k: 'paper', title: 'Farm land: only for farming until converted', text: 'Fine if you will farm it. To build a house or layout, the land must first be converted to non-farm use.', law: g.law, doc: d.i, at: g.at, len: g.len }); return; }
      const block = g.level === 'high' && /loan|agreement to buy|change of owner is not complete|minor|b-khata/i.test(g.title);
      add({ level: g.level === 'high' && !block && /cash/i.test(g.title) ? 'warn' : g.level, block, k: 'paper', title: g.title, text: g.text, law: g.law || null, doc: d.i, at: g.at, len: g.len }); }));
    // assurances in a deed are not proof
    const assure = D.flatMap(d => d.lit.assurances.map(a => ({ ...a, doc: d.i }))).filter(a => ['saledeed', 'giftdeed', 'affidavit', 'poa'].includes(D[a.doc].R.id));

    // 4. what is missing
    const ids = new Set(papers.map(d => d.R.id)), farm = ids.has('rtc') || ids.has('mutation') || ids.has('conversion') || papers.some(d => /\bacres?\b|\bguntas?\b|ಎಕರೆ|ಗುಂಟೆ/i.test(d.text));
    const urban = ids.has('khata') && !ids.has('rtc');
    const need = [
      farm && !ids.has('rtc') && ['rtc', 'RTC (Pahani) in the seller\'s name', 'bhoomi'],
      !ids.has('ec') && ['ec', 'Encumbrance certificate (EC) for 30 years', 'kaveri'],
      farm && !ids.has('mutation') && ['mutation', 'Mutation record showing how the seller got the land', 'mutation'],
      (urban || (!farm && !ids.has('rtc'))) && !ids.has('khata') && ['khata', 'Khata / e-Khata in the seller\'s name', 'eaasthi'],
      !ids.has('saledeed') && !ids.has('giftdeed') && !ids.has('partition') && !ids.has('will') && ['title', 'The seller\'s title deed (how they got the land)', 'kaveri']
    ].filter(Boolean).map(([id, t, portal]) => ({ id, t, portal }));
    const ec = papers.find(d => d.R.id === 'ec'), ecYrs = ec ? (ec.R.fields.find(f => f.k === 'Period searched') ? +((ec.R.fields.find(f => f.k === 'Period searched').v.match(/\d{4}/g) || []).slice(-2).reduce((a, b) => b - a, 0)) : null) : null;

    // 5. the online court searches (we cannot query court sites directly: they need a captcha)
    const names = [...new Set([...owners, ...facts.sellers].map(n => String(n).replace(/\s*\([^)]*\)/, '').trim()).filter(Boolean))];
    const roman = [...new Set([...owners, ...facts.sellers].map(n => (String(n).match(/\(([^)]+)\)/) || [])[1]).filter(Boolean))];
    const clean = n => String(n).replace(/^(?:sri|smt|shri|mr|mrs|ms|dr|kum)\.?\s+/i, '').trim();
    const nameList = []; roman.concat(names.filter(n => /[A-Za-z]/.test(n))).map(clean).forEach(n => { if (n && !nameList.some(m => sameName(m, n))) nameList.push(n); });
    nameList.splice(6);
    const done = D.filter(d => d.search);
    const searches = SEARCHES.map(s => ({ ...s, url: s.url(facts, nameList), copy: s.copy(facts, nameList), result: done.filter(d => d.searchSite === s.id).map(d => ({ name: d.name, none: NONE_RE.test(d.text), hits: d.lit.items.length + (d.text.match(CASE_RE) || []).length })) }));

    // 6. the verdict
    const L = lits.map(x => {
      if (x.source === 'search') { const svNum = facts.survey && new RegExp('\\b' + String(facts.survey).replace(/[^\w]/g, '.?') + '\\b').test(x.quote || ''); x.possible = !svNum; if (x.possible) { x.block = false; x.level = 'warn'; x.t = 'A case was found in the court search'; x.p = 'A case matched the owner name. It may be a different person or a different property. Open it and check the survey number and parties.'; } }
      return x; });
    const blockers = L.filter(x => x.block).length + issues.filter(x => x.block).length;
    const warns = L.filter(x => !x.block).length + issues.filter(x => !x.block && x.level !== 'info').length + need.length;
    const searchedAll = ['ecourts', 'hc', 'rccms'].every(id => searches.find(s => s.id === id).result.length);
    let level = blockers ? 'red' : warns || !searchedAll ? 'amber' : 'green';
    const verdict = level === 'red' ? { level, title: 'Do not buy this land now', text: `FinePrint found ${blockers} serious problem${blockers > 1 ? 's' : ''} in these papers${L.some(x => x.block) ? ', including a court case or claim on the land' : ''}. Buying now could mean losing your money or the land. Have a lawyer clear each point first.` }
      : level === 'amber' ? { level, title: !warns ? 'No problems in these papers. Finish the court searches' : 'Buy only after these checks', text: !warns ? 'The papers you uploaded show no case, claim or mismatch. Before you pay, search the court websites below and paste what they show.' : `There is nothing that stops the deal outright, but ${warns} point${warns > 1 ? 's' : ''} must be checked or fixed first.` }
      : { level, title: 'Looks good to buy', text: 'FinePrint found no court case, claim or mismatch in these papers, and the court searches you pasted show no case. Still have a lawyer do a final title check before you pay the full amount.' };
    return { verdict, litigation: L, issues, need, ecYears: ecYrs, assurances: assure, facts, searches, docs: D.map(d => ({ name: d.name, id: d.R.id, label: d.search ? 'Court search result' : d.R.label, search: d.search, site: d.searchSite })) };
  }
  // a finding Claude reported (after the page checked the quote is really in the paper) gets the same plain wording
  function litItem(k, extra) { const K = LIT_KINDS.find(x => x.k === k) || LIT_KINDS.find(x => x.k === 'case'); const st = extra.status === 'closed' ? 'closed' : extra.status === 'pending' ? 'pending' : 'unknown';
    let block = K.block && st !== 'closed'; if (k === 'govt' || k === 'ptcl') block = true; return { k: K.k, t: K.t, p: K.p, law: K.law, block, level: block ? 'high' : 'warn', status: (k === 'govt' || k === 'ptcl') ? 'n/a' : st, ...extra, status2: undefined }; }
  const NONE_RE = /no\s+(?:records?|cases?|data|results?|matching\s+(?:records?|cases?))\s*(?:were\s+)?(?:found|available|exist)|records?\s+not\s+found|no\s+case\s+(?:is\s+)?pending|0\s+(?:results|records|cases)|nothing\s+found|ಯಾವುದೇ\s+ಪ್ರಕರಣ/i;
  const q = s => encodeURIComponent(s);
  const SEARCHES = [
    { id: 'ecourts', name: 'District and taluk courts (eCourts)', who: 'Official · free · needs captcha', url: () => 'https://services.ecourts.gov.in/ecourtindia_v6/?p=casestatus/index',
      what: 'Choose Karnataka, the district, then each court complex. Search by Party Name for every owner and seller, for the last 20 years, Pending and Disposed.', copy: (f, n) => n },
    { id: 'hc', name: 'High Court of Karnataka', who: 'Official · free · needs captcha', url: () => 'https://hcservices.ecourts.gov.in/',
      what: 'Choose High Court of Karnataka and each bench (Bengaluru, Dharwad, Kalaburagi). Search by party name for each owner.', copy: (f, n) => n },
    { id: 'rccms', name: 'Revenue courts (RCCMS)', who: 'Official · Tahsildar, Assistant Commissioner, Deputy Commissioner', url: () => 'https://rccms.karnataka.gov.in/',
      what: 'Search by district, taluk, village and survey number. Disputes about the owner name show here, often before they reach the RTC.', copy: f => [f.district, f.taluk, f.hobli, f.village, f.survey && 'Survey ' + f.survey + (f.hissa && !/\//.test(f.survey) ? '/' + f.hissa : '')].filter(Boolean) },
    { id: 'ecindia', name: 'All courts by name (eCourtsIndia)', who: 'Private site · free search · covers district courts', url: (f, n) => 'https://ecourtsindia.com/search?sc=KA' + (n[0] ? '&lit=' + q(n[0]) : ''),
      what: 'One search across district courts, the High Court and tribunals in Karnataka. Repeat for each owner name. Not an official site: confirm anything you find on eCourts.', copy: (f, n) => n },
    { id: 'kanoon', name: 'Judgments that mention this land (Indian Kanoon)', who: 'Free · judgments and orders', url: (f, n) => 'https://indiankanoon.org/search/?formInput=' + q([f.survey && `"survey no. ${String(f.survey).split('/')[0]}"`, f.village].filter(Boolean).join(' ') || n[0] || 'Karnataka land'),
      what: 'Finds High Court and some district court judgments that mention the survey number and village. Old cases often show up here.', copy: f => [f.survey && 'survey no. ' + f.survey, f.village].filter(Boolean) },
    { id: 'kaveri', name: 'Encumbrance certificate (Kaveri 2.0)', who: 'Official · court attachments and agreements are registered here', url: () => 'https://kaveri.karnataka.gov.in/',
      what: 'Get the EC for 30 years. Court attachments, mortgages and agreements to sell that were registered show up here.', copy: f => [f.district, f.taluk, f.village, f.survey && 'Survey ' + f.survey].filter(Boolean) }
  ];

  const API = {
    lexNorm, LogReg, setMinDf, charGrams, topicFeaturesLR, riskFeaturesLR, learnCorrection, CATEGORIES, DOCTYPES, LEX, STOP, normalise, tokenize, stem, preprocess, features, catFeatures, riskFeatures, actor, RISK_W, T_MED, T_HIGH, NaiveBayes, lexicon, entities, moneyValue,
    sentences, segment, docType, plainify, readability, fleschLabel, buildIdf, tfidfVec, cosine, bm25Index, textRank,
    parseDataset, train, hybridRisk, crossValidate, metrics, analyse, intent, answer, computeAPR, detectState, extractParties, extractFacts, extractDuties, lawNotes, PORTALS, RECORDS, identifyDoc, readRecord, knNorm, knTranslit, landCheck, findLitigation, sameName, SEARCHES, litItem, LIT_KINDS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.FP = API;
})(typeof window !== 'undefined' ? window : globalThis);
