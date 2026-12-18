// Shared replay engine: draws a saved signature into any signature pad by sending it
// the same pointer / mouse / touch events a real pen would. Used by content.js (websites)
// and by manage.html (the built-in test pad).
if (!globalThis.SigReplay) {
  globalThis.SigReplay = (() => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));

    function fire(target, phase, x, y, pressed) {
      const base = {
        bubbles: true, cancelable: true, composed: true, view: window,
        clientX: x, clientY: y, screenX: x + screenX, screenY: y + screenY,
        pageX: x + scrollX, pageY: y + scrollY, button: 0, buttons: pressed ? 1 : 0
      };
      target.dispatchEvent(new PointerEvent('pointer' + phase, {
        ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true, pressure: pressed ? 0.5 : 0
      }));
      target.dispatchEvent(new MouseEvent('mouse' + phase, base));
      try {
        const touch = new Touch({ identifier: 1, target, clientX: x, clientY: y, pageX: x + scrollX, pageY: y + scrollY });
        const list = phase === 'up' ? [] : [touch];
        target.dispatchEvent(new TouchEvent({ down: 'touchstart', move: 'touchmove', up: 'touchend' }[phase], {
          bubbles: true, cancelable: true, composed: true, touches: list, targetTouches: list, changedTouches: [touch]
        }));
      } catch (_) { /* no Touch support */ }
    }

    // Map stored 0..1 points to screen coordinates inside the pad.
    function mapper(r, sig) {
      if (sig.fit) {
        // Points are 0..1 inside the ink's bounding box: fit it into the pad, keeping proportions.
        const a = sig.aspect || 3;
        const h = Math.min(r.height * 0.6, (r.width * 0.85) / a), w = h * a;
        const left = r.left + (r.width - w) / 2, top = r.top + r.height * 0.42 - h / 2;
        return ([x, y]) => [left + x * w, top + y * h];
      }
      // Recorded on a website: points are 0..1 of that pad.
      return ([x, y]) => [r.left + x * r.width, r.top + y * r.height];
    }

    async function drawStrokes(pad, sig, { stepMs = 8, scroll = true } = {}) {
      if (scroll) { pad.scrollIntoView({ block: 'center' }); await sleep(80); }
      const abs = mapper(pad.getBoundingClientRect(), sig);
      for (const s of sig.strokes) {
        const [x0, y0] = abs(s[0]);
        // Dispatch to the element actually under the point (the pad itself or its drawing layer).
        const target = document.elementFromPoint(x0, y0) || pad;
        fire(target, 'down', x0, y0, true);
        for (let i = 1; i < s.length; i++) {
          const [x, y] = abs(s[i]);
          fire(target, 'move', x, y, true);
          if (stepMs) await sleep(stepMs);
        }
        const [xe, ye] = abs(s[s.length - 1]);
        fire(target, 'up', xe, ye, false);
        await sleep(20);
      }
    }

    // While drawing, swallow the user's real mouse/touch input so it can't mix into the strokes.
    let replaying = false;
    const blockReal = e => {
      if (replaying && e.isTrusted) { e.stopImmediatePropagation(); e.preventDefault(); }
    };
    ['pointerdown', 'pointermove', 'pointerup', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave', 'pointercancel',
     'mousedown', 'mousemove', 'mouseup', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave', 'click',
     'touchstart', 'touchmove', 'touchend', 'touchcancel']
      .forEach(t => window.addEventListener(t, blockReal, { capture: true, passive: false }));

    async function draw(pad, sig, opts) {
      if (replaying) return;
      replaying = true;
      try { await drawStrokes(pad, sig, opts); } finally { replaying = false; }
    }

    return { draw, fire, mapper, isBusy: () => replaying };
  })();
}
