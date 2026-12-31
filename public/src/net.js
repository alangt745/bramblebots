import { POSE_BYTES, writePose, readPose } from '../shared/game.js';
const KEY = 'bramble-key'; let fallback;
function key() { try { let k = localStorage.getItem(KEY); if (!k) localStorage.setItem(KEY, k = crypto.randomUUID()); return k; } catch { return fallback ||= crypto.randomUUID?.() || String(Math.random()).repeat(3); } }
// Opening the game once with #staff=CODE (or #owner=CODE) remembers the staff code on this headset.
const OWNER = 'bramble-owner'; let owner = new URLSearchParams(location.hash.slice(1)).get('owner') || new URLSearchParams(location.hash.slice(1)).get('staff'); export const ownerSaved = !!owner;
try { if (owner) { localStorage.setItem(OWNER, owner); history.replaceState(null, '', location.pathname + location.search); } else owner = localStorage.getItem(OWNER); } catch { }
export class Net {
  constructor(on) { this.on = on; this.tracks = new Map(); this.offset = null; this.out = new DataView(new ArrayBuffer(POSE_BYTES)); this.last = 0; }
  connect(first) { // first: message to send once we're known
    this.first = first; const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`); ws.binaryType = 'arraybuffer';
    ws.onopen = () => { if (first.t !== 'watch') this.send({ t: 'hello', key: key(), owner: owner || undefined }); this.send(first); };
    ws.onmessage = e => { if (typeof e.data === 'string') { const m = JSON.parse(e.data); if (m.t === 'joined') { this.tracks.clear(); if (this.first.t !== 'watch') this.first = { t: 'join', code: m.code }; } this.on(m); } else this.snapshot(new DataView(e.data)); };
    ws.onclose = () => { if (this.ws !== ws) return; this.on({ t: 'lost' }); setTimeout(() => this.connect(this.first), 1500); };
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  sendPose(now, pose) { if (now - this.last < 1 / 32 || this.ws?.readyState !== 1) return; this.last = now; writePose(this.out, 0, pose); this.ws.send(this.out.buffer); }
  snapshot(d) { const now = performance.now() / 1000, st = d.getUint32(1, true) / 1000, off = st - now; this.offset = this.offset === null || Math.abs(off - this.offset) > 2 ? off : off > this.offset ? off : this.offset + (off - this.offset) * .01; for (let o = 5; o < d.byteLength; o += POSE_BYTES + 6) { const id = d.getUint16(o, true), t = d.getUint32(o + 2, true) / 1000; let k = this.tracks.get(id); if (!k) this.tracks.set(id, k = []); if (k.length && k.at(-1).t >= t) continue; k.push({ t, ...readPose(d, o + 6) }); if (k.length > 20) k.shift(); } }
  sample(id) { // other players are drawn 110 ms in the past, blended between real positions
    const k = this.tracks.get(id); if (!k?.length) return null; const t = performance.now() / 1000 + this.offset - .11; let i = k.length - 1; while (i > 0 && k[i].t > t) i--; const a = k[i], b = k[i + 1]; if (!b) return a;
    const f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))), jump = Math.hypot(...a.parts[0].p.map((v, j) => v - b.parts[0].p[j])) > 3; if (jump) return b;
    return { parts: a.parts.map((x, n) => { const y = b.parts[n], s = x.q[0] * y.q[0] + x.q[1] * y.q[1] + x.q[2] * y.q[2] + x.q[3] * y.q[3] < 0 ? -1 : 1; return { p: x.p.map((v, j) => v + (y.p[j] - v) * f), q: x.q.map((v, j) => v + (y.q[j] * s - v) * f) }; }), curl: a.curl.map((v, j) => v + (b.curl[j] - v) * f), vel: a.parts[0].p.map((v, j) => (b.parts[0].p[j] - v) / (b.t - a.t)) };
  }
}
