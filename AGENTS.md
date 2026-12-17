# Notes for agents working on Signature Stamp

Signature Stamp is a Manifest V3 Chrome extension that stores handwritten
signatures and redraws them on signature pads of arbitrary websites by
dispatching synthetic pen events. Read `README.md` for the user-facing picture.

## Ground rules

- **Never auto-confirm.** The extension draws a signature and stops. It must
  not click a site's confirm, submit or approve button. Keep it that way.
- **No real signatures in the repo.** No signature images, exports or storage
  dumps in commits, tests or fixtures. Use synthetic shapes in tests.
- **No build step, no dependencies.** Plain JS, HTML and CSS that Chrome loads
  directly from `signature-stamp/`. Do not add a bundler or framework unless
  the owner asks for one.
- **No network.** The extension makes no requests and loads no remote code.
- Bump `version` in `signature-stamp/manifest.json` and add a `CHANGELOG.md`
  entry for every user-visible change.
- Line endings are LF (`.gitattributes`).

## Architecture

| File | Runs in | Role |
|---|---|---|
| `background.js` | service worker | Builds context menus from saved signatures, handles shortcuts, sends commands to tabs, injects `replay.js` + `content.js` into tabs that lack them. |
| `content.js` | every page and frame | Finds the pad (`findPad`), records strokes (`startRecording`), handles `record` / `draw` messages, blocks right-click from drawing on pads. |
| `replay.js` | pages and Manage page | `SigReplay.draw(pad, sig, opts)`: maps stored points to screen coordinates and fires pointer, mouse and touch events. Blocks trusted input while drawing. |
| `manage.html` / `manage.js` | extension page | List, rename, delete, default; test pad; draw-new pad; image import UI. |
| `pad.js` | Manage page | `SimplePad`: a pad that behaves like a typical website pad and deliberately ignores `isTrusted`, so the test pad exercises the real replay path. |
| `trace.js` | Manage page | `SigTrace.load / otsu / trace`: grayscale, threshold, underline removal, Zhang-Suen thinning, path walking, RDP simplify, densify. |

Message flow: menu click or shortcut -> `background.js` `send()` ->
`chrome.tabs.sendMessage` -> `content.js` listener -> `SigReplay.draw`.

## Data model (`chrome.storage.local`)

```js
sigs: [
  // recorded on a website: points are 0..1 of that pad's box
  { name, strokes, padAspect },
  // drawn on the Manage page or imported from an image:
  // points are 0..1 of the ink's bounding box, fitted into any pad on replay
  { name, strokes, fit: true, aspect, source: 'drawn' | 'image' }
]
defaultSig: 'name'
```

`strokes` is an array of strokes; each stroke is an array of `[x, y]` pairs.
Names are unique and act as ids. The legacy key `signatureStrokes` (v1, single
signature) is migrated on read; keep that migration.

## Lessons already paid for

These were all real bugs. Do not regress them.

1. **Tabs open before install have no content script.** `send()` catches the
   failed message, injects the scripts with `chrome.scripting`, and retries.
   Both scripts guard against double loading.
2. **Right-click draws on some pads.** `content.js` stops button-2 pointer and
   mouse events on pads in the capture phase. The context menu still opens.
3. **Listening on the canvas is not enough to record.** Some sites (vsign.co.il
   was the first) never deliver events to a listener added on the pad element.
   The recorder listens on `window` in the capture phase for pointer, mouse and
   touch events.
4. **Real mouse movement corrupts a replay.** While `SigReplay` draws, trusted
   input events are swallowed in the capture phase.
5. **Events go to the element under the point**, found with
   `document.elementFromPoint`, not blindly to the pad, because pads often have
   a drawing layer on top.
6. **All three event families are fired** (pointer, mouse, touch), since pad
   libraries differ in which one they listen to.
7. **Image import**: a printed underline used to be traced as a stroke.
   `removeUnderlines` drops long horizontal runs but keeps columns where ink
   continues above and below (a pen stroke crossing the line).

## Testing

- `python tests/smoke_test.py` loads `manage.html` headlessly with a stubbed
  `chrome.storage`, draws with the mouse, saves, and checks the test pad
  received the replay. Run it after touching `replay.js`, `pad.js` or `manage.js`.
- `node --check signature-stamp/*.js` catches syntax errors quickly.
- Manual checks that automation does not cover: a real site in Chrome
  (context menu, shortcuts, iframes) and <https://szimek.github.io/signature_pad/>.
- `trace.js` has no automated test yet. It is pure functions over
  `{ W, H, gray }`, so it can run in Node with `global.window = {}`.

## Ideas not done yet

- Icons for the extension (none are declared in the manifest).
- Export / import of the signature library as a file.
- Per-site default signature, and remembered size or position per site.
- Variable replay speed and slight natural jitter options.
- Automated test for `trace.js` with synthetic images.
- Firefox support.
