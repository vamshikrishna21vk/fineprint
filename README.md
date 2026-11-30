# FinePrint: agreements, rent and property, made simple

**Public website:** `dist/index.html` (single file, works offline, nothing is uploaded).
**Project demo for the viva:** `dist/fineprint_project_demo.html` (adds "Under the hood" and model evaluation).

## What people can do on the site

| Page | What it does |
|---|---|
| Home | What FinePrint does, the six tools, how checking works, privacy promise |
| Check agreement | Upload a PDF / Word / text agreement or paste it. Report: verdict and risk score, key terms, "fix these first", missing protections, every clause rated and rewritten in plain English, assistant for questions, editable text with live re-check, download report (.doc), copy a list of changes to request |
| Create agreement | Form with no pre-filled data; live agreement preview with placeholders until filled; balance check; download (.doc), print, copy, or send to the checker |
| Registration | Step-by-step guides for renting and buying; state rules with official IGR and RERA links |
| Calculators | Property stamp duty, home-loan EMI, true APR of a loan, deposit check, HRA rent receipts (download/print) |
| Checklists | Renting a home, renting out, buying a flat; progress saved on the device |
| Help | Where to complain (1915, RERA, RBI 14448, 1930, 112), searchable glossary, FAQs |
| Privacy and terms | Plain-language privacy policy and disclaimer |

The public site contains no sample or demo data.

**Design:** law-office theme in navy and brass gold, Cormorant Garamond headings with Manrope text. The home hero has an animated guilloche background (the engraved pattern of stamp paper, drawn on a canvas) and a 3D document stack that tilts with the pointer. Sections animate in on scroll, and the report numbers count up. All illustrations are inline SVG, so the site needs no image files and works offline. Animations switch off automatically for users who choose reduced motion. Source: `src/site.html` (layout and styles) and `src/site.js` (behaviour).

## Putting it online for anyone

- **Claude link:** open the published FinePrint artifact and use Share to make it public.
- **Free hosting:** drag the `dist` folder onto Netlify Drop (app.netlify.com/drop), or upload `index.html`
  to a GitHub repository and turn on GitHub Pages. No server is needed.
- Before going live, review the stamp-duty rates in `src/parts/tools.js` (the `STATES` table) once a year.

---

# How the agreement checker works

FinePrint takes a rental agreement, loan agreement, app terms of service or job offer letter and:

1. splits it into clauses,
2. classifies each clause into one of 12 topics (deposit, termination, privacy, ...),
3. scores how risky it is for the person signing (hybrid of Naive Bayes + a legal rule lexicon),
4. highlights the exact words that make it risky and explains why,
5. rewrites it in plain language from the reader's side ("You must pay..."),
6. extracts key terms (rent, deposit, notice period, interest, bond amount) and computes the real APR of a loan,
7. lists common protections that are missing,
8. answers questions such as "Can I leave early?" or "kya main jaldi chhod sakta hu" using intent detection + BM25 retrieval.

Everything runs offline in a browser: open `dist/index.html`. No server, no API key.

## Checking a real agreement

Click **Upload your agreement** (or drag a file anywhere onto the page):

- **PDF**: text is extracted with pdf.js (bundled in the page), lines are rebuilt from their positions,
  paragraphs are detected from line gaps, page numbers and signature lines are dropped, and words broken
  with a hyphen at the end of a line are rejoined.
- **Word (.docx)**: read with JSZip (bundled); Word's automatic list numbering is restored as "1.", "2." so clauses split correctly.
- **Text**: read directly, or paste text into the box.

The extracted text appears in the box. **Edit it and the whole report updates live** as you type (about 10 to 30 ms per check).
"Copy my list of changes to ask for" puts a ready-to-send list of requested changes on the clipboard.

Scanned PDFs and photos (JPG/PNG) are read with OCR. The Tesseract engine (tesseract.js-core v5.1.1, Apache-2.0, from the official GitHub repository) and the English language data ship with the site in `dist/ocr/`, so no internet or CDN is needed. On a hosted site the engine runs in a background worker (`ocr/ocr-worker.js`, written for FinePrint); when `index.html` is opened as a local file it runs on the page instead, because browsers block workers for local files. Keep the `ocr` folder next to `index.html`. After OCR the editable text panel opens so mistakes can be corrected.
The file never leaves the browser.

## Folder structure

```
fineprint/
├── dist/index.html          the complete website (single file, works offline)
├── src/engine.js            the NLP engine (pure JavaScript, no libraries)
├── src/app.html             website UI template
├── build.py                 combines engine + data + UI into dist/index.html, writes data/clauses.csv
├── data/clauses_raw.txt     328 hand-labelled clauses  (topic | risk | text)
├── data/clauses.csv         same dataset as CSV
├── data/samples/*.txt       4 sample contracts (rental, loan app, photo app T&C, job offer)
└── python/fineprint.py      scikit-learn version: model comparison, confusion matrix, CLI analyser
```

## How to run

- Website: double-click `dist/index.html` (Chrome, Edge or Firefox).
- After editing `src/` or `data/`: `python build.py`
- Python version: `pip install scikit-learn pandas matplotlib`, then `python python/fineprint.py` or
  `python python/fineprint.py my_contract.pdf` (.pdf needs `pip install pypdf`; .docx and .txt need nothing extra)

## NLP pipeline

| # | Stage | Technique |
|---|-------|-----------|
| 0 | Document reading | PDF text layer (pdf.js) with line and paragraph reconstruction; DOCX XML parsing with list numbering |
| 1 | Segmentation | Regex on clause numbering, standalone headings, noise filtering (page numbers, signatures) + sentence splitter that handles abbreviations (Rs., Pvt., Ltd.) |
| 2 | Normalisation | Lower-casing; money, % and numbers replaced by `_money_`, `_pct_`, `_num_` |
| 3 | Tokenisation, stopwords | Domain stopword list that keeps negations and quantifiers (not, without, any, only) |
| 4 | Stemming | Simplified Porter-style suffix stripper |
| 5 | Features | Unigrams + bigrams; topic gazetteer features (KW_*); rule-hit features (LEX_*) |
| 6 | Topic classification | Multinomial Naive Bayes, Laplace smoothing alpha = 0.3, 12 classes |
| 7 | Risk scoring | 0.5 × NB risk + 0.5 × rule score; rules include actor detection (who holds the power) |
| 8 | NER | Regex patterns: MONEY (lakh/crore aware), PERCENT, DURATION, DATE, PARTY, LAW, PLACE |
| 9 | Simplification | Legalese substitution, perspective shift to "you", pronoun resolution, verb agreement |
| 10 | Readability | Flesch Reading Ease before and after rewriting |
| 11 | Document type | Keyword-evidence scoring (rental / loan / app / job) |
| 12 | Q&A | Intent detection (keywords + NB) and BM25 ranking over clauses |
| 13 | Summary | TextRank: PageRank over a TF-IDF cosine-similarity graph of clauses |

## Results (stratified 5-fold cross-validation, 328 clauses)

| Task | Method | Accuracy |
|------|--------|----------|
| Topic (12 classes) | Naive Bayes + gazetteer (browser) | 68% |
| Topic (12 classes) | Linear SVM, TF-IDF (Python) | 66% |
| Risk (3 classes) | Naive Bayes only | 48% |
| Risk (3 classes) | Rule lexicon only | 58% |
| Risk (3 classes) | **Hybrid (browser)** | **65%** |
| High-risk detection | Hybrid recall / precision | 93% / 74% |

Chance level is about 8% for topics and 33% for risk. The hybrid beats both of its parts, which is
the main finding. The Python hybrid scores about 60% because it uses a 40-rule subset of the
70-rule browser lexicon.

## Points for the viva

- **Why Naive Bayes?** Small dataset (328 clauses), fast to train (milliseconds, so the website retrains
  live), and fully explainable: each word's log-likelihood ratio shows why a prediction was made.
- **Why a hybrid?** Statistical models need lots of data and can't know law; rules encode expert
  knowledge but are brittle. The combination wins (48% / 58% → 65%).
- **Actor detection** is the key idea in the rules: "at any time" is a red flag in "the owner may enter
  at any time" but harmless in "you may cancel at any time".
- **Custom stopwords**: standard lists remove "not", "no", "any", which flip a clause's meaning.
- **APR calculation**: for flat-rate loans the app solves for the internal rate of return by bisection.
  2.5% a month flat plus a 6% fee comes to about 62% a year.
- **Real documents**: PDFs store positioned text fragments, not sentences, so the app rebuilds lines from
  y-coordinates and paragraphs from unusually large line gaps before NLP starts.
- **Limitations**: small, self-written dataset; regex NER and rule-based rewriting don't cover every
  sentence; English documents only.
- **Future work**: fine-tune Legal-BERT on CUAD, OCR for scanned agreements, Hindi support,
  auto-generated counter-proposal letters.

## Legal references used in the tips

- Model Tenancy Act, 2021: residential deposit capped at two months' rent (in states that adopt it).
- RBI (Digital Lending) Directions, 2025: Key Fact Statement with APR, cooling-off period, grievance officer.
- Indian Contract Act, 1872, Section 27: post-employment non-compete clauses are generally void.
- Supreme Court, CORE v. ECI-SPIC-SMO-MCML (2024): one-sided appointment of arbitrators.

FinePrint is an educational project, not legal advice.

## Karnataka + India law layer (v4)
- Reads names, roles, ages, addresses (S/o, Pvt Ltd, "hereinafter called the Owner").
- Pulls out key facts: place, date signed, start, term, end, rent, deposit, due day.
- "Who must do what" list for each side.
- Law check: Karnataka Rent Act 1999 (Sec 16, 27, 47/48), Karnataka Stamp Act Art. 30,
  Registration Act Sec 17, Contract Act Sec 27/28/74, RBI Key Fact Statement, DPDP Act 2023.
- "Fix these first" in plain Class-10 language: what it says, why it is a problem, what to ask for.
- Model retrained on 408 labelled clauses: topic accuracy 68.3% -> 72.5%, risk 64.9% -> 68.9%,
  high-risk recall 92%. Medium-risk recall is only about 40% (the weakest part).
  These numbers come from clauses written and labelled for this project, so accuracy on
  real agreements is likely lower.
- Stamp duty calculator defaults to Karnataka (2/3/5% slabs + cess, 2% registration).

## Real-document fixes (v5)
- Lessee/Lessor documents now use the same rules as Tenant/Owner ("tenantable" no longer reads as "tenant").
- Party names: a name after S/o, D/o or W/o is recorded as the parent or spouse, not as a party.
- Duration: "11 (Eleven) months" is read correctly; lock-in, notice and probation periods are not taken as the duration.
- Deposits written as "a sum of Rs.2,50,000/- as interest free security deposit" are found.
- WHEREAS recitals, party descriptions and the Schedule are treated as background, not clauses.
- New rule: a fixed painting or one-month-rent cut from the deposit is flagged high risk.
- Any high-risk clause now means "Negotiate a few clauses first" at least.
- Law check: the Karnataka Rent Act does not apply above Rs 3,500 a month rent (Rs 2,000 outside
  Part A areas) or to buildings under 15 years old (Sec 2(3)); for such homes the site uses the
  Transfer of Property Act Sec 108 and Specific Relief Act Sec 6 instead.

## Accuracy work (v6)

### How accuracy is measured now
1. **Clause model** (`node -e` with `crossValidate`, also shown in the project demo): stratified 5-fold cross-validation on 463 labelled clauses.
2. **Whole documents** (`node tools/evaluate_documents.js gold|gold_blind|gold_blind2`): realistic agreements in
   different drafting styles, each with an answer key (`gold.json`) for parties, dates, term, rent, deposit,
   loan, salary, which clauses are real problems and which are fair.

| Test | Reading details | Problem clauses caught | Fair clauses left alone |
|---|---|---|---|
| Blind set 1 (3 new documents), first run | 76% | 86% | 100% |
| Blind set 2 (3 new documents), first run, after fixes | 88% | 100% | 100% |
| All 11 documents after fixes | 100% | 100% | 100% |

The first-run blind numbers are the honest estimate for unseen documents. After a blind set is used to fix
errors it becomes a development set, so write a fresh blind set before quoting accuracy again.

Clause model (5-fold CV, 463 clauses): topic 72.4%, risk 70.0%; on the latest batch high-risk recall 44/48.

### What changed
- Rules that fired on fair wording were tightened (family members, bye-laws, access card, third-party rights,
  side projects). Three inconsistent labels were corrected.
- One strong red flag (weight 3+) now makes a clause high risk on its own.
- New rules: unpaid weekend work, cannot repay early, no copy of the agreement, cutting water or electricity,
  curfews and opposite-gender rules, non-compete worded as "not join any competitor".
- Reading: capital-letter titles (MRS., SHRI.), Tamil titles (Thiru.), PRIVATE LIMITED, joint tenants,
  letters ("To," / "Dear"), "represented by its proprietor", app terms ("X", "we", "us"), CTC, monthly
  charges, dd.mm.yyyy dates, "term of this tenancy is ...".
- 55 new training clauses in real Indian drafting styles (Lessor/Lessee, Licensor, PG, NBFC, gold loan,
  appointment letters), including hard medium-risk examples.
- **Teach FinePrint:** every clause has "Is this wrong? Correct it". The correction is saved on the device,
  the model retrains instantly, and "Download as training data" exports the corrections in the dataset
  format, ready to add to `data/clauses_raw.txt`.

### How to keep improving it
1. Collect 20 to 30 real agreements (with names removed), run them through the site and correct mistakes.
2. Export the corrections and add them to `data/clauses_raw.txt`, then run `python build.py`.
3. Add each new document to a gold folder with its answers, and keep one blind folder untouched for testing.

## Guided report (v7)
The report is now a four-step flow with a sticky step bar:
1. **What it says**: a plain summary with the real names, Who is who, The numbers, and Who does what (names,
   not "party of the first part"). If one side has no written duties, it says so.
2. **Watch out**: only clauses with a named problem, most serious first, each with What it says / Why it
   matters / What to ask for, plus the Karnataka and Indian law points that apply.
3. **Ask and get advice**: tap a real situation ("I have a pet", "I may leave early", "I may miss an EMI") or
   type a question. Answers give a verdict (fair / careful / no / only with permission / not written),
   the exact sentence, what to do, and a polite request message addressed to the other party by name.
4. **Full details**: every clause, the correction tool and the editable text.

**Proof everywhere**: every fact, duty, number, problem, law note and answer has a Proof button. It opens a
panel (bottom sheet on phones) with the original clause, the exact words that triggered the rule
highlighted, the rule in simple words, the law it relates to, and a link to the clause in the full text.

## Any legal document + Karnataka land records (v8)

**Upload anything.** Besides agreements, FinePrint now recognises 13 kinds of legal paper and explains each one
in simple words, with the key details (each with a Proof button showing where in the text it was read),
what to check, and next steps:

| Family | Types |
|---|---|
| Land records | RTC / Pahani, Encumbrance certificate (EC), Khata / e-Khata / Form 9-11B, Mutation extract, Land conversion order |
| Deeds | Sale deed, Gift deed, Partition deed, Power of attorney, Will, Affidavit |
| Court | Legal notice (incl. cheque bounce), Court summons / order |

Recognition uses signature patterns (title words, roles, form numbers); contracts remain the fallback.
Engine code: `src/parts/records.js` (inlined into `src/engine.js`). Samples: `data/record_samples/`.
Blind test (5 new documents, first run): 14/22 checks = 64%; after fixes 22/22. Contract tests unchanged (100%).

**Land records hub (`#land`).** Enter district, taluk, hobli, village, survey/hissa number or SAS ID once;
pick what you want to know (owner, loans, mutation, Khata, survey number, sketch, guidance value, certified
copy, RERA, court case). Each answer opens the right official site with "what you will need", your details
filled in to copy, and how to use it:
Bhoomi (landrecords.karnataka.gov.in), i-RTC (rtc.karnataka.gov.in), Bhoomi mutation status, Mojini
(bhoomojini.karnataka.gov.in), Dishaank app, Kaveri 2.0 (kaveri.karnataka.gov.in: EC, certified copies,
guidance value), e-Aasthi Bengaluru (bbmpeaasthi.karnataka.gov.in), BBMP tax (bbmptax.karnataka.gov.in),
e-Aasthi towns (eaasthi.karnataka.gov.in), e-Swathu (eswathu.karnataka.gov.in), RERA Karnataka, eCourts,
legal aid 15100. Includes a 12-point land-buying checklist saved on the device.

Government portals need OTP/captcha logins and do not allow other sites to fetch from them, so FinePrint
does not download records automatically and never asks for passwords. URLs were checked in November 2026;
re-check them periodically (they live in `PORTALS` in `src/parts/records.js`).

## v9: stronger model and Kannada documents

**Logistic regression model.** Topic and risk now use a logistic regression on words, word pairs and
character 3–5-grams (character pieces handle typos, OCR errors and word forms). It is trained at build
time (`tools/train_model.js`) and shipped as `dist/model/lr-weights.js`; the page starts on Naive Bayes
and switches as soon as the file loads. Your corrections still teach it on your device.
5-fold CV, 467 clauses: topic 71.5% → **76.4%**, risk 70.0% → **73.9%**, high-risk precision **81.3%**,
recall 91.4%. Without a warning phrase, the statistics alone must give "high" at least 30% before a clause is
marked high risk (this stopped false alarms on normal rental clauses). All gold document sets: 100%.

**Kannada.** Scanned pages are read with Tesseract `kan+eng` (Kannada data `dist/ocr/kan-data.js`,
tessdata_fast, Apache-2.0). Auto-detect reads page 1 in English and switches to Kannada if confidence is
below 62 or the text is not mostly Latin; you can also choose the language. PDFs typed in old Nudi/Baraha
fonts are detected and OCR'd. Kannada RTC, EC, Khata, mutation and notice terms are mapped to English
(`src/parts/kannada.js`), names are shown in both scripts, and every proof points to the Kannada text.
Tested with the system Tesseract (same engine and data): clean RTC 98.8% characters, degraded scan 79.6%,
EC 98.0%, legal notice 98.8%; all fields read correctly. Clause-by-clause checks of agreements are English only.

**InLegalBERT / MuRIL.** `training/train_inlegalbert_muril.ipynb` (Colab GPU) fine-tunes InLegalBERT,
translates the data to Kannada with IndicTrans2 and fine-tunes MuRIL, with the same 5-fold split.
`node tools/hybrid_with_bert.js oof_inlegalbert.csv` compares it with the browser model.
See `tools/README_models.md`.

**Going public.** Upload the whole `dist/` folder (`index.html`, `model/`, `ocr/`) to Netlify Drop,
GitHub Pages or any static host, or share the Claude artifact link.

## v10: Can I buy this land? (`#landcheck`)

Upload every paper for one piece of land (RTC, EC, mutation, Khata, title deed, draft sale deed, court papers,
in English or Kannada). `landCheck()` in `src/parts/landcheck.js` reads them together and gives one verdict:
**Do not buy now** / **Buy only after these checks** / **Looks good to buy**, with proof for every point.

- **Litigation finder** (`findLitigation`): 15 kinds: stay/injunction/status quo, attachment (CPC O.38 R.5, O.21 R.54),
  lis pendens, acquisition notification (KIADB/BDA/RFCTLARR), PTCL/granted land, government land (gomala, B-kharab,
  tank bed, inam), SARFAESI/DRT recovery, revenue-court mutation disputes (RRT/RTS, Sec. 129/136 KLR Act), Land Tribunal
  Form 7, partition, specific performance, title challenges, police cases, caveats, other cases. Reads case numbers
  (O.S., W.P., RRT(DIS), LRF…), the court, and whether it is pending or closed. Promises like "free from litigation"
  and arbitration clauses are not counted as cases. Kannada court words are mapped (ದಾವೆ, ತಡೆಯಾಜ್ಞೆ, ಜಪ್ತಿ, ಭೂಸ್ವಾಧೀನ…).
- **Cross-checks**: same survey/hissa number in every paper; the seller is the recorded owner (spelling-tolerant
  names, Kannada names via transliteration); all co-owners sign; deed does not sell more than the RTC extent.
- **Missing papers** and **court searches**: eCourts district courts, High Court, RCCMS revenue courts,
  eCourtsIndia (private, free), Indian Kanoon (pre-filled with survey number and village), Kaveri EC. Court sites
  need a captcha, so the person searches and pastes the result; "no records found" or listed cases feed the verdict
  (a name match is treated as a *possible* case unless it names this survey number).
- **Double-check with Claude** (when opened in Claude): Claude re-reads the papers; a finding is kept only if its exact
  quote is found in the paper.

Tests: `node tools/evaluate_landcheck.js land_sets` (13 sets) and `land_blind` (11 sets written after the engine).
Blind first run: verdict 10/11, litigation 7/8 (missed a closed partition decree); after fixing: all 100%.
Limits: only what is written in the papers or pasted from searches; cases not in any paper and not searched cannot be known.
