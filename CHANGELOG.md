# Changelog

## 2.9 (2026-12-18)
- Manage page: new **Shortcuts** tab. It shows the keys as the browser has them
  now, also after you changed or removed one, and a **Change shortcuts** button
  opens the browser's own page for that. The shortcut line that sat under the
  tabs is gone.
- The project is published under the MIT licence, with a privacy policy
  (`PRIVACY.md`). The repository is now called `auto-pen` and the extension is
  in its `extension` folder; if you load it from the folder, save a backup file,
  load the renamed folder and load the backup.

## 2.8 (2026-12-18)
- The extension is now called **Auto Pen: Signature Autofill**, "Auto Pen" for
  short. An autopen is a machine that signs for you; the second half is there
  so that a search for "signature" finds it. Saved signatures are not affected.
- Manage page: your saved signatures are now the first tab, **My signatures**,
  as a compact list with the default on top. Nothing sits above the tabs any
  more, so they no longer move down as you add signatures.
- Manage page: the tab area keeps one size, whatever the tab holds. It fills
  the window, and a long list scrolls inside it.
- Draw new signature: saving no longer jumps to the test pad. The drawing
  stays where it is; you can go on drawing and save again, or clear the pad
  for another one. New **Play it back** button, which redraws what is on the
  pad stroke by stroke, before or after you save.
- Add signature from image: after saving, a line confirms it, and the preview
  takes the height the tab has room for, so the Save button stays in view.

## 2.7 (2026-12-18)
- Manage page: the lower part is now four tabs down the left side, **Test
  pad**, **Draw new signature**, **Add signature from image** and **Backup
  file**, one showing at a time. Your saved signatures stay above them. The
  page opens on the test pad, or on drawing while nothing is saved yet, and a
  reload stays on the tab you were on.
- The test pad can no longer be drawn on by hand. It only shows how a saved
  signature is replayed; to add a signature, use one of the other tabs.

## 2.6 (2026-12-17)
- The extension is now called **Auto Signature**, a name that says what it does
  (it was Autograph in 2.5 and Signature Stamp before). Saved signatures are
  not affected.
- **Firefox**: the extension now also runs in Firefox 140 or later, from the
  same folder. The Manage page tells Firefox users where Firefox keeps the
  shortcut settings. Chrome 121 or later is now required.
- Image import: lines are steadier. The traced line follows the middle of the
  ink without the small wobbles a thick or ragged pen line used to give, and
  sharp corners stay sharp.
- Image import: where the ink only gets faint, the line carries on through the
  faint part, also over a longer distance than a clean break is closed. A small
  hook inside a loop is now joined to the line it belongs to.
- Image import: a blot at the start of a line no longer becomes a hook, and a
  stretch the pen went over twice no longer bulges in the middle.
- Signatures imported with an earlier version keep their old strokes. Import
  the image again to get the new result.

## 2.5 (2026-12-17)
- The extension is now called **Autograph** (it was Signature Stamp), with a new
  icon: a signature and a pen. Saved signatures are not affected.
- Image import: a small break in the ink no longer breaks the line. The pen
  carries straight on across it, and a loop that does not quite close is closed.
- Image import: a sharp turn is drawn as two lines side by side that meet at
  the tip, the way a pen makes it, instead of one line that forks.
- Image import: the pen no longer jumps back for a small piece it passed
  earlier. A hook, a blot or a loop that touches the line is drawn on the way
  past, so a joined-up signature usually comes out as one stroke.
- Image import: if the order is still wrong, fix it by hand. Click a line in
  the preview, then draw it the other way, earlier or later, or remove it.
- Image import: simpler names for the settings (Sensitivity, Ignore dots
  smaller than, Printed line, Writing direction).
- New: **Save a backup file** and **Load a backup file** on the Manage page,
  to keep your signatures safe or move them to another computer. Loading adds
  what is missing and never replaces what is there.
- Signatures imported with an earlier version keep their old strokes. Import
  the image again to get the new result.

## 2.4 (2026-12-17)
- The extension has an icon. It shows in the toolbar, in the right-click menu,
  on `chrome://extensions` and on the Manage page.

## 2.3 (2026-12-17)
- Image import follows the pen instead of cutting the signature up at every
  crossing. Lines are traced straight through crossings, a sharp peak or a
  stretch the pen went over twice stays in one stroke, and strokes are replayed
  in writing order. A cursive signature now comes out as one or a few long
  strokes rather than dozens of pieces drawn right-most first.
- Image import: new **Written** setting, right to left or left to right. It is
  remembered for the next import.
- Image import: the preview colours the pen path by order (orange first, blue
  last), numbers the place each stroke starts, and has a **Play order** button.
- Image import: small gaps where the pen ran dry no longer break the order. The
  pen is still lifted over them, so nothing is drawn that the image does not show.
- Image import: pinholes in the ink are filled. "Ignore specks" now goes by the
  size of a blob of ink, so a deliberate dot is kept.
- Signatures imported with an earlier version keep their old strokes. Import the
  image again to get the new stroke order.
- Tests: `tests/trace_test.js` for the tracer (synthetic shapes, Node only), and
  the smoke test now covers image import.

## 2.2 (2026-12-17)
- Manage page: draw a new signature directly in the extension.
- Manage page: test pad that replays a signature the same way websites receive it.
- Replay code moved into a shared `replay.js`.

## 2.1 (2026-12-17)
- Image import removes a long straight underline, keeping strokes that cross it.

## 2.0 (2026-12-17)
- Several named signatures, with a default.
- Manage page (toolbar icon or right-click menu).
- Import a signature from an image by tracing it into pen strokes.

## 1.4 (2026-12-17)
- Real mouse and touch input is blocked while a signature is being drawn.

## 1.3 (2026-12-17)
- Recorder listens on the whole window, so pads that hide events still record.
- Stroke counter while recording. SVG pads are detected as well as canvas pads.

## 1.2 (2026-12-17)
- Right-clicking a pad no longer leaves a mark on it.
- `Alt+Shift+R` starts recording.

## 1.1 (2026-12-17)
- Works in tabs that were open before the extension was installed.
- Better choice of the signature pad over other canvases on the page.

## 1.0 (2026-12-17)
- Record a signature on a pad and redraw it via right-click or `Alt+Shift+S`.
