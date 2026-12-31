import test from 'node:test'; import assert from 'node:assert';
import { World, HAND_R, HEAD_R, BODY_DROP, BODY_R } from '../public/shared/world.js';
import { ArmLocomotion } from '../public/shared/locomotion.js';
const box = (p, s, mat = 'rock') => ({ t: 'box', p, s, q: [0, 0, 0, 1], r: 0.02, mat });
const flat = (mat, extra = []) => new World({ solids: [box([0, -1, 0], [200, 2, 200], mat), ...extra] });
const HEAD = [0, 1.4, 0];
function run(w, frames, hands, dt = 1 / 72, L = new ArmLocomotion(w)) {
  L.teleport([0, BODY_DROP + BODY_R + 0.05, 0], 0, HEAD);
  let top = 0; for (let i = 0; i < frames; i++) { L.step(dt, HEAD, hands(i * dt)); top = Math.max(top, L.head[1]); }
  return { L, top };
}
// both hands sweep down past the floor quickly = a jump
const jump = t => { const y = t < .5 ? 1.2 : t < .66 ? 1.2 - (t - .5) * 4 : 1.1; return [[-.3, y, -.3], [.3, y, -.3]]; };

test('gravity rests the body on the floor', () => { const { L } = run(flat('rock'), 200, () => [null, null]); assert(Math.abs(L.head[1] - BODY_DROP - BODY_R) < .02, L.head[1]); });
test('pushing down launches you upwards', () => { const { top } = run(flat('rock'), 150, jump); assert(top > 1.2 && top < 4, 'top ' + top); });
test('jump height matches at 72, 90 and 120 Hz', () => { const h = [72, 90, 120].map(f => run(flat('rock'), f * 2, jump, 1 / f).top); assert(Math.max(...h) - Math.min(...h) < .35, h.join()); });
test('pulling back along the floor drives you forwards', () => {
  const { L } = run(flat('rock'), 72, t => { const p = Math.min(1, t / .3); return [[-.3, .8, -.5 + p * .8], [.3, .8, -.5 + p * .8]]; });
  assert(L.head[2] < -.65, L.head[2]);
});
test('ice slips where rock grips', () => {
  const g = t => { const p = Math.min(1, t / .5); return [[-.3, .8, -.5 + p * .8], [.3, .8, -.5 + p * .8]]; };
  const a = run(flat('rock'), 36, g).L.head[2], b = run(flat('ice'), 36, g).L.head[2]; assert(b > a * .6, `${a} ${b}`);
});
test('hand over hand climbs between two walls', () => {
  const w = flat('rock', [box([-.75, 10, 0], [.5, 20, 6]), box([.75, 10, 0], [.5, 20, 6])]);
  const { L } = run(w, 72 * 6, t => [0, .5].map((o, i) => { const c = (t / .8 + o) % 1, x = i ? 1 : -1; return c < .55 ? [x * .47, 1.7 - c / .55 * .8, -.1] : [x * .3, .9 + (c - .55) / .45 * .8, -.1]; }));
  assert(L.head[1] > 2.5, 'height ' + L.head[1]);
});
test('spring pads bounce', () => {
  const L = new ArmLocomotion(flat('spring')); L.teleport([0, 3, 0], 0, HEAD); let low = 9, top = 0;
  for (let i = 0; i < 150; i++) { L.step(1 / 72, HEAD, [null, null]); low = Math.min(low, L.head[1]); if (low < .7) top = Math.max(top, L.head[1]); } assert(top > 2, top);
});
test('fast movement never tunnels through a thin wall', () => {
  const w = flat('rock', [box([0, 5, -3], [20, 10, .1])]); const L = new ArmLocomotion(w); L.teleport([0, 2, 0], 0, HEAD); L.vel = [0, 2, -24];
  for (let i = 0; i < 100; i++) { L.step(1 / 30, HEAD, [[-.3, 1, -.8], [.3, 1, -.8]]); assert(L.head[2] > -3); for (const h of L.hands) assert(h.at[2] > -3); }
});
test('hands stop at surfaces', () => { const { L } = run(flat('rock'), 60, () => [[-.3, .2, -.3], [.3, .2, -.3]]); for (const h of L.hands) assert(h.at[1] > HAND_R - .02, h.at[1]); });
test('leaning your real head into a wall is blocked', () => {
  const L = new ArmLocomotion(flat('rock', [box([0, 2, -1], [6, 4, .2])])); L.teleport([0, .6, 0], 0, HEAD);
  for (let i = 0; i < 72; i++) L.step(1 / 72, [0, 1.4, -i / 72 * 2], [null, null]); assert(L.head[2] >= -.9 + HEAD_R - .01, L.head[2]);
});
test('developer movement modifiers change jumps, gravity, flight and collision, and are neutral when off', () => {
  const go = m => { const L = new ArmLocomotion(flat('rock')); Object.assign(L.mods, m); return run(flat('rock'), 200, jump, 1 / 72, L).top; }, base = go({}); assert(go({ jump: 1.45 }) > base * 1.3); assert(go({ jump: 2.3 }) > go({ jump: 1.45 })); assert(go({ gravity: .35 }) > base * 1.4);
  const w = flat('rock', [box([0, 2, -2], [20, 8, .4])]), fly = clip => { const L = new ArmLocomotion(w); L.teleport([0, 1, 0], 0, HEAD); L.noclip = clip; L.thrust = [0, 0, -8]; for (let i = 0; i < 72; i++) L.step(1 / 72, HEAD, [[-.3, 1, -.4], [.3, 1, -.4]]); return L.head[2]; }; assert(fly(false) > -1.8, 'flying still hits walls'); assert(fly(true) < -4, 'no clip passes through');
  for (const s of [.6, 1.6]) { const L = new ArmLocomotion(flat('rock')); L.scale = s; L.teleport([0, 2, 0], 0, [0, 1.4 * s, 0]); for (let i = 0; i < 200; i++) L.step(1 / 72, [0, 1.4 * s, 0], [null, null]); assert(Math.abs(L.head[1] - (BODY_DROP + BODY_R) * s) < .03); }
});

test('movement is not sticky: brushing keeps speed, bodies glide then settle, a resting hand gives way', () => {
  const up = [[-.3, 1.3, -.3], [.3, 1.3, -.3]];
  for (const hz of [72, 90, 120]) { const dt = 1 / hz, mk = (y, v) => { const L = new ArmLocomotion(flat('rock')); L.teleport([0, y, 0], 0, HEAD); L.vel = [0, 0, v]; return L; };
    let L = mk(.75, -5); for (let i = 0; i < hz * .05; i++) L.step(dt, HEAD, up); for (let t = 0; t < .1; t += dt) L.step(dt, HEAD, [[-.3, .7, -.2], up[1]]); for (let i = 0; i < 3; i++) L.step(dt, HEAD, up); assert(L.vel[2] < -3.5, `brush ${hz}: ${L.vel[2]}`);
    L = mk(.75, -5); for (let i = 0; i < hz * .6; i++) L.step(dt, HEAD, [[-.3, .7, -.2], [.3, .7, -.2]]); const z = L.head[2]; for (let i = 0; i < hz * .3; i++) L.step(dt, HEAD, [[-.3, .7, -.2], [.3, .7, -.2]]); assert(Math.abs(L.head[2] - z) < .06, 'held hands still stop you');
    L = mk(.6, -5); for (let i = 0; i < hz * 5; i++) L.step(dt, HEAD, up); assert(L.head[2] < -3 && L.head[2] > -6 && Math.abs(L.vel[2]) < .05, `glide ${hz}: ${L.head[2]}`);
    L = mk(.6, 0); for (let i = 0; i < hz; i++) { const q = Math.min(1, i * dt / .25); L.step(dt, HEAD, [[-.3, .8, -.2], [.3, .8, -.5 + q * .9]]); } assert(L.head[2] < -.6, `resting hand ${hz}: ${L.head[2]}`); }
  const hill = new World({ solids: [{ t: 'box', p: [0, -1, 0], s: [40, 2, 40], q: [Math.sin(.09), 0, 0, Math.cos(.09)], r: .02, mat: 'soil' }] }), L = new ArmLocomotion(hill); L.teleport([0, .8, 0], 0, HEAD); for (let i = 0; i < 72; i++) L.step(1 / 72, HEAD, up); const z = L.head[2]; for (let i = 0; i < 72; i++) L.step(1 / 72, HEAD, up); assert(Math.abs(L.head[2] - z) < .25, 'creeps down gentle slopes ' + (L.head[2] - z));
});
