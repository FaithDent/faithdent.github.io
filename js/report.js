// Pictures, text and ZIP of the report.
import { LIMIT_POINTS, MIN_OVERLAP, ROLE, apply, inverse, frameOf, corners } from './geometry.js?v=17';
import { makeXlsx, dataSheets } from './xlsx.js?v=17';
export const STAGES = ['Initial', 'Moderate', 'Advanced'], COLOR = { Initial: '#3cc83c', Moderate: '#ffa500', Advanced: '#e62828' };
export const FRAME = '#a97bff';
export const CHANGE = [null, ['New', '#eb4034'], ['Still there', '#f0b020'], ['No longer seen', '#38be78']];
const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
export const jpg = (c, q = 0.92) => new Promise(r => c.toBlob(r, 'image/jpeg', q));
const trace = (g, o, W, H) => { g.beginPath(); o.forEach(([x, y], i) => i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)); g.closePath(); };

/** Turns the worker's answer into the visit record that is saved in result.json. */
export function record(r, info) {
  const teeth = r.teeth.sort((a, b) => a.cx - b.cx).map((t, i) => { const px = t.sites.reduce((s, x) => s + x.px, 0);
    return { tooth: 'T' + (i + 1), detection_confidence: +t.conf.toFixed(3), tooth_px: t.px, lesion_px: px, area_percent: +(100 * px / t.px).toFixed(1), centre: [+t.cx.toFixed(4), +t.cy.toFixed(4)], outline: t.outline,
      sites: t.sites.map((s, k) => ({ site: `T${i + 1}-${k + 1}`, stage: STAGES[s.stage - 1], stage_number: s.stage, stage_probabilities: Object.fromEntries(STAGES.map((n, c) => [n, +s.prob[c].toFixed(3)])), lesion_confidence: +s.conf.toFixed(3), lesion_px: s.px, percent_of_tooth: +(100 * s.px / t.px).toFixed(1), outline: s.outline })) }; });
  const f = frameOf({ teeth }), frame = f && Object.fromEntries(Object.entries(f).map(([k, x]) => [k, +x.toFixed(4)])); // rectangle around the teeth
  const all = teeth.flatMap(t => t.sites), T = teeth.reduce((s, t) => s + t.tooth_px, 0), L = teeth.reduce((s, t) => s + t.lesion_px, 0);
  return { ...info, W: r.W, H: r.H, summary: { teeth: teeth.length, affected_teeth: teeth.filter(t => t.sites.length).length, sites: all.length, area_percent: T ? +(100 * L / T).toFixed(1) : 0,
      sites_by_stage: Object.fromEntries(STAGES.map(n => [n, all.filter(s => s.stage === n).length])), highest_stage: all.length ? STAGES[Math.max(...all.map(s => s.stage_number)) - 1] : 'none' },
    grad_cam: r.camKind === 'probability' ? null : { target: r.camOnSites ? 'caries score, summed over the pixels marked as caries' : 'caries score, summed over all tooth pixels (nothing was marked)', layer: 'decoder block 2 (80 x 80)', shown: 'on teeth only' },
    model: { teeth: 'YOLO26n-seg', caries_id: r.model?.id, caries: (r.model?.name || '') + ', ADA CCS stages', caries_threshold: r.thr, tooth_threshold: 0.25, grid: '640 x 640; px counts are on this grid', smallest_site_px: 10, time_ms: r.ms }, frame, teeth };
}

export function drawOriginal(img) { const c = canvas(img.width, img.height); c.getContext('2d').drawImage(img, 0, 0); return c; }
/** The rectangle around the teeth. q = its four corners on the canvas. */
export function drawFrame(g, q, u) { if (q.length < 4) return; g.save(); g.lineJoin = 'miter'; g.setLineDash([]); for (const [c, w] of [['rgba(0,0,0,.55)', 4.4], [FRAME, 2.4]]) { g.beginPath(); for (const [x, y] of q) g.lineTo(x, y); g.closePath(); g.strokeStyle = c; g.lineWidth = w * u; g.stroke(); } g.restore(); }
/** box = corners of the rectangle, 0..1 of this picture (default: the rectangle of this visit) */
export function drawContours(img, v, box = corners(frameOf(v))) {
  const c = drawOriginal(img), g = c.getContext('2d'), W = c.width, H = c.height, u = Math.max(W, H) / 1000; g.lineJoin = 'round'; drawFrame(g, box.map(([x, y]) => [x * W, y * H]), u);
  for (const t of v.teeth) { trace(g, t.outline, W, H); g.lineWidth = 1.6 * u; g.strokeStyle = 'rgba(0,214,240,.9)'; g.stroke(); }
  for (const t of v.teeth) for (const s of t.sites) { trace(g, s.outline, W, H); g.fillStyle = COLOR[s.stage] + '33'; g.fill(); g.lineWidth = 4.5 * u; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke(); g.lineWidth = 2.6 * u; g.strokeStyle = COLOR[s.stage]; g.stroke(); }
  g.font = `600 ${15 * u}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; const taken = [];
  for (const t of v.teeth) { const worst = t.sites.length && t.sites.reduce((a, s) => s.stage_number > a.stage_number ? s : a), s = t.tooth, w = g.measureText(s).width + 10 * u, h = 20 * u, x = Math.min(W - w / 2, Math.max(w / 2, t.centre[0] * W));
    let y = Math.min(...t.outline.map(p => p[1])) * H - h * 0.7; y = Math.max(h / 2, y); for (let k = 0; k < 6 && taken.some(b => Math.abs(b[0] - x) < w && Math.abs(b[1] - y) < h); k++) y += h; taken.push([x, y]);
    g.fillStyle = worst ? COLOR[worst.stage] : 'rgba(8,12,16,.65)'; g.fillRect(x - w / 2, y - h / 2, w, h); g.fillStyle = worst && worst.stage !== 'Advanced' ? '#111' : '#fff'; g.fillText(s, x, y + u); }
  return c; }
const jet = v => [1.5 - Math.abs(4 * v - 3), 1.5 - Math.abs(4 * v - 2), 1.5 - Math.abs(4 * v - 1)].map(x => 255 * Math.max(0, Math.min(1, x)));
export function drawCam(img, v, cam, S) {
  const c = drawOriginal(img), g = c.getContext('2d'), W = c.width, H = c.height, small = canvas(S, S), sg = small.getContext('2d'), id = sg.createImageData(S, S);
  cam.forEach((x, i) => { const [r, q, b] = jet(x); id.data.set([r, q, b, 255], i * 4); }); sg.putImageData(id, 0, 0);
  g.fillStyle = 'rgba(8,12,16,.45)'; g.fillRect(0, 0, W, H); g.save(); g.beginPath(); for (const t of v.teeth) t.outline.forEach(([x, y], i) => i ? g.lineTo(x * W, y * H) : (g.closePath(), g.moveTo(x * W, y * H))); g.clip();
  g.drawImage(img, 0, 0); g.globalAlpha = 0.55; g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, W, H); g.restore();
  const u = Math.max(W, H) / 1000, x = 14 * u, y = H - 30 * u, w = 180 * u; for (let i = 0; i < 60; i++) { const [r, q, b] = jet(i / 59); g.fillStyle = `rgb(${r | 0},${q | 0},${b | 0})`; g.fillRect(x + w * i / 60, y, w / 60 + 1, 12 * u); }
  g.fillStyle = '#fff'; g.font = `${14 * u}px system-ui, sans-serif`; g.textBaseline = 'alphabetic'; g.fillText('low', x, y - 5 * u); g.textAlign = 'right'; g.fillText('high', x + w, y - 5 * u); return c; }
/** Tooth outlines of the earlier visit, without the caries. P maps a point (0..1 of the earlier photo) to the canvas; u = line width. */
export function drawOverlay(g, v, rs, P, u) {
  g.lineJoin = 'round'; const path = o => { g.beginPath(); for (const [x, y] of o) g.lineTo(...P(x, y)); g.closePath(); };
  for (const want of ['ok', 'next', 'sick']) v.teeth.forEach((t, i) => { if (rs[i] !== want) return; const strong = want !== 'ok'; path(t.outline); g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = (strong ? 4.4 : 3) * u; g.stroke(); g.strokeStyle = ROLE[want][1]; g.lineWidth = (strong ? 2.4 : 1.4) * u; g.stroke(); });
}
export function drawFit(img, v, rs, T) { const c = drawOriginal(img), g = c.getContext('2d'), P = (x, y) => apply(T, x * v.W, y * v.H), u = Math.max(c.width, c.height) / 900; drawOverlay(g, v, rs, P, u); drawFrame(g, corners(frameOf(v)).map(q => P(...q)), u); return c; }
/** The earlier photo as the camera would see it from the place of the new photo (w x h). */
export function warp(img, T, w, h) {
  const a = drawOriginal(img), W = a.width, H = a.height, S = a.getContext('2d').getImageData(0, 0, W, H).data, c = canvas(w, h), g = c.getContext('2d'), out = g.createImageData(c.width, c.height), D = out.data, M = inverse(T);
  for (let y = 0, o = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, o += 4) { const q = M[6] * (x + 0.5) + M[7] * (y + 0.5) + 1, X = (M[0] * (x + 0.5) + M[1] * (y + 0.5) + M[2]) / q - 0.5, Y = (M[3] * (x + 0.5) + M[4] * (y + 0.5) + M[5]) / q - 0.5; D[o + 3] = 255;
    if (X < 0 || Y < 0 || X > W - 1 || Y > H - 1) { D[o] = D[o + 1] = D[o + 2] = 236; continue; } const u = X | 0, v = Y | 0, fx = X - u, fy = Y - v, i = (v * W + u) * 4, r = u + 1 < W ? 4 : 0, d = v + 1 < H ? W * 4 : 0;
    for (let k = 0; k < 3; k++) D[o + k] = (S[i + k] * (1 - fx) + S[i + r + k] * fx) * (1 - fy) + (S[i + d + k] * (1 - fx) + S[i + d + r + k] * fx) * fy; }
  g.putImageData(out, 0, 0); return c; }
/** The outlines of the earlier visit at their place on the new photo. Teeth outside the new photo are left out. */
export function mapVisit(v, T, w, h) { const m = o => o.map(([x, y]) => { const [a, b] = apply(T, x * v.W, y * v.H); return [a / w, b / h]; }); return { ...v, W: w, H: h, teeth: v.teeth.map(t => ({ ...t, centre: m([t.centre || t.outline[0]])[0], outline: m(t.outline), sites: t.sites.map(s => ({ ...s, outline: m(s.outline) })) })).filter(t => t.centre.every(x => x > 0 && x < 1)) }; }
/** The square around a tooth, the same for both visits. */
export function toothBox(list, W, H) { const p = list.filter(Boolean).flatMap(t => t.outline), L = Math.max(W, H), x = p.map(q => q[0]), y = p.map(q => q[1]), a = Math.min(...x), b = Math.max(...x), c = Math.min(...y), d = Math.max(...y); return { x: (a + b) / 2, y: (c + d) / 2, s: 1.25 * Math.max((b - a) * W, (d - c) * H) / L }; }
/** Close-up of one tooth. */
export function crop(c, box, size = 220) { const x = box.x * c.width, y = box.y * c.height, s = box.s * Math.max(c.width, c.height), o = canvas(size, size), g = o.getContext('2d'); g.fillStyle = '#ececec'; g.fillRect(0, 0, size, size); g.imageSmoothingQuality = 'high'; g.drawImage(c, x - s / 2, y - s / 2, s, s, 0, 0, size, size); return o; }
export function drawChange(img, map) {
  const c = drawOriginal(img), g = c.getContext('2d'), W = c.width, H = c.height, m = canvas(map.w, map.h), mg = m.getContext('2d'), id = mg.createImageData(map.w, map.h), rgb = CHANGE.map(x => x && [1, 3, 5].map(i => parseInt(x[1].slice(i, i + 2), 16)));
  const d = g.getImageData(0, 0, W, H); for (let i = 0; i < d.data.length; i += 4) { const y = 0.8 * (0.3 * d.data[i] + 0.59 * d.data[i + 1] + 0.11 * d.data[i + 2]); d.data[i] = d.data[i + 1] = d.data[i + 2] = y; } g.putImageData(d, 0, 0);
  map.c.forEach((v, i) => { if (v) id.data.set([...rgb[v], 190], i * 4); }); mg.putImageData(id, 0, 0); g.drawImage(m, 0, 0, W, H); return c; }

// ---- text ----
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
export function plainText(v) { // used when no AI text is available
  const s = v.summary, bad = v.teeth.filter(t => t.sites.length), out = [];
  out.push(!s.teeth ? 'No teeth were found in this photo. Please take a new one.' : !s.sites ? `${s.teeth} teeth were seen and no possible caries was marked.` : `${s.teeth} teeth were seen. Possible caries was marked on ${bad.length} of them (${list(bad.map(t => t.tooth))}), ${s.sites} place(s) in total. The highest stage is ${s.highest_stage}.`);
  const c = v.change; if (c && c.tooth_overlap < MIN_OVERLAP) out.push(`The photo does not show the same teeth as visit ${c.from_visit}, so no comparison was made.`); else if (c) { const by = r => c.teeth.filter(t => t.result === r).map(t => t.now), more = by('more'), less = by('less'), fresh = by('new small area'), cut = c.teeth.filter(t => t.result === 'cannot compare' && (t.before_sites || t.now_sites)).map(t => t.now);
    out.push(more.length ? `Compared with visit ${c.from_visit}, the marked area is larger on ${list(more)}.` : `Compared with visit ${c.from_visit}, no tooth shows a clearly larger area.`);
    if (less.length) out.push(`It is smaller on ${list(less)}.`); if (fresh.length) out.push(`A new small area was marked on ${list(fresh)}; check it again next time.`);
    if (cut.length) out.push(`${list(cut)} cannot be compared, because the tooth is not fully visible in both photos.`);
    if (!c.reliable) out.push('The two photos do not line up well, so this comparison is less reliable.'); }
  if (s.teeth) out.push(s.sites ? 'This is a screening aid, not a diagnosis: please see a dentist.' : 'This is a screening aid, not a diagnosis: please keep your regular check-ups.');
  return out.join(' '); }
export function numbersOnly(visits) { // what is sent for the AI text: no photo, no name
  const top = t => t.sites.reduce((a, s) => s.stage_number > a.stage_number ? s : a).stage, last = visits.at(-1), c = last.change;
  return { visits: visits.slice(-4).map(v => ({ visit: v.visit, date: v.date, teeth: v.summary.teeth, sites: v.summary.sites, area_percent: v.summary.area_percent, affected_teeth: v.teeth.filter(t => t.sites.length).map(t => ({ tooth: t.tooth, sites: t.sites.length, area_percent: t.area_percent, stage: top(t) })) })),
    change: c && { from: c.from_visit, to: c.to_visit, overlap_percent: 100 * c.tooth_overlap, limit_points: c.limit_points, teeth: c.teeth.filter(t => t.before_sites || t.now_sites) } }; }

export const SITE_HEAD = ['Tooth', 'Places', 'Highest stage', 'Part of the tooth', 'AI confidence'];
export const siteRows = v => v.teeth.filter(t => t.sites.length).sort((a, b) => a.tooth.slice(1) - b.tooth.slice(1)).map(t => { const w = t.sites.reduce((a, s) => s.stage_number > a.stage_number ? s : a); return [t.tooth, String(t.sites.length), w.stage, t.area_percent + '%', Math.round(100 * w.lesion_confidence) + '%']; });

/** One-page picture of the report. pics: [[title, canvas], ...] */
export function drawReport(v, person, pics, text) {
  const W = 1600, P = 70, c = canvas(W, 6000), g = c.getContext('2d'), F = 'system-ui, sans-serif'; let y = P; g.fillStyle = '#fff'; g.fillRect(0, 0, W, 6000);
  const write = (s, x, size, color = '#192028', weight = 400) => { g.font = `${weight} ${size}px ${F}`; g.fillStyle = color; g.fillText(s, x, y); };
  const wrap = (s, size, color) => { g.font = `400 ${size}px ${F}`; let l = ''; for (const w of s.split(/\s+/)) { if (g.measureText(l + ' ' + w).width > W - 2 * P) { write(l, P, size, color); y += size * 1.45; l = w; } else l = l ? l + ' ' + w : w; } write(l, P, size, color); y += size * 1.45; };
  y += 40; write('Tooth check report', P, 52, '#005a6b', 700); y += 50; write([person || 'No name', v.view, `Visit ${v.visit}`, v.taken_text].filter(Boolean).join('   ·   '), P, 28, '#636a71'); y += 40;
  const cw = (W - 2 * P - 30) / 2; for (let i = 0; i < pics.length; i += 2) { let hh = 0; for (const k of [0, 1]) { const p = pics[i + k]; if (!p) continue; const s = Math.min(cw / p[1].width, 760 / p[1].height), w = p[1].width * s, h = p[1].height * s, x = P + k * (cw + 30); y += 34; write(p[0], x, 26, '#192028', 600); y -= 34; g.drawImage(p[1], x, y + 48, w, h); hh = Math.max(hh, h); } y += hh + 74; }
  const table = (head, rows, xs) => { y += 30; head.forEach((s, i) => write(s, xs[i], 24, '#636a71', 600)); y += 14; g.fillStyle = '#e2e7ea'; g.fillRect(P, y, W - 2 * P, 2); y += 34; for (const r of rows) { r.forEach((s, i) => write(String(s), xs[i], 26, COLOR[s] ? { Initial: '#1c7a1c', Moderate: '#9a5b00', Advanced: '#c01818' }[s] : '#192028', COLOR[s] ? 700 : 400)); y += 42; } };
  const s = v.summary; y += 20; write(`${s.teeth} teeth   ·   ${s.sites} possible caries site(s)   ·   ${s.area_percent}% of visible tooth surface   ·   highest stage: ${s.highest_stage}`, P, 28, '#192028', 600); y += 24;
  const sites = siteRows(v); if (sites.length) table(SITE_HEAD, sites, [P, 260, 480, 820, 1180]);
  if (v.change) { y += 24; const c2 = v.change; write(`Change since visit ${c2.from_visit} (alignment ${Math.round(100 * c2.tooth_overlap)}%)`, P, 30, '#192028', 600); y += 10; const r = c2.teeth.filter(t => t.before_sites || t.now_sites); if (r.length) table(['Tooth', 'Before', 'Now', 'Stage', 'Result'], r.map(t => [t.now, t.before_percent + '%', t.now_percent + '%', t.before_stage === t.now_stage ? t.now_stage : `${t.before_stage} → ${t.now_stage}`, t.result]), [P, 260, 460, 680, 1100]); else { y += 40; wrap('No caries was marked in either visit.', 26); } }
  y += 30; wrap(text, 28); y += 16; wrap(`Screening aid, not a diagnosis. Stages follow the ADA caries classification and are an estimate of the AI model.${v.change ? ` Changes up to ${LIMIT_POINTS} percentage points can be measurement error.` : ''}`, 22, '#7b8187');
  const o = canvas(W, y + P - 30); o.getContext('2d').drawImage(c, 0, 0); return o; }

// ---- ZIP ----
const clean = s => (s || '').normalize('NFKC').replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40);
export const dataFile = (person, visits) => makeXlsx(dataSheets(person, visits.map(x => x.json)));
export const fileName = (person, v, end) => `${['FaithDent', clean(person), v.date, 'visit' + v.visit].filter(Boolean).join('_')}${end}`;
export async function makeZip(person, visits) {
  const z = new JSZip(), v = visits.at(-1);
  z.file('FaithDent_data.xlsx', await dataFile(person, visits));
  z.file('result.json', JSON.stringify({ format: 'faithlab-web', version: 1, person: person || null, note: 'Screening aid, not a diagnosis.', visits: visits.map(x => x.json) }, null, 1));
  for (const x of visits) for (const [n, b] of Object.entries(x.files)) z.file(`visit_${x.json.visit}/${n}`, b);
  return { name: fileName(person, v.json, '.zip'), blob: await z.generateAsync({ type: 'blob', compression: 'STORE' }) };
}
export async function readZip(blob) {
  const bad = m => { throw new Error(m); }; if (blob.size > 200e6) bad('This file is too large.');
  const z = await JSZip.loadAsync(blob).catch(() => bad('This is not a ZIP file.')), f = z.file('result.json') || bad('This ZIP is not from this website (no result.json).');
  let j; try { j = JSON.parse(await f.async('string')); } catch { bad('result.json is damaged.'); }
  const outline = o => Array.isArray(o) && o.length > 2 && o.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
  if (j.format !== 'faithlab-web' || !Array.isArray(j.visits) || !j.visits.length || j.visits.length > 50) bad('This ZIP is not from this website.');
  const visits = [];
  for (const [i, v] of j.visits.entries()) { if (!(v.W > 0 && v.H > 0) || !Array.isArray(v.teeth) || !v.teeth.every(t => outline(t.outline) && /^T\d+$/.test(t.tooth) && Number.isFinite(t.area_percent) && Array.isArray(t.sites) && t.sites.every(s => outline(s.outline) && STAGES.includes(s.stage))) || v.visit !== i + 1) bad(`Visit ${i + 1} in this ZIP is damaged.`);
    const files = {}; for (const n of ['original.jpg', 'contours.jpg', 'gradcam.jpg', 'probability.jpg', 'overlay.jpg', 'change.jpg', 'earlier_aligned.jpg', 'report.jpg']) { const e = z.file(`visit_${v.visit}/${n}`); if (e) files[n] = new Blob([await e.async('arraybuffer')], { type: 'image/jpeg' }); }
    files['original.jpg'] || bad(`The photo of visit ${v.visit} is missing.`); visits.push({ json: v, files }); }
  return { person: typeof j.person === 'string' ? j.person : '', visits };
}
