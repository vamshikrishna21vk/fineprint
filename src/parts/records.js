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
