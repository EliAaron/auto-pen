# Notes for agents working on Auto Pen

The full name is "Auto Pen: Signature Autofill" (`name` in the manifest, which
is also the label of the right-click menu); "Auto Pen" is the short form used
on the Manage page. The owner chose it on 2026-12-18: an autopen is a machine
that signs for you, and "Signature Autofill" carries the words people search
for. Earlier names: Signature Stamp until 2.4, Autograph in 2.5 (too clever
for the owner), Auto Signature in 2.6 and 2.7 (taken on Firefox Add-ons by
email-signature add-ons). The repository (`EliAaron/auto-pen` on GitHub)
and the extension folder were renamed with it; the folder was `auto-pen/` for
a moment and is `extension/` since the owner moved the repo into a folder that
is itself called `auto-pen`. Three names in
the code are older and stay: `SigReplay` and `SigTrace` ("Sig" is for
signature), the content script's guard `__signatureStampLoaded` (a tab that
still holds the script of an earlier version must recognise the new one as the
same, or both would draw), and the backup format `signature-backup` (old
backup files must keep loading). Renaming the folder of a loaded unpacked
extension gives it a new id and an empty storage: tell the owner to save a
backup file first.

Auto Pen is a Manifest V3 extension for Chrome, Edge and Firefox that
stores handwritten signatures and redraws them on signature pads of arbitrary
websites by dispatching synthetic pen events. The owner intends to publish it
in the Chrome Web Store and on Firefox Add-ons. Read `README.md` for the
user-facing picture.

## Ground rules

- **Never auto-confirm.** The extension draws a signature and stops. It must
  not click a site's confirm, submit or approve button. Keep it that way.
- **No real signatures in the repo.** No signature images, exports or storage
  dumps in commits, tests or fixtures. Use synthetic shapes in tests.
- **No build step, no dependencies.** Plain JS, HTML and CSS that the browser
  loads directly from `extension/`. Do not add a bundler or framework
  unless the owner asks for one. `tools/make_package.py` only zips the folder.
- **One folder for all browsers.** The same files and the same `manifest.json`
  load in Chrome, Edge and Firefox. Do not split them into a copy per browser.
- **No network.** The extension makes no requests and loads no remote code.
- Bump `version` in `extension/manifest.json` and add a `CHANGELOG.md`
  entry for every user-visible change.
- Line endings are LF (`.gitattributes`).

## Architecture

| File | Runs in | Role |
|---|---|---|
| `background.js` | service worker (Chrome, Edge), event page (Firefox) | Builds context menus from saved signatures, handles shortcuts, sends commands to tabs, injects `replay.js` + `content.js` into tabs that lack them. |
| `content.js` | every page and frame | Finds the pad (`findPad`), records strokes (`startRecording`), handles `record` / `draw` messages, blocks right-click from drawing on pads. |
| `replay.js` | pages and Manage page | `SigReplay.draw(pad, sig, opts)`: maps stored points to screen coordinates and fires pointer, mouse and touch events. Blocks trusted input while drawing. |
| `manage.html` / `manage.js` | extension page | Six side tabs (`showTab`): My signatures (list, test, rename, delete, default), test pad, draw-new pad with play-back, image import UI with stroke editing (reverse, reorder, remove), backup file save and load, shortcuts. |
| `pad.js` | Manage page | `SimplePad`: a pad that behaves like a typical website pad and deliberately accepts untrusted events, so the test pad exercises the real replay path. The test pad is `locked`: it takes replayed strokes only, because the owner found a test pad one can sign on confusing ("I draw and expect it to do something with it"). |
| `trace.js` | Manage page | `SigTrace.load / otsu / trace`: grayscale, threshold, underline removal, Zhang-Suen thinning, skeleton graph, pen path through junctions, writing order, smoothing, RDP simplify, densify. See "How the tracer works". |

Message flow: menu click or shortcut -> `background.js` `send()` ->
`chrome.tabs.sendMessage` -> `content.js` listener -> `SigReplay.draw`.

## Browsers

One manifest serves all of them. What is in it for that reason:

- `background` has both `service_worker` (Chrome, Edge) and `scripts`
  (Firefox, which has no extension service workers). Each browser ignores the
  other key. Chrome before 121 refused the pair, hence `minimum_chrome_version`.
  So `background.js` must run both as a service worker and as an event page:
  no DOM, nothing in variables that has to outlive an event, listeners
  registered at the top level.
- `options_ui` with `open_in_tab` instead of `options_page`, which Firefox
  does not know.
- `browser_specific_settings.gecko`: the add-on `id` (Mozilla does not allow
  changing it after the first published version), `strict_min_version` 140
  (the first desktop version that reads `data_collection_permissions`), and
  `data_collection_permissions: none`, which Mozilla requires of new add-ons.
- Mozilla's linter gives two warnings that are expected: `service_worker` is
  ignored, and the Android note about `strict_min_version`. Android is not
  supported (no context menus, no hotkeys).

Use the `chrome.*` namespace everywhere; Firefox has it, with promises in
Manifest V3. Differences that showed up:

- Firefox puts content scripts into tabs that are already open when the add-on
  is installed, Chrome does not (lesson 1). The injection in `send()` is still
  needed in Firefox after an update or for a tab it could not reach earlier.
- Desktop Firefox has no `Touch` constructor. `replay.js` catches that and
  sends pointer and mouse events only.
- Match patterns with a port (`http://127.0.0.1:8000/*`) match nothing in
  Firefox. Compare `tab.url` instead.
- The shortcut settings are in another place. The Shortcuts tab opens them
  with `chrome.commands.openShortcutSettings()` in Firefox and with a tab on
  `chrome://extensions/shortcuts` in Chrome and Edge, and swaps its hint when
  the page runs under `moz-extension:`. Elements with `data-key` show what
  `chrome.commands.getAll()` reports, so do not write a key into page text
  without it.
- A temporary add-on in Firefox loses its storage when Firefox closes.

## Manage page layout

Decisions the owner made after trying other arrangements; keep them.

- Everything is in the tab area. The saved signatures used to sit above the
  tabs and pushed them down as the list grew.
- The tab area has one size on every tab: it takes the height the window
  leaves (`flex: 1 1 0` in a column of `100vh`) and a long panel scrolls inside.
  Do not let a panel's content set the size. The smoke test compares the size
  on all tabs.
- Nothing switches tabs behind the user's back. Saving a drawn or imported
  signature stays on its tab and confirms with a line of text. Only a direct
  request moves: a click on a tab, Test on a saved signature, choosing or
  pasting an image.
- The list is filled while its tab may be hidden, so thumbnails get their size
  as numbers (`renderSig(cv, sig, 132, 48)`), not from layout. The import
  preview does measure its panel, which is why `loadImageFile` shows the tab
  first.

Icons live in `extension/icons/`. Chrome does not take SVG for manifest
icons, so the PNG files are committed. `icon.svg` is the source for 48 and
128 px and for the Manage page header; `icon-small.svg` is a simpler drawing on
a pixel grid for 16 and 32 px. After changing either SVG, run
`python tools/make_icons.py` (needs Playwright, like the smoke test) and commit
the PNG files. The scribble in the icon is an abstract shape: never put a real
signature there.

## Publishing

`PUBLISHING.md` has the steps for both stores and the texts of the listings;
`PRIVACY.md` is the policy the listings link to; `store/` holds the screenshots
and the promo tile, rendered by `python tools/make_store_images.py` from the
real pages with computed scribbles. Keep them true: a change to what is
stored, to permissions or to anything that touches the network must be
reflected in `PRIVACY.md` and in the permission texts of `PUBLISHING.md` in the
same commit, because the stores hold the owner to them. After a visible change
to the Manage page, render the pictures again.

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
importDir: 'rtl' | 'ltr'   // writing direction last chosen for an image import (default rtl)
```

`strokes` is an array of strokes; each stroke is an array of `[x, y]` pairs.
Names are unique and act as ids. The legacy key `signatureStrokes` (v1, single
signature) is migrated on read; keep that migration.

A backup file (`signatures-<date>.signature.json`, ignored by git) is
`{ format: 'signature-backup', version: 1, saved, defaultSig, sigs }`. Loading
one adds the signatures that are not there yet (same strokes = already there;
same name, other strokes = added as "name (2)") and never replaces anything.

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

8. **Image import: walking the skeleton pixel by pixel cut the signature at
   every crossing** and replayed the pieces right-most first, each in a random
   direction. The tracer now builds a graph and pairs the lines at a junction by
   least turn. Do not go back to a greedy pixel walk.
9. **Thinning merges the two sides of a sharp peak into one line near the tip**,
   and does the same to lines that cross at a shallow angle. Treating that line
   as drawn once splits the stroke there. Such an edge gets a twin and is walked
   twice. For the same reason `isSpur` must not prune a short dead end that two
   lines run into: it is the tip of a peak, not a thinning hair. Walking the
   same pixels twice looked like one line that forks, so the two passes are
   moved apart by as much as the ink is wider there than on the lines next to
   it (`distMap`), which draws a peak as a narrow V.
10. **Small breaks in the ink are drawn across.** A loose end facing another
    loose end, or the side of a line just in front of it, is joined to it by a
    straight line that is part of the stroke. Until 2.4 the pen was lifted over
    the break, so that no ink was added; the owner asked for a continuous line
    instead. Keep the limits (`bridgeGaps`: 4 pen widths between two ends,
    3 to the side of a line) tight, since a wrong join now shows. Rules that
    came from real examples: two loose ends are joined before a loose end and
    the side of a line, the tip of a peak is never a loose end, and a loose end
    is not joined to a line that branches off its own line close by (`tooNear`),
    which turned a blot at the start of a stroke into a hook.
11. **The tracer runs on every slider move.** Paper grain turned into ink by a
    high threshold gives thousands of loose ends. Anything that compares loose
    ends or skeleton points pairwise needs the grid in `bridgeGaps`, or the
    page freezes for seconds.
12. **The pen must not jump back for a small piece.** The owner's complaint
    about 2.3 was a replay that drew a long stroke, went back for a curl it had
    passed, and carried on. In `strokesOf`: a closed loop that touches another
    path is joined into it, a short dead end at a junction is walked there and
    back on the way past, and small leftover pieces are folded into the path
    they hang on (step 7). When in doubt, fewer strokes in reading order beat a
    cleverer guess.
13. **Where the ink only gets faint, the break is wider than the limits of
    lesson 10 allow, and the owner still sees one line.** `faint()` reads the
    grey values along the straight line between the two points: if every sample
    is clearly darker than the paper (`g.ink.weak`, from the mean and spread of
    the paper pixels), the join is allowed up to 10 pen widths between two ends
    and 4 to the side of a line. Without that evidence the tight limits hold.
    The paper statistics use only pixels lighter than both the chosen threshold
    and Otsu's, otherwise a low Sensitivity setting counts faint ink as paper.
14. **A thick or ragged line made the traced line shake.** The skeleton of a
    wide line wanders with every bump of its edge. `smoothStroke` averages over
    about 0.8 pen widths, separately between corners (a bend of more than 60
    degrees), so corners and ends stay where they are. `isSpur` also drops a
    branch that hardly sticks out of the ink it starts in (its length plus the
    ink radius at its tip against the radius at the junction): that is a blot.
    The two passes over a twin edge move apart evenly toward the fork, never
    wider in the middle, or the pair looks like a lens.
15. **A backup file is outside input.** `cleanSig` in `manage.js` keeps only the
    known fields with the right types before anything is stored, and names go
    into the page with `textContent`. Keep both.

## How the tracer works

`trace()` in `trace.js`, in order:

1. Threshold, `removeUnderlines`, `fillHoles` (pinholes), `dropSpecks` (blobs
   smaller than the speck limit), `distMap` (how far each ink pixel is from the
   edge of the ink), `thin`, `unstair` (so that only real branch points have
   more than two neighbours).
2. `buildGraph`: nodes are line ends and junctions, edges are the pixel chains
   between them. `tidyGraph` removes thinning hairs and tiny loops and merges
   junctions joined by a bridge shorter than about a pen width.
3. `bridgeGaps` adds `gap` edges, straight lines across small breaks in the
   ink, and across wider ones where the image shows faint ink (`faint`).
4. `strokesOf` adds twins for edges the pen went over twice, pairs the edge ends
   at every node by least turn (`matchEnds`), joins closed loops into the path
   they touch, moves the two passes over a twin apart, walks the pairs into
   strokes, and folds small leftovers into the path they hang on.
5. `orderStrokes` sorts blobs of ink, and chains inside a blob, in reading
   direction (`opts.rtl`), and starts each chain at its top end unless the other
   end is far more to the start side.
6. `smoothStroke` (corners kept), simplify, densify, normalise to the ink's
   bounding box.

All distances are in units of the measured pen width (`penWidth`), so the same
rules hold for a thin scan and a thick one. Stroke order is a guess from the
shape: change the rules only with `tests/trace_test.js` and real examples
(kept outside the repo) side by side.

## Testing

- `node tests/trace_test.js` runs the tracer on synthetic drawings (crossings,
  merged peaks, loops, breaks, faint ink, blots, ragged lines, hooks, underline,
  specks). It needs only Node. Run it after touching `trace.js`, and add a
  shape for every new rule.
- `python tests/smoke_test.py` loads `manage.html` headlessly with a stubbed
  `chrome.storage`, draws with the mouse, saves, checks the test pad received
  the replay, imports a synthetic image, changes the stroke order by hand, and
  saves and loads a backup file. It also checks the tabs (which one opens,
  that saving stays put, that the area keeps its size), that drawing by hand
  leaves no ink on the test pad, and that the Shortcuts tab shows the keys a
  stubbed `chrome.commands` reports. Run it after touching `replay.js`, `pad.js`,
  `manage.js` or `manage.html`. It also checks that every icon named
  in the manifest exists in the size it is declared for.
- `python tests/firefox_test.py` (needs Selenium and an installed Firefox)
  loads the folder as a temporary add-on in headless Firefox, with the real
  extension storage and the real background script: Manage page, drawing on a
  web page and in an iframe, the right-click menu (opened with a real
  right-click and read from the browser's own window), recording. Run it after
  touching `manifest.json`, `background.js` or `content.js`.
- `node --check extension/*.js` catches syntax errors quickly.
- `npx web-ext lint --source-dir extension` is the check Mozilla runs on
  an upload. Two warnings are expected, see "Browsers".
- Manual checks that automation does not cover: the hotkeys in both browsers,
  the context menu on a real site in Chrome, and a real signing site. On
  <https://szimek.github.io/signature_pad/> a replay through the Firefox
  right-click menu and through the content script in Edge was checked once
  with a synthetic scribble (2.6); that library drops points that arrive
  faster than 16 ms or closer than 5 px, so a stroke of very few points comes
  out wrong there, while stored signatures are dense enough.
- `trace.js` is pure functions over `{ W, H, gray }` apart from `load`, which
  is why it runs in Node with `global.window = {}`.

## Ideas not done yet

- Remembered size or position per site. (A default signature per site was
  offered and the owner does not want it.)
- Variable replay speed and slight natural jitter options.
- An automated check of the loaded extension in Chrome like the Firefox one:
  branded Chrome ignores `--load-extension`; Edge accepts it.
