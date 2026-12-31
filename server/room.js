// One room = one map + one mode + up to 10 players. The server owns every rule:
// who is It, rounds, scores, cogs. Headsets only make claims, and claims are checked.
import { MAX_PLAYERS, MODES, TAG_REACH, BLOB_R, BLOB_G, BLOB_SPEED, HEARTS, bodyDist, segDist, readPose } from '../public/shared/game.js';
import { getMap } from '../public/shared/maps.js';
export const RULES = { round: 180, sapRound: 240, rest: 6, gather: 5, tagCooldown: 1.2, cogRespawn: 25, need: { casual: 1, tag: 2, rust: 2, hunt: 2, sap: 2 } };
const pick = a => a[Math.floor(Math.random() * a.length)], shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export class Room {
  constructor(code, { map, mode, open }, hooks) { this.code = code; this.open = open; this.hooks = hooks; this.players = new Map(); this.watchers = new Set(); this.banned = new Set(); this.blobs = new Map(); this.setup(map, mode); }
  setup(map, mode) { this.map = getMap(map).id; this.mode = MODES.some(m => m.id === mode) ? mode : 'casual'; this.cogs = getMap(this.map).cogs.map(() => 0); for (const p of this.players.values()) this.plain(p); this.stop('waiting'); this.maybeStart(); }
  plain(p) { Object.assign(p, { scale: 1, anim: '', funny: '', modded: false, mark: null, fishy: 0 }); }
  get full() { return this.players.size >= MAX_PLAYERS; }
  live() { return [...this.players.values()]; }
  send(p, m) { p.send(JSON.stringify(m)); }
  all(m) { const s = JSON.stringify(m); for (const p of this.players.values()) p.send(s); for (const w of this.watchers) w.send(s); }
  get sandbox() { return !this.open && this.mode === 'casual'; } // the only place developer movement is allowed
  view(p) { return { scale: p.scale || 1, anim: p.anim || '', funny: p.funny || '', hand: p.hand || null, id: p.id, name: p.name, rank: p.rank || 0, hammer: p.hammer || '', rgb: p.rgb, wear: p.wear, role: p.role, team: p.team, hearts: p.hearts, score: p.score }; }
  state() { return { t: 'state', sandbox: this.sandbox, phase: this.phase, mode: this.mode, map: this.map, ends: this.ends ? Math.max(0, this.ends - this.now()) : 0, host: this.host, note: this.note, players: this.live().map(p => this.view(p)) }; }
  sync() { this.all(this.state()); for (const p of this.players.values()) if (this.mode === 'hunt' && this.phase === 'play') this.send(p, { t: 'target', id: p.target || 0 }); }
  now() { return this.hooks.now(); }

  join(p) {
    Object.assign(p, { room: this, role: 'free', team: 0, hearts: 0, score: 0, target: 0, trail: [], safeUntil: 0, throwAt: 0 }); this.plain(p);
    this.players.set(p.id, p); if (!this.host) this.host = p.id;
    this.send(p, { t: 'joined', code: this.code, open: this.open, map: this.map, you: p.id, cogs: this.cogs.map(c => c > this.now() ? 0 : 1), peers: this.live().filter(q => q !== p).map(q => q.id) });
    if (this.phase === 'play' && this.mode !== 'casual') this.late(p); else this.maybeStart();
    this.sync();
  }
  late(p) { if (this.mode === 'rust') p.role = 'rusty'; else if (this.mode === 'hunt') p.role = 'ghost'; else if (this.mode === 'sap') { p.team = this.smallTeam(); p.role = 'ghost'; } }
  leave(p) {
    if (!this.players.delete(p.id)) return; p.room = null;
    if (this.host === p.id) this.host = this.players.keys().next().value || 0;
    this.all({ t: 'left', id: p.id }); if (!this.players.size) return;
    if (this.phase === 'play') {
      if (this.mode === 'tag' && p.role === 'it') this.makeIt(pick(this.live()));
      if (this.mode === 'rust' && !this.live().some(q => q.role === 'rusty')) pick(this.live()).role = 'rusty';
      if (this.mode === 'hunt') { const h = this.live().find(q => q.target === p.id); if (h) h.target = p.target === h.id ? 0 : p.target; }
      this.check();
    } else this.maybeStart();
    this.sync();
  }
  makeIt(p) { p.role = 'it'; p.safeUntil = 0; }
  smallTeam() { const n = k => this.live().filter(p => p.team === k).length; return n(1) <= n(2) ? 1 : 2; }

  stop(phase, note = '') { this.phase = phase; this.note = note; this.ends = phase === 'rest' ? this.now() + RULES.rest : phase === 'gather' ? this.now() + RULES.gather : 0; this.blobs.clear(); for (const p of this.players.values()) Object.assign(p, { role: 'free', team: 0, hearts: 0, target: 0 }); }
  maybeStart() {
    if (this.phase === 'play' || this.phase === 'rest') return;
    if (this.players.size < RULES.need[this.mode]) { this.phase = 'waiting'; this.ends = 0; this.note = `Waiting for ${RULES.need[this.mode]} players`; return; }
    if (this.mode === 'casual') return this.start();
    if (this.phase !== 'gather') this.stop('gather', 'Starting soon'); // a moment for friends to join
  }
  start() {
    const ps = shuffle(this.live()); this.phase = 'play'; this.note = ''; this.blobs.clear();
    this.ends = ['rust', 'hunt'].includes(this.mode) ? this.now() + RULES.round : this.mode === 'sap' ? this.now() + RULES.sapRound : 0;
    ps.forEach((p, i) => { p.role = 'free'; p.team = 0; p.target = 0; p.safeUntil = this.now() + 3; if (this.mode === 'sap') { p.team = i % 2 + 1; p.hearts = HEARTS; } if (this.mode === 'hunt') p.target = ps[(i + 1) % ps.length].id; });
    if (this.mode === 'tag') this.makeIt(ps[0]); if (this.mode === 'rust') { ps[0].role = 'rusty'; if (ps.length > 6) ps[1].role = 'rusty'; }
    this.all({ t: 'fx', kind: 'start' });
  }
  finish(winners, note) { for (const w of winners) { w.score += 3; this.hooks.pay(w, 15); } this.all({ t: 'fx', kind: 'end', winners: winners.map(w => w.id) }); this.stop('rest', note); }
  check() { // has someone won?
    if (this.phase !== 'play' || this.mode === 'casual' || this.mode === 'tag' && this.players.size >= 2) return;
    const ps = this.live(); if (ps.length < RULES.need[this.mode]) { this.stop('waiting'); this.maybeStart(); return; }
    if (this.mode === 'rust') { const clean = ps.filter(p => p.role !== 'rusty'); if (!clean.length) { const w = this.lastClean && this.players.get(this.lastClean); this.finish(w ? [w] : [], w ? `${w.name} rusted last` : 'Everyone rusted'); } }
    if (this.mode === 'hunt') { const up = ps.filter(p => p.role !== 'ghost'); if (up.length <= 1) this.finish(up, up[0] ? `${up[0].name} wins the hunt` : 'Nobody left'); }
    if (this.mode === 'sap') { const a = ps.filter(p => p.team === 1 && p.role !== 'ghost'), b = ps.filter(p => p.team === 2 && p.role !== 'ghost'); if (!a.length || !b.length) this.finish(a.length ? a : b, `${a.length ? 'Coral' : 'Teal'} team wins`); }
  }
  tick() {
    const t = this.now();
    if (this.phase === 'rest' && t >= this.ends) { this.stop('waiting'); this.maybeStart(); this.sync(); }
    if (this.phase === 'gather' && t >= this.ends) { this.start(); this.sync(); }
    if (this.phase === 'play' && this.ends && t >= this.ends) {
      const ps = this.live(), up = ps.filter(p => !['rusty', 'ghost'].includes(p.role));
      if (this.mode === 'rust' || this.mode === 'hunt') this.finish(up, 'Time! Survivors win');
      else { const s = k => up.filter(p => p.team === k).reduce((n, p) => n + p.hearts, 0), w = s(1) === s(2) ? 0 : s(1) > s(2) ? 1 : 2; this.finish(up.filter(p => p.team === w), w ? `Time! ${w === 1 ? 'Coral' : 'Teal'} team wins` : 'Time! A draw'); }
      this.sync();
    }
    this.cogs.forEach((c, i) => { if (c && t >= c) { this.cogs[i] = 0; this.all({ t: 'cog', i, up: 1 }); } });
    for (const [k, b] of this.blobs) if (t > b.at + 5) this.blobs.delete(k);
  }
  pose(p, dv, o) { const s = readPose(dv, o); s.at = this.now(); p.pose = s; p.trail.push(s); while (p.trail.length > 24) p.trail.shift();
    // Outside the sandbox nobody legitimately covers 15 m of ground a second. Their claims are ignored for a moment.
    const h = s.parts[0].p, k = p.mark; if (!k) p.mark = { h, at: s.at }; else if (s.at - k.at >= 1) { if (!this.sandbox && Math.hypot(h[0] - k.h[0], h[2] - k.h[2]) > 15 * (s.at - k.at)) p.fishy = s.at + 2; p.mark = { h, at: s.at }; }
  }
  recent(p, secs = .5) { const t = this.now(); return p.trail.filter(s => t - s.at < secs); }

  near(p, q, reach) { return this.recent(p).some(a => this.recent(q).some(b => [1, 2].some(h => bodyDist(a.parts[h].p, b.parts[0].p) < reach))); }
  // "My hand touched player X." True if any recent pair of positions agrees, allowing for lag.
  tag(p, id) {
    const q = this.players.get(id), t = this.now(); if (!q || q === p || this.phase !== 'play' || t < p.safeUntil || t < p.fishy) return false;
    const ok = this.mode === 'tag' ? p.role === 'it' && q.role === 'free' : this.mode === 'rust' ? p.role === 'rusty' && q.role === 'free' : this.mode === 'hunt' ? p.role === 'free' && p.target === q.id : false;
    if (!ok) return false;
    const reach = TAG_REACH + .55, near = this.recent(p).some(a => this.recent(q).some(b => [1, 2].some(h => bodyDist(a.parts[h].p, b.parts[0].p) < reach)));
    if (!near) return false;
    if (this.mode === 'tag') { p.role = 'free'; this.makeIt(q); q.safeUntil = t + RULES.tagCooldown; }
    if (this.mode === 'rust') { q.role = 'rusty'; this.lastClean = q.id; }
    if (this.mode === 'hunt') { q.role = 'ghost'; p.target = q.target === p.id ? 0 : q.target; q.target = 0; }
    p.score++; this.hooks.pay(p, 5); this.all({ t: 'fx', kind: 'tag', by: p.id, id: q.id }); this.check(); this.sync(); return true;
  }
  throwBlob(p, m) {
    const t = this.now(); if (this.mode !== 'sap' || this.phase !== 'play' || p.role === 'ghost' || t < p.throwAt || !vec(m.p) || !vec(m.v)) return false;
    const last = this.recent(p)[0]; if (!last || dist(last.parts[0].p, m.p) > 3 || Math.hypot(...m.v) > 26) return false;
    p.throwAt = t + .3; const b = { id: ++this.hooks.seq.n, by: p.id, p: m.p, v: m.v, at: t, k: m.k | 0 }; this.blobs.set(b.id, b); this.all({ t: 'blob', ...b }); return true;
  }
  hit(p, m) { // thrower says blob k hit player X: re-fly the blob and check
    const b = this.blobs.get(m.k), q = this.players.get(m.id), t = this.now(); if (!b || !q || b.by !== p.id || t < p.fishy || q.team === p.team || q.role === 'ghost' || this.phase !== 'play' || t < q.safeUntil) return false;
    const at = s => [b.p[0] + b.v[0] * s, b.p[1] + b.v[1] * s - BLOB_G * s * s / 2, b.p[2] + b.v[2] * s];
    let ok = false; for (let s = 0; s < Math.min(5, t - b.at + .15) && !ok; s += .03) ok = this.recent(q, .7).some(a => segDist(at(s), a.parts[0].p, [a.parts[0].p[0], a.parts[0].p[1] - .5, a.parts[0].p[2]]) < BLOB_R + .8);
    if (!ok) return false;
    this.blobs.delete(m.k); q.hearts--; q.safeUntil = t + .8; p.score++; this.hooks.pay(p, 2); if (q.hearts <= 0) { q.role = 'ghost'; this.hooks.pay(p, 5); }
    this.all({ t: 'fx', kind: 'splat', by: p.id, id: q.id, team: p.team, k: m.k }); this.check(); this.sync(); return true;
  }
  cog(p, i) {
    const c = getMap(this.map).cogs[i]; if (!c || p.modded || this.now() < p.fishy || this.cogs[i] || !this.recent(p).some(s => s.parts.some(k => dist(k.p, c) < 1.1))) return false;
    this.cogs[i] = this.now() + RULES.cogRespawn; this.hooks.pay(p, 3); this.all({ t: 'cog', i, up: 0, by: p.id }); return true;
  }
}
const vec = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
