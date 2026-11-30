"""
FinePrint (Python version)
--------------------------
Trains and evaluates the clause classifiers with scikit-learn and runs the hybrid
risk analysis on any contract text.

    pip install scikit-learn pandas matplotlib
    python fineprint.py                         # evaluate models + analyse the sample rental agreement
    python fineprint.py path/to/contract.pdf    # analyse your own contract (.pdf, .docx or .txt)

The browser version (index.html) implements the same pipeline from scratch in JavaScript.
"""
import math
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import CountVectorizer, TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import make_pipeline
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "clauses.csv"

# ---------------------------------------------------------------- preprocessing
STOP = set("""a an the and or of to in on at by for with from as is are was were be been being this that these those
it its into such which who whom whose shall will would may can could should must has have had do does did he she his
her him they them their there here we us our you your i me my so than then also each per same other said under over
upon after before during between both either herein hereto thereof whereas hereinafter mr ms mrs party parties
agreement day month""".split())


def normalise(text: str) -> str:
    t = text.lower()
    t = re.sub(r"(₹|\brs\.?|\binr\b)\s*[\d,]+(\.\d+)?(\s*(lakh|lakhs|crore|crores))?", " _money_ ", t)
    t = re.sub(r"\d+(\.\d+)?\s*%", " _pct_ ", t)
    t = re.sub(r"\d+([.,]\d+)*", " _num_ ", t)
    t = re.sub(r"[^a-z_\s]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def stem(w: str) -> str:
    """Light suffix-stripping stemmer (same rules as the JavaScript version)."""
    if len(w) < 4 or w.startswith("_"):
        return w
    if w.endswith("ies") and len(w) > 4:
        w = w[:-3] + "y"
    elif w.endswith("sses"):
        w = w[:-2]
    elif w.endswith("s") and not w.endswith(("us", "is", "ss")):
        w = w[:-1]
    w = re.sub(r"(ational|ation)$", "ate", w)
    w = re.sub(r"(iveness|ive)$", "", w)
    w = re.sub(r"(ments?|ness)$", "", w)
    if w.endswith("ing") and len(w) > 5:
        w = w[:-3]
    elif w.endswith("ed") and len(w) > 4:
        w = w[:-2]
    if w.endswith("able") and len(w) > 6:
        w = w[:-4]
    if len(w) > 1 and w[-1] == w[-2] and not w.endswith(("ll", "ss", "zz")):
        w = w[:-1]
    if w.endswith("e") and len(w) > 4:
        w = w[:-1]
    return w


def analyzer(text: str):
    toks = [stem(t) for t in normalise(text).split() if t not in STOP and len(t) > 1]
    return toks + [a + " " + b for a, b in zip(toks, toks[1:])]


# ---------------------------------------------------------------- rule lexicon (core subset)
# (pattern, weight, label). Positive = red flag, negative = protective.
LEXICON = [
    (r"sole (discretion|opinion)|deems? fit", 3, "One-sided power"),
    (r"without (any )?(prior |further )?notice", 3, "No warning"),
    (r"at any time", 2, "Any time"),
    (r"non-?refundable|not (be )?refundable|no refunds?\b", 3, "No refund"),
    (r"forfeit", 3, "Lose your money"),
    (r"without (assigning|giving) any reason|for any reason|unilaterally", 3, "No reason needed"),
    (r"indemnif", 2, "Pay their losses"),
    (r"whatsoever|of any nature|whatever the cause|even if", 2, "Very wide wording"),
    (r"not (be )?(responsible|liable)|no liability|in no event", 2, "Escapes blame"),
    (r"perpetual|irrevocable", 2, "Forever"),
    (r"third part(y|ies)|advertisers|(share|sell)\w* (your )?(personal )?(information|data)", 2, "Data shared"),
    (r"contact list|contacts|photo gallery|call logs", 3, "Phone access"),
    (r"automatically renew|auto-?renew", 2, "Auto-renewal"),
    (r"retrospective", 3, "Backdated"),
    (r"per day|compound", 2, "Charges pile up"),
    (r"without any (upper )?limit|unlimited|no maximum", 3, "No cap"),
    (r"conclusive proof|final and binding|waives? (the|his|her|your|all) (right|claims)|class action", 3, "Gives up rights"),
    (r"arbitrator appointed by the (lender|company|owner)", 3, "They pick the judge"),
    (r"lock-?in|\bbond\b|liquidated damages", 2, "Exit penalty"),
    (r"outside working hours|personal devices|passport|blank cheque", 3, "Overreach"),
    (r"in the background|continuously|indefinitely|microphone|sms messages|cameras inside|duplicate key", 3, "Surveillance"),
    (r"family members|friends|employer", 2, "Contacts others"),
    (r"modify these terms|revise the rate|increase the rent|may (change|increase|modify)", 2, "Can change the deal"),
    (r"entire outstanding|entire (security )?deposit|original loan amount|immediately due", 2, "On the full amount"),
    (r"structural|regardless of the (duration|condition)|irrespective of the condition", 2, "Unfair costs"),
    (r"shall not work for|same industry|personal devices|social media accounts", 2, "Controls your life"),
    (r"recovered from (his|her|your) salary|withhold salary", 2, "Salary cuts"),
    (r"overnight guests|opposite sex|non-vegetarian|without the prior approval", 2, "Personal life"),
    (r"convenient to the owner|after the new tenant|(ten|eight|six) months.? (rent|license fee)", 2, "Deposit trap"),
    (r"debit any (bank )?account|as many times as required|lock the premises", 3, "Self-help power"),
    (r"shall not object|not to file any complaint|shall not approach|permanently barred", 3, "Gives up rights"),
    (r"regardless of where|laws of (?!india)[a-z]+", 2, "Far-away disputes"),
    (r"(owner|landlord|company|lender) (shall|will) (carry out|repair|insure|compensate|be responsible|fix)", -2, "Duty on them"),
    (r"reasonable time|days.? (prior )?(written )?notice|at least \d+ days|in advance", -1, "Advance notice"),
    (r"consumer forum|grievance officer|statutory rights|laws of india", -1, "Way to complain"),
    (r"either party", -1, "Applies to both"),
    (r"mutual(ly)? (consent|agreement)|by both parties", -2, "Needs both to agree"),
    (r"normal wear and tear", -2, "Wear and tear excluded"),
    (r"within \d+ days", -1, "Clear deadline"),
    (r"do(es)? not (sell|share)|withdraw consent|opt-in", -2, "Your control"),
]
READER = re.compile(r"\b(you|the (tenant|lessee|licensee|borrower|user|customer|employee|student))\b (may|can|is entitled to|has the right to)\b")
FLIP = {"No warning", "Any time", "No reason needed"}


def lexicon(text: str):
    t = text.lower()
    reader_has_power = bool(READER.search(t))
    hits = []
    for pat, w, label in LEXICON:
        if re.search(pat, t):
            if label in FLIP and reader_has_power:
                w, label = -1, "Your flexibility"
            hits.append((label, w))
    total = sum(w for _, w in hits)
    part = 1 - math.exp(-total / 3) if total > 0 else -min(0.3, 0.12 * -total)
    return hits, total, part


# ---------------------------------------------------------------- models
def risk_analyzer(text: str):
    """Words + rule-hit tokens, so the statistical model can learn how much to trust each kind of rule."""
    toks = analyzer(text)
    for label, w in lexicon(text)[0]:
        tag = "LEX_good" if w < 0 else "LEX_strong" if w >= 3 else "LEX_weak"
        toks += [tag] * 3
    return toks


def make_model(kind: str, risk: bool = False):
    an = risk_analyzer if risk else analyzer
    # Naive Bayes works on raw counts (as in the browser version); the others on TF-IDF
    vec = CountVectorizer(analyzer=an) if kind == "Naive Bayes" else TfidfVectorizer(analyzer=an, sublinear_tf=True)
    clf = {"Naive Bayes": MultinomialNB(alpha=0.3),
           "Logistic Regression": LogisticRegression(C=10, max_iter=3000),
           "Linear SVM": LinearSVC(C=1.0)}[kind]
    return make_pipeline(vec, clf)


def hybrid_level(p_high, p_med, lex_part, w=0.5, t_med=0.2, t_high=0.45):
    score = max(0.0, min(1.0, w * (p_high + 0.5 * p_med) + (1 - w) * lex_part))
    return ("high" if score >= t_high else "medium" if score >= t_med else "low"), score


def evaluate(df: pd.DataFrame):
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    print(f"Dataset: {len(df)} clauses | {df.category.nunique()} topics | risk: {df.risk.value_counts().to_dict()}\n")
    print("5-fold cross-validated accuracy")
    print(f"{'Model':22s}{'Topic':>8s}{'Risk':>8s}")
    for kind in ["Naive Bayes", "Logistic Regression", "Linear SVM"]:
        a = (cross_val_predict(make_model(kind), df.text, df.category, cv=cv) == df.category).mean()
        b = (cross_val_predict(make_model(kind), df.text, df.risk, cv=cv) == df.risk).mean()
        print(f"{kind:22s}{a:8.1%}{b:8.1%}")

    # hybrid risk: NB probabilities + lexicon
    probs = cross_val_predict(make_model("Naive Bayes", risk=True), df.text, df.risk, cv=cv, method="predict_proba")
    classes = sorted(df.risk.unique())  # ['high', 'low', 'medium']
    ih, im = classes.index("high"), classes.index("medium")
    lex_parts = [lexicon(t)[2] for t in df.text]
    lex_only = ["high" if lexicon(t)[1] >= 3 else "medium" if lexicon(t)[1] >= 1 else "low" for t in df.text]
    hyb = [hybrid_level(p[ih], p[im], lp)[0] for p, lp in zip(probs, lex_parts)]
    print(f"{'Rule lexicon only':22s}{'':8s}{np.mean(np.array(lex_only) == df.risk):8.1%}")
    print(f"{'Hybrid (NB + rules)':22s}{'':8s}{np.mean(np.array(hyb) == df.risk):8.1%}\n")
    print("Hybrid risk detector, per class:")
    print(classification_report(df.risk, hyb, digits=2))

    topic_pred = cross_val_predict(make_model("Linear SVM"), df.text, df.category, cv=cv)
    labels = sorted(df.category.unique())
    cm = confusion_matrix(df.category, topic_pred, labels=labels)
    try:
        import matplotlib.pyplot as plt
        fig, ax = plt.subplots(figsize=(8, 7))
        ax.imshow(cm, cmap="Blues")
        ax.set_xticks(range(len(labels)), labels, rotation=60, ha="right")
        ax.set_yticks(range(len(labels)), labels)
        for i in range(len(labels)):
            for j in range(len(labels)):
                if cm[i, j]:
                    ax.text(j, i, cm[i, j], ha="center", va="center", color="white" if cm[i, j] > cm.max() / 2 else "black", fontsize=8)
        ax.set_xlabel("Predicted topic"); ax.set_ylabel("True topic"); ax.set_title("Topic classifier (Linear SVM), 5-fold CV")
        fig.tight_layout(); fig.savefig(ROOT / "python" / "confusion_matrix.png", dpi=150)
        print("Saved python/confusion_matrix.png")
    except ImportError:
        print(pd.DataFrame(cm, index=labels, columns=labels))


def analyse(text: str, df: pd.DataFrame):
    topic = make_model("Linear SVM").fit(df.text, df.category)
    risk = make_model("Naive Bayes", risk=True).fit(df.text, df.risk)
    classes = list(risk.classes_)
    text = re.sub(r"([.;:])\s+(\d{1,2}[.)])\s+(?=[A-Z])", r"\1\n\2 ", text)   # clauses run together on one line
    parts = [p.strip() for p in re.split(r"\n\s*(?=\d+[.)]\s)", text) if len(p.split()) >= 4]
    print(f"\n{'#':>3}  {'Topic':13s}{'Risk':8s}{'Score':>6s}  Red flags")
    for i, clause in enumerate(parts):
        p = risk.predict_proba([clause])[0]
        hits, _, lp = lexicon(clause)
        level, score = hybrid_level(p[classes.index("high")], p[classes.index("medium")], lp)
        flags = ", ".join(l for l, w in hits if w > 0)
        print(f"{i:>3}  {topic.predict([clause])[0]:13s}{level:8s}{score:6.2f}  {flags}")


def read_document(path: Path) -> str:
    """Read .txt, .docx (standard library only) or .pdf (needs: pip install pypdf)."""
    suffix = path.suffix.lower()
    if suffix == ".docx":
        import zipfile
        import xml.etree.ElementTree as ET
        W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        root = ET.fromstring(zipfile.ZipFile(path).read("word/document.xml"))
        paras, n = [], 0
        for p in root.iter(W + "p"):
            text = "".join(t.text or "" for t in p.iter(W + "t")).strip()
            if not text:
                continue
            style = p.find(f"{W}pPr/{W}pStyle")
            numbered = p.find(f"{W}pPr/{W}numPr") is not None or (style is not None and "List" in style.get(W + "val", ""))
            if numbered and not re.match(r"\d+[.)]", text):
                n += 1
                text = f"{n}. {text}"
            paras.append(text)
        return "\n\n".join(paras)
    if suffix == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            sys.exit("Reading PDFs needs pypdf:  pip install pypdf")
        return "\n\n".join(page.extract_text() or "" for page in PdfReader(path).pages)
    return path.read_text(encoding="utf-8")


if __name__ == "__main__":
    df = pd.read_csv(DATA)
    evaluate(df)
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "samples" / "rental.txt"
    print(f"\nAnalysing {path.name}")
    analyse(read_document(path), df)
