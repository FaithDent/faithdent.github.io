// First device: display, all buttons, analysis and report.
import { Link, newRoom } from './link.js?v=4';
import { compare, place, Guide } from './geometry.js?v=4';
import * as R from './report.js?v=4';
const $ = id => document.getElementById(id), THR = 0.45, MATCH_OK = 0.65;
let step = 'start', link, prev = null, person = '', visits = [], guide = null, wantZip = false, caps = {}, zoom = 1, light = false, frameImg = null, busy = false, cur = null, camera = null, phoneHere = false, timer = 0, zoomed = 0, zoomSet = false, spot = null;

function go(s) { step = s; document.querySelectorAll('[data-step]').forEach(e => e.hidden = e.dataset.step !== s); $('err').hidden = true; scrollTo(0, 0); }
function fail(t) { $('err').textContent = t; $('err').hidden = false; $('err').scrollIntoView({ block: 'nearest' }); }
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };

// ---- analysis (loads in the background from the start) ----
let worker, waiting = new Map(), jobs = 0;
function startWorker() { worker = new Worker('js/worker.js?v=4'); worker.onmessage = ({ data: d }) => { if ('ready' in d) { if (!d.ready) console.error(d.error); return; } const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.no(new Error(d.error)) : w.ok(d.r); };
  worker.onerror = e => { for (const w of waiting.values()) w.no(new Error(e.message || 'worker')); waiting.clear(); }; }
startWorker();
const analyse = async img => { const copy = await createImageBitmap(img); return new Promise((ok, no) => { const id = ++jobs; waiting.set(id, { ok, no }); worker.postMessage({ id, image: copy, thr: THR }, [copy]); }); };

// ---- start ----
$('first').onclick = () => { reset(); person = $('person').value.trim(); pair(); };
$('second').onclick = () => { reset(); person = $('person').value.trim(); go('zip'); };
document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => { reset(); go('start'); });
$('zipHere').onclick = () => $('zipFile').click();
$('zipFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openZip(f); };
$('zipPhone').onclick = () => { wantZip = true; pair(); };
function reset() { clearInterval(timer); link?.end(); link = null; prev = guide = cur = frameImg = camera = null; visits = []; wantZip = phoneHere = busy = false; caps = {}; $('link').textContent = ''; $('video').srcObject = null; $('still').hidden = true; }
async function openZip(blob) {
  try { const z = await R.readZip(blob), v = z.visits.at(-1), img = await createImageBitmap(v.files['original.jpg']); visits = z.visits; prev = v.json; person ||= z.person; $('person').value = person; if ([...$('view').options].some(o => o.value === prev.view)) $('view').value = prev.view; guide = prev.teeth.length ? new Guide(img, prev) : null; wantZip = false; }
  catch (e) { fail(e.message); return; }
  $('err').hidden = true; if (link && phoneHere) live(); else if (link) $('pairText').textContent = pairHelp(); else pair();
}
const pairHelp = () => wantZip ? 'Open the camera of your phone and point it at this code. Then choose your ZIP file on the phone.' : 'Open the camera of your phone and point it at this code. Then allow the camera.';

// ---- pairing ----
async function pair() {
  $('pairText').textContent = pairHelp(); $('qr').replaceChildren(el('div', null, 'spin')); $('fileShot').hidden = wantZip; go('pair');
  const r = await newRoom();
  const url = new URL('cam.html', location.href).href + '#' + r.room + '.' + r.key, q = qrcode(0, 'M'); q.addData(url); q.make(); $('qr').innerHTML = q.createSvgTag({ scalable: true, margin: 2 });
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText(url); $('copy').textContent = 'Copied. Open it on the other device.'; } catch { prompt('Link for the other device', url); } }; $('copy').textContent = 'Copy the link instead';
  const me = link = new Link(r.room, r.key, 'h', { msg: (m, b) => me === link && msg(m, b), track: s => { $('video').srcObject = s; $('still').hidden = true; frameImg = null; $('video').play().catch(() => {}); },
    state: s => { if (me !== link) return; $('link').textContent = s === 'direct' ? 'Phone connected' : s === 'ended' ? 'Connection closed' : phoneHere ? 'Connecting the video…' : ''; } });
  me.ready.catch(e => { if (me === link) fail(e.message + ' You can still choose a photo.'); });
}
const tell = (o, b) => link?.send(o, b).catch(e => console.warn(e));
async function msg(m, bytes) {
  if (m.t === 'hello') { phoneHere = true; if (wantZip) return tell({ t: 'mode', mode: 'zip' }); if (step === 'pair' || step === 'live') live(); else tell({ t: 'mode', mode: 'wait' }); }
  if (m.t === 'zipup') openZip(new Blob([bytes]));
  if (m.t === 'caps') { caps = m; if (Date.now() - zoomed > 1200) zoom = m.zoom?.now || 1; light = !!m.lightOn; keys(); const z = prev?.camera?.zoom; if (z && !zoomSet) { zoomSet = true; setZoom(z); } }
  if (m.t === 'noshot') { busy = false; keys(); }
  if (m.t === 'photo') { camera = m.camera; take(new Blob([bytes], { type: 'image/jpeg' })); }
}

// ---- live view ----
function live() { busy = false; frameImg = null; caps = {}; zoom = 1; light = zoomSet = false; spot = null; go('live'); keys(); setHint('Waiting for the picture…'); tell({ t: 'mode', mode: 'live', ghost: prev && { W: prev.W, H: prev.H, teeth: prev.teeth.map(t => t.outline) } }); clearInterval(timer); timer = setInterval(watch, 250);
  const l = link; setTimeout(() => { if (l === link && step === 'live' && !source()) setHint('No video yet. Put both devices on the same Wi-Fi'); }, 20000); }
function keys() { // always visible; grey when the phone's browser does not allow it
  const on = !!caps.zoom && !busy; $('zIn').disabled = !on || zoom >= caps.zoom.max; $('zOut').disabled = !on || zoom <= caps.zoom.min; $('light').disabled = !on || !caps.light; $('focus').disabled = !on || !caps.focus; $('flip').disabled = busy; $('rotate').disabled = !on;
  $('gGlare').hidden = caps.ev == null; $('zVal').textContent = zoom.toFixed(1) + '×'; $('lightText').textContent = light ? 'Light is on' : 'Light'; $('light').classList.toggle('main', light); $('light').setAttribute('aria-pressed', light); $('shot').disabled = busy || !source();
  const no = [!caps.light && 'light', !caps.focus && 'focus'].filter(Boolean).join(' and '); $('tapNote').textContent = !caps.zoom ? 'Waiting for the camera…' : (caps.focus ? 'Click on the picture to focus there. "Auto focus" goes back to normal. ' : '') + (no ? `The browser of this phone does not allow control of the ${no}.` + (caps.focus ? '' : ' The phone focuses by itself.') + (caps.light ? '' : ' Use a lamp for light.') : ''); }
function source() { const v = $('video'); return frameImg ? { s: frameImg, w: frameImg.width, h: frameImg.height } : v.srcObject && v.videoWidth ? { s: v, w: v.videoWidth, h: v.videoHeight } : null; }
let hintNow = '', sent = 0;
function setHint(t, ok = false, score) { const see = mirror ? SWAP[t] || t : t; $('hint').textContent = score == null ? see : `${see}  ·  match ${Math.round(100 * score)}%`; $('hint').className = ok ? 'ok' : ''; if (t !== hintNow || Date.now() - sent > 1000) { hintNow = t; sent = Date.now(); if (source()) tell({ t: 'hint', text: t, ok }); } }
const probe = new OffscreenCanvas(96, 96).getContext('2d', { willReadFrequently: true });
function watch() { if (step !== 'live') return clearInterval(timer); const f = source(); keys(); if (!f || busy) return;
  // Light and shine in the middle of the picture
  probe.drawImage(f.s, f.w * 0.2, f.h * 0.2, f.w * 0.6, f.h * 0.6, 0, 0, 96, 96); const d = probe.getImageData(0, 0, 96, 96).data; let sum = 0, shine = 0;
  for (let i = 0; i < d.length; i += 4) { const a = Math.max(d[i], d[i + 1], d[i + 2]), b = Math.min(d[i], d[i + 1], d[i + 2]); sum += a; if (a >= 235 && (a - b) / a <= 0.15) shine++; }
  const n = d.length / 4, problem = sum / n < 60 ? 'Too dark: use the light' : shine / n > 0.06 ? 'Too much shine: tilt the phone a little' : '';
  let ok = false; if (guide) { const g = guide.score(f.s, f.w, f.h); ok = g.score >= MATCH_OK; setHint(problem || (ok ? 'Good match: hold still and capture' : g.hint || 'Almost there: fit the teeth in the lines'), ok && !problem, g.score); } else setHint(problem || 'Fill the picture with teeth, then capture', false);
  ghost(f, ok); }
function ghost(f, ok) { const c = $('over'), k = devicePixelRatio || 1, w = c.width = c.clientWidth * k, h = c.height = c.clientHeight * k; const g = c.getContext('2d'), a = place(f.w, f.h, w, h);
  if (spot) { const X = a.x + a.s * spot.x * f.w, Y = a.y + a.s * spot.y * f.h, q = 26 * k; g.strokeStyle = Date.now() - spot.at < 1200 ? '#ffd54a' : 'rgba(255,213,74,.6)'; g.lineWidth = 2 * k; g.strokeRect(X - q, Y - q, 2 * q, 2 * q); }
  if (!prev) return; const p = place(prev.W, prev.H, f.w, f.h);
  g.lineWidth = 2 * k; g.strokeStyle = ok ? '#20c554' : '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3 * k; for (const t of prev.teeth) { g.beginPath(); for (const [x, y] of t.outline) g.lineTo(a.x + a.s * (p.x + p.s * x * prev.W), a.y + a.s * (p.y + p.s * y * prev.H)); g.closePath(); g.stroke(); } }
function setZoom(z) { if (!caps.zoom) return; zoom = Math.min(caps.zoom.max, Math.max(caps.zoom.min, z)); zoomed = Date.now(); tell({ t: 'set', zoom }); keys(); }
$('zIn').onclick = () => setZoom(zoom * 1.15); $('zOut').onclick = () => setZoom(zoom / 1.15);
$('focus').onclick = () => { spot = null; tell({ t: 'set', auto: true }); };
$('light').onclick = () => { light = !light; keys(); tell({ t: 'set', light }); };
$('glare').oninput = () => { const v = +$('glare').value; $('glVal').textContent = v; tell({ t: 'set', ev: caps.ev * (v - 1) / 6 }); };
// Mirror view: only what the first device shows. The photo, the report and the phone stay as they are.
let mirror = false; const SWAP = { 'Move right →': '← Move left', '← Move left': 'Move right →' };
function setMirror(on) { mirror = on; $('mirror').checked = on; $('stage').classList.toggle('mirror', on); try { localStorage.setItem('mirror', on ? '1' : ''); } catch {} }
$('mirror').onchange = () => setMirror($('mirror').checked);
try { setMirror(localStorage.getItem('mirror') === '1'); } catch {}
$('rotate').onclick = () => { spot = null; tell({ t: 'set', rotate: true }); };
$('flip').onclick = () => { light = false; caps = {}; spot = null; keys(); tell({ t: 'set', flip: true }); };
$('shot').onclick = () => { if (busy || !source()) return; busy = true; keys(); setHint('Hold still…'); tell({ t: 'shot' }); const l = link; setTimeout(() => { if (busy && step === 'live' && l === link) { busy = false; keys(); setHint('No photo arrived. Please try again.'); } }, 30000); };
$('stage').onclick = e => { const f = source(); if (!f || !caps.focus) return; const r = $('stage').getBoundingClientRect(), p = place(f.w, f.h, r.width, r.height), x = ((mirror ? r.right - e.clientX : e.clientX - r.left) - p.x) / (f.w * p.s), y = (e.clientY - r.top - p.y) / (f.h * p.s); if (x >= 0 && x <= 1 && y >= 0 && y <= 1) { spot = { x, y, at: Date.now() }; tell({ t: 'set', focus: [x, y] }); } };
addEventListener('keydown', e => { if (step !== 'live' || e.ctrlKey || e.metaKey || e.altKey || e.repeat && e.key === ' ') return; const k = { ' ': 'shot', f: 'focus', l: 'light', r: 'rotate', m: 'mirror', '+': 'zIn', '=': 'zIn', '-': 'zOut' }[e.key.toLowerCase()];
  if (k && !$(k).closest('[hidden]') && !$(k).disabled) { e.preventDefault(); $(k).click(); } else if (/^[1-7]$/.test(e.key) && !$('gGlare').hidden) { $('glare').value = e.key; $('glare').oninput(); } });
$('fileShot').onclick = () => $('photoFile').click();
$('photoFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) { camera = null; take(f, true); } };

// ---- photo -> report ----
async function take(blob, own) {
  clearInterval(timer); go('work'); $('workText').textContent = 'This takes some seconds. The first time is slower.'; tell({ t: 'mode', mode: 'wait' });
  try {
    let img = await createImageBitmap(blob); const k = Math.min(1, 1920 / Math.max(img.width, img.height));
    if (own) { const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) }), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); blob = await R.jpg(c, 0.95); img = await createImageBitmap(blob); }
    const r = await analyse(img), now = new Date(), pad = n => String(n).padStart(2, '0'), date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const json = R.record(r, { visit: visits.length + 1, date, taken_at: now.toISOString(), taken_text: `${date} ${pad(now.getHours())}:${pad(now.getMinutes())}`, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, view: $('view').value, camera });
    const ch = prev && prev.teeth.length && json.teeth.length ? compare(prev, json) : null; if (ch) { sameNumbers(json, ch.json); json.change = ch.json; }
    const c = { json, pics: [['Original photo', R.drawOriginal(img)], ['Contour lines', R.drawContours(img, json)], ['Grad-CAM', R.drawCam(img, json, r.cam, r.camSize)]] }; if (ch) c.pics.push([`Change since visit ${prev.visit}`, R.drawChange(img, ch.map)]);
    c.files = { 'original.jpg': blob, 'contours.jpg': await R.jpg(c.pics[1][1]), 'gradcam.jpg': await R.jpg(c.pics[2][1]) }; if (ch) c.files['change.jpg'] = await R.jpg(c.pics[3][1]);
    cur = c; json.explanation = { text: R.plainText(json), source: 'built-in text' }; show();
  } catch (e) { console.error(e); if (link && phoneHere) live(); else go('pair'); fail('The analysis did not work: ' + e.message + ' Please try again.'); }
}
// A tooth keeps the number of the earlier visit; teeth that were not there get new numbers
function sameNumbers(v, c) { const to = new Map(c.teeth.map(t => [t.now, t.before])); let n = Math.max(...visits.flatMap(x => x.json.teeth.map(t => +t.tooth.slice(1))));
  for (const t of v.teeth) { if (!to.has(t.tooth)) to.set(t.tooth, 'T' + ++n); } for (const t of v.teeth) { t.tooth = to.get(t.tooth); t.sites.forEach((s, i) => s.site = `${t.tooth}-${i + 1}`); }
  for (const t of c.teeth) t.now = t.before; c.teeth.sort((a, b) => a.now.slice(1) - b.now.slice(1)); c.not_matched.now = c.not_matched.now.map(x => to.get(x)); }
function showSay() { const e = cur.json.explanation; $('say').textContent = e.text; $('sayBy').textContent = e.source === 'built-in text' ? '' : 'Written by an AI from the numbers only. No photo or name was sent.'; }
function rows(t, head, data) { t.replaceChildren(); const h = t.createTHead().insertRow(); head.forEach(x => h.append(el('th', x))); const b = t.createTBody(); for (const r of data) { const q = b.insertRow(); for (const x of r) { const c = q.insertCell(); if (R.COLOR[x]) { const i = el('i', null, 'sw'); i.style.background = R.COLOR[x]; c.append(i); } c.append(x); } } if (!data.length) { const c = b.insertRow().insertCell(); c.colSpan = head.length; c.textContent = 'None marked'; } }
function legend(items) { const s = el('small'); for (const [n, c] of items) { const i = el('i', null, 'sw'); i.style.background = c; s.append(i, n); } return s; }
function show() {
  go('report'); const v = cur.json, s = v.summary, c = v.change; $('rTitle').textContent = !s.teeth ? 'No teeth found' : s.sites ? 'Possible caries found' : 'No caries marked'; $('rMeta').textContent = [person, v.view, `Visit ${v.visit}`, v.taken_text].filter(Boolean).join('  ·  ');
  const w = !s.teeth ? 'No teeth were found. Move closer, use more light and take the photo again.' : c && !c.reliable ? `The two photos line up only ${Math.round(100 * c.tooth_overlap)}%. The comparison is less reliable. Please take the photo again.` : ''; $('rWarn').textContent = w; $('rWarn').hidden = !w;
  $('nums').replaceChildren(...[[s.teeth, 'teeth seen'], [s.sites, 'possible caries sites'], [s.area_percent + '%', 'of visible tooth surface'], [s.highest_stage === 'none' ? '–' : s.highest_stage, 'highest stage']].map(([b, t]) => { const d = el('div'); d.append(el('b', String(b)), t); return d; }));
  showSay(); const legends = [null, legend([['Tooth', '#00d6f0'], ...Object.entries(R.COLOR)]), 'Red = areas that pushed the AI most to "caries"', legend(R.CHANGE.slice(1))];
  $('pics').replaceChildren(...cur.pics.map(([t, p], i) => { const f = el('figure'), h = el('figcaption', t); if (legends[i]) h.append(typeof legends[i] === 'string' ? el('small', legends[i]) : legends[i]); p.onclick = () => f.classList.toggle('big'); f.append(p, h); return f; }));
  $('changeBox').hidden = !c; if (c) { $('chTitle').textContent = `Change since visit ${c.from_visit}`; rows($('chTab'), ['Tooth', 'Before', 'Now', 'Change', 'Stage', 'Result'], c.teeth.filter(t => t.before_sites || t.now_sites).map(t => [t.now, t.before_percent + '%', t.now_percent + '%', (t.change_points > 0 ? '+' : '') + t.change_points + ' points', t.before_stage === t.now_stage ? t.now_stage : `${t.before_stage} → ${t.now_stage}`, t.result]));
    $('chNote').textContent = `Photos line up ${Math.round(100 * c.tooth_overlap)}%. Changes up to ${c.limit_points} points can be measurement error, so they are not counted.` + (c.not_matched.now.length + c.not_matched.before.length ? ` Teeth that are not in both photos are left out (${c.not_matched.now.length} new, ${c.not_matched.before.length} earlier).` : ''); }
  rows($('sites'), R.SITE_HEAD, R.siteRows(v));
  $('toPhone').hidden = !(link?.open && phoneHere); $('again').hidden = false;
}
async function zip(b) { const t = b.textContent; b.disabled = true; b.textContent = 'Preparing…'; try { cur.files['report.jpg'] = await R.jpg(R.drawReport(cur.json, person, cur.pics, cur.json.explanation.text)); return await R.makeZip(person, [...visits, cur]); } finally { b.disabled = false; b.textContent = t; } }
$('save').onclick = async () => { const z = await zip($('save')), a = document.createElement('a'); a.href = URL.createObjectURL(z.blob); a.download = z.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
$('toPhone').onclick = async () => { const b = $('toPhone'), z = await zip(b); b.disabled = true; b.textContent = 'Sending…'; try { await link.send({ t: 'zip', name: z.name }, z.blob); b.textContent = 'Sent: press Save on the phone'; } catch { b.textContent = 'Not sent. Try again'; } b.disabled = false; };
$('again').onclick = () => { if (link?.open && phoneHere) live(); else { link?.end(); link = null; phoneHere = false; pair(); } };
$('fresh').onclick = () => { reset(); $('person').value = ''; go('start'); };
addEventListener('pagehide', () => link?.end());
go('start');
