(() => {
  if (window.__signatureStampLoaded) return;
  window.__signatureStampLoaded = true;

  const KEY = 'signatureStrokes';
  const PAD_SEL = 'canvas, svg';
  let lastPoint = null;
  let recording = null;
  let ui = null; // our own overlay elements, ignored by the recorder

  const isOurs = el => ui && el && ui.contains(el);
  const pathOf = e => (e.composedPath ? e.composedPath() : [e.target]);
  const padIn = e => pathOf(e).find(el => el && el.matches && el.matches(PAD_SEL)) || null;

  // Stop right-clicks from drawing on signature pads.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    window.addEventListener(type, e => {
      if (e.isTrusted && e.button === 2 && padIn(e)) e.stopImmediatePropagation();
    }, true);
  }
  document.addEventListener('contextmenu', e => { lastPoint = [e.clientX, e.clientY]; }, true);

  const area = el => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  const visible = el => { const r = el.getBoundingClientRect(); return r.width > 80 && r.height > 30 && getComputedStyle(el).visibility !== 'hidden'; };

  function findPad() {
    if (lastPoint) {
      const hit = document.elementsFromPoint(...lastPoint).find(el => el.matches(PAD_SEL));
      if (hit && visible(hit)) return hit;
    }
    const list = [...document.querySelectorAll(PAD_SEL)].filter(visible)
      .filter(el => !(el.tagName.toLowerCase() === 'svg' && area(el) < 20000)); // skip icons
    const inDialog = list.filter(c => c.closest('[role=dialog], dialog, .modal, [class*=modal], [class*=popup], [class*=sign], [id*=sign]'));
    const pool = inDialog.length ? inDialog : list;
    return pool.sort((a, b) => area(b) - area(a))
      .find(c => area(c) < innerWidth * innerHeight * 0.8) || pool[0] || null;
  }

  function toast(msg, ms = 2500) {
    const t = document.createElement('div');
    t.textContent = msg;
    Object.assign(t.style, {
      position: 'fixed', bottom: '20px', left: '50%', transform: 'translateX(-50%)',
      background: '#222', color: '#fff', padding: '10px 16px', borderRadius: '8px',
      font: '14px sans-serif', zIndex: 2147483647, boxShadow: '0 2px 10px rgba(0,0,0,.4)', direction: 'ltr'
    });
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  // ---------- RECORD (listens on the whole window, before the page can block events) ----------
  function startRecording() {
    stopRecording();
    const strokes = [];
    let pad = null, cur = null;

    const pt = (x, y) => { const r = pad.getBoundingClientRect(); return [(x - r.left) / r.width, (y - r.top) / r.height]; };
    const xy = e => (e.touches && e.touches[0]) ? [e.touches[0].clientX, e.touches[0].clientY]
                  : (e.changedTouches && e.changedTouches[0]) ? [e.changedTouches[0].clientX, e.changedTouches[0].clientY]
                  : [e.clientX, e.clientY];

    const down = e => {
      if (!e.isTrusted || cur || isOurs(e.target)) return;
      if (e.button !== undefined && e.button !== 0 && !e.touches) return;
      const p = padIn(e) || findPad();
      if (!p) return;
      if (!pad) pad = p;
      cur = [pt(...xy(e))];
      strokes.push(cur);
      counter.textContent = `${strokes.length} stroke(s)`;
    };
    const move = e => {
      if (!e.isTrusted || !cur) return;
      const p = pt(...xy(e)), last = cur[cur.length - 1];
      const r = pad.getBoundingClientRect();
      if (Math.hypot((p[0] - last[0]) * r.width, (p[1] - last[1]) * r.height) >= 2) cur.push(p);
    };
    const up = e => { if (e.isTrusted) cur = null; };

    const evs = [
      ['pointerdown', down], ['mousedown', down], ['touchstart', down],
      ['pointermove', move], ['mousemove', move], ['touchmove', move],
      ['pointerup', up], ['mouseup', up], ['touchend', up], ['pointercancel', up]
    ];
    evs.forEach(([t, f]) => window.addEventListener(t, f, true));

    const bar = document.createElement('div');
    Object.assign(bar.style, {
      position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)',
      background: '#222', color: '#fff', padding: '10px 14px', borderRadius: '8px',
      font: '14px sans-serif', zIndex: 2147483647, display: 'flex', gap: '10px', alignItems: 'center',
      boxShadow: '0 2px 10px rgba(0,0,0,.4)', direction: 'ltr'
    });
    const label = document.createElement('span');
    label.textContent = 'Recording: sign in the pad, name it, then Save.';
    const counter = document.createElement('span');
    counter.style.opacity = '0.7';
    counter.textContent = '0 stroke(s)';
    bar.append(label, counter);
    const mkBtn = (text, bg) => {
      const b = document.createElement('button');
      b.textContent = text;
      Object.assign(b.style, { background: bg, color: '#fff', border: 0, borderRadius: '5px', padding: '5px 12px', cursor: 'pointer', font: '14px sans-serif' });
      bar.appendChild(b);
      return b;
    };
    const nameInput = document.createElement('input');
    nameInput.placeholder = 'Name';
    Object.assign(nameInput.style, { padding: '4px 8px', borderRadius: '5px', border: 0, font: '14px sans-serif', width: '130px', color: '#000', background: '#fff' });
    chrome.storage.local.get('sigs', d => { nameInput.value = `Signature ${((d.sigs || []).length) + 1}`; });
    bar.appendChild(nameInput);
    mkBtn('Save', '#3a9d4b').onclick = () => {
      if (!strokes.length) return toast('Nothing recorded yet: sign in the pad first');
      const name = nameInput.value.trim() || 'Signature';
      const r = pad.getBoundingClientRect();
      const sig = { name, strokes, padAspect: r.width / r.height };
      chrome.storage.local.get(['sigs', 'defaultSig'], d => {
        const sigs = (d.sigs || []).filter(x => x.name !== name);
        sigs.push(sig);
        const upd = { sigs };
        if (!d.defaultSig || !sigs.some(x => x.name === d.defaultSig)) upd.defaultSig = name;
        chrome.storage.local.set(upd, () => toast(`Saved "${name}" ✓ (${strokes.length} strokes)`));
      });
      stopRecording();
    };
    mkBtn('Cancel', '#777').onclick = () => stopRecording();
    document.body.appendChild(bar);
    ui = bar;

    recording = () => { evs.forEach(([t, f]) => window.removeEventListener(t, f, true)); bar.remove(); ui = null; };
  }
  function stopRecording() { if (recording) { recording(); recording = null; } }

  // ---------- REPLAY: see replay.js ----------
  const draw = (pad, sig) => SigReplay.draw(pad, sig);

  chrome.runtime.onMessage.addListener(msg => {
    if (msg.cmd === 'record') {
      if (!findPad()) { if (!msg.fromHotkey) toast('No signature pad found here'); return; }
      startRecording();
    } else if (msg.cmd === 'draw') {
      const pad = findPad();
      if (!pad) { if (!msg.fromHotkey) toast('No signature pad found here'); return; }
      chrome.storage.local.get(['sigs', 'defaultSig', KEY], data => {
        let sigs = data.sigs || [];
        if (!sigs.length && data[KEY]) sigs = [{ name: 'My signature', strokes: data[KEY] }];
        if (!sigs.length) return toast('No saved signature yet: press Alt+Shift+R to record one');
        const want = msg.name || data.defaultSig;
        const sig = sigs.find(x => x.name === want) || sigs[0];
        draw(pad, sig).then(() => toast(`Drew "${sig.name}": check it, then confirm`));
      });
    }
  });
})();
