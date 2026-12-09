// 程府夜盗的人：Q 版大头小人。两头身出头，圆脑袋比身子宽一点，圆滚滚的身子，短粗胳膊腿、圆手圆脚；
// 卡通平涂（三档明暗）加一圈深色描边（背面外扩一层，只给人用）。
// 关节和起家的 Figure 一模一样（pelvis / torso / neck / armL… / kneeR），动作直接借 Figure 的 targets / animate / hold，
// 所以蹑脚、跑、贴墙、伸手、躲、家丁走路张望、睡觉全照旧。只在这个页面用，不动起家的人。
import * as THREE from 'three/webgpu';
import { positionLocal, normalLocal } from 'three/tsl';
import { Figure } from '../people.js';

// 尺寸（米，脚底为 0）：头占一大半。
const CB = { ANKLE: 0.07, KNEE: 0.2, HIP: 0.36, WAIST: 0.4, SHOULDER: 0.66, NECK: 0.7, HEAD_C: 0.98, HEAD_R: 0.3,
  ARM_Y: 0.19, LEG_Y: 0.085, ELBOW: 0.49, WRIST: 0.37, ARM_R: 0.058, LEG_R: 0.07, BODY: [0.34, 0.4] };
// 眼睛样式（?eyes= 可以临时换着看）：bean 黑豆眼、beanhl 黑豆加一点高光（默认）、narrow 细长眼（小偷默认）。
const EYES_Q = typeof location !== 'undefined' && new URLSearchParams(location.search).get('eyes'), EYES = EYES_Q || 'beanhl';
const NOLINE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('noline');
const EX = 0.082;   // 两眼离中线多远
const surf = (x, dy) => Math.sqrt(Math.max(0, 0.09 - (x / 1.08) ** 2 - dy * dy));   // 脸面（半径 0.3、横向 1.08 倍的球）在 (x, dy) 处往前多少
const SIZE = { child: 0.8, grandpa: 0.95, grandma: 0.93, mother: 0.98, father: 1 };
const JOINTS = ['thighL', 'thighR', 'kneeL', 'kneeR', 'armL', 'armR', 'elbowL', 'elbowR', 'armLz', 'armRz', 'head', 'lean', 'twist', 'side', 'headY', 'headZ'];

// 三档明暗：暗面、中间、亮面，一刀切开不渐变。
const ramp = (() => {
  const t = new THREE.DataTexture(new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]), 3, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})();
const mats = new Map();
const toon = hex => { if (!mats.has(hex)) mats.set(hex, new THREE.MeshToonNodeMaterial({ color: hex, gradientMap: ramp })); return mats.get(hex); };
const flat = new Map();
const plain = hex => { if (!flat.has(hex)) flat.set(hex, new THREE.MeshBasicNodeMaterial({ color: hex })); return flat.get(hex); };
// 描边：同一个形状往外鼓一点、只画背面，黑边就从轮廓外露出来。
const ink = new THREE.MeshBasicNodeMaterial({ color: '#1C1622', side: THREE.BackSide });
ink.positionNode = positionLocal.add(normalLocal.mul(0.016));

export function add(g, geo, hex, x, y, z, o = {}) {
  const m = new THREE.Mesh(geo, o.plain ? plain(hex) : toon(hex));
  m.position.set(x, y, z);
  if (o.s) m.scale.set(...o.s);
  if (o.rx) m.rotation.x = o.rx;
  if (o.ry) m.rotation.y = o.ry;
  if (o.rz) m.rotation.z = o.rz;
  m.castShadow = o.shadow !== false;
  if (o.line !== false && !NOLINE) { const l = new THREE.Mesh(geo, ink); l.castShadow = false; m.add(l); }
  g.add(m);
  return m;
}
// 几何体按尺寸共用、面数按大小给：大头 24×16，小零件 10×7。七个人原来三十多万个三角形，现在几万。
const geos = new Map();
const geo = (key, make) => { if (!geos.has(key)) geos.set(key, make()); return geos.get(key); };
const sph = (g, r, x, y, z, hex, o) => add(g, geo('s' + r, () => r > 0.15 ? new THREE.SphereGeometry(r, 24, 16) : r > 0.06 ? new THREE.SphereGeometry(r, 14, 10) : new THREE.SphereGeometry(r, 10, 7)), hex, x, y, z, o);
const cap = (g, r, len, hex, o = {}) => add(g, geo('c' + r + ':' + len, () => new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 4, 10)), hex, 0, -len / 2, 0, o);
const cone = (g, rt, rb, h, x, y, z, hex, o) => add(g, geo(`k${rt}:${rb}:${h}`, () => new THREE.CylinderGeometry(rt, rb, h, 18)), hex, x, y + h / 2, z, o);
const bx = (g, w, h, d, x, y, z, hex, o) => add(g, new THREE.BoxGeometry(w, h, d), hex, x, y, z, o);

export class Chibi {
  constructor(def) {
    const B = { ...CB }, k = def.look, size = SIZE[def.body] ?? 1;
    this.B = B; this.def = def; this.chibi = true;
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const pelvis = new THREE.Group(); pelvis.position.y = B.HIP; root.add(pelvis);
    const torso = new THREE.Group(); pelvis.add(torso);
    const top = k.top, low = k.bottom ?? k.top, trim = k.trim ?? top;
    // 身子：一个圆鼓鼓的蛋，下面一截衣摆（短打）或者一直拖到脚面的长袍。
    sph(torso, 0.2, 0, 0.17, 0, top, { s: [1.05, 0.98, 0.86] });
    if (k.robe || k.skirt) {
      const bottom = k.robe ? B.ANKLE + 0.02 : B.KNEE + 0.02;
      const h = B.WAIST + 0.02 - bottom;
      this.robe = [cone(torso, 0.19, k.robe ? 0.25 : 0.23, h, 0, bottom - B.HIP, 0, k.robe || k.skirt, { s: [1, 1, 0.86] })];
      this.robe.push(cone(torso, 0.25 + 0.012, 0.255 + 0.012, 0.035, 0, bottom - B.HIP, 0, trim, { s: [1, 1, 0.86], line: false }));
      if (!k.robe) this.robe.pop();
    } else cone(torso, 0.19, 0.215, 0.13, 0, -0.08, 0, top, { s: [1, 1, 0.86] });   // 短打的衣摆盖住屁股
    // 腰带
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 10, 32), toon(k.belt ?? trim));
    belt.rotation.x = Math.PI / 2; belt.scale.set(1.03, 0.88, 1); belt.position.y = 0.05; torso.add(belt);
    // 交领：浅色领边从右肩斜到左腰，领口一圈
    if (k.collar) {
      bx(torso, 0.055, 0.26, 0.03, 0.035, 0.2, 0.158, k.collar, { rz: 0.62, line: false });
      bx(torso, 0.05, 0.12, 0.03, -0.06, 0.29, 0.135, k.collar, { rz: -0.62, rx: -0.35, line: false });
    }
    // 脖子和头
    const neck = new THREE.Group(); neck.position.y = B.NECK - B.HIP; torso.add(neck);
    add(neck, new THREE.CylinderGeometry(0.06, 0.07, 0.08, 16), k.skin, 0, 0.0, 0, { line: false });
    const hy = B.HEAD_C - B.NECK, R = B.HEAD_R;
    sph(neck, R, 0, hy, 0, k.skin, { s: [1.08, 1, 1] });
    for (const s of [-1, 1]) {
      sph(neck, 0.05, s * R * 1.04, hy - 0.03, 0, k.skin, { s: [0.5, 0.95, 0.7] });                                   // 耳朵
      this.eye(neck, s, hy, R, k);
      if (!k.mask) {
        const ex = s * EX, ey = hy + 0.035, ez = surf(ex, 0.035) - 0.002;
        bx(neck, 0.05, 0.012, 0.01, ex, ey, ez, k.brow ?? k.hair ?? '#2A2220', { rz: k.stern ? s * 0.28 : -s * 0.1, ry: Math.atan2(ex / 1.08, ez), line: false, plain: true });   // 眉毛：家丁眉头往下压一点，凶
        sph(neck, 0.04, s * 0.18, hy - 0.085, R * 0.82, '#F4A6A0', { s: [1, 0.6, 0.35], line: false, plain: true, shadow: false });   // 红脸蛋
      }
    }
    if (!k.mask && !k.beard) bx(neck, 0.045, 0.014, 0.012, 0, hy - 0.11, R * 0.96, '#8A3A34', { line: false, plain: true });   // 小嘴
    this.hair(neck, k, hy, R);
    // 胳膊：肩头一团、肘弯一团，转多大都不露缝；手是圆圆的连指手套
    const arm = (s) => {
      const sh = new THREE.Group(); sh.position.set(s * B.ARM_Y, B.SHOULDER - 0.04 - B.HIP, 0); torso.add(sh);
      sph(sh, 0.078, -s * 0.01, 0, 0, top, { line: false });
      const upper = B.SHOULDER - 0.04 - B.ELBOW;
      cap(sh, B.ARM_R, upper + B.ARM_R, top);
      const el = new THREE.Group(); el.position.y = -upper; sh.add(el);
      sph(el, B.ARM_R * 1.04, 0, 0, 0, top, { line: false });
      const fore = B.ELBOW - B.WRIST;
      cap(el, B.ARM_R * 0.98, fore + 0.02, top);
      add(el, new THREE.CylinderGeometry(B.ARM_R + 0.014, B.ARM_R + 0.018, 0.045, 18), trim, 0, -fore + 0.01, 0, { line: false });   // 袖口
      sph(el, 0.068, 0, -fore - 0.045, 0.005, k.skin, { s: [0.92, 1, 0.86] });
      return [sh, el];
    };
    const [armL, elbowL] = arm(-1), [armR, elbowR] = arm(1);
    // 腿：短粗两截，绑腿一圈，圆头鞋
    const leg = (s) => {
      const hp = new THREE.Group(); hp.position.set(s * B.LEG_Y, 0, 0); pelvis.add(hp);
      sph(hp, 0.085, 0, -0.01, 0, low, { line: false });
      const th = B.HIP - B.KNEE;
      cap(hp, B.LEG_R, th + B.LEG_R, low);
      const kn = new THREE.Group(); kn.position.y = -th; hp.add(kn);
      sph(kn, B.LEG_R * 1.02, 0, 0, 0, low, { line: false });
      const shin = B.KNEE - B.ANKLE;
      cap(kn, B.LEG_R * 0.95, shin + 0.02, low);
      if (k.leggings) add(kn, new THREE.CylinderGeometry(B.LEG_R + 0.012, B.LEG_R + 0.008, shin * 0.7, 18), k.leggings, 0, -shin * 0.55, 0, { line: false });   // 绑腿
      sph(kn, 0.078, 0, -shin - 0.03, 0.035, k.shoe ?? '#1E1A18', { s: [0.9, 0.6, 1.35] });
      return [hp, kn];
    };
    const [thighL, kneeL] = leg(-1), [thighR, kneeR] = leg(1);
    this.j = { pelvis, torso, neck, thighL, thighR, kneeL, kneeR, armL, armR, elbowL, elbowR };
    this.root = root;
    this.S = 1.05 * size; root.scale.setScalar(this.S);
    this.cur = Object.fromEntries(JOINTS.map(n => [n, 0]));
    this.height = (B.HEAD_C + R) * this.S;
    root.traverse(o => { if (o.isMesh) o.userData.figure = this; });
  }

  // 眼睛：贴着脸面的一对小黑豆，稍微竖着一点，在头的中线略下、两眼挨得近一点。
  // 小偷蒙着面，只从缝里露一双细长眼（有点贼）；睡着的人换成两道往下弯的线（setEyes）。
  eye(g, s, hy, R, k) {
    const style = EYES_Q || (k.mask ? 'narrow' : EYES);
    const x = s * EX, dy = k.mask ? -0.02 : -0.045, z = surf(x, dy);
    const ry = Math.atan2(x / 1.08, z), rx = -Math.atan2(dy, z);
    const open = new THREE.Group(); open.position.set(x, hy + dy, z - 0.003); open.rotation.set(rx, ry, 0); g.add(open);
    const dark = k.eye ?? '#1E1618';
    if (style === 'narrow') add(open, new THREE.SphereGeometry(0.034, 20, 12), dark, 0, 0, 0, { s: [1.15, 0.42, 0.28], rz: s * 0.16, line: false, plain: true });
    else add(open, new THREE.SphereGeometry(0.028, 20, 12), dark, 0, 0, 0, { s: [0.82, 1.12, 0.28], line: false, plain: true });
    if (style === 'beanhl') add(open, new THREE.SphereGeometry(0.0075, 10, 8), '#FFFFFF', 0.008, 0.012, 0.008, { line: false, plain: true, shadow: false });
    const shut = new THREE.Group(); shut.position.copy(open.position); shut.rotation.copy(open.rotation); shut.visible = false; g.add(shut);
    add(shut, new THREE.TorusGeometry(0.026, 0.0065, 6, 14, Math.PI), dark, 0, 0.006, 0.004, { rz: Math.PI, line: false, plain: true });
    (this.eyes ??= []).push({ open, shut });
  }
  setEyes(closed) {
    if (this.eyesClosed === closed) return; this.eyesClosed = closed;
    for (const e of this.eyes ?? []) { e.open.visible = !closed; e.shut.visible = closed; }
  }

  // 头发、头巾、冠、蒙面。都比脑袋大一圈、往后上方挪，前面不挡眼睛。
  hair(g, k, hy, R) {
    const H = k.hair ?? '#1E1814';
    const crown = (hex, dy = 0.08, sy = 0.8) => sph(g, R * 1.05, 0, hy + dy, -0.025, hex, { s: [1.08, sy, 1.03] });
    switch (k.hairStyle) {
      case 'wrap': {   // 头巾包头，脑后一个结垂两根布条
        crown(k.wrap ?? H, k.mask ? 0.13 : 0.09, k.mask ? 0.74 : 0.8);
        const tie = k.wrapTie ?? k.wrap ?? H;
        sph(g, 0.07, 0, hy + 0.06, -R - 0.03, tie);
        for (const s of [-1, 1]) bx(g, 0.055, 0.2, 0.02, s * 0.05, hy - 0.07, -R - 0.06, tie, { rz: s * 0.3 });
        break;
      }
      case 'guan':     // 束发，头顶一个小黑冠，一根玉簪横穿
        crown(H);
        sph(g, 0.08, 0, hy + R + 0.02, -0.03, H);
        bx(g, 0.13, 0.1, 0.12, 0, hy + R + 0.06, -0.03, '#1A1816');
        add(g, new THREE.CylinderGeometry(0.01, 0.01, 0.26, 8), '#9DC3B0', 0, hy + R + 0.07, -0.03, { rz: Math.PI / 2, line: false });
        break;
      case 'updo':     // 高髻，金簪一朵花
        crown(H);
        sph(g, 0.12, 0, hy + R + 0.02, -0.07, H, { s: [1.25, 0.85, 1] });
        add(g, new THREE.CylinderGeometry(0.009, 0.009, 0.32, 8), '#D4A64A', 0, hy + R + 0.04, -0.07, { rz: Math.PI / 2 - 0.3, line: false });
        sph(g, 0.04, 0.15, hy + R - 0.02, -0.02, '#E2475A', { line: false });
        break;
      case 'cap':      // 老太爷的瓜皮帽、白胡子
        crown(H);
        sph(g, R * 1.07, 0, hy + 0.1, -0.02, '#2A2420', { s: [1.08, 0.6, 1.03] });
        sph(g, 0.025, 0, hy + R + 0.05, -0.02, '#C2463E', { line: false });
        break;
      case 'band':     // 灰发髻、抹额一颗玉
        crown(H);
        sph(g, 0.09, 0, hy + 0.02, -R - 0.02, H);
        add(g, new THREE.TorusGeometry(R * 1.04, 0.025, 8, 40), '#3A2A3E', 0, hy + 0.1, 0, { rx: Math.PI / 2 - 0.15, s: [1.08, 1, 1], line: false });
        sph(g, 0.03, 0, hy + 0.12, R * 1.0, '#9DC3B0', { line: false });
        break;
      case 'knots':    // 小孩：头顶两个小揪揪
        crown(H);
        for (const s of [-1, 1]) sph(g, 0.075, s * 0.15, hy + R + 0.0, -0.02, H);
        break;
      default:         // 短发：头顶一片，额前一点刘海
        crown(H);
        sph(g, 0.2, 0, hy + 0.18, 0.11, H, { s: [1.3, 0.45, 0.9], line: false });
    }
    if (k.mask) sph(g, R * 1.03, 0, hy - 0.17, 0, k.mask, { s: [1.09, 0.58, 1.03] });   // 蒙面巾：下半张脸蒙住，只露眼睛
    if (k.beard) { sph(g, 0.1, 0, hy - R * 0.72, R * 0.55, '#ECEAE4', { s: [1.2, 1.3, 0.8] }); for (const s of [-1, 1]) sph(g, 0.035, s * 0.06, hy - 0.1, R * 0.92, '#ECEAE4', { s: [1.7, 0.5, 0.6], line: false }); }
  }
}
// 动作照搬起家的 Figure：同样的关节名、同样的尺寸字段（HIP / KNEE / ANKLE / ELBOW / WRIST）。
for (const m of ['targets', 'animate', 'hold']) Chibi.prototype[m] = Figure.prototype[m];
