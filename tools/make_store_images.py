"""Renders the pictures for the store listings into store/.

    store/screenshot-1-on-a-website.png     1280x800  a signature drawn on a (made-up) signing page
    store/screenshot-2-my-signatures.png    1280x800  the Manage page, saved signatures
    store/screenshot-3-from-image.png       1280x800  importing a signature from an image
    store/screenshot-4-test-pad.png         1280x800  the test pad
    store/promo-small-440x280.png           440x280   the small promo tile of the Chrome Web Store

    pip install playwright
    python tools/make_store_images.py

The pages shown are the extension's real pages and scripts, run with a stand-in for the
browser's extension storage. Every signature in them is a made-up scribble computed below:
never put a real signature into these pictures.

Uses the installed Chrome, like the smoke test. Set CHROME_PATH to point at a specific binary.
"""
import importlib.util
import json
import math
import os
import pathlib

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
OUT = ROOT / "store"

spec = importlib.util.spec_from_file_location("smoke_test", ROOT / "tests" / "smoke_test.py")
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)  # for its stand-in of chrome.storage


def scribble(loops, height, lean=0.5, tail=0.0, n=260):
    """A row of joined-up loops of changing height, like nobody's handwriting in particular."""
    pts = []
    for i in range(n):
        t = i / (n - 1)
        a = t * loops * 2 * math.pi
        tall = height * (0.45 + 0.55 * abs(math.sin(t * math.pi * 1.7 + 0.4)))
        x = t * loops + lean * math.sin(a) * 0.55
        y = -tall * (0.5 - 0.5 * math.cos(a)) * (1.25 if i < n * 0.16 else 1)
        pts.append([x, y])
    if tail:
        x0, y0 = pts[-1]
        for i in range(1, 30):
            u = i / 29
            pts.append([x0 + u * tail, y0 + 0.9 * height * u * u - 0.25 * height * u])
    return pts


def norm(strokes):
    xs = [p[0] for s in strokes for p in s]
    ys = [p[1] for s in strokes for p in s]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    return w / h, [[[round((x - min(xs)) / w, 4), round((y - min(ys)) / h, 4)] for x, y in s] for s in strokes]


def signature(name, strokes, source):
    aspect, strokes = norm(strokes)
    return {"name": name, "strokes": strokes, "fit": True, "aspect": aspect, "source": source}


FULL = scribble(7, 1.0, tail=1.2)
UNDER = [[0.3 + 6.6 * i / 39, 0.42 + 0.1 * math.sin(i / 39 * math.pi)] for i in range(40)]
SIGS = [
    signature("Full signature", [FULL, UNDER], "image"),
    signature("Initials", [scribble(2, 1.0, lean=0.7, tail=0.5, n=120)], "drawn"),
    signature("Short signature", [scribble(4, 0.8, tail=0.8, n=180)], "drawn"),
]

# A made-up signing page. The extension's content script runs in it as it would on a website.
SITE = """<!DOCTYPE html><html><head><meta charset="utf-8"><title>Delivery confirmation</title><style>
  body { margin: 0; font: 15px/1.5 system-ui, sans-serif; background: #eef1f5; color: #1f2933; }
  header { background: #243b53; color: #fff; padding: 16px 40px; font-size: 18px; font-weight: 600; }
  main { max-width: 760px; margin: 34px auto; background: #fff; border-radius: 12px; padding: 30px 36px 34px; box-shadow: 0 2px 12px rgba(0,0,0,.08); }
  h1 { font-size: 22px; margin: 0 0 6px; } p { color: #52606d; margin: 0 0 18px; }
  dl { display: grid; grid-template-columns: 150px 1fr; gap: 6px 12px; margin: 0 0 22px; } dt { color: #829ab1; } dd { margin: 0; }
  label { font-weight: 600; display: block; margin-bottom: 8px; }
  canvas { width: 100%; height: 210px; border: 2px dashed #9fb3c8; border-radius: 10px; display: block; background: #fbfcfd; }
  .row { display: flex; gap: 10px; margin-top: 18px; } button { font: inherit; padding: 9px 20px; border-radius: 8px; border: 1px solid #bcccdc; background: #fff; }
  button.go { background: #2f855a; border-color: #2f855a; color: #fff; }
</style></head><body>
<header>Example Parcel Service</header>
<main>
  <h1>Delivery confirmation</h1>
  <p>Please sign to confirm that you received your parcel.</p>
  <dl><dt>Parcel</dt><dd>EX 4471 2068</dd><dt>Delivered</dt><dd>Today, 10:42</dd><dt>Recipient</dt><dd>A. Customer</dd></dl>
  <label for="sign-pad">Your signature</label>
  <canvas id="sign-pad"></canvas>
  <div class="row"><button class="go">Confirm</button><button>Clear</button></div>
</main>
<script>
  window.__db = __DB__;
  window.chrome = {
    storage: { local: { get: (keys, cb) => cb(window.__db), set: (o, cb) => cb && cb() } },
    runtime: { onMessage: { addListener: f => { window.__send = f; } } }
  };
</script>
<script src="pad.js"></script>
<script>new SimplePad(document.getElementById('sign-pad'), { color: '#102a43' });</script>
<script src="replay.js"></script>
<script src="content.js"></script>
</body></html>"""

# Draws the made-up signature as ink on paper and hands it to the import, as a file would be.
IMPORT = """async strokes => {
  const c = document.createElement('canvas');
  c.width = 900; c.height = 330;
  const x = c.getContext('2d');
  x.fillStyle = '#f7f5ef'; x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = '#1b2a57'; x.lineWidth = 5; x.lineCap = 'round'; x.lineJoin = 'round';
  for (const s of strokes) {
    x.beginPath();
    s.forEach(([px, py], i) => { const X = 70 + px * 760, Y = 60 + py * 210; i ? x.lineTo(X, Y) : x.moveTo(X, Y); });
    x.stroke();
  }
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'Full signature.png', { type: 'image/png' }));
  const input = document.getElementById('file');
  input.files = dt.files;
  input.dispatchEvent(new Event('change'));
}"""

PROMO = """<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  body { margin: 0; width: 440px; height: 280px; display: flex; flex-direction: column; align-items: center; justify-content: center;
         background: linear-gradient(160deg, #2c66b3, #173f78); color: #fff; font-family: system-ui, sans-serif; }
  img { width: 96px; height: 96px; filter: drop-shadow(0 4px 10px rgba(0,0,0,.3)); }
  b { font-size: 40px; margin-top: 12px; letter-spacing: .5px; } span { font-size: 19px; opacity: .9; margin-top: 2px; }
</style></head><body><img src="icons/icon.svg"><b>Auto Pen</b><span>Signature Autofill</span></body></html>"""


def main():
    OUT.mkdir(exist_ok=True)
    launch = {}
    if os.environ.get("CHROME_PATH"):
        launch["executable_path"] = os.environ["CHROME_PATH"]
    else:
        launch["channel"] = "chrome"
    # The two made-up pages have to sit next to the extension's files to load its scripts and icon.
    site, promo = EXT / "_store_site.html", EXT / "_store_promo.html"
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    site.write_text(SITE.replace("__DB__", json.dumps({"sigs": SIGS, "defaultSig": SIGS[0]["name"]})), encoding="utf-8")
    promo.write_text(PROMO, encoding="utf-8")
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(**launch)

            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.goto(site.as_uri())
            page.evaluate("__send({ cmd: 'draw' })")
            page.wait_for_function("SigReplay.isBusy()")
            page.wait_for_function("!SigReplay.isBusy()", timeout=30_000)
            page.wait_for_timeout(300)  # the "Drew ... check it, then confirm" note is up now
            page.screenshot(path=str(OUT / "screenshot-1-on-a-website.png"))
            page.close()

            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.add_init_script(smoke.STUB)
            # The smoke test's stand-in reports changed shortcuts on purpose; the pictures show the usual ones.
            keys = [{"name": k, "shortcut": v["suggested_key"]["default"]} for k, v in manifest["commands"].items()]
            page.add_init_script(f"chrome.commands.getAll = async () => {json.dumps(keys)};")
            page.goto((EXT / "manage.html").as_uri())
            page.wait_for_selector("#newPad", state="attached")
            page.evaluate("([s, d]) => chrome.storage.local.set({ sigs: s, defaultSig: d })", [SIGS, SIGS[0]["name"]])
            page.click("#tab-list")
            page.wait_for_selector("#list .card")
            page.mouse.move(700, 700)  # off the tabs, so that none is drawn as hovered
            page.screenshot(path=str(OUT / "screenshot-2-my-signatures.png"))

            page.evaluate(IMPORT, norm([FULL, UNDER])[1])
            page.wait_for_function("document.getElementById('impInfo').textContent.includes('stroke')")
            page.select_option("#dir", "ltr")
            page.wait_for_timeout(300)
            page.mouse.move(700, 700)
            page.screenshot(path=str(OUT / "screenshot-3-from-image.png"))
            page.click("#impCancel")

            page.click("#tab-test")
            page.click("#testDraw")
            page.wait_for_function("SigReplay.isBusy()")
            page.wait_for_function("!SigReplay.isBusy()", timeout=30_000)
            page.mouse.move(700, 700)
            page.screenshot(path=str(OUT / "screenshot-4-test-pad.png"))
            page.close()

            page = browser.new_page(viewport={"width": 440, "height": 280})
            page.goto(promo.as_uri())
            page.wait_for_function("document.images[0].complete")
            page.screenshot(path=str(OUT / "promo-small-440x280.png"))
            browser.close()
    finally:
        site.unlink(missing_ok=True)
        promo.unlink(missing_ok=True)
    for f in sorted(OUT.glob("*.png")):
        print(f.relative_to(ROOT).as_posix())


if __name__ == "__main__":
    main()
