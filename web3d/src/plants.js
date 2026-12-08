// 植物和地面小东西：灌木、树、竹子、草丛、落叶。theme-qijia.js 调用这里的函数。
// 叶子都是插片：Seedream 生成的带透明底叶簇贴图（public/tex/f_*.png），alphaTest 抠形，
// 同一个 group 里同一种贴图的插片合进一个 InstancedMesh（一次绘制），顶点着色器里按时间轻轻摆动。
import * as THREE from 'three/webgpu';
import { positionLocal, uv, time, sin, cos, vec2, vec3, float, floor, instanceIndex, texture } from 'three/tsl';
import { cyl } from './kit.js';
import { texPng } from './textures.js';
import { xray } from './xray.js';
import { YAW, PITCH } from './view.js';

const C = { leaf: '#5E8C4E', leafDk: '#3F6B3A', leafLt: '#86B562', bamboo: '#7FA65A', bambooDk: '#5F8F43' };

export function rnd(seed) { let a = seed | 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------------------------------------------------------------------------- cards
// Three card shapes, 1 m square: 'mid' pivots at its centre (crown leaves), 'up' stands on its bottom edge
// (grass, bamboo sprays), 'flat' lies on the ground (fallen leaves).
const GEO = {
  mid: new THREE.PlaneGeometry(1, 1),
  up: new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
  flat: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
};
// The average colour of each leaf texture (sRGB, opaque pixels), so a card can be tinted toward a given green.
const LEAF_MEAN = { f_broadleaf: [0.295, 0.374, 0.13], f_shrub: [0.153, 0.228, 0.08], f_bamboo_leaf: [0.458, 0.461, 0.202], f_grass_tuft: [0.471, 0.459, 0.26], f_fallen_leaves: [0.76, 0.456, 0.237] };
// Textures laid out as a grid of separate pieces (the fallen leaves: 3×3 single leaves); each card shows one cell.
const ATLAS = { f_fallen_leaves: 3 };

// Wind: crown cards drift as a whole, standing cards bend from the root (uv.y = 0 at the bottom).
// The phase comes from the instance index so neighbouring cards don't move in lock-step.
const mats = {};
function cardMat(name, wind) {
  const key = name + wind;
  if (mats[key]) return mats[key];
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.45 });
  const t = texPng(name), n = ATLAS[name];
  let tuv = uv();
  if (n) {
    const cell = float(instanceIndex).mul(7).mod(n * n);
    tuv = tuv.add(vec2(cell.mod(n), floor(cell.div(n)))).div(n);
  }
  m.colorNode = texture(t, tuv).rgb;
  m.opacityNode = texture(t, tuv).a;
  if (wind > 0) {
    const ph = float(instanceIndex).mul(1.618);
    const k = wind === 2 ? uv().y.pow(1.5) : float(1);
    const amp = float(wind === 2 ? 0.07 : 0.035).mul(k);
    m.positionNode = positionLocal.add(vec3(sin(time.mul(1.7).add(ph)), sin(time.mul(2.3).add(ph.mul(0.7))).mul(0.4), cos(time.mul(1.3).add(ph))).mul(amp));
  }
  return (mats[key] = xray(m));
}

// One InstancedMesh per (group, texture, shape), grown as cards are added.
const CAP = 4096;
const batches = new WeakMap();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
function batch(g, name, shape, { wind = 1, shadow = true } = {}) {
  if (!batches.has(g)) batches.set(g, {});
  const all = batches.get(g), key = name + shape;
  if (!all[key] || all[key].count >= CAP) {
    const im = new THREE.InstancedMesh(GEO[shape], cardMat(name, shape === 'flat' ? 0 : wind), CAP);
    im.count = 0;
    im.frustumCulled = false;
    im.castShadow = shadow; im.receiveShadow = true;
    im.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    g.add(im);
    all[key] = im;
  }
  return all[key];
}
// tint: a hex green the card should lean toward (0..1 how far), plus a brightness jitter.
export function card(g, name, shape, x, y, z, size, rot, { tint = null, k = 0.6, bright = 1, wind, shadow, sy = 1 } = {}) {
  const im = batch(g, name, shape, { wind, shadow });
  const i = im.count++;
  _e.set(rot[0], rot[1], rot[2], 'YXZ');
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s.set(size, size * sy, size));
  im.setMatrixAt(i, _m);
  if (tint) {
    const mean = LEAF_MEAN[name];
    _c.set(tint).convertLinearToSRGB();
    _c.setRGB(1 + (Math.min(2, _c.r / mean[0]) - 1) * k, 1 + (Math.min(2, _c.g / mean[1]) - 1) * k, 1 + (Math.min(2, _c.b / mean[2]) - 1) * k, THREE.SRGBColorSpace);
  } else _c.setRGB(1, 1, 1);
  _c.multiplyScalar(bright);
  im.setColorAt(i, _c);
  im.instanceMatrix.needsUpdate = true;
  im.instanceColor.needsUpdate = true;
  return im;
}

// The camera never turns (azimuth YAW, PITCH down — see view.js), so leaf cards face it, give or take a little, with a random
// spin in their own plane: crowns look full instead of showing cards edge-on.
const FACE_Y = YAW, FACE_X = -PITCH;
export const face = (R, j = 0.45, spin = Math.PI) => [FACE_X + (R() - 0.5) * j, FACE_Y + (R() - 0.5) * j * 1.6, (R() - 0.5) * 2 * spin];

// ---------------------------------------------------------------------------- plants
// A clump of foliage of radius r at (x, y, z), squashed by s (grape trellis canopy, crops in the field).
export function blob(g, r, x, y, z, hex, s = [1, 0.8, 1]) {
  const R = rnd(Math.round(x * 131 + z * 71 + y * 17));
  const flat = s[1] < 0.6 * Math.min(s[0], s[2]);
  const n = 3 + Math.round(r * 4);
  let im;
  for (let i = 0; i < n; i++) {
    const a = R() * 6.28, d = Math.sqrt(R()) * r * 0.55;
    im = card(g, 'f_broadleaf', 'mid', x + Math.cos(a) * d * s[0], y + (R() - 0.5) * r * s[1] * 0.8, z + Math.sin(a) * d * s[2],
      r * (1.5 + R() * 0.5) * Math.max(s[0], s[2]) * (flat ? 1 : 0.9),
      flat ? [-Math.PI / 2 + (R() - 0.5) * 0.7, R() * 6.28, (R() - 0.5) * 0.5] : face(R),
      { tint: hex, k: 0.5, bright: 0.85 + R() * 0.3 });
  }
  return im;
}

export function bush(g, x, z, rx, rz, hex = C.leaf, seed = 1) {
  const R = rnd(seed), n = Math.max(6, Math.round(rx * rz * 14));
  const h = Math.min(rx, rz) * 1.1 + 0.2;
  for (let i = 0; i < n; i++) {
    const a = R() * 6.28, d = Math.sqrt(R()), up = R();
    const cx = x + Math.cos(a) * d * rx * 0.6, cz = z + Math.sin(a) * d * rz * 0.6;
    card(g, 'f_shrub', 'mid', cx, h * (0.35 + up * 0.55) * (1 - d * 0.35), cz, (0.55 + R() * 0.35) * Math.min(1.3, Math.max(rx, rz) * 1.1),
      face(R), { tint: hex, k: 0.45, bright: 0.75 + up * 0.45 });
  }
}

export function tree(g, x, z, s = 1, seed = 1, autumn = false) {
  const R = rnd(seed);
  const h = 2.4 * s;
  cyl(g, 0.12 * s, h, x, 0, z, '#5A4030', { rt: 0.07 * s });
  for (const [dx, dz, a] of [[0.5, 0.1, 0.6], [-0.4, 0.3, -0.7], [0.1, -0.5, 0.4]]) cyl(g, 0.04 * s, 0.9 * s, x + dx * 0.4 * s, h * 0.55, z + dz * 0.4 * s, '#5A4030', { rz: a });
  const tint = autumn ? '#C9763E' : null;
  // Leaf cards on a rough dome: bigger, darker ones inside to close the crown, smaller bright ones on the rim.
  for (let i = 0; i < 70; i++) {
    const a = R() * 6.28, up = R(), shell = i < 18 ? 0.45 : 1;
    const d = (0.25 + Math.sqrt(R()) * 1.15) * (1 - up * 0.45) * shell;
    card(g, 'f_broadleaf', 'mid', x + Math.cos(a) * d * s, h * 0.85 + up * 1.35 * s * (shell < 1 ? 0.8 : 1), z + Math.sin(a) * d * s,
      (shell < 1 ? 1.5 : 1.0 + R() * 0.5) * s, face(R, 0.6),
      { tint, k: 0.8, bright: (shell < 1 ? 0.7 : 0.85) + up * 0.3 });
  }
}

// A bamboo clump: segmented green canes, sprays of leaf cards along the upper half.
export function bamboo(g, x, z, n, seed) {
  const R = rnd(seed);
  for (let i = 0; i < n; i++) {
    const cx = x + (R() - 0.5) * 1.6, cz = z + (R() - 0.5) * 1.6, h = 3.5 + R() * 2.5, lean = (R() - 0.5) * 0.12;
    cyl(g, 0.035, h, cx, 0, cz, R() > 0.5 ? C.bamboo : C.bambooDk, { seg: 8, rz: lean });
    for (let k = 1; k < 5; k++) cyl(g, 0.042, 0.03, cx + Math.sin(-lean) * h * k / 5, h * k / 5 * Math.cos(lean), cz, C.bambooDk, { seg: 8 });
    for (let k = 0; k < 5; k++) {
      const t = 0.47 + k * 0.12 + R() * 0.05, side = R() * 6.28;
      card(g, 'f_bamboo_leaf', 'mid', cx + Math.sin(-lean) * h * t + Math.cos(side) * 0.3, h * t + 0.2, cz + Math.sin(side) * 0.3,
        1.0 + R() * 0.6, face(R, 0.6, 0.5), { tint: C.bamboo, k: 0.35, wind: 2, bright: 0.85 + t * 0.3 });
    }
  }
}

// A grass tuft: three crossed cards standing on the ground (along wall feet and path edges).
export function tuft(g, x, z, seed, size = 1, y = 0) {   // y：长在坡上时离地多高
  const R = rnd(seed);
  const s = (0.32 + R() * 0.25) * size;
  for (let i = 0; i < 3; i++) {
    card(g, 'f_grass_tuft', 'up', x + (R() - 0.5) * 0.08, y, z + (R() - 0.5) * 0.08, s * (0.85 + R() * 0.3), [(R() - 0.5) * 0.25, FACE_Y + (i - 1) * 0.6 + (R() - 0.5) * 0.3, (R() - 0.5) * 0.2],
      { wind: 2, shadow: false, bright: 0.8 + R() * 0.3, sy: 0.9 + R() * 0.3 });
  }
}

// Fallen leaves: a few flat cards scattered in a radius r, lying just above the ground.
export function leaves(g, x, z, r = 0.6, seed = 1, y = 0.045) {
  const R = rnd(seed), n = Math.max(2, Math.round(r * r * 14));
  for (let i = 0; i < n; i++) {
    const a = R() * 6.28, d = Math.sqrt(R()) * r;
    card(g, 'f_fallen_leaves', 'flat', x + Math.cos(a) * d, y + i * 0.0005, z + Math.sin(a) * d, 0.13 + R() * 0.1, [0, R() * 6.28, 0],
      { tint: '#8A7048', k: 0.5, shadow: false, bright: 0.75 + R() * 0.25 });
  }
}
