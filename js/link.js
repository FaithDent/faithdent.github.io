// Connection between the two devices: direct (WebRTC). Free public message services (config.js) only help them
// find each other; what passes there is encrypted with the key that is only in the QR code.
import { MEETING_POINTS, STUN } from './config.js?v=17';
const enc = new TextEncoder(), dec = new TextDecoder();
const DC_PIECE = 16000, WEB_PIECE = 60000;
const b64 = { to: b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  from: s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) };
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function newRoom() {
  const room = Array.from(crypto.getRandomValues(new Uint8Array(12)), v => 'abcdefghijkmnpqrstuvwxyz23456789'[v & 31]).join('');
  return { room, key: b64.to(crypto.getRandomValues(new Uint8Array(16))) };
}

export class Link {
  /** me: 'h' = host (display), 'c' = camera. on: {msg(obj, bytes), track(stream), state(text)} */
  constructor(room, key, me, on) {
    Object.assign(this, { room, me, on, to: me === 'h' ? 'c' : 'h', open: true, parts: new Map(), nextId: 1 });
    this.ready = crypto.subtle.importKey('raw', b64.from(key), 'AES-GCM', false, ['encrypt', 'decrypt']).then(k => { this.key = k; return this.meet(); });
  }
  get direct() { return this.dc?.readyState === 'open'; }

  // ---- messages: [length of json][json][bytes], cut into pieces of [id][index][count][data] ----
  async send(obj, bytes, { live = false, web = false } = {}) {
    const j = enc.encode(JSON.stringify(obj)), b = bytes ? new Uint8Array(bytes instanceof Blob ? await bytes.arrayBuffer() : bytes) : new Uint8Array(0);
    const all = new Uint8Array(4 + j.length + b.length); new DataView(all.buffer).setUint32(0, j.length); all.set(j, 4); all.set(b, 4 + j.length);
    if (!web && all.length > WEB_PIECE) for (let k = 0; !this.direct; k++) { if (k > 250 || !this.open) throw new Error('no direct connection'); await sleep(100); } // photos and files never use the public services
    const direct = this.direct && !web, size = direct ? DC_PIECE : WEB_PIECE, n = Math.ceil(all.length / size), id = this.nextId++;
    // one long message at a time, so that the order is kept
    const job = (this.queue || Promise.resolve()).then(async () => {
      for (let i = 0; i < n; i++) {
        const d = all.subarray(i * size, (i + 1) * size), p = new Uint8Array(12 + d.length), v = new DataView(p.buffer);
        v.setUint32(0, id); v.setUint32(4, i); v.setUint32(8, n); p.set(d, 12);
        if (direct) {
          while (this.direct && this.dc.bufferedAmount > 1e6) await sleep(15);
          if (!this.direct) throw new Error('connection lost');
          this.dc.send(p);
        } else await this.post(p, live);
      }
    });
    this.queue = job.catch(() => {});
    return job;
  }
  async post(p) {
    await this.ready;
    const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, p));
    const body = new Uint8Array(12 + c.length); body.set(iv); body.set(c, 12);
    for (const m of this.mq) m.publish(`faithlab/${this.room}/${this.to}`, body, { qos: 1 });
  }
  take(p) {
    const v = new DataView(p.buffer, p.byteOffset, p.byteLength), id = v.getUint32(0), i = v.getUint32(4), n = v.getUint32(8);
    if (!n || i >= n || n > 6000) return;
    const m = this.parts.get(id) || { n, got: 0, a: [] };
    if (!m.a[i]) { m.a[i] = p.subarray(12); m.got++; } this.parts.set(id, m);
    if (m.got < m.n) return;
    this.parts.delete(id);
    const all = new Uint8Array(m.a.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of m.a) { all.set(x, o); o += x.length; }
    const l = new DataView(all.buffer).getUint32(0), obj = JSON.parse(dec.decode(all.subarray(4, 4 + l)));
    if (obj.t === 'sdp') return this.sdp(obj); if (obj.t === 'bye') return this.gone();
    this.on.msg?.(obj, all.slice(4 + l));
  }
  /** Joins all meeting points; ready when the first one works. */
  meet() {
    const seen = new Set();
    return new Promise((ok, no) => {
      this.mq = MEETING_POINTS.map(u => { const m = mqtt.connect(u, { protocolVersion: 4, clientId: 'fl_' + b64.to(crypto.getRandomValues(new Uint8Array(9))), connectTimeout: 8000, reconnectPeriod: 4000 });
        m.on('connect', () => m.subscribe(`faithlab/${this.room}/${this.me}`, { qos: 1 }, e => e || ok()));
        m.on('error', () => {});
        m.on('message', async (_, b) => { b = new Uint8Array(b); const id = b64.to(b.subarray(0, 12)); if (!this.open || seen.has(id)) return; seen.add(id); // the same message comes from every meeting point
          let p; try { p = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, this.key, b.subarray(12))); } catch { return; } // not from our QR code
          this.take(p); }); return m; });
      setTimeout(() => no(new Error('No connection to the meeting service. Check the internet.')), 20000);
    });
  }
  gone() { this.open = false; this.mq?.forEach(m => m.end()); this.on.state?.('ended'); }

  // ---- direct connection; the camera side offers ----
  peer() {
    this.dc = null; this.pc?.close();
    const pc = this.pc = new RTCPeerConnection({ iceServers: [{ urls: STUN }] });
    pc.onconnectionstatechange = () => { if (pc !== this.pc) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.dc = null;
      this.on.state?.(this.direct ? 'direct' : pc.connectionState); };
    pc.ontrack = e => this.on.track?.(e.streams[0] || new MediaStream([e.track]));
    pc.ondatachannel = e => this.channel(e.channel);
    return pc;
  }
  channel(dc) {
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => { this.dc = dc; this.parts.clear(); this.on.state?.('direct'); };
    dc.onclose = () => { if (this.dc === dc) { this.dc = null; this.on.state?.('lost'); } };
    dc.onmessage = e => this.take(new Uint8Array(e.data));
  }
  async local(d, n) { // one message with all addresses inside, instead of many small ones
    const pc = this.pc; await pc.setLocalDescription(d);
    if (pc.iceGatheringState !== 'complete') await Promise.race([sleep(2500), new Promise(r => pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && r()))]);
    if (pc === this.pc) await this.send({ t: 'sdp', n, d: pc.localDescription.toJSON?.() || pc.localDescription }, null, { web: true });
  }
  async offer(stream = this.stream) {
    await (this.queue || Promise.resolve()); // let waiting messages leave first
    this.stream = stream; const n = this.offerNo = (this.offerNo || 0) + 1;
    const pc = this.peer(); this.channel(pc.createDataChannel('d'));
    for (const t of stream?.getVideoTracks() || []) { t.contentHint = 'detail'; const s = pc.addTrack(t, stream);
      const p = s.getParameters(); if (p.encodings?.[0]) { p.encodings[0].maxBitrate = 4e6; s.setParameters(p).catch(() => {}); } }
    await this.local(await pc.createOffer(), n);
  }
  async sdp({ d, n }) {
    try {
      if (d.type === 'offer') { const pc = this.peer(); await pc.setRemoteDescription(d); await this.local(await pc.createAnswer(), n); }
      else if (n === this.offerNo && this.pc?.signalingState === 'have-local-offer') await this.pc.setRemoteDescription(d);
    } catch (e) { console.warn('sdp', e); }
  }
  async swapTrack(track) { const x = this.pc?.getSenders().find(x => x.track?.kind === 'video'); if (x) await x.replaceTrack(track); }
  end() { if (!this.open) return; if (this.me === 'h') this.send({ t: 'bye' }).catch(() => {});
    this.open = false; setTimeout(() => { this.pc?.close(); this.mq?.forEach(m => m.end()); }, 800); }
}
