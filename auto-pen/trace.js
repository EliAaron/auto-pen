// Turns a signature image into pen strokes:
//   threshold -> clean up -> thin to a 1px skeleton -> skeleton graph -> follow the pen through
//   crossings -> order the strokes the way a hand would write them.
// Exposes window.SigTrace = { load(img) -> ctx, otsu(ctx), trace(ctx, threshold, minLen, dropLines, opts) }
(() => {
  const MAX_SIDE = 700;
  const DEG = Math.PI / 180;

  function load(img) {
    const scale = Math.min(MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight), 3);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const W = w + 4, H = h + 4; // 2px white border so thinning never touches the edge
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.filter = 'blur(0.7px)';
    ctx.drawImage(img, 2, 2, w, h);
    ctx.filter = 'none';
    const data = ctx.getImageData(0, 0, W, H).data;
    const gray = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      gray[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
    }
    return { W, H, gray, canvas: c };
  }

  function otsu({ gray }) {
    const hist = new Array(256).fill(0);
    for (const g of gray) hist[g]++;
    const total = gray.length;
    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sumB = 0, wB = 0, best = 0, thr = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      const wF = total - wB; if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; thr = t; }
    }
    return thr;
  }

  // ---------- bitmap clean-up ----------

  // Remove long straight horizontal lines (a printed "sign here" underline), keeping strokes that cross them.
  function removeUnderlines(b, W, H) {
    const isLine = new Uint8Array(H);
    for (let y = 0; y < H; y++) {
      let best = 0, run = 0, gap = 0;
      for (let x = 0; x < W; x++) {
        if (b[y * W + x]) { run += gap + 1; gap = 0; }
        else if (run && gap < 3) gap++;
        else { run = 0; gap = 0; }
        best = Math.max(best, run);
      }
      if (best > W * 0.4) isLine[y] = 1;
    }
    for (let y = 0; y < H; y++) {
      if (!isLine[y] || (y && isLine[y - 1])) continue;
      let y2 = y; while (y2 + 1 < H && isLine[y2 + 1]) y2++;
      const above = Math.max(0, y - 2), below = Math.min(H - 1, y2 + 2);
      for (let x = 0; x < W; x++) {
        const crossing = b[above * W + x] || b[above * W + x - 1] || b[above * W + x + 1];
        const crossing2 = b[below * W + x] || b[below * W + x - 1] || b[below * W + x + 1];
        if (crossing && crossing2) continue; // a pen stroke passes through here
        for (let yy = y; yy <= y2; yy++) b[yy * W + x] = 0;
      }
    }
  }

  // Average pen width in px: ink area over half the length of its outline.
  function penWidth(b, W, H) {
    let area = 0, edge = 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!b[i]) continue;
        area++;
        if (!b[i - 1] || !b[i + 1] || !b[i - W] || !b[i + W]) edge++;
      }
    }
    return edge ? Math.max(1, 2 * area / edge) : 1;
  }

  // For every ink pixel, roughly how far it is from the nearest paper pixel (chamfer distance).
  // On the middle of a line this is half the width of the ink there.
  function distMap(b, W, H) {
    const d = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) d[i] = b[i] ? 1e9 : 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (d[i]) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - W] + 1, d[i - W - 1] + 1.4, d[i - W + 1] + 1.4);
      }
    }
    for (let y = H - 2; y > 0; y--) {
      for (let x = W - 2; x > 0; x--) {
        const i = y * W + x;
        if (d[i]) d[i] = Math.min(d[i], d[i + 1] + 1, d[i + W] + 1, d[i + W + 1] + 1.4, d[i + W - 1] + 1.4);
      }
    }
    return d;
  }

  // Fill pinholes in the ink (mottled scans); each one would become a tiny loop in the skeleton.
  function fillHoles(b, W, H, maxArea) {
    const seen = new Uint8Array(W * H);
    for (let s = 0; s < W * H; s++) {
      if (b[s] || seen[s]) continue;
      const comp = [s];
      seen[s] = 1;
      let open = false;
      for (let k = 0; k < comp.length; k++) {
        const i = comp[k], x = i % W, y = (i / W) | 0;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) open = true; // reaches the image edge: not a hole
        if (x > 0 && !b[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; comp.push(i - 1); }
        if (x < W - 1 && !b[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; comp.push(i + 1); }
        if (y > 0 && !b[i - W] && !seen[i - W]) { seen[i - W] = 1; comp.push(i - W); }
        if (y < H - 1 && !b[i + W] && !seen[i + W]) { seen[i + W] = 1; comp.push(i + W); }
      }
      if (!open && comp.length <= maxArea) for (const i of comp) b[i] = 1;
    }
  }

  // Erase blobs of ink smaller than minSize px across (dust, paper grain).
  function dropSpecks(b, W, H, minSize) {
    const seen = new Uint8Array(W * H);
    const N8 = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
    for (let s = 0; s < W * H; s++) {
      if (!b[s] || seen[s]) continue;
      const comp = [s];
      seen[s] = 1;
      let x0 = W, y0 = H, x1 = 0, y1 = 0;
      for (let k = 0; k < comp.length; k++) {
        const i = comp[k], x = i % W, y = (i / W) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const d of N8) { const j = i + d; if (b[j] && !seen[j]) { seen[j] = 1; comp.push(j); } }
      }
      if (Math.max(x1 - x0, y1 - y0) + 1 < minSize) for (const i of comp) b[i] = 0;
    }
  }

  // Zhang-Suen thinning
  function thin(b, W, H) {
    let changed = true;
    const del = [];
    while (changed) {
      changed = false;
      for (let step = 0; step < 2; step++) {
        del.length = 0;
        for (let y = 1; y < H - 1; y++) {
          for (let x = 1; x < W - 1; x++) {
            const i = y * W + x;
            if (!b[i]) continue;
            const p2 = b[i - W], p3 = b[i - W + 1], p4 = b[i + 1], p5 = b[i + W + 1],
                  p6 = b[i + W], p7 = b[i + W - 1], p8 = b[i - 1], p9 = b[i - W - 1];
            const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (B < 2 || B > 6) continue;
            const A = (!p2 && p3 ? 1 : 0) + (!p3 && p4 ? 1 : 0) + (!p4 && p5 ? 1 : 0) + (!p5 && p6 ? 1 : 0) +
                      (!p6 && p7 ? 1 : 0) + (!p7 && p8 ? 1 : 0) + (!p8 && p9 ? 1 : 0) + (!p9 && p2 ? 1 : 0);
            if (A !== 1) continue;
            if (step === 0) { if (p2 && p4 && p6) continue; if (p4 && p6 && p8) continue; }
            else { if (p2 && p4 && p8) continue; if (p2 && p6 && p8) continue; }
            del.push(i);
          }
        }
        for (const i of del) b[i] = 0;
        if (del.length) changed = true;
      }
    }
  }

  // Zhang-Suen leaves 2px-thick corners on diagonal runs. Drop the redundant corner pixel, so every
  // pixel on a plain line has exactly two neighbours and only real branch points have more.
  function unstair(b, W, H) {
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!b[i]) continue;
        const n = b[i - W], e = b[i + 1], s = b[i + W], w = b[i - 1];
        if ((n && e && !b[i + W - 1]) || (e && s && !b[i - W - 1]) ||
            (s && w && !b[i - W + 1]) || (w && n && !b[i + W + 1])) b[i] = 0;
      }
    }
  }

  // ---------- polyline helpers ----------

  const dist = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1]);
  const pathLen = pts => { let l = 0; for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]); return l; };
  const reversed = pts => pts.slice().reverse();
  const same = (a, c) => a[0] === c[0] && a[1] === c[1];
  // Join two polylines, dropping a repeated point at the seam.
  const cat = (p, q) => (p.length && q.length && same(p[p.length - 1], q[0]) ? p.concat(q.slice(1)) : p.concat(q));

  // The point d px along the polyline.
  function pointAt(pts, d) {
    for (let i = 1; i < pts.length; i++) {
      const s = dist(pts[i - 1], pts[i]);
      if (d <= s && s > 0) {
        const t = d / s;
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
      }
      d -= s;
    }
    return pts[pts.length - 1];
  }

  // Smooth a stroke without rounding off its corners: the wobble that thinning leaves in a thick
  // line is averaged away over about a pen width, separately between one sharp turn and the next.
  function smoothStroke(pts, sw) {
    if (pts.length < 5) return pts;
    const closed = same(pts[0], pts[pts.length - 1]);
    const p = densify(pts, 1), n = p.length;
    const r = Math.max(1, Math.round(0.8 * sw)), w = Math.max(2, Math.round(0.9 * sw));
    // how sharply the line turns at each point, measured over a pen width to either side
    const bend = new Float32Array(n);
    for (let i = w; i < n - w; i++) {
      const ax = p[i][0] - p[i - w][0], ay = p[i][1] - p[i - w][1], bx = p[i + w][0] - p[i][0], by = p[i + w][1] - p[i][1];
      bend[i] = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / ((Math.hypot(ax, ay) || 1) * (Math.hypot(bx, by) || 1)))));
    }
    const cuts = [0];
    for (let i = w; i < n - w; i++) {
      if (bend[i] < 60 * DEG) continue;
      let top = true;
      for (let j = i - w; j <= i + w && top; j++) if (bend[j] > bend[i] || (bend[j] === bend[i] && j < i)) top = false;
      if (top) cuts.push(i);
    }
    cuts.push(n - 1);
    if (cuts.length === 2) return smooth(p, r, closed);
    let out = [];
    for (let c = 1; c < cuts.length; c++) out = cat(out, smooth(p.slice(cuts[c - 1], cuts[c] + 1), r, false));
    return out;
  }

  // Moving average that keeps the two ends where they are (closed paths wrap around instead).
  function smooth(pts, r, closed) {
    const n = pts.length;
    if (r < 1 || n < 5) return pts;
    const out = new Array(n);
    const m = closed ? n - 1 : n; // a closed path repeats its first point at the end
    for (let i = 0; i < n; i++) {
      const k = closed ? r : Math.min(r, i, n - 1 - i);
      let sx = 0, sy = 0;
      for (let j = i - k; j <= i + k; j++) { const p = pts[closed ? ((j % m) + m) % m : j]; sx += p[0]; sy += p[1]; }
      out[i] = [sx / (2 * k + 1), sy / (2 * k + 1)];
    }
    return out;
  }

  // Ramer-Douglas-Peucker
  function simplify(pts, eps) {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let maxD = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = len ? Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len : dist(pts[i], pts[0]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD <= eps) return [pts[0], pts[pts.length - 1]];
    return simplify(pts.slice(0, idx + 1), eps).slice(0, -1).concat(simplify(pts.slice(idx), eps));
  }

  // Insert points so no segment is longer than maxStep px (smoother replay in pad libraries)
  function densify(pts, maxStep) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / maxStep);
      for (let k = 1; k <= n; k++) out.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n]);
    }
    return out;
  }

  // ---------- skeleton -> graph ----------
  // Nodes are line ends and junctions (touching junction pixels count as one node). Edges are the
  // pixel chains between them, stored as [x, y] points running from node a to node b.

  const degOf = n => { let d = 0; for (const e of n.inc) d += (e.a === n) + (e.b === n); return d; };
  const endsOf = n => {
    const out = [];
    for (const e of n.inc) { if (e.a === n) out.push({ e, side: 0 }); if (e.b === n) out.push({ e, side: 1 }); }
    return out;
  };
  const other = (e, n) => (e.a === n ? e.b : e.a);
  const from = (e, n) => (e.a === n ? e.pts : reversed(e.pts)); // points of e leaving node n
  const into = (e, n) => (e.b === n ? e.pts : reversed(e.pts)); // points of e arriving at node n
  const link = (g, a, c, pts) => {
    const e = { a, b: c, pts, len: pathLen(pts) };
    a.inc.add(e); c.inc.add(e); g.edges.add(e);
    return e;
  };
  const kill = (g, e) => { e.a.inc.delete(e); e.b.inc.delete(e); g.edges.delete(e); };

  function buildGraph(b, W, H) {
    const N8 = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
    const xy = i => [i % W, (i / W) | 0];
    const deg = new Uint8Array(W * H);
    const skel = [];
    for (let i = 0; i < W * H; i++) {
      if (!b[i]) continue;
      skel.push(i);
      let n = 0;
      for (const d of N8) n += b[i + d];
      deg[i] = n;
    }

    const g = { nodes: [], edges: new Set(), dots: [] };
    const nodeOf = new Int32Array(W * H).fill(-1);
    const newNode = (x, y) => g.nodes.push({ x, y, inc: new Set() }) - 1;
    for (const i of skel) {
      if (deg[i] === 0) { g.dots.push(xy(i)); continue; }
      if (deg[i] === 1) { nodeOf[i] = newNode(...xy(i)); continue; }
      if (deg[i] < 3 || nodeOf[i] >= 0) continue;
      const px = [i], id = newNode(0, 0);
      nodeOf[i] = id;
      for (let k = 0; k < px.length; k++) {
        for (const d of N8) {
          const j = px[k] + d;
          if (deg[j] >= 3 && nodeOf[j] < 0) { nodeOf[j] = id; px.push(j); }
        }
      }
      for (const p of px) { g.nodes[id].x += (p % W) / px.length; g.nodes[id].y += ((p / W) | 0) / px.length; }
    }

    const seen = new Uint8Array(W * H); // plain line pixels already on an edge
    const direct = new Set();
    const add = (a, c, pix) => link(g, g.nodes[a], g.nodes[c], pix.map(xy));
    for (const p of skel) {
      if (nodeOf[p] < 0) continue;
      for (const d of N8) {
        let cur = p + d;
        if (!b[cur]) continue;
        if (nodeOf[cur] >= 0) { // two nodes side by side: a one-step edge
          if (nodeOf[cur] === nodeOf[p]) continue;
          const key = Math.min(p, cur) * W * H + Math.max(p, cur);
          if (!direct.has(key)) { direct.add(key); add(nodeOf[p], nodeOf[cur], [p, cur]); }
          continue;
        }
        if (seen[cur]) continue;
        const pix = [p];
        let prev = p;
        while (nodeOf[cur] < 0) {
          seen[cur] = 1;
          pix.push(cur);
          let next = -1;
          for (const d2 of N8) { const j = cur + d2; if (b[j] && j !== prev) { next = j; break; } }
          prev = cur; cur = next;
        }
        pix.push(cur);
        add(nodeOf[p], nodeOf[cur], pix);
      }
    }
    // Rings with no end and no junction get one node to hang on.
    for (const i of skel) {
      if (deg[i] !== 2 || seen[i]) continue;
      const pix = [i];
      seen[i] = 1;
      let prev = i, cur = -1;
      for (const d of N8) if (b[i + d]) { cur = i + d; break; }
      while (cur !== i && cur >= 0 && !seen[cur]) {
        seen[cur] = 1;
        pix.push(cur);
        let next = -1;
        for (const d2 of N8) { const j = cur + d2; if (b[j] && j !== prev) { next = j; break; } }
        prev = cur; cur = next;
      }
      pix.push(i);
      const id = newNode(...xy(i));
      add(id, id, pix);
    }
    return g;
  }

  // Unit vector along an edge as it leaves a node, measured a little away from the node,
  // where the skeleton is no longer bent by the junction.
  function dirOf({ e, side }, sw) {
    const pts = side ? reversed(e.pts) : e.pts;
    const p0 = pointAt(pts, Math.min(0.6 * sw, e.len * 0.25)), p1 = pointAt(pts, Math.min(2.6 * sw, e.len));
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], n = Math.hypot(dx, dy) || 1;
    return [dx / n, dy / n];
  }
  // How sharply the pen turns when it arrives along direction-away a and leaves along c: 0 = straight on.
  const turn = (a, c) => Math.acos(Math.max(-1, Math.min(1, -(a[0] * c[0] + a[1] * c[1]))));

  // Replace a node that merely joins two edges by one longer edge.
  function dissolve(g, n) {
    const es = endsOf(n);
    if (es.length !== 2 || es[0].e === es[1].e) return false;
    const e1 = es[0].e, e2 = es[1].e;
    const pts = cat(into(e1, n), from(e2, n));
    const a = other(e1, n), c = other(e2, n);
    kill(g, e1); kill(g, e2);
    link(g, a, c, pts);
    return true;
  }

  // Merge the two junctions at the ends of a bridge edge into one.
  function contract(g, e) {
    const { a, b } = e;
    kill(g, e);
    for (const f of [...b.inc]) {
      b.inc.delete(f);
      if (f.a === b) f.a = a;
      if (f.b === b) f.b = a;
      a.inc.add(f);
    }
    a.x = (a.x + b.x) / 2; a.y = (a.y + b.y) / 2;
  }

  const FLOW = 55 * DEG; // up to this much of a turn, one line still "runs on" into another

  // How many of the other edge ends at node n run on smoothly into edge e.
  function flowInto(n, e, sw) {
    const es = endsOf(n), d = dirOf(es.find(x => x.e === e), sw);
    let c = 0;
    for (const x of es) if (x.e !== e && turn(dirOf(x, sw), d) <= FLOW) c++;
    return c;
  }

  // Remove what thinning adds but the pen never drew.
  function tidyGraph(g, sw) {
    const spurLen = Math.max(3, sw), bridgeLen = 1.2 * sw, loopLen = 2 * sw;
    const byLen = (p, q) => p.len - q.len;
    // A hair: a short dead end sticking out of a line. The point of a sharp peak looks similar,
    // but both sides of the peak run into it, and that one is kept.
    // Where the ink is a fat blob (the blot where the pen was put down), thinning grows longer
    // branches: what counts is how far the branch sticks out of the ink around its junction.
    const wide = n => g.dt[Math.round(n.y) * g.W + Math.round(n.x)] || 0;
    const isSpur = e => {
      if (e.a === e.b) return false;
      const tip = degOf(e.a) === 1 ? e.a : degOf(e.b) === 1 ? e.b : null;
      if (!tip) return false;
      const n = other(e, tip);
      if (e.len >= spurLen && e.len + wide(tip) - wide(n) >= 0.75 * sw) return false;
      return degOf(n) >= 3 && flowInto(n, e, sw) < 2;
    };
    // A crossing usually thins into two junctions with a short bridge between them.
    const isBridge = e => e.a !== e.b && e.len < bridgeLen && degOf(e.a) >= 3 && degOf(e.b) >= 3;

    for (let pass = 0; pass < 30; pass++) {
      let changed = false;
      for (const e of [...g.edges].filter(isSpur).sort(byLen)) if (g.edges.has(e) && isSpur(e)) { kill(g, e); changed = true; }
      // tiny loops hanging on a junction
      for (const e of [...g.edges]) if (e.a === e.b && e.len < loopLen && degOf(e.a) > 2) { kill(g, e); changed = true; }
      for (const n of g.nodes) if (dissolve(g, n)) changed = true;
      for (const e of [...g.edges].filter(isBridge).sort(byLen)) if (g.edges.has(e) && isBridge(e)) { contract(g, e); changed = true; }
      if (!changed) break;
    }
  }

  // ---------- small gaps in the ink ----------
  // Where the pen ran dry for a moment, the scan shows a gap although the hand never left the
  // paper. A loose end that points straight at another loose end, or at the side of a line right
  // in front of it, is joined to it by a "gap" edge: a straight line across the break, drawn like
  // any other part of the stroke. Where the scan still shows faint ink between the two (lighter
  // than the threshold, darker than the paper), they are joined from further away and without
  // having to point at each other: the pen was there.
  function bridgeGaps(g, sw) {
    const { gray, W, weak } = g.ink;
    const faint = (p, q) => {
      const n = Math.max(1, Math.ceil(dist(p, q)));
      for (let k = 0; k <= n; k++) {
        const i = Math.round(p[1] + (q[1] - p[1]) * k / n) * W + Math.round(p[0] + (q[0] - p[0]) * k / n);
        if (Math.min(gray[i], gray[i - 1], gray[i + 1], gray[i - W], gray[i + W]) >= weak) return false;
      }
      return true;
    };
    // The tip of a sharp peak is not a loose end: the pen turned around there.
    const peak = n => { const e = [...n.inc][0], m = other(e, n); return degOf(m) >= 3 && flowInto(m, e, sw) >= 2; };
    const tips = g.nodes.filter(n => degOf(n) === 1 && !peak(n)).map(n => {
      const e = [...n.inc][0], pts = from(e, n), q = pointAt(pts, 3 * sw);
      const dx = pts[0][0] - q[0], dy = pts[0][1] - q[1], l = Math.hypot(dx, dy) || 1;
      return { n, e, p: pts[0], out: [dx / l, dy / l] }; // out: the way the line would carry on
    });
    if (!tips.length) return;

    // Loose ends and skeleton points are bucketed in coarse grids, so that each loose end only
    // has to look at what is near it.
    const reach = 3 * sw, near = 1.8 * sw, far = 4 * sw, faintSide = 4 * sw, faintTip = 10 * sw;
    const cell = Math.max(4, Math.ceil(faintSide)), tipCell = Math.max(4, Math.ceil(faintTip));
    const bucket = (cx, cy) => cx * 65536 + cy;
    const put = (map, key, v) => { if (!map.has(key)) map.set(key, []); map.get(key).push(v); };
    const grid = new Map(), tipGrid = new Map();
    for (const f of g.edges) f.pts.forEach((p, k) => put(grid, bucket(Math.floor(p[0] / cell), Math.floor(p[1] / cell)), [f, k]));
    tips.forEach((t, i) => { t.i = i; put(tipGrid, bucket(Math.floor(t.p[0] / tipCell), Math.floor(t.p[1] / tipCell)), t); });

    const cand = [];
    for (const s of tips) {
      // another loose end, up to 4 pen widths away, the two pointing at each other within 60 degrees
      const tx = Math.floor(s.p[0] / tipCell), ty = Math.floor(s.p[1] / tipCell);
      for (let cx = tx - 1; cx <= tx + 1; cx++) {
        for (let cy = ty - 1; cy <= ty + 1; cy++) {
          for (const t of tipGrid.get(bucket(cx, cy)) || []) {
            if (t.i <= s.i) continue;
            const d = dist(s.p, t.p);
            if (d === 0 || d > faintTip) continue;
            if (s.e === t.e && s.e.len < Math.max(8 * sw, 4 * d)) continue; // the two ends of one line: only if it is a loop
            const v = [(t.p[0] - s.p[0]) / d, (t.p[1] - s.p[1]) / d];
            const sv = s.out[0] * v[0] + s.out[1] * v[1], tv = -(t.out[0] * v[0] + t.out[1] * v[1]);
            if (d <= 1.5 * sw || (d <= far && sv >= 0.5 && tv >= 0.5) || (sv >= -0.5 && tv >= -0.5 && faint(s.p, t.p))) cand.push({ d, s, t });
          }
        }
      }
      // the side of a line: the first one hit by carrying straight on for up to 3 pen widths,
      // or else the nearest one in front of the loose end, up to 1.8 pen widths away
      // (4 if faint ink leads there)
      const own = from(s.e, s.n); // not the stretch the line has just come along
      let best = null, close = null, ownArc = null;
      // ... nor the lines that branch off where that stretch began, close to that junction
      const root = other(s.e, s.n), spare = 6 * sw - s.e.len;
      const tooNear = (f, k) => {
        if (spare <= 0 || (f.a !== root && f.b !== root)) return false;
        const a = f.a === root ? dist(f.pts[k], f.pts[0]) : Infinity, c = f.b === root ? dist(f.pts[k], f.pts[f.pts.length - 1]) : Infinity;
        return Math.min(a, c) < spare;
      };
      const cx = Math.floor(s.p[0] / cell), cy = Math.floor(s.p[1] / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          for (const [f, k] of grid.get(bucket(gx, gy)) || []) {
            const p = f.pts[k], vx = p[0] - s.p[0], vy = p[1] - s.p[1], d = Math.hypot(vx, vy);
            const ahead = s.out[0] * vx + s.out[1] * vy, off = Math.abs(s.out[0] * vy - s.out[1] * vx);
            const hit = ahead >= 1 && ahead <= reach && off <= 1 && !(best && ahead >= best.d);
            let beside = d >= 1 && d <= faintSide && ahead >= 0.3 * d && !(close && d >= close.d);
            if (!hit && !beside) continue;
            if (f === s.e) {
              if (!ownArc) { ownArc = [0]; for (let m = 1; m < own.length; m++) ownArc.push(ownArc[m - 1] + dist(own[m - 1], own[m])); }
              if (ownArc[f.a === s.n ? k : own.length - 1 - k] < 6 * sw) continue;
            } else if (tooNear(f, k)) continue;
            if (beside && d > near && !faint(s.p, p)) beside = false;
            if (!hit && !beside) continue;
            if (hit) best = { d: ahead, s, f, k };
            if (beside) close = { d, s, f, k };
          }
        }
      }
      if (best || close) cand.push(best || close);
    }

    // nearest first, and another loose end rather than the side of the line it belongs to
    const rank = c => (c.t ? c.d : c.d + 2 * sw);
    const taken = new Set();
    for (const c of cand.sort((p, q) => rank(p) - rank(q))) {
      if (taken.has(c.s.n) || (c.t && taken.has(c.t.n))) continue;
      let target = c.t ? c.t.n : null;
      if (!target) {
        let { f, k } = c;
        while (f.split) { // an earlier bridge has cut this edge in two
          if (k <= f.split.k) f = f.split.head; else { k -= f.split.k; f = f.split.tail; }
        }
        if (k === 0) target = f.a;
        else if (k === f.pts.length - 1) target = f.b;
        else {
          target = { x: f.pts[k][0], y: f.pts[k][1], inc: new Set() };
          g.nodes.push(target);
          kill(g, f);
          f.split = { k, head: link(g, f.a, target, f.pts.slice(0, k + 1)), tail: link(g, target, f.b, f.pts.slice(k)) };
        }
        if (target === c.s.n) continue;
      }
      link(g, c.s.n, target, [c.s.p, [target.x, target.y]]).gap = true;
      taken.add(c.s.n);
      if (c.t) taken.add(c.t.n);
    }
  }

  // Number the connected blobs of ink (gap edges connect), so their strokes can be kept together.
  function labelBlobs(g) {
    let blob = 0;
    for (const n of g.nodes) {
      if (n.blob !== undefined || !n.inc.size) continue;
      const q = [n];
      n.blob = 'b' + blob;
      for (let k = 0; k < q.length; k++) for (const e of q[k].inc) for (const m of [e.a, e.b]) if (m.blob === undefined) { m.blob = n.blob; q.push(m); }
      blob++;
    }
  }

  // ---------- graph -> strokes ----------

  // Pair up the edge ends meeting at a junction so that the pen turns as little as possible.
  // With an odd number, the end that fits worst is where a stroke starts or stops.
  function matchEnds(cost) {
    const k = cost.length;
    if (k > 8) { // too many to try every pairing: take the straightest pairs first
      const all = [];
      for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) all.push([i, j]);
      all.sort((p, q) => cost[p[0]][p[1]] - cost[q[0]][q[1]]);
      const used = new Set(), out = [];
      for (const [i, j] of all) if (!used.has(i) && !used.has(j) && cost[i][j] < Infinity) { used.add(i); used.add(j); out.push([i, j]); }
      return out;
    }
    let best = [], bestCost = Infinity;
    const used = new Array(k).fill(false), cur = [];
    const rec = (i, sum, skipped) => {
      if (sum >= bestCost) return;
      while (i < k && used[i]) i++;
      if (i === k) { best = cur.slice(); bestCost = sum; return; }
      used[i] = true;
      for (let j = i + 1; j < k; j++) {
        if (used[j]) continue;
        used[j] = true; cur.push([i, j]);
        rec(i + 1, sum + cost[i][j], skipped);
        cur.pop(); used[j] = false;
      }
      if (skipped < (k & 1)) rec(i + 1, sum, skipped + 1);
      used[i] = false;
    };
    rec(0, 0, 0);
    return best;
  }

  function strokesOf(g, sw) {
    const dir = x => dirOf(x, sw);
    const isTip = n => degOf(n) === 1;
    const endAt = (n, e) => endsOf(n).find(x => x.e === e);

    // 1) Stretches the pen went over twice. At a sharp peak the way up and the way down merge
    //    into one line near the tip; lines that cross or touch at a shallow angle share a stretch.
    //    Either way two lines run into the same edge at each of its ends (or the end is a free tip,
    //    where the pen just turns around). Such an edge gets a twin, so it can be walked twice.
    const twice = [...g.edges].filter(e => e.a !== e.b && !(isTip(e.a) && isTip(e.b)) &&
      [e.a, e.b].every(n => isTip(n) || flowInto(n, e, sw) >= 2));
    for (const e of twice) { e.twin = link(g, e.a, e.b, e.pts); e.twin.twin = e; }

    // 2) Pair up the edge ends at every node.
    const nodeAt = x => (x.side ? x.e.b : x.e.a);
    const pairs = new Map();
    const solve = n => {
      const es = endsOf(n);
      if (es.length < 2) { pairs.set(n, []); return; }
      const dirs = es.map(dir), at = es.map(x => x.e.pts[x.side ? x.e.pts.length - 1 : 0]);
      // At a junction the two passes over a stretch never pair with each other: the pen came out
      // of it to go somewhere else. (At a free tip they are the only two ends, and do pair.)
      const cost = es.map((x, i) => es.map((y, j) => (es.length > 2 && x.e.twin === y.e ? Infinity
        : turn(dirs[i], dirs[j]) + 0.15 * dist(at[i], at[j]) / sw)));
      pairs.set(n, matchEnds(cost).map(([i, j]) => [es[i], es[j]]));
    };
    for (const n of g.nodes) solve(n);
    const mate = (n, e, side) => {
      for (const [p, q] of pairs.get(n)) {
        if (p.e === e && (side === undefined || p.side === side)) return q;
        if (q.e === e && (side === undefined || q.side === side)) return p;
      }
      return null;
    };

    // 3) A twin is only worth keeping if, at each junction, both passes found a line to run on
    //    into. (At a free tip the edge and its twin are the only two ends, and simply pair up.)
    for (let again = true; again;) {
      again = false;
      for (const e of twice) {
        if (!e.twin) continue;
        const ok = [e.a, e.b].every(n => degOf(n) === 2 || [e, e.twin].every(c => {
          const m = mate(n, c);
          return m && m.e !== e && m.e !== e.twin && turn(dir(m), dir(endAt(n, c))) <= FLOW + 15 * DEG;
        }));
        if (ok) continue;
        kill(g, e.twin); e.twin = null;
        solve(e.a); solve(e.b);
        again = true;
      }
    }
    //    The same for a short dead end at a junction where one line arrives and another one is
    //    left over: the pen went into the dead end and came back out, rather than lifting off at
    //    its tip and starting again at the junction.
    //    And for a short dead end left over at a junction that a line passes through: the pen
    //    made a detour into it on the way past. Only if that line is a closed loop, the dead end
    //    is where the pen came from before it went around the loop, and is not walked twice.
    const deadEnd = x => x.e.a !== x.e.b && isTip(other(x.e, nodeAt(x)));
    const comesBack = (p, q) => { // does the path leaving the junction along p return along q?
      let x = p;
      for (let guard = 500; guard > 0; guard--) {
        const far = { e: x.e, side: 1 - x.side };
        if (far.e === q.e && far.side === q.side) return true;
        const m = mate(nodeAt(far), far.e, far.side);
        if (!m) return false;
        x = m;
      }
      return false;
    };
    for (const n of g.nodes) {
      const es = endsOf(n), list = pairs.get(n);
      if (es.length < 3 || es.length % 2 === 0) continue;
      const u = es.find(x => !list.some(pr => pr.some(y => y.e === x.e && y.side === x.side)));
      if (!u) continue;
      if (deadEnd(u)) {
        if (u.e.twin || u.e.len > 4 * sw) continue;
        if (list.length === 1 && comesBack(list[0][0], list[0][1])) {
          const [p, q] = list[0];
          pairs.set(n, [turn(dir(u), dir(p)) <= turn(dir(u), dir(q)) ? [u, p] : [u, q]]);
          continue;
        }
        u.e.twin = link(g, u.e.a, u.e.b, u.e.pts); u.e.twin.twin = u.e;
        solve(n); solve(other(u.e, n));
        continue;
      }
      let best = null, bestTurn = Infinity;
      for (const pr of list) for (const k of [0, 1]) {
        const t = pr[k], p = pr[1 - k];
        if (!deadEnd(t) || deadEnd(p) || t.e.twin || t.e.len > 4 * sw) continue;
        const a = turn(dir(t), dir(u));
        if (a < bestTurn) { bestTurn = a; best = t.e; }
      }
      if (!best) continue;
      best.twin = link(g, best.a, best.b, best.pts); best.twin.twin = best;
      solve(n); solve(other(best, n));
      const m1 = mate(n, best), m2 = mate(n, best.twin);
      if (m1 && m2 && m1.e !== best.twin) continue;
      kill(g, best.twin); best.twin = null;
      solve(n); solve(other(best, n));
    }

    //    The two passes over an edge look alike, so which pass got which neighbour is arbitrary so
    //    far. Choose the combination that takes each line through with the least turn overall.
    for (const e of twice) {
      if (!e.twin || degOf(e.a) === 2 || degOf(e.b) === 2) continue;
      const a1 = mate(e.a, e), a2 = mate(e.a, e.twin), b1 = mate(e.b, e), b2 = mate(e.b, e.twin);
      if (!a1 || !a2 || !b1 || !b2) continue;
      const t = (p, q) => turn(dir(p), dir(q));
      if (t(a1, b2) + t(a2, b1) + 1e-6 < t(a1, b1) + t(a2, b2)) {
        for (const pr of pairs.get(e.b)) for (let k = 0; k < 2; k++) {
          if (pr[k] === b1) pr[k] = b2; else if (pr[k] === b2) pr[k] = b1;
        }
      }
    }

    // 4) A closed loop that touches another path is not a stroke of its own: the pen came along
    //    that path, went around the loop and carried on. Join the two where they meet.
    let id = 0;
    for (const e of g.edges) { e.id = id++; e.trail = -1; }
    const key = x => x.e.id * 2 + x.side;
    const partner = new Map();
    for (const list of pairs.values()) for (const [p, q] of list) { partner.set(key(p), q); partner.set(key(q), p); }
    const trailOf = [], closed = [];
    const find = t => { while (trailOf[t] !== t) t = trailOf[t] = trailOf[trailOf[t]]; return t; };
    for (const e of g.edges) {
      if (e.trail >= 0) continue;
      const t = trailOf.length;
      trailOf.push(t); closed.push(true);
      e.trail = t;
      for (const side of [0, 1]) { // walk away from both ends of e
        let x = { e, side };
        for (;;) {
          const next = partner.get(key({ e: x.e, side: 1 - x.side }));
          if (!next) { closed[t] = false; break; }
          if (next.e.trail >= 0) break;
          next.e.trail = t;
          x = next;
        }
      }
    }
    const twins = (x, y) => x.e.twin === y.e;
    for (const n of g.nodes) {
      const list = pairs.get(n);
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const A = list[i], B = list[j], ta = find(A[0].e.trail), tb = find(B[0].e.trail);
          if (ta === tb || !(closed[ta] || closed[tb])) continue;
          const t = (p, q) => (twins(p, q) ? Infinity : turn(dir(p), dir(q)));
          const straight = t(A[0], B[0]) + t(A[1], B[1]), crossed = t(A[0], B[1]) + t(A[1], B[0]);
          if (Math.min(straight, crossed) === Infinity) continue;
          const a1 = A[1];
          if (straight <= crossed) { A[1] = B[0]; B[0] = a1; } else { A[1] = B[1]; B[1] = a1; }
          trailOf[ta] = tb;
          closed[tb] = closed[ta] && closed[tb];
        }
      }
    }
    partner.clear();
    for (const list of pairs.values()) for (const [p, q] of list) { partner.set(key(p), q); partner.set(key(q), p); }

    // 5) Where the pen went over a stretch twice, the ink is usually a little wider than one
    //    line: the two passes lie side by side, as in the two sides of a sharp peak near its tip.
    //    Move each pass to its own side by as much as the ink is wider there than on the lines
    //    next to it, so a peak is drawn as a narrow V and not as one line that forks.
    const { dt, W } = g;
    const wide = p => dt[Math.round(p[1]) * W + Math.round(p[0])] || 0;
    const crossZ = (u, v) => u[0] * v[1] - u[1] * v[0];
    for (const e of g.edges) {
      const t = e.twin, P = e.pts, n = P.length;
      if (!t || e.off || t.off || e.gap || n < 4) continue;
      // half the width of one line: taken from the lines that lead into this stretch
      const near = [];
      for (const [node, c] of [[e.a, e], [e.a, t], [e.b, e], [e.b, t]]) {
        const m = degOf(node) > 2 ? mate(node, c) : null;
        if (!m || m.e === e || m.e === t || m.e.gap) continue;
        const pts = m.side ? reversed(m.e.pts) : m.e.pts;
        let d = 0;
        for (let k = 1; k < pts.length && d < 4 * sw; k++) { d += dist(pts[k - 1], pts[k]); if (d > 1.5 * sw) near.push(wide(pts[k])); }
      }
      near.sort((p, q) => p - q);
      const half = near.length ? near[near.length >> 1] : sw / 2 + 0.5;
      const w = P.map(wide);
      let k0 = 0;
      w.forEach((v, k) => { if (v < w[k0]) k0 = k; });
      const sideAt = (node, u) => {
        if (degOf(node) === 2) return 0;
        const c = m => (m && m.e !== e && m.e !== t ? crossZ(u, dir(m)) : 0);
        return Math.sign(c(mate(node, e)) - c(mate(node, t)));
      };
      const ua = dir({ e, side: 0 }), ub = dir({ e, side: 1 }).map(v => -v);
      let sa = sideAt(e.a, ua), sb = sideAt(e.b, ub);
      if (!sa) sa = sb || 1;
      if (!sb) sb = sa;
      // How far apart: as much as the ink is wider than one line, but never more than it is
      // anywhere between here and the fork the two lines come from. That gives a V that opens
      // steadily towards the fork, and keeps a blot half way along from pushing the passes apart.
      const m = w.map(v => Math.max(0, Math.min(half, v - half)));
      const forkA = degOf(e.a) > 2, forkB = degOf(e.b) > 2;
      const split = forkA && forkB ? k0 : forkA ? n - 1 : -1; // up to here the fork is at a, after it at b
      for (let k = 1; k <= split; k++) m[k] = Math.min(m[k], m[k - 1]);
      for (let k = n - 2; k > split; k--) m[k] = Math.min(m[k], m[k + 1]);
      const mine = [], theirs = [];
      for (let k = 0; k < n; k++) {
        const p0 = P[Math.max(0, k - 3)], p1 = P[Math.min(n - 1, k + 3)];
        const l = dist(p0, p1) || 1, nx = -(p1[1] - p0[1]) / l, ny = (p1[0] - p0[0]) / l;
        const d = m[k] * (sa === sb || k < k0 ? sa : k > k0 ? sb : 0);
        mine.push([P[k][0] + nx * d, P[k][1] + ny * d]);
        theirs.push([P[k][0] - nx * d, P[k][1] - ny * d]);
      }
      e.off = mine; t.off = theirs;
      e.shift = t.shift = [m[0], m[n - 1]];
    }

    // 6) Walk the pairs into strokes. Next to a stretch that was moved sideways, the first bit of
    //    the neighbouring line is skipped, so the path runs straight over to it without a kink.
    const trim = (pts, cut) => {
      let d = 0, k = 0;
      while (k < pts.length - 2 && d < cut) { d += dist(pts[k], pts[k + 1]); k++; }
      return pts.slice(k);
    };
    const used = new Set(), chains = [];
    const follow = (start, loop) => {
      let pts = [], x = start, prev = null;
      const visits = [];
      for (;;) {
        used.add(x.e);
        visits.push({ n: nodeAt(x), i: Math.max(0, pts.length - 1) });
        let next = partner.get(key({ e: x.e, side: 1 - x.side }));
        if (next && used.has(next.e)) next = null;
        let piece = x.e.off || x.e.pts;
        if (x.side) piece = reversed(piece);
        if (!x.e.off) {
          const room = 0.4 * x.e.len;
          if (prev && prev.e.off) piece = trim(piece, Math.min(room, 2 * prev.e.shift[prev.side ? 0 : 1]));
          if (next && next.e.off) piece = reversed(trim(reversed(piece), Math.min(room, 2 * next.e.shift[next.side ? 1 : 0])));
        }
        pts = cat(pts, piece);
        if (!next) { visits.push({ n: nodeAt({ e: x.e, side: 1 - x.side }), i: pts.length - 1 }); break; }
        prev = x; x = next;
      }
      if (loop && !same(pts[0], pts[pts.length - 1])) pts.push(pts[0]);
      chains.push({ pts, closed: loop, blob: start.e.a.blob, visits });
    };
    for (const e of g.edges) for (const side of [0, 1]) if (!used.has(e) && !partner.has(key({ e, side }))) follow({ e, side }, false);
    for (const e of g.edges) if (!used.has(e)) follow({ e, side: 0 }, true);

    // 7) Small leftovers. A little piece that hangs on a junction of a longer path (a hook, a
    //    blot, a closed-up loop) is drawn on the way past, there and back, instead of making the
    //    pen jump back for it later. And a path that stops at a junction of another path carries
    //    on along it, if what the other path has on one side of that junction is such a little piece.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of chains) for (const p of c.pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const small = Math.min(8 * sw, 0.06 * Math.hypot(x1 - x0, y1 - y0));
    const sized = c => {
      let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
      for (const p of c.pts) { ax = Math.min(ax, p[0]); bx = Math.max(bx, p[0]); ay = Math.min(ay, p[1]); by = Math.max(by, p[1]); }
      c.size = Math.hypot(bx - ax, by - ay);
      return c;
    };
    const part = (c, i0, i1) => sized({ pts: c.pts.slice(i0, i1 + 1), blob: c.blob, closed: false,
      visits: c.visits.filter(v => v.i >= i0 && v.i <= i1).map(v => ({ n: v.n, i: v.i - i0 })) });
    const back = c => ({ pts: reversed(c.pts), blob: c.blob, closed: false, size: c.size,
      visits: c.visits.map(v => ({ n: v.n, i: c.pts.length - 1 - v.i })).reverse() });
    const join = (...cs) => {
      const out = { pts: [], visits: [], blob: cs[0].blob, closed: false };
      for (const c of cs) { for (const v of c.visits) out.visits.push({ n: v.n, i: v.i + out.pts.length }); out.pts = out.pts.concat(c.pts); }
      return sized(out);
    };
    const endNodes = c => [c.visits[0].n, c.visits[c.visits.length - 1].n];
    // Is the stretch of pts from index i to index end (walking from i) no larger than `small`?
    const little = (pts, i, end) => {
      let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
      for (let k = i, step = end >= i ? 1 : -1; ; k += step) {
        const q = pts[k];
        ax = Math.min(ax, q[0]); bx = Math.max(bx, q[0]); ay = Math.min(ay, q[1]); by = Math.max(by, q[1]);
        if (Math.hypot(bx - ax, by - ay) > small) return false;
        if (k === end) return true;
      }
    };
    const alive = new Set(chains.map(sized));
    const passing = new Map(); // junction -> the paths that go through it, and where
    const enter = c => { for (const v of c.visits) { if (!passing.has(v.n)) passing.set(v.n, []); passing.get(v.n).push({ c, v }); } };
    for (const c of alive) enter(c);
    const queue = [...alive].sort((p, q) => p.size - q.size);
    for (let at = 0; at < queue.length; at++) {
      const c = queue[at];
      if (!alive.has(c) || c.closed) continue;
      let made = null;
      for (const [k, n] of endNodes(c).entries()) {
        for (const { c: m, v } of passing.get(n)) {
          if (m === c || !alive.has(m) || m.closed || m.size < c.size) continue;
          const last = m.pts.length - 1;
          if (c.size <= small) { // the whole of c is a detour from m
            const there = k === 0 ? c : back(c);
            made = join(part(m, 0, v.i), there, back(there), part(m, v.i, last));
          } else if (v.i > 0 && v.i < last) {
            const mine = k === 1 ? c : back(c);
            if (little(m.pts, v.i, 0)) { const head = part(m, 0, v.i); made = join(mine, back(head), head, part(m, v.i, last)); }
            else if (little(m.pts, v.i, last)) { const tail = part(m, v.i, last); made = join(mine, tail, back(tail), back(part(m, 0, v.i))); }
          }
          if (made) { alive.delete(c); alive.delete(m); alive.add(made); enter(made); queue.push(made); break; }
        }
        if (made) break;
      }
    }
    const list = [...alive];
    g.dots.forEach((d, i) => list.push({ pts: [d], closed: false, blob: 'dot' + i }));
    return list;
  }

  // ---------- writing order ----------
  // A picture does not say in which order it was drawn, so this is an educated guess:
  //  - Blobs of ink are written in reading direction, and so are the chains inside one blob.
  //  - A chain starts at its top end, unless its other end is far more to the start side.
  function orderStrokes(chains, rtl) {
    const lead = p => (rtl ? p[0] : -p[0]); // larger = written earlier
    const startScore = p => lead(p) - 2 * p[1];
    const last = a => a[a.length - 1];

    const units = chains.map(c => {
      let m = -Infinity;
      for (const p of c.pts) m = Math.max(m, lead(p));
      return { pts: c.pts, closed: c.closed, blob: c.blob, lead: m };
    });
    const blobLead = new Map();
    for (const u of units) blobLead.set(u.blob, Math.max(u.lead, blobLead.has(u.blob) ? blobLead.get(u.blob) : -Infinity));
    units.sort((p, q) => (blobLead.get(q.blob) - blobLead.get(p.blob)) ||
      (p.blob === q.blob ? 0 : p.blob < q.blob ? -1 : 1) || (q.lead - p.lead));

    return units.map(({ pts, closed }) => {
      if (closed && pts.length > 2) { // a closed loop can start anywhere
        let k = 0;
        pts.forEach((p, i) => { if (startScore(p) > startScore(pts[k])) k = i; });
        k %= pts.length - 1;
        return k ? pts.slice(k, -1).concat(pts.slice(0, k + 1)) : pts;
      }
      return startScore(last(pts)) > startScore(pts[0]) ? reversed(pts) : pts;
    });
  }

  // Trace the ink darker than `threshold` into pen strokes.
  //   minLen     blobs of ink smaller than this many px across are ignored
  //   dropLines  remove a long straight underline
  //   opts.rtl   written right to left (default) or, if false, left to right
  // Returns null if there is no ink, else { strokes, aspect, box, pixelStrokes, penWidth }:
  // strokes in writing order with points 0..1 of the ink's bounding box, pixelStrokes the same in image px.
  function trace({ W, H, gray }, threshold, minLen = 8, dropLines = true, opts = {}) {
    const b = new Uint8Array(W * H);
    // The paper: what is lighter than the threshold, and than the natural split between ink and
    // paper too, so that a low threshold does not count grey ink as paper.
    const bright = Math.max(threshold, otsu({ gray }));
    let ink = 0, paper = 0, paper2 = 0, sheet = 0;
    for (let i = 0; i < W * H; i++) if (gray[i] >= bright) { paper += gray[i]; paper2 += gray[i] * gray[i]; sheet++; }
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (gray[i] < threshold) { b[i] = 1; ink++; } }
    }
    if (!ink) return null;
    if (dropLines) removeUnderlines(b, W, H);
    const sw = penWidth(b, W, H);
    fillHoles(b, W, H, Math.max(3, 0.35 * sw * sw));
    dropSpecks(b, W, H, minLen);
    const dt = distMap(b, W, H);
    thin(b, W, H);
    unstair(b, W, H);

    const g = buildGraph(b, W, H);
    g.dt = dt; g.W = W;
    // "Faint ink" is lighter than the threshold but clearly darker than the paper: at least half
    // way from the threshold to the paper's brightness, and on an evenly lit scan anything that
    // stands out from the paper by more than its own unevenness.
    const mean = paper / Math.max(1, sheet), spread = Math.sqrt(Math.max(0, paper2 / Math.max(1, sheet) - mean * mean));
    g.ink = { gray, W, weak: Math.max(threshold + 0.5 * (mean - threshold), mean - Math.max(10, 3 * spread)) };
    tidyGraph(g, sw);
    bridgeGaps(g, sw);
    labelBlobs(g);
    const pts = orderStrokes(strokesOf(g, sw), opts.rtl !== false)
      .map(p => (p.length < 2 ? p : densify(simplify(smoothStroke(p, sw), 0.5), 4)));
    if (!pts.length) return null;

    // Normalise to the ink's bounding box
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    const strokes = pts.map(p => p.map(([x, y]) => [+((x - x0) / w).toFixed(4), +((y - y0) / h).toFixed(4)]));
    return { strokes, aspect: w / h, box: { x0, y0, w, h }, pixelStrokes: pts, penWidth: sw };
  }

  window.SigTrace = { load, otsu, trace };
})();
