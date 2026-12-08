// Small modelling helpers: rounded boxes, cylinders, balls, all with cached materials.
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { positionWorld, color, mix, floor, fract, sin, step, mod, time, float, vec3 } from 'three/tsl';

const mats = new Map();
export function mat(hex, o = {}) {
  const key = hex + JSON.stringify(o);
  if (!mats.has(key)) {
    const m = new THREE.MeshStandardNodeMaterial({ color: hex, roughness: o.r ?? 0.7, metalness: o.m ?? 0 });
    if (o.glow) { m.emissive = new THREE.Color(o.glowColor ?? hex); m.emissiveIntensity = o.glow; }
    if (o.opacity !== undefined) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
    mats.set(key, m);
  }
  return mats.get(key);
}
export const clearMats = () => mats.clear();

const shadowed = m => { m.castShadow = true; m.receiveShadow = true; return m; };
const mm = (h, o) => (typeof h === 'string' ? mat(h, o) : h);

// A box w x h x d whose bottom middle sits at (x, y, z).
export function box(g, w, h, d, x, y, z, hex, o = {}) {
  const r = Math.min(o.round ?? 0.03, w / 2.01, h / 2.01, d / 2.01);
  const geo = r > 0.002 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
  const m = shadowed(new THREE.Mesh(geo, mm(hex, o)));
  m.position.set(x, y + h / 2, z);
  if (o.ry) m.rotation.y = o.ry;
  if (o.rx) m.rotation.x = o.rx;
  if (o.rz) m.rotation.z = o.rz;
  g.add(m);
  return m;
}
// A cylinder, bottom at y; rt/rb for a taper.
export function cyl(g, r, h, x, y, z, hex, o = {}) {
  const m = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(o.rt ?? r, o.rb ?? r, h, o.seg ?? 28), mm(hex, o)));
  m.position.set(x, y + h / 2, z);
  if (o.rx) m.rotation.x = o.rx;
  if (o.rz) m.rotation.z = o.rz;
  g.add(m);
  return m;
}
export function ball(g, r, x, y, z, hex, o = {}) {
  const m = shadowed(new THREE.Mesh(new THREE.SphereGeometry(r, 28, 18), mm(hex, o)));
  m.position.set(x, y, z);
  if (o.s) m.scale.set(...o.s);
  g.add(m);
  return m;
}
export function torus(g, R, r, x, y, z, hex, o = {}) {
  const m = shadowed(new THREE.Mesh(new THREE.TorusGeometry(R, r, 12, 40), mm(hex, o)));
  m.position.set(x, y, z);
  m.rotation.x = o.rx ?? Math.PI / 2;
  if (o.s) m.scale.set(...o.s);
  g.add(m);
  return m;
}
// A capsule from y0 down to y1 (a limb), centred on x, z.
export function limb(g, r, len, hex, o = {}) {
  const m = shadowed(new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 6, 16), mm(hex, o)));
  m.position.set(o.x ?? 0, -len / 2, o.z ?? 0);
  if (o.s) m.scale.set(...o.s);
  g.add(m);
  return m;
}

// ---------------------------------------------------------------------- procedural floors (TSL)
// Square tiles in two shades with a grout line.
export function tiles(c1, c2, grout, size, o = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: o.r ?? 0.6, metalness: 0 });
  const p = positionWorld.xz.div(size);
  const k = mod(floor(p.x).add(floor(p.y)), 2);
  const f = fract(p);
  const line = step(0.04, f.x).mul(step(0.04, f.y));
  m.colorNode = mix(color(grout), mix(color(c1), color(c2), k), line);
  return m;
}
// Planks running along x, each a slightly different shade, a dark seam between.
export function planks(c1, c2, width, o = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: o.r ?? 0.55, metalness: 0 });
  const row = floor(positionWorld.z.div(width));
  const shade = fract(sin(row.mul(12.9898)).mul(43758.5453));
  const across = fract(positionWorld.x.div(2.4).add(shade.mul(3.0)));
  const seam = step(0.06, fract(positionWorld.z.div(width))).mul(step(0.01, across)).mul(0.18).add(0.82);
  m.colorNode = mix(color(c1), color(c2), shade).mul(seam);
  return m;
}
// Water: two colours drifting in slow interfering waves.
export function water(deep, light, o = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0.1, transparent: true, opacity: o.opacity ?? 0.88 });
  const p = positionWorld;
  const w = sin(p.x.mul(3.1).add(time.mul(1.3))).mul(sin(p.z.mul(2.3).sub(time.mul(0.9)))).mul(0.5).add(0.5);
  const sparkle = step(0.93, w).mul(0.35);
  m.colorNode = mix(color(deep), color(light), w.mul(0.7)).add(vec3(sparkle));
  return m;
}
