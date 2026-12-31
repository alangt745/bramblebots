// Bramble Bots server: serves the game, runs rooms, relays poses, introduces players for voice.
import { createServer } from 'node:http'; import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'; import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib'; import { randomInt, createHash } from 'node:crypto'; import { extname, join, normalize, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws'; import { Room } from './room.js'; import { MODES, COSMETICS, POSE_BYTES, cleanName, cleanCode } from '../public/shared/game.js'; import { MAPS } from '../public/shared/maps.js';
const here = dirname(fileURLToPath(import.meta.url)), PUB = join(here, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain' };

export function startServer({ port = 8080, saves = process.env.SAVE_FILE || join(here, '..', 'data', 'players.json'), clock = () => performance.now() / 1000 } = {}) {
  let store = {}; try { store = JSON.parse(readFileSync(saves, 'utf8')); } catch { }
  let dirty = false; const save = async () => { if (!dirty) return; dirty = false; await mkdir(dirname(saves), { recursive: true }); await writeFile(saves + '.tmp', JSON.stringify(store)); await rename(saves + '.tmp', saves); };
  const files = new Map();
  const http = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path === '/health') return res.end('ok');
      if (path === '/config') { const ice = [{ urls: process.env.STUN_URL || 'stun:stun.l.google.com:19302' }]; if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER, credential: process.env.TURN_PASS }); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ice })); }
      const file = normalize(join(PUB, path === '/' ? 'index.html' : path)); if (!file.startsWith(PUB)) { res.statusCode = 403; return res.end(); }
      let f = files.get(file); if (!f || process.env.DEV) { const raw = await readFile(file); f = { raw, gz: gzipSync(raw), tag: '"' + createHash('sha1').update(raw).digest('base64url') + '"' }; files.set(file, f); }
      res.setHeader('content-type', TYPES[extname(file)] || 'application/octet-stream'); res.setHeader('etag', f.tag); res.setHeader('cache-control', 'no-cache'); res.setHeader('permissions-policy', 'xr-spatial-tracking=*, microphone=*');
      if (req.headers['if-none-match'] === f.tag) { res.statusCode = 304; return res.end(); }
      if (/gzip/.test(req.headers['accept-encoding'] || '')) { res.setHeader('content-encoding', 'gzip'); res.end(f.gz); } else res.end(f.raw);
    } catch { res.statusCode = 404; res.end('Not found'); }
  });
  const rooms = new Map(), seq = { n: 0 }; let nextId = 1;
  const profileMsg = p => ({ t: 'profile', cogs: p.save.cogs, own: p.save.own, wear: p.wear, rgb: p.rgb, name: p.name });
  const hooks = { now: clock, seq, pay(p, n) { if (!p.save) return; p.save.cogs += n; dirty = true; p.send(JSON.stringify({ ...profileMsg(p), gain: n })); } };
  const newCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c; do c = Array.from({ length: 4 }, () => A[randomInt(A.length)]).join(''); while (rooms.has(c)); return c; };
  const open = (code, o) => { const r = new Room(code, o, hooks); rooms.set(code, r); return r; };
  const enter = (p, r) => { if (p.room === r) return; if (r.full) return p.say({ t: 'error', msg: 'That room is full' }); exit(p); r.join(p); };
  const exit = p => { const r = p.room; if (!r) return; r.leave(p); if (!r.players.size) { for (const w of r.watchers) w.close(); rooms.delete(r.code); } };
  const validMap = m => MAPS.some(x => x.id === m), validMode = m => MODES.some(x => x.id === m);
  const quick = (p, map, mode) => { const c = [...rooms.values()].filter(r => r.open && !r.full && r !== p.room && (!map || r.map === map) && (!mode || r.mode === mode)).sort((a, b) => b.players.size - a.players.size)[0]; enter(p, c || open(newCode(), { map: map || 'grove', mode: mode || 'rust', open: true })); };
  const ACT = {
    quick: (p, m) => quick(p, validMap(m.map) && m.map, validMode(m.mode) && m.mode),
    create: (p, m) => enter(p, open(newCode(), { map: m.map, mode: m.mode, open: false })),
    join: (p, m) => { const c = cleanCode(m.code); if (c.length < 3) return p.say({ t: 'error', msg: 'Codes have 3 to 8 letters' }); const r = rooms.get(c); enter(p, r || open(c, { map: m.map, mode: m.mode, open: false })); },
    leave: p => { exit(p); p.say({ t: 'home' }); },
    setup: (p, m) => { const r = p.room; if (!r) return; const map = validMap(m.map) ? m.map : r.map, mode = validMode(m.mode) ? m.mode : r.mode; if (map === r.map && mode === r.mode) return; if (r.open) return quick(p, map, mode); if (r.host !== p.id) return p.say({ t: 'error', msg: 'Only the host can change that' }); r.setup(map, mode); r.sync(); },
    look: (p, m) => { if (m.name !== undefined) p.name = p.save.name = cleanName(m.name) || p.name; if (Array.isArray(m.rgb) && m.rgb.length === 3 && m.rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 9)) p.rgb = p.save.rgb = m.rgb; if (m.wear) for (const s of ['hat', 'face', 'body']) if (typeof m.wear[s] === 'string' && COSMETICS.some(c => c.id === m.wear[s] && c.slot === s) && p.save.own.includes(m.wear[s])) p.wear[s] = m.wear[s]; dirty = true; p.say(profileMsg(p)); p.room?.sync(); },
    buy: (p, m) => { const c = COSMETICS.find(c => c.id === m.id); if (!c || p.save.own.includes(c.id)) return; if (p.save.cogs < c.cost) return p.say({ t: 'error', msg: `You need ${c.cost - p.save.cogs} more cogs` }); p.save.cogs -= c.cost; p.save.own.push(c.id); p.wear[c.slot] = c.id; dirty = true; p.say({ ...profileMsg(p), bought: c.id }); p.room?.sync(); },
    tag: (p, m) => p.room?.tag(p, m.id), throw: (p, m) => p.room?.throwBlob(p, m), hit: (p, m) => p.room?.hit(p, m), cog: (p, m) => p.room?.cog(p, m.i),
    rtc: (p, m) => { const q = p.room?.players.get(m.to); if (q) q.say({ t: 'rtc', from: p.id, d: m.d }); }
  };
  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 32768 });
  wss.on('connection', ws => {
    const p = { id: nextId++ & 65535 || nextId++, send: m => { if (ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(m); }, say: m => p.send(JSON.stringify(m)), close: () => ws.close() };
    let budget = 60; const refill = setInterval(() => { budget = Math.min(120, budget + 40); }, 1000); ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (data, bin) => {
      try {
        if (bin) { if (p.room && data.length === POSE_BYTES) p.room.pose(p, new DataView(data.buffer, data.byteOffset, data.length), 0); return; }
        if (budget-- <= 0) return; const m = JSON.parse(data);
        if (m.t === 'watch' && !p.save) { const r = rooms.get(cleanCode(m.code)); if (!r) return p.say({ t: 'error', msg: 'No room with that code' }); p.watching = r; r.watchers.add(p); p.say({ t: 'joined', code: r.code, map: r.map, you: 0, cogs: r.cogs.map(c => c ? 0 : 1), peers: [] }); return p.say(r.state()); }
        if (m.t === 'hello' && !p.save) {
          const key = createHash('sha256').update(String(m.key || '')).digest('base64url'); if (String(m.key || '').length < 16) return p.say({ t: 'error', msg: 'Bad player key' });
          p.save = store[key] ||= { cogs: 50, own: ['none_hat', 'none_face', 'none_body'], wear: { hat: 'none_hat', face: 'none_face', body: 'none_body' }, rgb: [randomInt(10), randomInt(3, 10), randomInt(10)], name: 'BOT' + randomInt(100, 999) };
          Object.assign(p, { name: p.save.name, rgb: p.save.rgb, wear: p.save.wear }); dirty = true; p.say({ t: 'welcome', id: p.id }); return p.say(profileMsg(p));
        }
        if (p.save && Object.hasOwn(ACT, m.t)) ACT[m.t](p, m);
      } catch (e) { if (process.env.DEV) console.error(e); }
    });
    ws.on('close', () => { clearInterval(refill); exit(p); p.watching?.watchers.delete(p); });
  });
  const out = setInterval(() => { // pose snapshot to everyone, 30 times a second
    for (const r of rooms.values()) { const ps = r.live().filter(p => p.pose); if (!ps.length || r.players.size + r.watchers.size < 2) continue; const buf = Buffer.alloc(5 + ps.length * (POSE_BYTES + 6)); buf.writeUInt8(1, 0); buf.writeUInt32LE(Math.floor(clock() * 1000) >>> 0, 1); let o = 5; for (const p of ps) { buf.writeUInt16LE(p.id, o); buf.writeUInt32LE(Math.floor(p.pose.at * 1000) >>> 0, o + 2); if (!p.raw || p.rawAt !== p.pose.at) { p.raw = Buffer.alloc(POSE_BYTES); packPose(p.raw, p.pose); p.rawAt = p.pose.at; } p.raw.copy(buf, o + 6); o += POSE_BYTES + 6; } for (const p of r.players.values()) p.send(buf); for (const w of r.watchers) w.send(buf); }
  }, 33);
  const slow = setInterval(() => { for (const r of rooms.values()) r.tick(); }, 200), saver = setInterval(() => save().catch(e => console.error('save failed', e.message)), 4000);
  const beat = setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 15000);
  return new Promise((ok, bad) => { http.once('error', bad); http.listen(port, () => ok({ port: http.address().port, rooms, http, close: async () => { [out, slow, saver, beat].forEach(clearInterval); for (const c of wss.clients) c.terminate(); await save(); http.close(); } })); });
}
import { writePose } from '../public/shared/game.js';
const packPose = (buf, pose) => writePose(new DataView(buf.buffer, buf.byteOffset, buf.length), 0, pose);
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await startServer({ port: +process.env.PORT || 8080 }); console.log(`Bramble Bots is running at http://localhost:${s.port}`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await s.close(); process.exit(0); });
}
