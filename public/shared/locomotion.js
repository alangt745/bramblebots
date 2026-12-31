// Arm-powered movement. A hand that touches something stays planted, and whatever distance
// the real hand travels past it moves the body the opposite way. Let go while moving and you fly.
import { HAND_R, HEAD_R, BODY_R, BODY_DROP, MATERIALS } from './world.js';

export const TUNING = {
  gravity: 9.8, reach: 1.05, launchGain: 1.12, launchMin: 0.35, launchMax: 7.4, memory: 0.085,
  skin: 0.018, letGo: 0.75, airDrag: 0.02, terminal: 24
};
const len = v => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);

export class ArmLocomotion {
  constructor(world, tuning = {}) {
    this.world = world; this.tune = { ...TUNING, ...tuning };
    this.pos = [0, 0, 0]; this.vel = [0, 0, 0]; this.yaw = 0;
    this.head = [0, 1.4, 0]; this.boost = 1; this.waterY = -Infinity;
    this.hands = [0, 1].map(() => ({ at: [0, 1, 0], want: [0, 1, 0], prevWant: [0, 1, 0], touching: false, normal: [0, 1, 0], mat: 'soil', active: false, wet: false }));
    this.history = []; this.events = []; this.airTime = 0;
    this.mods = { speed: 1, jump: 1, gravity: 1 }; this.thrust = null; this.noclip = false; this.scale = 1; // developer menu only
  }
  teleport(p, yaw = this.yaw, headLocal = [0, 1.4, 0]) {
    this.yaw = yaw; this.vel = [0, 0, 0]; this.history.length = 0;
    const h = this.turned(headLocal); this.pos = [p[0] - h[0], p[1] - h[1], p[2] - h[2]]; this.head = [...p];
    for (const k of this.hands) { k.active = false; k.touching = false; }
  }
  turned(v) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw); return [c * v[0] + s * v[2], v[1], c * v[2] - s * v[0]]; }
  toWorld(v) { const t = this.turned(v); return [t[0] + this.pos[0], t[1] + this.pos[1], t[2] + this.pos[2]]; }
  turn(angle, headLocal) { // turn around the head, not the play-area centre
    const a = this.turned(headLocal); this.yaw += angle; const b = this.turned(headLocal);
    this.pos[0] += a[0] - b[0]; this.pos[2] += a[2] - b[2];
    for (const k of this.hands) { k.active = false; k.touching = false; }
    const c = Math.cos(angle), s = Math.sin(angle), v = this.vel; this.vel = [c * v[0] + s * v[2], v[1], c * v[2] - s * v[0]];
    this.history.length = 0;
  }
  // headLocal / handLocals: tracked positions in play-area space. A null hand is untracked.
  step(dt, headLocal, handLocals) {
    this.events.length = 0;
    dt = Math.min(dt, 0.05); if (dt <= 0) return;
    const T = this.scale === 1 ? this.tune : { ...this.tune, reach: this.tune.reach * this.scale, letGo: this.tune.letGo * this.scale }, neck = 0.12 * this.scale, W = this.world, startPos = [...this.pos];

    // 1. The head moved for real: stop it at walls by shifting the play area back.
    this.offset = this.turned(headLocal);
    this.moveHead(this.toWorld(headLocal));

    // 2. Hands
    let push = [0, 0, 0], planted = 0, slipping = 0;
    const shoulder = [this.head[0], this.head[1] - neck, this.head[2]];
    this.hands.forEach((h, i) => {
      const local = handLocals[i];
      if (!local) { h.active = false; h.touching = false; return; }
      const want = this.toWorld(local), arm = [want[0] - shoulder[0], want[1] - shoulder[1], want[2] - shoulder[2]], L = len(arm);
      if (L > T.reach) for (let k = 0; k < 3; k++) want[k] = shoulder[k] + arm[k] * T.reach / L;
      h.prevWant = h.active ? h.want : want; h.want = want;
      if (this.noclip) { h.at = want; h.active = true; h.touching = false; return; }
      if (!h.active) { // just started tracking: begin from the shoulder so a hand can't start inside a wall
        const f = W.sweep(shoulder, want, HAND_R); h.at = shoulder.map((v, k) => v + (want[k] - v) * f); h.active = true; h.touching = false;
      }
      const was = h.touching; h.touching = false;
      if (was) { // still pressed on the surface?
        const off = (want[0] - h.at[0]) * h.normal[0] + (want[1] - h.at[1]) * h.normal[1] + (want[2] - h.at[2]) * h.normal[2];
        const lifted = W.dist(...want) - HAND_R > T.skin && W.sweep(h.at, want, HAND_R) === 1;
        if (off < T.skin && !lifted && W.dist(...h.at) - HAND_R < T.skin + 0.01) h.touching = true;
        else if (off > 0) { // step clear of the old surface so a corner's other face is seen properly
          const to = h.at.map((v, k) => v + h.normal[k] * Math.min(off, 0.03)); if (W.dist(...to) >= HAND_R - 0.004) h.at = to;
        }
      }
      if (!h.touching) {
        const f = W.sweep(h.at, want, HAND_R);
        h.at = h.at.map((v, k) => v + (want[k] - v) * f);
        if (f < 1) {
          h.touching = true; h.normal = W.normal(...h.at); h.mat = W.material(...h.at);
          if (!was) this.events.push({ type: 'touch', hand: i, mat: h.mat, speed: len(want.map((v, k) => (v - h.prevWant[k]) / dt)) });
        }
      }
      if (h.touching) {
        const m = MATERIALS[h.mat] || MATERIALS.soil, gap = [want[0] - h.at[0], want[1] - h.at[1], want[2] - h.at[2]];
        const into = gap[0] * h.normal[0] + gap[1] * h.normal[1] + gap[2] * h.normal[2];
        const along = gap.map((v, k) => v - into * h.normal[k]);
        const slip = 1 - Math.pow(1 - m.slip, dt * 72);
        if (slip > 0) { // the slippery share of the sideways pull drags the hand instead of the body
          const to = h.at.map((v, k) => v + along[k] * slip), f = W.sweep(h.at, to, HAND_R);
          h.at = h.at.map((v, k) => v + (to[k] - v) * f);
          const d = W.dist(...h.at) - HAND_R; if (Math.abs(d) < 0.05) { h.normal = W.normal(...h.at); h.at = h.at.map((v, k) => v - h.normal[k] * d); }
        }
        for (let k = 0; k < 3; k++) push[k] += h.at[k] - want[k];
        planted++; slipping += m.slip;
      }
    });

    // 3. Body
    let move;
    if (this.thrust || this.noclip) { planted = 0; this.wasPlanted = false; for (const h of this.hands) h.touching = false; }
    if (planted) {
      move = push.map(v => v / planted);
      const slip = slipping / planted;
      if (slip > 0.3) { // on ice you keep sliding under your own speed
        this.vel[1] = 0; const keep = slip;
        move[0] += this.vel[0] * dt * keep; move[2] += this.vel[2] * dt * keep;
        this.vel[0] *= 1 - 0.1 * dt; this.vel[2] *= 1 - 0.1 * dt;
      }
    } else {
      if (this.thrust || this.noclip) { const k = 1 - Math.exp(-6 * dt); for (let i = 0; i < 3; i++) this.vel[i] += ((this.thrust ? this.thrust[i] : 0) - this.vel[i]) * k; }
      else { this.vel[1] -= T.gravity * this.mods.gravity * dt; this.swim(dt); }
      const s = len(this.vel), drag = Math.max(0, 1 - T.airDrag * dt); 
      for (let k = 0; k < 3; k++) this.vel[k] *= drag * (s > T.terminal ? T.terminal / s : 1);
      move = this.vel.map(v => v * dt);
    }
    const before = [...this.head];
    this.moveHead(this.head.map((v, k) => v + move[k]), !planted);
    const real = this.head.map((v, k) => (v - before[k]) / dt);

    // 4. Launch: the recent average speed of the body becomes its momentum on release
    this.history.push({ dt, v: real, planted: planted > 0 });
    let total = 0, n = this.history.length; while (n > 0 && total < T.memory) total += this.history[--n].dt;
    this.history.splice(0, n);
    if (planted) {
      this.wasPlanted = true; this.airTime = 0;
      const icy = slipping / planted > 0.3;
      this.launch = [0, 0, 0]; let w = 0;
      for (const e of this.history) if (e.planted) { w += e.dt; for (let k = 0; k < 3; k++) this.launch[k] += e.v[k] * e.dt; }
      for (let k = 0; k < 3; k++) this.launch[k] /= w || 1;
      if (!icy) this.vel = [0, 0, 0];
      else for (const k of [0, 2]) if (Math.abs(this.launch[k]) > Math.abs(this.vel[k])) this.vel[k] = this.launch[k];
    } else {
      this.airTime += dt;
      if (this.wasPlanted) {
        this.wasPlanted = false; const s = len(this.launch);
        if (s > T.launchMin) {
          const max = T.launchMax * this.boost, g = Math.min(T.launchGain * this.boost, max / s);
          this.vel = this.launch.map((v, k) => v * g * (k === 1 ? v > 0 ? this.mods.jump : 1 : this.mods.speed)); this.events.push({ type: 'launch', speed: s * g });
        }
      }
    }

    // 5. Free hands follow the body
    this.hands.forEach((h, i) => {
      if (!h.active) return;
      const want = this.toWorld(handLocals[i]), arm = want.map((v, k) => v - (this.head[k] - (k === 1 ? neck : 0))), L = len(arm);
      if (L > T.reach) for (let k = 0; k < 3; k++) want[k] -= arm[k] * (1 - T.reach / L);
      if (this.noclip) { h.at = want; h.want = want; return; }
      if (!h.touching) { const f = W.sweep(h.at, want, HAND_R); h.at = h.at.map((v, k) => v + (want[k] - v) * f); }
      h.want = want;
      if (len(want.map((v, k) => v - h.at[k])) > T.letGo) { // hopelessly stuck behind something
        const from = [this.head[0], this.head[1] - neck, this.head[2]], f = W.sweep(from, want, HAND_R);
        h.at = from.map((v, k) => v + (want[k] - v) * f); h.touching = false;
      }
    });
    this.speed = len(this.pos.map((v, k) => (v - startPos[k]) / dt));
  }
  swim(dt) {
    const deep = Math.min(1, Math.max(0, this.waterY - (this.head[1] - 0.45)) / 0.5);
    this.inWater = deep;
    if (!deep) { for (const h of this.hands) h.wet = false; return; }
    this.vel[1] += (this.tune.gravity * 1.06) * deep * dt;
    const d = Math.exp(-1.5 * deep * dt); for (let k = 0; k < 3; k++) this.vel[k] *= d;
    for (const h of this.hands) {
      const wet = h.active && h.want[1] < this.waterY;
      if (wet) for (let k = 0; k < 3; k++) { const v = (h.want[k] - h.prevWant[k]) / dt; this.vel[k] -= Math.max(-6, Math.min(6, v)) * 2.6 * dt; }
      if (wet && !h.wet) this.events.push({ type: 'splash' }); h.wet = wet;
    }
  }
  // Move head + body spheres in small steps and push them out of anything solid.
  moveHead(target, flying = false) {
    if (this.noclip) { for (let k = 0; k < 3; k++) { this.pos[k] = target[k] - this.offset[k]; this.head[k] = target[k]; } return; }
    const S = this.scale, W = this.world, d = target.map((v, k) => v - this.head[k]), L = len(d), steps = Math.max(1, Math.min(40, Math.ceil(L / (HEAD_R * S * 0.45))));
    const p = [...this.head], n = [0, 0, 0];
    for (let s = 0; s < steps; s++) {
      for (let k = 0; k < 3; k++) p[k] += d[k] / steps;
      for (let it = 0; it < 5; it++) {
        let fixed = false;
        for (const [r, drop] of [[HEAD_R * S, 0], [BODY_R * S, BODY_DROP * S]]) {
          const e = r - W.dist(p[0], p[1] - drop, p[2]);
          if (e > 0.0005) {
            const hit = W.hit, mat = hit === 'field' ? W.fieldMat(p[0], p[1] - drop, p[2]) : hit ? hit.mat : 'soil';
            W.normal(p[0], p[1] - drop, p[2], n); for (let k = 0; k < 3; k++) p[k] += n[k] * (e + 0.0004); fixed = true;
            const along = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
            if (along < 0) for (let k = 0; k < 3; k++) d[k] -= along * n[k];
            if (flying) {
              const v = this.vel, vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2], m = MATERIALS[mat] || MATERIALS.soil;
              if (vn < 0) {
                let out = -vn * m.bounce; if (mat === 'spring' && vn < -1) out = Math.max(out, 6.5);
                for (let k = 0; k < 3; k++) v[k] += n[k] * (out - vn);
                if (out > 1.5) { this.events.push({ type: 'bounce', mat }); it = 5; s = steps; break; }
              }
              if (n[1] > 0.6 && mat !== 'ice') { const f = Math.exp(-0.09); v[0] *= f; v[2] *= f; } // bodies scrape to a stop
            }
          }
        }
        if (!fixed) break;
      }
    }
    for (let k = 0; k < 3; k++) { this.pos[k] = p[k] - this.offset[k]; this.head[k] = p[k]; }
  }
}
