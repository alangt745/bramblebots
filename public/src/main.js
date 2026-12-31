import * as T from '../vendor/three.js'; import { Avatar, mirrored, TEAM } from './avatar.js'; import { Sound, Voice } from './audio.js'; import { Net, ownerSaved } from './net.js'; import { Level } from './scene.js'; import { Panel } from './panel.js';
import { ArmLocomotion } from '../shared/locomotion.js'; import { HAMMER_REACH, MODES, TAG_REACH, BLOB_R, BLOB_SPEED, bodyDist, segDist, cleanCode } from '../shared/game.js';
const $ = id => document.getElementById(id), query = new URLSearchParams(location.search), V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor'); renderer.xr.setFoveation(.8); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new T.Scene(), camera = new T.PerspectiveCamera(70, 1, .05, 400), rig = new T.Group(); rig.add(camera); scene.add(rig);
const settings = { turn: 45, vignette: false, voice: 1, sound: .7 }; try { Object.assign(settings, JSON.parse(localStorage.getItem('bramble-settings') || '{}')); } catch { }
const app = { settings, id: 0, code: '', open: false, state: null, profile: null, bans: [], mapId: 'grove', sound: new Sound(), saveSettings() { app.sound.setVol(settings.sound); app.sound.setVoice(settings.voice); try { localStorage.setItem('bramble-settings', JSON.stringify(settings)); } catch { } }, askMic, respawn: () => spawn() };
const level = new Level(scene), panel = new Panel(scene, app), others = new Map(), me = new Avatar(scene, { headless: true, tag: false }), mirror = new Avatar(scene, { tag: false }); mirror.shadow.visible = false;
let loco = null, session = null, targetId = 0, ready = false, vrReady = false; const ice = await fetch('config').then(r => r.json()).then(c => c.ice).catch(() => []);
app.voice = new Voice(app.sound, (to, d) => app.net.send({ t: 'rtc', to, d }), ice);

// ── floating banner and wrist readout
class Sign { constructor(w, h, W, H, depthTest = true) { this.cv = document.createElement('canvas'); this.cv.width = W; this.cv.height = H; this.c = this.cv.getContext('2d'); this.tex = new T.CanvasTexture(this.cv); this.tex.colorSpace = T.SRGBColorSpace; this.mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest, fog: false })); this.mesh.renderOrder = depthTest ? 0 : 8; scene.add(this.mesh); this.last = ''; } write(lines, bg) { const k = lines.join('|') + bg; if (k === this.last) return; this.last = k; const { c, cv } = this; c.clearRect(0, 0, cv.width, cv.height); c.fillStyle = bg; c.beginPath(); c.roundRect(4, 4, cv.width - 8, cv.height - 8, 34); c.fill(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff3d9'; const s = cv.height / (lines.length + .5); lines.forEach((l, i) => { c.font = `700 ${Math.round(s * (i ? .55 : .72))}px "Trebuchet MS",system-ui,sans-serif`; c.fillText(l, cv.width / 2, s * (i + .75), cv.width - 36); }); this.tex.needsUpdate = true; } }
const banner = new Sign(.9, .26, 900, 260, false), watch = new Sign(.1, .05, 256, 128); banner.mesh.visible = false; let bannerUntil = 0;
function announce(a, b = '', secs = 3.2) { banner.write([a, b], 'rgba(18,51,58,.92)'); banner.mesh.visible = true; bannerUntil = performance.now() + secs * 1000; banner.fresh = true; }
const vig = new T.Mesh((() => { const g = new T.RingGeometry(.1, .6, 28, 3), c = []; for (let i = 0; i < g.attributes.position.count; i++) { const r = Math.hypot(g.attributes.position.getX(i), g.attributes.position.getY(i)); c.push(0, 0, 0, r < .12 ? 0 : 1); } g.setAttribute('color', new T.Float32BufferAttribute(c, 4)); return g; })(), new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, fog: false })); vig.position.z = -.2; vig.renderOrder = 20; vig.visible = false; camera.add(vig);

// ── server messages
const player = id => app.state?.players.find(p => p.id === id), mine = () => player(app.id);
app.net = new Net(m => ({
  welcome() { app.id = m.id; }, profile() { app.profile = m; panel.dirty = true; if (m.gain) { app.sound.play('cog'); } if (m.bought) app.sound.play('buy'); dress(); }, error() { panel.say(m.msg); app.sound.play('no'); note(m.msg); },
  async joined() { app.code = m.code; app.open = m.open; app.id = m.you; app.state = null; app.voice.reset(); for (const a of others.values()) a.dispose(); others.clear(); level.blobs.clear(); const fresh = await loadMap(m.map); if (fresh) { m.cogs.forEach((c, i) => { level.cogUp[i] = c; }); spawn(); } for (const id of m.peers) app.voice.call(id); panel.dirty = true; if (m.you) announce(m.open ? 'Public room' : `Room ${m.code}`, m.open ? level.map.name : 'Share this code with friends'); },
  state() { const old = mine(), was = app.state; app.state = m; panel.dirty = true; if (m.map !== app.mapId && !loading) loadMap(m.map).then(ok => { if (ok) { spawn(); announce(level.map.name, MODES.find(x => x.id === m.mode).name); } }); app.ends = m.ends ? performance.now() / 1000 + m.ends : 0; const now = mine(), k = MODES.find(x => x.id === m.mode); if (now && (old?.role !== now.role || was?.phase !== m.phase)) { if (m.phase === 'gather') announce(k.name, 'Starting soon'); else if (m.phase === 'rest') announce(m.note || 'Round over', 'Next round soon'); else if (m.phase === 'play' && m.mode !== 'casual') announce({ it: 'You are It!', rusty: 'You are rusty!', ghost: 'You are out', free: now.team ? `${now.team === 1 ? 'Coral' : 'Teal'} team` : 'Go!' }[now.role], { it: 'Touch someone to pass it on', rusty: 'Tag every clean bot', ghost: 'Watch until the next round', free: k.id === 'sap' ? 'Hold grip, then throw' : k.id === 'hunt' ? 'Check your wrist for your target' : 'Keep away!' }[now.role]); } if (loco) loco.boost = ['it', 'rusty'].includes(now?.role) ? 1.08 : 1; for (const p of m.players) if (p.id !== app.id) { let a = others.get(p.id); if (!a) others.set(p.id, a = new Avatar(scene)); a.look({ ...p, mark: p.id === targetId }); } dress(); },
  bans() { app.bans = m.list; panel.dirty = true; }, unbanned() { announce('You are unbanned', 'Welcome back'); },
  banned() { app.state = null; app.code = ''; app.voice.reset(); for (const a of others.values()) a.dispose(); others.clear(); level.blobs.clear(); panel.dirty = true; dress(); announce('You are banned', `By ${m.by}`, 1e6); note('You are banned from this game.'); },
  left() { others.get(m.id)?.dispose(); others.delete(m.id); app.net.tracks.delete(m.id); app.voice.drop(m.id); }, target() { targetId = m.id; for (const p of app.state?.players || []) others.get(p.id)?.look({ ...p, mark: p.id === m.id }); },
  cog() { level.cogUp[m.i] = m.up; }, blob() { level.throw(m); app.sound.play('throw', m.p); }, rtc() { app.voice.signal(m.from, m.d); }, home() { app.code = ''; },
  fx() { const at = m.id === app.id ? null : others.get(m.id)?.head.toArray(); if (m.kind === 'tag') { app.sound.play('tag', at); if (m.id === app.id) for (const i of [0, 1]) haptic(i, 1, 250); } if (m.kind === 'splat') { level.blobs.delete(m.k); app.sound.play('splat', at); if (m.id === app.id) { for (const i of [0, 1]) haptic(i, .8, 160); announce('Splat!', '', 1); } } if (m.kind === 'bonk') { app.sound.play('bonk', at); if (m.by === app.id) haptic(1, 1, 200); if (m.id !== app.id) announce(m.note, '', 2.5); } if (m.kind === 'start' || m.kind === 'end') app.sound.play(m.kind); },
  lost() { panel.say('Connection lost. Trying again…'); note('Connection lost. Trying again…'); }
})[m.t]?.());
let loading = false; async function loadMap(id) { if (level.map?.id === id) { app.mapId = id; panel.place(level.map); return true; } loading = true; app.mapId = id; try { const map = await level.load(id); if (!map) return false; panel.place(map); const L = new ArmLocomotion(map.world); if (loco) L.yaw = loco.yaw; L.waterY = map.waterY ?? -Infinity; loco = L; renderer.compile(scene, camera); ready = true; return true; } finally { loading = false; } }
function spawn() { if (!loco || !level.map) return; const s = level.map.spawns[(app.id + Math.floor(Math.random() * 3)) % level.map.spawns.length]; const h = headLocal.slice(); const look = Math.atan2(-(0 - s[0]), -(level.map.kiosk.p[2] - s[2])); loco.teleport(s, session ? look - headYaw : look, h); panel.tablet.visible = false; }
function dress() { const p = mine() || (app.profile && { ...app.profile, role: 'free', team: 0 }); if (!p) return; me.look(p); mirror.look({ ...p, role: p.role === 'ghost' ? 'free' : p.role }); }
function note(s) { $('note').textContent = s; }

// ── tracked hands and controllers
let headLocal = [0, 1.4, 0], headQ = new T.Quaternion(), headYaw = 0; const hands = [0, 1].map(() => ({ local: null, q: new T.Quaternion(), curl: [0, 0, 0], trigger: false, grip: false, src: null, vel: [], menu: 0 })), touchVals = {};
const TO_MODEL = [new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(V(0, 0, -1), V(-1, 0, 0), V(0, 1, 0))), new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)))];
const ease = (h, i, v) => { h.curl[i] += (v - h.curl[i]) * .35; }; const jv = (f, h, n, ref) => { const p = f.getJointPose(h.get(n), ref); return p && p.transform; };
function readInput(frame, ref, dt) {
  const v = frame.getViewerPose(ref); if (v) { const p = v.transform.position, o = v.transform.orientation; headLocal = [p.x, p.y, p.z]; headQ.set(o.x, o.y, o.z, o.w); const f = V(0, 0, -1).applyQuaternion(headQ); if (Math.abs(f.y) < .95) headYaw = Math.atan2(-f.x, -f.z); }
  const seen = [false, false]; let turn = 0;
  for (const s of frame.session.inputSources) {
    const i = s.handedness === 'left' ? 0 : s.handedness === 'right' ? 1 : -1; if (i < 0) continue; const h = hands[i]; h.src = s;
    if (s.hand) { // bare hands: 25 tracked joints
      const wr = jv(frame, s.hand, 'wrist', ref), mid = jv(frame, s.hand, 'middle-finger-phalanx-proximal', ref), tips = ['thumb-tip', 'index-finger-tip', 'middle-finger-tip', 'ring-finger-tip'].map(n => jv(frame, s.hand, n, ref)); if (!wr || !mid) continue; seen[i] = true; const a = wr.position, b = mid.position; h.local = [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2]; h.q.set(wr.orientation.x, wr.orientation.y, wr.orientation.z, wr.orientation.w);
      const d = (p, q) => p && q ? Math.hypot(p.position.x - q.position.x, p.position.y - q.position.y, p.position.z - q.position.z) : 1, fold = (t, far, near) => T.MathUtils.clamp((far - d(t, wr)) / (far - near), 0, 1); ease(h, 1, fold(tips[1], .165, .085)); ease(h, 2, (fold(tips[2], .17, .085) + fold(tips[3], .16, .08)) / 2); const pinch = d(tips[0], tips[1]), pm = d(tips[0], tips[2]); ease(h, 0, T.MathUtils.clamp((.09 - pinch) / .07, 0, 1)); h.trigger = pinch < (h.trigger ? .03 : .018); h.grip = h.curl[2] > (h.grip ? .45 : .7); h.menu = pm < .018 && pinch > .035 ? h.menu + dt : 0; if (h.menu > .7) { h.menu = -9; panel.toggleTablet(me.head, loco.yaw + headYaw); }
    } else { const p = s.gripSpace && frame.getPose(s.gripSpace, ref); if (!p) continue; seen[i] = true; const t = p.transform.position, o = p.transform.orientation; h.local = [t.x, t.y, t.z]; h.q.set(o.x, o.y, o.z, o.w).multiply(TO_MODEL[i]); const b = s.gamepad?.buttons || [], x = k => b[k]?.value || 0; h.trigger = x(0) > .55; h.grip = x(1) > .5; ease(h, 1, x(0)); ease(h, 2, x(1)); ease(h, 0, b[3]?.touched || b[4]?.touched || b[5]?.touched ? 1 : x(1) * .6); const menu = b[5]?.pressed; if (menu && !h.menuDown) panel.toggleTablet(me.head, loco.yaw + headYaw); h.menuDown = menu; if (i === 1) turn = s.gamepad?.axes[2] || 0; }
  }
  hands.forEach((h, i) => { if (!seen[i]) { h.local = null; h.src = null; h.trigger = h.grip = false; } });
  if (settings.turn === 0) { if (Math.abs(turn) > .25) loco.turn(-turn * 2.2 * dt, headLocal); } else if (Math.abs(turn) > .7) { if (!touchVals.turned) { touchVals.turned = true; loco.turn(-Math.sign(turn) * settings.turn * Math.PI / 180, headLocal); } } else if (Math.abs(turn) < .35) touchVals.turned = false;
}
function haptic(i, power, ms) { try { hands[i].src?.gamepad?.hapticActuators?.[0]?.pulse(power, ms); } catch { } }

// ── one frame of play
const yawQ = new T.Quaternion(), wq = new T.Quaternion(); let claimAt = 0;
function play(dt, frame) {
  readInput(frame, renderer.xr.getReferenceSpace(), dt); if (!loco || loading) return;
  loco.step(dt, headLocal, hands.map(h => h.local)); if (loco.head[1] < -30 || Math.hypot(loco.head[0], loco.head[2]) > 60) spawn();
  rig.position.set(...loco.pos); rig.rotation.y = loco.yaw; yawQ.setFromAxisAngle(V(0, 1, 0), loco.yaw);
  for (const e of loco.events) { if (e.type === 'touch') { app.sound.tap(e.mat, e.speed, loco.hands[e.hand].at); haptic(e.hand, Math.min(1, .2 + e.speed * .12), 22); } if (e.type === 'bounce' || e.type === 'splash') app.sound.play(e.type, loco.head); } app.sound.rush(loco.speed || 0);
  if (mine()?.hammer) hands[1].curl = [1, 1, 1]; const HQ = wq.copy(yawQ).multiply(headQ).toArray(), hold = ['left', 'right'].map((_, i) => { const h = hands[i], L = loco.hands[i]; if (h.local) { h.wq = yawQ.clone().multiply(h.q); h.last = [...L.at]; } else h.last = [loco.head[0] + (i ? .28 : -.28) * Math.cos(loco.yaw + headYaw), loco.head[1] - .55, loco.head[2] - (i ? .28 : -.28) * Math.sin(loco.yaw + headYaw)]; return { p: h.last, q: (h.wq || yawQ).toArray() }; });
  const pose = { parts: [{ p: loco.head, q: HQ }, hold[0], hold[1]], curl: [...hands[0].curl, ...hands[1].curl] }; app.pose = pose; me.pose(pose, dt, loco.vel); me.ground(floorBelow(loco.head)); app.net.sendPose(performance.now() / 1000, pose);
  const mp = level.map.mirror, near = Math.hypot(loco.head[0] - mp[0], loco.head[2] - mp[2]) < 7; mirror.show(near && !!app.profile); if (near) mirror.pose(mirrored(pose, [mp[0], mp[1] + .95, mp[2]], -.75), dt);
  swing(dt, hold[1]);
  // screen
  panel.update(hands.map((h, i) => h.local ? { tip: V(0, 0, -.1).applyQuaternion(h.wq).add(V(...loco.hands[i].at)), dir: V(0, 0, -1).applyQuaternion(h.wq), trigger: h.trigger } : null), haptic); if (panel.tablet.visible && panel.tablet.position.distanceTo(me.head) > 1.6) panel.tablet.visible = false;
  rules(dt); hud(hold); vig.visible = settings.vignette && loco.speed > 2.5;
}
let headAt = null, smiteAt = 0; function swing(dt, hand) { // hammer head must really be swung, so brushing past someone does nothing
  const self = mine(); if (!self?.hammer || !hands[1].local) { headAt = null; return; } const p = V(-HAMMER_REACH, -.034, 0).applyQuaternion(new T.Quaternion(...hand.q)).add(V(...hand.p)), from = headAt || p, speed = p.distanceTo(from) / dt; headAt = p; const now = performance.now() / 1000; if (speed < 2 || now < smiteAt) return;
  for (const [id, a] of others) { const q = player(id); if (!q || !a.seen || q.rank >= self.rank) continue; const h = a.head; if (segDist([h.x, h.y - .25, h.z], from.toArray(), p.toArray()) < .42) { app.net.send({ t: 'smite', id }); smiteAt = now + .8; return; } }
}
function rules(dt) {
  const now = performance.now() / 1000, s = app.state, self = mine(), ends = [1, 2].map(k => app.pose.parts[k].p); if (!s || !self) return;
  const may = id => { const q = player(id); return q && s.phase === 'play' && (s.mode === 'tag' ? self.role === 'it' : s.mode === 'rust' ? self.role === 'rusty' && q.role === 'free' : s.mode === 'hunt' && self.role === 'free' && id === targetId); };
  if (now > claimAt) for (const [id, a] of others) if (a.seen && may(id) && ends.some(p => bodyDist(p, a.head.toArray()) < TAG_REACH)) { app.net.send({ t: 'tag', id }); claimAt = now + .25; haptic(0, .7, 60); haptic(1, .7, 60); }
  level.map.cogs.forEach((c, i) => { if (level.cogUp[i] && [loco.head, ...ends].some(p => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < .5)) { level.cogUp[i] = 0; app.net.send({ t: 'cog', i }); } });
  hands.forEach((h, i) => { h.vel.push({ dt, p: ends[i] }); while (h.vel.length > 8) h.vel.shift(); const can = !(i === 1 && self.hammer) && s.mode === 'sap' && s.phase === 'play' && self.role !== 'ghost' && h.local, held = level.held[i];
    if (can && h.grip) { const o = V(0, -.04, -.05).applyQuaternion(h.wq); if (!held) level.held[i] = { s: .1, col: TEAM[self.team] }; const b = level.held[i]; b.s = Math.min(1, b.s + dt * 4); b.p = ends[i].map((v, k) => v + o.getComponent(k)); }
    else if (held) { level.held[i] = null; if (can && held.s > .8) { const q = h.vel.slice(-6), T0 = q.slice(1).reduce((n, e) => n + e.dt, 0) || 1, v = q.at(-1).p.map((x, k) => (x - q[0].p[k]) / T0 * BLOB_SPEED), L = Math.hypot(...v), k = L > 24 ? 24 / L : 1; app.net.send({ t: 'throw', p: held.p, v: v.map(x => x * k), k: self.team }); } } });
}
function hud(hold) {
  const s = app.state, self = mine(), left = app.ends ? Math.max(0, Math.ceil(app.ends - performance.now() / 1000)) : 0, clock = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
  if (s && self) { const k = MODES.find(m => m.id === s.mode), l2 = s.phase !== 'play' ? s.note : s.mode === 'hunt' && self.role === 'free' ? '► ' + (player(targetId)?.name || '…') : s.mode === 'sap' ? '♥'.repeat(self.hearts) || 'Out' : { it: 'You are It', rusty: 'Rusty', ghost: 'Out', free: s.mode === 'casual' ? app.code : 'Clean' }[self.role]; watch.write([`${k.name} ${clock}`, l2 || ' '], 'rgba(18,51,58,.95)'); }
  const q = new T.Quaternion(...hold[0].q); watch.mesh.position.set(0, .058, .11).applyQuaternion(q).add(V(...hold[0].p)); watch.mesh.quaternion.copy(q).multiply(new T.Quaternion().setFromEuler(new T.Euler(-Math.PI / 2, 0, Math.PI / 2)));
  if (banner.mesh.visible) { const y = loco.yaw + headYaw, to = V(loco.head[0] - Math.sin(y) * 1.5, loco.head[1] + .34, loco.head[2] - Math.cos(y) * 1.5); if (banner.fresh) { banner.mesh.position.copy(to); banner.fresh = false; } else banner.mesh.position.lerp(to, .12); banner.mesh.lookAt(...loco.head); if (performance.now() > bannerUntil) banner.mesh.visible = false; }
}
const floors = { p: [0, 0, 0] }; function floorBelow(h) { const w = level.map.world; let y = h[1] - .6; for (let i = 0; i < 24 && y > h[1] - 7; i++) { const d = w.dist(h[0], y, h[2]); if (d < .03) break; y -= Math.max(.04, d); } return y; }

function drawOthers(dt) { for (const [id, a] of others) { const s = app.net.sample(id); a.show(!!s); a.seen = !!s; if (!s) continue; a.pose(s, dt, s.vel); a.talk = app.voice.place(id, a.head); a.ground(floorBelow(a.head.toArray())); } }
function hitTest(b, from, to) { if (b.by !== app.id || !loco) return false; for (const [id, a] of others) { const q = player(id); if (!q || q.team === b.k || q.role === 'ghost' || !a.seen) continue; const h = a.head.toArray(), m = [h[0], h[1] - .25, h[2]]; if (segDist(m, from, to) < BLOB_R + .33) { app.net.send({ t: 'hit', k: b.id, id }); return true; } } return false; }

// ── spectator camera for recording on a computer: /?watch=CODE
let camI = 0, camAt = 0, camPos = null; const watching = cleanCode(query.get('watch')); function follow(t, dt) { const ids = [...others.keys()].filter(i => others.get(i).seen); if (!ids.length) return false; if (t > camAt) { camAt = t + 12; camI++; } const a = others.get(ids[camI % ids.length]), y = a.yaw || 0, want = a.head.clone().add(V(Math.sin(y + .35) * 2.6, .85, Math.cos(y + .35) * 2.6)), f = level.map.world.sweep(a.head.toArray(), want.toArray(), .2); want.lerpVectors(a.head, want, Math.max(.15, f)); camPos = camPos && camPos.distanceTo(want) < 15 ? camPos.lerp(want, 1 - Math.exp(-dt * 4)) : want; camera.position.copy(camPos); camera.lookAt(a.head.x, a.head.y - .15, a.head.z); return true; }
addEventListener('pointerdown', e => { if (watching && e.target === $('view')) { camI++; camAt = performance.now() / 1000 + 30; app.sound.start(); } });

let prev = 0, fps = 0; renderer.setAnimationLoop((t, frame) => {
  t /= 1000; const dt = Math.min(.05, t - prev || .014); fps += ((1 / (t - prev || 1)) - fps) * .05; prev = t; const vr = renderer.xr.isPresenting && frame; if (!ready) { renderer.render(scene, camera); return; }
  if (vr) play(dt, frame); drawOthers(dt); for (const m of [watch.mesh]) m.visible = !!vr; if (!vr) { banner.mesh.visible = false; me.show(false); mirror.show(false); if (!(watching && follow(t, dt))) { rig.position.set(0, 0, 0); rig.rotation.y = 0; const a = t * .06, c = level.map.id === 'hollow'; camera.position.set(Math.cos(a) * (c ? 3.5 : 17), c ? 1.6 : 8.5, Math.sin(a) * (c ? 3.5 : 17)); camera.lookAt(0, c ? 1 : 3, 0); } if (panel.dirty) panel.draw(); } else if (me.mesh) me.show(true);
  const cam = vr ? V(...loco.head) : camera.position.clone(); app.sound.listen(cam, V(0, 0, -1).applyQuaternion(vr ? wq : camera.quaternion)); level.update(dt, cam, hitTest, p => app.sound.play('splat', p)); renderer.render(scene, camera);
});
const size = () => { if (!renderer.xr.isPresenting) { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); } }; addEventListener('resize', size); size();

// ── landing page
async function askMic() { try { app.sound.start(); await app.voice.enableMic(); $('mic').textContent = 'Voice chat is on'; $('mic').disabled = true; } catch { $('mic').textContent = 'Microphone blocked. Tap to retry'; panel.say('Allow the microphone in the browser first'); } panel.dirty = true; }
async function enter() {
  if (session) return; try { app.sound.start(); session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking', 'layers'] }); } catch (e) { session = null; return note('VR did not start: ' + e.message); }
  app.sound.setVol(settings.sound); app.sound.setVoice(settings.voice); session.addEventListener('end', () => { session = null; $('page').hidden = false; app.net.ws?.close(); location.reload(); }); await renderer.xr.setSession(session); const rates = session.supportedFrameRates; if (rates && session.updateTargetFrameRate) session.updateTargetFrameRate([...rates].filter(r => r <= 90).pop() || rates[0]).catch(() => { });
  $('page').hidden = true; const code = cleanCode($('code').value); app.net.connect(code ? { t: 'join', code } : { t: 'create', map: 'grove', mode: 'casual' });
}
$('mic').onclick = askMic; $('enter').onclick = enter; $('code').value = cleanCode(query.get('room')); 
if (watching) { $('page').hidden = true; app.net.connect({ t: 'watch', code: watching }); } else { await loadMap(['grove', 'crags', 'cove', 'terraces', 'city'][new Date().getDate() % 5]); vrReady = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false); $('enter').disabled = !vrReady; $('enter').textContent = vrReady ? 'Enter VR' : 'Open this page on your Quest'; $('help').hidden = !!vrReady; if (!isSecureContext) note('VR needs a secure address that starts with https://'); }
if (ownerSaved) note('Staff code saved on this device.');
if (query.has('debug')) window.game = { app, panel, level, others, renderer, scene, camera, rig, me, get loco() { return loco; }, get fps() { return fps; }, hands };
