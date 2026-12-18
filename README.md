# Auto Pen: Signature Autofill

(This extension was called Signature Stamp until version 2.4, Autograph in 2.5
and Auto Signature in 2.6 and 2.7.)

A browser extension for Chrome, Edge and Firefox that saves your handwritten
signature once and redraws it on any signature pad on any website. It replays the strokes as pen input, so the
site records it the same way it records a hand-drawn signature.

Everything stays in the browser's local extension storage. Nothing is sent anywhere.

## Features

- **Several named signatures**, with one marked as the default.
- **Three ways to add a signature**
  - Record it on a real signing page (`Alt+Shift+R`).
  - Draw it on the extension's own Manage page.
  - Import it from a photo or scan. The image is traced into pen strokes in
    writing order (right to left or left to right, your choice). Small breaks
    in the ink are closed, also where the ink only gets faint, and a printed
    underline is removed. A preview shows
    the pen path and can play it back, and you can fix the order by hand
    before you save.
- **Two ways to draw it**
  - Right-click a signature pad and pick **Draw: _name_**.
  - Press `Alt+Shift+S` to draw the default.
- **Manage page** with side tabs: My signatures, Test pad, Draw new signature,
  Add signature from image, Backup file, Shortcuts.
- **Built-in test pad** that receives a signature the way a signing website
  does. It only shows replays; you cannot draw on it.
- **Backup file**: save all your signatures to a file and load them back, for
  safekeeping or to move to another computer.
- It **never confirms a signature for you**. You always press the site's own
  confirm button yourself.

## Install from this repo

Chrome or Edge:

1. Open `chrome://extensions` (`edge://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension/` folder of this repo.
3. Click the extension's toolbar icon to open the Manage page.

After changing code, click the reload icon on the extension's card, then
refresh any page you are testing on. Shortcuts can be changed at
`chrome://extensions/shortcuts`. Chrome 121 or later is needed.

Firefox (140 or later):

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and choose `extension/manifest.json`.
3. The icon is in the Extensions menu (the puzzle piece) of the toolbar; pin it
   from there.

Firefox removes a temporary add-on, and the signatures saved in it, when it
closes. Save a backup file before you close Firefox. A copy that stays
installed has to be signed by Mozilla, see "Publishing" below. Shortcuts can be
changed under Add-ons and themes, the gear button, **Manage Extension Shortcuts**.

## Repo layout

```
extension/            the extension itself (load this folder in the browser)
  manifest.json       Manifest V3
  background.js       context menus, shortcuts, script injection
  content.js          runs in pages: finds the pad, records strokes
  replay.js           shared engine that draws strokes as pointer/mouse/touch events
  manage.html/.js     Manage page: tabs for the list, test pad, draw new, import from image, backup
  pad.js              simple signature pad used on the Manage page
  trace.js            image -> pen strokes (threshold, thinning, pen path, stroke order)
  icons/              the icon: SVG sources and the PNG sizes the browsers load
tests/
  trace_test.js       tracer checks on synthetic shapes (Node, no browser)
  smoke_test.py       headless check: draw, save, replay, import an image, fix its order, backup
  firefox_test.py     the whole extension in a real Firefox: Manage page, right-click menu, iframe, recording
tools/
  make_icons.py       re-renders the PNG icons after an SVG change (not needed to run the extension)
  make_package.py     zips the extension for the Chrome Web Store and Firefox Add-ons
  make_store_images.py  renders the screenshots and the promo tile in store/
store/                images for the store listings (synthetic signatures only)
AGENTS.md             notes for AI coding agents and contributors
PUBLISHING.md         how to publish a version in the Chrome Web Store and on Firefox Add-ons
PRIVACY.md            the privacy policy the store listings link to
CHANGELOG.md
LICENSE               MIT
```

There is no build step. The extension is plain JavaScript, HTML and CSS.

## Testing

Manual:

- Manage page: every saved signature has a **Test** button that draws it on the test pad.
- Third-party pad: <https://szimek.github.io/signature_pad/>

Automated:

```
node tests/trace_test.js        # image tracer, needs only Node
pip install playwright
python tests/smoke_test.py      # Manage page in headless Chrome
pip install selenium
python tests/firefox_test.py    # the loaded extension in headless Firefox
```

## Publishing

`python tools/make_package.py` writes `dist/auto-pen-<version>.zip`, the file
that is uploaded to both stores. [PUBLISHING.md](PUBLISHING.md) has the steps
and the texts for the listings.

## Privacy

Signatures are stored only in the browser's local extension storage
(`chrome.storage.local`) on your machine. The extension makes no network
requests. Signatures are lost if you remove the extension, or move or rename
its folder while it is loaded unpacked (the browser then sees a new extension),
so save a backup file first.
A backup file contains your signatures: keep it private.

Do not commit real signature images or backup files to this repo. `.gitignore`
already excludes `samples/`, `private/` and `*.signature.json` for that purpose.

The full policy is in [PRIVACY.md](PRIVACY.md).

## Licence

[MIT](LICENSE)
