// Tests for extension/trace.js on synthetic drawings. No browser and no dependencies:
//
//     node tests/trace_test.js
//
// Every shape is drawn here with a round pen into a grayscale buffer, the same { W, H, gray }
// that SigTrace.load() makes from an image. No real signatures are used.
const path = require('path');

global.window = {};
require(path.join(__dirname, '..', 'extension', 'trace.js'));
const { trace, otsu } = global.window.SigTrace;

// ---------- drawing ----------
function page(W, H) {
  return { W, H, gray: new Uint8Array(W * H).fill(255) };
}
// Draw a polyline with a round pen `width` px wide, with a soft edge like a scan has.
// `level` is how dark the ink is: 0 = black, towards 255 = fainter.
function pen(img, pts, width = 6, level = 0) {
  const r = width / 2;
  for (let s = 1; s < pts.length; s++) {
    const [ax, ay] = pts[s - 1], [bx, by] = pts[s];
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), x1 = Math.min(img.W - 1, Math.ceil(Math.max(ax, bx) + r + 1));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), y1 = Math.min(img.H - 1, Math.ceil(Math.max(ay, by) + r + 1));
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
        const d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
        const v = Math.max(level, Math.min(255, (d - r + 0.5) * 255));
        if (v < img.gray[y * img.W + x]) img.gray[y * img.W + x] = v;
      }
    }
  }
  return img;
}
const curve = (f, n = 200) => Array.from({ length: n + 1 }, (_, i) => f(i / n));

// ---------- checking ----------
let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -> ' + detail}`);
}
const run = (img, opts = {}, minLen = 8, dropLines = true) => trace(img, 128, minLen, dropLines, opts);
const first = s => s[0], last = s => s[s.length - 1];
const lengthOf = s => s.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - s[i][0], p[1] - s[i][1]), 0);
const describe = r => (r ? r.pixelStrokes.map(s => `[${first(s).map(Math.round)} -> ${last(s).map(Math.round)}, ${Math.round(lengthOf(s))}px]`).join(' ') : 'null');

// ---------- tests ----------
{
  const r = run(page(200, 100));
  check('blank page gives null', r === null);
}

{
  const wave = () => pen(page(400, 200), curve(t => [40 + 320 * t, 100 + 40 * Math.sin(t * 9)]));
  const rtl = run(wave()), ltr = run(wave(), { rtl: false });
  check('a wavy line is one stroke', rtl && rtl.strokes.length === 1, describe(rtl));
  check('right to left: it starts at the right end', rtl && first(rtl.strokes[0])[0] > 0.9 && last(rtl.strokes[0])[0] < 0.1, describe(rtl));
  check('left to right: it starts at the left end', ltr && first(ltr.strokes[0])[0] < 0.1 && last(ltr.strokes[0])[0] > 0.9, describe(ltr));
  const all = rtl.strokes.flat();
  check('points are normalised to 0..1', all.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1));
  check('aspect is width / height of the ink', Math.abs(rtl.aspect - rtl.box.w / rtl.box.h) < 1e-9 && rtl.aspect > 3 && rtl.aspect < 5, String(rtl.aspect));
  check('otsu finds a threshold between ink and paper', otsu(wave()) > 0 && otsu(wave()) < 255, String(otsu(wave())));
}

{
  // Two lines crossing: the pen goes straight through the crossing, twice.
  const img = page(300, 260);
  pen(img, [[60, 40], [240, 220]]);
  pen(img, [[240, 40], [60, 220]]);
  const r = run(img);
  check('an X is two strokes', r && r.strokes.length === 2, describe(r));
  check('each goes corner to corner', r && r.strokes.every(s => Math.abs(first(s)[0] - last(s)[0]) > 0.8 && Math.abs(first(s)[1] - last(s)[1]) > 0.8), describe(r));
  check('each starts at the top', r && r.strokes.every(s => first(s)[1] < last(s)[1]), describe(r));
}

{
  // Crossing at a shallow angle: the two lines share a long stretch of skeleton.
  const img = page(400, 240);
  pen(img, [[40, 100], [360, 140]], 7);
  pen(img, [[40, 140], [360, 100]], 7);
  const r = run(img);
  check('a shallow crossing is two strokes', r && r.strokes.length === 2, describe(r));
  check('both run the full width', r && r.strokes.every(s => Math.abs(first(s)[0] - last(s)[0]) > 0.9), describe(r));
  const slopes = r ? r.pixelStrokes.map(s => Math.sign((last(s)[1] - first(s)[1]) * (last(s)[0] - first(s)[0]))) : [];
  check('they cross rather than bounce off each other', slopes.length === 2 && slopes[0] === -slopes[1], describe(r));
}

{
  // Sharp peaks drawn with a thick pen: near each tip the way up and the way down merge.
  const zig = [[40, 210], [75, 40], [100, 210], [135, 40], [160, 210], [195, 40], [220, 210]];
  const r = run(pen(page(260, 250), zig, 10));
  const drawn = lengthOf(zig);
  check('a zigzag with merged peaks is one stroke', r && r.strokes.length === 1, describe(r));
  check('and reaches into every peak', r && lengthOf(r.pixelStrokes[0]) > drawn * 0.93, `${r && Math.round(lengthOf(r.pixelStrokes[0]))} of ${Math.round(drawn)}px`);
  // Just under the first peak (75, 40) the two sides are 5 px apart: less than the pen is wide.
  // They must still come out as two lines side by side, not as one line walked twice.
  const xs = r ? r.pixelStrokes[0].filter(([x, y]) => y > 52 && y < 58 && x > 55 && x < 95).map(q => q[0]) : [];
  check('the two sides of a peak stay apart up to the tip', xs.length >= 2 && Math.max(...xs) - Math.min(...xs) > 3,
    xs.map(x => x.toFixed(1)).join(' '));
}

{
  // A line that loops over itself, like a handwritten "l".
  const loop = curve(t => [50 + 300 * t - 55 * Math.sin(t * 2 * Math.PI), 150 - 45 * (1 - Math.cos(t * 2 * Math.PI))]);
  const r = run(pen(page(400, 220), loop, 5));
  check('a self-crossing loop is one stroke', r && r.strokes.length === 1, describe(r));
  check('that covers the whole line', r && lengthOf(r.pixelStrokes[0]) > lengthOf(loop) * 0.93, `${r && Math.round(lengthOf(r.pixelStrokes[0]))} of ${Math.round(lengthOf(loop))}px`);
}

{
  // Separate letters: reading order, each from the top.
  const img = page(400, 200);
  pen(img, [[80, 160], [80, 40]]);
  pen(img, [[200, 160], [200, 40]]);
  pen(img, [[320, 160], [320, 40]]);
  const rtl = run(img), ltr = run(img, { rtl: false });
  const xs = r => r.strokes.map(s => first(s)[0]);
  check('three bars are three strokes', rtl && rtl.strokes.length === 3, describe(rtl));
  check('right to left: right bar first', rtl && xs(rtl)[0] > xs(rtl)[1] && xs(rtl)[1] > xs(rtl)[2], describe(rtl));
  check('left to right: left bar first', ltr && xs(ltr)[0] < xs(ltr)[1] && xs(ltr)[1] < xs(ltr)[2], describe(ltr));
  check('each bar is drawn downwards', rtl && rtl.strokes.every(s => first(s)[1] < last(s)[1]), describe(rtl));
}

{
  // The pen ran dry for a moment: the line carries on across the break.
  const img = page(400, 120);
  pen(img, [[40, 60], [190, 60]]);
  pen(img, [[204, 60], [360, 60]]);
  const r = run(img, {}, 8, false);
  check('a line with a small break is one stroke', r && r.strokes.length === 1, describe(r));
  check('that runs the full width, straight over the break', r && r.strokes.length === 1 &&
    lengthOf(r.pixelStrokes[0]) > 300 && r.pixelStrokes[0].every(([, y]) => Math.abs(y - 60) < 2), describe(r));
}

{
  // A wide break is not a slip of the pen: two strokes, and nothing drawn in between.
  const img = page(400, 120);
  pen(img, [[40, 60], [170, 60]]);
  pen(img, [[230, 60], [360, 60]]);
  const r = run(img, {}, 8, false);
  check('a line with a wide gap stays two strokes', r && r.strokes.length === 2, describe(r));
  check('with nothing drawn across the gap', r && r.pixelStrokes.every(s => s.every(([x]) => x < 176 || x > 224)), describe(r));
}

{
  // A gap too wide to join by shape alone, but the scan still shows faint ink in it (the pen ran dry, it was not
  // lifted): too light to pass the threshold of 128, clearly darker than the paper.
  const img = page(400, 120);
  pen(img, [[40, 60], [170, 60]]);
  pen(img, [[170, 60], [210, 60]], 6, 175);
  pen(img, [[210, 60], [360, 60]]);
  const r = run(img, {}, 8, false);
  check('faint ink across a wide gap joins the two pieces', r && r.strokes.length === 1 && lengthOf(r.pixelStrokes[0]) > 300, describe(r));
}

{
  // A blot where the pen was put down must not grow extra little strokes or hooks.
  const img = page(400, 120);
  pen(img, [[40, 60], [350, 60]]);
  pen(img, [[346, 57], [352, 62]], 17);
  const r = run(img, {}, 8, false);
  check('a line that starts in a blot is one plain stroke', r && r.strokes.length === 1 &&
    lengthOf(r.pixelStrokes[0]) < 330 && r.pixelStrokes[0].every(([, y]) => Math.abs(y - 60) < 4), describe(r));
}

{
  // A thick line with a ragged edge, like a felt pen on paper: the stroke should not wobble with it.
  const img = page(420, 140);
  pen(img, [[40, 70], [380, 70]], 16);
  for (let x = 50; x < 380; x += 23) pen(img, [[x, 70 + (x % 2 ? 7 : -7)], [x + 6, 70 + (x % 2 ? 7 : -7)]], 6);
  const r = run(img, {}, 8, false);
  const ys = r ? r.pixelStrokes[0].filter(([x]) => x > 70 && x < 350).map(q => q[1]) : [];
  check('a ragged thick line is drawn steadily', r && r.strokes.length === 1 && Math.max(...ys) - Math.min(...ys) < 1.5,
    `${r && r.strokes.length} stroke(s), wobble ${(Math.max(...ys) - Math.min(...ys)).toFixed(2)}px`);
}

{
  // A loose end that stops just short of the side of another line is joined to it.
  // Here: a stem running up into a bar. Without the break it would be a plain "T".
  const img = page(300, 240);
  pen(img, [[40, 50], [260, 50]]);
  pen(img, [[150, 200], [150, 62]]);
  const r = run(img, {}, 8, false);
  check('a stem stopping short of a bar is joined to it',
    r && r.pixelStrokes.some(s => s.some(([x, y]) => y > 53.5 && y < 58 && Math.abs(x - 150) < 4)), describe(r));
}

{
  // A loop resting on a line: the pen comes along the line, goes around the loop and carries on.
  const img = page(400, 220);
  pen(img, [[40, 160], [360, 160]]);
  pen(img, curve(t => [200 + 40 * Math.sin(t * 2 * Math.PI), 120 + 40 * Math.cos(t * 2 * Math.PI)]));
  const r = run(img, {}, 8, false);
  check('a loop touching a line is drawn in the same stroke', r && r.strokes.length === 1, describe(r));
  check('and nothing of it is left out', r && lengthOf(r.pixelStrokes[0]) > (320 + 2 * Math.PI * 40) * 0.93, describe(r));
}

{
  // A loop that does not quite close.
  const img = page(300, 240);
  pen(img, curve(t => [150 + 70 * Math.cos(0.1 + t * (2 * Math.PI - 0.2)), 120 + 70 * Math.sin(0.1 + t * (2 * Math.PI - 0.2))]));
  const r = run(img, {}, 8, false);
  const ring = r && r.pixelStrokes[0];
  check('a loop with a small break is closed', r && r.strokes.length === 1 && Math.hypot(first(ring)[0] - last(ring)[0], first(ring)[1] - last(ring)[1]) < 2, describe(r));
}

{
  // A short hook sticking out of a line is drawn on the way past, not as a stroke of its own afterwards.
  const img = page(400, 160);
  pen(img, [[40, 100], [360, 100]]);
  pen(img, [[200, 100], [211, 80]]);
  const r = run(img, {}, 8, false);
  check('a line with a short hook is one stroke', r && r.strokes.length === 1, describe(r));
  check('that goes into the hook', r && r.pixelStrokes[0].some(([, y]) => y < 84), describe(r));
  check('and still runs from end to end', r && r.strokes.length === 1 && Math.abs(first(r.strokes[0])[0] - last(r.strokes[0])[0]) > 0.95, describe(r));
}

{
  // A printed line under the signature.
  const make = () => {
    const img = pen(page(500, 220), curve(t => [120 + 240 * t, 80 + 35 * Math.sin(t * 9)]));
    return pen(img, [[20, 170], [480, 170]], 3);
  };
  const off = run(make(), {}, 8, false), on = run(make(), {}, 8, true);
  check('the underline is traced when asked to keep it', off && off.strokes.length === 2, describe(off));
  check('and dropped by default', on && on.strokes.length === 1 && on.box.w < 300, describe(on));
}

{
  // Dust is ignored, a deliberate dot is kept.
  const base = () => pen(page(400, 200), curve(t => [40 + 320 * t, 120 + 30 * Math.sin(t * 9)]));
  const dust = base(); pen(dust, [[200, 30], [201, 30]], 3);
  const dot = base(); pen(dot, [[200, 30], [200.5, 30]], 12);
  const a = run(dust), b = run(dot), c = run(dot, {}, 20);
  check('a speck smaller than the limit is ignored', a && a.strokes.length === 1, describe(a));
  check('a dot larger than the limit is kept', b && b.strokes.length === 2, describe(b));
  check('raising the limit removes it', c && c.strokes.length === 1, describe(c));
}

{
  // Pinholes in the ink (mottled scan) must not turn a line into a string of loops.
  const img = pen(page(400, 140), [[40, 70], [360, 70]], 10);
  for (let x = 80; x < 340; x += 37) img.gray[70 * img.W + x] = img.gray[71 * img.W + x] = 255;
  const r = run(img, {}, 8, false);
  check('pinholes in a thick line are filled', r && r.strokes.length === 1 && lengthOf(r.pixelStrokes[0]) < 340, describe(r));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
