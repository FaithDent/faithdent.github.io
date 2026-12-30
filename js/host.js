// First device: display, all buttons, analysis and report.
import { Link, newRoom } from './link.js?v=17';
import { compare, place, Guide, roles, Fitter, change, apply, ROLE, GOOD_OVERLAP, MIN_OVERLAP, frameOf, corners } from './geometry.js?v=17';
import * as R from './report.js?v=17';
import { SURVEY_URL } from './config.js?v=17';
import './models.js?v=17';
document.querySelectorAll('.survey').forEach(a => { a.hidden = !SURVEY_URL; if (SURVEY_URL) a.href = SURVEY_URL; });
const $ = id => document.getElementById(id), MATCH_OK = 0.5;
let step = 'start', from = 'pair', way = 'upload',  link, prev = null, prevImg = null, lightAsked = false, person = '', visits = [], guide = null, wantZip = false, caps = {}, zoom = 1, light = false, frameImg = null, busy = false, cur = null, camera = null, phoneHere = false, timer = 0, zoomed = 0, zoomSet = false, spot = null;

function go(s) { step = s; document.querySelectorAll('[data-step]').forEach(e => e.hidden = e.dataset.step !== s); $('err').hidden = true; $('model').disabled = s === 'work' || s === 'fit' || (!!prev && s !== 'start'); $('modelBox').hidden = s === 'start'; document.body.dataset.at = s; scrollTo(0, 0); }
function fail(t) { $('err').textContent = t; $('err').hidden = false; $('err').scrollIntoView({ block: 'nearest' }); }
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };

// ---- analysis (loads in the background from the start) ----
let worker, waiting = new Map(), jobs = 0;
function startWorker() { worker = new Worker('js/worker.js?v=17'); worker.onmessage = ({ data: d }) => { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.no(new Error(d.error)) : w.ok(d.r); };
  worker.onerror = e => { for (const w of waiting.values()) w.no(new Error(e.message || 'worker')); waiting.clear(); }; }
startWorker();
const ai = (m, move = []) => new Promise((ok, no) => { const id = ++jobs; waiting.set(id, { ok, no }); worker.postMessage({ id, ...m }, move); });
const findTeeth = async img => { const copy = await createImageBitmap(img); return ai({ stage: 'teeth', image: copy }, [copy]); }, findCaries = () => ai({ stage: 'caries', model: $('model').value }); // caries: on the photo of the last findTeeth

// ---- menu "AI model": a model can be chosen only when its files are in the folder models/ ----
const MODELS = globalThis.CARIES_MODELS, modelOf = v => MODELS[v?.model?.caries_id] ? v.model.caries_id : 'mnv3', short = id => MODELS[id].label;
const here = n => fetch(`models/${n}.onnx`, { method: 'HEAD' }).then(r => r.ok, () => false), warm = () => ai({ stage: 'load', model: $('model').value }).catch(e => console.error(e));
$('model').append(...Object.entries(MODELS).map(([id, m]) => { const o = el('option', m.label); o.value = id; o.disabled = id !== 'mnv3'; o.hidden = !!m.hidden; return o; }));
$('model').onchange = () => { try { localStorage.setItem('model', $('model').value); } catch {} if (step === 'report' && fresh && !prev) { fresh.r = null; finish(); } else warm(); }; // on the report: the same photo again with the other model
const modelsReady = Promise.all(Object.entries(MODELS).map(async ([id, m]) => { const ok = id === 'mnv3' || (await Promise.all([m.file, m.stage].filter(Boolean).map(here))).every(Boolean), o = $('model').querySelector(`[value=${id}]`); o.disabled = !ok; if (!ok) o.title = 'Not added yet'; }))
  .then(() => { let id; try { id = localStorage.getItem('model'); } catch {} const can = i => i && MODELS[i] && !MODELS[i].hidden && !$('model').querySelector(`[value=${i}]`).disabled; id = [id, globalThis.DEFAULT_MODEL].find(can); if (id && !prev && !fresh?.r) $('model').value = id; warm(); });

// ---- start ----
// Home page: three cards. from = the step that a new photo or an error goes back to when no phone is connected.
function setup(w) { way = w; const up = w === 'upload'; from = up ? 'setup' : 'pair'; $('setTitle').textContent = up ? 'Upload an oral photo' : 'Connect two devices'; $('setText').textContent = up ? 'Use a sharp, bright photo taken close to the teeth.' : 'This screen shows the picture and has all the buttons. Your phone is the camera.'; $('upHere').hidden = !up; $('first').hidden = up; go('setup'); }
$('mUpload').onclick = () => { reset(); setup('upload'); }; $('mTwo').onclick = () => { reset(); setup('two'); }; $('mProg').onclick = () => { reset(); from = 'pair'; person = ''; $('person').value = ''; go('zip'); };
$('first').onclick = () => { reset(); from = 'pair'; person = $('person').value.trim(); pair(); };
$('upHere').onclick = () => $('photoFile').click();
function how() { from = 'how'; $('howPic').src = $('firstPic').src; $('howWho').textContent = [`Visit ${prev.visit}, ${prev.date}`, prev.view].filter(Boolean).join(' · '); go('how'); }
$('howTwo').onclick = () => { from = 'pair'; pair(); }; $('howUp').onclick = () => { from = 'how'; $('photoFile').click(); };
$('home').onclick = () => { if (step === 'work') return; if (['live', 'fit', 'report'].includes(step) && !confirm('Go to the home page? Results that you have not saved will be lost.')) return; reset(); $('person').value = ''; go('start'); };
function drop(id, take) { const d = $(id); for (const n of ['dragenter', 'dragover']) d.addEventListener(n, e => { e.preventDefault(); d.classList.add('over'); }); for (const n of ['dragleave', 'drop']) d.addEventListener(n, e => { e.preventDefault(); d.classList.remove('over'); }); d.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) take(f); }); }
for (const n of ['dragover', 'drop']) addEventListener(n, e => e.preventDefault()); // a file dropped beside the box must not replace the page
drop('upHere', f => photo(f)); drop('zipHere', f => openZip(f));
const showGuide = () => import('./guide.js?v=17').then(m => m.openGuide()).catch(() => fail('The guide did not load. Please check the internet and try again.')); $('guideBtn').onclick = showGuide; if (location.hash === '#guide') showGuide();
document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => { reset(); go('start'); });
$('zipHere').onclick = () => $('zipFile').click();
$('zipFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openZip(f); };
$('zipPhone').onclick = () => { wantZip = true; pair(); };
function reset() { clearInterval(timer); link?.end(); link = null; prev = guide = cur = frameImg = camera = fresh = prevImg = null; lightAsked = false; unfreeze(); visits = []; wantZip = phoneHere = busy = false; caps = {}; $('link').textContent = ''; $('video').srcObject = null; $('still').hidden = true; }
async function openZip(blob) {
  try { const z = await R.readZip(blob), v = z.visits.at(-1), img = await createImageBitmap(v.files['original.jpg']); visits = z.visits; prev = v.json; prevImg = img; prevRoles = roles(prev); person ||= z.person; $('person').value = person; if ([...$('view').options].some(o => o.value === prev.view)) $('view').value = prev.view; guide = prev.teeth.length ? new Guide(img, prev) : null; wantZip = false; await modelsReady; const same = modelOf(prev); if ($('model').value !== same && !$('model').querySelector(`[value=${same}]`).disabled) { $('model').value = same; warm(); } } // both visits with the same model
  catch (e) { fail(e.message); return; }
  $('err').hidden = true; if (link && phoneHere) live(); else if (link) $('pairText').textContent = pairHelp(); else { setLayers(); how(); }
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
  if (m.t === 'caps') { caps = m; if (Date.now() - zoomed > 1200) zoom = m.zoom?.now || 1; light = !!m.lightOn; keys(); const z = prev?.camera?.zoom; if (z && !zoomSet) { zoomSet = true; setZoom(z); }
    if (m.light && !lightAsked) { lightAsked = true; if (!light) $('light').click(); } } // the flash light of the phone is switched on by itself, once
  if (m.t === 'noshot') { busy = false; unfreeze(); keys(); }
  if (m.t === 'photo') { camera = m.camera; const b = new Blob([bytes], { type: 'image/jpeg' }); if (step !== 'live') return; freezing ? showFrozen(b) : take(b); }
}

// ---- freeze: takes the full photo, so that you inspect exactly the picture that will be used ----
let prevRoles = [], freezing = false, frozen = null, look = { s: 1, x: 0, y: 0 };
function freeze() { if (frozen || freezing) { unfreeze(); setHint('Live again'); return; } if (busy || !source()) return; freezing = busy = true; $('video').pause(); keys(); setHint('Freezing: hold still…'); ask(); }
function showFrozen(b) { frozen = b; freezing = busy = false; $('frozen').src = URL.createObjectURL(b); $('frozen').hidden = false; look = { s: 1, x: 0, y: 0 }; lookAt(); keys(); setHint(mouse() ? 'Frozen. Enter or Space: use it · Shift: live again' : 'Frozen. Use it, or go back to live'); }
function unfreeze() { if (freezing) busy = false; freezing = false; frozen = null; const f = $('frozen'); if (f.src) URL.revokeObjectURL(f.src); f.removeAttribute('src'); f.hidden = true; look = { s: 1, x: 0, y: 0 }; lookAt(); $('video').play().catch(() => {}); }
const mouse = () => matchMedia('(hover:hover)').matches;
function lookAt() { const m = 50 * (look.s - 1); look.x = Math.min(m, Math.max(-m, look.x)); look.y = Math.min(m, Math.max(-m, look.y)); const t = look.s === 1 ? '' : `translate(${look.x}%,${look.y}%) scale(${look.s})` + (mirror ? ' scaleX(-1)' : ''); $('frozen').style.transform = $('over').style.transform = t; }
function ask() { tell({ t: 'shot' }); const l = link; setTimeout(() => { if (busy && step === 'live' && l === link) { busy = false; unfreeze(); keys(); setHint('No photo arrived. Please try again.'); } }, 30000); }

// ---- live view ----
function live() { $('layers').hidden = !prev; setLayers(); busy = false; frameImg = null; caps = {}; zoom = 1; light = zoomSet = false; spot = null; go('live'); keys(); setHint('Waiting for the picture…'); tell({ t: 'mode', mode: 'live', ghost: prev && { W: prev.W, H: prev.H, roles: prevRoles, teeth: prev.teeth.map(t => t.outline), box: corners(frameOf(prev)) }, see: layers() }); unfreeze(); clearInterval(timer); timer = setInterval(watch, 250);
  const l = link; setTimeout(() => { if (l === link && step === 'live' && !source()) setHint('No video yet. Put both devices on the same Wi-Fi'); }, 20000); }
function keys() { // always visible; grey when the phone's browser does not allow it
  const on = !!caps.zoom && !busy && !frozen, z = frozen ? look.s : zoom; $('zIn').disabled = frozen ? z >= 5 : !on || zoom >= caps.zoom.max; $('zOut').disabled = frozen ? z <= 1 : !on || zoom <= caps.zoom.min; $('freezeText').textContent = frozen ? 'Live again' : 'Freeze'; $('freeze').classList.toggle('main', !!frozen); $('freeze').disabled = !source() || (busy && !freezing); $('shotText').textContent = frozen ? 'Use this photo' : 'Capture'; $('light').disabled = !on || !caps.light; $('focus').disabled = !on || !caps.focus; $('flip').disabled = busy || !!frozen; $('rotate').disabled = !on;
  $('gGlare').hidden = caps.ev == null; $('zVal').textContent = z.toFixed(1) + '×'; $('lightText').textContent = light ? 'Light is on' : 'Light'; $('light').classList.toggle('main', light); $('light').setAttribute('aria-pressed', light); $('shot').disabled = busy || !source();
  const no = [!caps.light && 'light', !caps.focus && 'focus'].filter(Boolean).join(' and '); $('tapNote').textContent = frozen ? 'Zoom in to inspect. Drag the picture to move it.' : (prev ? 'Fit the same teeth into the rectangle, then get close to the tooth lines and capture. The computer does the exact fit afterwards. ' : '') + (!caps.zoom ? 'Waiting for the camera…' : (caps.focus ? 'Click on the picture to focus there. "Auto focus" goes back to normal. ' : '') + (no ? `The browser of this phone does not allow control of the ${no}.` + (caps.focus ? '' : ' The phone focuses by itself.') : '')); }
function source() { const v = $('video'); return frameImg ? { s: frameImg, w: frameImg.width, h: frameImg.height } : v.srcObject && v.videoWidth ? { s: v, w: v.videoWidth, h: v.videoHeight } : null; }
let hintNow = '', sent = 0;
function setHint(t, ok = false, score) { const see = mirror ? SWAP[t] || t : t; $('hint').textContent = score == null ? see : `${see}  ·  match ${Math.round(100 * score)}%`; $('hint').className = ok ? 'ok' : ''; if (t !== hintNow || Date.now() - sent > 1000) { hintNow = t; sent = Date.now(); if (source()) tell({ t: 'hint', text: t, ok }); } }
const probe = new OffscreenCanvas(96, 96).getContext('2d', { willReadFrequently: true });
function watch() { if (step !== 'live') return clearInterval(timer); const f = source(); keys(); firstPic(f); if (!f && prev) ghost({ w: prev.W, h: prev.H }, false); if (!f || busy || frozen) return;
  // Light and shine in the middle of the picture
  probe.drawImage(f.s, f.w * 0.2, f.h * 0.2, f.w * 0.6, f.h * 0.6, 0, 0, 96, 96); const d = probe.getImageData(0, 0, 96, 96).data; let sum = 0, shine = 0;
  for (let i = 0; i < d.length; i += 4) { const a = Math.max(d[i], d[i + 1], d[i + 2]), b = Math.min(d[i], d[i + 1], d[i + 2]); sum += a; if (a >= 235 && (a - b) / a <= 0.15) shine++; }
  const n = d.length / 4, problem = sum / n < 60 ? 'Too dark: turn on the light' : shine / n > 0.06 ? 'Too much shine: tilt the phone a little' : '';
  let ok = false; if (guide) { const g = guide.score(f.s, f.w, f.h); ok = g.score >= MATCH_OK; setHint(problem || (ok ? 'Close enough: hold still and capture' : g.hint || 'Hold still and capture'), ok && !problem); } else setHint(problem || 'Fill the picture with teeth, then capture', false);
  ghost(f, ok); }
function ghost(f, ok) { const c = $('over'), k = devicePixelRatio || 1, w = c.width = c.clientWidth * k, h = c.height = c.clientHeight * k; const g = c.getContext('2d'), a = place(f.w, f.h, w, h);
  if (spot) { const X = a.x + a.s * spot.x * f.w, Y = a.y + a.s * spot.y * f.h, q = 26 * k; g.strokeStyle = Date.now() - spot.at < 1200 ? '#ffd54a' : 'rgba(255,213,74,.6)'; g.lineWidth = 2 * k; g.strokeRect(X - q, Y - q, 2 * q, 2 * q); }
  if (!prev) return; const p = place(prev.W, prev.H, f.w, f.h);
  const P = (x, y) => [a.x + a.s * (p.x + p.s * x * prev.W), a.y + a.s * (p.y + p.s * y * prev.H)], u = k * (ok ? 1.3 : 1), see = layers();
  g.globalAlpha = 0.55; if (see.lines) R.drawOverlay(g, prev, prevRoles, P, u); if (see.box) R.drawFrame(g, corners(frameOf(prev)).map(q => P(...q)), u); g.globalAlpha = 1; } // light, so that the teeth stay visible
// ---- what is shown of the last visit: tooth lines, rectangle, photo. The phone shows the same lines ----
const LAYER = ['showLines', 'showBox', 'showPic'], layers = () => ({ lines: $('showLines').checked, box: $('showBox').checked });
function setLayers() { if (!prev) return firstPic(); const b = visits.at(-1).files['original.jpg']; if ($('firstPic').of !== b) { if ($('firstPic').src) URL.revokeObjectURL($('firstPic').src); $('firstPic').src = $('firstSmall').src = URL.createObjectURL(b); $('firstDate').textContent = `Visit ${prev.visit}, ${prev.date}`; $('firstPic').of = b; } firstPic(source()); }
function firstPic(f) { const on = !!prev && $('showPic').checked; $('firstPic').hidden = !on || !!f; $('firstSide').hidden = !on || !f; } // in the large picture until the camera is open, then beside it
for (const id of LAYER) { try { if (localStorage.getItem(id) === '0') $(id).checked = false; } catch {} $(id).onchange = () => { try { localStorage.setItem(id, $(id).checked ? '1' : '0'); } catch {} const f = source(); firstPic(f); if (prev && (f || step === 'live')) ghost(f || { w: prev.W, h: prev.H }, false); tell({ t: 'see', ...layers() }); }; }
function setZoom(z) { if (!caps.zoom) return; zoom = Math.min(caps.zoom.max, Math.max(caps.zoom.min, z)); zoomed = Date.now(); tell({ t: 'set', zoom }); keys(); }
const zoomBy = q => { if (frozen) { look.s = Math.min(5, Math.max(1, look.s * q)); if (look.s < 1.05) look.s = 1; lookAt(); keys(); } else setZoom(zoom * q); };
$('zIn').onclick = () => zoomBy(1.15); $('zOut').onclick = () => zoomBy(1 / 1.15);
$('focus').onclick = () => { spot = null; tell({ t: 'set', auto: true }); };
$('light').onclick = () => { light = !light; keys(); tell({ t: 'set', light }); };
$('glare').oninput = () => { const v = +$('glare').value; $('glVal').textContent = v; tell({ t: 'set', ev: caps.ev * (v - 1) / 6 }); };
// Mirror view: only what the first device shows. The photo, the report and the phone stay as they are.
let mirror = false; const SWAP = { 'Move right →': '← Move left', '← Move left': 'Move right →' };
function setMirror(on) { mirror = on; $('mirror').checked = on; $('stage').classList.toggle('mirror', on); lookAt(); try { localStorage.setItem('mirror', on ? '1' : ''); } catch {} }
$('mirror').onchange = () => setMirror($('mirror').checked);
try { setMirror(localStorage.getItem('mirror') === '1'); } catch {}
$('rotate').onclick = () => { spot = null; tell({ t: 'set', rotate: true }); };
$('flip').onclick = () => { light = lightAsked = false; caps = {}; spot = null; keys(); tell({ t: 'set', flip: true }); };
$('shot').onclick = () => { if (frozen) { const b = frozen; unfreeze(); return take(b); } if (busy || !source()) return; busy = true; keys(); setHint('Hold still…'); ask(); };
$('freeze').onclick = freeze;
let grab = null; $('stage').addEventListener('pointerdown', e => { if (frozen && look.s > 1) { grab = [e.clientX, e.clientY, look.x, look.y]; $('stage').setPointerCapture(e.pointerId); } });
$('stage').addEventListener('pointermove', e => { if (!grab) return; look.x = grab[2] + 100 * (e.clientX - grab[0]) / $('stage').clientWidth; look.y = grab[3] + 100 * (e.clientY - grab[1]) / $('stage').clientHeight; lookAt(); });
for (const n of ['pointerup', 'pointercancel']) $('stage').addEventListener(n, () => grab = null);
$('stage').onclick = e => { const f = source(); if (!f || !caps.focus || frozen || busy) return; const r = $('stage').getBoundingClientRect(), p = place(f.w, f.h, r.width, r.height), x = ((mirror ? r.right - e.clientX : e.clientX - r.left) - p.x) / (f.w * p.s), y = (e.clientY - r.top - p.y) / (f.h * p.s); if (x >= 0 && x <= 1 && y >= 0 && y <= 1) { spot = { x, y, at: Date.now() }; tell({ t: 'set', focus: [x, y] }); } };
// Shift counts only when it is pressed alone, because + needs Shift on many keyboards
let shiftAlone = false; addEventListener('keyup', e => { if (e.key === 'Shift' && shiftAlone && step === 'live' && !$('freeze').disabled) $('freeze').click(); shiftAlone = false; });
addEventListener('pointerdown', () => shiftAlone = false);
const LIVE = { ' ': 'shot', enter: 'shot', f: 'focus', l: 'light', r: 'rotate', m: 'mirror', t: 'showLines', b: 'showBox', p: 'showPic', '+': 'zIn', '=': 'zIn', q: 'zIn', arrowup: 'zIn', '-': 'zOut', a: 'zOut', arrowdown: 'zOut' };
const FIT = { enter: 'fitOk', ' ': 'fitOk', b: 'fitBest', q: 'fitIn', a: 'fitOut', '+': 'fitIn', '=': 'fitIn', '-': 'fitOut', x: 'fitR', z: 'fitL' }, NUDGE = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] };
addEventListener('keydown', e => { shiftAlone = e.key === 'Shift' && !e.ctrlKey && !e.altKey && !e.metaKey; if ((step !== 'live' && step !== 'fit') || e.ctrlKey || e.metaKey || e.altKey) return; const key = e.key.toLowerCase();
  if (step === 'fit' && NUDGE[key]) { e.preventDefault(); const k = (e.shiftKey ? 10 : 1) * fresh.img.width / 1000; return fitChange(1, 0, NUDGE[key][0] * k, NUDGE[key][1] * k); }
  if (step === 'live' && document.activeElement?.type === 'range' && key.startsWith('arrow')) return;
  const k = (step === 'live' ? LIVE : FIT)[key]; if (k) { e.preventDefault(); if (document.activeElement !== document.body) document.activeElement?.blur(); if (e.repeat && !/^(zIn|zOut|fitIn|fitOut|fitL|fitR)$/.test(k)) return; if (!$(k).disabled) $(k).click(); }
  else if (step === 'live' && /^[1-7]$/.test(e.key) && !$('gGlare').hidden) { $('glare').value = e.key; $('glare').oninput(); } });

// ---- fitting the earlier visit on the new photo ----
let fresh = null, fitDraw = 0; // fresh = { blob, img, r, info, cur, fitter, T, best, byHand }
function openFit() { go('fit'); $('fitAgain').textContent = anew(); $('fitTitle').textContent = `Alignment with visit ${prev.visit}`; $('fitKey').replaceChildren(legend(['sick', 'next', 'ok'].filter(x => prevRoles.includes(x)).map(x => ROLE[x]).concat([['Rectangle around the teeth of the last visit', R.FRAME], ['Teeth in the new photo', '#fff']]))); requestAnimationFrame(drawFitting); }
function drawFitting() { fitDraw = 0; if (step !== 'fit' || !fresh) return; const c = $('fitC'), F = fresh, W = c.clientWidth * (devicePixelRatio || 1), k = W / F.img.width; if (!W) return; c.width = W; c.height = F.img.height * k; const g = c.getContext('2d'), u = Math.max(c.width, c.height) / 900; g.drawImage(F.img, 0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 1.2 * u; g.setLineDash([4 * u, 4 * u]); for (const t of F.cur.teeth) { g.beginPath(); for (const [x, y] of t.outline) g.lineTo(x * c.width, y * c.height); g.closePath(); g.stroke(); } g.setLineDash([]);
  R.drawOverlay(g, prev, prevRoles, (x, y) => apply(F.T, x * prev.W, y * prev.H).map(v => v * k), u);
  R.drawFrame(g, corners(frameOf(prev)).map(([x, y]) => apply(F.T, x * prev.W, y * prev.H).map(v => v * k)), u);
  const m = F.fitter.measure(F.T); if (!F.best || m.all > F.best.v + 1e-6) F.best = { v: m.all, T: F.T }; const p = x => Math.round(100 * x) + '%';
  $('fitNow').textContent = p(m.all); $('fitNow').className = m.all >= GOOD_OVERLAP ? 'good' : m.all >= MIN_OVERLAP ? 'mid' : 'low'; $('fitTop').textContent = p(F.best.v); $('fitEach').textContent = m.teeth.filter(t => t.overlap != null).map(t => `${t.tooth} ${p(t.overlap)}`).join('   ');
  $('fitWord').textContent = m.all >= GOOD_OVERLAP ? 'Good alignment' : m.all >= MIN_OVERLAP ? 'Usable. You can proceed.' : 'Too low: this looks like other teeth or a very different view. Please take the photo again.'; $('fitBest').disabled = F.T === F.best.T; }
function fitChange(s, r, dx, dy, at) { const F = fresh; if (!F) return; F.T = change(F.T, at || F.fitter.centre(), s, r, dx, dy); F.byHand = true; if (!fitDraw) fitDraw = requestAnimationFrame(drawFitting); }
const fingers = new Map(), fc = $('fitC'); fc.addEventListener('pointerdown', e => { fingers.set(e.pointerId, [e.clientX, e.clientY]); fc.setPointerCapture(e.pointerId); });
fc.addEventListener('pointermove', e => { const o = fingers.get(e.pointerId); if (!o || !fresh) return; const n = [e.clientX, e.clientY], k = fresh.img.width / fc.clientWidth, other = [...fingers].find(([i]) => i !== e.pointerId)?.[1];
  if (!other) fitChange(1, 0, (n[0] - o[0]) * k, (n[1] - o[1]) * k); else { const a = [o[0] - other[0], o[1] - other[1]], b = [n[0] - other[0], n[1] - other[1]]; fitChange(Math.hypot(...b) / (Math.hypot(...a) || 1), Math.atan2(b[1], b[0]) - Math.atan2(a[1], a[0]), (n[0] - o[0]) * k / 2, (n[1] - o[1]) * k / 2); } fingers.set(e.pointerId, n); });
for (const n of ['pointerup', 'pointercancel']) fc.addEventListener(n, e => fingers.delete(e.pointerId));
fc.addEventListener('wheel', e => { e.preventDefault(); fitChange(Math.exp(-Math.sign(e.deltaY) * 0.01), 0, 0, 0); }, { passive: false });
$('fitIn').onclick = () => fitChange(1.01, 0, 0, 0); $('fitOut').onclick = () => fitChange(1 / 1.01, 0, 0, 0); $('fitL').onclick = () => fitChange(1, -Math.PI / 360, 0, 0); $('fitR').onclick = () => fitChange(1, Math.PI / 360, 0, 0);
$('fitBest').onclick = () => { fresh.T = fresh.best.T; drawFitting(); }; $('fitOk').onclick = () => { if (step === 'fit') finish(); }; $('fitAgain').onclick = () => $('again').click(); $('refit').onclick = openFit; addEventListener('resize', () => step === 'fit' && drawFitting());
$('fileShot').onclick = () => $('photoFile').click();
$('photoFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) photo(f); };
function photo(f) { if (!f.type.startsWith('image/')) return fail('This file is not a photo. Please choose a JPG or PNG photo.'); $('err').hidden = true; if (step === 'setup') person = $('person').value.trim(); camera = null; take(f, true); }

// ---- photo -> report ----
async function take(blob, own) {
  clearInterval(timer); go('work'); $('workTitle').textContent = prev ? 'Finding the teeth' : 'Analysing the photo'; $('workText').textContent = prev ? `The computer finds the teeth and fits the lines of visit ${prev.visit} on them.` : 'This takes some seconds. The first time is slower.'; tell({ t: 'mode', mode: 'wait' });
  try {
    await modelsReady; // the chosen model is known before the analysis
    let img = await createImageBitmap(blob); const k = Math.min(1, 1920 / Math.max(img.width, img.height));
    if (own) { const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) }), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height); blob = await R.jpg(c, 0.95); img = await createImageBitmap(blob); }
    const r = await findTeeth(img), now = new Date(), pad = n => String(n).padStart(2, '0'), date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const info = { visit: visits.length + 1, date, taken_at: now.toISOString(), taken_text: `${date} ${pad(now.getHours())}:${pad(now.getMinutes())}`, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, view: $('view').value, camera };
    fresh = { blob, img, r: null, info, cur: R.record(r, info) };
    if (prev && prev.teeth.length && fresh.cur.teeth.length) { const F = fresh; F.fitter = new Fitter(prev, F.cur); F.T = F.fitter.auto(); if (F.T) return openFit(); }
    await finish();
  } catch (e) { console.error(e); if (link && phoneHere) live(); else go(from); fail('The analysis did not work: ' + e.message + ' Please try again.'); }
}
async function finish() {
  try {
    if (!fresh.r) { go('work'); if (prev) { $('workTitle').textContent = 'Comparing the two visits'; $('workText').textContent = 'The AI looks for caries in the new photo and compares it with the earlier visit.'; } fresh.r = await findCaries(); }
    const { blob, img, r, info, fitter, T, byHand } = fresh, json = R.record(r, info);
    const ch = fitter && T ? compare(prev, json, T, fitter) : null; if (ch) { ch.json.alignment.fitted = byHand ? 'by hand' : 'automatic'; sameNumbers(json, ch.json); json.change = ch.json; }
    const inFrame = ch?.json.frame?.corners, teethKey = legend([['Tooth', '#00d6f0'], ['Frame', R.FRAME], ...Object.entries(R.COLOR)]), isCam = r.camKind !== 'probability', camName = isCam ? 'Grad-CAM' : 'Caries probability', camFile = isCam ? 'gradcam.jpg' : 'probability.jpg', camKey = el('small', isCam ? 'Red = areas that pushed the AI most to "caries"' : 'Red = the AI is most sure of caries here'), lines = R.drawContours(img, json, inFrame), cam = R.drawCam(img, json, r.cam, r.camSize), c = { json, pair: [], pics: [] };
    c.files = { 'original.jpg': blob, 'contours.jpg': await R.jpg(lines), [camFile]: await R.jpg(cam) };
    if (!ch) c.pics = [['Original photo', R.drawOriginal(img)], ['Contour lines', lines, teethKey], [camName, cam, camKey]];
    else { const old = R.mapVisit(prev, T, img.width, img.height), before = R.drawContours(R.warp(prevImg, T, img.width, img.height), old, inFrame), map = R.drawChange(img, ch.map), fit = R.drawFit(img, prev, prevRoles, T); c.old = old;
      c.pair = [[`Before: visit ${prev.visit}, ${prev.date}`, before, legend([...Object.entries(R.COLOR), ['Frame', R.FRAME]])], [`Now: visit ${info.visit}, ${info.date}`, lines, legend([...Object.entries(R.COLOR), ['Same frame', R.FRAME]])]];
      c.pics = [['What changed', map, legend(R.CHANGE.slice(1))], [`Alignment ${Math.round(100 * ch.json.tooth_overlap)}%`, fit, el('small', `Tooth lines of visit ${prev.visit} on the new photo`)], [camName + ' now', cam, camKey], [`Original photo, visit ${prev.visit}`, R.drawOriginal(prevImg)], [`Original photo, visit ${info.visit}`, R.drawOriginal(img)]];
      const oldCam = visits.at(-1).files[camFile]; if (oldCam) c.pics.splice(2, 0, [camName + ' before', R.drawOriginal(await createImageBitmap(oldCam)), camKey.cloneNode(true)]);
      Object.assign(c.files, { 'overlay.jpg': await R.jpg(fit), 'change.jpg': await R.jpg(map), 'earlier_aligned.jpg': await R.jpg(before) }); }
    cur = c; json.explanation = { text: R.plainText(json), source: 'built-in text' }; show();
  } catch (e) { console.error(e); if (link && phoneHere) live(); else go(from); fail('The analysis did not work: ' + e.message + ' Please try again.'); }
}
// A tooth keeps the number of the earlier visit; teeth that were not there get new numbers
function sameNumbers(v, c) { const to = new Map(c.teeth.map(t => [t.now, t.before])); let n = Math.max(...visits.flatMap(x => x.json.teeth.map(t => +t.tooth.slice(1))));
  for (const t of v.teeth) { if (!to.has(t.tooth)) to.set(t.tooth, 'T' + ++n); } for (const t of v.teeth) { t.tooth = to.get(t.tooth); t.sites.forEach((s, i) => s.site = `${t.tooth}-${i + 1}`); }
  for (const t of c.teeth) t.now = t.before; c.teeth.sort((a, b) => a.now.slice(1) - b.now.slice(1)); c.not_matched.now = c.not_matched.now.map(x => to.get(x)); }
function showSay() { const e = cur.json.explanation; $('say').textContent = e.text; $('sayBy').textContent = e.source === 'built-in text' ? '' : 'Written by an AI from the numbers only. No photo or name was sent.'; }
function rows(t, head, data) { t.replaceChildren(); const h = t.createTHead().insertRow(); head.forEach(x => h.append(el('th', x))); const b = t.createTBody(); for (const r of data) { const q = b.insertRow(); for (const x of r) { const c = q.insertCell(); if (R.COLOR[x]) { const i = el('i', null, 'sw'); i.style.background = R.COLOR[x]; c.append(i); } c.append(x); } } if (!data.length) { const c = b.insertRow().insertCell(); c.colSpan = head.length; c.textContent = 'None marked'; } }
function legend(items) { const s = el('small'); for (const [n, c] of items) { const i = el('i', null, 'sw'); i.style.background = c; s.append(i, n); } return s; }
function show() {
  go('report'); const v = cur.json, s = v.summary, c = v.change, bad = c && c.tooth_overlap < MIN_OVERLAP, more = c ? c.teeth.filter(t => t.result === 'more').map(t => t.now) : [], small = c ? c.teeth.filter(t => t.result === 'new small area').map(t => t.now) : [];
  $('rTitle').textContent = !s.teeth ? 'No teeth found' : bad ? 'The two photos cannot be compared' : more.length ? `Possible progression on ${more.join(', ')}` : c ? `No clear progression since visit ${c.from_visit}` + (c.teeth.some(t => t.result === 'cannot compare' && (t.before_sites || t.now_sites)) ? ' on the teeth that could be compared' : '') + (small.length ? `, but a new small area on ${small.join(', ')}` : '') : s.sites ? 'Possible caries found' : 'No caries marked'; $('rMeta').textContent = [person, v.view, `Visit ${v.visit}`, v.taken_text, `AI model: ${short(modelOf(v))}`].filter(Boolean).join('  ·  ');
  const w = !s.teeth ? 'No teeth were found. Move closer, use the light and take the photo again.' : prev && !c ? `No comparison with visit ${prev.visit}: the teeth could not be matched. Please take the photo again.` : c && !c.reliable ? `The alignment is only ${Math.round(100 * c.tooth_overlap)}%. ${bad ? 'These are probably other teeth. Please take the photo again.' : 'The comparison is less reliable. You can correct the alignment or take the photo again.'}` : ''; const mix = c && modelOf(prev) !== modelOf(v) ? `The two visits used different AI models (${short(modelOf(prev))} and ${short(modelOf(v))}). A part of the change can come from the model.` : '', all = [w, mix].filter(Boolean).join(' '); $('rWarn').textContent = all; $('rWarn').hidden = !all;
  const q = c?.same_teeth, arrow = (a, b, u = '') => a === b ? a + u : `${a}${u} → ${b}${u}`;
  $('nums').replaceChildren(...(c ? [[Math.round(100 * c.tooth_overlap) + '%', 'alignment'], [q.teeth, 'teeth compared'], [arrow(q.before_sites, q.now_sites), 'caries sites on these teeth'], [arrow(q.before_percent, q.now_percent, '%'), 'of their surface'], ...(c.frame ? [[arrow(c.frame.before_percent, c.frame.now_percent, '%'), 'of the same frame']] : [])] : [[s.teeth, 'teeth seen'], [s.sites, 'possible caries sites'], [s.area_percent + '%', 'of visible tooth surface'], [s.highest_stage === 'none' ? '–' : s.highest_stage, 'highest stage']]).map(([b, t]) => { const d = el('div'); d.append(el('b', String(b)), t); return d; }));
  showSay(); const card = ([t, p, key]) => { const f = el('figure'), h = el('figcaption', t); if (key) h.append(key); p.onclick = () => f.classList.toggle('big'); f.append(p, h); return f; };
  $('pair').replaceChildren(...cur.pair.map(card)); $('pair').hidden = !c; $('pics').replaceChildren(...cur.pics.map(card));
  $('refit').hidden = !c; $('changeBox').hidden = !c; if (c) { $('chTitle').textContent = `Tooth by tooth: visit ${c.from_visit} and visit ${c.to_visit}`; const old = new Map(cur.old.teeth.map(t => [t.tooth, t])), now = new Map(v.teeth.map(t => [t.tooth, t]));
    rows($('chTab'), ['Tooth', 'Before', 'Now', 'Change', 'Stage', 'Result'], c.teeth.filter(t => t.before_sites || t.now_sites).map(t => { const b = R.toothBox([old.get(t.before), now.get(t.now)], v.W, v.H), see = (i, text) => { const d = el('div', null, 'look'); d.append(R.crop(cur.pair[i][1], b), el('span', text)); return d; };
      return [t.now, see(0, t.before_percent + '%'), see(1, t.now_percent + '%'), (t.change_points > 0 ? '+' : '') + t.change_points + ' points', t.before_stage === t.now_stage ? t.now_stage : `${t.before_stage} → ${t.now_stage}`, t.result]; }));
    $('chNote').textContent = `The earlier photo is turned and resized, so that both pictures show the same view. Changes up to ${c.limit_points} points can be measurement error, so they are not counted.` + (c.not_matched.now.length + c.not_matched.before.length ? ` Teeth that are not in both photos are left out (${c.not_matched.now.length} new, ${c.not_matched.before.length} earlier).` : ''); }
  $('sitesTitle').textContent = c ? `Possible caries sites now (visit ${v.visit})` : 'Possible caries sites'; rows($('sites'), R.SITE_HEAD, R.siteRows(v));
  $('toPhone').hidden = !(link?.open && phoneHere); $('again').hidden = false; $('again').textContent = anew();
}
async function zip(b) { const t = b.textContent; b.disabled = true; b.textContent = 'Preparing…'; try { cur.files['report.jpg'] = await R.jpg(R.drawReport(cur.json, person, [...cur.pair, ...cur.pics], cur.json.explanation.text)); return await R.makeZip(person, [...visits, cur]); } finally { b.disabled = false; b.textContent = t; } }
const give = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
$('save').onclick = async () => { const z = await zip($('save')); give(z.blob, z.name); };
$('data').onclick = async () => give(await R.dataFile(person, [...visits, cur]), R.fileName(person, cur.json, '_data.xlsx'));
$('toPhone').onclick = async () => { const b = $('toPhone'), z = await zip(b); b.disabled = true; b.textContent = 'Sending…'; try { await link.send({ t: 'zip', name: z.name }, z.blob); b.textContent = 'Sent: press Save on the phone'; } catch { b.textContent = 'Not sent. Try again'; } b.disabled = false; };
$('again').onclick = () => { if (link?.open && phoneHere) live(); else if (from !== 'pair') go(from); else { link?.end(); link = null; phoneHere = false; pair(); } };
const anew = () => link?.open && phoneHere || from === 'pair' ? 'Take the photo again' : 'Use another photo';
$('fresh').onclick = () => { reset(); $('person').value = ''; go('start'); };
addEventListener('pagehide', () => link?.end());
go('start');
