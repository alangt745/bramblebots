// Turns each level into compact mesh chunks with sunlight, shadows and lamp light baked into
// vertex colours, so the headset draws the world with no lighting cost.  npm run bake [mapId]
import { writeFileSync } from 'node:fs'; import { World, rotate } from '../public/shared/world.js'; import { MAPS, getMap } from '../public/shared/maps.js';
const only = process.argv[2], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const lin = c => [16, 8, 0].map(s => Math.pow(((c >> s) & 255) / 255, 2.2)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function icosphere(n) { const t = (1 + Math.sqrt(5)) / 2; let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm), f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(t => t.map(i => v[i])); while (n--) f = f.flatMap(([a, b, c]) => { const x = norm(add(a, b)), y = norm(add(b, c)), z = norm(add(c, a)); return [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]; }); return f; }
const ICO = [0, 1, 2].map(icosphere);
function primitive(s) { // local-space triangles
  const T = [], quad = (a, b, c, d) => T.push([a, b, c], [a, c, d]);
  if (s.t === 'sph') { const n = s.ghost ? 0 : s.rad > 1.3 ? 2 : 1, k = n === 2 ? 1.012 : n ? 1.045 : 1.1; return ICO[n].map(t => t.map(v => v.map(c => c * s.rad * k))); }
  if (s.t === 'box') {
    const [x, y, z] = s.s.map(v => v / 2), face = (o, u, v, lu, lv) => { const nu = Math.max(1, Math.min(24, Math.round(lu / 1.7))), nv = Math.max(1, Math.min(24, Math.round(lv / 1.7))); const P = (i, j) => add(add(o, u, i / nu), v, j / nv); for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)); }, X = 2 * x, Y = 2 * y, Z = 2 * z;
    face([-x, y, z], [X, 0, 0], [0, 0, -Z], X, Z); face([-x, -y, -z], [X, 0, 0], [0, 0, Z], X, Z); face([-x, -y, z], [X, 0, 0], [0, Y, 0], X, Y); face([x, -y, -z], [-X, 0, 0], [0, Y, 0], X, Y); face([x, -y, z], [0, 0, -Z], [0, Y, 0], Z, Y); face([-x, -y, -z], [0, 0, Z], [0, Y, 0], Z, Y); return T;
  }
  const n = s.sides || 8, k = 1 / Math.sqrt(Math.cos(Math.PI / n)), h = s.h / 2, m = Math.max(1, Math.min(10, Math.round(s.h / 1.6))), ring = (r, y, i) => [Math.cos(i * 2 * Math.PI / n) * r * k, y, -Math.sin(i * 2 * Math.PI / n) * r * k];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) { const a = j / m, b = (j + 1) / m, ra = s.r0 + (s.r1 - s.r0) * a, rb = s.r0 + (s.r1 - s.r0) * b, ya = -h + s.h * a, yb = -h + s.h * b; quad(ring(ra, ya, i), ring(ra, ya, i + 1), ring(rb, yb, i + 1), ring(rb, yb, i)); if (s.bore) quad(ring(s.bore, yb, i), ring(s.bore, yb, i + 1), ring(s.bore, ya, i + 1), ring(s.bore, ya, i)); }
    if (s.bore) { quad(ring(s.r1, h, i), ring(s.r1, h, i + 1), ring(s.bore, h, i + 1), ring(s.bore, h, i)); quad(ring(s.bore, -h, i), ring(s.bore, -h, i + 1), ring(s.r0, -h, i + 1), ring(s.r0, -h, i)); }
    else { if (s.r1 > .02) T.push([[0, h, 0], ring(s.r1, h, i), ring(s.r1, h, i + 1)]); if (s.r0 > .02) T.push([[0, -h, 0], ring(s.r0, -h, i + 1), ring(s.r0, -h, i)]); }
  }
  return T;
}
function surfaceNets(f, B, c) { // mesh a distance field
  const n = [0, 1, 2].map(i => Math.ceil((B[i + 3] - B[i]) / c) + 1), id = (i, j, k) => (i * n[1] + j) * n[2] + k, S = new Float32Array(n[0] * n[1] * n[2]), P = (i, j, k) => [B[0] + i * c, B[1] + j * c, B[2] + k * c];
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) S[id(i, j, k)] = f(...P(i, j, k));
  const V = new Map(), vert = (i, j, k) => { const key = id(i, j, k); let v = V.get(key); if (v) return v; let p = [0, 0, 0], m = 0; for (let a = 0; a < 8; a++) for (const e of [1, 2, 4]) { if (a & e) continue; const b = a | e, A = [i + (a & 1), j + (a >> 1 & 1), k + (a >> 2)], C = [i + (b & 1), j + (b >> 1 & 1), k + (b >> 2)], x = S[id(...A)], y = S[id(...C)]; if (x < 0 === y < 0) continue; const t = x / (x - y); p = add(p, A.map((q, z) => q + (C[z] - q) * t)); m++; } v = p.map((q, z) => B[z] + q / m * c); for (let r = 0; r < 4; r++) { const d = f(...v), e = .01, g = norm([f(v[0] + e, v[1], v[2]) - f(v[0] - e, v[1], v[2]), f(v[0], v[1] + e, v[2]) - f(v[0], v[1] - e, v[2]), f(v[0], v[1], v[2] + e) - f(v[0], v[1], v[2] - e)]); v = add(v, g, -Math.max(-c * .3, Math.min(c * .3, d))); } V.set(key, v); return v; }, T = [];
  for (let i = 1; i < n[0] - 1; i++) for (let j = 1; j < n[1] - 1; j++) for (let k = 1; k < n[2] - 1; k++) { const s = S[id(i, j, k)] < 0; for (const [d, u, v] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]]]) { if (s === S[id(i + d[0], j + d[1], k + d[2])] < 0) continue; const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => vert(i - a * u[0] - b * v[0], j - a * u[1] - b * v[1], k - a * u[2] - b * v[2])); if (!s) q.reverse(); T.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); } }
  return T;
}
for (const { id } of MAPS) {
  if (only && only !== id) continue;
  const t0 = Date.now(), map = getMap(id), W = map.world, sky = map.sky, sun = sky.sun && norm(sky.sun), tris = [];
  for (const s of map.solids) for (const t of primitive(s)) { let i = 0; tris.push({ v: t.map(v => { let w = v; if (s.jag) { const j = Math.sin(v[0] * 31 + v[1] * 57 + v[2] * 13) * s.jag; w = v.map(c => c * (1 + j * .5)); } return add(rotate(s.q, w), s.p); }), col: s.col, glow: s.glow, ghost: s.ghost, solid: s }); }
  for (const t of surfaceNets(map.meshField || map.field, map.bounds, map.cell)) { const n = norm(cross(sub(t[1], t[0]), sub(t[2], t[0]))), c = t[0].map((_, i) => (t[0][i] + t[1][i] + t[2][i]) / 3); tris.push({ v: t, col: map.fieldCol(...c, n) }); }
  const up = [[0, 1, 0], [.8, .5, 0], [-.8, .5, 0], [0, .5, .8], [0, .5, -.8]].map(norm), chunks = new Map(), light = new Map(); let count = 0;
  const lightAt = (p, n) => {
    const key = [...p, ...n].map(v => Math.round(v * 50)).join(); let L = light.get(key); if (L) return L;
    const o = add(p, n, .07); let ao = 0; for (const d of up) { const e = norm(add(d, n, .9)); let m = 1; for (const s of [.25, .7, 1]) m = Math.min(m, Math.max(0, W.dist(...add(o, e, s)) / s + .12)); ao += Math.min(1, m); } ao = .38 + .62 * ao / 5;
    const hemi = .72 + .28 * n[1]; L = sky.amb.map(a => a * ao * hemi);
    if (sun) { const d = dot(n, sun); if (d > 0) { let t = .1, sh = 1; for (let i = 0; i < 60 && t < 45 && sh > .01; i++) { const q = W.dist(...add(o, sun, t)); if (Math.hypot(o[0] + sun[0] * t, o[2] + sun[2] * t) > 32) break; sh = Math.min(sh, Math.max(0, 9 * q / t)); t += Math.max(.08, q); } L = add(L, sky.sunCol, d * sh); } }
    for (const l of map.lights) { const v = sub(l.p, p), r = Math.hypot(...v), reach = 3 + l.power * 2.4; if (r > reach) continue; const d = Math.max(0, dot(n, v) / r) * .8 + .2, a = l.power * d * Math.pow(1 - r / reach, 2) / (1 + r * r * .12); if (a > .01 && (r < 1.2 || W.clear(o, add(l.p, v, -.6 / r)))) L = add(L, l.col, a); }
    light.set(key, L); return L;
  };
  for (const t of tris) {
    const n = norm(cross(sub(t.v[1], t.v[0]), sub(t.v[2], t.v[0]))); if (Math.hypot(...cross(sub(t.v[1], t.v[0]), sub(t.v[2], t.v[0]))) < 1e-5) continue;
    if (!t.ghost && t.v.every(v => W.dist(...add(v, n, .06)) < -.04)) continue; // buried
    if (t.v.some(v => v.some(c => Math.abs(c) > 127))) continue;
    const base = lin(t.col), c = t.v[0].map((_, i) => (t.v[0][i] + t.v[1][i] + t.v[2][i]) / 3), jit = 1 + (Math.abs(Math.sin(c[0] * 12.9 + c[1] * 78.2 + c[2] * 37.7) * 4375.5) % 1 - .5) * .11;
    const key = [c[0], c[1], c[2]].map(v => Math.floor(v / 18)).join(); let k = chunks.get(key); if (!k) chunks.set(key, k = { p: [], c: [] });
    for (const v of t.v) { const L = t.glow ? [1.25, 1.25, 1.25] : lightAt(v, n); for (let i = 0; i < 3; i++) k.p.push(Math.round(v[i] * 256)); k.p.push(0); for (let i = 0; i < 3; i++) k.c.push(Math.round(255 * Math.pow(Math.min(1, base[i] * L[i] * jit), 1 / 2.2))); k.c.push(255); } count++;
  }
  const list = [...chunks.values()]; let head = JSON.stringify({ chunks: list.map(k => k.p.length / 4) }); while ((head.length + 4) % 4) head += ' ';
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length); writeFileSync(new URL(`../public/maps/${id}.bin`, import.meta.url), Buffer.concat([len, Buffer.from(head), ...list.map(k => Buffer.from(new Int16Array(k.p).buffer)), ...list.map(k => Buffer.from(new Uint8Array(k.c).buffer))]));
  console.log(id, count, 'tris', list.length, 'chunks', map.solids.length, 'solids', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
