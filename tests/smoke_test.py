"""Headless smoke test for the Manage page.

1. Draws a synthetic signature with the mouse on the "Draw new signature" pad,
   saves it, checks that it was stored, that the page stays on that tab with
   the drawing still there, and that "Play it back" leaves the drawing as it
   was. Then presses Test in "My signatures" and checks the test pad got it.
2. Imports a synthetic image (two crossing lines, drawn in the page itself),
   checks the traced strokes, the "Play order" button and the writing direction
   setting, and saves it.
3. Fixes the order by hand in the import preview: picks a stroke with a click,
   reverses it, moves it, and checks that this is what gets saved.
4. Saves a backup file, deletes everything, loads the file back, and loads it a
   second time to see that nothing is added twice.
5. Checks that every icon named in the manifest exists in its declared size and
   that the Manage page shows the logo.
6. Checks the side tabs: the page opens on the tab that is useful, the work
   area keeps its size from tab to tab, and the test pad cannot be drawn on by hand.
7. Checks that the Shortcuts tab shows the keys the browser reports, not the
   suggested ones.

    pip install playwright
    python tests/smoke_test.py

Uses the installed Chrome. Set CHROME_PATH to point at a specific binary.
"""
import json
import math
import os
import pathlib
import struct
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
MANAGE = (ROOT / "extension" / "manage.html").as_uri()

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
}, commands: {
  // As after the user changed one shortcut and removed the other.
  getAll: async () => [{ name: 'draw-signature', shortcut: 'Ctrl+Shift+9' }, { name: 'record-signature', shortcut: '' }]
} };
"""

INKED = """() => {
  const c = document.getElementById('testPad');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return n;
}"""

# Makes a PNG of two crossing lines in the page and hands it to the import file input.
IMPORT = """async () => {
  const c = document.createElement('canvas');
  c.width = 420; c.height = 220;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = '#123'; x.lineWidth = 6; x.lineCap = 'round';
  x.beginPath(); x.moveTo(60, 40); x.lineTo(360, 180); x.stroke();
  x.beginPath(); x.moveTo(360, 40); x.lineTo(60, 180); x.stroke();
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'Crossing.png', { type: 'image/png' }));
  const input = document.getElementById('file');
  input.files = dt.files;
  input.dispatchEvent(new Event('change'));
}"""

# Where each traced stroke starts and ends, as [x0, y0, x1, y1] in 0..1 of the ink's box.
ENDS = "result.strokes.map(s => [...s[0], ...s[s.length - 1]])"


def icon_problems() -> list:
    """Every icon the manifest names must exist and be a PNG of the size it is declared for."""
    ext = ROOT / "extension"
    manifest = json.loads((ext / "manifest.json").read_text(encoding="utf-8"))
    declared = list(manifest.get("icons", {}).items()) + list(manifest.get("action", {}).get("default_icon", {}).items())
    problems = [] if declared else ["icons: the manifest declares none"]
    for size, rel in dict.fromkeys(declared):  # the toolbar icons repeat two of the sizes
        head = (ext / rel).read_bytes()[:24] if (ext / rel).is_file() else b""
        if head[:8] != b"\x89PNG\r\n\x1a\n":
            problems.append(f"icons: {rel} is missing or not a PNG")
        elif struct.unpack(">II", head[16:24]) != (int(size), int(size)):
            problems.append(f"icons: {rel} is {'x'.join(map(str, struct.unpack('>II', head[16:24])))}, declared as {size}")
    return problems


def main() -> int:
    launch = {"args": ["--disable-background-networking"]}
    if os.environ.get("CHROME_PATH"):
        launch["executable_path"] = os.environ["CHROME_PATH"]
    else:
        launch["channel"] = "chrome"
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        launch["args"].append("--no-sandbox")

    failures = icon_problems()
    with sync_playwright() as p:
        browser = p.chromium.launch(**launch)
        page = browser.new_page(viewport={"width": 1100, "height": 1400})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.add_init_script(STUB)
        page.goto(MANAGE)
        page.wait_for_selector("#newPad")
        logo = page.evaluate("async () => { const i = document.getElementById('logo'); "
                             "await i.decode().catch(() => {}); return i.complete && i.naturalWidth > 0; }")

        # With nothing saved the page opens on "Draw new signature".
        page.wait_for_function("document.querySelector('#tabs [aria-selected=true]').id === 'tab-draw'", timeout=5_000)
        TAB = "document.querySelector('#tabs [aria-selected=true]').dataset.tab"
        SHOWING = "[...document.querySelectorAll('#panels > section')].filter(p => !p.hidden).map(p => p.id)"
        tabs = page.locator("#tabs button").all_inner_texts()
        first_tab = [page.evaluate(TAB), page.evaluate(SHOWING)]
        SIZE = "(() => { const r = document.getElementById('work').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()"
        sizes = {"draw": page.evaluate(SIZE)}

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
        page.wait_for_function("(__db.sigs || []).length === 1", timeout=5_000)
        page.wait_for_function("document.getElementById('newInfo').textContent.includes('Saved')", timeout=5_000)

        # Saving stays on the tab and keeps the drawing; playing it back changes nothing.
        sigs = page.evaluate("__db.sigs || []")
        after_save = [page.evaluate(TAB), page.evaluate("newPad.strokes.length")]
        drawn = page.evaluate("JSON.stringify(newPad.strokes)")
        page.click("#newPlay")
        page.wait_for_function("SigReplay.isBusy()", timeout=5_000)
        page.wait_for_function("!SigReplay.isBusy() && !document.getElementById('newPlay').disabled", timeout=20_000)
        played = page.evaluate("JSON.stringify(newPad.strokes)") == drawn
        page.click("#newSave")  # the same name again: updates it, no question asked
        page.wait_for_timeout(200)
        saved_twice = page.evaluate("__db.sigs.length")

        # "My signatures" lists it; Test there shows it on the test pad.
        page.click("#tab-list")
        sizes["list"] = page.evaluate(SIZE)
        page.click("#list .card button:has-text('Test')")
        page.wait_for_function(f"({INKED})() > 0", timeout=10_000)
        page.wait_for_function("!SigReplay.isBusy()", timeout=20_000)
        inked = page.evaluate(INKED)
        test_tab = [page.evaluate(TAB), page.evaluate(SHOWING)]
        sizes["test"] = page.evaluate(SIZE)

        # The test pad shows replays only: drawing on it by hand must leave no ink.
        page.click("#testClear")
        box = page.locator("#testPad").bounding_box()
        page.mouse.move(box["x"] + 60, box["y"] + 40)
        page.mouse.down()
        page.mouse.move(box["x"] + 260, box["y"] + 90, steps=10)
        page.mouse.up()
        by_hand = page.evaluate(INKED)
        page.click("#testDraw")
        page.wait_for_function(f"({INKED})() > 0", timeout=10_000)
        page.wait_for_function("!SigReplay.isBusy()", timeout=20_000)

        # ---- import from image ----
        page.evaluate(IMPORT)
        page.wait_for_function("document.getElementById('impInfo').textContent.includes('stroke')", timeout=10_000)
        info = page.inner_text("#impInfo")
        image_tab = [page.evaluate(TAB), page.evaluate(SHOWING)]
        sizes["image"] = page.evaluate(SIZE)
        name = page.input_value("#impName")
        rtl_ends = page.evaluate(ENDS)
        page.select_option("#dir", "ltr")
        ltr_ends = page.evaluate(ENDS)
        saved_dir = page.evaluate("__db.importDir")

        page.click("#impPlay")
        playing = page.inner_text("#impPlay")
        page.wait_for_function("document.getElementById('impPlay').textContent.includes('Play')", timeout=10_000)

        # ---- fix the order by hand ----
        # Click on the line that runs from top left to bottom right, away from the crossing.
        before = page.evaluate(ENDS)
        box = page.locator("#preview").bounding_box()
        page.mouse.click(box["x"] + 8 + (box["width"] - 16) * 105 / 420, box["y"] + 8 + (box["height"] - 16) * 61 / 220)
        picked = page.evaluate("selected")
        hint = page.inner_text("#editHint")
        page.click("#edReverse")
        reversed_ends = page.evaluate(ENDS)
        page.click("#edLater" if picked == 0 else "#edEarlier")
        moved_ends = page.evaluate(ENDS)
        edit_info = page.inner_text("#impInfo")

        page.click("#impSave")
        page.wait_for_function("(__db.sigs || []).length === 2", timeout=5_000)
        imported = page.evaluate("__db.sigs[1]")
        hidden = page.evaluate("getComputedStyle(document.getElementById('importArea')).display === 'none'")

        # ---- backup file ----
        page.click("#tab-backup")
        backup_tab = [page.evaluate(TAB), page.evaluate(SHOWING)]
        sizes["backup"] = page.evaluate(SIZE)
        with page.expect_download() as dl:
            page.click("#backupSave")
        backup = pathlib.Path(dl.value.path())
        backup_name = dl.value.suggested_filename
        saved = json.loads(backup.read_text(encoding="utf-8"))
        before_backup = page.evaluate("__db.sigs")
        page.evaluate("chrome.storage.local.set({ sigs: [], defaultSig: null })")
        page.wait_for_function("document.querySelectorAll('#list .card').length === 0", timeout=5_000)
        page.set_input_files("#backupFile", str(backup))
        page.wait_for_function("document.querySelectorAll('#list .card').length === 2", timeout=5_000)
        restored = page.evaluate("__db.sigs")
        restored_default = page.evaluate("__db.defaultSig")
        page.set_input_files("#backupFile", str(backup))
        page.wait_for_function("document.getElementById('backupInfo').textContent.includes('skipped 2')", timeout=5_000)
        twice = page.evaluate("__db.sigs.length")
        bad = backup.with_name("not-a-backup.json")
        bad.write_text('{"sigs": "<img src=x onerror=alert(1)>"}', encoding="utf-8")
        page.set_input_files("#backupFile", str(bad))
        page.wait_for_function("document.getElementById('backupInfo').textContent.includes('not a signature backup')", timeout=5_000)
        after_bad = page.evaluate("__db.sigs.length")
        page.click("#tab-keys")
        sizes["keys"] = page.evaluate(SIZE)
        keys = [page.inner_text("[data-key=draw-signature] >> nth=0"), page.inner_text("#keysTable [data-key=draw-signature]"),
                page.inner_text("#keysTable [data-key=record-signature]")]
        # The arrow keys move between the tabs.
        page.focus("#tab-backup")
        page.keyboard.press("ArrowUp")
        arrow_tab = page.evaluate(TAB)
        browser.close()

    if errors:
        failures.append(f"page errors: {errors}")
    if len(sigs) != 1 or sigs[0].get("name") != "Smoke test":
        failures.append(f"expected one saved signature named 'Smoke test', got {sigs!r:.200}")
    elif len(sigs[0]["strokes"]) != 2:
        failures.append(f"expected 2 strokes, got {len(sigs[0]['strokes'])}")
    if inked < 500:
        failures.append(f"test pad has too little ink after replay: {inked} px")

    def corner_to_corner(ends):
        return len(ends) == 2 and all(abs(x1 - x0) > 0.8 and abs(y1 - y0) > 0.8 for x0, y0, x1, y1 in ends)

    if not info.startswith("2 strokes"):
        failures.append(f"import: expected '2 strokes', got {info!r}")
    if name != "Crossing":
        failures.append(f"import: expected the file name as the signature name, got {name!r}")
    if not corner_to_corner(rtl_ends) or not corner_to_corner(ltr_ends):
        failures.append(f"import: each line should be followed straight through the crossing: {rtl_ends!r}")
    elif not (all(e[0] > 0.9 for e in rtl_ends) and all(e[0] < 0.1 for e in ltr_ends)):
        failures.append(f"import: strokes should start on the right for rtl and on the left for ltr: {rtl_ends!r} {ltr_ends!r}")
    if saved_dir != "ltr":
        failures.append(f"import: writing direction was not remembered: {saved_dir!r}")
    if "Stop" not in playing:
        failures.append(f"import: Play order did not start: button says {playing!r}")
    if not (imported.get("name") == "Crossing" and imported.get("source") == "image" and imported.get("fit")
            and len(imported.get("strokes", [])) == 2):
        failures.append(f"import: saved signature looks wrong: {imported!r:.200}")
    if not hidden:
        failures.append("import: the import panel should close after saving")

    if picked not in (0, 1) or "picked" not in hint:
        failures.append(f"edit: a click on a line should pick that stroke: {picked!r} {hint!r}")
    else:
        other = 1 - picked
        if reversed_ends[picked] != before[picked][2:] + before[picked][:2] or reversed_ends[other] != before[other]:
            failures.append(f"edit: reversing should flip only the picked stroke: {before!r} -> {reversed_ends!r}")
        if moved_ends != reversed_ends[::-1]:
            failures.append(f"edit: moving should swap the two strokes: {reversed_ends!r} -> {moved_ends!r}")
        s0, s1 = imported.get("strokes", [[], []])[:2]
        saved_ends = [[*s[0], *s[-1]] for s in (s0, s1) if s]
        if saved_ends != moved_ends:
            failures.append(f"edit: the saved signature should have the changed order: {saved_ends!r} != {moved_ends!r}")
    if "changed by you" not in edit_info:
        failures.append(f"edit: the info line should say the strokes were changed: {edit_info!r}")

    if not (saved.get("format") == "signature-backup" and saved.get("sigs") == before_backup and backup_name.endswith(".signature.json")):
        failures.append(f"backup: the file should hold the saved signatures: {backup_name!r} {saved!r:.200}")
    if restored != before_backup or restored_default != "Smoke test":
        failures.append(f"backup: loading the file should bring everything back: default {restored_default!r}, {restored!r:.200}")
    if twice != 2:
        failures.append(f"backup: loading the same file twice should add nothing: {twice} signatures")
    if after_bad != 2:
        failures.append(f"backup: a file that is not a backup must change nothing: {after_bad} signatures")
    if not logo:
        failures.append("icons: the logo in the Manage page header did not load")

    if tabs != ["My signatures", "Test pad", "Draw new signature", "Add signature from image", "Backup file", "Shortcuts"]:
        failures.append(f"tabs: unexpected tab names {tabs!r}")
    for what, got, want in (("an empty page should open on drawing", first_tab, "draw"),
                            ("Test on a saved signature should show the test pad", test_tab, "test"),
                            ("choosing an image should show the import tab", image_tab, "image"),
                            ("a click on a tab should show it", backup_tab, "backup")):
        if got != [want, [f"panel-{want}"]]:
            failures.append(f"tabs: {what}, got {got!r}")
    if arrow_tab != "image":
        failures.append(f"tabs: the up arrow should move to the tab above, got {arrow_tab!r}")
    if after_save != ["draw", 2]:
        failures.append(f"draw: saving should stay on the tab and keep the drawing, got {after_save!r}")
    if not played:
        failures.append("draw: 'Play it back' changed the drawing on the pad")
    if saved_twice != 1:
        failures.append(f"draw: saving the same drawing again should update it, not add one: {saved_twice} signatures")
    if len(set(map(tuple, sizes.values()))) != 1:
        failures.append(f"tabs: the work area must keep its size on every tab: {sizes!r}")
    if keys != ["Ctrl+Shift+9", "Ctrl+Shift+9", "not set"]:
        failures.append(f"shortcuts: the page should show the keys the browser reports, got {keys!r}")
    if by_hand:
        failures.append(f"test pad: drawing on it by hand left {by_hand} px of ink, it should take replays only")

    if failures:
        print("FAIL")
        for f in failures:
            print(" -", f)
        return 1
    print(f"OK: drew and saved a signature (2 strokes), replay inked {inked} px on the test pad; "
          f"imported an image as {len(imported['strokes'])} strokes and reordered them; tabs keep their size and the test pad is read-only; backup saved and restored; shortcuts shown; icons present")
    return 0


if __name__ == "__main__":
    sys.exit(main())
