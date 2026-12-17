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
function renderSig(canvas, sig, color = '#1d4f91') {
  const dpr = devicePixelRatio || 1;
  const cw = canvas.clientWidth || 300, ch = canvas.clientHeight || 100;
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
  const list = $('list');
  list.innerHTML = '';
  if (!sigs.length) {
    list.innerHTML = '<p class="empty">No signatures yet. Record one on a signing page (Alt+Shift+R) or add one from an image below.</p>';
    return;
  }
  for (const sig of sigs) {
    const card = document.createElement('div');
    card.className = 'card';
    const cv = document.createElement('canvas');
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = sig.name;
    if (sig.name === def) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'default'; name.appendChild(b); }
    if (sig.source === 'image' || (sig.fit && !sig.source)) { const b = document.createElement('span'); b.className = 'badge'; b.style.background = '#eef4fb'; b.style.color = '#1d4f91'; b.textContent = 'from image'; name.appendChild(b); }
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
    renderSig(cv, sig);
  }
}

// ---------- import from image ----------
let loaded = null, result = null;

function updatePreview() {
  if (!loaded) return;
  const thr = +$('thr').value, minLen = +$('minLen').value;
  $('thrVal').textContent = thr;
  $('minLenVal').textContent = minLen + ' px';
  result = SigTrace.trace(loaded, thr, minLen, $('dropLines').checked);

  const pv = $('preview');
  const dpr = devicePixelRatio || 1;
  const maxW = pv.parentElement.clientWidth - 30;
  const k = Math.min(maxW / loaded.W, 320 / loaded.H);
  pv.style.width = loaded.W * k + 'px';
  pv.style.height = loaded.H * k + 'px';
  pv.width = loaded.W * k * dpr; pv.height = loaded.H * k * dpr;
  const ctx = pv.getContext('2d');
  ctx.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
  ctx.globalAlpha = 0.3;
  ctx.drawImage(loaded.canvas, 0, 0);
  ctx.globalAlpha = 1;
  if (result) {
    ctx.strokeStyle = '#1d4f91'; ctx.lineWidth = 2 / k; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of result.pixelStrokes) {
      ctx.beginPath();
      s.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.stroke();
    }
    const n = result.strokes.length, p = result.strokes.reduce((a, s) => a + s.length, 0);
    $('impInfo').textContent = `${n} strokes, ${p} points` + (n > 60 ? ': that\'s a lot, try a lower threshold or a larger speck filter' : '');
  } else {
    $('impInfo').textContent = 'No ink found: try a higher threshold.';
  }
  $('impSave').disabled = !result;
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

$('drop').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', e => loadImageFile(e.target.files[0]));
$('drop').addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
$('drop').addEventListener('dragleave', () => $('drop').classList.remove('over'));
$('drop').addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('over'); loadImageFile(e.dataTransfer.files[0]); });
document.addEventListener('paste', e => {
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (item) loadImageFile(item.getAsFile());
});

$('impCancel').onclick = () => { loaded = result = null; $('importArea').style.display = 'none'; $('file').value = ''; };
$('impSave').onclick = async () => {
  if (!result) return;
  const name = $('impName').value.trim() || 'Signature';
  const { sigs, def } = await getState();
  const rest = sigs.filter(s => s.name !== name);
  rest.push({ name, strokes: result.strokes, fit: true, aspect: result.aspect, source: 'image' });
  await setState(rest, def || name);
  $('impCancel').onclick();
  renderList();
};

// ---------- test pad ----------
const testPad = new SimplePad($('testPad'), { color: '#0b3d91' });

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
  $('testHeading').scrollIntoView({ behavior: 'smooth', block: 'start' });
  await new Promise(r => setTimeout(r, 350));
  await SigReplay.draw($('testPad'), sig, { stepMs: $('testSlow').checked ? 40 : 8, scroll: false });
}
$('testDraw').onclick = () => testDraw();
$('testClear').onclick = () => testPad.clear();

// ---------- draw a new signature ----------
const newPad = new SimplePad($('newPad'), {
  onChange: () => {
    const empty = newPad.isEmpty();
    $('newSave').disabled = $('newUndo').disabled = $('newClear').disabled = empty;
  }
});
$('newUndo').onclick = () => newPad.undo();
$('newClear').onclick = () => newPad.clear();
$('newSave').onclick = async () => {
  if (newPad.isEmpty()) return;
  const { sigs, def } = await getState();
  const name = $('newName').value.trim() || `Signature ${sigs.length + 1}`;
  if (sigs.some(s => s.name === name) && !confirm(`Replace the existing "${name}"?`)) return;
  const rest = sigs.filter(s => s.name !== name);
  rest.push(newPad.toSignature(name));
  await setState(rest, def || name);
  newPad.clear();
  $('newName').value = '';
  renderList();
  testDraw(name);
};

chrome.storage.onChanged.addListener(() => renderList());
renderList();
