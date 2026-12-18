const $ = id => document.getElementById(id);

async function getState() {
  const d = await chrome.storage.local.get(['sigs', 'defaultSig', 'signatureStrokes']);
  let sigs = d.sigs || [];
  if (!d.sigs && d.signatureStrokes) sigs = [{ name: 'My signature', strokes: d.signatureStrokes }];
  return { sigs, def: d.defaultSig || (sigs[0] && sigs[0].name) };
}
async function setState(sigs, def) {
  if (!sigs.some(s => s.name === def)) def = sigs[0] ? sigs[0].name : undefined;
  await chrome.storage.local.set({ sigs, defaultSig: def ?? null });
  await chrome.storage.local.remove('signatureStrokes');
}

// Draw a signature into a canvas, fitted with its real proportions.
// The size is given, not measured: the list is also filled while its tab is hidden and has no size.
function renderSig(canvas, sig, cw, ch, color = '#1d4f91') {
  const dpr = devicePixelRatio || 1;
  canvas.width = cw * dpr; canvas.height = ch * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const ax = sig.fit ? (sig.aspect || 3) : (sig.padAspect || 3.3);
  const pts = sig.strokes.map(s => s.map(([x, y]) => [x * ax, y]));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of pts) for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = Math.max(x1 - x0, 1e-6), h = Math.max(y1 - y0, 1e-6), pad = 8;
  const k = Math.min((cw - 2 * pad) / w, (ch - 2 * pad) / h);
  const ox = (cw - w * k) / 2, oy = (ch - h * k) / 2;
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const s of pts) {
    ctx.beginPath();
    s.forEach(([x, y], i) => { const X = ox + (x - x0) * k, Y = oy + (y - y0) * k; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    if (s.length === 1) ctx.lineTo(ox + (s[0][0] - x0) * k + 0.5, oy + (s[0][1] - y0) * k);
    ctx.stroke();
  }
}

async function renderList() {
  const { sigs, def } = await getState();
  fillTestSelect(sigs, def);
  $('backupSave').disabled = !sigs.length;
  const list = $('list');
  list.innerHTML = '';
  if (!sigs.length) {
    list.innerHTML = '<p class="empty">No signatures yet. Add one in the tab "Draw new signature" or "Add signature from image", or record one on a signing page: right-click its signature pad and choose "Record new signature".</p>';
    return;
  }
  for (const sig of [...sigs].sort((a, b) => (b.name === def) - (a.name === def))) { // the default first
    const card = document.createElement('div');
    card.className = 'card';
    const cv = document.createElement('canvas');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = sig.name;
    const badge = (text, bg, fg) => { const b = document.createElement('span'); b.className = 'badge'; b.textContent = text; if (bg) { b.style.background = bg; b.style.color = fg; } name.appendChild(b); };
    if (sig.name === def) badge('default');
    if (sig.source === 'image' || (sig.fit && !sig.source)) badge('from image', '#eef4fb', '#1d4f91');
    const row = document.createElement('div');
    row.className = 'row';
    const btn = (label, fn, cls) => { const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; b.onclick = fn; row.appendChild(b); return b; };
    btn('▶ Test', () => testDraw(sig.name), 'primary');
    if (sig.name !== def) btn('Make default', async () => { await setState(sigs, sig.name); renderList(); });
    btn('Rename', async () => {
      const n = prompt('New name', sig.name);
      if (!n || !n.trim() || n.trim() === sig.name) return;
      if (sigs.some(s => s.name === n.trim())) return alert('A signature with that name already exists.');
      const wasDef = sig.name === def;
      sig.name = n.trim();
      await setState(sigs, wasDef ? sig.name : def);
      renderList();
    });
    btn('Delete', async () => {
      if (!confirm(`Delete "${sig.name}"?`)) return;
      await setState(sigs.filter(s => s !== sig), def);
      renderList();
    }, 'danger');
    card.append(cv, name, row);
    list.appendChild(card);
    renderSig(cv, sig, 132, 48);
  }
}

// ---------- tabs ----------
// One panel of the work area shows at a time. The address keeps the tab (#draw), so a reload stays on it.
const TABS = ['list', 'test', 'draw', 'image', 'backup', 'keys'];
function showTab(name) {
  for (const t of TABS) {
    const on = t === name;
    $('tab-' + t).setAttribute('aria-selected', on);
    $('tab-' + t).tabIndex = on ? 0 : -1;
    $('panel-' + t).hidden = !on;
  }
  history.replaceState(null, '', '#' + name);
  if (name === 'keys') renderKeys(); // they may have been changed in the browser's settings meanwhile
}
$('tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
$('tabs').addEventListener('keydown', e => {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!step || !e.target.dataset.tab) return;
  e.preventDefault();
  const next = TABS[(TABS.indexOf(e.target.dataset.tab) + step + TABS.length) % TABS.length];
  showTab(next);
  $('tab-' + next).focus();
});

// ---------- import from image ----------
let loaded = null, result = null, playing = 0;
let selected = -1, edited = false; // the stroke picked in the preview, and whether the user has changed the traced strokes
let view = { k: 1, m: 0 };         // preview scale and margin, for turning a click into image coordinates
const FIRST = [217, 72, 15], LAST = [29, 79, 145]; // pen path colour: orange at the start, ink blue at the end

// Paint the preview: the image, faded, with the traced pen path on top.
// Without `upTo` the whole path is shown, coloured by order, with a numbered dot where each stroke starts
// and a yellow glow and an arrowhead on the stroke that is picked.
// With `upTo` only that many segments are drawn, in plain ink: one frame of "Play order".
function drawPreview(upTo) {
  const pv = $('preview');
  const dpr = devicePixelRatio || 1, m = 8; // m: margin, so start markers at the edge are not cut off
  const maxW = pv.parentElement.clientWidth - 2 * m;
  // As tall as the panel leaves room for next to the settings below it, so the Save row stays in view.
  const rest = $('importArea').offsetHeight - pv.offsetHeight;
  const maxH = Math.max(140, Math.min(320, $('panels').clientHeight - 36 - rest - 2 * m));
  const k = Math.min(maxW / loaded.W, maxH / loaded.H);
  pv.style.width = loaded.W * k + 2 * m + 'px';
  pv.style.height = loaded.H * k + 2 * m + 'px';
  pv.width = (loaded.W * k + 2 * m) * dpr; pv.height = (loaded.H * k + 2 * m) * dpr;
  view = { k, m };
  const ctx = pv.getContext('2d');
  ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * m, dpr * m);
  ctx.globalAlpha = 0.3;
  ctx.drawImage(loaded.canvas, 0, 0);
  ctx.globalAlpha = 1;
  if (!result) return;

  const strokes = result.pixelStrokes;
  const total = segmentCount(strokes);
  const colorAt = t => `rgb(${FIRST.map((c, i) => Math.round(c + (LAST[i] - c) * t)).join(',')})`;
  const dot = (p, r, fill) => { ctx.beginPath(); ctx.arc(p[0], p[1], r / k, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };
  const animating = upTo !== undefined;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const picked = animating ? null : strokes[selected];
  if (picked) {
    ctx.strokeStyle = '#ffd43b'; ctx.lineWidth = 9 / k;
    ctx.beginPath();
    picked.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (picked.length === 1) ctx.lineTo(picked[0][0] + 0.01, picked[0][1]);
    ctx.stroke();
  }
  ctx.lineWidth = 2 / k;

  let done = 0, tip = null;
  for (const s of strokes) {
    if (animating && done >= upTo) break;
    const n = animating ? Math.min(s.length - 1, Math.ceil(upTo - done)) : s.length - 1;
    if (s.length === 1) dot(s[0], 1.5, animating ? colorAt(1) : colorAt(done / total));
    for (let i = 0; i < n; i += 6) { // short runs, so the colour can change along the stroke
      ctx.strokeStyle = animating ? colorAt(1) : colorAt((done + i) / total);
      ctx.beginPath();
      ctx.moveTo(s[i][0], s[i][1]);
      for (let j = i + 1; j <= Math.min(i + 6, n); j++) ctx.lineTo(s[j][0], s[j][1]);
      ctx.stroke();
    }
    tip = s[n];
    done += Math.max(1, s.length - 1);
  }
  if (animating) { if (tip) dot(tip, 4, colorAt(0)); return; }

  // start markers, drawn last so they stay on top
  const numbered = strokes.length <= 40;
  ctx.font = `600 ${9 / k}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  done = 0;
  strokes.forEach((s, i) => {
    dot(s[0], numbered ? 6.5 : 3, colorAt(done / total));
    if (numbered) { ctx.fillStyle = '#fff'; ctx.fillText(i + 1, s[0][0], s[0][1] + 0.5 / k); }
    done += Math.max(1, s.length - 1);
  });
  if (picked && picked.length > 1) { // arrowhead: which way the picked stroke is drawn
    const end = picked[picked.length - 1];
    let from = end;
    for (let i = picked.length - 2; i >= 0 && Math.hypot(end[0] - from[0], end[1] - from[1]) < 6 / k; i--) from = picked[i];
    const a = Math.atan2(end[1] - from[1], end[0] - from[0]), r = 11 / k;
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.moveTo(end[0] + r * Math.cos(a), end[1] + r * Math.sin(a));
    ctx.lineTo(end[0] + r * 0.7 * Math.cos(a + 2.4), end[1] + r * 0.7 * Math.sin(a + 2.4));
    ctx.lineTo(end[0] + r * 0.7 * Math.cos(a - 2.4), end[1] + r * 0.7 * Math.sin(a - 2.4));
    ctx.fill();
  }
}
const segmentCount = strokes => strokes.reduce((a, s) => a + Math.max(1, s.length - 1), 0);

function stopPlay() {
  cancelAnimationFrame(playing);
  playing = 0;
  $('impPlay').textContent = '▶ Play order';
  if (loaded) drawPreview();
}
// Draw the pen path in the preview in the order it will be replayed.
function playOrder() {
  if (playing) return stopPlay();
  if (!result) return;
  const total = segmentCount(result.pixelStrokes);
  const ms = Math.min(7000, Math.max(1500, total * 6)), t0 = performance.now();
  $('impPlay').textContent = '■ Stop';
  const frame = now => {
    const f = (now - t0) / ms;
    if (f >= 1) return stopPlay();
    drawPreview(f * total);
    playing = requestAnimationFrame(frame);
  };
  playing = requestAnimationFrame(frame);
}

function updatePreview() {
  if (!loaded) return;
  cancelAnimationFrame(playing);
  playing = 0;
  $('impPlay').textContent = '▶ Play order';
  const thr = +$('thr').value, minLen = +$('minLen').value;
  $('thrVal').textContent = thr;
  $('minLenVal').textContent = minLen + ' px';
  result = SigTrace.trace(loaded, thr, minLen, $('dropLines').checked, { rtl: $('dir').value !== 'ltr' });
  selected = -1; edited = false;
  drawPreview();
  showInfo();
}

// The line under the preview, and which buttons can be used right now.
function showInfo() {
  const n = result ? result.strokes.length : 0;
  if (!result) $('impInfo').textContent = 'No ink found: raise Sensitivity.';
  else if (!n) $('impInfo').textContent = 'Nothing left to save.';
  else {
    $('impInfo').textContent = `${n} stroke${n === 1 ? '' : 's'}` + (edited ? ', changed by you' : '') + (n > 40
      ? '. That is a lot: raise Sensitivity if lines look broken; lower it, or ignore larger dots, if the paper is picked up.' : '');
  }
  $('impSave').disabled = $('impPlay').disabled = !n;
  const on = selected >= 0;
  $('edReverse').disabled = !on || result.pixelStrokes[selected].length < 2;
  $('edEarlier').disabled = !on || selected === 0;
  $('edLater').disabled = !on || selected === n - 1;
  $('edDelete').disabled = !on;
  $('edReset').disabled = !edited;
  $('editHint').textContent = on ? `Stroke ${selected + 1} is picked:` : 'Wrong order? Click a line, then:';
}

// ---------- fixing the order by hand ----------
// A click in the preview picks the nearest stroke.
$('preview').addEventListener('click', e => {
  if (!result || playing) return;
  const box = $('preview').getBoundingClientRect();
  const x = (e.clientX - box.left - view.m) / view.k, y = (e.clientY - box.top - view.m) / view.k;
  let best = -1, bestD = 12 / view.k; // within 12 screen px
  result.pixelStrokes.forEach((s, i) => {
    for (let j = 0; j < s.length; j++) {
      const [ax, ay] = s[Math.max(0, j - 1)], [bx, by] = s[j];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
      const d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
      if (d < bestD) { bestD = d; best = i; }
    }
  });
  selected = best;
  drawPreview();
  showInfo();
});

function editStroke(op) {
  if (!result || selected < 0) return;
  const P = result.pixelStrokes, S = result.strokes, i = selected;
  const swap = j => { [P[i], P[j]] = [P[j], P[i]]; [S[i], S[j]] = [S[j], S[i]]; selected = j; };
  if (op === 'reverse') { P[i] = P[i].slice().reverse(); S[i] = S[i].slice().reverse(); }
  else if (op === 'earlier' && i > 0) swap(i - 1);
  else if (op === 'later' && i < P.length - 1) swap(i + 1);
  else if (op === 'delete') { P.splice(i, 1); S.splice(i, 1); selected = -1; }
  else return;
  edited = true;
  if (playing) stopPlay(); else drawPreview();
  showInfo();
}
$('edReverse').onclick = () => editStroke('reverse');
$('edEarlier').onclick = () => editStroke('earlier');
$('edLater').onclick = () => editStroke('later');
$('edDelete').onclick = () => editStroke('delete');
$('edReset').onclick = () => updatePreview();

// What gets saved: the strokes as 0..1 of the box around the ink. After a stroke was removed that
// box may have shrunk, so it is worked out again from the pixel strokes.
function tracedSignature(name) {
  const P = result.pixelStrokes;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of P) for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  const strokes = P.map(s => s.map(([x, y]) => [+((x - x0) / w).toFixed(4), +((y - y0) / h).toFixed(4)]));
  return { name, strokes, fit: true, aspect: w / h, source: 'image' };
}

function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = async () => {
    loaded = SigTrace.load(img);
    URL.revokeObjectURL(url);
    $('thr').value = Math.min(240, Math.max(20, SigTrace.otsu(loaded)));
    const { sigs } = await getState();
    $('impName').value = (file.name && !/^image\.\w+$/.test(file.name) ? file.name.replace(/\.\w+$/, '') : `Signature ${sigs.length + 1}`);
    showTab('image'); // the preview takes its size from the panel, which must be showing
    $('impDone').textContent = '';
    $('drop').style.display = 'none'; // Cancel brings it back
    $('importArea').style.display = 'block';
    updatePreview();
  };
  img.onerror = () => alert('Could not read that image.');
  img.src = url;
}

let t;
const debounced = () => { clearTimeout(t); t = setTimeout(updatePreview, 60); };
$('thr').addEventListener('input', debounced);
$('minLen').addEventListener('input', debounced);
$('dropLines').addEventListener('change', updatePreview);
$('dir').addEventListener('change', () => { chrome.storage.local.set({ importDir: $('dir').value }); updatePreview(); });
chrome.storage.local.get('importDir').then(d => { if (d.importDir === 'ltr' || d.importDir === 'rtl') $('dir').value = d.importDir; });
$('impPlay').onclick = playOrder;

$('drop').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', e => loadImageFile(e.target.files[0]));
$('drop').addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
$('drop').addEventListener('dragleave', () => $('drop').classList.remove('over'));
$('drop').addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('over'); loadImageFile(e.dataTransfer.files[0]); });
document.addEventListener('paste', e => {
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (item) loadImageFile(item.getAsFile());
});

$('impCancel').onclick = () => {
  cancelAnimationFrame(playing); playing = 0; loaded = result = null; selected = -1;
  $('importArea').style.display = 'none'; $('drop').style.display = ''; $('file').value = '';
};
$('impSave').onclick = async () => {
  if (!result || !result.strokes.length) return;
  const name = $('impName').value.trim() || 'Signature';
  const { sigs, def } = await getState();
  const rest = sigs.filter(s => s.name !== name);
  rest.push(tracedSignature(name));
  await setState(rest, def || name);
  $('impCancel').onclick();
  $('impDone').textContent = `Saved "${name}". It is under My signatures.`;
  renderList();
};

// ---------- test pad ----------
const testPad = new SimplePad($('testPad'), { color: '#0b3d91', locked: true }); // shows replays, cannot be drawn on

function fillTestSelect(sigs, def) {
  const sel = $('testSel'), keep = sel.value;
  sel.innerHTML = '';
  for (const s of sigs) {
    const o = document.createElement('option');
    o.value = s.name;
    o.textContent = s.name + (s.name === def ? ' (default)' : '');
    sel.appendChild(o);
  }
  if (sigs.some(s => s.name === keep)) sel.value = keep;
  else if (def) sel.value = def;
  $('testDraw').disabled = !sigs.length;
}

async function testDraw(name) {
  const { sigs } = await getState();
  const sig = sigs.find(s => s.name === (name || $('testSel').value));
  if (!sig) return;
  $('testSel').value = sig.name;
  testPad.clear();
  showTab('test');
  $('work').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  await new Promise(r => setTimeout(r, 350));
  await SigReplay.draw($('testPad'), sig, { stepMs: $('testSlow').checked ? 40 : 8, scroll: false });
}
$('testDraw').onclick = () => testDraw();
$('testClear').onclick = () => testPad.clear();

// ---------- draw a new signature ----------
// The drawing stays on the pad after it is saved: you can play it back, go on drawing and save
// again, or clear the pad and start another one. Nothing here jumps to another tab.
let savedAs = null;     // the name the drawing on the pad was last saved under; Clear forgets it
let playingBack = false;
const newPad = new SimplePad($('newPad'), {
  onChange: () => {
    if (playingBack) return; // strokes arriving from "Play it back" are not a change
    if (newPad.isEmpty()) savedAs = null;
    $('newInfo').textContent = '';
    newButtons();
  }
});
function newButtons() {
  const off = newPad.isEmpty() || playingBack;
  $('newSave').disabled = $('newPlay').disabled = $('newUndo').disabled = $('newClear').disabled = off;
}
$('newUndo').onclick = () => newPad.undo();
$('newClear').onclick = () => {
  if (savedAs && $('newName').value.trim() === savedAs) $('newName').value = ''; // the next drawing is another signature
  newPad.clear();
};
$('newSave').onclick = async () => {
  if (newPad.isEmpty()) return;
  const { sigs, def } = await getState();
  const name = $('newName').value.trim() || savedAs || `Signature ${sigs.length + 1}`;
  if (name !== savedAs && sigs.some(s => s.name === name) && !confirm(`Replace the existing "${name}"?`)) return;
  const rest = sigs.filter(s => s.name !== name); // saving again under the same name updates that signature
  rest.push(newPad.toSignature(name));
  await setState(rest, def || name);
  savedAs = name;
  $('newName').value = name;
  $('newInfo').textContent = `Saved "${name}". It is under My signatures. You can go on drawing and save again, or press Clear to start another one.`;
  renderList();
};
// Replays what is on the pad, stroke by stroke, in the place it was drawn, the way a website would get it.
$('newPlay').onclick = async () => {
  if (newPad.isEmpty() || SigReplay.isBusy()) return;
  const keep = newPad.strokes.map(s => s.map(p => [...p]));
  const r = $('newPad').getBoundingClientRect();
  const sig = { strokes: keep.map(s => s.map(([x, y]) => [x / r.width, y / r.height])) };
  playingBack = true;
  newButtons();
  newPad.strokes = [];
  newPad.redraw();
  try {
    await SigReplay.draw($('newPad'), sig, { scroll: false });
  } finally {
    newPad.strokes = keep; // exactly what was drawn, whatever the replay left
    newPad.cur = null;
    newPad.redraw();
    playingBack = false;
    newButtons();
  }
};

// ---------- backup file ----------
// Everything lives in this browser profile only. A backup file is the list of signatures as JSON,
// to keep somewhere safe or to carry to another computer. It is read and written here, on this
// machine, and never sent anywhere.
const BACKUP_FORMAT = 'signature-backup';

// Keep only what a signature is made of, with the right types: a backup file is outside input.
function cleanSig(s) {
  if (!s || typeof s.name !== 'string' || !Array.isArray(s.strokes)) return null;
  const name = s.name.trim().slice(0, 100);
  const strokes = s.strokes.filter(Array.isArray)
    .map(st => st.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(p => [p[0], p[1]]))
    .filter(st => st.length);
  if (!name || !strokes.length) return null;
  const out = { name, strokes };
  if (s.fit === true) out.fit = true;
  for (const k of ['aspect', 'padAspect']) if (Number.isFinite(s[k]) && s[k] > 0) out[k] = s[k];
  if (s.source === 'drawn' || s.source === 'image') out.source = s.source;
  return out;
}

$('backupSave').onclick = async () => {
  const { sigs, def } = await getState();
  if (!sigs.length) return;
  const data = { format: BACKUP_FORMAT, version: 1, saved: new Date().toISOString(), defaultSig: def || null, sigs };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `signatures-${data.saved.slice(0, 10)}.signature.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  $('backupInfo').textContent = `Saved ${sigs.length} signature${sigs.length === 1 ? '' : 's'} to ${a.download}. Keep that file private.`;
};

$('backupLoad').onclick = () => $('backupFile').click();
$('backupFile').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let incoming = null, theirDefault = null;
  try {
    if (file.size > 20e6) throw new Error('too large');
    const data = JSON.parse(await file.text());
    if (!data || data.format !== BACKUP_FORMAT || !Array.isArray(data.sigs)) throw new Error('not a backup file');
    incoming = data.sigs.slice(0, 500).map(cleanSig).filter(Boolean);
    theirDefault = typeof data.defaultSig === 'string' ? data.defaultSig : null;
  } catch (_) {
    $('backupInfo').textContent = 'That is not a signature backup file.';
    return;
  }
  const { sigs, def } = await getState();
  let added = 0, already = 0, newDefault = def;
  for (const sig of incoming) {
    const twin = sigs.find(s => JSON.stringify(s.strokes) === JSON.stringify(sig.strokes));
    if (twin) { already++; continue; } // the same drawing is already here
    const wanted = sig.name;
    for (let n = 2; sigs.some(s => s.name === sig.name); n++) sig.name = `${wanted} (${n})`;
    sigs.push(sig);
    added++;
    if (!newDefault && wanted === theirDefault) newDefault = sig.name;
  }
  if (added) await setState(sigs, newDefault);
  $('backupInfo').textContent = `Added ${added} signature${added === 1 ? '' : 's'}` +
    (already ? `, skipped ${already} that ${already === 1 ? 'is' : 'are'} already here.` : '.');
  renderList();
});

chrome.storage.onChanged.addListener(() => renderList());
renderList();
// Start on the tab in the address, else on the saved signatures, or on drawing while there are none.
getState().then(({ sigs }) => showTab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : sigs.length ? 'list' : 'draw'));

// ---------- shortcuts ----------
// The keys are shown as the browser has them now, which need not be the ones the extension suggests:
// the user can change or remove them, and the browser drops a suggestion another extension already took.
async function renderKeys() {
  if (!chrome.commands?.getAll) return; // the page then keeps the suggested keys it came with
  const all = await chrome.commands.getAll();
  for (const el of document.querySelectorAll('[data-key]')) {
    const cmd = all.find(c => c.name === el.dataset.key);
    if (!cmd) continue;
    el.textContent = '';
    el.classList.toggle('unset', !cmd.shortcut);
    if (!cmd.shortcut) { el.textContent = 'not set'; continue; }
    cmd.shortcut.split('+').forEach((key, i) => {
      if (i) el.append('+');
      const k = document.createElement('kbd');
      k.textContent = key;
      el.append(k);
    });
  }
  // The line under the title mentions the key only while there is one.
  $('subKey').hidden = !(all.find(c => c.name === 'draw-signature') || {}).shortcut;
}
renderKeys();

// Each browser has its own page for changing them. Firefox can open it for us, Chrome by its address.
const firefox = location.protocol === 'moz-extension:';
if (firefox) $('keysHelp').textContent = 'Opens the shortcut settings of Firefox (Add-ons and themes, the gear button, Manage Extension Shortcuts).';
$('keysChange').onclick = () => {
  if (chrome.commands?.openShortcutSettings) chrome.commands.openShortcutSettings();
  else chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
};
if (!chrome.commands?.openShortcutSettings && !chrome.tabs?.create) $('keysChange').hidden = true;
