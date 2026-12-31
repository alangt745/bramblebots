// Rules, cosmetics and the pose packet shared by server and headset.
export const MAX_PLAYERS = 10, TAG_REACH = 0.34, BLOB_R = 0.13, BLOB_G = 7, BLOB_SPEED = 2.1, HEARTS = 3;
export const MODES = [
  { id: 'casual', name: 'Free Roam', about: 'No rules. Climb, explore and collect cogs.' },
  { id: 'tag', name: 'Tag', about: 'One bot is It. Touch someone to pass it on.' },
  { id: 'rust', name: 'Rust', about: 'Infection: every bot tagged joins the rusty side.' },
  { id: 'hunt', name: 'Hunt', about: 'Chase only your own target. Someone is chasing you.' },
  { id: 'sap', name: 'Sap Fight', about: 'Two teams. Squeeze grip for a sap blob, then throw. 3 hearts.' }
];
export const COSMETICS = [
  { id: 'none_hat', slot: 'hat', name: 'Bare sprout', cost: 0 }, { id: 'acorn', slot: 'hat', name: 'Acorn cap', cost: 40 }, { id: 'pot', slot: 'hat', name: 'Flower pot', cost: 60 }, { id: 'propeller', slot: 'hat', name: 'Seed spinner', cost: 90 }, { id: 'mushroom', slot: 'hat', name: 'Mushroom top', cost: 120 }, { id: 'cactus', slot: 'hat', name: 'Cactus crest', cost: 160 }, { id: 'crown', slot: 'hat', name: 'Thorn crown', cost: 300 },
  { id: 'none_face', slot: 'face', name: 'Bare visor', cost: 0 }, { id: 'round', slot: 'face', name: 'Round glasses', cost: 50 }, { id: 'goggles', slot: 'face', name: 'Dust goggles', cost: 80 }, { id: 'star', slot: 'face', name: 'Star shades', cost: 140 }, { id: 'monocle', slot: 'face', name: 'Lens monocle', cost: 110 },
  { id: 'none_body', slot: 'body', name: 'Bare pod', cost: 0 }, { id: 'scarf', slot: 'body', name: 'Leaf scarf', cost: 70 }, { id: 'can', slot: 'body', name: 'Watering can', cost: 130 }, { id: 'wings', slot: 'body', name: 'Moth wings', cost: 220 }, { id: 'medal', slot: 'body', name: 'Sun medal', cost: 180 }
];
export const RANKS = ['', 'MOD', 'ADMIN', 'CO-OWNER', 'OWNER'], RANK_COLOR = ['#fff3d9', '#8fd468', '#ff9d7a', '#8ffcff', '#ffd05c'], HAMMER_REACH = 0.52;
export const DANCES = ['wave', 'groove', 'robot', 'disco', 'spin'], FUNNY = ['bighead', 'wobble', 'spinhead', 'jelly'], EMOTES = ['confetti', 'horn', 'boing', 'quack', 'laser', 'drum', 'magic'], SCALE_MIN = .6, SCALE_MAX = 1.6;
export const cleanName = s => String(s || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
export const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const colorOf = rgb => (Math.round(rgb[0] * 255 / 9) << 16) | (Math.round(rgb[1] * 255 / 9) << 8) | Math.round(rgb[2] * 255 / 9);

// Pose packet: 3 rigid parts (head, left hand, right hand) + 6 finger curls. 48 bytes.
export const POSE_BYTES = 48;
export function writePose(dv, o, pose) { for (const part of pose.parts) { for (let i = 0; i < 3; i++) { dv.setInt16(o, Math.max(-32767, Math.min(32767, Math.round(part.p[i] * 256))), true); o += 2; } for (let i = 0; i < 4; i++) { dv.setInt16(o, Math.round(Math.max(-1, Math.min(1, part.q[i])) * 32767), true); o += 2; } } for (let i = 0; i < 6; i++) dv.setUint8(o++, Math.round(Math.max(0, Math.min(1, pose.curl[i])) * 255)); return o; }
export function readPose(dv, o) { const parts = []; for (let k = 0; k < 3; k++) { const p = [], q = []; for (let i = 0; i < 3; i++) { p.push(dv.getInt16(o, true) / 256); o += 2; } for (let i = 0; i < 4; i++) { q.push(dv.getInt16(o, true) / 32767); o += 2; } parts.push({ p, q }); } const curl = []; for (let i = 0; i < 6; i++) curl.push(dv.getUint8(o++) / 255); return { parts, curl }; }
export function segDist(p, a, b) { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l)) : 0; return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t, p[2] - a[2] - d[2] * t); }
export const bodyDist = (p, head) => segDist(p, head, [head[0], head[1] - .5, head[2]]);
