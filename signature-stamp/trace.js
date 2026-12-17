// Turns a signature image into pen strokes: threshold -> thin to 1px skeleton -> trace paths -> simplify.
// Exposes window.SigTrace = { load(img) -> ctx, otsu(ctx), trace(ctx, threshold, minLen) }
(() => {
  const MAX_SIDE = 700;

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

  // Ramer-Douglas-Peucker
  function simplify(pts, eps) {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    let maxD = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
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

  function trace({ W, H, gray }, threshold, minLen, dropLines = true) {
    const b = new Uint8Array(W * H);
    let ink = 0;
    for (let i = 0; i < W * H; i++) if (gray[i] < threshold) { b[i] = 1; ink++; }
    if (!ink) return null;
    if (dropLines) removeUnderlines(b, W, H);
    thin(b, W, H);

    const N8 = [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1];
    const isDiag = k => k === 0 || k === 2 || k === 5 || k === 7;
    const nbrs = i => {
      const out = [];
      for (let k = 0; k < 8; k++) { const j = i + N8[k]; if (b[j]) out.push([j, isDiag(k)]); }
      return out;
    };
    const visited = new Uint8Array(W * H);
    const paths = [];

    const walk = start => {
      const path = [start];
      visited[start] = 1;
      let cur = start, dir = null;
      for (;;) {
        const cand = nbrs(cur).filter(([j]) => !visited[j]);
        if (!cand.length) break;
        // Prefer straight (4-connected) steps, then the one that keeps the current direction.
        cand.sort((a, c) => {
          if (a[1] !== c[1]) return a[1] ? 1 : -1;
          if (!dir) return 0;
          const da = dirOf(cur, a[0]), dc = dirOf(cur, c[0]);
          return (dc[0] * dir[0] + dc[1] * dir[1]) - (da[0] * dir[0] + da[1] * dir[1]);
        });
        const next = cand[0][0];
        dir = dirOf(cur, next);
        visited[next] = 1;
        path.push(next);
        cur = next;
      }
      // Join to an existing stroke if this one runs into it.
      const prev = path.length > 1 ? path[path.length - 2] : -1;
      const touch = nbrs(cur).find(([j]) => visited[j] && j !== prev && !path.includes(j));
      if (touch) path.push(touch[0]);
      return path;
    };
    const dirOf = (a, c) => [(c % W) - (a % W), ((c / W) | 0) - ((a / W) | 0)];

    const skel = [];
    for (let i = 0; i < W * H; i++) if (b[i]) skel.push(i);

    // 1) start from line ends
    for (const i of skel) if (!visited[i] && nbrs(i).length === 1) paths.push(walk(i));
    // 2) branches leaving junctions: start next to already-drawn pixels so strokes connect
    for (let found = true; found;) {
      found = false;
      for (const i of skel) {
        if (visited[i]) continue;
        const v = nbrs(i).find(([j]) => visited[j]);
        if (v) { paths.push([v[0], ...walk(i)]); found = true; }
      }
    }
    // 3) closed loops with no ends
    for (const i of skel) if (!visited[i]) {
      const p = walk(i);
      if (nbrs(p[p.length - 1]).some(([j]) => j === p[0])) p.push(p[0]);
      paths.push(p);
    }

    let pts = paths
      .map(p => p.map(i => [i % W, (i / W) | 0]))
      .filter(p => p.length >= minLen)
      .map(p => densify(simplify(p, 0.8), 4));
    if (!pts.length) return null;

    // Normalise to the ink's bounding box
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    // Hebrew/RTL-friendly order: right-most strokes first
    pts.sort((a, c) => Math.max(...c.map(q => q[0])) - Math.max(...a.map(q => q[0])));
    const strokes = pts.map(p => p.map(([x, y]) => [+((x - x0) / w).toFixed(4), +((y - y0) / h).toFixed(4)]));
    return { strokes, aspect: w / h, box: { x0, y0, w, h }, pixelStrokes: pts };
  }

  window.SigTrace = { load, otsu, trace };
})();
