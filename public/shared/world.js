// World collision: every solid is a signed-distance function (SDF), so sweeping a hand
// or a head through the level can never tunnel through a wall. Runs in browser and Node.

export const HAND_R = 0.055, HEAD_R = 0.17, BODY_R = 0.17, BODY_DROP = 0.36;

export function quatFromEuler(x, y, z) { // order YXZ
  const c1 = Math.cos(x / 2), s1 = Math.sin(x / 2), c2 = Math.cos(y / 2), s2 = Math.sin(y / 2), c3 = Math.cos(z / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3];
}
export function rotate(q, v, out = [0, 0, 0]) {
  const [x, y, z, w] = q, [a, b, c] = v;
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  out[0] = a + w * tx + y * tz - z * ty; out[1] = b + w * ty + z * tx - x * tz; out[2] = c + w * tz + x * ty - y * tx;
  return out;
}

// distance from a point in the solid's local space
function localDist(s, x, y, z) {
  if (s.t === 'box') {
    const r = s.r, qx = Math.abs(x) - s.s[0] / 2 + r, qy = Math.abs(y) - s.s[1] / 2 + r, qz = Math.abs(z) - s.s[2] / 2 + r;
    const ax = Math.max(qx, 0), ay = Math.max(qy, 0), az = Math.max(qz, 0);
    return Math.sqrt(ax * ax + ay * ay + az * az) + Math.min(Math.max(qx, qy, qz), 0) - r;
  }
  if (s.t === 'sph') return Math.sqrt(x * x + y * y + z * z) - s.rad;
  // 'cyl': capped cone along Y, centred, r0 at the bottom, r1 at the top; optional hollow bore
  const h = s.h / 2, q = Math.sqrt(x * x + z * z), r0 = s.r0, r1 = s.r1;
  const k2x = r1 - r0, k2y = s.h;
  const cax = q - Math.min(q, y < 0 ? r0 : r1), cay = Math.abs(y) - h;
  const t = Math.max(0, Math.min(1, ((r1 - q) * k2x + (h - y) * k2y) / (k2x * k2x + k2y * k2y)));
  const cbx = q - r1 + k2x * t, cby = y - h + k2y * t;
  const sign = cbx < 0 && cay < 0 ? -1 : 1;
  const d = sign * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby));
  return s.bore ? Math.max(d, s.bore - q) : d;
}

const CELL = 4;
export class World {
  constructor(map) {
    this.map = map;
    this.field = map.field || null;
    this.fieldMat = map.fieldMat || (() => 'soil');
    this.cells = new Map();
    this.solids = map.solids.filter(s => !s.ghost);
    for (const s of this.solids) {
      s.bound = s.t === 'box' ? Math.hypot(...s.s) / 2 : s.t === 'sph' ? s.rad : Math.hypot(s.h / 2, Math.max(s.r0, s.r1));
      // half extents of the rotated solid, so that long thin planks don't fill the grid
      const e = s.t === 'box' ? s.s.map(v => v / 2) : s.t === 'sph' ? [s.rad, s.rad, s.rad] : [Math.max(s.r0, s.r1), s.h / 2, Math.max(s.r0, s.r1)];
      const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(a => rotate(s.q, a));
      const H = [0, 1, 2].map(i => Math.abs(ax[0][i]) * e[0] + Math.abs(ax[1][i]) * e[1] + Math.abs(ax[2][i]) * e[2]);
      const lo = s.p.map((v, i) => Math.floor((v - H[i] - 1) / CELL)), hi = s.p.map((v, i) => Math.floor((v + H[i] + 1) / CELL));
      for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) {
        const key = this.key(i, j, k); let c = this.cells.get(key);
        if (!c) this.cells.set(key, c = []); c.push(s);
      }
    }
    this.hit = null;
  }
  key(i, j, k) { return ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512); }
  solidDist(s, x, y, z) {
    const dx = x - s.p[0], dy = y - s.p[1], dz = z - s.p[2];
    if (s.t === 'sph') return Math.sqrt(dx * dx + dy * dy + dz * dz) - s.rad;
    const q = s.q, a = -q[0], b = -q[1], c = -q[2], w = q[3];
    const tx = 2 * (b * dz - c * dy), ty = 2 * (c * dx - a * dz), tz = 2 * (a * dy - b * dx);
    return localDist(s, dx + w * tx + b * tz - c * ty, dy + w * ty + c * tx - a * tz, dz + w * tz + a * ty - b * tx);
  }
  // Signed distance to the nearest surface. Exact when under 1 m, a safe lower bound beyond that.
  // Leaves the nearest solid (or null for terrain) in this.hit.
  dist(x, y, z) {
    let d = 1, hit = null;
    const c = this.cells.get(this.key(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL)));
    if (c) for (let i = 0; i < c.length; i++) { const e = this.solidDist(c[i], x, y, z); if (e < d) { d = e; hit = c[i]; } }
    if (this.field) { const e = this.field(x, y, z); if (e < d) { d = e; hit = 'field'; } }
    this.hit = hit;
    return d;
  }
  material(x, y, z) { this.dist(x, y, z); return this.hit === 'field' ? this.fieldMat(x, y, z) : this.hit ? this.hit.mat : 'soil'; }
  normal(x, y, z, out = [0, 0, 0]) {
    const e = 0.004;
    const nx = this.dist(x + e, y, z) - this.dist(x - e, y, z), ny = this.dist(x, y + e, z) - this.dist(x, y - e, z), nz = this.dist(x, y, z + e) - this.dist(x, y, z - e);
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    if (l === 1 && !nx && !ny && !nz) { out[0] = 0; out[1] = 1; out[2] = 0; return out; }
    out[0] = nx / l; out[1] = ny / l; out[2] = nz / l; return out;
  }
  // Move a sphere of radius r from a towards b, stopping at the first surface it meets
  // while moving into it. Returns the travelled fraction 0..1.
  sweep(a, b, r) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (L < 1e-7) return 1;
    const n = [0, 0, 0]; let t = 0;
    for (let i = 0; i < 64 && t < L; i++) {
      const f = t / L, x = a[0] + dx * f, y = a[1] + dy * f, z = a[2] + dz * f, d = this.dist(x, y, z) - r;
      if (d < 0.003) {
        this.normal(x, y, z, n);
        const into = (n[0] * dx + n[1] * dy + n[2] * dz) / L;
        if (into < -0.02) return f;             // blocked
        t += 0.012;                              // grazing or leaving: creep on
      } else t += Math.max(d * 0.95, 0.002);
    }
    return Math.min(1, t / L);
  }
  // Is there a clear line between two points? Used for shadows and tag checks.
  clear(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    for (let t = 0, i = 0; t < L && i < 200; i++) { const d = this.dist(a[0] + dx * t / L, a[1] + dy * t / L, a[2] + dz * t / L); if (d < 0.01) return false; t += Math.max(d, 0.05); }
    return true;
  }
}

export const MATERIALS = { // slip: 0 = full grip, 1 = none. bounce: speed kept when the body lands on it
  soil: { slip: 0, bounce: 0, tone: 150 }, wood: { slip: 0, bounce: 0, tone: 260 }, leaf: { slip: 0, bounce: 0.1, tone: 480 },
  rock: { slip: 0, bounce: 0, tone: 200 }, metal: { slip: 0.03, bounce: 0, tone: 620 }, brick: { slip: 0, bounce: 0, tone: 190 },
  sand: { slip: 0, bounce: 0, tone: 110 }, snow: { slip: 0, bounce: 0, tone: 130 }, ice: { slip: 0.86, bounce: 0, tone: 900 },
  spring: { slip: 0, bounce: 0.95, tone: 330 }
};
