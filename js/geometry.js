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
/** The frame: the smallest upright rectangle around all teeth of a visit, 0..1 of the photo. It is saved with the visit; older files get it from their tooth lines. */
export function frameOf(v) { const f = v.frame; if (f && [f.x0, f.y0, f.x1, f.y1].every(Number.isFinite) && f.x1 > f.x0 && f.y1 > f.y0) return f; let x0 = 1, y0 = 1, x1 = 0, y1 = 0; for (const t of v.teeth) for (const [x, y] of t.outline) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null; }
export const corners = f => f ? [[f.x0, f.y0], [f.x1, f.y0], [f.x1, f.y1], [f.x0, f.y1]] : [];
// A position is a 3 x 3 table of 9 numbers (the last is 1). It can shift, resize, roll, stretch and tilt.
export const apply = (T, x, y) => { const w = T[6] * x + T[7] * y + 1; return [(T[0] * x + T[1] * y + T[2]) / w, (T[3] * x + T[4] * y + T[5]) / w]; };
export const mul = (A, B) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(A[3 * r] * B[c] + A[3 * r + 1] * B[3 + c] + A[3 * r + 2] * B[6 + c]); return o.map(v => v / o[8]); };
export const inverse = ([a, b, c, d, e, f, g, h, i]) => { const o = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d]; return o.map(v => v / o[8]); };
const scale = k => [k, 0, 0, 0, k, 0, 0, 0, 1], move = (poly, t) => poly.map(([x, y]) => apply(t, x, y));
/** Where the earlier photo is drawn in a frame of w x h (whole photo visible, centred). */
export const place = (W, H, w, h) => { const s = Math.min(w / W, h / H); return { s, x: (w - W * s) / 2, y: (h - H * s) / 2 }; };

/** Shift + scale + roll that lays the earlier teeth best over the new ones. */
function fit(prev, cur, long = 240) {
  const gp = grid(prev, long), gc = grid(cur, long), { w, h } = gc, live = new Uint8Array(w * h);
  for (const t of cur.teeth) fill(at(t.outline, gc), w, h, i => live[i] = 1);
  const old = prev.teeth.map(t => at(t.outline, gp)), om = new Uint8Array(gp.w * gp.h); for (const p of old) fill(p, gp.w, gp.h, i => om[i] = 1);
  const centre = (m, W) => { let n = 0, x = 0, y = 0; m.forEach((v, i) => { if (v) { n++; x += i % W + 0.5; y += ((i / W) | 0) + 0.5; } }); return { n, x: x / n, y: y / n }; };
  const A = centre(om, gp.w), B = centre(live, w); if (!A.n || !B.n) return null;
  const make = p => { const s = Math.exp(p[0]), a = s * Math.cos(p[1]), b = s * Math.sin(p[1]); return [a, -b, B.x + p[2] - (a * A.x - b * A.y), b, a, B.y + p[3] - (b * A.x + a * A.y), 0, 0, 1]; };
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

// ---- the overlay of the earlier visit: red = diseased, blue = its healthy neighbour, green = other healthy teeth ----
export const ROLE = { sick: ['Diseased tooth', '#ff3b30'], next: ['Neighbour of a diseased tooth', '#2f8cff'], ok: ['Healthy tooth', '#34c759'] };
/** Next tooth on the left and on the right in the photo, along the arch (same rule as the phone app); -1 = none. */
function neighbours(P, i) {
  const c = P.map(p => { let a = 0, x = 0, y = 0; p.forEach(([X, Y], k) => { const [U, V] = p[(k + 1) % p.length], d = X * V - U * Y; a += d; x += (X + U) * d; y += (Y + V) * d; }); return { x: x / (3 * a), y: y / (3 * a), s: Math.sqrt(Math.abs(a / 2)) }; });
  const mx = c.reduce((s, q) => s + q.x, 0) / c.length, my = c.reduce((s, q) => s + q.y, 0) / c.length; let xx = 0, yy = 0, xy = 0; for (const q of c) { xx += (q.x - mx) ** 2; yy += (q.y - my) ** 2; xy += (q.x - mx) * (q.y - my); }
  const g = 0.5 * Math.atan2(2 * xy, xx - yy); let ax = Math.cos(g), ay = Math.sin(g); if (ax < -1e-6 || (Math.abs(ax) <= 1e-6 && ay < 0)) { ax = -ax; ay = -ay; }
  const edge = (p, q) => { let m = Infinity; for (const [x, y] of p) for (let k = 0; k < q.length; k++) { const [a, b] = q[k], [e, f] = q[(k + 1) % q.length], u = e - a, v = f - b, l = u * u + v * v, t = l ? Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / l)) : 0; m = Math.min(m, Math.hypot(x - a - t * u, y - b - t * v)); } return m; };
  const me = c[i], near = []; for (let k = 0; k < P.length; k++) { if (k === i) continue; if (Math.hypot(c[k].x - me.x, c[k].y - me.y) > 4 * me.s + 2 * c[k].s) continue; const d = Math.min(edge(P[i], P[k]), edge(P[k], P[i])); if (d > 0.6 * me.s) continue;
    const dx = c[k].x - me.x, dy = c[k].y - me.y, h = Math.hypot(dx, dy) || 1e-3; near.push({ k, dx, dy, h, gap: d / me.s, across: 1 - Math.abs(dx * ax + dy * ay) / h }); }
  if (!near.length) return [-1, -1]; const side = q => q.dx * ax + q.dy * ay; let best = null, cost = Infinity;
  for (const p of near) for (const q of near) if (p.k < q.k) { const cs = (p.dx * q.dx + p.dy * q.dy) / (p.h * q.h), v = p.gap + q.gap + 1 + cs; if (cs < -0.34 && v < cost) { cost = v; best = side(p) < side(q) ? [p.k, q.k] : [q.k, p.k]; } }
  if (best) return best; const o = near.reduce((a, b) => a.gap + a.across < b.gap + b.across ? a : b); return side(o) < 0 ? [o.k, -1] : [-1, o.k];
}
/** Role of every tooth. A diseased tooth takes one neighbour: a diseased one if there is one (it is already red), else the healthy one on the right, else on the left. */
export function roles(v) {
  const g = grid(v, 640), P = v.teeth.map(t => at(t.outline, g)), out = v.teeth.map(t => t.sites.length ? 'sick' : 'ok');
  v.teeth.forEach((t, i) => { if (!t.sites.length) return; const [l, r] = neighbours(P, i); if ([l, r].some(k => k >= 0 && v.teeth[k].sites.length)) return; const k = r >= 0 ? r : l; if (k >= 0) out[k] = 'next'; });
  return out;
}

/** Measures and finds a position T (earlier photo pixel -> new photo pixel, 3 x 3 table). */
export class Fitter {
  constructor(prev, cur, long = 240) { this.prev = prev; this.cur = cur; const gp = this.gp = grid(prev, long), gc = this.gc = grid(cur, long); this.old = prev.teeth.map(t => at(t.outline, gp));
    this.lab = new Uint8Array(gc.w * gc.h); this.area = new Int32Array(cur.teeth.length + 1); cur.teeth.forEach((t, k) => fill(at(t.outline, gc), gc.w, gc.h, i => { if (!this.lab[i]) { this.lab[i] = k + 1; this.area[k + 1]++; } })); }
  /** Alignment = shared area / joined area of the earlier teeth and the new teeth under them. Teeth that are outside the new photo do not count in "all", but they do in "search", so that the search cannot win by pushing teeth out. */
  measure(T) { const t = mul(scale(this.gc.k), mul(T, scale(1 / this.gp.k))), { w, h } = this.gc, { w: W, h: H } = this.gp, area = new Int32Array(this.area.length); let I = 0, U = 0, out = 0;
    fill(move([[0, 0], [W, 0], [W, H], [0, H]], t), w, h, i => { area[this.lab[i]]++; });
    const teeth = this.old.map((o, i) => { const p = move(o, t), hit = new Int32Array(area.length), whole = shoe(p); let n = 0, best = 0, v = 0; fill(p, w, h, i => { n++; hit[this.lab[i]]++; }); if (n < 0.4 * whole || !n) { out += whole; return { tooth: this.prev.teeth[i].tooth, overlap: null, k: 0 }; }
      for (let k = 1; k < hit.length; k++) { const q = hit[k] / (n + area[k] - hit[k]); if (hit[k] && q > v) { v = q; best = k; } } I += best ? hit[best] : 0; U += best ? n + area[best] - hit[best] : n; return { tooth: this.prev.teeth[i].tooth, overlap: Math.min(1, v), k: best }; });
    const search = U + out ? Math.min(1, I / (U + out)) : 0; return { all: U > out ? Math.min(1, I / U) : search, search, teeth }; }
  /** Best position found by the computer: first shift, size and roll; then a little tilt and stretch, because the camera is never held exactly the same way twice. */
  auto() { const f = fit(this.prev, this.cur), kp = this.gp.k, kc = this.gc.k; if (!f) return null; let T = mul(scale(1 / kc), mul(f.t, scale(kp)));
    const c = this.centre(), size = Math.sqrt(this.old.reduce((s, p) => s + shoe(p), 0)) / kp * Math.sqrt(Math.abs(T[0] * T[4] - T[1] * T[3])), d = [0.03, 0.03, size * 0.03, size * 0.03]; let v = this.measure(T).search;
    for (let r = 0; r < 6; r++) { for (let m = true, n = 0; m && n < 10; n++) { m = false; for (let k = 0; k < 4; k++) for (const s of [1, -1]) { const q = change(T, c, k === 0 ? Math.exp(s * d[0]) : 1, k === 1 ? s * d[1] : 0, k === 2 ? s * d[2] : 0, k === 3 ? s * d[3] : 0), z = this.measure(q).search; if (z > v) { v = z; T = q; m = true; } } } for (let k = 0; k < 4; k++) d[k] /= 2; }
    return this.tilt(T); }
  tilt(T0) { const got = this.measure(T0), pairs = got.teeth.map((q, i) => [q, i]).filter(([q]) => q.overlap > 0.3); if (pairs.length < 5) return T0; // too few teeth to know the tilt
    const mid = p => p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]), c = apply(T0, ...Object.values(this.centre())), L = Math.sqrt(this.old.reduce((s, p) => s + shoe(p), 0)) / this.gp.k * Math.sqrt(Math.abs(T0[0] * T0[4] - T0[1] * T0[3])), In = [1 / L, 0, -c[0] / L, 0, 1 / L, -c[1] / L, 0, 0, 1], Out = [L, 0, c[0], 0, L, c[1], 0, 0, 1];
    const make = u => mul(Out, mul([1 + u[0], u[1], u[2], u[3], 1 + u[4], u[5], u[6], u[7], 1], mul(In, T0)));
    const worth = u => { const a = 1 + u[0], b = u[1], e = u[3], g = 1 + u[4], S = a * a + b * b + e * e + g * g, D = a * g - b * e; if (D <= 0) return -1; const st = Math.log((S + Math.sqrt(Math.max(0, S * S - 4 * D * D))) / (2 * D)), p = Math.hypot(u[6], u[7]); return st > 0.5 || p > 0.3 ? -1 : this.measure(make(u)).search - 0.08 * st * st - 0.15 * p * p; };
    // Start 1: no tilt. Start 2: the stretch that brings the middles of the matched teeth together
    const A = pairs.map(([, i]) => apply(mul(In, T0), ...mid(this.prev.teeth[i].outline.map(([x, y]) => [x * this.prev.W, y * this.prev.H])))), B = pairs.map(([q]) => mid(this.cur.teeth[q.k - 1].outline.map(([x, y]) => [(x * this.cur.W - c[0]) / L, (y * this.cur.H - c[1]) / L])));
    const solve = r => { const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; A.forEach(([x, y], i) => [x, y, 1].forEach((p, j) => { [x, y, 1].forEach((q, k) => M[j][k] += p * q); M[j][3] += p * B[i][r]; })); for (let i = 0; i < 3; i++) { let p = i; for (let k = i; k < 3; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; [M[i], M[p]] = [M[p], M[i]]; if (Math.abs(M[i][i]) < 1e-9) return null; for (let k = 0; k < 3; k++) if (k !== i) { const f = M[k][i] / M[i][i]; for (let q = i; q < 4; q++) M[k][q] -= f * M[i][q]; } } return M.map((m, i) => m[3] / m[i]); };
    const X = solve(0), Y = solve(1), starts = [[0, 0, 0, 0, 0, 0, 0, 0]]; if (X && Y) starts.push([X[0] - 1, X[1], X[2], Y[0], Y[1] - 1, Y[2], 0, 0]);
    let best = { v: worth(starts[0]), u: starts[0] }; for (const s of starts) { const u = [...s]; let v = worth(u); if (v < 0) continue; const d = [0.03, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03];
      for (let r = 0; r < 5; r++) { for (let m = true, n = 0; m && n < 12; n++) { m = false; for (let k = 0; k < 8; k++) for (const g of [1, -1]) { const o = u[k]; u[k] = o + g * d[k]; const z = worth(u); if (z > v) { v = z; m = true; } else u[k] = o; } } for (let k = 0; k < 8; k++) d[k] /= 2; } if (v > best.v) best = { v, u: [...u] }; }
    return make(best.u); }
  centre() { let x = 0, y = 0, n = 0; for (const p of this.old) { const a = shoe(p); for (const q of p) { x += q[0] * a / p.length; y += q[1] * a / p.length; } n += a; } return { x: x / n / this.gp.k, y: y / n / this.gp.k }; }
}
/** T made larger (s), turned (r, radians) around the earlier point c, and moved (dx, dy). */
export function change(T, c, s, r, dx, dy) { const [X, Y] = apply(T, c.x, c.y), a = s * Math.cos(r), b = s * Math.sin(r); return mul([a, -b, X + dx - (a * X - b * Y), b, a, Y + dy - (b * X + a * Y), 0, 0, 1], T); }
const shoe = p => Math.abs(p.reduce((s, [x, y], i) => { const [X, Y] = p[(i + 1) % p.length]; return s + x * Y - X * y; }, 0)) / 2;

/** Change between two visits. Returns { json, map: {w, h, c} } where c is 1 new, 2 still there, 3 no longer seen.
    T = position of the earlier photo on the new one, fitter = Fitter of these two visits. */
export function compare(prev, cur, T, fitter) {
  const got = fitter.measure(T), f = { iou: got.all }, L = 640, gp = grid(prev, L), gc = grid(cur, L), { w, h } = gc, t = mul(scale(gc.k), mul(T, scale(1 / gp.k)));
  // Which tooth is which: best overlap first
  const lab = new Int16Array(w * h), area = [0]; cur.teeth.forEach((q, k) => { area[k + 1] = 0; fill(at(q.outline, gc), w, h, i => { if (!lab[i]) { lab[i] = k + 1; area[k + 1]++; } }); });
  const pairs = []; prev.teeth.forEach((q, i) => { const hit = new Int32Array(cur.teeth.length + 1); let n = 0; fill(move(at(q.outline, gp), t), w, h, c => { n++; hit[lab[c]]++; }); for (let k = 1; k < hit.length; k++) if (hit[k]) pairs.push([hit[k] / (n + area[k] - hit[k]), i, k - 1]); });
  pairs.sort((a, b) => b[0] - a[0]); const m = new Map(), used = new Set(); for (const [v, i, k] of pairs) if (v >= 0.3 && !m.has(i) && !used.has(k)) { m.set(i, k); used.add(k); }
  // A tooth that is cut off in one photo has another size there, so its percentage cannot be compared
  const size = {};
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
  // The frame of the earlier visit is carried to its place on the new photo. Caries area inside it, before and now, only where both photos show the place
  const F = frameOf(prev), fr = [0, 0, 0]; if (F) fill(move(at(corners(F), gp), t), w, h, i => { if (V[i]) { fr[0]++; if (A[i]) fr[1]++; if (B[i]) fr[2]++; } });
  const all = n[1] + n[2] + n[3], pct = x => +x.toFixed(1), sum = (list, q) => list.reduce((s, t) => s + q(t), 0), M = [...m].filter(([i, k]) => size[k] > 0.75 && size[k] < 1.33), P = M.map(([i]) => prev.teeth[i]), C = M.map(([, k]) => cur.teeth[k]), share = l => l.length ? pct(100 * sum(l, t => t.lesion_px) / sum(l, t => t.tooth_px)) : 0;
  const same = { teeth: M.length, before_sites: sum(P, t => t.sites.length), now_sites: sum(C, t => t.sites.length), before_percent: share(P), now_percent: share(C) };
  return { map: { w, h, c }, json: { from_visit: prev.visit, to_visit: cur.visit, tooth_overlap: +f.iou.toFixed(3), reliable: f.iou >= GOOD_OVERLAP, limit_points: LIMIT_POINTS, same_teeth: same,
    frame: fr[0] ? { of_visit: prev.visit, before_percent: +(100 * fr[1] / fr[0]).toFixed(2), now_percent: +(100 * fr[2] / fr[0]).toFixed(2), corners: corners(F).map(([x, y]) => { const [X, Y] = apply(T, x * prev.W, y * prev.H); return [+(X / cur.W).toFixed(4), +(Y / cur.H).toFixed(4)]; }) } : null,
    fitted_teeth: got.teeth.map(q => ({ tooth: q.tooth, overlap: q.overlap == null ? null : +q.overlap.toFixed(3) })), alignment: { percent: pct(100 * f.iou), scale: +Math.sqrt(Math.abs(T[0] * T[4] - T[1] * T[3])).toFixed(4), roll_degrees: +(Math.atan2(T[3], T[0]) * 180 / Math.PI).toFixed(2), shift_px: [Math.round(T[2]), Math.round(T[5])], matrix: T.map(v => +v.toPrecision(7)) }, teeth,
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
