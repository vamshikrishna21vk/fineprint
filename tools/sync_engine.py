"""Copies src/parts/{kannada,records,landcheck}.js into src/engine.js (between the Kannada header and the API block)."""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
p = ROOT / "src" / "engine.js"; s = p.read_text(encoding="utf-8")
a = s.index("  /* ---------------- 15. Kannada"); b = s.index("\n  const API = {")
parts = "\n".join((ROOT / "src" / "parts" / f).read_text(encoding="utf-8").rstrip("\n") for f in ["kannada.js", "records.js", "landcheck.js"])
s = s[:a] + parts + "\n" + s[b:]
import re
s = re.sub(r"readRecord, knNorm, knTranslit[^\n]*", "readRecord, knNorm, knTranslit, landCheck, findLitigation, sameName, SEARCHES, litItem, LIT_KINDS", s, count=1)
p.write_text(s, encoding="utf-8"); print("engine synced")
