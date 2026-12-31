import test from 'node:test'; import assert from 'node:assert';
import { World, HEAD_R, BODY_R, BODY_DROP } from '../public/shared/world.js'; import { ArmLocomotion } from '../public/shared/locomotion.js'; import { MAPS, getMap } from '../public/shared/maps.js';
for (const { id } of MAPS) {
  const m = getMap(id), w = m.world;
  test(`${id}: spawns are clear and land on the ground`, () => { for (const s of m.spawns) { assert(w.dist(...s) > HEAD_R, 'head ' + s); assert(w.dist(s[0], s[1] - BODY_DROP, s[2]) > BODY_R, 'body ' + s); const L = new ArmLocomotion(w); L.teleport(s); for (let i = 0; i < 90; i++) L.step(1 / 72, [0, 1.4, 0], [null, null]); assert(s[1] - L.head[1] < 1.2, `fell ${s} → ${L.head}`); } });
  test(`${id}: terminal is reachable`, () => { const k = m.kiosk.p; assert(w.clear([k[0], k[1] + .1, k[2] + .15], [0, k[1] + .1, -1])); });
  test(`${id}: 10+ cogs, all in open air`, () => { const bad = m.cogs.filter(c => w.dist(...c) < .25); assert.equal(bad.length, 0, JSON.stringify(bad.map(b => [...b.map(v => +v.toFixed(1)), +w.dist(...b).toFixed(2)]))); assert(m.cogs.length >= 10); });
  test(`${id}: 40 wild players never get stuck in geometry or fall out`, () => {
    let far = 0; for (let n = 0; n < 40; n++) { const L = new ArmLocomotion(w); L.waterY = m.waterY ?? -Infinity; const s = m.spawns[n % m.spawns.length]; L.teleport(s, n); let p = [n * 1.3, n * 2.1], r = 3 + n % 5;
      for (let i = 0; i < 72 * 12; i++) { const t = i / 72 * r; if (i % 200 === 199) L.turn(1.1 + n, [0, 1.4, 0]); L.step(1 / 72, [Math.sin(t * .4) * .1, 1.4, 0], [0, 1].map(k => [(k ? .35 : -.35), 1 + Math.cos(t + p[k]) * .45, -.35 - Math.sin(t + p[k]) * .5]));
        const d = w.dist(...L.head); assert(d > HEAD_R - .06, `${L.head} depth ${d}`); assert(L.head[1] > -12 && L.head.every(Number.isFinite), 'out ' + L.head); far = Math.max(far, Math.hypot(L.head[0] - s[0], L.head[2] - s[2])); } } assert(far > 6, 'nobody got anywhere: ' + far); });
}
