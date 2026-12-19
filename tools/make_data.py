"""Regenerate assets/data/*.json and assets/fig/*.png from a clone of
https://github.com/russolsen/ham_radio_question_pool (Apache-2.0).

    git clone --depth 1 https://github.com/russolsen/ham_radio_question_pool /tmp/pool
    python3 tools/make_data.py /tmp/pool

Needs pdftotext (poppler-utils) and Pillow. Subelement and group titles are parsed from the
official NCVEC PDFs in the clone's working/ folder, and every question and answer is checked
against that PDF text. When NCVEC publishes a new pool, update POOLS below first.
"""
import glob, json, os, re, subprocess, sys, tempfile
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets")

POOLS = [
    dict(key="tech", letter="T", dir="technician-2026-2030", name="Technician", element="Element 2",
         valid=["2026-07-01", "2030-06-30"], examSize=35, pass_=26,
         source="NCVEC 2026–2030 Technician pool · Feb 19, 2026 revision"),
    dict(key="general", letter="G", dir="general-2023-2027", name="General", element="Element 3",
         valid=["2023-07-01", "2027-06-30"], examSize=35, pass_=26,
         source="NCVEC 2023–2027 General pool · 6th errata, Feb 4, 2026"),
    dict(key="extra", letter="E", dir="extra-2024-2028", name="Extra", element="Element 4",
         valid=["2024-07-01", "2028-06-30"], examSize=50, pass_=37,
         source="NCVEC 2024–2028 Extra pool · 4th errata, Feb 4, 2026"),
]
SMALL = {"and", "of", "the", "for", "in", "on", "to", "a", "an", "or"}
JUNK = re.compile(r"\s+\d{4}-\d{4} (Technician|General|Extra) Class.*$")


def tc(s):
    w = s.lower().split()
    return " ".join(x if (i and x in SMALL) else (x.upper() if x in {"rf", "fcc"} else x[:1].upper() + x[1:]) for i, x in enumerate(w))


def norm(s):
    s = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace("–", "-").replace("—", "-")
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def fix(s):
    return re.sub(r"\s+", " ", s).strip()


def syllabus(txt, L):
    """Subelement + group titles from the syllabus block that precedes the questions."""
    lines = txt.split("\n")
    hd = [(i, bool(re.search(r"\d+\s+Questions\s*$", l))) for i, l in enumerate(lines) if re.match(rf"\s*SUBELEMENT {L}1\b", l)]
    b = next(i for i, has in hd if not has)
    a = max(i for i, has in hd if has and i < b)
    subs, groups, cur = [], {}, None
    for l in lines[a:b]:
        s = l.strip()
        m = re.match(rf"SUBELEMENT ({L}\d)\s*[-–]\s*(.+?)\s*[-–]?\s*\[(\d+) Exam Questions?\s*[-–]\s*(\d+) Groups?\]", s, re.I)
        if m:
            subs.append({"id": m[1], "title": tc(m[2].strip(" -–")), "examQ": int(m[3]), "groups": int(m[4])})
            cur = None
            continue
        m = re.match(rf"({L}\d[A-Z])\s*[-–]?\s*(.+)", s)
        if m and len(m[1]) == 3:
            cur = m[1]
            groups[cur] = m[2].strip()
            continue
        if s == "":
            cur = None
            continue
        if cur and not s.startswith("SUBELEMENT") and not re.match(r"^\d+ Questions?$", s):
            groups[cur] += " " + s
    return subs, {g: JUNK.sub("", fix(t)) for g, t in groups.items()}


def main(repo):
    os.makedirs(os.path.join(OUT, "data"), exist_ok=True)
    os.makedirs(os.path.join(OUT, "fig"), exist_ok=True)
    for P in POOLS:
        pdf = glob.glob(os.path.join(repo, "working", P["dir"], "*.pdf"))
        assert len(pdf) == 1, pdf
        with tempfile.TemporaryDirectory() as td:
            subprocess.run(["pdftotext", "-layout", pdf[0], os.path.join(td, "p.txt")], check=True)
            txt = open(os.path.join(td, "p.txt"), encoding="utf-8").read()
        subs_raw, groups = syllabus(txt, P["letter"])
        raw = json.load(open(os.path.join(repo, P["dir"], P["dir"] + ".json"), encoding="utf-8"))
        subs = []
        for sub in subs_raw:
            gs = sorted(g for g in groups if g[:2] == sub["id"])
            assert len(gs) == sub["groups"] == sub["examQ"], (sub, gs)
            subs.append({"id": sub["id"], "title": sub["title"], "groups": gs})
        ntxt, qs = norm(txt), []
        for q in raw:
            assert len(q["answers"]) == 4 and 0 <= q["correct"] < 4, q["id"]
            assert norm(q["question"]) in ntxt and all(norm(a) in ntxt for a in q["answers"]), "not in PDF: " + q["id"]
            item = {"id": q["id"], "q": fix(q["question"]), "a": [fix(a) for a in q["answers"]], "c": q["correct"]}
            if q.get("refs"):
                item["r"] = fix(q["refs"])
            if q.get("figure"):
                item["f"] = q["figure"].rsplit(".", 1)[0]
            assert q["id"][:3] in groups, q["id"]
            qs.append(item)
        assert len({q["id"] for q in qs}) == len(qs)
        out = {"key": P["key"], "name": P["name"], "element": P["element"], "valid": P["valid"],
               "examSize": P["examSize"], "pass": P["pass_"], "source": P["source"],
               "subs": subs, "groups": groups, "qs": qs}
        assert sum(len(x["groups"]) for x in subs) == P["examSize"]
        head = json.dumps({k: v for k, v in out.items() if k != "qs"}, ensure_ascii=False)
        body = ",\n".join(json.dumps(q, ensure_ascii=False) for q in qs)
        text = head[:-1] + ',\n"qs":[\n' + body + "\n]}\n"
        json.loads(text)
        open(os.path.join(OUT, "data", P["key"] + ".json"), "w", encoding="utf-8").write(text)
        print(P["key"], len(qs), "questions,", len(groups), "groups")
        for f in sorted(os.listdir(os.path.join(repo, P["dir"]))):
            if not f.endswith(".png"):
                continue
            im = Image.open(os.path.join(repo, P["dir"], f))
            if im.mode in ("RGBA", "LA", "P"):
                im = im.convert("RGBA")
                bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
                bg.alpha_composite(im)
                im = bg
            im = im.convert("L")
            w, h = im.size
            if max(w, h) > 1400:
                k = 1400 / max(w, h)
                im = im.resize((round(w * k), round(h * k)), Image.LANCZOS)
            im.quantize(colors=16).save(os.path.join(OUT, "fig", f))
            print("  fig", f)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
