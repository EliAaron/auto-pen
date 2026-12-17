# Signature Stamp

A Chrome extension that saves your handwritten signature once and redraws it on
any signature pad on any website. It replays the strokes as pen input, so the
site records it the same way it records a hand-drawn signature.

Everything stays in the browser's local extension storage. Nothing is sent anywhere.

## Features

- **Several named signatures**, with one marked as the default.
- **Three ways to add a signature**
  - Record it on a real signing page (`Alt+Shift+R`).
  - Draw it on the extension's own Manage page.
  - Import it from a photo or scan. The image is traced into pen strokes, and a
    printed underline is removed automatically.
- **Two ways to draw it**
  - Right-click a signature pad and pick **Draw: _name_**.
  - Press `Alt+Shift+S` to draw the default.
- **Built-in test pad** on the Manage page that behaves like a signing website.
- It **never confirms a signature for you**. You always press the site's own
  confirm button yourself.

## Install (unpacked)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `signature-stamp/` folder of this repo.
3. Click the extension's toolbar icon to open the Manage page.

After changing code, click the reload icon on the extension's card in
`chrome://extensions`, then refresh any page you are testing on.

Shortcuts can be changed at `chrome://extensions/shortcuts`.

## Repo layout

```
signature-stamp/      the extension itself (load this folder in Chrome)
  manifest.json       Manifest V3
  background.js       context menus, shortcuts, script injection
  content.js          runs in pages: finds the pad, records strokes
  replay.js           shared engine that draws strokes as pointer/mouse/touch events
  manage.html/.js     Manage page: list, test pad, draw new, import from image
  pad.js              simple signature pad used on the Manage page
  trace.js            image -> pen strokes (threshold, thinning, path tracing)
tests/
  smoke_test.py       headless check: draw, save, replay on the test pad
AGENTS.md             notes for AI coding agents and contributors
CHANGELOG.md
```

There is no build step. The extension is plain JavaScript, HTML and CSS.

## Testing

Manual:

- Manage page: every saved signature has a **Test** button that draws it on the test pad.
- Third-party pad: <https://szimek.github.io/signature_pad/>

Automated smoke test (needs Python, Playwright and Chrome):

```
pip install playwright
python tests/smoke_test.py
```

## Privacy

Signatures are stored only in `chrome.storage.local` on your machine. Do not
commit real signature images or exports to this repo. `.gitignore` already
excludes `samples/` and `private/` for that purpose.
