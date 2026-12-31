// The six Bramble Bots levels. Pure data and maths: the server, the collision code and the
// light-baking tool all build the same level from this file.
import { World, quatFromEuler, rotate } from './world.js';

const D = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; };
const smax = (a, b, k) => -smin(-a, -b, k);
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hash(i, j) { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function noise(x, z) { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v) * 2 - 1; }
function capsule(x, y, z, a, b) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1), 0, 1);
  return [Math.hypot(px - bx * t, py - by * t, pz - bz * t), t];
}
function heightField(h) { // true-ish distance to a height map
  return (x, y, z) => {
    const y0 = h(x, z); if (y - y0 > 6) return (y - y0) * 0.45;
    const gx = (h(x + .06, z) - h(x - .06, z)) / .12, gz = (h(x, z + .06) - h(x, z - .06)) / .12;
    return (y - y0) / Math.sqrt(1 + gx * gx + gz * gz);
  };
}
const fence = (f, R) => (x, y, z) => Math.min(f(x, y, z), R - Math.hypot(x, z)); // invisible outer wall, past the visible rim

class Build {
  constructor(seed) { this.solids = []; this.cogs = []; this.lights = []; this.rand = rng(seed); }
  add(t, p, o, extra) { const e = { t, p, q: o.q || quatFromEuler(...(o.rot || [0, 0, 0])), col: o.col, mat: o.mat || 'wood', ...extra }; for (const k of ['ghost', 'glow', 'sides', 'jag']) if (o[k] !== undefined) e[k] = o[k]; this.solids.push(e); return e; }
  box(p, s, o) { return this.add('box', p, o, { s, r: o.r ?? Math.min(.04, Math.min(...s) * .3) }); }
  cyl(p, r0, r1, h, o) { return this.add('cyl', p, o, { r0, r1, h, bore: o.bore || 0 }); }
  ball(p, rad, o) { return this.add('sph', p, o, { rad }); }
  cog(x, y, z) { this.cogs.push([x, y, z]); }
  beam(a, b, w, h, o) { // box from a to b
    const d = b.map((v, i) => v - a[i]), L = Math.hypot(...d);
    return this.box(a.map((v, i) => (v + b[i]) / 2), [w, h, L], { ...o, rot: [-Math.asin(d[1] / L), Math.atan2(d[0], d[2]), 0] });
  }
  rod(a, b, r0, r1, o) { // cylinder from a to b
    const d = b.map((v, i) => v - a[i]), L = Math.hypot(...d), u = d.map(v => v / L);
    let q = [u[2], 0, -u[0], 1 + u[1]]; const n = Math.hypot(...q); q = n < 1e-5 ? [1, 0, 0, 0] : q.map(v => v / n);
    return this.cyl(a.map((v, i) => (v + b[i]) / 2), r0, r1, L, { ...o, q });
  }
  bridge(a, b, sag, col, w = 1.1) { // hanging plank bridge with rope rails
    const L = Math.hypot(...b.map((v, i) => v - a[i])), n = Math.ceil(L / .62), at = t => a.map((v, i) => mix(v, b[i], t) - (i === 1 ? sag * 4 * t * (1 - t) : 0));
    const yaw = Math.atan2(b[0] - a[0], b[2] - a[2]), sx = Math.cos(yaw) * w / 2, sz = -Math.sin(yaw) * w / 2;
    for (let i = 0; i < n; i++) { const p = at(i / n), q = at((i + 1) / n), m = at((i + .5) / n); this.box(m, [w, .09, L / n * .84], { col, rot: [-Math.atan2(q[1] - p[1], L / n), yaw, 0] }); }
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { const f = t => { const p = at(t); return [p[0] + s * sx, p[1] + .75, p[2] + s * sz]; }; this.rod(f(i / 6), f((i + 1) / 6), .035, .035, { col: 0xd9b27a, sides: 5 }); }
    this.cog(at(.5)[0], at(.5)[1] + .9, at(.5)[2]);
  }
  springcap(x, y, z, r, h, col = 0xf2618c) { // bouncy mushroom
    this.cyl([x, y + h / 2 - .2, z], r * .3, r * .22, h + .4, { col: 0xf6e7c8, mat: 'wood', sides: 8 });
    this.cyl([x, y + h + .12, z], r, r * .62, .34, { col, mat: 'spring', sides: 12 });
    for (let i = 0; i < 5; i++) { const a = i * 1.257 + x; this.ball([x + Math.cos(a) * r * .5, y + h + .27, z + Math.sin(a) * r * .5], .09, { col: 0xfff2d8, ghost: true, sides: 0 }); }
  }
  gear(p, r, w, col, rot) { // giant rusted machine gear lying about
    const q = quatFromEuler(...rot); this.cyl(p, r, r, w, { col, mat: 'metal', q, bore: r * .45, sides: 16 });
    for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, v = rotate(q, [Math.cos(a) * (r + .14), 0, Math.sin(a) * (r + .14)]), h = quatFromEuler(0, -a, 0); this.box(p.map((c, k) => c + v[k]), [.42, w * .92, .4 * r / 1.6 + .1], { col, mat: 'metal', q: qmul(q, h) }); }
  }
  tufts(h, n, R, cols, min = 3) { for (let i = 0; i < n; i++) { const a = this.rand() * 6.283, r = Math.sqrt(this.rand()) * R; if (r < min) continue; const x = Math.cos(a) * r, z = Math.sin(a) * r, y = h(x, z), col = cols[Math.floor(this.rand() * cols.length)], s = .5 + this.rand() * .8; if (y < -900) continue; for (let k = 0; k < 3; k++) this.cyl([x + (k - 1) * .1, y + .16 * s, z + (k % 2) * .1], .055, .004, .42 * s, { col, ghost: true, sides: 3, rot: [(this.rand() - .5) * .9, 0, (k - 1) * .35] }); } }
}
function qmul(a, b) { return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]; }

// Every level starts round a potting-shed pavilion that holds the terminal.
function hub(b, y, o = {}) {
  const wood = o.wood || 0x9a6a45, trim = o.trim || 0x2f8f83, glass = o.glass || 0xbfeee0;
  b.cyl([0, y + .08, 0], 4.3, 4.1, .5, { col: o.floor || 0xc9a07a, mat: o.mat || 'wood', sides: 12 });
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + Math.PI / 6, x = Math.cos(a) * 3.7, z = Math.sin(a) * 3.7;
    b.cyl([x, y + 1.7, z], .15, .12, 3.2, { col: wood, sides: 6 });
    if (!o.noRoof) { b.rod([x, y + 3.2, z], [x * .12, y + 4.7, z * .12], .1, .07, { col: trim, mat: 'metal', sides: 5 }); const a2 = a + Math.PI / 3; b.rod([x, y + 3.2, z], [Math.cos(a2) * 3.7, y + 3.2, Math.sin(a2) * 3.7], .09, .09, { col: trim, mat: 'metal', sides: 5 }); }
  }
  if (!o.noRoof) { b.ball([0, y + 4.75, 0], .42, { col: o.lamp || 0xffc65c, mat: 'metal', glow: true }); b.lights.push({ p: [0, y + 3.9, 0], col: [1, .78, .45], power: o.lampPower || 1.2 }); }
  // terminal: a potting bench with a screen; the client draws the live screen on it
  const kz = -2.55, ky = y + .33;
  b.box([0, ky + .1, kz - .2], [1.7, .3, .4], { col: wood }); b.box([0, ky + .86, kz - .24], [1.62, 1.06, .1], { col: trim, mat: 'metal', rot: [-.2, 0, 0] });
  b.cyl([-1.12, ky + .3, kz], .24, .32, .56, { col: 0xd9694a, mat: 'brick', sides: 8 }); b.ball([-1.12, ky + .82, kz], .32, { col: 0x57b36a, mat: 'leaf' });
  b.cyl([1.12, ky + .3, kz], .24, .32, .56, { col: 0xd9694a, mat: 'brick', sides: 8 }); b.ball([1.12, ky + .8, kz], .29, { col: 0xf2a541, mat: 'leaf' });
  return { kiosk: { p: [0, ky + .88, kz - .165], pitch: -.2 }, mirror: [2.75, y + .33, -1.5], spawns: [...Array(10)].map((_, i) => { const a = Math.PI * (.12 + i * .084); return [Math.cos(a) * (i % 2 ? 1.5 : 2.6), y + 1.1, Math.sin(a) * (i % 2 ? 1.5 : 2.6)]; }) };
}
function flatten(h, y, r = 5, soft = 4) { return (x, z) => mix(y, h(x, z), smooth(r, r + soft, Math.hypot(x, z))); }
const rim = (x, z, R, up) => smooth(R - 6, R, Math.hypot(x, z)) * up;

// ───────────────────────── 1. Forest
function grove() {
  const b = new Build(11), R = 33;
  const h = flatten((x, z) => noise(x * .09, z * .09) * 1.6 + noise(x * .3, z * .3) * .25 + rim(x, z, R, 7), 0);
  const trees = [[9, 5, 12], [15, -5, 14], [6, -12, 13], [-5, -14, 15], [-13, -6, 12], [-14, 6, 14], [-5, 12, 12], [5, 15, 15], [17, 14, 13], [22, 4, 11], [-22, -1, 13], [-17, 17, 12], [-14, -18, 13], [15, -18, 12], [25, -11, 12], [-25, -13, 11], [0, 25, 13], [0, -25, 12], [-25, 11, 11], [11, 25, 12]];
  const greens = [0x2f9e78, 0x4cb86a, 0x1f8a8a, 0x86c552], tops = [];
  trees.forEach(([x, z, H], i) => {
    const y = h(x, z), r = .5 + b.rand() * .14, col = i % 3 ? 0x8a5a4a : 0x6f5470;
    b.cyl([x, y + H / 2 - .5, z], r, r * .55, H + 1, { col, sides: 8 });
    for (let k = 0; k < 4; k++) { const a = k * 1.571 + i, l = r * 2.1; b.rod([x + Math.cos(a) * l, y - .15, z + Math.sin(a) * l], [x, y + 1.1, z], .1, .2, { col, sides: 5 }); }
    const c = greens[i % 4]; b.ball([x, y + H + .4, z], 2.1, { col: c, mat: 'leaf' });
    for (let k = 0; k < 4; k++) { const a = k * 1.571 + i * .7, q = 1.7 + b.rand() * .7, yy = y + H - .9 - b.rand() * 1.5; b.ball([x + Math.cos(a) * q, yy, z + Math.sin(a) * q], 1.1 + b.rand() * .55, { col: greens[(i + k % 2) % 4], mat: 'leaf' }); }
    for (let k = 0; k < 4; k++) { const a = i * 2.1 + k * 2.4, yy = y + 2 + k * (H - 5) / 4, l = 1.3 + b.rand() * .5; b.rod([x, yy, z], [x + Math.cos(a) * l, yy + .55, z + Math.sin(a) * l], .13, .07, { col, sides: 5 }); }
    if (i < 8) { const py = y + 4.2 + (i % 3) * 1.1; tops.push([x, py, z]); b.cyl([x, py, z], 1.75, 1.75, .16, { col: 0xc58b55, sides: 10, bore: r * .7 }); for (let k = 0; k < 5; k++) { const a = k * 1.257; b.rod([x + Math.cos(a) * .3, py - 1.1, z + Math.sin(a) * .3], [x + Math.cos(a) * 1.5, py - .06, z + Math.sin(a) * 1.5], .06, .06, { col: 0x9a6a45, sides: 4 }); } b.cog(x + 1.2, py + .7, z); }
    for (let k = 0; k < 3; k++) { const a = k * 2.1 + i; b.ball([x + Math.cos(a) * 1.9, y + H - 2.2, z + Math.sin(a) * 1.9], .17, { col: 0xff7d4d, ghost: true, glow: true }); }
  });
  for (let i = 0; i < 8; i++) { const a = tops[i], c = tops[(i + 1) % 8], d = Math.hypot(c[0] - a[0], c[2] - a[2]), ux = (c[0] - a[0]) / d, uz = (c[2] - a[2]) / d; b.bridge([a[0] + ux * 1.65, a[1], a[2] + uz * 1.65], [c[0] - ux * 1.65, c[1], c[2] - uz * 1.65], .5, 0xd6a066); }
  [[11, -1, 1, .7], [-9, 1, 1.2, .9], [1, 9, .9, .6], [-10, 14, 1.3, 1.1], [20, -14, 1.2, 1], [-20, -8, 1.1, .8], [13, 19, 1.2, 1.2], [3, -19, 1.1, .8]].forEach(([x, z, r, k]) => b.springcap(x, h(x, z), z, r, k));
  const L = [[-11, -11], [-18, -13.5]]; b.rod([L[0][0], h(...L[0]) + .75, L[0][1]], [L[1][0], h(...L[1]) + .75, L[1][1]], 1.15, 1.05, { col: 0x7a5140, sides: 9, bore: .86 }); b.cog(-14.5, h(-14.5, -12.2) + .75, -12.2);
  b.rod([20, h(20, 9) + .5, 9], [14, h(14, 10) + .55, 10], .5, .4, { col: 0x6f5470, sides: 8 });
  b.gear([-3, h(-3, 19) + 1.4, 19], 2, .5, 0xb96a4b, [1.35, .4, 0]); b.cog(-3, h(-3, 19) + 1.7, 19); b.gear([20, h(20, -3) + .3, -1], 1.4, .45, 0x5f8f95, [.15, 0, .1]);
  for (let i = 0; i < 26; i++) { const a = b.rand() * 6.28, r = 8 + b.rand() * 21, x = Math.cos(a) * r, z = Math.sin(a) * r, s = .35 + b.rand() * .8; if (trees.some(t => Math.hypot(t[0] - x, t[1] - z) < 2)) continue; b.ball([x, h(x, z) + s * .2, z], s, { col: 0x8d93a8, mat: 'rock', jag: .12 }); }
  b.tufts(h, 420, 30, [0x4fc07a, 0x7fd063, 0x2aa58c, 0xf5b84d, 0xe86a9a], 5);
  const k = hub(b, 0); const f = heightField(h);
  return { ...k, solids: b.solids, cogs: b.cogs, lights: b.lights, field: fence(f, R - 1.2), meshField: f, bounds: [-34, -4, -34, 34, 12, 34], cell: .85, fieldMat: () => 'soil', fieldCol: (x, y, z, n) => n[1] < .72 ? 0x9b6f5e : noise(x * .25, z * .25) > .25 ? 0x74c065 : 0x52ab6c,
    sky: { top: 0x3aa6c9, low: 0xffe3b0, fog: 0xbfe3d3, near: 25, far: 95, sun: [.45, .75, .35], sunCol: [1.05, .95, .78], amb: [.5, .58, .68] } };
}
// ───────────────────────── 2. Caves
function hollow() {
  const b = new Build(22);
  const N = { a: [0, 1.6, 0, 6.4], b: [15, 3, -5, 4.4], c: [11, 0, -18, 5], d: [-5, 5, -19, 5.2], e: [-18, 2, -10, 4.8], f: [-17, -1, 7, 5.4], g: [-3, 3, 18, 5.6], h: [14, 0, 14, 5], i: [2, 9, -8, 3.4], j: [22, 6, 5, 3.6], k: [-9, 9, 5, 3] };
  const E = [['a', 'b', 1.7], ['b', 'c', 1.5], ['c', 'd', 1.6], ['d', 'e', 1.7], ['e', 'f', 1.6], ['f', 'g', 1.7], ['g', 'h', 1.5], ['h', 'a', 1.8], ['a', 'f', 1.6], ['d', 'i', 1.3], ['i', 'a', 1.4], ['b', 'j', 1.3], ['j', 'h', 1.4], ['f', 'k', 1.25], ['k', 'i', 1.2], ['k', 'g', 1.25], ['a', 'c', 1.2], ['a', 'e', 1.5]];
  const air = (x, y, z) => { // positive inside open space
    let d = -9;
    for (const k in N) { const n = N[k], q = n[3] - Math.hypot(x - n[0], (y - n[1]) * 1.12, z - n[2]); d = smax(d, smin(q, (y - (n[1] - n[3] * .42)), 1), 1); }
    for (const [p, q, r] of E) { const [e, t] = capsule(x, y, z, N[p], N[q]); const fl = y - (mix(N[p][1] - N[p][3] * .42, N[q][1] - N[q][3] * .42, t)); const c = r - Math.hypot(e); d = smax(d, smin(c + Math.max(0, 0), Math.max(fl, c - 1.2), .5), .8); }
    return d + noise(x * .55 + y * .4, z * .55 - y * .3) * .16;
  };
  const f = (x, y, z) => air(x, y, z) * .86;
  const floorY = (x, z, y0) => { let y = y0; for (let i = 0; i < 200 && f(x, y, z) > .01; i++) y -= Math.max(.02, f(x, y, z) * .8); return y; };
  const cols = [[.35, 1, .8], [1, .45, .75], [1, .75, .35], [.5, .65, 1]], hex = [0x54f0c8, 0xff7ac0, 0xffc45e, 0x86a6ff];
  Object.values(N).forEach((n, i) => {
    if (i) b.cog(n[0], floorY(n[0], n[2], n[1]) + 1, n[2]);
    b.lights.push({ p: [n[0], n[1] + n[3] * .35, n[2]], col: cols[i % 4], power: n[3] * .75 });
    const m = i ? 7 : 5; for (let k = 0; k < m; k++) {
      const a = k * 6.283 / m + i, r = n[3] * .72, x = n[0] + Math.cos(a) * r, z = n[2] + Math.sin(a) * r, y = floorY(x, z, n[1]);
      if (f(x, n[1], z) < .4) continue; const H = .8 + b.rand() * 1.3;
      if (k % 3 === 0) for (let c = 0; c < 3; c++) b.cyl([x + (c - 1) * .3, y + H * .34, z + (c % 2) * .3], .2, .03, H * (1 - c * .2), { col: hex[(i + k) % 4], mat: 'rock', glow: true, sides: 5, rot: [(b.rand() - .5) * .7, 0, (c - 1) * -.4] });
      else if (k % 3 === 1) b.springcap(x, y, z, .85, .5 + b.rand() * .6, hex[(i + 1) % 4]);
      else b.cyl([x, y + H * .4, z], .45, .08, H + .4, { col: 0x6b5a86, mat: 'rock', sides: 6 });
    }
    for (let k = 0; k < 4; k++) { const a = k * 1.57 + i * .9, r = n[3] * .4, x = n[0] + Math.cos(a) * r, z = n[2] + Math.sin(a) * r; let y = n[1]; for (let c = 0; c < 200 && f(x, y, z) > .01; c++) y += Math.max(.02, f(x, y, z) * .8); const l = 1 + b.rand() * 1.6; b.rod([x, y + .5, z], [x + (b.rand() - .5) * .8, y - l, z], .22, .05, { col: 0x9a7bb0, mat: 'wood', sides: 5 }); b.ball([x, y - l * .3, z], .1, { col: hex[(k + i) % 4], ghost: true, glow: true }); }
  });
  // root ladders up to the high galleries
  for (const [x, z, y0, y1] of [[2.4, -6.6, 1, 8], [-9.5, 6.5, 1, 9]]) for (let y = y0; y < y1; y += .7) b.rod([x - .5, y, z], [x + .5, y + .15, z], .07, .06, { col: 0xb98a5e, sides: 5 });
  const y = N.a[1] - N.a[3] * .42; const k = hub(b, y - .1, { noRoof: true, wood: 0x7b5a8c, floor: 0x8a6fa3, trim: 0x2f8f83 }); b.ball([0, y + 5.2, 0], .5, { col: 0xffd98a, glow: true, mat: 'metal' }); b.rod([0, y + 5.4, 0], [0, y + 8.4, 0], .06, .06, { col: 0x7b5a8c, sides: 4 }); b.lights.push({ p: [0, y + 4.4, 0], col: [1, .85, .6], power: 5 });
  return { ...k, solids: b.solids, cogs: b.cogs, lights: b.lights, field: f, bounds: [-26, -7, -28, 29, 16, 27], cell: .62, fieldMat: () => 'rock', fieldCol: (x, y, z, n) => n[1] > .6 ? 0x7a6a9c : n[1] < -.4 ? 0x4b4478 : 0x5f5790,
    sky: { top: 0x0c0a1e, low: 0x0c0a1e, fog: 0x1a1636, near: 6, far: 42, sun: null, sunCol: [0, 0, 0], amb: [.42, .4, .58] } };
}
// ───────────────────────── 3. City
function city() {
  const b = new Build(33), R = 34, wall = [0xf08a5d, 0x4fb0ae, 0xf3c969, 0xd96c8a, 0x7f9fd6, 0xe9e1cf], h = () => 0;
  const lots = []; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (i || j) lots.push([i * 11.5, j * 11.5]);
  lots.forEach(([x, z], i) => {
    const w = 6.4 + (i % 3) * .5, d = 6.4 + (i % 2) * .7, H = 4 + ((i * 7) % 5) * 1.9, col = wall[i % 6], edge = Math.max(Math.abs(x), Math.abs(z)) > 20;
    b.box([x, H / 2 - .1, z], [w, H + .2, d], { col, mat: 'brick', r: .06 });
    b.box([x, H + .05, z], [w + .5, .22, d + .5], { col: 0xefe6d4, mat: 'brick' }); // cornice: grab the lip to pull up
    for (let f = 1.6; f < H - 1; f += 1.9) for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const o of [-1.8, 0, 1.8]) {
      const px = x + sx * (w / 2 + .02) + sz * o, pz = z + sz * (d / 2 + .02) + sx * o;
      b.box([px, f + .45, pz], [sx ? .1 : 1, 1, sz ? .1 : 1], { col: (i + Math.round(f + o)) % 4 ? 0x3c5c7c : 0xffdf8a, glow: !((i + Math.round(f + o)) % 4), mat: 'metal', ghost: true });
      b.box([px + sx * .12, f - .12, pz + sz * .12], [sx ? .42 : 1.2, .14, sz ? .42 : 1.2], { col: 0xefe6d4, mat: 'brick' });
    }
    // rooftop nursery
    const ry = H + .16; for (const o of [-1, 1]) { b.box([x + o * w * .28, ry + .25, z], [1, .5, d * .6], { col: 0x9a6a45 }); for (let k = -1; k <= 1; k++) b.ball([x + o * w * .28, ry + .8, z + k * 1.2], .52, { col: k ? 0x4cb86a : 0xf2618c, mat: 'leaf' }); }
    b.cog(x, ry + .8, z);
    if (i % 4 === 0) { for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.cyl([x + a * .9, ry + 1.1, z + c * .9 + 0], .08, .08, 2.2, { col: 0x5a4a55, mat: 'metal', sides: 5 }); b.cyl([x, ry + 3, z], 1.3, 1.2, 1.7, { col: 0xb96a4b, sides: 10 }); b.cyl([x, ry + 4.2, z], 1.5, .1, .8, { col: 0x2f8f83, mat: 'metal', sides: 10 }); }
    if (i % 3 === 1) b.box([x, 2.35, z + d / 2 + .8], [w * .8, .16, 1.6], { col: 0xf2618c, mat: 'spring', rot: [.18, 0, 0] }); // bouncy awning
    if (i % 3 === 0) for (let k = 0; k < H / .75; k++) b.box([x + w / 2 + .25, .6 + k * .75, z + (k % 2 ? .5 : -.5)], [.55, .12, .9], { col: 0x5f8f95, mat: 'metal' }); // stair ledges
    b.cyl([x - w / 2 - .14, H / 2, z - d / 2 + .5], .11, .11, H, { col: 0x5a6f86, mat: 'metal', sides: 6 });
  });
  const top = i => { const [x, z] = lots[i]; return [x, 4 + ((i * 7) % 5) * 1.9 + .2, z]; };
  for (const [i, j] of [[6, 7], [7, 12], [11, 6], [16, 17], [12, 17], [1, 6], [3, 8]]) { const a = top(i), c = top(j), d = Math.hypot(c[0] - a[0], c[2] - a[2]), u = [(c[0] - a[0]) / d, (c[2] - a[2]) / d]; b.beam([a[0] + u[0] * 3, a[1], a[2] + u[1] * 3], [c[0] - u[0] * 3, c[1], c[2] - u[1] * 3], .9, .16, { col: 0xd6a066 }); }
  for (let i = -2; i < 2; i++) for (let j = -2; j <= 2; j++) { const x = i * 11.5 + 5.75, z = j * 11.5; b.cyl([x, 2, z + 4.6], .08, .06, 4, { col: 0x3c5c7c, mat: 'metal', sides: 6 }); b.ball([x, 4.15, z + 4.6], .24, { col: 0xffe3a1, glow: true, mat: 'metal' }); if ((i + j) & 1) { b.box([x, .3, z - 1.5], [1.5, .6, 1.5], { col: 0x9a6a45 }); b.ball([x, 1.1, z - 1.5], .85, { col: 0x57b36a, mat: 'leaf' }); } else { b.box([x, .5, z + 1.5], [1.2, 1, 1.2], { col: 0xd6a066, rot: [0, i + j, 0] }); b.box([x + .3, 1.4, z + 1.4], [.8, .8, .8], { col: 0xc58b55, rot: [0, i * 2, 0] }); } }
  const f = heightField(h); const k = hub(b, 0, { floor: 0xe9e1cf, mat: 'brick' });
  for (let i = 0; i < 4; i++) b.box([[0, 0, -1, 1][i] * R * .98, 5, [-1, 1, 0, 0][i] * R * .98], [i < 2 ? R * 2 : 1, 12, i < 2 ? 1 : R * 2], { col: [0x7f9fd6, 0x4fb0ae, 0xd96c8a, 0xf3c969][i], mat: 'brick' });
  return { ...k, solids: b.solids, cogs: b.cogs, lights: b.lights, field: (x, y, z) => Math.min(f(x, y, z), R - Math.abs(x), R - Math.abs(z)), meshField: f, bounds: [-35.4, -3, -35.4, 35.4, 3, 35.4], cell: 1.2, fieldMat: () => 'rock', fieldCol: (x, y, z) => { const s = v => Math.abs(((v + 34.5) % 11.5) - 5.75); return Math.max(Math.abs(s(x)), Math.abs(s(z))) > 4.7 ? (Math.abs(s(x)) > 4.7 && Math.abs(s(z)) > 4.7 ? 0x596a86 : 0x64759a) : 0xb9ae9f; },
    sky: { top: 0x5a6fd0, low: 0xffb48a, fog: 0xf0b9a0, near: 30, far: 110, sun: [-.6, .55, .4], sunCol: [1.05, .82, .66], amb: [.58, .56, .7] } };
}
// ───────────────────────── 4. Mountains
function crags() {
  const b = new Build(44), R = 36;
  const mesas = [[0, 0, 6.5, 0], [14, -6, 5, 7], [11, 11, 5.5, 4], [-3, 17, 5, 9], [-16, 9, 5.5, 13], [-18, -8, 5, 9], [-5, -17, 6, 15], [9, -21, 4.5, 11], [25, 5, 4, 11], [-27, 1, 3.6, 17], [22, 20, 4, 8]];
  const h = (x, z) => { let y = -4 + noise(x * .12, z * .12) * 1.5; for (const [mx, mz, r, H] of mesas) { const d = Math.hypot(x - mx, z - mz) + noise(x * .5, z * .5) * .5, t = 1 - smooth(r, r + 2.6 + H * .1, d); if (t > 0) { const v = mix(y, H + noise(x * .3, z * .3) * .12 * Math.min(1, H), t); if (v > y) y = v; } } return Math.max(y, -4 + rim(x, z, R, 24)); };
  const hf = heightField(h), arch = [[14, 7, -6], [18, 13.5, -14], [9, 11, -21]];
  const f = (x, y, z) => { let d = hf(x, y, z); if (d > 0) { const a = capsule(x, y, z, arch[0], arch[1])[0] - 1.1, c = capsule(x, y, z, arch[1], arch[2])[0] - 1; d = smin(d, smin(a, c, 1.5), 1.5); } return d; };
  const P = (i, a, r = .8) => { const m = mesas[i]; return [m[0] + Math.cos(a) * m[2] * r, m[3] + .05, m[1] + Math.sin(a) * m[2] * r]; };
  const link = (i, j, sag) => { const a = mesas[i], c = mesas[j], t = Math.atan2(c[1] - a[1], c[0] - a[0]); b.bridge(P(i, t), P(j, t + Math.PI), sag, 0xe0a45e); };
  link(1, 2, .8); link(2, 3, 1); link(3, 4, 1); link(4, 9, .8); link(5, 6, 1.2); link(5, 9, 1); link(8, 1, .8); link(2, 10, .8); link(6, 7, 1.1);
  // climbing pegs spiralling up each mesa
  mesas.forEach(([x, z, r, H], i) => { if (!i) return; const n = Math.ceil((H + 3) / .85); for (let k = 0; k < n; k++) { const a = i * 1.3 + k * .3, y = -2.5 + k * .85; let q = r + 5; const c = Math.cos(a), s = Math.sin(a); while (q > r - 1 && f(x + c * q, y, z + s * q) > 0) q -= .05; b.box([x + c * (q + .25), y, z + s * (q + .25)], [1.1, .24, .8], { col: k % 2 ? 0xf2a541 : 0x4fb0ae, mat: 'rock', rot: [0, -a, 0] }); } b.cog(x, H + 1, z); });
  // windmills
  for (const [i, H] of [[4, 7], [6, 8], [10, 6], [8, 5]]) { const [x, z, , y] = mesas[i]; const px = x + 1.6, pz = z + 1; b.cyl([px, y + H / 2 - .2, pz], 1.2, .7, H + .4, { col: 0xf3e4c9, mat: 'brick', sides: 8 }); b.cyl([px, y + H + .5, pz], 1, .1, 1.2, { col: 0xd9694a, sides: 8 }); for (let k = 0; k < 4; k++) { const a = k * 1.571 + i, c = Math.cos(a), s = Math.sin(a); b.beam([px, y + H - .3, pz - 1.15], [px + c * 3.6, y + H - .3 + s * 3.6, pz - 1.15], .16, .16, { col: 0x9a6a45 }); b.beam([px + c * .9 - s * .35, y + H - .3 + s * .9 + c * .35, pz - 1.1], [px + c * 3.5 - s * .35, y + H - .3 + s * 3.5 + c * .35, pz - 1.1], .05, .7, { col: 0xfff2d8, mat: 'leaf' }); } b.ball([px, y + H - .3, pz - 1], .35, { col: 0x2f8f83, mat: 'metal' }); for (let k = 0; k < H / .9 - 1; k++) { const a = k * .8; b.box([px + Math.cos(a) * 1.05, y + .8 + k * .9, pz + Math.sin(a) * 1.05], [.6, .14, .5], { col: 0x9a6a45, rot: [0, -a, 0] }); } }
  for (let i = 0; i < 40; i++) { const a = b.rand() * 6.28, r = 8 + b.rand() * 22, x = Math.cos(a) * r, z = Math.sin(a) * r, y = h(x, z), e = Math.abs(h(x + .6, z) - y) + Math.abs(h(x, z + .6) - y); if (e > .5) continue; if (i % 3) { b.cyl([x, y + 1, z], .16, .1, 2.2, { col: 0x7a5140, sides: 6 }); b.ball([x, y + 2.5, z], .95, { col: i % 2 ? 0x57b36a : 0xf2a541, mat: 'leaf' }); } else b.springcap(x, y, z, 1.1, .7, 0x8e6bd8); }
  b.tufts((x, z) => { const y = h(x, z); return Math.abs(h(x + .4, z) - y) > .3 ? -999 : y; }, 260, 30, [0x86c552, 0x4cb86a, 0xf5b84d], 6);
  const k = hub(b, 0);
  return { ...k, solids: b.solids, cogs: b.cogs, lights: b.lights, field: fence(f, R - 1.6), meshField: f, bounds: [-37, -7, -37, 37, 22, 37], cell: .85, fieldMat: () => 'rock', fieldCol: (x, y, z, n) => n[1] > .75 ? (y < -2 ? 0x5a9f8c : 0x8fc766) : (Math.floor(y * .55 + noise(x * .2, z * .2)) & 1 ? 0xd98e6a : 0xc4735f),
    sky: { top: 0x2f7fd1, low: 0xd8f0ff, fog: 0xc6e2f2, near: 40, far: 130, sun: [.5, .7, -.45], sunCol: [1.05, .98, .85], amb: [.5, .56, .7] } };
}
// ───────────────────────── 5. Beach
function cove() {
  const b = new Build(55), R = 35;
  const h = flatten((x, z) => { const s = mix(2.6, -4.6, smooth(-6, 24, z + noise(x * .08, 3) * 5)); const isle = 3.6 * (1 - smooth(3, 9, Math.hypot(x + 13, z - 22))) + 3 * (1 - smooth(2, 7, Math.hypot(x - 17, z - 20))); return s + isle * 1.7 + noise(x * .16, z * .16) * .5 + rim(x, z, R, 10); }, 1.6, 5, 5);
  const pipe = (a, c, r, col) => { b.rod(a, c, r, r, { col, mat: 'metal', sides: 14, bore: r - .16 }); for (const p of [a, c]) { const d = c.map((v, i) => v - a[i]), L = Math.hypot(...d), q = p.map((v, i) => v + (p === a ? 1 : -1) * d[i] / L * .2); b.rod(q, q.map((v, i) => v + (p === a ? 1 : -1) * d[i] / L * .35), r + .16, r + .16, { col: 0xefe6d4, mat: 'metal', sides: 14, bore: r - .02 }); } };
  pipe([8, 2.4, 3], [15, 1, 15], 1.35, 0x2f8f83); pipe([-9, 2.6, 4], [-12, 2.4, 14], 1.3, 0xd9694a); pipe([-6, .6, 23.5], [10, .3, 22], 1.25, 0xf2a541); pipe([14, 4.4, -12], [22, 3.6, 0], 1.3, 0x7f9fd6); pipe([-20, 4.6, -14], [-10, 4.2, -18], 1.35, 0xd96c8a);
  [[11.5, 2.7, 9], [-10.5, 3.3, 9], [2, 1.2, 22.7], [18, 5.3, -6], [-15, 5.5, -16]].forEach(p => b.cog(p[0], p[1] - .7, p[2]));
  for (let k = 0; k < 17; k++) b.box([0, 1.3, 7 + k * .95], [2.4, .14, .82], { col: k % 3 ? 0xc58b55 : 0xb27a4a, rot: [0, (b.rand() - .5) * .06, 0] }); // pier
  for (let k = 0; k < 6; k++) for (const s of [-1, 1]) b.cyl([s * 1.25, -.8, 7.5 + k * 3], .17, .15, 6, { col: 0x7a5140, sides: 7 });
  b.cyl([0, 1.3, 25], 3, 3, .2, { col: 0xc58b55, sides: 12 }); b.cog(0, 2.1, 25);
  // beached pump station
  b.cyl([19, 4.2, 20], 2.2, 1.8, 6, { col: 0xe9e1cf, mat: 'brick', sides: 10 }); b.cyl([19, 7.35, 20], 2.6, 2.6, .3, { col: 0xd9694a, mat: 'metal', sides: 10 }); b.cyl([19, 8.3, 20], 1, 1, 1.7, { col: 0xffd98a, mat: 'metal', glow: true, sides: 8 }); b.cyl([19, 9.6, 20], 1.6, .1, 1, { col: 0x2f8f83, mat: 'metal', sides: 10 }); b.cog(20.8, 8.2, 20);
  for (let k = 0; k < 9; k++) { const a = k * .75; b.box([19 + Math.cos(a) * 2.25, 1.9 + k * .62, 20 + Math.sin(a) * 2.25], [1, .16, .8], { col: 0x9a6a45, rot: [0, -a, 0] }); }
  const palms = [[7, -4], [-7, -3], [12, -8], [-13, -5], [5, -14], [-4, -12], [20, 6], [-20, 2], [-14, 22], [-11, 25], [17, 16.5], [-22, -6], [24, -8], [-6, -22], [9, -22], [16, -18]];
  palms.forEach(([x, z], i) => { const y = h(x, z), H = 4.5 + b.rand() * 2.5, lx = (b.rand() - .5) * 1.6, lz = (b.rand() - .5) * 1.6; b.rod([x, y - .4, z], [x + lx * .4, y + H * .55, z + lz * .4], .32, .25, { col: 0xa87755, sides: 7 }); b.rod([x + lx * .4, y + H * .52, z + lz * .4], [x + lx, y + H, z + lz], .25, .2, { col: 0xb98a62, sides: 7 }); for (let k = 0; k < 7; k++) { const a = k * .898 + i, c = Math.cos(a), s = Math.sin(a), T = [x + lx, y + H, z + lz]; b.beam(T, [T[0] + c * 1.5, T[1] + .5, T[2] + s * 1.5], .55, .07, { col: k % 2 ? 0x2f9e78 : 0x57b36a, mat: 'leaf' }); b.beam([T[0] + c * 1.45, T[1] + .5, T[2] + s * 1.45], [T[0] + c * 2.7, T[1] - .3, T[2] + s * 2.7], .42, .06, { col: k % 2 ? 0x57b36a : 0x86c552, mat: 'leaf' }); } b.ball([x + lx, y + H - .15, z + lz], .35, { col: 0xf2618c, mat: 'leaf' }); if (i % 3 === 0) b.cog(x + lx, y + H + 1.1, z + lz); });
  [[5, 14, 0xf2618c], [-5, 17, 0xf2a541], [8, 26, 0xf2618c], [-20, 15, 0xf2a541]].forEach(([x, z, c]) => { b.cyl([x, .1, z], 1, 1, .5, { col: c, mat: 'spring', sides: 12 }); b.cyl([x, .7, z], .5, .1, .9, { col: 0xfff2d8, mat: 'metal', sides: 8 }); });
  for (let i = 0; i < 34; i++) { const a = b.rand() * 6.28, r = 7 + b.rand() * 23, x = Math.cos(a) * r, z = Math.sin(a) * r, s = .4 + b.rand() * 1.3; if (Math.abs(x) < 3 && z > 0) continue; b.ball([x, h(x, z) + s * .15, z], s, { col: i % 2 ? 0x8a7f95 : 0xa9907f, mat: 'rock', jag: .13 }); }
  for (let i = 0; i < 5; i++) b.box([-7 + i * 1.15, 2 + i * .45 + h(-7 + i, -8) * .4, -8], [1.1, 1.2 + i * .9, 1.1], { col: [0xf3c969, 0xd96c8a, 0x4fb0ae][i % 3], mat: 'sand' });
  const f = heightField(h), k = hub(b, 1.6, { floor: 0xd6a066 });
  return { ...k, solids: b.solids, cogs: b.cogs, lights: b.lights, waterY: 0, field: fence(f, R - 1.4), meshField: f, bounds: [-36, -8, -36, 36, 13, 36], cell: .9, fieldMat: () => 'sand', fieldCol: (x, y, z, n) => n[1] < .7 ? 0xb98a72 : y > 2.9 && noise(x * .3, z * .3) > -.1 ? 0x7cc06a : y < .25 ? 0xd3b483 : 0xf4dba4,
    sky: { top: 0x1f9fd8, low: 0xfff0c9, fog: 0xcfeef0, near: 35, far: 120, sun: [-.35, .8, .4], sunCol: [1.1, 1, .82], amb: [.52, .6, .7] } };
}
// ───────────────────────── 6. Snow
function terraces() {
  const b = new Build(66), R = 34;
  const lvl = (x, z) => { const v = 2.2 * smooth(9, 11, Math.hypot(x, z)) + 2.2 * smooth(15, 17, Math.hypot(x, z) + Math.sin(Math.atan2(z, x) * 3) * 1.8) + 2.4 * smooth(21, 23, Math.hypot(x, z) + Math.sin(Math.atan2(z, x) * 2 + 1) * 2.4); return v; };
  const h = (x, z) => lvl(x, z) + (noise(x * .2, z * .2) * .22) * smooth(5, 8, Math.hypot(x, z)) + rim(x, z, R, 7);
  const f = heightField(h);
  for (let i = 0; i < 6; i++) { const a = i * 1.047 + .5, c = Math.cos(a), s = Math.sin(a), up = [c * 26, h(c * 26, s * 26) + .25, s * 26], dn = [c * 8, .12, s * 8]; b.beam(dn, up, 2, .3, { col: 0x9fe3f5, mat: 'ice' }); for (const e of [-1, 1]) b.beam([dn[0] - s * e * 1.1, dn[1] + .15, dn[2] + c * e * 1.1], [up[0] - s * e * 1.1, up[1] + .15, up[2] + c * e * 1.1], .25, .6, { col: 0xf6fbff, mat: 'snow' }); }
  for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 10.5 + (i * 3.7) % 19, x = Math.cos(a) * r, z = Math.sin(a) * r, y = h(x, z), H = 1 + b.rand() * .5; if ([0, 1, 2, 3, 4, 5].some(k => Math.abs(Math.sin(a - (k * 1.047 + .5))) * r < 1.8)) continue; b.cyl([x, y + 1, z], .3, .24, 2.6, { col: 0x7a5a60, sides: 7 }); for (let k = 0; k < 4; k++) { b.cyl([x, y + 2 * H + k * 1.15 * H, z], (1.9 - k * .42) * H, .2, 1.5 * H, { col: k % 2 ? 0x3f8f98 : 0x2f7f86, mat: 'leaf', sides: 8 }); } b.ball([x, y + 6.3 * H, z], .3, { col: 0xf4fbff, mat: 'snow' }); if (i % 5 === 0) b.cog(x, y + 6.3 * H + .9, z); }
  // frost greenhouses: hollow glass-ribbed domes
  for (const [a, r] of [[0, 13], [2.09, 19.5], [4.19, 19.5], [1.05, 27], [3.6, 27]]) { const x = Math.cos(a) * r, z = Math.sin(a) * r, y = h(x, z); for (let k = 0; k < 8; k++) { const t = k * .785 + a, p = q => [x + Math.cos(t) * Math.cos(q) * 2.4, y + Math.sin(q) * 2.4, z + Math.sin(t) * Math.cos(q) * 2.4]; for (let g = 0; g < 4; g++) b.rod(p(g * .385 - .1), p((g + 1) * .385 - .1), .1, .1, { col: 0xffffff, mat: 'metal', sides: 5 }); if (k % 3) b.box([x + Math.cos(t + .39) * 2.1, y + .45, z + Math.sin(t + .39) * 2.1], [.16, .9, 1.4], { col: 0xc9f1ff, mat: 'ice', rot: [0, -(t + .39), 0] }); } b.ball([x, y + .5, z], .45, { col: 0xff9d5c, mat: 'leaf', glow: true }); b.lights.push({ p: [x, y + 1.6, z], col: [1, .6, .3], power: 2 }); b.cog(x, y + 1.7, z); }
  // frozen spouts: thin icy pillars, and rock pillars with grippy ledges
  for (let i = 0; i < 9; i++) { const a = i * .698 + .1, r = 24, x = Math.cos(a) * r, z = Math.sin(a) * r, y = h(x, z); if (i % 2) { b.cyl([x, y + 2.4, z], .9, .55, 5.4, { col: 0xa9e6f7, mat: 'ice', sides: 7 }); b.cyl([x, y + 5.2, z], 1.6, 1.3, .4, { col: 0xf6fbff, mat: 'snow', sides: 9 }); } else { b.cyl([x, y + 2.8, z], 1, .8, 6.2, { col: 0x7d86a8, mat: 'rock', sides: 7 }); for (let k = 0; k < 7; k++) b.box([x + Math.cos(k * .9) * 1, y + .7 + k * .8, z + Math.sin(k * .9) * 1], [.7, .18, .6], { col: 0xf2a541, mat: 'rock', rot: [0, -k * .9, 0] }); b.cyl([x, y + 6, z], 1.7, 1.4, .4, { col: 0xf6fbff, mat: 'snow', sides: 9 }); b.cog(x, y + 7, z); } }
  for (let i = 0; i < 9; i += 2) { if (i === 8) break; const p = k => { const a = k * .698 + .1; return [Math.cos(a) * 24, h(Math.cos(a) * 24, Math.sin(a) * 24) + 6.15, Math.sin(a) * 24]; }, a = p(i), c = p(i + 2), d = Math.hypot(c[0] - a[0], c[2] - a[2]), u = [(c[0] - a[0]) / d, (c[2] - a[2]) / d]; b.bridge([a[0] + u[0] * 1.4, a[1], a[2] + u[1] * 1.4], [c[0] - u[0] * 1.4, c[1], c[2] - u[1] * 1.4], .8, 0xd96c8a); }
  for (let i = 0; i < 8; i++) { const a = i * .785 + .1, x = Math.cos(a) * 12.5, z = Math.sin(a) * 12.5; b.springcap(x, h(x, z), z, 1, .6, i % 2 ? 0xf2618c : 0x8e6bd8); }
  const k = hub(b, 0, { floor: 0xf0d9c0, lampPower: 2 });
  return { ...k, solids: b.solids, cogs: b.cogs, lights: b.lights, field: fence(f, R - 1.2), meshField: f, bounds: [-35, -2, -35, 35, 15, 35], cell: .85, fieldMat: () => 'snow', fieldCol: (x, y, z, n) => n[1] < .6 ? 0x8fa3cf : noise(x * .2, z * .2) > .3 ? 0xe2eeff : 0xf6fbff,
    sky: { top: 0x37448f, low: 0xf7b7c8, fog: 0xc9c6e6, near: 25, far: 95, sun: [.6, .5, .5], sunCol: [.98, .82, .78], amb: [.5, .55, .78] } };
}

export const MAPS = [
  { id: 'grove', name: 'Mosswork Grove', kind: 'Forest', make: grove }, { id: 'hollow', name: 'Glowroot Hollow', kind: 'Caves', make: hollow },
  { id: 'city', name: 'Planter Row', kind: 'City', make: city }, { id: 'crags', name: 'Windmill Crags', kind: 'Mountains', make: crags },
  { id: 'cove', name: 'Tidepipe Cove', kind: 'Beach', make: cove }, { id: 'terraces', name: 'Frostglass Terraces', kind: 'Snow', make: terraces }
];
const cache = {};
export function getMap(id) { const m = MAPS.find(m => m.id === id) || MAPS[0]; if (cache[m.id]) return cache[m.id];
  const map = cache[m.id] = { id: m.id, name: m.name, kind: m.kind, ...m.make() }; map.world = new World(map);
  for (const c of map.cogs) for (let i = 0; i < 30 && map.world.dist(...c) < .3; i++) c[1] += .25; // lift cogs clear of anything they landed in
  return map;
}
