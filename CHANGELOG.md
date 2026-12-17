# Changelog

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
