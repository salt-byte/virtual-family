// The family as jointed toy figures. Proportions are the white models' (assets/blender/
// build_person.py, BASE and PEOPLE), turned to face +z with x across the shoulders.
import * as THREE from 'three/webgpu';
import { box, cyl, ball, torus, limb, mat } from './kit.js';

export const FIG_SCALE = 0.88;
const BASE = { ANKLE: 0.07, KNEE: 0.40, HIP: 0.72, WAIST: 0.68, SHOULDER: 1.13, NECK: 1.22, HEAD_C: 1.45, HEAD_R: 0.2,
  ARM_Y: 0.25, LEG_Y: 0.105, ELBOW: 0.86, WRIST: 0.62, ARM_R: 0.064, LEG_R: 0.085, BODY: [0.25, 0.42], HEM: [0.27, 0.435, 0.14, 0.06] };
const BODIES = {
  father: {},
  mother: { SHOULDER: 1.11, NECK: 1.2, HEAD_C: 1.43, ARM_Y: 0.232, ARM_R: 0.058, LEG_R: 0.08, LEG_Y: 0.098, BODY: [0.235, 0.385], HEM: [0.265, 0.41, 0.2, 0.1] },
  grandpa: { KNEE: 0.37, HIP: 0.66, WAIST: 0.62, SHOULDER: 1.04, NECK: 1.13, HEAD_C: 1.36, ELBOW: 0.79, WRIST: 0.56, ARM_R: 0.067, BODY: [0.275, 0.44], HEM: [0.295, 0.455, 0.16, 0.07] },
  grandma: { KNEE: 0.36, HIP: 0.64, WAIST: 0.60, SHOULDER: 1.0, NECK: 1.09, HEAD_C: 1.32, ELBOW: 0.76, WRIST: 0.54, ARM_Y: 0.24, ARM_R: 0.062, LEG_R: 0.082, LEG_Y: 0.1, BODY: [0.27, 0.42], HEM: [0.295, 0.44, 0.2, 0.1] },
  child: { ANKLE: 0.06, KNEE: 0.23, HIP: 0.42, WAIST: 0.40, SHOULDER: 0.7, NECK: 0.78, HEAD_C: 1.0, ARM_Y: 0.2, LEG_Y: 0.085, ELBOW: 0.53, WRIST: 0.38, ARM_R: 0.055, LEG_R: 0.074, BODY: [0.22, 0.33], HEM: [0.24, 0.35, 0.12, 0.05] },
};

const JOINTS = ['thighL', 'thighR', 'kneeL', 'kneeR', 'armL', 'armR', 'elbowL', 'elbowR', 'armLz', 'armRz', 'head', 'lean', 'twist', 'side', 'headY', 'headZ'];
const SEATED = ['sit', 'desk', 'bathe', 'lie', 'swim'];

// 手里拿的家什（actions.js 的 props）。在手肘组里、拳头的位置上搭；dir 是东西从拳头往哪边伸：
// 'down' 顺着前臂往外（斧头、耙子），'fwd' 横在拳头前面（锅铲、毛笔），'up' 不管胳膊怎么转都端平（碗、茶杯、篮子）。
const WOOD = '#8A6440', DKWOOD = '#5A3E28', IRON = '#4A4A4E';
const PROPS = {
  spatula: { dir: 'fwd', make: g => { cyl(g, 0.012, 0.3, 0, 0, 0, WOOD); box(g, 0.07, 0.008, 0.09, 0, 0.3, 0, IRON, { round: 0.003 }); } },
  ladle: { dir: 'fwd', make: g => { cyl(g, 0.012, 0.26, 0, 0, 0, '#C9A35A'); ball(g, 0.055, 0, 0.29, 0.02, '#C9A35A', { s: [1, 0.55, 1] }); } },
  stick: { dir: 'fwd', make: g => cyl(g, 0.02, 0.45, 0, -0.12, 0, DKWOOD) },
  axe: { dir: 'down', make: g => { cyl(g, 0.016, 0.62, 0, -0.05, 0, WOOD); box(g, 0.025, 0.12, 0.14, 0, 0.48, 0.05, IRON, { round: 0.01 }); } },
  log: { dir: 'up', make: g => cyl(g, 0.065, 0.42, -0.02, -0.03, 0.06, '#7A5A3A', { rz: Math.PI / 2 }) },   // 横在两手之间
  scoop: { dir: 'fwd', make: g => { cyl(g, 0.012, 0.2, 0, 0, 0, WOOD); box(g, 0.12, 0.06, 0.12, 0, 0.2, 0.02, '#B08A5A', { round: 0.01 }); } },
  bucket: { dir: 'up', make: g => { cyl(g, 0.12, 0.2, 0, -0.32, 0.12, '#7A5A3A', { rb: 0.1 }); torus(g, 0.12, 0.01, 0, -0.12, 0.12, IRON, { rx: 0 }); } },
  cloth: { dir: 'up', make: g => box(g, 0.44, 0.36, 0.01, -0.2, -0.33, -0.06, '#5E7EA6', { round: 0.004 }) },   // 右手捏一角，往左手那边垂下来
  rake: { dir: 'down', make: g => { cyl(g, 0.014, 1.3, 0, -0.3, 0, WOOD); box(g, 0.4, 0.03, 0.03, 0, 1.0, 0, WOOD, { round: 0.005 }); } },
  shovel: { dir: 'down', make: g => { cyl(g, 0.014, 1.0, 0, -0.2, 0, WOOD); box(g, 0.22, 0.26, 0.015, 0, 0.8, 0.02, '#B08A5A', { round: 0.01 }); } },
  basket: { dir: 'up', make: g => { cyl(g, 0.13, 0.1, 0.02, -0.05, 0.08, '#B8955A', { rb: 0.1 }); ball(g, 0.1, 0.02, 0.04, 0.08, '#E0C070', { s: [1, 0.25, 1] }); } },
  hay: { dir: 'fwd', make: g => cyl(g, 0.06, 0.32, 0, -0.02, 0.06, '#D9B860', { rt: 0.09 }) },
  incense: { dir: 'up', make: g => { for (const x of [-0.015, 0, 0.015]) { cyl(g, 0.004, 0.26, x, 0.0, 0.06, '#9A3A2A'); ball(g, 0.007, x, 0.26, 0.06, '#FF7A30', { glow: 2 }); } } },
  keepsake: { dir: 'up', make: g => box(g, 0.14, 0.08, 0.1, 0.07, -0.02, 0.08, '#7A2E28', { round: 0.01 }) },
  brush: { dir: 'fwd', make: g => { cyl(g, 0.006, 0.2, 0, -0.04, 0, '#3A6A4A'); ball(g, 0.012, 0, -0.05, 0, '#1A1A1A', { s: [1, 1.8, 1] }); } },
  book: { dir: 'up', make: g => { box(g, 0.2, 0.012, 0.15, 0.2, 0.0, 0.06, '#E8DFC8', { round: 0.002 }); box(g, 0.21, 0.006, 0.155, 0.2, -0.008, 0.06, '#2E4A6A', { round: 0.002 }); } },
  comb: { dir: 'fwd', make: g => box(g, 0.02, 0.1, 0.035, 0, 0.04, 0, '#C9A35A', { round: 0.006 }) },
  needle: { dir: 'fwd', make: g => cyl(g, 0.002, 0.12, 0, 0, 0, '#D84A4A') },
  bowl: { dir: 'up', make: g => { cyl(g, 0.07, 0.05, 0, 0.0, 0.03, '#E8E4DA', { rb: 0.035 }); ball(g, 0.06, 0, 0.045, 0.03, '#F2EEE4', { s: [1, 0.3, 1] }); } },
  chopsticks: { dir: 'fwd', make: g => { for (const x of [-0.006, 0.006]) cyl(g, 0.004, 0.22, x, -0.02, 0, '#6A4028'); } },
  cup: { dir: 'up', make: g => cyl(g, 0.03, 0.05, 0, 0.0, 0.04, '#F0ECE2', { rb: 0.022 }) },
  fan: { dir: 'fwd', make: g => { cyl(g, 0.008, 0.08, 0, 0, 0, '#5A3E28'); const f = cyl(g, 0.13, 0.006, 0, 0.13, 0, '#E9DFC2', { seg: 20 }); f.rotation.x = Math.PI / 2; f.scale.set(1, 1, 1); } },
};
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export class Figure {
  constructor(def) {
    const B = { ...BASE, ...BODIES[def.body] };
    this.B = B; this.def = def;
    const k = def.look;
    const root = new THREE.Group(); root.rotation.order = 'YXZ';
    const pelvis = new THREE.Group(); pelvis.position.y = B.HIP; root.add(pelvis);
    const torso = new THREE.Group(); pelvis.add(torso);
    const [bd, bw] = B.BODY;
    box(torso, bw, B.SHOULDER + 0.06 - B.WAIST, bd, 0, B.WAIST - B.HIP, 0, k.top, { round: 0.1 });
    box(torso, B.HEM[1], B.HEM[2], B.HEM[0], 0, B.WAIST - B.HIP - B.HEM[3], 0, k.top, { round: 0.06 });
    cyl(torso, 0.05, 0.1, 0, B.NECK - B.HIP - 0.08, 0, k.skin);
    torus(torso, 0.065, 0.02, 0, B.NECK - B.HIP - 0.03, 0, k.trim, { s: [1, 1, 1.5] });
    box(torso, bw + 0.01, 0.05, bd + 0.01, 0, B.WAIST - B.HIP + 0.02, 0, k.belt ?? k.trim, { round: 0.02 });  // belt / sash
    // 交领：左襟压右襟，前胸一道斜边从右肩斜到左腰（可选，k.collar 是领边的颜色）
    if (k.collar) {
      const y0 = B.NECK - B.HIP - 0.06, y1 = B.WAIST - B.HIP + 0.06, len = Math.hypot(bw * 0.55, y0 - y1);
      const band = box(torso, 0.05, len, 0.012, 0, (y0 + y1) / 2 - len / 2, bd / 2 + 0.004, k.collar, { round: 0.005 });
      band.rotation.z = Math.atan2(bw * 0.55, y0 - y1);
    }
    // A robe or skirt hangs from the waist; hidden when sitting or lying (the legs show instead).
    this.robe = null;
    const skirt = k.robe || k.skirt;
    if (skirt) {
      const bottom = k.robe ? B.ANKLE + 0.04 : B.KNEE - 0.02;
      const h = B.WAIST - bottom;
      const m = cyl(torso, bw * 0.5, h, 0, bottom - B.HIP, 0, skirt, { rt: bw * 0.5, rb: bw * (k.robe ? 0.72 : 0.68) });
      m.scale.z = (bd / bw) * 1.15;
      if (k.robe) cyl(torso, bw * 0.72 + 0.005, 0.05, 0, bottom - B.HIP, 0, k.trim, { rt: bw * 0.72 + 0.005, rb: bw * 0.73 }).scale.z = (bd / bw) * 1.15;
      this.robe = m.parent === torso ? [m] : [m];
      if (k.robe) this.robe.push(torso.children.at(-1));
    }
    // Head.
    const neck = new THREE.Group(); neck.position.y = B.NECK - B.HIP; torso.add(neck);
    const hy = B.HEAD_C - B.NECK, R = B.HEAD_R;
    ball(neck, R, 0, hy, 0, k.skin, { s: [0.98, 0.97, 0.97] });
    for (const s of [-1, 1]) {
      ball(neck, 0.024, s * 0.075, hy - 0.01, R * 0.9, '#2A211C', { s: [0.8, 1.2, 0.6] });   // eyes
      ball(neck, 0.03, s * 0.12, hy - 0.06, R * 0.8, '#F2A0A0', { s: [1, 0.6, 0.4] });     // cheeks
      ball(neck, 0.04, s * R * 0.97, hy - 0.02, 0, k.skin, { s: [0.45, 1, 0.6] });         // ears
    }
    ball(neck, 0.025, 0, hy - 0.04, R * 0.97, k.skin);
    this.hair(neck, k, hy, R);
    // Arms.
    const arm = (s) => {
      const sh = new THREE.Group(); sh.position.set(s * B.ARM_Y, B.SHOULDER - 0.02 - B.HIP, 0); torso.add(sh);
      const upper = B.SHOULDER - 0.02 - B.ELBOW;
      limb(sh, B.ARM_R, upper + B.ARM_R, k.top);
      ball(sh, B.ARM_R * 1.4, -s * 0.012, 0, 0, k.top);   // 肩头：胳膊往外张多大，这一团都把它和身子连着
      const el = new THREE.Group(); el.position.y = -upper; sh.add(el);
      ball(el, B.ARM_R * 1.02, 0, 0, 0, k.top);             // 肘弯，弯得再狠也不露缝
      const fore = B.ELBOW - B.WRIST;
      limb(el, B.ARM_R * 0.95, fore + 0.02, k.top);
      cyl(el, B.ARM_R + 0.012, 0.06, 0, -fore - 0.01, 0, k.trim);
      ball(el, 0.055, 0, -fore - 0.06, 0.005, k.skin, { s: [0.7, 1.1, 0.85] });
      return [sh, el];
    };
    const [armL, elbowL] = arm(-1), [armR, elbowR] = arm(1);
    // Legs.
    const leg = (s) => {
      const hp = new THREE.Group(); hp.position.set(s * B.LEG_Y, 0, 0); pelvis.add(hp);
      const th = B.HIP - B.KNEE;
      limb(hp, B.LEG_R, th + B.LEG_R, k.bottom);
      const kn = new THREE.Group(); kn.position.y = -th; hp.add(kn);
      const sh = B.KNEE - B.ANKLE;
      limb(kn, B.LEG_R * 0.92, sh, k.bottom);
      ball(kn, B.LEG_R + 0.012, 0, -sh - 0.02, 0.045, k.shoe, { s: [0.9, 0.55, 1.4] });
      if (k.leggings) cyl(kn, B.LEG_R * 0.92 + 0.012, sh * 0.55, 0, -sh * 0.95, 0, k.leggings);   // 绑腿
      return [hp, kn];
    };
    const [thighL, kneeL] = leg(-1), [thighR, kneeR] = leg(1);
    this.j = { pelvis, torso, neck, thighL, thighR, kneeL, kneeR, armL, armR, elbowL, elbowR };
    this.root = root;
    // 整体缩小一点：大头小人和家具放一起显得家具小，缩到 0.88 看着才对得上桌椅床。
    this.S = FIG_SCALE; root.scale.setScalar(FIG_SCALE);
    this.cur = Object.fromEntries(JOINTS.map(n => [n, 0]));
    this.height = (B.HEAD_C + R) * FIG_SCALE;
    root.traverse(o => { if (o.isMesh) o.userData.figure = this; });
  }

  hair(g, k, hy, R) {
    const H = k.hair;
    switch (k.hairStyle) {
      case 'short': ball(g, R * 1.03, 0, hy + 0.03, -0.02, H, { s: [1, 0.85, 1] }); break;
      case 'bald': ball(g, R * 1.02, 0, hy - 0.02, -0.04, H, { s: [1.02, 0.7, 0.95] }); ball(g, R * 0.92, 0, hy + 0.04, 0.01, k.skin); break;
      case 'long': ball(g, R * 1.05, 0, hy + 0.03, -0.03, H); box(g, R * 1.9, R * 1.7, R * 0.6, 0, hy - R * 1.2, -R * 0.55, H, { round: 0.1 }); break;
      case 'bob': ball(g, R * 1.07, 0, hy + 0.01, -0.03, H, { s: [1.05, 0.95, 1] }); break;
      case 'knots': ball(g, R * 1.03, 0, hy + 0.03, -0.03, H, { s: [1, 0.9, 1] }); for (const s of [-1, 1]) ball(g, 0.06, s * 0.12, hy + R + 0.02, -0.02, H); break;
      case 'guan':     // hair up in a topknot under a small black cap with a jade pin
        ball(g, R * 1.03, 0, hy + 0.03, -0.03, H, { s: [1, 0.9, 1] });
        box(g, 0.12, 0.12, 0.12, 0, hy + R * 0.85, -0.02, '#1A1816', { round: 0.03 });
        cyl(g, 0.008, 0.22, 0, hy + R * 0.85 + 0.06, -0.02, '#9DC3B0', { rz: Math.PI / 2 }).position.x = 0; break;
      case 'updo':     // a high bun with a gold hairpin and a flower
        ball(g, R * 1.04, 0, hy + 0.03, -0.03, H);
        ball(g, 0.1, 0, hy + R + 0.04, -0.06, H, { s: [1.3, 0.8, 1] });
        cyl(g, 0.008, 0.28, 0.0, hy + R + 0.06, -0.06, '#D4A64A', { rz: Math.PI / 2 - 0.3 });
        ball(g, 0.035, 0.13, hy + R + 0.0, -0.02, '#E2475A'); break;
      case 'cap':      // an old man's skullcap and a white beard
        ball(g, R * 1.02, 0, hy + 0.03, -0.03, H, { s: [1, 0.85, 1] });
        ball(g, R * 1.04, 0, hy + 0.07, -0.02, '#2A2420', { s: [1, 0.6, 1] });
        ball(g, 0.02, 0, hy + R + 0.03, -0.02, '#C2463E'); break;
      case 'wrap':     // 头巾：布把头发整个包住，脑后打个结，两根布条垂下来（k.wrap 是布的颜色）
        ball(g, R * 1.07, 0, hy + 0.05, -0.02, k.wrap ?? H, { s: [1, 0.86, 1.02] });
        ball(g, 0.065, 0, hy + 0.04, -R - 0.03, k.wrapTie ?? k.wrap ?? H);   // 结和两根布条可以另一个颜色（k.wrapTie）
        for (const s of [-1, 1]) { const t = box(g, 0.05, 0.22, 0.015, s * 0.045, hy - 0.16, -R - 0.05, k.wrapTie ?? k.wrap ?? H, { round: 0.006 }); t.rotation.z = s * 0.25; }
        break;
      case 'band':     // a grey bun and a forehead band (抹额) with a jewel
        ball(g, R * 1.05, 0, hy + 0.02, -0.03, H);
        ball(g, 0.08, 0, hy + 0.0, -R - 0.02, H);
        torus(g, R * 0.98, 0.022, 0, hy + 0.08, 0, '#3A2A3E', { rx: Math.PI / 2 - 0.15 });
        ball(g, 0.025, 0, hy + 0.1, R * 0.95, '#9DC3B0'); break;
      default: ball(g, R * 1.03, 0, hy + 0.03, -0.02, H, { s: [1, 0.85, 1] });
    }
    if (k.mask) box(g, R * 1.9, R * 0.75, R * 1.05, 0, hy - R * 0.6, R * 0.5, k.mask, { round: 0.06 });   // 蒙面巾，只露眼睛
    if (k.glasses) for (const s of [-1, 1]) torus(g, 0.04, 0.006, s * 0.075, hy - 0.01, R * 0.95, '#3A3A3A', { rx: 0 });
    if (k.beard) { ball(g, 0.06, 0, hy - R * 0.8, R * 0.7, '#ECEAE4', { s: [1, 1.6, 0.7] }); for (const s of [-1, 1]) ball(g, 0.03, s * 0.05, hy - 0.08, R * 0.92, '#ECEAE4', { s: [1.6, 0.5, 0.6] }); }
  }

  // Pose targets for this frame; `ph` is the walk/work phase.
  targets(pose, ph, moving) {
    const t = Object.fromEntries(JOINTS.map(n => [n, 0]));
    if (pose === 'sneak') {   // 卡通小偷蹑脚：深弓腰、低头左右瞄，两臂张开弯着像在找平衡，大步高抬腿、踮在脚尖上停一下再轻轻落地
      const s = Math.sin(ph), held = Math.sign(s) * Math.pow(Math.abs(s), 0.35);   // 在两头多停一会儿：脚尖上「定住」
      if (moving) {
        t.lean = 0.62; t.head = -0.45; t.headY = 0.6 * Math.sin(ph * 0.5);
        t.thighL = -0.45 - 0.7 * held; t.thighR = -0.45 + 0.7 * held;
        t.kneeL = 0.7 + 0.9 * Math.max(0, held); t.kneeR = 0.7 + 0.9 * Math.max(0, -held);   // 往前迈的那条腿膝盖抬高
        t.armLz = 0.8; t.armRz = -0.8; t.armL = -0.35 + 0.3 * held; t.armR = -0.35 - 0.3 * held;
        t.elbowL = t.elbowR = -1.25;
        t.side = 0.16 * held; t.twist = 0.12 * held;
      } else {                  // 站住：蹲得更低，两手缩在胸前，头一左一右地瞄；隔一阵竖一根手指在嘴边「嘘」
        const look = Math.sin(ph * 0.55), hush = (ph * 0.09) % 1 < 0.14;
        t.lean = 0.5; t.head = -0.3; t.headY = 0.85 * Math.sign(look) * Math.min(1, Math.abs(look) * 3);
        t.thighL = t.thighR = -0.95; t.kneeL = t.kneeR = 1.65;
        t.armL = t.armR = -0.9; t.elbowL = t.elbowR = -1.8; t.armLz = 0.35; t.armRz = -0.35;
        if (hush) { t.armR = -1.25; t.elbowR = -2.35; t.armRz = 0.1; t.headY = 0; }
        t.side = 0.05 * look;
      }
      return t;
    }
    if (pose === 'hugL' || pose === 'hugR') {   // 背贴墙：身子挺直往后靠，两臂摊开平贴在墙上，头扭向要去的那边；挪的时候两腿交替一提一放，螃蟹步
      const dir = pose === 'hugR' ? 1 : -1, s = Math.sin(ph * 1.3);
      t.lean = -0.1; t.head = 0.05; t.headY = 0.85 * dir;
      t.armL = t.armR = 0.3; t.armLz = 1.25; t.armRz = -1.25; t.elbowL = t.elbowR = -0.25;
      t.thighL = t.thighR = -0.25; t.kneeL = t.kneeR = 0.45;
      if (moving) { t.thighL -= 0.3 * Math.max(0, s); t.kneeL += 0.6 * Math.max(0, s); t.thighR -= 0.3 * Math.max(0, -s); t.kneeR += 0.6 * Math.max(0, -s); t.side = 0.06 * s; }
      return t;
    }
    if (pose === 'dash' && moving) {   // 跑：弓着腰往前冲，两臂大甩
      const s = Math.sin(ph);
      t.lean = 0.45; t.head = -0.3;
      t.thighL = 0.75 * s; t.thighR = -0.75 * s;
      t.kneeL = Math.max(0, -Math.sin(ph - 0.6)) * 1.1; t.kneeR = Math.max(0, Math.sin(ph - 0.6)) * 1.1;
      t.armL = -0.8 * s; t.armR = 0.8 * s; t.elbowL = t.elbowR = -1.3;
      return t;
    }
    if (moving) {
      const s = Math.sin(ph);
      t.thighL = 0.5 * s; t.thighR = -0.5 * s;
      t.kneeL = Math.max(0, -Math.sin(ph - 0.6)) * 0.7; t.kneeR = Math.max(0, Math.sin(ph - 0.6)) * 0.7;
      t.armL = -0.45 * s; t.armR = 0.45 * s; t.elbowL = -0.25; t.elbowR = -0.25;
      return t;
    }
    switch (pose) {
      case 'sit': t.thighL = t.thighR = -1.45; t.kneeL = t.kneeR = 1.45; t.armL = t.armR = -0.35; t.elbowL = t.elbowR = -0.7; t.head = 0.05 * Math.sin(ph * 0.3); break;
      case 'desk': t.thighL = t.thighR = -1.45; t.kneeL = t.kneeR = 1.45; t.armL = -0.7; t.armR = -0.8 + 0.08 * Math.sin(ph * 2); t.elbowL = t.elbowR = -0.9; t.head = 0.35; t.lean = 0.2; break;
      case 'bathe': t.thighL = t.thighR = -1.2; t.kneeL = t.kneeR = 0.9; t.armL = t.armR = -0.2; t.armLz = 0.6; t.armRz = -0.6; t.elbowL = t.elbowR = -0.3; t.lean = -0.3; break;
      case 'work': t.armL = -0.75; t.armR = -0.9 + 0.25 * Math.sin(ph * 2.5); t.elbowL = -0.8; t.elbowR = -0.9 - 0.25 * Math.sin(ph * 2.5); t.head = 0.35; t.lean = 0.08; break;
      case 'feed': t.armR = -1.1 + 0.35 * Math.max(0, Math.sin(ph)); t.elbowR = -0.4; t.armL = -0.5; t.elbowL = -1.4; t.head = 0.4; break;
      case 'lie': t.armL = t.armR = 0.05; t.armLz = 0.1; t.armRz = -0.1; break;
      case 'swim': t.armL = Math.sin(ph) * 2.4; t.armR = Math.sin(ph + Math.PI) * 2.4; t.thighL = 0.3 * Math.sin(ph * 3); t.thighR = -0.3 * Math.sin(ph * 3); t.head = -0.6; break;
      default: t.armLz = 0.05; t.armRz = -0.05; t.head = 0.04 * Math.sin(ph * 0.4);
    }
    return t;
  }

  // over：做事时动作库给的这一帧关节目标（actions.js），没有就用姿势本身的样子。props：手里拿什么。
  animate(dt, pose, ph, moving, over = null, props = null) {
    const t = over && !moving ? { ...Object.fromEntries(JOINTS.map(n => [n, 0])), ...over } : this.targets(pose, ph, moving);
    const a = 1 - Math.exp(-dt * (over || moving || pose === 'swim' || pose === 'work' ? 12 : 6));
    for (const n of JOINTS) this.cur[n] += (t[n] - this.cur[n]) * a;
    const c = this.cur, j = this.j;
    j.thighL.rotation.x = c.thighL; j.thighR.rotation.x = c.thighR;
    j.kneeL.rotation.x = c.kneeL; j.kneeR.rotation.x = c.kneeR;
    j.armL.rotation.x = c.armL; j.armR.rotation.x = c.armR;
    j.armL.rotation.z = -c.armLz; j.armR.rotation.z = -c.armRz;
    j.elbowL.rotation.x = c.elbowL; j.elbowR.rotation.x = c.elbowR;
    j.neck.rotation.set(c.head, c.headY, c.headZ);
    j.torso.rotation.set(c.lean, c.twist, c.side);
    // breathing, and a bob when walking
    j.torso.scale.y = 1 + 0.012 * Math.sin(ph * (moving ? 0 : 0.8));
    const B = this.B;
    const seated = SEATED.includes(pose) && !moving;
    if (moving && pose !== 'sneak' && pose !== 'hugL' && pose !== 'hugR') j.pelvis.position.y = B.HIP - (pose === 'dash' ? 0.06 : 0) + Math.abs(Math.cos(ph)) * 0.03;
    else if (!seated) {   // 站着：骨盆高度跟着腿走，蹲下、弓步时脚还踩在地上
      const Lt = B.HIP - B.KNEE, Ls = B.KNEE - B.ANKLE;
      const h = th => Lt * Math.cos(c[th]) + Ls * Math.cos(c[th] + c[th === 'thighL' ? 'kneeL' : 'kneeR']);
      j.pelvis.position.y = B.ANKLE + Math.max(h('thighL'), h('thighR')) + (pose === 'sneak' && moving ? Math.pow(Math.abs(Math.sin(ph)), 0.35) * 0.07 : 0);   // 踮在脚尖上的那一下身子往上提
    } else j.pelvis.position.y = B.HIP;
    this.hold('R', moving ? null : props?.R); this.hold('L', moving ? null : props?.L);
    if (this.robe) for (const m of this.robe) m.visible = !seated;
  }

  // 手里换上 kind 这件家什（null 空手）。端平的东西每帧把手肘的转动抵掉，只跟着身子转。
  hold(side, kind) {
    this.held ??= {}; this.propCache ??= {};
    const el = side === 'R' ? this.j.elbowR : this.j.elbowL;
    if (this.held[side] !== kind) {
      if (this.held[side]) this.propCache[side + this.held[side]].visible = false;
      if (kind && PROPS[kind]) {
        const key = side + kind;
        if (!this.propCache[key]) {
          const g = new THREE.Group(), fore = this.B.ELBOW - this.B.WRIST;
          g.position.set(0, -fore - 0.07, 0.01);
          const inner = new THREE.Group(); g.add(inner);
          PROPS[kind].make(inner);
          if (PROPS[kind].dir === 'down') inner.rotation.x = Math.PI * 0.85;      // 顺着前臂往外，略朝前
          if (PROPS[kind].dir === 'fwd') inner.rotation.x = Math.PI / 2;           // 横在拳头前
          if (side === 'L' && PROPS[kind].dir !== 'up') inner.scale.x = -1;   // 端平的按身子摆（左手拿的书往右手那边伸），不镜像
          g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.userData.figure = this; } });
          el.add(g); this.propCache[key] = g;
        }
        this.propCache[key].visible = true;
      }
      this.held[side] = kind && PROPS[kind] ? kind : null;
    }
    const k = this.held[side];
    if (k && PROPS[k].dir === 'up') {
      const g = this.propCache[side + k];
      el.getWorldQuaternion(_q).invert();
      this.root.getWorldQuaternion(_q2);
      g.quaternion.copy(_q.multiply(_q2));
    }
  }
}
