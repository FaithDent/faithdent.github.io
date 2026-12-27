// Second device: camera only. All buttons are on the first device.
import { Link } from './link.js?v=2';
import { place } from './geometry.js?v=2';
const $ = id => document.getElementById(id), video = $('video'), say = t => $('text').textContent = t, sleep = ms => new Promise(r => setTimeout(r, ms));
const [room, key] = location.hash.slice(1).split('.');
let stream, track, mode = 'wait', facing = 'environment', ghost = null, zipBlob, lock, failedAt = 0, stopLive = 0, want = {}, digital = 1, crop = null, focusRun = 0;
if (!/^[a-z0-9]{12}$/.test(room || '') || !key) say('Please scan the QR code on the first device again.');
else {
  const link = new Link(room, key, 'c', { msg, state: s => {
    if (s === 'ended') { stopCam(); say('This check is closed. You can close this page.'); }
    if (s === 'direct') { failedAt = 0; caps(); }
    if ((s === 'failed' || s === 'lost' || s === 'disconnected') && mode === 'live' && !failedAt) { failedAt = Date.now(); setTimeout(() => { if (!link.direct && mode === 'live' && link.open) link.offer(stream); failedAt = 0; }, 6000); }
  } });
  link.ready.then(() => link.send({ t: 'hello' }, null, { web: true })).then(() => link.offer(null)).catch(() => say('No connection. Check the internet and scan again.'));

  async function msg(m, bytes) {
    if (m.t === 'mode') { mode = m.mode; ghost = m.ghost || null; $('pick').hidden = mode !== 'zip'; $('save').hidden = true;
      if (mode === 'live') await openCam(); else { stopCam(); if (mode === 'zip') say('Choose the ZIP file of your earlier visit.'); if (mode === 'wait') say('Look at the first device.'); } }
    if (m.t === 'hint') { say(m.text); drawGhost(m.ok); }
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
    want = {}; digital = 1; crop = null; video.style.transform = ''; await bestCamera();
    say('Point the camera at the teeth.'); const id = ++stopLive; live(id); await link.offer(stream);
    for (const ms of [300, 1500, 3500]) setTimeout(() => id === stopLive && caps(), ms); // some phones know their light and zoom only after a moment
  }
  function stopCam(keep) { stopLive++; stream?.getTracks().forEach(t => t.stop()); stream = track = null; video.srcObject = null; if (!keep) lock?.release?.().catch(() => {}); $('over').getContext('2d').clearRect(0, 0, 1e4, 1e4); }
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
    link.send({ t: 'caps', zoom: hw ? { min: c.zoom.min, max: c.zoom.max, now: s.zoom ?? want.zoom ?? 1 } : { min: 1, max: 4, now: digital, digital: true }, light: !!c.torch, lightOn: !!(s.torch ?? want.torch), ev: c.exposureCompensation?.min < 0 ? c.exposureCompensation.min : null,
      focus: !!c.focusMode?.length, point: 'pointsOfInterest' in c || !!navigator.mediaDevices.getSupportedConstraints().pointsOfInterest, held: !!want.pointsOfInterest, w: video.videoWidth, h: video.videoHeight }).catch(() => {}); }
  // All wishes are applied together: a phone forgets the light when only the zoom is set
  async function control(m) {
    if (m.flip) { facing = facing === 'environment' ? 'user' : 'environment'; return openCam(); }
    if (!track) return; const c = track.getCapabilities?.() || {};
    if (m.zoom) { if (c.zoom?.max > c.zoom?.min) want.zoom = Math.min(c.zoom.max, Math.max(c.zoom.min, m.zoom)); else await zoomPicture(Math.min(4, Math.max(1, m.zoom))); }
    if ('light' in m && c.torch) want.torch = m.light;
    if ('ev' in m && c.exposureCompensation) { want.exposureCompensation = Math.max(c.exposureCompensation.min, m.ev); if (c.exposureMode?.includes('continuous')) want.exposureMode = 'continuous'; }
    if (m.focus && c.focusMode) { const [x, y] = m.focus.map(v => digital > 1 ? 0.5 + (v - 0.5) / digital : v); want.pointsOfInterest = [{ x, y }]; if (c.focusMode.includes('continuous')) await apply({ ...want, focusMode: 'continuous' }); want.focusMode = c.focusMode.includes('single-shot') ? 'single-shot' : 'continuous'; }
    if (m.auto) { delete want.pointsOfInterest; if (c.focusMode?.includes('continuous')) want.focusMode = 'continuous'; else delete want.focusMode; }
    await apply(want); caps();
  }
  async function apply(w) { if (!Object.keys(w).length) return;
    try { await track.applyConstraints({ advanced: [w] }); }
    catch { const one = []; for (const [k, v] of Object.entries(w)) { one.push({ [k]: v }); await track?.applyConstraints({ advanced: one }).catch(() => one.pop()); } } }
  // Zoom for phones whose browser has no camera zoom: the middle of the picture is sent, larger
  async function zoomPicture(z) {
    digital = z; video.style.transform = z > 1 ? `scale(${z})` : '';
    if (z <= 1) { crop = null; await link.swapTrack(track); return; }
    if (crop) return; const c = crop = document.createElement('canvas'), g = c.getContext('2d'), id = stopLive; c.width = video.videoWidth; c.height = video.videoHeight;
    const draw = () => { if (crop !== c || id !== stopLive) return; cut(g, c.width, c.height); requestAnimationFrame(draw); }; draw();
    await link.swapTrack(c.captureStream(24).getVideoTracks()[0]);
  }
  const cut = (g, W, H) => { const w = video.videoWidth / digital, h = video.videoHeight / digital; g.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, 0, 0, W, H); };
  // Tells the user when the network blocks the direct video
  async function live(id) { await sleep(20000); if (id === stopLive && !link.direct && link.open) say('This network blocks the video. Put both devices on the same Wi-Fi, or use the hotspot of the phone.'); }
  // The sharpest of 4 pictures, exactly what is on the screen
  async function shoot() {
    if (!video.videoWidth) return link.send({ t: 'noshot' }); say('Hold still…'); let best = null, bs = -1;
    const q = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    for (let k = 0; k < 4; k++) { const c = document.createElement('canvas'), W = c.width = Math.round(video.videoWidth / Math.min(digital, 1.5)), H = c.height = Math.round(video.videoHeight / Math.min(digital, 1.5)); cut(c.getContext('2d'), W, H);
      const w = q.canvas.width = 320, h = q.canvas.height = Math.round(320 * H / W); q.drawImage(c, W * 0.2, H * 0.2, W * 0.6, H * 0.6, 0, 0, w, h); const d = q.getImageData(0, 0, w, h).data; let s = 0, n = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * 4 + 1, l = 4 * d[i] - d[i - 4] - d[i + 4] - d[i - 4 * w] - d[i + 4 * w]; s += l * l; n++; }
      if (s / n > bs) { bs = s / n; best = c; } await sleep(90); }
    const b = await new Promise(r => best.toBlob(r, 'image/jpeg', 0.95)), z = track?.getSettings?.() || {};
    try { say('Sending the photo…'); await link.send({ t: 'photo', camera: { width: best.width, height: best.height, zoom: digital > 1 ? +digital.toFixed(2) : z.zoom ?? null, digital_zoom: digital > 1, light: z.torch ?? null, exposure_compensation: z.exposureCompensation ?? null, sharpness: +bs.toFixed(1) } }, b); say('Done. Look at the first device.'); } catch { say('Sending failed. Press Capture again.'); }
  }
  function drawGhost(ok) { const c = $('over'), g = c.getContext('2d'), d = devicePixelRatio || 1, w = c.width = innerWidth * d, h = c.height = innerHeight * d; if (!ghost || !video.videoWidth) return;
    const f = place(video.videoWidth, video.videoHeight, w, h), p = place(ghost.W, ghost.H, video.videoWidth, video.videoHeight); g.lineWidth = 2 * d; g.strokeStyle = ok ? '#20c554' : '#fff';
    for (const o of ghost.teeth) { g.beginPath(); for (const [x, y] of o) g.lineTo(f.x + f.s * (p.x + p.s * x * ghost.W), f.y + f.s * (p.y + p.s * y * ghost.H)); g.closePath(); g.stroke(); } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && mode === 'live' && (!track || track.readyState === 'ended' || track.muted)) openCam(); });
}
