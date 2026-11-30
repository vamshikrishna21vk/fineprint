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
