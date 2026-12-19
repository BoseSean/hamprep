"""Build HamPrep from src/ + assets/.

  docs/                       the PWA that GitHub Pages serves; the service worker precaches all of it
  docs/hamprep-offline.html   one self-contained file (data, figures, font inlined), offered as a download
  dist/hamprep-pwa.zip        the PWA alone, index.html at the archive root (for other static hosts)

  python3 build.py            standard library only
  python3 build.py --icons    also re-render assets/icons from src/icon.svg (needs Playwright + Chromium;
                              set CHROME_PATH to use a system Chrome)

After changing anything in src/ or assets/, rebuild and commit docs/. The service worker's cache
name is a hash of the site files, so installed copies only update when docs/ changes.
"""
import base64, hashlib, json, os, re, shutil, sys, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC, ASSETS = os.path.join(ROOT, "src"), os.path.join(ROOT, "assets")
SITE, DIST = os.path.join(ROOT, "docs"), os.path.join(ROOT, "dist")
POOLS = ["tech", "general", "extra"]
OFFLINE = "hamprep-offline.html"


def b64(path):
    return base64.b64encode(open(path, "rb").read()).decode()


def render_icons():
    from playwright.sync_api import sync_playwright
    svg = open(os.path.join(SRC, "icon.svg"), encoding="utf-8").read()
    out = os.path.join(ASSETS, "icons")
    os.makedirs(out, exist_ok=True)
    with sync_playwright() as p:
        exe = os.environ.get("CHROME_PATH")
        b = p.chromium.launch(**({"executable_path": exe, "args": ["--no-sandbox"]} if exe else {}))
        for name, size in [("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)]:
            pg = b.new_page(viewport={"width": size, "height": size})
            pg.set_content('<html><body style="margin:0">' + svg.replace("<svg ", f"<svg width={size} height={size} ", 1) + "</body></html>")
            pg.screenshot(path=os.path.join(out, name), clip={"x": 0, "y": 0, "width": size, "height": size})
            pg.close()
        b.close()


def pool_data(k):
    """assets/data/<k>.json with assets/explain/<k>.json merged in as each question's "x" (讲解)."""
    p = json.load(open(os.path.join(ASSETS, "data", k + ".json"), encoding="utf-8"))
    xp = os.path.join(ASSETS, "explain", k + ".json")
    xs = json.load(open(xp, encoding="utf-8")) if os.path.exists(xp) else {}
    for q in p["qs"]:
        if xs.get(q["id"]):
            q["x"] = xs[q["id"]]
    missing = sum(1 for q in p["qs"] if "x" not in q)
    if missing:
        print(f"warning: {k}: {missing} of {len(p['qs'])} questions have no explanation")
    return p


def dump_pool(p):
    """Same layout as assets/data: header on one line, one question per line."""
    head = json.dumps({k: v for k, v in p.items() if k != "qs"}, ensure_ascii=False)
    return head[:-1] + ',\n"qs":[\n' + ",\n".join(json.dumps(q, ensure_ascii=False) for q in p["qs"]) + "\n]}\n"


def site_files():
    out = []
    for dp, dirs, fs in os.walk(SITE):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for f in fs:
            rel = os.path.relpath(os.path.join(dp, f), SITE).replace(os.sep, "/")
            if not f.startswith(".") and rel not in ("sw.js", OFFLINE):
                out.append(rel)
    return sorted(out)


def build():
    if "--icons" in sys.argv:
        render_icons()
    shutil.rmtree(SITE, ignore_errors=True)
    os.makedirs(SITE)
    for sub in ["fig", "fonts", "icons"]:
        shutil.copytree(os.path.join(ASSETS, sub), os.path.join(SITE, sub))
    os.makedirs(os.path.join(SITE, "data"))
    pools = {k: pool_data(k) for k in POOLS}
    for k, p in pools.items():
        open(os.path.join(SITE, "data", k + ".json"), "w", encoding="utf-8").write(dump_pool(p))
    for f in ["index.html", "app.js"]:
        shutil.copy(os.path.join(SRC, f), SITE)
    shutil.copy(os.path.join(ASSETS, "LICENSE-question-data.txt"), SITE)
    manifest = {
        "name": "HamPrep 离线刷题", "short_name": "HamPrep", "lang": "zh-CN",
        "description": "US amateur radio license exam trainer (Technician / General / Extra), works offline.",
        "start_url": "./", "scope": "./", "display": "standalone", "orientation": "any",
        "background_color": "#00463c", "theme_color": "#00463c",
        "icons": [
            {"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
            {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
            {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
        ],
    }
    json.dump(manifest, open(os.path.join(SITE, "manifest.webmanifest"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    # service worker: precache list + cache name derived from the site's contents
    files = site_files()
    h = hashlib.sha256()
    for f in files:
        h.update(f.encode())
        h.update(open(os.path.join(SITE, f), "rb").read())
    cache = "hamprep-" + h.hexdigest()[:10]
    assets = ["./"] + ["./" + f for f in files]
    sw = open(os.path.join(SRC, "sw.js"), encoding="utf-8").read()
    sw = sw.replace("'__CACHE__'", json.dumps(cache)).replace("__ASSETS__", json.dumps(assets, indent=1))
    open(os.path.join(SITE, "sw.js"), "w", encoding="utf-8").write(sw)
    open(os.path.join(SITE, ".nojekyll"), "w").close()  # serve files as-is on GitHub Pages

    os.makedirs(DIST, exist_ok=True)
    with zipfile.ZipFile(os.path.join(DIST, "hamprep-pwa.zip"), "w", zipfile.ZIP_DEFLATED) as z:
        for f in files + ["sw.js"]:
            z.write(os.path.join(SITE, f), f)

    # single self-contained file (written after the precache list, so it is a download, not part of the app)
    html = open(os.path.join(SRC, "index.html"), encoding="utf-8").read()
    html = re.sub(r'<link rel="manifest"[^>]*>\n', "", html)
    html = re.sub(r'<link rel="apple-touch-icon"[^>]*>\n', "", html)
    html = html.replace('href="icons/icon-192.png"', f'href="data:image/png;base64,{b64(os.path.join(ASSETS, "icons", "icon-192.png"))}"')
    for f in os.listdir(os.path.join(ASSETS, "fonts")):
        html = html.replace(f"url(fonts/{f})", f"url(data:font/woff2;base64,{b64(os.path.join(ASSETS, 'fonts', f))})")
    assert "url(fonts/" not in html
    data = pools
    figdir = os.path.join(ASSETS, "fig")
    figs = {f[:-4]: "data:image/png;base64," + b64(os.path.join(figdir, f)) for f in sorted(os.listdir(figdir)) if f.endswith(".png")}
    js_data = ("window.HAMPREP_DATA=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
               "window.HAMPREP_FIGS=" + json.dumps(figs, separators=(",", ":")) + ";").replace("</", "<\\/")
    app = open(os.path.join(SRC, "app.js"), encoding="utf-8").read()
    assert "</script" not in app.lower()
    tag = '<script src="app.js"></script>'
    assert tag in html
    html = html.replace(tag, f"<script>\n{js_data}\n</script>\n<script>\n{app}\n</script>")
    open(os.path.join(SITE, OFFLINE), "w", encoding="utf-8").write(html)

    size = sum(os.path.getsize(os.path.join(SITE, f)) for f in files)
    print(f"docs/: {len(assets)} precached URLs, {size // 1024} KB, cache {cache}")
    print(f"docs/{OFFLINE}: {os.path.getsize(os.path.join(SITE, OFFLINE)) // 1024} KB")
    print(f"dist/hamprep-pwa.zip: {os.path.getsize(os.path.join(DIST, 'hamprep-pwa.zip')) // 1024} KB")


if __name__ == "__main__":
    build()
