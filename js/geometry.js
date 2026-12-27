// Lining up two visits and measuring the change, from the saved outlines. No AI here.
export const LIMIT_POINTS = 9.2;   // smallest change we can trust (repeated-measurement test), in percentage points
export const MIN_OVERLAP = 0.6;    // below this nothing is compared: probably other teeth
export const GOOD_OVERLAP = 0.85;  // below this the two photos do not line up well

function fill(poly, w, h, cell) { // every grid cell whose centre is inside the outline
  const n = poly.length; if (n < 3) return; let y0 = Infinity, y1 = -Infinity; for (const p of poly) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(h - 1, Math.ceil(y1)); y++) { const c = y + 0.5, xs = [];
    for (let i = 0, j = n - 1; i < n; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > c) !== (b[1] > c)) xs.push((b[0] - a[0]) * (c - a[1]) / (b[1] - a[1]) + a[0]); }
    xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.ceil(xs[k + 1] - 0.5) - 1); x++) cell(y * w + x); } }
const grid = (v, long) => { const k = long / Math.max(v.W, v.H); return { w: Math.round(v.W * k), h: Math.round(v.H * k), k }; };
const at = (poly, g) => poly.map(([x, y]) => [x * g.w, y * g.h]);
const move = (poly, t) => poly.map(([x, y]) => [t.a * x - t.b * y + t.x, t.b * x + t.a * y + t.y]);
/** Where the earlier photo is drawn in a frame of w x h (whole photo visible, centred). */
export const place = (W, H, w, h) => { const s = Math.min(w / W, h / H); return { s, x: (w - W * s) / 2, y: (h - H * s) / 2 }; };

/** Shift + scale + roll that lays the earlier teeth best over the new ones. */
function fit(prev, cur, long = 240) {
  const gp = grid(prev, long), gc = grid(cur, long), { w, h } = gc, live = new Uint8Array(w * h);
  for (const t of cur.teeth) fill(at(t.outline, gc), w, h, i => live[i] = 1);
  const old = prev.teeth.map(t => at(t.outline, gp)), om = new Uint8Array(gp.w * gp.h); for (const p of old) fill(p, gp.w, gp.h, i => om[i] = 1);
  const centre = (m, W) => { let n = 0, x = 0, y = 0; m.forEach((v, i) => { if (v) { n++; x += i % W + 0.5; y += ((i / W) | 0) + 0.5; } }); return { n, x: x / n, y: y / n }; };
  const A = centre(om, gp.w), B = centre(live, w); if (!A.n || !B.n) return null;
  const make = p => { const s = Math.exp(p[0]), a = s * Math.cos(p[1]), b = s * Math.sin(p[1]); return { a, b, x: B.x + p[2] - (a * A.x - b * A.y), y: B.y + p[3] - (b * A.x + a * A.y) }; };
  const seen = new Int32Array(w * h); let round = 0;
  const iou = p => { round++; const t = make(p); let I = 0, n = 0; for (const q of old) fill(move(q, t), w, h, i => { if (seen[i] !== round) { seen[i] = round; n++; if (live[i]) I++; } }); return n + B.n - I ? I / (n + B.n - I) : 0; };
  // Start from the outline on the screen and from the centres of the teeth; keep the better end
  const g = place(gp.w, gp.h, w, h), starts = [[Math.log(g.s), 0, g.s * A.x + g.x - B.x, g.s * A.y + g.y - B.y], [0.5 * Math.log(B.n / A.n), 0, 0, 0]];
  let best = null;
  for (const p of starts) { const st = Math.sqrt(B.n) * 0.06, d = [0.06, 0.08, st, st]; let v = iou(p);
    for (let r = 0; r < 7; r++) { for (let m = true, c = 0; m && c < 12; c++) { m = false; for (let k = 0; k < 4; k++) for (const s of [1, -1]) { const o = p[k]; p[k] = o + s * d[k]; const q = iou(p); if (q > v) { v = q; m = true; } else p[k] = o; } } for (let k = 0; k < 4; k++) d[k] /= 2; }
    if (!best || v > best.iou) best = { iou: v, t: make(p) }; }
  return { ...best, long };
}

/** Change between two visits. Returns { json, map: {w, h, c} } where c is 1 new, 2 still there, 3 no longer seen. */
export function compare(prev, cur) {
  const f = fit(prev, cur); if (!f) return null;
  const L = 640, up = L / f.long, gp = grid(prev, L), gc = grid(cur, L), { w, h } = gc, t = { a: f.t.a, b: f.t.b, x: f.t.x * up, y: f.t.y * up };
  // Which tooth is which: best overlap first
  const lab = new Int16Array(w * h), area = [0]; cur.teeth.forEach((q, k) => { area[k + 1] = 0; fill(at(q.outline, gc), w, h, i => { if (!lab[i]) { lab[i] = k + 1; area[k + 1]++; } }); });
  const pairs = []; prev.teeth.forEach((q, i) => { const hit = new Int32Array(cur.teeth.length + 1); let n = 0; fill(move(at(q.outline, gp), t), w, h, c => { n++; hit[lab[c]]++; }); for (let k = 1; k < hit.length; k++) if (hit[k]) pairs.push([hit[k] / (n + area[k] - hit[k]), i, k - 1]); });
  pairs.sort((a, b) => b[0] - a[0]); const m = new Map(), used = new Set(); for (const [v, i, k] of pairs) if (v >= 0.3 && !m.has(i) && !used.has(k)) { m.set(i, k); used.add(k); }
  // A tooth that is cut off in one photo has another size there, so its percentage cannot be compared
  const shoe = p => Math.abs(p.reduce((s, [x, y], i) => { const [X, Y] = p[(i + 1) % p.length]; return s + x * Y - X * y; }, 0)) / 2, size = {};
  for (const [i, k] of m) size[k] = shoe(at(cur.teeth[k].outline, gc)) / shoe(move(at(prev.teeth[i].outline, gp), t));
  const top = q => q.sites.length ? q.sites.reduce((a, s) => s.stage_number > a.stage_number ? s : a).stage : 'none';
  const teeth = [...m].map(([i, k]) => { const a = prev.teeth[i], b = cur.teeth[k], d = +(b.area_percent - a.area_percent).toFixed(1);
    return { now: b.tooth, before: a.tooth, before_percent: a.area_percent, now_percent: b.area_percent, change_points: d, before_sites: a.sites.length, now_sites: b.sites.length, before_stage: top(a), now_stage: top(b),
      result: f.iou < MIN_OVERLAP || !(size[k] > 0.75 && size[k] < 1.33) ? 'cannot compare' : d > LIMIT_POINTS ? 'more' : d < -LIMIT_POINTS ? 'less' : !a.sites.length && b.sites.length ? 'new small area' : 'no clear change' }; }).sort((a, b) => +a.now.slice(1) - +b.now.slice(1));
  // Areas: only where both photos show the place
  const A = new Uint8Array(w * h), B = new Uint8Array(w * h), V = new Uint8Array(w * h), c = new Uint8Array(w * h), n = [0, 0, 0, 0];
  fill(move([[0, 0], [gp.w, 0], [gp.w, gp.h], [0, gp.h]], t), w, h, i => V[i] = 1);
  for (const q of prev.teeth) for (const s of q.sites) fill(move(at(s.outline, gp), t), w, h, i => A[i] = 1);
  for (const q of cur.teeth) for (const s of q.sites) fill(at(s.outline, gc), w, h, i => B[i] = 1);
  for (let i = 0; i < c.length; i++) if (V[i] && (A[i] || B[i])) n[c[i] = A[i] && B[i] ? 2 : B[i] ? 1 : 3]++;
  const all = n[1] + n[2] + n[3];
  return { map: { w, h, c }, json: { from_visit: prev.visit, to_visit: cur.visit, tooth_overlap: +f.iou.toFixed(3), reliable: f.iou >= GOOD_OVERLAP, limit_points: LIMIT_POINTS,
    alignment: { scale: +Math.hypot(f.t.a, f.t.b).toFixed(4), roll_degrees: +(Math.atan2(f.t.b, f.t.a) * 180 / Math.PI).toFixed(2) }, teeth,
    not_matched: { before: prev.teeth.filter((_, i) => !m.has(i)).map(q => q.tooth), now: cur.teeth.filter((_, k) => !used.has(k)).map(q => q.tooth) },
    lesion_area_share: all ? { new: +(n[1] / all).toFixed(3), still_there: +(n[2] / all).toFixed(3), no_longer_seen: +(n[3] / all).toFixed(3) } : null } };
}

/** Live guidance: compares the moving picture with the earlier photo by brightness of teeth and edges (no AI). */
export class Guide {
  constructor(img, visit) { this.img = img; this.v = visit; }
  static features(src, w, h, draw) { const g = (Guide.cv ||= new OffscreenCanvas(1, 1)); g.width = w; g.height = h; const c = g.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#000'; c.fillRect(0, 0, w, h); draw(c, src);
    const d = c.getImageData(0, 0, w, h).data, t = new Float32Array(w * h), e = new Float32Array(w * h);
    for (let i = 0; i < t.length; i++) { const a = Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), b = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); t[i] = a ? b * b / a : 0; } // bright and not red
    const s = blur(t, w, h, 2); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; e[i] = Math.hypot(s[i + 1] - s[i - 1], s[i + w] - s[i - w]); }
    return [blur(t, w, h, 3), blur(e, w, h, 2)]; }
  setup(fw, fh) { const k = 160 / Math.max(fw, fh), w = this.w = Math.round(fw * k), h = this.h = Math.round(fh * k); this.key = fw + 'x' + fh;
    const p = place(this.img.width, this.img.height, w, h), W = this.img.width * p.s, H = this.img.height * p.s, polys = this.v.teeth.map(t => t.outline.map(([x, y]) => [x * W + p.x, y * H + p.y]));
    let x0 = w, x1 = 0, y0 = h, y1 = 0; for (const q of polys) for (const [x, y] of q) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; this.size = Math.max(x1 - x0, y1 - y0);
    this.refs = [1, 0.8, 0.9, 1.12, 1.25].map(s => { const f = Guide.features(this.img, w, h, (c, i) => { c.setTransform(s, 0, 0, s, cx - s * cx, cy - s * cy); c.drawImage(i, p.x, p.y, W, H); c.resetTransform(); });
      const m = new Uint8Array(w * h); for (const q of polys) fill(q.map(([x, y]) => [cx + s * (x - cx), cy + s * (y - cy)]), w, h, i => m[i] = 1);
      const wide = blur(Float32Array.from(m), w, h, 5), ix = []; for (let i = 0; i < m.length; i++) if (wide[i] > 0.02) ix.push(i); return { s, f, ix }; }); }
  /** src: video or picture of fw x fh. Returns { score 0..1, hint }. */
  score(src, fw, fh) {
    if (this.key !== fw + 'x' + fh) this.setup(fw, fh);
    const { w, h } = this, L = Guide.features(src, w, h, (c, s) => c.drawImage(s, 0, 0, w, h));
    const ncc = (r, dx, dy, step) => { let out = 0; for (let k = 0; k < 2; k++) { const a = r.f[k], b = L[k]; let n = 0, A = 0, B = 0, AA = 0, BB = 0, AB = 0;
      for (let j = 0; j < r.ix.length; j += step) { const i = r.ix[j], x = i % w + dx, y = ((i / w) | 0) + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue; const p = a[i], q = b[y * w + x]; n++; A += p; B += q; AA += p * p; BB += q * q; AB += p * q; }
      const v = (AA - A * A / n) * (BB - B * B / n); if (n > r.ix.length / step / 2 && v > 0) out += (AB - A * B / n) / Math.sqrt(v); } return out / 2; };
    const now = ncc(this.refs[0], 0, 0, 1), st = Math.max(2, Math.round(this.size / 16)); let best = { v: ncc(this.refs[0], 0, 0, 5) + 0.02, x: 0, y: 0, s: 1 };
    for (const r of this.refs) for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const v = ncc(r, x * st, y * st, 5); if (v > best.v) best = { v, x, y, s: r.s }; }
    const hint = best.v < 0.35 ? 'Point the camera at the same teeth' : best.s < 0.85 ? 'Move closer' : best.s > 1.15 ? 'Move back' :
      Math.abs(best.x) > Math.abs(best.y) ? (best.x > 0 ? 'Move right →' : '← Move left') : best.y ? (best.y > 0 ? 'Move down ↓' : 'Move up ↑') : best.s < 1 ? 'A little closer' : best.s > 1 ? 'A little back' : '';
    return { score: Math.max(0, now), hint };
  }
}
function blur(a, w, h, r) { const t = new Float32Array(a.length), o = new Float32Array(a.length), n = 2 * r + 1; // box blur, two passes
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[y * w + x] = s / n; s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return o; }
