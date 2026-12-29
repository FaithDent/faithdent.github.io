// Second device: camera only. All buttons are on the first device.
import { Link } from './link.js?v=15';
import { place } from './geometry.js?v=15';
const $ = id => document.getElementById(id), video = $('video'), say = t => $('text').textContent = t, sleep = ms => new Promise(r => setTimeout(r, ms));
const [room, key] = location.hash.slice(1).split('.');
let stream, track, mode = 'wait', facing = 'environment', ghost = null, see = { lines: true, box: true }, zipBlob, lock, failedAt = 0, stopLive = 0, want = {}, digital = 1, rot = 0, sending = null, noLight = false;
if (!/^[a-z0-9]{12}$/.test(room || '') || !key) say('Please scan the QR code on the first device again.');
else {
  const link = new Link(room, key, 'c', { msg, state: s => {
    if (s === 'ended') { stopCam(); say('This check is closed. You can close this page.'); }
    if (s === 'direct') { failedAt = 0; caps(); }
    if ((s === 'failed' || s === 'lost' || s === 'disconnected') && mode === 'live' && !failedAt) { failedAt = Date.now(); setTimeout(() => { if (!link.direct && mode === 'live' && link.open) link.offer(picture()); failedAt = 0; }, 6000); }
  } });
  link.ready.then(() => link.send({ t: 'hello' }, null, { web: true })).then(() => link.offer(null)).catch(() => say('No connection. Check the internet and scan again.'));

  async function msg(m, bytes) {
    if (m.t === 'mode') { mode = m.mode; ghost = m.ghost || null; see = m.see || see; $('pick').hidden = mode !== 'zip'; $('save').hidden = $('light').hidden = true;
      if (mode === 'live') await openCam(); else { stopCam(); if (mode === 'zip') say('Choose the ZIP file of your earlier visit.'); if (mode === 'wait') say('Look at the first device.'); } }
    if (m.t === 'hint') { say(m.text); drawGhost(m.ok); }
    if (m.t === 'see') { see = m; drawGhost(false); }
    if (m.t === 'set') control(m);
    if (m.t === 'shot') shoot();
    if (m.t === 'zip') { zipBlob = new Blob([bytes], { type: 'application/zip' }); $('save').dataset.name = m.name; $('save').hidden = false; say('Your file is ready.'); }
  }
  $('pick').onclick = () => $('zip').click();
  $('zip').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 100e6) return say('This file is too large.'); say('Sending the file…'); try { await link.send({ t: 'zipup' }, f); say('Sent. Look at the first device.'); } catch { say('Sending failed. Please try again.'); } };
  $('save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(zipBlob); a.download = $('save').dataset.name; a.click(); say('Saved. Keep this file for your next visit.'); };
  $('start').onclick = openCam;

  async function openCam() {
    stopCam(true); say('Please allow the camera.'); $('start').hidden = true;
    if (!navigator.mediaDevices?.getUserMedia) return say('This browser has no camera access. Open the link in Chrome or Safari, with https.');
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } }); }
    catch (e) { $('start').hidden = false; return say(e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for this page, then press the button.' : 'The camera could not start. Close other camera apps, then press the button.'); }
    track = stream.getVideoTracks()[0]; video.srcObject = stream; await video.play().catch(() => {});
    try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    want = {}; digital = 1; noLight = false; await bestCamera();
    $('light').hidden = false; $('light').textContent = 'Turn the light on'; say('Point the camera at the teeth.'); const id = ++stopLive; live(id); await link.offer(picture());
    for (const ms of [300, 1500, 3500]) setTimeout(() => id === stopLive && caps(), ms); // some phones know their light and zoom only after a moment
  }
  function stopCam(keep) { stopLive++; sending = null; made?.getTracks().forEach(t => t.stop()); made = null; stream?.getTracks().forEach(t => t.stop()); stream = track = null; video.srcObject = null; if (!keep) lock?.release?.().catch(() => {}); $('over').getContext('2d').clearRect(0, 0, 1e4, 1e4); }
  // Phones have several rear cameras; only one may have the light. Take the one with light (and zoom).
  async function bestCamera() {
    await sleep(400); const has = () => { const c = track.getCapabilities?.() || {}; return (c.torch ? 2 : 0) + (c.zoom ? 1 : 0); };
    if (facing !== 'environment' || has() >= 2 || !/Android/i.test(navigator.userAgent)) return;
    const mine = track.getSettings().deviceId, open = id => navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
    const use = async st => { stream = st; track = st.getVideoTracks()[0]; video.srcObject = st; await video.play().catch(() => {}); };
    const all = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'videoinput' && /back|rear|environment/i.test(d.label) && d.deviceId !== mine).sort((a, b) => /camera2? 0\b/i.test(b.label) - /camera2? 0\b/i.test(a.label)).slice(0, 3);
    for (const d of all) { track.stop(); try { await use(await open(d.deviceId)); await sleep(400); if (has() >= 2) return; } catch {} }
    if (all.length) { track.stop(); try { await use(await open(mine)); } catch {} }
  }
  function caps() { if (!track) return; const c = track.getCapabilities?.() || {}, s = track.getSettings?.() || {}, hw = c.zoom?.max > c.zoom?.min;
    link.send({ t: 'caps', zoom: hw ? { min: c.zoom.min, max: c.zoom.max, now: s.zoom ?? want.zoom ?? 1 } : { min: 1, max: 4, now: digital, digital: true }, light: !noLight, lightOn: !noLight && !!want.torch, ev: c.exposureCompensation?.min < 0 ? c.exposureCompensation.min : null,
      focus: !!c.focusMode?.length, point: 'pointsOfInterest' in c || !!navigator.mediaDevices.getSupportedConstraints().pointsOfInterest, held: !!want.pointsOfInterest, w: video.videoWidth, h: video.videoHeight }).catch(() => {}); }
  // All wishes are applied together: a phone forgets the light when only the zoom is set
  async function control(m) {
    if (m.flip) { facing = facing === 'environment' ? 'user' : 'environment'; return openCam(); }
    if (!track) return; const c = track.getCapabilities?.() || {};
    if (m.zoom) { if (c.zoom?.max > c.zoom?.min) want.zoom = Math.min(c.zoom.max, Math.max(c.zoom.min, m.zoom)); else { digital = Math.min(4, Math.max(1, m.zoom)); await show(); } }
    if (m.rotate) { rot = (rot + 90) % 360; await show(); }
    if ('light' in m) return setLight(m.light);
    if ('ev' in m && c.exposureCompensation) { want.exposureCompensation = Math.max(c.exposureCompensation.min, m.ev); if (c.exposureMode?.includes('continuous')) want.exposureMode = 'continuous'; }
    if (m.focus && c.focusMode) { want.pointsOfInterest = [toCamera(...m.focus)]; if (c.focusMode.includes('continuous')) await apply({ ...want, focusMode: 'continuous' }); want.focusMode = c.focusMode.includes('single-shot') ? 'single-shot' : 'continuous'; }
    if (m.auto) { delete want.pointsOfInterest; if (c.focusMode?.includes('continuous')) want.focusMode = 'continuous'; else delete want.focusMode; }
    await apply(want); caps();
  }
  async function apply(w) { if (!Object.keys(w).length) return;
    try { await track.applyConstraints({ advanced: [w] }); }
    catch { const one = []; for (const [k, v] of Object.entries(w)) { one.push({ [k]: v }); await track?.applyConstraints({ advanced: one }).catch(() => one.pop()); } } }
  // The light is tried even when the browser does not list it; what the camera says afterwards counts
  async function setLight(on) {
    if (!track) return; want.torch = on; let ok = true;
    try { await track.applyConstraints({ advanced: [want] }); } catch { try { await track.applyConstraints({ advanced: [{ torch: on }] }); } catch { ok = false; } }
    await sleep(150); const s = track?.getSettings?.() || {}, c = track?.getCapabilities?.() || {};
    if (on && (!ok || s.torch === false || (!('torch' in s) && !c.torch))) { noLight = true; delete want.torch; }
    $('light').textContent = noLight ? 'Light not possible here' : want.torch ? 'Turn the light off' : 'Turn the light on'; $('light').disabled = noLight; if (noLight) say('This browser cannot switch on the flash light.'); caps();
  }
  $('light').onclick = () => setLight(!want.torch);

  // ---- the picture that is sent: always landscape ----
  // Part of the camera picture (after turning) that is used: all of it when it is wide, else the middle at 4:3; smaller with zoom
  function part() { const side = rot % 180, w = side ? video.videoHeight : video.videoWidth, h = side ? video.videoWidth : video.videoHeight, H = h > w ? w * 3 / 4 : h; return { w, h, W: w / digital, H: H / digital, full: { w, h: H } }; }
  function cut(g, W, H) { const p = part(), k = W / p.W; g.save(); g.translate(W / 2, H / 2); g.rotate(rot * Math.PI / 180); g.scale(k, k); g.drawImage(video, -video.videoWidth / 2, -video.videoHeight / 2); g.restore(); }
  function toCamera(x, y) { const p = part(), a = -rot * Math.PI / 180, X = (x - 0.5) * p.W, Y = (y - 0.5) * p.H, clamp = v => Math.min(1, Math.max(0, v)); return { x: clamp(0.5 + (X * Math.cos(a) - Y * Math.sin(a)) / video.videoWidth), y: clamp(0.5 + (X * Math.sin(a) + Y * Math.cos(a)) / video.videoHeight) }; }
  const plain = () => rot === 0 && digital === 1 && video.videoWidth >= video.videoHeight;
  const pic = $('pic'), pg = pic.getContext('2d', { alpha: false }); let made = null;
  function picture() { // stream for the first device
    $('turn').hidden = rot !== 0 || video.videoWidth >= video.videoHeight; pic.hidden = plain(); video.style.visibility = plain() ? '' : 'hidden';
    if (plain()) { sending = null; made?.getTracks().forEach(t => t.stop()); made = null; return stream; }
    size(); if (!sending) { const me = sending = {}, draw = () => { if (sending !== me) return; if (video.videoWidth) { size(); cut(pg, pic.width, pic.height); } requestAnimationFrame(draw); }; draw(); }
    return made ||= pic.captureStream(24);
  }
  function size() { const f = part().full, k = Math.min(1, 1280 / f.w), w = 2 * Math.round(f.w * k / 2), h = 2 * Math.round(f.h * k / 2); if (pic.width !== w || pic.height !== h) { pic.width = w; pic.height = h; } }
  async function show() { if (track) await link.swapTrack(picture().getVideoTracks()[0]); }
  video.addEventListener('resize', () => { if (track && mode === 'live') show(); }); // the phone was turned
  // Tells the user when the network blocks the direct video
  async function live(id) { await sleep(20000); if (id === stopLive && !link.direct && link.open) say('This network blocks the video. Put both devices on the same Wi-Fi, or use the hotspot of the phone.'); }
  // The sharpest of 4 pictures, exactly what is on the screen
  async function shoot() {
    if (!video.videoWidth) return link.send({ t: 'noshot' }); say('Hold still…'); let best = null, bs = -1;
    const q = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    for (let k = 0; k < 4; k++) { const c = document.createElement('canvas'), f = part().full, W = c.width = Math.round(f.w / Math.min(digital, 1.5)), H = c.height = Math.round(f.h / Math.min(digital, 1.5)); cut(c.getContext('2d'), W, H);
      const w = q.canvas.width = 320, h = q.canvas.height = Math.round(320 * H / W); q.drawImage(c, W * 0.2, H * 0.2, W * 0.6, H * 0.6, 0, 0, w, h); const d = q.getImageData(0, 0, w, h).data; let s = 0, n = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * 4 + 1, l = 4 * d[i] - d[i - 4] - d[i + 4] - d[i - 4 * w] - d[i + 4 * w]; s += l * l; n++; }
      if (s / n > bs) { bs = s / n; best = c; } await sleep(90); }
    const b = await new Promise(r => best.toBlob(r, 'image/jpeg', 0.95)), z = track?.getSettings?.() || {};
    try { say('Sending the photo…'); await link.send({ t: 'photo', camera: { width: best.width, height: best.height, zoom: digital > 1 ? +digital.toFixed(2) : z.zoom ?? null, digital_zoom: digital > 1, light: !!want.torch, turned_degrees: rot, exposure_compensation: z.exposureCompensation ?? null, sharpness: +bs.toFixed(1) } }, b); say('Done. Look at the first device.'); } catch { say('Sending failed. Press Capture again.'); }
  }
  function drawGhost(ok) { const c = $('over'), g = c.getContext('2d'), d = devicePixelRatio || 1, w = c.width = c.clientWidth * d, h = c.height = c.clientHeight * d; if (!ghost || !video.videoWidth) return;
    const o = part().full, f = place(o.w, o.h, w, h), p = place(ghost.W, ghost.H, o.w, o.h); const C = { sick: '#ff3b30', next: '#2f8cff', ok: '#34c759' }, at = ([x, y]) => [f.x + f.s * (p.x + p.s * x * ghost.W), f.y + f.s * (p.y + p.s * y * ghost.H)]; g.globalAlpha = 0.6;
    if (see.box && ghost.box?.length) { g.beginPath(); for (const q of ghost.box) g.lineTo(...at(q)); g.closePath(); g.lineWidth = 2.4 * d; g.strokeStyle = '#a97bff'; g.stroke(); }
    if (see.lines)
    ghost.teeth.forEach((q, i) => { const k = ghost.roles?.[i] || 'ok'; g.beginPath(); for (const [x, y] of q) g.lineTo(f.x + f.s * (p.x + p.s * x * ghost.W), f.y + f.s * (p.y + p.s * y * ghost.H)); g.closePath(); g.lineWidth = (k === 'ok' ? 1.2 : 2.4) * d; g.strokeStyle = C[k]; g.stroke(); }); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && mode === 'live' && (!track || track.readyState === 'ended' || track.muted)) openCam(); });
}
