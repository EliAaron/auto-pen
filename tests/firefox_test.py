"""End-to-end check of the extension in a real Firefox.

Loads `extension/` as a temporary add-on, the way about:debugging does,
and goes through the parts that differ between browsers:

1. The Manage page with the real extension storage: draw a signature, save it,
   see it replayed on the test pad, import a synthetic image, save a backup file.
2. A web page that was open before the add-on was installed. Firefox puts the
   content scripts into such a page by itself (Chrome does not), so the
   injection that `send()` falls back on is also called on its own.
3. A pad inside an iframe, reached the way the hotkey reaches it (all frames).
4. The right-click menu on a pad: the right-click itself must not draw, the
   menu must list the saved signatures, and picking one must draw it.
5. Recording a signature on a web page.

Automation cannot press the hotkeys. For steps 2, 3 and 5 the test calls the
background script's `send()` directly, which is what a hotkey does. Check the
hotkeys themselves by hand.

    pip install selenium
    python tests/firefox_test.py

Uses the installed Firefox. Set FIREFOX_PATH to point at a specific binary.
Selenium fetches the matching geckodriver by itself on first use.
"""
import functools
import http.server
import json
import os
import pathlib
import sys
import tempfile
import threading
import time

from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / "extension"
UUID = "0a51c6a0-6f6b-4c0e-9d57-5b1d1c0ffee0"  # fixed, so that the Manage page has a known address

PAD_PAGE = """<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Pad</title>
<style>body { margin: 20px; font: 14px sans-serif; } canvas { width: 420px; height: 180px; border: 1px solid #999; display: block; }</style>
</head><body>
<p>Sign here</p>
<canvas id="sign-pad"></canvas>
<script src="/ext/pad.js"></script>
<script>window.pad = new SimplePad(document.getElementById('sign-pad'));</script>
</body></html>"""

FRAME_PAGE = """<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Frame</title></head><body>
<p>The pad is inside a frame.</p>
<iframe id="inner" src="/pad.html" width="520" height="260"></iframe>
</body></html>"""

# Counts the inked pixels of a canvas.
INKED = """
const c = document.getElementById(arguments[0]);
const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
let n = 0;
for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
return n;
"""

# Makes a PNG of two crossing lines in the page and hands it to the import file input.
IMPORT = """
const done = arguments[arguments.length - 1];
const c = document.createElement('canvas');
c.width = 420; c.height = 220;
const x = c.getContext('2d');
x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
x.strokeStyle = '#123'; x.lineWidth = 6; x.lineCap = 'round';
x.beginPath(); x.moveTo(60, 40); x.lineTo(360, 180); x.stroke();
x.beginPath(); x.moveTo(360, 40); x.lineTo(60, 180); x.stroke();
c.toBlob(blob => {
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'Crossing.png', { type: 'image/png' }));
  const input = document.getElementById('file');
  input.files = dt.files;
  input.dispatchEvent(new Event('change'));
  done(true);
}, 'image/png');
"""

STORED = """
const done = arguments[arguments.length - 1];
chrome.storage.local.get(['sigs', 'defaultSig']).then(d => done(d), e => done({ error: String(e) }));
"""

# Does what a menu click or a hotkey does: brings the tab to the front and
# calls send() in the background script. arguments: page address, message, frame id or null.
SEND = """
const [url, msg, frame, done] = arguments;
(async () => {
  const bg = await chrome.runtime.getBackgroundPage();
  const tabs = (await chrome.tabs.query({})).filter(t => t.url === url);
  if (tabs.length !== 1) return done({ error: 'expected one tab for ' + url + ', found ' + tabs.length });
  await chrome.tabs.update(tabs[0].id, { active: true });
  await (frame === null ? bg.send(tabs[0].id, msg) : bg.send(tabs[0].id, msg, frame));
  done({ ok: true });
})().catch(e => done({ error: String(e) }));
"""


# The injection send() falls back on when a tab has no content script.
INJECT = """
const [url, done] = arguments;
(async () => {
  const tab = (await chrome.tabs.query({})).find(t => t.url === url);
  const r = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['replay.js', 'content.js'] });
  done({ frames: r.length });
})().catch(e => done({ error: String(e) }));
"""


# Run in the browser's own window: the add-on's entries in the open right-click menu.
MENU = """
const m = document.getElementById('contentAreaContextMenu');
return m.state === 'open' ? [...m.querySelectorAll('[id*="-menuitem-"]')].map(e => e.label || '') : null;
"""

# Picks the entry whose label starts with the given text.
PICK = """
const m = document.getElementById('contentAreaContextMenu');
const item = [...m.querySelectorAll('menuitem[id*="-menuitem-"]')].find(e => (e.label || '').startsWith(arguments[0]));
if (item) item.doCommand();
m.hidePopup();
return !!item;
"""


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        pages = {"/pad.html": PAD_PAGE, "/old.html": PAD_PAGE, "/frame.html": FRAME_PAGE}
        if self.path in pages:
            body = pages[self.path].encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif self.path == "/ext/pad.js":
            self.path = "/pad.js"
            super().do_GET()
        else:
            self.send_error(404)

    def log_message(self, *args):
        pass


def draw(driver, canvas, strokes=2):
    """Draws a wave and an underline on a canvas with the mouse."""
    driver.execute_script("arguments[0].scrollIntoView({ block: 'center' })", canvas)
    w, h = canvas.size["width"], canvas.size["height"]
    a = ActionChains(driver, duration=15)
    a.move_to_element_with_offset(canvas, int(-w * 0.3), int(-h * 0.1)).click_and_hold()
    for i in range(12):
        a.move_by_offset(int(w * 0.05), 14 if i % 2 else -14)
    a.release()
    if strokes > 1:
        a.move_to_element_with_offset(canvas, int(-w * 0.3), int(h * 0.3)).click_and_hold()
        for _ in range(6):
            a.move_by_offset(int(w * 0.1), -1)
        a.release()
    a.perform()


def main() -> int:
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    addon_id = manifest["browser_specific_settings"]["gecko"]["id"]

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(EXT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f"http://127.0.0.1:{server.server_address[1]}"
    downloads = pathlib.Path(tempfile.mkdtemp(prefix="sig-firefox-"))

    opts = webdriver.FirefoxOptions()
    opts.add_argument("-headless")
    if os.environ.get("FIREFOX_PATH"):
        opts.binary_location = os.environ["FIREFOX_PATH"]
    opts.set_preference("extensions.webextensions.uuids", json.dumps({addon_id: UUID}))
    opts.set_preference("browser.download.folderList", 2)
    opts.set_preference("browser.download.dir", str(downloads))
    opts.set_preference("browser.download.useDownloadDir", True)
    opts.set_preference("browser.download.alwaysOpenPanel", False)
    opts.set_preference("browser.helperApps.neverAsk.saveToDisk", "application/json")

    failures = []
    # Firefox lets automation open an extension's own pages only with this switch.
    driver = webdriver.Firefox(options=opts, service=Service(service_args=["--allow-system-access"]))
    try:
        driver.set_window_size(1100, 1300)
        driver.set_script_timeout(20)
        wait = WebDriverWait(driver, 20)
        version = driver.capabilities.get("browserVersion", "?")

        # A page that is open before the add-on exists: it gets no content script.
        driver.get(f"{site}/old.html")
        old_tab = driver.current_window_handle
        if hasattr(driver, "install_web_extension"):
            driver.install_web_extension(str(EXT), permanent=False)
        else:  # Selenium before 4.52
            driver.install_addon(str(EXT), temporary=True)

        # ---- Manage page ----
        driver.switch_to.new_window("tab")
        manage_tab = driver.current_window_handle
        driver.get(f"moz-extension://{UUID}/manage.html")
        wait.until(lambda d: d.find_elements(By.ID, "newPad"))
        if "Auto Pen" not in driver.title:
            failures.append(f"manage: unexpected page title {driver.title!r}")
        driver.find_element(By.ID, "tab-keys").click()
        if "Firefox" not in driver.find_element(By.ID, "keysHelp").text:
            failures.append("manage: the shortcut hint should describe Firefox")
        shown = [e.text for e in driver.find_elements(By.CSS_SELECTOR, "#keysTable [data-key]")]
        wanted = [manifest["commands"][c]["suggested_key"]["default"] for c in ("draw-signature", "record-signature")]
        if shown != wanted:
            failures.append(f"manage: the Shortcuts tab should show the keys Firefox has, {wanted!r}, got {shown!r}")
        driver.find_element(By.ID, "tab-draw").click()
        if not driver.execute_script("const i = document.getElementById('logo'); return i.complete && i.naturalWidth > 0;"):
            failures.append("manage: the logo did not load")

        draw(driver, driver.find_element(By.ID, "newPad"))
        driver.find_element(By.ID, "newName").send_keys("Firefox test")
        driver.find_element(By.ID, "newSave").click()
        wait.until(lambda d: len(d.execute_async_script(STORED).get("sigs") or []) == 1)
        driver.find_element(By.ID, "tab-list").click()
        next(b for b in driver.find_elements(By.CSS_SELECTOR, "#list .card button") if "Test" in b.text).click()
        wait.until(lambda d: d.execute_script(INKED, "testPad") > 0)
        wait.until(lambda d: d.execute_script("return !SigReplay.isBusy()"))
        stored = driver.execute_async_script(STORED)
        inked = driver.execute_script(INKED, "testPad")
        if stored["sigs"][0].get("name") != "Firefox test" or len(stored["sigs"][0].get("strokes", [])) != 2:
            failures.append(f"manage: expected 'Firefox test' with 2 strokes, got {stored!r:.200}")
        if stored.get("defaultSig") != "Firefox test":
            failures.append(f"manage: the first signature should become the default: {stored.get('defaultSig')!r}")
        if inked < 500:
            failures.append(f"manage: the test pad has too little ink after the replay: {inked} px")

        driver.execute_async_script(IMPORT)
        wait.until(lambda d: "stroke" in d.find_element(By.ID, "impInfo").text)
        info = driver.find_element(By.ID, "impInfo").text
        if not info.startswith("2 strokes"):
            failures.append(f"import: expected '2 strokes', got {info!r}")
        driver.find_element(By.ID, "impSave").click()
        wait.until(lambda d: len(d.execute_async_script(STORED).get("sigs") or []) == 2)

        driver.find_element(By.ID, "tab-backup").click()
        driver.find_element(By.ID, "backupSave").click()
        deadline = time.time() + 15
        files = []
        while time.time() < deadline and not files:
            files = [f for f in downloads.glob("*.signature.json") if f.stat().st_size]
            time.sleep(0.2)
        if not files:
            failures.append("backup: no backup file was downloaded")
        else:
            saved = json.loads(files[0].read_text(encoding="utf-8"))
            if saved.get("format") != "signature-backup" or len(saved.get("sigs", [])) != 2:
                failures.append(f"backup: the file looks wrong: {saved!r:.200}")

        # ---- a page that was open before the install: inject, then draw ----
        def send(url, msg, frame):
            driver.switch_to.window(manage_tab)
            r = driver.execute_async_script(SEND, url, msg, frame)
            if r.get("error"):
                failures.append(f"send {msg}: {r['error']}")
            return not r.get("error")

        def ink(tab, frame=None):
            driver.switch_to.window(tab)
            if frame:
                driver.switch_to.frame(driver.find_element(By.ID, frame))
            return driver.execute_script(INKED, "sign-pad")

        def wait_ink(tab, what, frame=None):
            try:
                wait.until(lambda d: ink(tab, frame) > 300)
                time.sleep(1.5)  # let the replay finish
                return ink(tab, frame)
            except Exception:
                failures.append(f"{what}: nothing was drawn on the pad")
                return 0

        old_ink = 0
        if send(f"{site}/old.html", {"cmd": "draw", "name": "Firefox test"}, 0):
            old_ink = wait_ink(old_tab, "page open before install")

        driver.switch_to.window(manage_tab)
        injected = driver.execute_async_script(INJECT, f"{site}/old.html")
        if injected.get("error") or injected.get("frames") != 1:
            failures.append(f"inject: chrome.scripting.executeScript failed: {injected!r}")

        # ---- a pad inside an iframe, the way the hotkey sends it ----
        driver.switch_to.window(old_tab)
        driver.switch_to.new_window("tab")
        frame_tab = driver.current_window_handle
        driver.get(f"{site}/frame.html")
        wait.until(lambda d: d.find_elements(By.ID, "inner"))
        time.sleep(1)  # content scripts run at document_idle
        frame_ink = 0
        if send(f"{site}/frame.html", {"cmd": "draw", "fromHotkey": True}, None):
            frame_ink = wait_ink(frame_tab, "pad in an iframe", "inner")

        # ---- the right-click menu ----
        driver.switch_to.window(frame_tab)
        driver.get(f"{site}/pad.html")
        wait.until(lambda d: d.find_elements(By.ID, "sign-pad"))
        time.sleep(1)
        ActionChains(driver).context_click(driver.find_element(By.ID, "sign-pad")).perform()
        time.sleep(0.5)
        right_click_ink = driver.execute_script(INKED, "sign-pad")
        with driver.context(driver.CONTEXT_CHROME):
            wait.until(lambda d: d.execute_script(MENU) is not None)
            labels = driver.execute_script(MENU)
            picked = driver.execute_script(PICK, "Draw: Firefox test")
        if right_click_ink:
            failures.append(f"menu: the right-click itself drew on the pad ({right_click_ink} px)")
        wanted = [manifest["name"], "Draw: Firefox test  (default)", "Draw: Crossing", "Record new signature", "Manage signatures"]
        if not all(any(l.startswith(w) for l in labels) for w in wanted):
            failures.append(f"menu: expected entries starting with {wanted!r}, got {labels!r}")
        menu_ink = wait_ink(frame_tab, "right-click menu") if picked else 0

        # ---- record on a web page ----
        driver.switch_to.window(frame_tab)
        recorded = None
        if send(f"{site}/pad.html", {"cmd": "record"}, 0):
            driver.switch_to.window(frame_tab)
            wait.until(lambda d: any(b.text == "Save" for b in d.find_elements(By.TAG_NAME, "button")))
            draw(driver, driver.find_element(By.ID, "sign-pad"), strokes=1)
            next(b for b in driver.find_elements(By.TAG_NAME, "button") if b.text == "Save").click()
            driver.switch_to.window(manage_tab)
            try:
                wait.until(lambda d: len(d.execute_async_script(STORED).get("sigs") or []) == 3)
                recorded = driver.execute_async_script(STORED)["sigs"][2]
            except Exception:
                failures.append("record: the recorded signature was not stored")
        if recorded is not None and not (len(recorded.get("strokes", [])) == 1 and len(recorded["strokes"][0]) > 5
                                         and recorded.get("padAspect")):
            failures.append(f"record: the stored signature looks wrong: {recorded!r:.200}")
    finally:
        driver.quit()
        server.shutdown()

    if failures:
        print("FAIL")
        for f in failures:
            print(" -", f)
        return 1
    print(f"OK in Firefox {version}: Manage page saved, replayed ({inked} px), imported and backed up; "
          f"drew on a page opened before install ({old_ink} px), in an iframe ({frame_ink} px) "
          f"and from the right-click menu ({menu_ink} px); recorded a signature")
    return 0


if __name__ == "__main__":
    sys.exit(main())
