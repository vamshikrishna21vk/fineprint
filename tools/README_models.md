# FinePrint models

## What the live site uses now

| Part | Model | Where it runs | Size |
|---|---|---|---|
| Clause topic (12 classes) | Logistic regression on words, word pairs and character 3–5-grams | Browser | `dist/model/lr-weights.js`, 2.2 MB (about 450 KB when the server compresses it) |
| Clause risk (low / medium / high) | Same logistic regression + legal-rule lexicon (hybrid) | Browser | same file |
| Fallback while the weights load | Multinomial Naive Bayes, trained in the page in under a second | Browser | inside `index.html` |
| Scanned pages | Tesseract 5 LSTM, English + Kannada (`kan+eng`) | Browser (WebAssembly) | `dist/ocr/` |

Five-fold cross-validation on 467 hand-labelled clauses (`data/model_cv.json`):

| | Naive Bayes (old) | Logistic regression (now) |
|---|---|---|
| Topic accuracy | 71.5% | **76.4%** |
| Risk accuracy (with rules) | 70.0% | **73.9%** |
| High-risk recall | 93% | 91.4% |
| High-risk precision | 78.6% | **81.3%** |
| Medium-risk recall | 38% | **41.6%** |

On the real-style test documents (`data/gold`, `gold_blind`, `gold_blind2`) every problem clause is caught and every fair clause is left alone, and all fields are read correctly.

## Retraining

```
node tools/train_model.js      # trains, writes dist/model/lr-weights.js and data/model_cv.json (about 2 minutes)
python build.py                # runs the line above automatically; reuses the cache if nothing changed
```

To add training data, add lines `topic|risk|clause text` to `data/clauses_raw.txt` and rebuild.

## Trying InLegalBERT and MuRIL (needs a GPU)

These models cannot be downloaded in our build environment, so run `training/train_inlegalbert_muril.ipynb` on Google Colab (T4 GPU, about 30–60 minutes). It:

1. Fine-tunes **InLegalBERT** (`law-ai/InLegalBERT`, MIT) for topic and risk with the same 5-fold split, and saves `oof_inlegalbert.csv`.
2. Translates every clause to Kannada with **IndicTrans2** and fine-tunes **MuRIL** (`google/muril-base-cased`) on English + Kannada.
3. Exports the final models as int8 ONNX.

Then, back here:

```
node tools/hybrid_with_bert.js oof_inlegalbert.csv
```

This prints BERT alone, BERT + FinePrint's legal rules, and the current browser model side by side. Switch only if BERT + rules beats the browser model by 2 points or more without losing high-risk recall.

### Plugging an exported model into the site

1. Unzip `fineprint_models.zip` into `dist/models/` (e.g. `dist/models/inlegalbert-risk/onnx/model_quantized.onnx`, about 110 MB per model).
2. Bundle Transformers.js locally (no CDN; the artifact page blocks outside scripts) and load the model with `pipeline('text-classification', 'models/inlegalbert-risk', { local_files_only: true })`.
3. In `src/engine.js`, give `hybridRisk` the BERT probabilities in place of `m.lrRisk.predict(...)`; the rule lexicon and thresholds stay the same.
4. Keep the logistic regression as the fallback for phones and slow connections; 110 MB is a lot to download.
