"""Builds the single-file website (dist/index.html) and the CSV dataset.

Usage:  python build.py
"""
import csv, json, pathlib, subprocess

ROOT = pathlib.Path(__file__).parent
# 0. train the logistic-regression model (reuses the cache when data and engine are unchanged)
subprocess.run(["node", str(ROOT / "tools" / "train_model.js")], check=True)
lr_js = (ROOT / "dist" / "model" / "lr-weights.js").read_text(encoding="utf-8")
model_cv = json.loads((ROOT / "data" / "model_cv.json").read_text(encoding="utf-8"))
raw = (ROOT / "data" / "clauses_raw.txt").read_text(encoding="utf-8")

# 1. dataset as CSV (for the Python notebook / report)
rows = []
for line in raw.splitlines():
    line = line.strip()
    if not line or line.startswith("#"):
        continue
    category, risk, text = line.split("|", 2)
    rows.append({"text": text, "category": category, "risk": risk})
with open(ROOT / "data" / "clauses.csv", "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=["text", "category", "risk"])
    w.writeheader()
    w.writerows(rows)

# 2. sample documents
labels = {"rental": "Rental agreement", "loan": "Instant loan app", "app": "Photo app T&C", "job": "Job offer letter"}
samples = {k: {"label": v, "text": (ROOT / "data" / "samples" / f"{k}.txt").read_text(encoding="utf-8")} for k, v in labels.items()}

data_js = "const FP_DATA = " + json.dumps({"dataset": raw, "samples": samples, "cv": model_cv}, ensure_ascii=False) + ";\n" + lr_js
engine_js = (ROOT / "src" / "engine.js").read_text(encoding="utf-8")
html = (ROOT / "src" / "site.html").read_text(encoding="utf-8")
public_data = "const FP_DATA = " + json.dumps({"dataset": raw}, ensure_ascii=False) + ";"
site_js = (ROOT / "src" / "site.js").read_text(encoding="utf-8").replace("/*__READERS__*/", (ROOT / "src" / "parts" / "readers.js").read_text(encoding="utf-8"))
html = html.replace("/*__ENGINE__*/", engine_js.replace("</script", "<\\/script")).replace("/*__DATA__*/", public_data.replace("</", "<\\/")).replace("/*__SITEJS__*/", site_js.replace("</script", "<\\/script"))

# 3. bundle the document readers so uploads work offline (pdf.js runs its worker on the main thread)
import re
NM = pathlib.Path("/opt/npm-tools/node_modules")
LIB = ROOT / "lib"
LIB.mkdir(exist_ok=True)
for src, dst in [(NM / "pdfjs-dist/legacy/build/pdf.min.mjs", "pdf.min.mjs"),
                 (NM / "pdfjs-dist/legacy/build/pdf.worker.min.mjs", "pdf.worker.min.mjs"),
                 (NM / "jszip/dist/jszip.min.js", "jszip.min.js")]:
    if src.exists():
        (LIB / dst).write_bytes(src.read_bytes())
pdfjs = (LIB / "pdf.min.mjs").read_text(encoding="utf-8")
m = re.search(r"export\{([^}]*)\};?\s*$", pdfjs)
names = {}
for part in m.group(1).split(","):
    bits = part.strip().split(" as ")
    names[bits[-1].strip()] = bits[0].strip()
pdfjs += f";window.pdfjsLib={{getDocument:{names['getDocument']},GlobalWorkerOptions:{names['GlobalWorkerOptions']},version:{names['version']}}};"
worker = (LIB / "pdf.worker.min.mjs").read_text(encoding="utf-8")
jszip = (LIB / "jszip.min.js").read_text(encoding="utf-8")
safe = lambda js: js.replace("</script", "<\\/script")
compat = (ROOT / "src/parts/compat.js").read_text(encoding="utf-8")
html = html.replace("/*__COMPAT__*/", safe(compat)).replace("/*__JSZIP__*/", safe(jszip)).replace("/*__PDFWORKER__*/", safe(worker)).replace("/*__PDFJS__*/", safe(pdfjs))

out = ROOT / "dist"
out.mkdir(exist_ok=True)
college = ROOT / "src" / "app_college.html"
if college.exists():   # the original project version with "Under the hood" and model evaluation, for the viva
    c = college.read_text(encoding="utf-8")
    c = c.replace("/*__ENGINE__*/", engine_js.replace("</script", "<\\/script")).replace("/*__DATA__*/", data_js.replace("</", "<\\/"))
    c = c.replace("/*__COMPAT__*/", safe(compat)).replace("/*__JSZIP__*/", safe(jszip)).replace("/*__PDFWORKER__*/", safe(worker)).replace("/*__PDFJS__*/", safe(pdfjs))
    (out / "fineprint_project_demo.html").write_text(c, encoding="utf-8")
out.mkdir(exist_ok=True)
(out / "index.html").write_text(html, encoding="utf-8")
print(f"Built dist/index.html ({len(html)//1024} KB) with {len(rows)} labelled clauses")

# 4. OCR: engine (tesseract.js-core, Apache-2.0), our worker, and English language data, shipped in dist/ocr
import gzip, shutil, base64
ocr_dir = out / "ocr"
if ocr_dir.exists():
    shutil.rmtree(ocr_dir)
ocr_dir.mkdir()
src_lang = pathlib.Path("/usr/share/tesseract-ocr/5/tessdata/eng.traineddata")
if src_lang.exists():
    shutil.copy(src_lang, LIB / "eng.traineddata")
gz = gzip.compress((LIB / "eng.traineddata").read_bytes(), 9)
(ocr_dir / "eng-data.js").write_text("self.FP_ENG_GZ_B64=" + json.dumps(base64.b64encode(gz).decode()) + ";", encoding="utf-8")
kgz = gzip.compress((LIB / "ocr" / "kan.traineddata").read_bytes(), 9)
(ocr_dir / "kan-data.js").write_text("self.FP_KAN_GZ_B64=" + json.dumps(base64.b64encode(kgz).decode()) + ";", encoding="utf-8")
for f in ["tesseract-core-simd-lstm.js", "tesseract-core-simd-lstm.wasm", "tesseract-core-simd-lstm.wasm.js", "tesseract-core-lstm.wasm.js", "LICENSE-tesseract.js-core.txt", "LICENSE-tessdata.txt"]:
    shutil.copy(LIB / "ocr" / f, ocr_dir / f)
shutil.copy(ROOT / "src" / "ocr-worker.js", ocr_dir / "ocr-worker.js")
print("OCR folder:", sum(f.stat().st_size for f in ocr_dir.iterdir()) // 1024, "KB")
