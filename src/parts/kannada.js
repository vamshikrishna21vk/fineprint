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
