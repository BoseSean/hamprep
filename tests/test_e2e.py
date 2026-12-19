"""End-to-end test of the built site in docs/ (run python3 build.py first).
Needs Playwright with Chromium. Serves docs/ on 127.0.0.1:8765, studies, takes an exam,
checks persistence, reloads offline through the service worker, and checks the single-file build."""
import json, os, random, subprocess, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = f"{ROOT}/tests/shots"
CHROME = os.environ.get("CHROME_PATH")  # optional system Chrome; default: Playwright's Chromium
os.makedirs(SHOTS, exist_ok=True)
DATA = {k: {q["id"]: q for q in json.load(open(f"{ROOT}/assets/data/{k}.json"))["qs"]} for k in ["tech", "general", "extra"]}
XP = {k: json.load(open(f"{ROOT}/assets/explain/{k}.json", encoding="utf-8")) if os.path.exists(f"{ROOT}/assets/explain/{k}.json") else {}
      for k in ["tech", "general", "extra"]}
norm = lambda t: "".join(t.split())
POOLKEY = {"Technician": "tech", "General": "general", "Extra": "extra"}
random.seed(7)
OFFLINE_URL = "file://" + f"{ROOT}/docs/hamprep-offline.html"

srv = subprocess.Popen([sys.executable, "-m", "http.server", "8765", "--bind", "127.0.0.1"], cwd=f"{ROOT}/docs",
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
errors = []
results = []


def check(name, cond, extra=""):
    results.append((name, bool(cond), extra))
    print(("PASS " if cond else "FAIL ") + name + (" :: " + str(extra) if extra else ""))


def current_pool(page):
    return POOLKEY.get(page.locator(".seg button[aria-pressed=true]").inner_text().strip(), "tech")


def answer_current(page, pool, want_correct):
    qid = page.locator(".qmeta .qid").first.inner_text().strip()
    q = DATA[pool][qid]
    correct_text = q["a"][q["c"]]
    btns = page.locator(".ans button")
    texts = [btns.nth(i).locator(".tx").inner_text().strip() for i in range(4)]
    assert correct_text in texts, (qid, correct_text, texts)
    pos = texts.index(correct_text)
    if not want_correct:
        pos = random.choice([i for i in range(4) if i != pos])
    btns.nth(pos).click()
    return qid


try:
    with sync_playwright() as p:
        b = p.chromium.launch(**({"executable_path": CHROME, "args": ["--no-sandbox"]} if CHROME else {}))
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="zh-CN")
        page = ctx.new_page()
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append("PAGEERROR " + str(e)))

        page.goto("http://127.0.0.1:8765/")
        page.wait_for_selector(".gauge")
        check("home renders with gauge", page.locator(".gauge").count() == 1)
        page.wait_for_function("document.querySelector('#offpill') && document.querySelector('#offpill').textContent.includes('离线就绪')", timeout=30000)
        check("service worker cached everything (pill)", True, page.locator("#offpill").inner_text())
        check("aptitude starts at 0%", "0%" in page.locator(".gauge").get_attribute("aria-label"))
        page.screenshot(path=f"{SHOTS}/01_home_fresh.png")

        # ---- smart study: 40 answers, ~75% right ----
        page.locator("button.cta").click()
        page.wait_for_selector(".ans button")
        seen_ids = []
        # turn auto-advance off for deterministic clicking: use explicit next
        for i in range(40):
            page.wait_for_selector(".ans:not(.done) button")
            ok = random.random() < 0.75
            qid = answer_current(page, "tech", ok)
            seen_ids.append(qid)
            if i == 3 and not ok:
                pass
            page.wait_for_selector(".fb")
            fb = page.locator(".fb").inner_text()
            if ok != ("回答正确" in fb):
                check(f"feedback matches answer for {qid}", False, fb)
            if i == 5:
                page.screenshot(path=f"{SHOTS}/02_study_answered.png")
            if not ok and not os.path.exists(f"{SHOTS}/03_study_wrong.png"):
                xp = page.locator(".xp")
                check("explanation shown after a wrong answer", xp.count() == 1 and norm("".join(xp.locator("p").all_inner_texts())) == norm(XP["tech"][qid]), qid)
                page.screenshot(path=f"{SHOTS}/03_study_wrong.png", full_page=True)
            # auto-advance happens on correct; otherwise press next
            if ok:
                page.wait_for_function("!document.querySelector('.fb')", timeout=3000)
            else:
                page.locator("button[data-act=next]").click()
        sc = page.locator(".sc").inner_text()
        check("session counter counts 40", sc.endswith("/40"), sc)
        # missed questions should come back soon (within ~6 answers)
        page.locator("button[data-act=exit]").click()
        page.wait_for_selector(".gauge")
        banner = page.locator(".banner").first.inner_text()
        check("session summary banner on home", "40" in banner, banner)
        apt = page.locator(".gauge").get_attribute("aria-label")
        check("seen KPI updated", "已见" in page.locator(".kpi").first.inner_text(), page.locator(".kpi").first.inner_text())
        page.screenshot(path=f"{SHOTS}/04_home_after.png", full_page=True)

        # wrong answers re-queue quickly: start missed review
        missed_tile = page.locator("button[data-act=missed] small").inner_text()
        check("missed count shown", missed_tile.split()[0].isdigit() and int(missed_tile.split()[0]) > 0, missed_tile)

        # ---- expand a subelement, study a group ----
        page.locator("button.srow[data-id=T5]").click()
        page.wait_for_selector(".groups")
        page.screenshot(path=f"{SHOTS}/05_home_groups.png")
        page.locator(".groups button[data-act=grp][data-id=T5A]").click()
        page.wait_for_selector(".ans button")
        check("group session title", "T5A" in page.locator(".tb h1").inner_text(), page.locator(".tb h1").inner_text())
        ids = set()
        for i in range(14):
            page.wait_for_selector(".ans:not(.done) button")
            ids.add(answer_current(page, "tech", True))
            page.wait_for_function("!document.querySelector('.fb')", timeout=3000)
        check("group session only serves T5A", all(x.startswith("T5A") for x in ids), sorted(ids))
        page.keyboard.press("Escape")
        page.wait_for_selector(".gauge")

        # ---- flashcards ----
        page.locator("button[data-act=flash]").click()
        page.wait_for_selector("button[data-act=reveal]")
        page.screenshot(path=f"{SHOTS}/06_flash_front.png")
        page.locator("button[data-act=reveal]").click()
        page.wait_for_selector("button[data-act=fyes]")
        page.screenshot(path=f"{SHOTS}/07_flash_back.png")
        for i in range(5):
            page.locator("button[data-act=fyes]" if i % 2 == 0 else "button[data-act=fno]").click()
            page.wait_for_selector("button[data-act=reveal]")
            page.locator("button[data-act=reveal]").click()
        check("flash counter", page.locator(".sc").inner_text().endswith("/5"), page.locator(".sc").inner_text())
        page.locator("button[data-act=exit]").click()
        page.wait_for_selector(".gauge")

        # ---- practice exam ----
        page.locator("button[data-act=exam]").click()
        page.wait_for_selector("#enav")
        n = page.locator("#enav button").count()
        check("exam has 35 questions (one per group)", n == 35, n)
        groups = []
        for i in range(35):
            g = page.locator(".qmeta .gt").inner_text().strip()
            groups.append(g)
            # answer via data: need qid -> exam view hides id, so read correct by text match over the group's questions
            qtext = page.locator(".qt").inner_text().strip()
            cand = [q for q in DATA["tech"].values() if q["id"].startswith(g) and q["q"] == qtext]
            assert len(cand) == 1, (g, qtext)
            q = cand[0]
            btns = page.locator(".ans button")
            texts = [btns.nth(k).locator(".tx").inner_text().strip() for k in range(4)]
            pos = texts.index(q["a"][q["c"]])
            if i in (2, 9, 17, 30):
                pos = (pos + 1) % 4
            if i == 34:
                pass
            btns.nth(pos).click()
            if i == 10:
                page.screenshot(path=f"{SHOTS}/08_exam.png")
            if i < 34:
                page.wait_for_function(f"document.querySelector('.qno') && document.querySelector('.qno').textContent.includes('第 {i + 2} /')", timeout=3000)
        check("exam covers 35 distinct groups", len(set(groups)) == 35, len(set(groups)))
        page.locator("button[data-act=submit]").click()
        page.wait_for_selector(".dlg")
        page.screenshot(path=f"{SHOTS}/09_exam_submit_dialog.png")
        page.locator(".dlg .btn.pri").click()
        page.wait_for_selector(".res")
        score = page.locator(".res .score").inner_text()
        check("exam score 31/35", score.replace(" ", "").startswith("31/35"), score)
        check("exam pass label", "通过" in page.locator(".res .big").inner_text())
        page.screenshot(path=f"{SHOTS}/10_exam_result.png", full_page=True)
        wrong_n = page.locator("article.bq").count()
        check("exam wrong list has 4", wrong_n == 4, wrong_n)
        check("exam wrong list has explanations", page.locator("article.bq .xp").count() == wrong_n, page.locator("article.bq .xp").count())

        # ---- browse ----
        page.goto("http://127.0.0.1:8765/#browse")
        page.wait_for_selector("#blist")
        page.locator("#bq").fill("ohm")
        page.wait_for_timeout(400)
        cnt = page.locator("#bhead span").inner_text()
        check("browse search works", int(cnt.split()[0]) > 3, cnt)
        first = page.locator(".bq").first
        first.locator(".xpd summary").click()
        check("browse explanation opens without toggling the card",
              first.locator(".xpd").get_attribute("open") is not None and "rev" not in (first.get_attribute("class") or ""))
        page.screenshot(path=f"{SHOTS}/11_browse.png")
        page.locator(".bq .star").first.click()
        page.locator("#bq").fill("")
        page.wait_for_timeout(300)
        page.locator("button.chip[data-k=mark]").click()
        page.wait_for_timeout(200)
        check("marked filter shows 1", page.locator("#bhead span").inner_text().startswith("1 "), page.locator("#bhead span").inner_text())

        # ---- stats ----
        page.locator("nav.tabs button[data-v=stats]").click()
        page.wait_for_selector(".tiles")
        page.screenshot(path=f"{SHOTS}/12_stats.png", full_page=True)
        check("stats has exam record", page.locator(".erow").count() == 1)

        # ---- prefs + export ----
        page.locator("nav.tabs button[data-v=prefs]").click()
        page.wait_for_selector("#offbox .offst")
        page.screenshot(path=f"{SHOTS}/13_prefs.png", full_page=True)
        page.locator("button[data-act=export]").click()
        page.wait_for_selector(".dlg textarea")
        exported = page.locator(".dlg textarea").input_value()
        ex = json.loads(exported)
        check("export contains tech progress", ex["app"] == "hamprep" and ex["pools"]["tech"]["tick"] > 90, ex["pools"]["tech"]["tick"])
        page.locator(".dlg .btn", has_text="关闭").click()

        # ---- persistence across reload ----
        page.goto("http://127.0.0.1:8765/#home")
        page.wait_for_selector(".gauge")
        seen_before = page.locator(".kpi").first.inner_text()
        page.reload()
        page.wait_for_selector(".gauge")
        check("progress persists after reload", page.locator(".kpi").first.inner_text() == seen_before, seen_before)
        apt_online = page.locator(".gauge").get_attribute("aria-label")

        # ---- OFFLINE ----
        ctx.set_offline(True)
        page.reload()
        page.wait_for_selector(".gauge", timeout=10000)
        check("app loads offline from SW cache", page.locator(".gauge").get_attribute("aria-label") == apt_online, apt_online)
        page.locator(".seg button[data-k=extra]").click()
        page.wait_for_selector(".gauge")
        check("switch to Extra offline", "Extra" in page.locator(".foot").inner_text())
        # figure question offline
        page.goto("http://127.0.0.1:8765/#browse")
        page.wait_for_selector("#blist")
        page.locator("#bq").fill("figure E9-1")
        page.wait_for_timeout(400)
        page.locator("button.figt").first.click()
        page.wait_for_selector(".zoom img")
        page.wait_for_function("document.querySelector('.zoom img').complete && document.querySelector('.zoom img').naturalWidth > 0", timeout=5000)
        check("figure image loads offline", True)
        page.screenshot(path=f"{SHOTS}/14_offline_figure.png")
        page.keyboard.press("Escape")
        ctx.set_offline(False)

        # ---- dark mode ----
        page.emulate_media(color_scheme="dark")
        page.goto("http://127.0.0.1:8765/#home")
        page.locator(".seg button[data-k=tech]").click()
        page.wait_for_selector(".gauge")
        page.screenshot(path=f"{SHOTS}/15_home_dark.png")
        page.locator("button.cta").click()
        page.wait_for_selector(".ans button")
        answer_current(page, "tech", False)
        page.wait_for_selector(".fb")
        page.screenshot(path=f"{SHOTS}/16_study_dark.png")
        page.emulate_media(color_scheme="light")

        # ---- desktop width ----
        ctx.close()

        # ---- single file ----
        ctx2 = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx2.new_page()
        pg.on("pageerror", lambda e: errors.append("SINGLE PAGEERROR " + str(e)))
        pg.on("console", lambda m: m.type == "error" and errors.append("SINGLE " + m.text))
        pg.goto(OFFLINE_URL)
        pg.wait_for_selector(".gauge")
        pg.wait_for_function("document.querySelector('#offpill').textContent.includes('离线单文件')")
        check("single-file renders + offline pill", True, pg.locator("#offpill").inner_text())
        pg.locator(".seg button[data-k=general]").click()
        pg.wait_for_selector(".gauge")
        pg.locator("button.cta").click()
        pg.wait_for_selector(".ans button")
        answer_current(pg, "general", True)
        pg.wait_for_timeout(1200)
        pg.goto(OFFLINE_URL + "#browse")
        pg.wait_for_selector("#blist")
        pg.locator("#bq").fill("G7-1")
        pg.wait_for_timeout(300)
        pg.locator("button.figt").first.click()
        pg.wait_for_function("document.querySelector('.zoom img').complete && document.querySelector('.zoom img').naturalWidth > 0", timeout=5000)
        check("single-file figure (data URI) loads", True)
        nx = pg.evaluate("['tech','general','extra'].reduce((n, k) => n + HAMPREP_DATA[k].qs.filter(q => q.x).length, 0)")
        check("single-file carries every explanation in assets/explain", nx == sum(len(v) for v in XP.values()), nx)
        pg.reload()
        pg.wait_for_selector("#blist")
        pg.goto(OFFLINE_URL + "#home")
        pg.wait_for_selector(".gauge")
        check("single-file remembers pool + progress", pg.locator(".seg button[aria-pressed=true]").inner_text() == "General" and pg.locator(".kpi").first.inner_text().startswith("0%") is False or "1/423" in pg.locator(".kpi").first.inner_text(), pg.locator(".kpi").first.inner_text())
        pg.screenshot(path=f"{SHOTS}/17_single_file.png")
        ctx2.close()
        b.close()
finally:
    srv.terminate()

print("\nconsole errors:", errors)
fails = [r for r in results if not r[1]]
print(f"{len(results) - len(fails)}/{len(results)} checks passed")
