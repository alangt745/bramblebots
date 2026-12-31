// The Bramble Bot: a legless hovering garden robot. Each bot is one skinned mesh = one draw call.
import * as T from '../vendor/three.js';
import { colorOf, RANKS, RANK_COLOR, HAMMER_REACH } from '../shared/game.js';
const V = (x, y, z) => new T.Vector3(x, y, z), BONES = ['head', 'eyes', 'lamp', 'body', 'spin'];
for (const s of ['L', 'R']) BONES.push(s + 'up', s + 'fore', s + 'hand', ...['t', 'i', 'm', 'r'].flatMap(f => [s + f + '1', s + f + '2']));
const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
export const TEAM = [0, 0xff6f59, 0x2ec4b6], RUST = 0xb5522b, IT = 0xffb000;

class Parts {
  constructor() { this.list = []; }
  put(bone, geo, col, { p = [0, 0, 0], r = [0, 0, 0], s = 1, glow = 0 } = {}) { const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(new T.Matrix4().compose(V(...p), new T.Quaternion().setFromEuler(new T.Euler(...r)), typeof s === 'number' ? V(s, s, s) : V(...s))); g.computeVertexNormals(); this.list.push({ g, bone: B[bone], col, glow }); }
  build() {
    const n = this.list.reduce((a, l) => a + l.g.attributes.position.count, 0), P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), G = new Float32Array(n), I = new Uint16Array(n * 4), W = new Float32Array(n * 4); let o = 0; const c = new T.Color();
    for (const l of this.list) { const k = l.g.attributes.position.count; P.set(l.g.attributes.position.array, o * 3); N.set(l.g.attributes.normal.array, o * 3); c.set(l.col); for (let i = o; i < o + k; i++) { C.set([c.r, c.g, c.b], i * 3); G[i] = l.glow; I[i * 4] = l.bone; W[i * 4] = 1; } o += k; l.g.dispose(); }
    const g = new T.BufferGeometry(); for (const [k, a, s] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['glow', G, 1], ['skinIndex', I, 4], ['skinWeight', W, 4]]) g.setAttribute(k, new T.BufferAttribute(a, s)); return g;
  }
}
const ball = (r, w = 10, h = 7) => new T.SphereGeometry(r, w, h), tube = (a, b, h, n = 8) => new T.CylinderGeometry(a, b, h, n), slab = (x, y, z) => new T.BoxGeometry(x, y, z), ring = (r, t, n = 12) => new T.TorusGeometry(r, t, 5, n);
const star = r => { const s = new T.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, q = i % 2 ? r * .5 : r; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } return new T.ExtrudeGeometry(s, { depth: .012, bevelEnabled: false }); };

function hats(p, id) {
  const leaf = 0x57c46a;
  if (id === 'none_hat') { p.put('head', tube(.009, .013, .09, 5), 0x3f8f58, { p: [0, .2, 0] }); for (const s of [-1, 1]) p.put('head', ball(.05, 6, 4), leaf, { p: [s * .05, .25, 0], s: [1.15, .25, .6], r: [0, 0, s * .45] }); }
  if (id === 'acorn') { p.put('head', ball(.17, 10, 6), 0x8a5a3a, { p: [0, .1, .01], s: [1.02, .62, 1.02] }); p.put('head', tube(.012, .02, .06, 5), 0x5f3d28, { p: [0, .22, 0], r: [0, 0, .25] }); }
  if (id === 'pot') { p.put('head', tube(.12, .085, .13, 9), 0xd9694a, { p: [0, .2, 0] }); p.put('head', tube(.135, .135, .035, 9), 0xe98563, { p: [0, .265, 0] }); for (let i = 0; i < 3; i++) p.put('head', ball(.045, 6, 4), [0xf2618c, 0xffd05c, 0xf2618c][i], { p: [(i - 1) * .06, .33 + (i % 2) * .04, 0] }); }
  if (id === 'propeller') { p.put('head', tube(.012, .02, .09, 6), 0x9aa7b5, { p: [0, .19, 0] }); for (const s of [0, 1, 2]) p.put('spin', ball(.09, 6, 4), 0xf2a541, { p: [Math.cos(s * 2.094) * .1, .24, Math.sin(s * 2.094) * .1], s: [1, .1, .38], r: [0, -s * 2.094, .15] }); }
  if (id === 'mushroom') { p.put('head', ball(.2, 10, 6), 0x8e6bd8, { p: [0, .13, 0], s: [1, .58, 1] }); for (let i = 0; i < 5; i++) p.put('head', ball(.03, 6, 4), 0xfff2d8, { p: [Math.cos(i * 1.26) * .12, .205, Math.sin(i * 1.26) * .12] }); }
  if (id === 'cactus') for (let i = 0; i < 5; i++) { const a = -.9 + i * .45; p.put('head', tube(.004, .03, .13, 5), i % 2 ? 0x3f9f62 : 0x57c46a, { p: [0, Math.cos(a) * .2, Math.sin(a) * .2 + .01], r: [a, 0, 0] }); }
  if (id === 'crown') { p.put('head', ring(.12, .016, 14), 0xffc93c, { p: [0, .13, 0], r: [Math.PI / 2, 0, 0], glow: .3 }); for (let i = 0; i < 7; i++) p.put('head', tube(.001, .02, .09, 4), 0xffc93c, { p: [Math.cos(i * .898) * .12, .175, Math.sin(i * .898) * .12], glow: .3 }); }
}
function faces(p, id) {
  const z = -.163;
  if (id === 'round') { for (const s of [-1, 1]) p.put('head', ring(.045, .007, 14), 0xffc93c, { p: [s * .056, .015, z - .008] }); p.put('head', slab(.03, .008, .008), 0xffc93c, { p: [0, .02, z - .008] }); }
  if (id === 'goggles') { p.put('head', slab(.32, .035, .3), 0x5a3d34, { p: [0, .085, 0] }); for (const s of [-1, 1]) { p.put('head', tube(.05, .055, .04, 10), 0xc27a45, { p: [s * .06, .09, z + .005], r: [Math.PI / 2, 0, 0] }); p.put('head', tube(.038, .038, .01, 10), 0x9ff0ff, { p: [s * .06, .09, z - .02], r: [Math.PI / 2, 0, 0], glow: .5 }); } }
  if (id === 'star') { for (const s of [-1, 1]) p.put('head', star(.062), 0xf2618c, { p: [s * .062, .015, z - .022] }); p.put('head', slab(.04, .01, .01), 0xf2618c, { p: [0, .02, z - .014] }); }
  if (id === 'monocle') { p.put('head', ring(.05, .009, 14), 0xd8dde6, { p: [.056, .015, z - .01] }); p.put('head', tube(.003, .003, .15, 4), 0xd8dde6, { p: [.105, -.06, z + .02] }); }
}
function wear(p, id) {
  if (id === 'scarf') { p.put('body', ring(.115, .034, 12), 0x57c46a, { p: [0, -.165, 0], r: [Math.PI / 2, 0, 0] }); p.put('body', slab(.06, .2, .02), 0x3f9f62, { p: [.07, -.29, -.155], r: [.12, 0, .12] }); }
  if (id === 'can') { p.put('body', tube(.09, .1, .17, 9), 0x6fb7e9, { p: [0, -.32, .23] }); p.put('body', tube(.012, .02, .2, 6), 0x6fb7e9, { p: [.13, -.28, .25], r: [0, 0, -.9] }); p.put('body', ring(.06, .012, 10), 0xf2a541, { p: [-.1, -.3, .23] }); }
  if (id === 'wings') for (const s of [-1, 1]) { p.put('body', ball(.17, 8, 5), 0xf7d9a8, { p: [s * .2, -.2, .17], s: [1, .75, .07], r: [0, s * .5, s * .35] }); p.put('body', ball(.11, 8, 5), 0xf2a541, { p: [s * .16, -.4, .17], s: [1, .8, .08], r: [0, s * .5, -s * .3] }); p.put('body', ball(.04, 6, 4), 0x8e6bd8, { p: [s * .24, -.2, .17], s: [1, 1, .5] }); }
  if (id === 'medal') { p.put('body', tube(.05, .05, .015, 10), 0xffc93c, { p: [.075, -.26, -.17], r: [Math.PI / 2, 0, 0], glow: .4 }); p.put('body', slab(.035, .07, .008), 0xf2618c, { p: [.075, -.2, -.15], r: [.2, 0, 0] }); }
}
function mallet(p, ban) { // oversized garden mallet held across the right palm
  const y = -.034, x = -HAMMER_REACH, k = ban ? 1.25 : 1; p.put('Rhand', tube(.014, .017, .62, 7), ban ? 0x4a2f3a : 0xb98a5e, { p: [-.2, y, 0], r: [0, 0, Math.PI / 2] }); p.put('Rhand', ball(.026, 7, 5), 0xffd05c, { p: [.115, y, 0] });
  p.put('Rhand', tube(.075 * k, .075 * k, .2 * k, 10), ban ? 0xc8324a : 0x2ea89b, { p: [x, y, 0], r: [Math.PI / 2, 0, 0] }); for (const s of [-1, 1]) p.put('Rhand', tube(.088 * k, .088 * k, .035, 10), ban ? 0x4a2f3a : 0xd6a066, { p: [x, y, s * .095 * k], r: [Math.PI / 2, 0, 0] });
  if (ban) for (let i = 0; i < 6; i++) { const a = i * 1.047; p.put('Rhand', tube(.001, .018, .055, 5), 0xffb000, { p: [x + Math.cos(a) * .115, y + Math.sin(a) * .115, 0], r: [0, 0, a - Math.PI / 2], glow: .8 }); } else for (const s of [-1, 1]) p.put('Rhand', ball(.05, 6, 4), 0x57c46a, { p: [x - .085, y, s * .035], s: [.9, .25, .5], r: [0, s * .5, .4] });
}
function build(look, headless) {
  const p = new Parts(), main = look.main, pale = new T.Color(main).lerp(new T.Color(0xffffff), .55).getHex(), dark = 0x2b3345, rubber = 0x3a4458, palm = look.hand ?? 0x3a4458, glow = look.glow;
  if (!headless) {
    p.put('head', ball(.158, 12, 8), main, { s: [1.04, .92, 1] }); p.put('head', ball(.15, 12, 7), dark, { p: [0, .008, -.035], s: [.98, .62, .92] }); // glass visor
    for (const s of [-1, 1]) { p.put('eyes', ball(.026, 8, 6), glow, { p: [s * .056, 0, 0], s: [.85, 1.25, .4], glow: 1 }); p.put('head', tube(.045, .05, .035, 8), pale, { p: [s * .165, .0, .01], r: [0, 0, Math.PI / 2] }); }
    p.put('lamp', ball(.018, 6, 5), 0xffe08a, { glow: 1 }); hats(p, look.wear.hat); faces(p, look.wear.face);
  }
  const prof = [[.055, -.62], [.07, -.585], [.115, -.5], [.165, -.4], [.175, -.32], [.15, -.23], [.09, -.165], [0, -.15]].map(v => new T.Vector2(...v));
  p.put('body', new T.LatheGeometry(prof, 11), main); p.put('body', ring(.152, .017, 11), pale, { p: [0, -.42, 0], r: [Math.PI / 2, 0, 0] }); p.put('body', tube(.05, .05, .09, 8), rubber, { p: [0, -.13, 0] });
  p.put('body', tube(.05, .05, .02, 6), pale, { p: [0, -.315, -.17], r: [Math.PI / 2, 0, 0] }); p.put('body', tube(.034, .034, .025, 6), glow, { p: [0, -.315, -.172], r: [Math.PI / 2, 0, 0], glow: 1 });
  p.put('body', tube(.06, .045, .035, 9), rubber, { p: [0, -.635, 0] }); p.put('body', tube(.038, .012, .05, 8), 0x9ff0ff, { p: [0, -.67, 0], glow: 1 }); // hover jet
  for (const s of [-1, 1]) p.put('body', ball(.06, 8, 6), rubber, { p: [s * .185, -.2, 0] });
  wear(p, look.wear.body);
  for (const [k, s] of [['L', 1], ['R', -1]]) { // s: thumb side
    p.put(k + 'up', tube(.03, .036, .9, 7), rubber, { p: [0, 0, -.5], r: [Math.PI / 2, 0, 0] }); p.put(k + 'up', tube(.045, .045, .16, 7), main, { p: [0, 0, -.42], r: [Math.PI / 2, 0, 0] });
    p.put(k + 'fore', ball(.046, 8, 6), pale, { s: [1, 1, .14] }); p.put(k + 'fore', tube(.04, .058, .72, 7), main, { p: [0, 0, -.52], r: [Math.PI / 2, 0, 0] }); p.put(k + 'fore', tube(.062, .062, .06, 7), pale, { p: [0, 0, -.8], r: [Math.PI / 2, 0, 0] });
    p.put(k + 'hand', ball(.052, 8, 6), palm, { p: [0, 0, .012], s: [1, .5, 1.05] }); p.put(k + 'hand', ball(.038, 8, 5), pale, { p: [0, .016, .012], s: [1, .45, 1] }); p.put(k + 'hand', ball(.03, 6, 5), palm, { p: [0, 0, .055] });
    for (const [f, r] of [['t', .015], ['i', .015], ['m', .0165], ['r', .015]]) { p.put(k + f + '1', new T.CapsuleGeometry(r, .026, 2, 6), palm, { p: [0, 0, -.02], r: [Math.PI / 2, 0, 0] }); p.put(k + f + '2', new T.CapsuleGeometry(r * .92, .02, 2, 6), look.hand ?? main, { p: [0, 0, -.018], r: [Math.PI / 2, 0, 0] }); }
  }
  if (look.hammer) mallet(p, look.hammer === 'ban');
  return p.build();
}
function material(opts = {}) {
  const m = new T.MeshLambertMaterial({ vertexColors: true, ...opts });
  m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float glow; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;').replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.15, vGlow);\n#include <opaque_fragment>'); };
  return m;
}
const SOLID = material(), GHOST = material({ transparent: true, opacity: .32, depthWrite: false });
const FINGERS = { t: [.042, -.004, .018, .95], i: [.03, 0, -.038, .1], m: [0, 0, -.045, 0], r: [-.03, 0, -.038, -.1] };
const q1 = new T.Quaternion(), q2 = new T.Quaternion(), v1 = V(), v2 = V(), v3 = V(), v4 = V(), m1 = new T.Matrix4(), ONE = V(1, 1, 1), UP = V(0, 1, 0), eul = new T.Euler();

function dance(kind, t) { // hands: [x, y, z, pitch] from the head in body space
  const a = Math.sin(t * 6), b = Math.cos(t * 6), up = v => Math.max(0, v), st = Math.floor(t * 4) % 4;
  if (kind === 'wave') return { yaw: 0, bob: 0, tilt: a * .06, l: [-.34, -.62, -.12, -.6], r: [.42 + a * .16, .3, -.12, 1.4] };
  if (kind === 'groove') return { yaw: Math.sin(t * 3) * .35, bob: Math.abs(a) * .06, tilt: a * .18, l: [-.4, -.35 + a * .25, -.3, .3], r: [.4, -.35 - a * .25, -.3, .3] };
  if (kind === 'robot') return { yaw: [0, .5, 0, -.5][st], bob: [0, .03, 0, .03][st], tilt: 0, l: [-.45, st < 2 ? -.1 : -.55, -.25, st < 2 ? 1.5 : -1.5], r: [.45, st < 2 ? -.55 : -.1, -.25, st < 2 ? -1.5 : 1.5] };
  if (kind === 'disco') { const p = Math.floor(t * 2.4) % 2; return { yaw: 0, bob: up(b) * .05, tilt: p ? .16 : -.16, l: p ? [-.55, .32, -.15, 1.1] : [-.2, -.5, -.22, 0], r: p ? [.2, -.5, -.22, 0] : [.55, .32, -.15, 1.1] }; }
  return { yaw: t * 8, bob: .04, tilt: .05, l: [-.8, -.18, 0, 0], r: [.8, -.18, 0, 0] };
}
export class Avatar {
  constructor(scene, { headless = false, tag = true } = {}) {
    this.scene = scene; this.headless = headless; this.bones = BONES.map(() => { const b = new T.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
    this.skeleton = new T.Skeleton(this.bones, BONES.map(() => new T.Matrix4())); this.mesh = null; this.yaw = null; this.talk = 0; this.blink = 2; this.key = ''; this.visible = true; this.head = V(); this.t = Math.random() * 9; this.s = 1; this.sv = V(1, 1, 1); this.hv = V(1, 1, 1); this.bv = V(1, 1, 1);
    if (tag) { this.cv = document.createElement('canvas'); this.cv.width = 384; this.cv.height = 96; this.tex = new T.CanvasTexture(this.cv); this.tex.colorSpace = T.SRGBColorSpace; this.sprite = new T.Sprite(new T.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false })); this.sprite.scale.set(.6, .15, 1); scene.add(this.sprite); }
    const s = new T.Mesh(new T.CircleGeometry(.24, 14), new T.MeshBasicMaterial({ color: 0x0b1020, transparent: true, opacity: .33, depthWrite: false })); s.rotation.x = -Math.PI / 2; this.shadow = s; scene.add(s);
  }
  look(p) { // p: {name, rgb, wear, role, team, hearts}
    const main = p.team ? TEAM[p.team] : p.role === 'rusty' ? RUST : p.role === 'it' ? IT : colorOf(p.rgb), glow = p.role === 'rusty' ? 0xff5a1f : p.role === 'it' ? 0xff2e63 : 0x8ffcff;
    const key = [main, glow, p.wear.hat, p.wear.face, p.wear.body, p.role === 'ghost', p.hammer, p.hand].join(); this.s = p.scale || 1; this.anim = p.anim || ''; this.funny = p.funny || '';
    if (key !== this.key) { this.key = key; const g = build({ main, glow, wear: p.wear, hammer: p.hammer, hand: p.hand && colorOf(p.hand) }, this.headless); if (this.mesh) { this.mesh.geometry.dispose(); this.mesh.geometry = g; } else { this.mesh = new T.SkinnedMesh(g, SOLID); this.mesh.bindMode = 'detached'; this.mesh.bind(this.skeleton, new T.Matrix4()); this.mesh.boundingSphere = new T.Sphere(V(), 1.6); if (this.headless) this.mesh.frustumCulled = false; this.scene.add(this.mesh); } this.mesh.material = p.role === 'ghost' ? GHOST : SOLID; }
    const tk = [p.name, p.hearts, p.team, p.role, p.mark, p.rank].join(); if (this.sprite && tk !== this.tk) { this.tk = tk; const c = this.cv.getContext('2d'); c.clearRect(0, 0, 384, 96); c.fillStyle = p.mark ? 'rgba(200,40,80,.88)' : 'rgba(20,34,48,.72)'; c.beginPath(); c.roundRect(8, 8, 368, 80, 30); c.fill(); const gold = RANK_COLOR[p.rank || 0]; if (p.rank) { c.strokeStyle = gold; c.lineWidth = 6; c.stroke(); } c.fillStyle = gold; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 44px system-ui,sans-serif'; const h = p.hearts ? ' ' + '♥'.repeat(p.hearts) : ''; c.fillText((p.mark ? '▼ ' : '') + p.name + (p.rank ? ' · ' + RANKS[p.rank] : '') + h, 192, 50, 344); this.tex.needsUpdate = true; }
  }
  set(bone, p, q, s = ONE) { this.bones[B[bone]].matrixWorld.compose(p, q, s); }
  child(bone, parent, p, q, s = ONE) { this.bones[B[bone]].matrixWorld.multiplyMatrices(this.bones[B[parent]].matrixWorld, m1.compose(p, q, s)); }
  pose(pose, dt, vel = null) {
    if (!this.mesh) return; this.t += dt; const [H, L, R] = pose.parts, hq = q1.set(...H.q).normalize().clone(), hp = this.head.set(...H.p).clone(), S = this.s, D = this.anim && dance(this.anim, this.t), fun = this.funny, w = Math.sin(this.t * 7); this.sv.setScalar(S); this.hv.setScalar(S * (fun === 'bighead' ? 1.9 : 1)); this.bv.setScalar(S); if (fun === 'jelly') { this.bv.set(S * (1 + w * .22), S * (1 - w * .16), S * (1 + w * .22)); this.hv.set(S * (1 - w * .14), S * (1 + w * .2), S * (1 - w * .14)); }
    if (D) { hp.y += D.bob * S; hq.premultiply(q2.setFromAxisAngle(UP, D.yaw)); } if (fun === 'spinhead') hq.multiply(q2.setFromAxisAngle(UP, this.t * 9)); if (fun === 'wobble') hq.multiply(q2.setFromEuler(eul.set(0, 0, w * .55, 'XYZ'))); this.set('head', hp, hq, this.hv); this.mesh.boundingSphere.center.copy(hp);
    this.blink -= dt; if (this.blink < -.12) this.blink = 1.5 + Math.random() * 4; this.child('eyes', 'head', v1.set(0, .012, -.172), q2.identity(), v2.set(1, this.blink < 0 ? .1 : 1, 1)); const k = 1 + this.talk * 2.2; this.child('lamp', 'head', v1.set(.165, .06, .01), q2.identity(), v2.set(k, k, k)); this.child('spin', 'head', v1.set(0, 0, 0), q2.setFromAxisAngle(UP, this.t * 7));
    const f = v1.set(0, 0, -1).applyQuaternion(q2.set(...H.q).normalize()); if (Math.abs(f.y) < .93) { const y = Math.atan2(-f.x, -f.z); if (this.yaw === null) this.yaw = y; let d = ((y - this.yaw + Math.PI) % 6.2832 + 6.2832) % 6.2832 - Math.PI; this.yaw += d * Math.min(1, dt * (Math.abs(d) > .8 ? 12 : 5)); }
    const bq = new T.Quaternion().setFromAxisAngle(UP, (this.yaw || 0) + (D ? D.yaw : 0)); if (D || fun === 'wobble') bq.multiply(q2.setFromEuler(eul.set(0, 0, D ? D.tilt : -w * .35, 'XYZ'))); else if (vel) { v1.set(...vel).applyQuaternion(q2.copy(bq).invert()); bq.multiply(q2.setFromEuler(eul.set(T.MathUtils.clamp(-v1.z * -.05, -.45, .45), 0, T.MathUtils.clamp(-v1.x * .05, -.4, .4)))); }
    const bp = v2.copy(hp); bp.y += Math.sin(this.t * 2) * .006; this.set('body', bp, bq, this.bv); const base = bp.clone();
    for (const [n, part, s, o] of [['L', L, -1, 0], ['R', R, 1, 3]]) {
      let hand = v3.set(...part.p).clone(), q = new T.Quaternion(...part.q).normalize(); if (D) { const a = n === 'L' ? D.l : D.r; hand = V(a[0], a[1], a[2]).multiplyScalar(S).applyQuaternion(bq).add(base); q = bq.clone().multiply(q2.setFromEuler(eul.set(a[3], 0, 0, 'XYZ'))); } this.set(n + 'hand', hand, q, this.sv);
      const sh = v1.set(s * .2 * S, -.2 * S, 0).applyQuaternion(bq).add(base).clone(), wrist = v2.set(0, 0, .06 * S).applyQuaternion(q).add(hand).clone(), d = Math.max(.05, sh.distanceTo(wrist)), l = Math.max(.33 * S, d * .505), dir = wrist.clone().sub(sh).divideScalar(d);
      const pole = v4.set(s * .7, -1, .45).applyQuaternion(bq); pole.addScaledVector(dir, -pole.dot(dir)); if (pole.lengthSq() < 1e-4) pole.set(0, 0, 1); pole.normalize();
      const el = sh.clone().addScaledVector(dir, d / 2).addScaledVector(pole, Math.sqrt(Math.max(0, l * l - d * d / 4)));
      const aim = (a, b, bone) => { const len = a.distanceTo(b); this.set(bone, a, q2.setFromUnitVectors(v1.set(0, 0, -1), v2.copy(b).sub(a).divideScalar(len || 1)), v1.set(S, S, len)); }; aim(sh, el, n + 'up'); aim(el, wrist, n + 'fore');
      const c = pose.curl; for (const f in FINGERS) { const [x, y, z, sp] = FINGERS[f], t = f === 't', cu = c[o + (t ? 0 : f === 'i' ? 1 : 2)], th = n === 'L' ? 1 : -1; this.child(n + f + '1', n + 'hand', v1.set(x * th, y, z), q2.setFromEuler(eul.set(t ? -cu * .5 : -cu * 1.25, t ? -th * (sp - cu * .75) : -th * sp, 0, 'YXZ'))); this.child(n + f + '2', n + f + '1', v1.set(0, 0, -.042), q2.setFromEuler(eul.set(-.12 - cu * (t ? .7 : 1.45), 0, 0))); }
    }
    if (this.sprite) this.sprite.position.set(hp.x, hp.y + (.46 + (fun === 'bighead' ? .16 : 0)) * S, hp.z);
  }
  ground(y) { const h = this.head.y - y; this.shadow.visible = this.visible && h < 6; this.shadow.position.set(this.head.x, y + .015, this.head.z); const s = 1 + h * .1; this.shadow.scale.set(s, s, s); this.shadow.material.opacity = .36 * Math.max(0, 1 - h / 6); }
  show(v) { this.visible = v; if (this.mesh) this.mesh.visible = v; if (this.sprite) this.sprite.visible = v; this.shadow.visible = v && this.shadow.visible; }
  dispose() { for (const o of [this.mesh, this.sprite, this.shadow]) if (o) { this.scene.remove(o); if (o !== this.sprite) o.geometry.dispose(); } this.tex?.dispose(); this.sprite?.material.dispose(); this.shadow.material.dispose(); this.skeleton.dispose(); }
}
// what a mirror standing at `at` shows of your pose
export function mirrored(pose, at, yaw, scale = 1) {
  const c = Math.cos(-yaw), s = Math.sin(-yaw), H = pose.parts[0].p, k = pose.parts.map(({ p, q }) => { const x = p[0] - H[0], y = p[1] - H[1], z = p[2] - H[2]; const lx = c * x + s * z, lz = c * z - s * x; const w = new T.Quaternion(...q).premultiply(new T.Quaternion(0, Math.sin(-yaw / 2), 0, Math.cos(yaw / 2))); return { p: [at[0] + lx * scale, at[1] + y * scale, at[2] - lz * scale], q: [-w.x, -w.y, w.z, w.w] }; });
  // reflection in z, then each part turned back so its front still faces forwards
  const flip = q => { const a = new T.Quaternion(...q).multiply(new T.Quaternion(0, 1, 0, 0)); return [a.x, a.y, a.z, a.w]; };
  return { parts: [{ p: k[0].p, q: flip(k[0].q) }, { p: k[2].p, q: flip(k[2].q) }, { p: k[1].p, q: flip(k[1].q) }], curl: [...pose.curl.slice(3), ...pose.curl.slice(0, 3)] };
}
