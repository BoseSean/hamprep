"""Explanations (讲解) for every question: split the pools into writing batches, check a batch, merge.

  python3 tools/explain.py split          write work/explain/in/<batch>.json (questions to explain)
  python3 tools/explain.py join <batch>   combine work/explain/parts/<group>.json (e.g. T5A.json) into out/<batch>.json
  python3 tools/explain.py check <batch>  validate work/explain/out/<batch>.json against its input
  python3 tools/explain.py merge          validate all batches, write assets/explain/<pool>.json
  python3 tools/explain.py merge --reviewed   same, but only the batches that have a review log (partial release)
  python3 tools/explain.py status         which batches are written / missing
  python3 tools/explain.py audit          validate assets/explain/ against assets/data/

The explanations are original text (see tools/explain_brief.md for the rules they were written to).
build.py merges assets/explain/<pool>.json into each question as the field "x".
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORK = os.path.join(ROOT, "work", "explain")
POOLS = {"T": "tech", "G": "general", "E": "extra"}
BATCHES = {
    "T1": ["T1"], "T2T3": ["T2", "T3"], "T4T9": ["T4", "T9"], "T5": ["T5"], "T6T7": ["T6", "T7"], "T8T0": ["T8", "T0"],
    "G1": ["G1"], "G2": ["G2"], "G3G0": ["G3", "G0"], "G4": ["G4"], "G5G6": ["G5", "G6"], "G7G8": ["G7", "G8"], "G9": ["G9"],
    "E1": ["E1"], "E2": ["E2"], "E3E0": ["E3", "E0"], "E4": ["E4"], "E5": ["E5"], "E6": ["E6"], "E7": ["E7"], "E8": ["E8"], "E9": ["E9"],
}
MIN_LEN, MAX_LEN = 25, 420

# Options are shuffled in the app, so an explanation must never point at an option by its letter.
LETTER_REF = re.compile(
    r"(选项|答案|选|项)\s*[(（]?[A-D][)）]?(?![A-Za-z0-9])"   # 选项 A, 答案是 B -> caught via 答案 below too
    r"|(?<![A-Za-z0-9])[A-D]\s*(是|为)?(正确|对的|错的)"           # C 是正确的
    r"|(?<![A-Za-z0-9])[A-D]\s*(选项|项)"                     # B 选项, C 项
    r"|答案(是|为)\s*[A-D](?![A-Za-z0-9])"
    r"|(第[一二三四1-4]个?(选项|答案|项))"                    # 第三个选项
)
MARKDOWN = re.compile(r"\*\*|`|^\s*(#|[-*•]\s)", re.M)
CJK = re.compile(r"[一-鿿]")


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def pool_questions():
    return {k: load(os.path.join(ROOT, "assets", "data", k + ".json"))["qs"] for k in POOLS.values()}


def text_problems(qid, x):
    out = []
    if not isinstance(x, str) or not x.strip():
        return [f"{qid}: empty or not a string"]
    n = len(x)
    if n < MIN_LEN: out.append(f"{qid}: too short ({n} chars)")
    if n > MAX_LEN: out.append(f"{qid}: too long ({n} chars, max {MAX_LEN})")
    if not CJK.search(x): out.append(f"{qid}: no Chinese text")
    m = LETTER_REF.search(x)
    if m: out.append(f"{qid}: refers to an option by letter/position: {m.group(0)!r} (options are shuffled; quote the option text instead)")
    if MARKDOWN.search(x): out.append(f"{qid}: Markdown found (plain text only)")
    if x.count("\n") > 2: out.append(f"{qid}: more than 3 paragraphs")
    return out


def check_map(expected_ids, got):
    probs = []
    if not isinstance(got, dict):
        return ["output is not a JSON object {id: text}"]
    missing = [i for i in expected_ids if i not in got]
    extra = [i for i in got if i not in set(expected_ids)]
    if missing: probs.append(f"missing {len(missing)} ids: {' '.join(missing[:20])}{' …' if len(missing) > 20 else ''}")
    if extra: probs.append(f"unexpected ids: {' '.join(extra[:20])}")
    for i in expected_ids:
        if i in got: probs += text_problems(i, got[i])
    return probs


def split():
    qs = [q for p in pool_questions().values() for q in p]
    os.makedirs(os.path.join(WORK, "in"), exist_ok=True)
    for b, subs in BATCHES.items():
        sel = [{k: q[k] for k in ("id", "q", "a", "c", "r", "f") if k in q} for q in qs if q["id"][:2] in subs]
        for q in sel:
            q["answer"] = q["a"][q["c"]]   # the official key, spelled out
        with open(os.path.join(WORK, "in", b + ".json"), "w", encoding="utf-8") as f:
            json.dump(sel, f, ensure_ascii=False, indent=1)
        print(f"{b}: {len(sel)} questions")


def check(b):
    qs = load(os.path.join(WORK, "in", b + ".json"))
    out = os.path.join(WORK, "out", b + ".json")
    if not os.path.exists(out):
        print(f"{b}: no output yet ({out})"); return False
    try:
        got = load(out)
    except json.JSONDecodeError as e:
        print(f"{b}: invalid JSON: {e}"); return False
    probs = check_map([q["id"] for q in qs], got)
    for p in probs: print(f"{b}: {p}")
    lens = [len(v) for v in got.values() if isinstance(v, str)] if isinstance(got, dict) else []
    if lens: print(f"{b}: {len(lens)}/{len(qs)} written, length min {min(lens)} / median {sorted(lens)[len(lens)//2]} / max {max(lens)} chars")
    print(f"{b}: {'OK' if not probs else str(len(probs)) + ' problem(s)'}")
    return not probs


def join(b):
    qs = load(os.path.join(WORK, "in", b + ".json"))
    groups = sorted({q["id"][:3] for q in qs})
    got, missing = {}, []
    for g in groups:
        p = os.path.join(WORK, "parts", g + ".json")
        if os.path.exists(p): got.update(load(p))
        else: missing.append(g)
    if missing: print(f"{b}: no parts yet for groups {' '.join(missing)}")
    order = [q["id"] for q in qs]
    out = {i: got[i] for i in order if i in got}
    out.update({i: v for i, v in got.items() if i not in out})
    os.makedirs(os.path.join(WORK, "out"), exist_ok=True)
    with open(os.path.join(WORK, "out", b + ".json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    return check(b)


def merge(reviewed_only=False):
    batches = [b for b in BATCHES if not reviewed_only or os.path.exists(os.path.join(WORK, "review", b + ".md"))]
    if not all([check(b) for b in batches]):
        sys.exit("not merged: fix the problems above")
    allx = {}
    for b in batches:
        allx.update(load(os.path.join(WORK, "out", b + ".json")))
    os.makedirs(os.path.join(ROOT, "assets", "explain"), exist_ok=True)
    for k, qs in pool_questions().items():
        m = {q["id"]: allx[q["id"]].strip() for q in qs if q["id"] in allx}
        if not m:
            continue
        with open(os.path.join(ROOT, "assets", "explain", k + ".json"), "w", encoding="utf-8") as f:
            json.dump(m, f, ensure_ascii=False, indent=0)
            f.write("\n")
        print(f"assets/explain/{k}.json: {len(m)}/{len(qs)} explanations")


def audit():
    bad = 0
    for k, qs in pool_questions().items():
        p = os.path.join(ROOT, "assets", "explain", k + ".json")
        if not os.path.exists(p):
            print(f"{k}: no {p}"); bad += 1; continue
        probs = check_map([q["id"] for q in qs], load(p))
        for x in probs: print(f"{k}: {x}")
        bad += len(probs)
        print(f"{k}: {'OK' if not probs else str(len(probs)) + ' problem(s)'}")
    sys.exit(1 if bad else 0)


def status():
    for b in BATCHES:
        out = os.path.join(WORK, "out", b + ".json")
        n = len(load(os.path.join(WORK, "in", b + ".json")))
        print(f"{b:6} {n:4} q  {'written' if os.path.exists(out) else '-'}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "split": split()
    elif cmd == "join" and len(sys.argv) > 2: sys.exit(0 if join(sys.argv[2]) else 1)
    elif cmd == "check" and len(sys.argv) > 2: sys.exit(0 if check(sys.argv[2]) else 1)
    elif cmd == "merge": merge("--reviewed" in sys.argv)
    elif cmd == "audit": audit()
    elif cmd == "status": status()
    else: sys.exit(__doc__)
