/* Cut a drawing out of white paper (from Draw Your Fighter). window.cutOut(img, strength 0-100) -> canvas with sticker edge, or null */
(function(){
function cutOut(img, strength) {
  const max = 900, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * s), H = Math.round(img.naturalHeight * s);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
  const id = g.getImageData(0, 0, W, H), d = id.data;
  // paper colour per 24px cell (bright end of each cell), smoothed – copes with shadows across the page
  const C = 24, cw = Math.ceil(W / C), ch = Math.ceil(H / C), bg = new Float32Array(cw * ch * 3);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    const lum = []; for (let y = cy * C; y < Math.min(H, (cy + 1) * C); y += 2) for (let x = cx * C; x < Math.min(W, (cx + 1) * C); x += 2) { const p = (y * W + x) * 4; lum.push([d[p] + d[p + 1] + d[p + 2], p]); }
    lum.sort((a, b) => a[0] - b[0]); const pick = lum.slice(Math.floor(lum.length * .7), Math.floor(lum.length * .9) + 1); let r = 0, gg = 0, b = 0; pick.forEach(([, p]) => { r += d[p]; gg += d[p + 1]; b += d[p + 2]; });
    const i = (cy * cw + cx) * 3, n = pick.length || 1; bg[i] = r / n; bg[i + 1] = gg / n; bg[i + 2] = b / n;
  }
  // smooth the paper map (cells covered by the drawing borrow from brighter neighbours)
  const bg2 = bg.slice();
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) { let best = -1, bi = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= cw || y >= ch) continue; const i = (y * cw + x) * 3, L = bg[i] + bg[i + 1] + bg[i + 2]; if (L > best) { best = L; bi = i; } } const o = (cy * cw + cx) * 3; for (let k = 0; k < 3; k++) bg2[o + k] = (bg[o + k] + bg[bi + k]) / 2; }
  const T = 30 + (100 - strength) * 0.9; const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(cw - 1.001, Math.max(0, x / C - .5)), fy = Math.min(ch - 1.001, Math.max(0, y / C - .5)), x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0, x1 = Math.min(cw - 1, x0 + 1), y1 = Math.min(ch - 1, y0 + 1);
    const p = (y * W + x) * 4; let dist = 0;
    for (let k = 0; k < 3; k++) { const v = (bg2[(y0 * cw + x0) * 3 + k] * (1 - ax) + bg2[(y0 * cw + x1) * 3 + k] * ax) * (1 - ay) + (bg2[(y1 * cw + x0) * 3 + k] * (1 - ax) + bg2[(y1 * cw + x1) * 3 + k] * ax) * ay; dist += (d[p + k] - v) ** 2; }
    const mx = Math.max(d[p], d[p + 1], d[p + 2]), mn = Math.min(d[p], d[p + 1], d[p + 2]);
    if (Math.sqrt(dist) > T || (mx - mn > 70 && Math.sqrt(dist) > T * .55)) mask[y * W + x] = 1;
  }
  // keep the real drawing, drop specks
  const lab = new Int32Array(W * H), sizes = [0]; let nl = 0; const st = [];
  for (let i = 0; i < W * H; i++) if (mask[i] && !lab[i]) { nl++; let n = 0; st.push(i); lab[i] = nl; while (st.length) { const j = st.pop(); n++; const x = j % W, y = (j / W) | 0; for (const k of [j - 1, j + 1, j - W, j + W]) { if (k < 0 || k >= W * H) continue; if ((k === j - 1 && x === 0) || (k === j + 1 && x === W - 1)) continue; if (mask[k] && !lab[k]) { lab[k] = nl; st.push(k); } } } sizes.push(n); }
  const big = Math.max(...sizes); const keep = sizes.map(n => n >= Math.max(80, big * .006));
  for (let i = 0; i < W * H; i++) mask[i] = mask[i] && keep[lab[i]] ? 1 : 0;
  // fill the inside of outlines (an uncoloured body stays solid)
  const out = new Uint8Array(W * H); for (let x = 0; x < W; x++) { st.push(x, (H - 1) * W + x); } for (let y = 0; y < H; y++) { st.push(y * W, y * W + W - 1); }
  while (st.length) { const j = st.pop(); if (out[j] || mask[j]) continue; out[j] = 1; const x = j % W; if (x > 0) st.push(j - 1); if (x < W - 1) st.push(j + 1); if (j >= W) st.push(j - W); if (j < W * H - W) st.push(j + W); }
  let bx0 = W, by0 = H, bx1 = 0, by1 = 0, cnt = 0;
  for (let i = 0; i < W * H; i++) { if (!out[i]) { mask[i] = 1; cnt++; const x = i % W, y = (i / W) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; } }
  if (cnt < 400 || (bx1 - bx0) > W * .98 && (by1 - by0) > H * .98) return null;
  // sticker edge: white border then a dark line, so it shows up on any arena
  const pad = 12, cw2 = bx1 - bx0 + 1 + pad * 2, chh = by1 - by0 + 1 + pad * 2;
  const m2 = new Uint8Array(cw2 * chh); for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) if (mask[y * W + x]) m2[(y - by0 + pad) * cw2 + (x - bx0 + pad)] = 1;
  const dil = (m, r) => { let a = m; for (let k = 0; k < r; k++) { const b = a.slice(); for (let y = 1; y < chh - 1; y++) for (let x = 1; x < cw2 - 1; x++) { const i = y * cw2 + x; if (!a[i] && (a[i - 1] || a[i + 1] || a[i - cw2] || a[i + cw2])) b[i] = 1; } a = b; } return a; };
  const ring = dil(m2, 5), line = dil(ring, 3);
  const oc = document.createElement('canvas'); oc.width = cw2; oc.height = chh; const og = oc.getContext('2d'); const od = og.createImageData(cw2, chh);
  for (let y = 0; y < chh; y++) for (let x = 0; x < cw2; x++) { const i = y * cw2 + x, o = i * 4; if (m2[i]) { const p = ((y - pad + by0) * W + (x - pad + bx0)) * 4; od.data[o] = d[p]; od.data[o + 1] = d[p + 1]; od.data[o + 2] = d[p + 2]; od.data[o + 3] = 255; } else if (ring[i]) { od.data[o] = od.data[o + 1] = od.data[o + 2] = 255; od.data[o + 3] = 255; } else if (line[i]) { od.data[o] = 26; od.data[o + 1] = 16; od.data[o + 2] = 54; od.data[o + 3] = 255; } }
  og.putImageData(od, 0, 0);
  return oc;
}
window.cutOut = cutOut;
})();
