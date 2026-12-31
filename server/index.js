// Bramble Bots server: serves the game, runs rooms, relays poses, introduces players for voice.
import { createServer } from 'node:http'; import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'; import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib'; import { randomInt, createHash, timingSafeEqual } from 'node:crypto'; import { extname, join, normalize, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws'; import { Room } from './room.js'; import { DANCES, FUNNY, EMOTES, SCALE_MIN, SCALE_MAX, MODES, COSMETICS, POSE_BYTES, cleanName, cleanCode } from '../public/shared/game.js'; import { MAPS } from '../public/shared/maps.js';
const here = dirname(fileURLToPath(import.meta.url)), PUB = join(here, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain' };

export function startServer({ port = 8080, saves = process.env.SAVE_FILE || join(here, '..', 'data', 'players.json'), clock = () => performance.now() / 1000, ownerCode = process.env.OWNER_CODE || '', ownerName = cleanName(process.env.OWNER_NAME || 'ALAN'), coCode = process.env.CO_OWNER_CODE || '', coName = cleanName(process.env.CO_OWNER_NAME || 'BILLYBOB'), adminCode = process.env.ADMIN_CODE || '', modCode = process.env.MOD_CODE || '' } = {}) {
  // Staff rank comes only from secret codes: 4 owner, 3 co-owner, 2 admin, 1 moderator. Names prove nothing, so the owners' are reserved.
  const sha = s => createHash('sha256').update(s).digest(), ownerOn = ownerCode.length >= 10, coOn = coCode.length >= 10, match = (c, code) => typeof c === 'string' && timingSafeEqual(sha(c), sha(code)), codes = [[4, ownerCode], [3, coCode], [2, adminCode], [1, modCode]].filter(c => c[1].length >= 10), rankOf = c => codes.find(k => match(c, k[1]))?.[0] || 0;
  const plain = s => s.replace(/ /g, '').replace(/4/g, 'A').replace(/[1I]/g, 'L').replace(/0/g, 'O').replace(/3/g, 'E'), reserved = n => [...(ownerOn ? [ownerName] : []), ...(coOn ? [coName] : []), ...(codes.length ? ['OWNER', 'COOWNER', 'ADMIN', 'MOD', 'MODERATOR'] : [])].some(r => plain(n) === plain(r));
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
  const owned = p => p.rank >= 3 ? COSMETICS.map(c => c.id) : p.save.own;
  const profileMsg = p => ({ t: 'profile', cogs: p.save.cogs, own: owned(p), rank: p.rank || 0, wear: p.wear, rgb: p.rgb, hand: p.hand || null, name: p.name });
  const goodRgb = c => Array.isArray(c) && c.length === 3 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 9);
  const hooks = { now: clock, seq, pay(p, n) { if (!p.save) return; p.save.cogs += n; dirty = true; p.send(JSON.stringify({ ...profileMsg(p), gain: n })); } };
  const newCode = () => { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c; do c = Array.from({ length: 4 }, () => A[randomInt(A.length)]).join(''); while (rooms.has(c)); return c; };
  const open = (code, o) => { const r = new Room(code, o, hooks); rooms.set(code, r); return r; };
  const enter = (p, r) => { if (p.room === r) return; if (r.banned.has(p.save)) return p.say({ t: 'error', msg: 'You were removed from that room' }); if (r.full) return p.say({ t: 'error', msg: 'That room is full' }); exit(p); p.hammer = ''; r.join(p); };
  const exit = p => { const r = p.room; if (!r) return; r.leave(p); if (!r.players.size) { for (const w of r.watchers) w.close(); rooms.delete(r.code); } };
  const validMap = m => MAPS.some(x => x.id === m), validMode = m => MODES.some(x => x.id === m);
  const quick = (p, map, mode) => { const c = [...rooms.values()].filter(r => r.open && !r.full && !r.banned.has(p.save) && r !== p.room && (!map || r.map === map) && (!mode || r.mode === mode)).sort((a, b) => b.players.size - a.players.size)[0]; enter(p, c || open(newCode(), { map: map || 'grove', mode: mode || 'rust', open: true })); };
  const live = new Set(), outranks = (p, q) => !!q && q !== p && (p.rank || 0) > (q.rank || 0);
  const banList = () => ({ t: 'bans', list: Object.entries(store).filter(([, s]) => s.banned).sort((a, b) => b[1].banned.at - a[1].banned.at).slice(0, 40).map(([k, s]) => ({ id: k.slice(0, 12), name: s.name, by: s.banned.by })) }), sendBans = () => { for (const c of live) if (c.rank) c.say(banList()); };
  const kick = (p, q) => { const r = q.room; r.banned.add(q.save); exit(q); enter(q, open(newCode(), { map: r.map, mode: 'casual', open: false })); q.say({ t: 'error', msg: `${p.name} removed you from that room` }); };
  const ACT = {
    quick: (p, m) => quick(p, validMap(m.map) && m.map, validMode(m.mode) && m.mode),
    create: (p, m) => enter(p, open(newCode(), { map: m.map, mode: m.mode, open: false })),
    join: (p, m) => { const c = cleanCode(m.code); if (c.length < 3) return p.say({ t: 'error', msg: 'Codes have 3 to 8 letters' }); const r = rooms.get(c); enter(p, r || open(c, { map: m.map, mode: m.mode, open: false })); },
    leave: p => { exit(p); p.say({ t: 'home' }); },
    setup: (p, m) => { const r = p.room; if (!r) return; const map = validMap(m.map) ? m.map : r.map, mode = validMode(m.mode) ? m.mode : r.mode; if (map === r.map && mode === r.mode) return; if (r.open && !(p.rank >= 3)) return quick(p, map, mode); if (r.host !== p.id && !(p.rank >= 3)) return p.say({ t: 'error', msg: 'Only the host can change that' }); r.setup(map, mode); r.sync(); },
    look: (p, m) => { if (m.name !== undefined) { const n = cleanName(m.name); const own = p.rank >= 3 && n === (p.rank === 4 ? ownerName : coName); if (n && !own && plain(n) !== plain(p.name) && reserved(n)) p.say({ t: 'error', msg: 'That name is reserved' }); else { p.name = p.save.name = n || p.name; if (p.rank >= 3) p.save.custom = p.name; } } if (p.rank === 4 && (m.hand === null || goodRgb(m.hand))) p.hand = p.save.hand = m.hand; if (Array.isArray(m.rgb) && m.rgb.length === 3 && m.rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 9)) p.rgb = p.save.rgb = m.rgb; if (m.wear) for (const s of ['hat', 'face', 'body']) if (typeof m.wear[s] === 'string' && COSMETICS.some(c => c.id === m.wear[s] && c.slot === s) && owned(p).includes(m.wear[s])) p.wear[s] = m.wear[s]; dirty = true; p.say(profileMsg(p)); p.room?.sync(); },
    buy: (p, m) => { const c = COSMETICS.find(c => c.id === m.id); if (!c || owned(p).includes(c.id)) return; if (p.save.cogs < c.cost) return p.say({ t: 'error', msg: `You need ${c.cost - p.save.cogs} more cogs` }); p.save.cogs -= c.cost; p.save.own.push(c.id); p.wear[c.slot] = c.id; dirty = true; p.say({ ...profileMsg(p), bought: c.id }); p.room?.sync(); },
    tag: (p, m) => p.room?.tag(p, m.id), throw: (p, m) => p.room?.throwBlob(p, m), hit: (p, m) => p.room?.hit(p, m), cog: (p, m) => p.room?.cog(p, m.i),
    kick: (p, m) => { const q = p.room?.players.get(m.id); if (outranks(p, q)) kick(p, q); },
    hammer: (p, m) => { if (!p.rank || !p.room) return; p.hammer = ['kick', 'ban'].includes(m.kind) ? m.kind : ''; p.room.sync(); },
    smite: (p, m) => { // a hammer hit: only while switched on, only on lower ranks, only within reach
      const r = p.room, q = r?.players.get(m.id), t = clock(); if (!p.hammer || !outranks(p, q) || t < (p.smiteAt || 0) || !r.near(p, q, 1.5)) return;
      p.smiteAt = t + .8; const ban = p.hammer === 'ban'; r.all({ t: 'fx', kind: 'bonk', by: p.id, id: q.id, note: `${q.name} was ${ban ? 'banned' : 'kicked'}` });
      if (!ban) return kick(p, q); q.save.banned = { by: p.name, at: Date.now() }; dirty = true; for (const c of live) if (c.save === q.save) { exit(c); c.say({ t: 'banned', by: p.name }); } sendBans();
    },
    bans: p => { if (p.rank) p.say(banList()); },
    // Developer menu: owner only. Size needs a private Free Roam room; dances and effects need Free Roam.
    mods: (p, m) => { const r = p.room; if (p.rank !== 4 || !r) return; const free = r.mode === 'casual'; p.modded = r.sandbox && !!m.active; p.scale = r.sandbox && Number.isFinite(m.scale) ? Math.max(SCALE_MIN, Math.min(SCALE_MAX, m.scale)) : 1; p.anim = free && DANCES.includes(m.anim) ? m.anim : ''; p.funny = free && FUNNY.includes(m.funny) ? m.funny : ''; r.sync(); },
    emote: (p, m) => { const r = p.room, t = clock(); if (p.rank !== 4 || !r || r.mode !== 'casual' || !EMOTES.includes(m.kind) || t < (p.emoteAt || 0)) return; p.emoteAt = t + .7; r.all({ t: 'fx', kind: 'emote', id: p.id, what: m.kind }); },
    unban: (p, m) => { if (!(p.rank >= 2)) return p.say({ t: 'error', msg: 'Only admins and owners can unban' }); const e = Object.entries(store).find(([k, s]) => s.banned && k.slice(0, 12) === m.id); if (!e) return; delete e[1].banned; dirty = true; for (const c of live) if (c.save === e[1]) { c.say({ t: 'unbanned' }); enter(c, open(newCode(), { map: 'grove', mode: 'casual', open: false })); } sendBans(); },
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
          p.rank = rankOf(m.owner); p.hand = p.rank === 4 ? p.save.hand || null : null; if (p.rank >= 3) p.save.name = p.save.custom || (p.rank === 4 ? ownerName : coName); else if (reserved(p.save.name)) p.save.name = 'BOT' + randomInt(100, 999);
          if (m.owner && !p.rank) p.say({ t: 'error', msg: codes.length ? 'That staff code is not right' : 'No staff code is set on the server' });
          Object.assign(p, { name: p.save.name, rgb: p.save.rgb, wear: p.save.wear }); dirty = true; live.add(p); p.say({ t: 'welcome', id: p.id }); p.say(profileMsg(p)); if (p.save.banned) p.say({ t: 'banned', by: p.save.banned.by }); return;
        }
        if (p.save && !p.save.banned && Object.hasOwn(ACT, m.t)) ACT[m.t](p, m);
      } catch (e) { if (process.env.DEV) console.error(e); }
    });
    ws.on('close', () => { clearInterval(refill); live.delete(p); exit(p); p.watching?.watchers.delete(p); });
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
