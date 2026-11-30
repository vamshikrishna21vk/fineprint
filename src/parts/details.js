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
    tenant: 'you', guest: 'you', 'paying guest': 'you', occupant: 'you', inmate: 'you', lessee: 'you', licensee: 'you', borrower: 'you', employee: 'you', user: 'you', customer: 'you', guarantor: 'other', buyer: 'you', purchaser: 'you', allottee: 'you', candidate: 'you'
  };
  const ROLE_WORDS = Object.keys(ROLE_SIDE).sort((a, b) => b.length - a.length).join('|');
  const HON = '(?:Mrs|MRS|Miss|MISS|Mr|MR|Ms|MS|Shri|SHRI|Sri|SRI|Smt|SMT|Kumari|Kum|KUM|Dr|DR|Mx|Prof|Thiru|THIRU|Tmt|TMT|Selvi|Sh|Km)(?![A-Za-z])';
  const PERSON_RE = new RegExp('\\b' + HON + '\\.?\\s+((?:[A-Z][A-Za-z\'-]*\\.?)(?:[ \\t]+(?:[A-Z][A-Za-z\'-]*\\.?)){0,5})', 'g');
  const COMPANY_RE = /\b(?:M\/s\.?\s+)?([A-Z][A-Za-z0-9&'-]*(?:\s+[A-Z][A-Za-z0-9&'-]*){0,5}\s+(?:Pvt\.?\s*Ltd\.?|PVT\.?\s*LTD\.?|Private\s+Limited|PRIVATE\s+LIMITED|Pvt\.? Limited|Ltd\.?|LTD\.?|Limited|LIMITED|LLP|Labs|Bank|Finance|Technologies|Softech|Solutions|Services|Builders|Developers|Properties))(?![A-Za-z])/g;
  const NOT_NAME = new RegExp('^(?:' + ROLE_WORDS + '|the|this|agreement|party|parties|india|witness|signature|schedule|annexure)$', 'i');
  function cleanName(n) {
    n = n.replace(/\s+/g, ' ').replace(/[,.;:]+$/, '').trim();
    const words = n.split(' ');
    while (words.length && NOT_NAME.test(words[words.length - 1].replace(/\.$/, ''))) words.pop();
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
      const seg = flat.slice(p.at, p.at + 420);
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
    const made = flat.match(/\b(?:made|executed|entered into|signed)(?:\s+and\s+executed)?\s+(?:at\s+([A-Z][A-Za-z]+(?:\s[A-Z][a-z]+)?)\s+)?(?:on\s+)?(?:this\s+)?(?:the\s+)?([^.;]{0,60})/i);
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
    if (term) {
      let n = /^\d+$/.test(term[1]) ? +term[1] : (term[2] && /^\d+$/.test(term[2]) ? +term[2] : NUMWORD[term[1].toLowerCase()]);
      if (n) { F.termMonths = /year/i.test(term[3]) ? n * 12 : n; F.termText = `${n} ${term[3].toLowerCase().replace(/s?$/, n > 1 ? 's' : '')}`; }
    }
    if (F.start && F.termMonths) { const e = new Date(F.start); e.setMonth(e.getMonth() + F.termMonths); e.setDate(e.getDate() - 1); F.end = e; }
    const prop = flat.match(/\b((?:Flat|House|Door|Plot|Site|Shop|Apartment|Unit|Villa)\s+No\.?\s*[\w\/-]+[^.;()]{0,150})/i)
      || flat.match(/\b(?:premises|property|schedule property|house|flat|portion)\s+(?:situated at|located at|bearing|at)\s+((?:(?:Door |Flat |Site |House )?No\.\s*)?[^.;()]{8,160})/i);
    if (prop) F.property = prop[1].trim().replace(/[,\s]+(?:hereinafter.*|which expression.*|more fully.*|morefully.*|described.*)$/i, '').replace(/,$/, '');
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
    const modalRe = new RegExp('\\b(?:the\\s+)?(' + ROLE_WORDS + '|you|we)\\b((?:\\s+(?:and|or|alone|also|hereby|further)\\b)*)\\s+(shall not|must not|will not|cannot|may not|shall|must|will|may|is entitled to|are entitled to|has the right to|agrees? to|undertakes? to|is liable to|is bound to)\\s+(?:be\\s+)?([^.;]{4,170})', 'gi');
    const passiveRe = new RegExp('([A-Z][^.;]{3,110}?)\\s+(?:shall|will|must)\\s+be\\s+(paid|carried out|done|borne|refunded|deducted|given|made|provided|kept|returned|completed|maintained|issued|repaired|shared|cleaned|painted|serviced)\\s+(?:out\\s+)?by\\s+(?:the\\s+)?(' + ROLE_WORDS + ')\\b([^.;]{0,80})', 'g');
    const sideOf = w => { w = w.toLowerCase(); if (w === 'you') return 'you'; if (w === 'we') return 'them'; return ROLE_SIDE[w] || 'other'; };
    const clean = s => {
      const p = plainify(s.replace(/\s+/g, ' ').trim(), dt).text;
      return p.charAt(0).toLowerCase() + p.slice(1).replace(/[,:;]$/, '');
    };
    A.clauses.forEach(c => {
      if (c.intro) return;
      sentences(c.text).forEach(s => {
        let m; modalRe.lastIndex = 0;
        while ((m = modalRe.exec(s))) {
          const verb = m[3].toLowerCase();
          const kind = /not|cannot/.test(verb) ? 'mustnot' : /may|entitled|right/.test(verb) ? 'can' : 'must';
          let act = m[4].replace(/\s+(?:and|but)\s+the\s+(?:owner|tenant|landlord|licensor|licensee|lessor|lessee|company|employee|lender|borrower)\b.*$/i, '');
          if (act.split(' ').length < 2) continue;
          out.push({ side: sideOf(m[1]), role: m[1].toLowerCase(), kind, text: clean(act), clause: c.id, level: c.risk.level });
        }
        passiveRe.lastIndex = 0;
        while ((m = passiveRe.exec(s))) {
          const obj = m[1].replace(/^(?:all|any|the)\s+/i, '').replace(/^\w/, x => x.toLowerCase());
          out.push({ side: sideOf(m[3]), role: m[3].toLowerCase(), kind: 'must', text: clean(`${PART[m[2].toLowerCase()] || m[2]} ${obj}${m[4] || ''}`), clause: c.id, level: c.risk.level });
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
    const pair = [who(them), who(you)].filter(Boolean).join(' and ');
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
