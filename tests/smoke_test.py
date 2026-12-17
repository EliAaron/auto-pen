"""Headless smoke test for the Manage page.

Draws a synthetic signature with the mouse on the "Draw a new signature" pad,
saves it, and checks that it was stored and replayed onto the test pad.

    pip install playwright
    python tests/smoke_test.py

Uses the installed Chrome. Set CHROME_PATH to point at a specific binary.
"""
import math
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
MANAGE = (ROOT / "signature-stamp" / "manage.html").as_uri()

# In-memory stand-in for chrome.storage.local, enough for manage.js.
STUB = """
window.__db = {};
window.__listeners = [];
window.chrome = { storage: {
  local: {
    get: async keys => {
      const out = {};
      (Array.isArray(keys) ? keys : [keys]).forEach(k => { if (k in __db) out[k] = __db[k]; });
      return out;
    },
    set: async obj => {
      Object.assign(__db, JSON.parse(JSON.stringify(obj)));
      __listeners.forEach(f => f({}, 'local'));
    },
    remove: async k => { delete __db[k]; }
  },
  onChanged: { addListener: f => __listeners.push(f) }
} };
"""

INKED = """() => {
  const c = document.getElementById('testPad');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return n;
}"""


def main() -> int:
    launch = {"args": ["--disable-background-networking"]}
    if os.environ.get("CHROME_PATH"):
        launch["executable_path"] = os.environ["CHROME_PATH"]
    else:
        launch["channel"] = "chrome"
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        launch["args"].append("--no-sandbox")

    failures = []
    with sync_playwright() as p:
        browser = p.chromium.launch(**launch)
        page = browser.new_page(viewport={"width": 1100, "height": 1400})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.add_init_script(STUB)
        page.goto(MANAGE)
        page.wait_for_selector("#newPad")

        box = page.locator("#newPad").bounding_box()
        x0 = box["x"] + box["width"] * 0.3
        y0 = box["y"] + box["height"] * 0.3

        # Stroke 1: a wave. Stroke 2: an underline.
        page.mouse.move(x0, y0)
        page.mouse.down()
        for i in range(60):
            t = i / 59
            page.mouse.move(x0 + t * box["width"] * 0.4,
                            y0 + math.sin(t * 12) * box["height"] * 0.2 + t * 40)
        page.mouse.up()
        page.mouse.move(x0 + 20, y0 + 90)
        page.mouse.down()
        page.mouse.move(x0 + 300, y0 + 80, steps=15)
        page.mouse.up()

        page.fill("#newName", "Smoke test")
        page.click("#newSave")

        # Saving triggers a replay on the test pad.
        page.wait_for_function(f"({INKED})() > 0", timeout=10_000)
        page.wait_for_function("!SigReplay.isBusy()", timeout=20_000)

        sigs = page.evaluate("__db.sigs || []")
        inked = page.evaluate(INKED)
        browser.close()

    if errors:
        failures.append(f"page errors: {errors}")
    if len(sigs) != 1 or sigs[0].get("name") != "Smoke test":
        failures.append(f"expected one saved signature named 'Smoke test', got {sigs!r:.200}")
    elif len(sigs[0]["strokes"]) != 2:
        failures.append(f"expected 2 strokes, got {len(sigs[0]['strokes'])}")
    if inked < 500:
        failures.append(f"test pad has too little ink after replay: {inked} px")

    if failures:
        print("FAIL")
        for f in failures:
            print(" -", f)
        return 1
    print(f"OK: saved 1 signature (2 strokes), replay inked {inked} px on the test pad")
    return 0


if __name__ == "__main__":
    sys.exit(main())
