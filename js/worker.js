// Runs once per photo: teeth (YOLO26n-seg) -> black background -> caries + stage (U-Net MobileNetV3-Small) + Grad-CAM.
importScripts('../vendor/ort.min.js');
const N = 640, M = N * N, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
const MIN_TOOTH = 133, MIN_SITE = 10; // px on the 640 grid = 400 and 30 px on the phone app's 960 x 1280 photo
ort.env.wasm.wasmPaths = new URL('../vendor/', location.href).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
let models;
const load = () => models ||= Promise.all(['yolo_teeth', 'lesion_cam'].map(n => ort.InferenceSession.create(new URL(`../models/${n}.onnx`, location.href).href, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })));
load().then(() => postMessage({ ready: true }), e => { models = null; postMessage({ ready: false, error: String(e) }); });
onmessage = async e => {
  try { if (e.data.stage === 'teeth') { last = await findTeeth(e.data.image); return postMessage({ id: e.data.id, r: last.show }); }
    const r = await caries(last, e.data.thr); postMessage({ id: e.data.id, r }, [r.cam.buffer]); }
  catch (x) { console.error(x); postMessage({ id: e.data.id, error: String(x?.message || x) }); }
};

let last; // the photo of the teeth step, for the caries step
const canvasPixels = draw => { const g = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; draw(g); return g.getImageData(0, 0, N, N).data; };
async function findTeeth(img) {
  const [yolo] = await load(), W = img.width, H = img.height, t0 = performance.now();
  // 1. Teeth, on the photo fitted into 640 x 640
  const r = Math.min(N / H, N / W), nw = Math.round(W * r), nh = Math.round(H * r), top = Math.round((N - nh) / 2 - 0.1), left = Math.round((N - nw) / 2 - 0.1);
  const d1 = canvasPixels(g => { g.fillStyle = 'rgb(114,114,114)'; g.fillRect(0, 0, N, N); g.drawImage(img, left, top, nw, nh); }), x1 = new Float32Array(3 * M);
  for (let i = 0; i < M; i++) for (let c = 0; c < 3; c++) x1[c * M + i] = d1[i * 4 + c] / 255;
  const yo = await yolo.run({ [yolo.inputNames[0]]: new ort.Tensor('float32', x1, [1, 3, N, N]) });
  const o = yo[yolo.outputNames[0]].data, pr = yo[yolo.outputNames[1]].data, A = yo[yolo.outputNames[0]].dims[2];
  let det = []; for (let a = 0; a < A; a++) { const s = o[4 * A + a]; if (s >= 0.25) { const cx = o[a], cy = o[A + a], w = o[2 * A + a], h = o[3 * A + a]; det.push({ s, a, b: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2] }); } }
  det.sort((p, q) => q.s - p.s);
  const iou = (p, q) => { const I = Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0])) * Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1])); return I / ((p[2] - p[0]) * (p[3] - p[1]) + (q[2] - q[0]) * (q[3] - q[1]) - I + 1e-9); };
  const keep = []; for (const d of det) { if (keep.every(k => iou(k.b, d.b) < 0.7)) keep.push(d); if (keep.length >= 60) break; }
  // Tooth number of every pixel, on the photo stretched to 640 x 640 (the caries model's input)
  const tid = new Int16Array(M).fill(-1), P = 160, PP = P * P, sx = W / N * r, sy = H / N * r;
  keep.forEach((d, k) => {
    const m = new Float32Array(PP); for (let c = 0; c < 32; c++) { const f = o[(5 + c) * A + d.a], q = c * PP; for (let i = 0; i < PP; i++) m[i] += f * pr[q + i]; }
    for (let i = 0; i < PP; i++) m[i] = 1 / (1 + Math.exp(-m[i]));
    const [bx0, by0, bx1, by1] = d.b;
    for (let v = Math.max(0, Math.floor((by0 - top) / sy) - 1); v < Math.min(N, (by1 - top) / sy + 1); v++) { const ly = (v + 0.5) * sy + top; if (ly < by0 || ly >= by1) continue;
      for (let u = Math.max(0, Math.floor((bx0 - left) / sx) - 1); u < Math.min(N, (bx1 - left) / sx + 1); u++) { const lx = (u + 0.5) * sx + left; if (lx < bx0 || lx >= bx1 || tid[v * N + u] >= 0) continue;
        if (bilin(m, P, lx / 4 - 0.5, ly / 4 - 0.5) > 0.5) tid[v * N + u] = k; } }
  });
  const teeth = [];
  keep.forEach((d, k) => {
    const parts = blobs(i => tid[i] === k), area = parts.reduce((s, p) => s + p.length, 0); if (area < MIN_TOOTH) return;
    const main = parts.reduce((a, b) => b.length > a.length ? b : a); let cx = 0, cy = 0; for (const i of main) { cx += i % N; cy += (i / N) | 0; }
    teeth.push({ k, conf: d.s, px: area, cx: cx / main.length / N, cy: cy / main.length / N, outline: outline(main), sites: [] });
  });
  const ms = Math.round(performance.now() - t0); return { img, tid, W, H, ms, show: { W, H, teeth, ms } };
}
async function caries({ img, tid, W, H, ms, show }, thr) {
  // 2. Caries, stage and Grad-CAM, on the teeth only
  const [, net] = await load(), t0 = performance.now(), d2 = canvasPixels(g => g.drawImage(img, 0, 0, N, N)), x2 = new Float32Array(3 * M), te = new Float32Array(M);
  for (let i = 0; i < M; i++) { const t = tid[i] >= 0; te[i] = t ? 1 : 0; for (let c = 0; c < 3; c++) x2[c * M + i] = ((t ? d2[i * 4 + c] : 0) / 255 - MEAN[c]) / STD[c]; }
  const u = await net.run({ input: new ort.Tensor('float32', x2, [1, 3, N, N]), teeth: new ort.Tensor('float32', te, [1, 1, N, N]), thr: new ort.Tensor('float32', [thr], []) });
  const pl = u.p_lesion.data, ps = u.p_stage.data;
  // 3. Every tooth and its caries sites; one stage per site (highest mean probability)
  const teeth = show.teeth.map(t => { const k = t.k;
    const sites = blobs(i => tid[i] === k && pl[i] >= thr).filter(p => p.length >= MIN_SITE).map(p => {
      const s = [0, 0, 0]; let lp = 0; for (const i of p) { lp += pl[i]; for (let c = 0; c < 3; c++) s[c] += ps[c * M + i]; }
      const q = s.map(v => v / p.length), g = q.indexOf(Math.max(...q)); return { stage: g + 1, prob: q, conf: lp / p.length, px: p.length, outline: outline(p) };
    }).sort((a, b) => b.px - a.px);
    return { ...t, sites };
  });
  const cam = Float32Array.from(u.cam.data), mx = cam.reduce((a, b) => Math.max(a, b), 0) || 1; for (let i = 0; i < cam.length; i++) cam[i] /= mx;
  return { W, H, thr, teeth, cam, camSize: u.cam.dims[3], camOnSites: u.n_lesion.data[0] > 0, ms: ms + Math.round(performance.now() - t0) };
}
function bilin(m, S, x, y) { x = Math.max(0, Math.min(S - 1, x)); y = Math.max(0, Math.min(S - 1, y)); const a = x | 0, b = y | 0, c = Math.min(S - 1, a + 1), d = Math.min(S - 1, b + 1), f = x - a, g = y - b;
  return (m[b * S + a] * (1 - f) + m[b * S + c] * f) * (1 - g) + (m[d * S + a] * (1 - f) + m[d * S + c] * f) * g; }
function blobs(on) { const seen = new Uint8Array(M), out = [];
  for (let i = 0; i < M; i++) { if (seen[i] || !on(i)) continue; const p = [i]; seen[i] = 1;
    for (let q = 0; q < p.length; q++) { const x = p[q] % N, y = (p[q] / N) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const j = Y * N + X; if (!seen[j] && on(j)) { seen[j] = 1; p.push(j); } } }
    out.push(p); }
  return out; }
// Outer edge along the pixel borders, so the drawn line encloses exactly the found pixels; 0..1 of the photo
function outline(p) {
  const S = new Set(p), has = (x, y) => x >= 0 && y >= 0 && x < N && y < N && S.has(y * N + x), s = p.reduce((a, b) => Math.min(a, b));
  let x = s % N, y = (s / N) | 0, d = 0; const x0 = x, y0 = y, pts = []; const D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  // walk corners with the region on the right-hand side (d: 0 right, 1 down, 2 left, 3 up)
  const right = () => d === 0 ? has(x, y) : d === 1 ? has(x - 1, y) : d === 2 ? has(x - 1, y - 1) : has(x, y - 1);
  const ahead = () => d === 0 ? has(x, y - 1) : d === 1 ? has(x, y) : d === 2 ? has(x - 1, y) : has(x - 1, y - 1);
  let k = 0; do { pts.push([x, y]); x += D[d][0]; y += D[d][1]; if (ahead()) d = (d + 3) % 4; else if (!right()) d = (d + 1) % 4; } while ((x !== x0 || y !== y0) && k++ < 20000);
  return simplify(pts, 0.75).map(([a, b]) => [+(a / N).toFixed(5), +(b / N).toFixed(5)]);
}
function simplify(p, e) { if (p.length < 5) return p; const h = p.length >> 1, k = new Uint8Array(p.length); k[0] = k[h] = k[p.length - 1] = 1; const st = [[0, h], [h, p.length - 1]];
  while (st.length) { const [a, b] = st.pop(), [x1, y1] = p[a], [x2, y2] = p[b], L = Math.hypot(x2 - x1, y2 - y1) || 1; let m = 0, j = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((x2 - x1) * (y1 - p[i][1]) - (x1 - p[i][0]) * (y2 - y1)) / L; if (d > m) { m = d; j = i; } } if (m > e) { k[j] = 1; st.push([a, j], [j, b]); } }
  return p.filter((_, i) => k[i]); }
