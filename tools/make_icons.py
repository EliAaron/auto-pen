"""Render the extension's PNG icons from their SVG sources.

    extension/icons/icon.svg        ->  icon-48.png, icon-128.png
    extension/icons/icon-small.svg  ->  icon-16.png, icon-32.png

Chrome does not take SVG for manifest icons, so the PNG files are committed and
this script is not part of loading or running the extension. Run it only after
changing one of the SVG files.

    pip install playwright
    python tools/make_icons.py

Uses the installed Chrome, like the smoke test. Set CHROME_PATH to point at a
specific binary.
"""
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

ICONS = pathlib.Path(__file__).resolve().parent.parent / "extension" / "icons"
SOURCES = {16: "icon-small.svg", 32: "icon-small.svg", 48: "icon.svg", 128: "icon.svg"}


def main() -> int:
    launch = {}
    if os.environ.get("CHROME_PATH"):
        launch["executable_path"] = os.environ["CHROME_PATH"]
    else:
        launch["channel"] = "chrome"
    with sync_playwright() as p:
        browser = p.chromium.launch(**launch)
        page = browser.new_page(viewport={"width": 256, "height": 256}, device_scale_factor=1)
        for size, source in SOURCES.items():
            svg = (ICONS / source).read_text(encoding="utf-8")
            svg = svg.replace("<svg ", f'<svg width="{size}" height="{size}" ', 1)
            page.set_content(f'<body style="margin:0"><div id="icon" style="width:{size}px;height:{size}px;'
                             f'line-height:0">{svg}</div></body>')
            png = page.locator("#icon").screenshot(omit_background=True)  # transparent outside the rounded square
            (ICONS / f"icon-{size}.png").write_bytes(png)
            print(f"icon-{size}.png  from {source}  ({len(png)} bytes)")
        browser.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
