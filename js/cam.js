// Second device: camera only. All buttons are on the first device.
import { Link } from './link.js';
import { place } from './geometry.js';
const $ = id => document.getElementById(id), video = $('video'), say = t => $('text').textContent = t, sleep = ms => new Promise(r => setTimeout(r, ms));
const [room, key] = location.hash.slice(1).split('.');
let stream, track, mode = 'wait', facing = 'environment', ghost = null, zipBlob, lock, failedAt = 0, stopLive = 0;
if (!/^[a-z0-9]{12}$/.test(room || '') || !key) say('Please scan the QR code on the first device again.');
else {
  const link = new Link(room, key, 'c', { msg, state: s => {
    if (s === 'ended') { stopCam(); say('This check is closed. You can close this page.'); }
    if (s === 'direct') failedAt = 0;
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
    say('Point the camera at the teeth.'); caps(); live(++stopLive); await link.offer(stream);
  }
  function stopCam(keep) { stopLive++; stream?.getTracks().forEach(t => t.stop()); stream = track = null; video.srcObject = null; if (!keep) lock?.release?.().catch(() => {}); $('over').getContext('2d').clearRect(0, 0, 1e4, 1e4); }
  function caps() { const c = track?.getCapabilities?.() || {}, s = track?.getSettings?.() || {};
    link.send({ t: 'caps', zoom: c.zoom?.max > c.zoom?.min ? { min: c.zoom.min, max: c.zoom.max, now: s.zoom } : null, light: !!c.torch, ev: c.exposureCompensation?.min < 0 ? c.exposureCompensation.min : null, focus: !!c.focusMode?.length, w: video.videoWidth, h: video.videoHeight }).catch(() => {}); }
  async function control(m) {
    if (m.flip) { facing = facing === 'environment' ? 'user' : 'environment'; return openCam(); }
    if (!track) return; const c = track.getCapabilities?.() || {}, a = {};
    if (m.zoom && c.zoom) a.zoom = Math.min(c.zoom.max, Math.max(c.zoom.min, m.zoom));
    if ('light' in m && c.torch) a.torch = m.light;
    if ('ev' in m && c.exposureCompensation) { a.exposureCompensation = Math.max(c.exposureCompensation.min, m.ev); if (c.exposureMode?.includes('continuous')) a.exposureMode = 'continuous'; }
    if (m.focus && c.focusMode) { a.focusMode = ['single-shot', 'continuous'].find(x => c.focusMode.includes(x)); if ('pointsOfInterest' in c || navigator.mediaDevices.getSupportedConstraints().pointsOfInterest) a.pointsOfInterest = [{ x: m.focus[0], y: m.focus[1] }]; }
    try { for (const [k, v] of Object.entries(a)) await track.applyConstraints({ advanced: [{ [k]: v, ...(k === 'pointsOfInterest' && a.focusMode ? { focusMode: a.focusMode } : {}) }] }); } catch (e) { console.warn(e); }
    if (m.focus && c.focusMode?.includes('continuous')) setTimeout(() => track?.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}), 4000);
  }
  // Tells the user when the network blocks the direct video
  async function live(id) { await sleep(20000); if (id === stopLive && !link.direct && link.open) say('This network blocks the video. Put both devices on the same Wi-Fi, or use the hotspot of the phone.'); }
  // The sharpest of 4 pictures, exactly what is on the screen
  async function shoot() {
    if (!video.videoWidth) return link.send({ t: 'noshot' }); say('Hold still…'); let best = null, bs = -1;
    const q = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    for (let k = 0; k < 4; k++) { const c = document.createElement('canvas'), W = c.width = video.videoWidth, H = c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0);
      const w = q.canvas.width = 320, h = q.canvas.height = Math.round(320 * H / W); q.drawImage(c, W * 0.2, H * 0.2, W * 0.6, H * 0.6, 0, 0, w, h); const d = q.getImageData(0, 0, w, h).data; let s = 0, n = 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = (y * w + x) * 4 + 1, l = 4 * d[i] - d[i - 4] - d[i + 4] - d[i - 4 * w] - d[i + 4 * w]; s += l * l; n++; }
      if (s / n > bs) { bs = s / n; best = c; } await sleep(90); }
    const b = await new Promise(r => best.toBlob(r, 'image/jpeg', 0.95)), z = track?.getSettings?.() || {};
    try { say('Sending the photo…'); await link.send({ t: 'photo', camera: { width: best.width, height: best.height, zoom: z.zoom ?? null, light: z.torch ?? null, exposure_compensation: z.exposureCompensation ?? null, sharpness: +bs.toFixed(1) } }, b); say('Done. Look at the first device.'); } catch { say('Sending failed. Press Capture again.'); }
  }
  function drawGhost(ok) { const c = $('over'), g = c.getContext('2d'), d = devicePixelRatio || 1, w = c.width = innerWidth * d, h = c.height = innerHeight * d; if (!ghost || !video.videoWidth) return;
    const f = place(video.videoWidth, video.videoHeight, w, h), p = place(ghost.W, ghost.H, video.videoWidth, video.videoHeight); g.lineWidth = 2 * d; g.strokeStyle = ok ? '#20c554' : '#fff';
    for (const o of ghost.teeth) { g.beginPath(); for (const [x, y] of o) g.lineTo(f.x + f.s * (p.x + p.s * x * ghost.W), f.y + f.s * (p.y + p.s * y * ghost.H)); g.closePath(); g.stroke(); } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && mode === 'live' && (!track || track.readyState === 'ended' || track.muted)) openCam(); });
}
