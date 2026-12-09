// 要偷的三件东西：和人一样的 Q 版画法（色块 + 三阶明暗 + 黑描边），比真东西大一号，摆在家具面上一眼认得出。
// 每件上方有一颗暖光小星星，每两秒亮一下；东西本身轻轻上下浮一点。偷走的时候整个模型从桌上消失（塞进布袋）。
import * as THREE from 'three/webgpu';
import { add } from './chibi.js';

const B = (g, w, h, d, x, y, z, hex, o) => add(g, new THREE.BoxGeometry(w, h, d), hex, x, y, z, o);
const SP = (g, r, x, y, z, hex, o) => add(g, new THREE.SphereGeometry(r, 16, 12), hex, x, y, z, o);
const CY = (g, rt, rb, h, x, y, z, hex, o) => add(g, new THREE.CylinderGeometry(rt, rb, h, 20), hex, x, y, z, o);
const TO = (g, R, r, x, y, z, hex, o) => add(g, new THREE.TorusGeometry(R, r, 8, 24), hex, x, y, z, o);

const GOLD = '#C4963C', GOLD_D = '#9C7228';

// 首饰匣：朱漆小箱，四角包金、前面一个金扣，盖子掀开一条缝，里头露出珍珠和一块绿玉。
function jewelBox(g) {
  const W = 0.38, H = 0.2, D = 0.27;
  B(g, W, H, D, 0, H / 2, 0, '#A3271F');
  B(g, W + 0.012, 0.03, D + 0.012, 0, 0.02, 0, '#7A1C16', { line: false });           // 底座一圈深色
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(g, 0.05, H + 0.01, 0.05, sx * (W / 2 - 0.02), H / 2, sz * (D / 2 - 0.02), GOLD, { line: false });
  B(g, 0.06, 0.07, 0.02, 0, H - 0.05, D / 2 + 0.008, GOLD);                              // 金扣
  for (const [x, z, c, r] of [[-0.1, 0.02, '#F6F1E4', 0.035], [-0.04, -0.04, '#F6F1E4', 0.032], [0.03, 0.03, '#F6F1E4', 0.03], [0.1, -0.02, '#6FCB95', 0.042]]) SP(g, r, x, H - 0.005, z, c, { line: false });
  const lid = new THREE.Group(); lid.position.set(0, H, -D / 2); lid.rotation.x = -0.55; g.add(lid);   // 盖子沿后边掀起来
  B(lid, W + 0.02, 0.05, D + 0.02, 0, 0.025, D / 2, '#A3271F');
  B(lid, W - 0.08, 0.012, D - 0.08, 0, 0.055, D / 2, GOLD, { line: false });             // 盖面一块金饰
  return 0.36;
}
// 鎏金香炉：圆肚三足，两边冲天耳，镂空圆盖带个钮，盖缝里飘一缕细烟。
function censer(g, smoke) {
  for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; CY(g, 0.022, 0.03, 0.12, Math.sin(a) * 0.1, 0.06, Math.cos(a) * 0.1, GOLD_D); }
  SP(g, 0.17, 0, 0.21, 0, GOLD, { s: [1, 0.72, 1] });
  TO(g, 0.165, 0.016, 0, 0.27, 0, GOLD_D, { rx: Math.PI / 2, line: false });            // 口沿
  for (const s of [-1, 1]) TO(g, 0.05, 0.016, s * 0.15, 0.33, 0, GOLD, { ry: Math.PI / 2 });   // 冲天耳
  SP(g, 0.13, 0, 0.29, 0, GOLD, { s: [1, 0.6, 1] });                                      // 圆盖
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; SP(g, 0.022, Math.sin(a) * 0.1, 0.33, Math.cos(a) * 0.1, '#5A3A14', { line: false }); }   // 盖上的镂空
  SP(g, 0.035, 0, 0.385, 0, GOLD);                                                        // 钮
  const mat = new THREE.MeshBasicNodeMaterial({ color: '#E8E2D8', transparent: true, opacity: 0.5, depthWrite: false });
  for (let i = 0; i < 5; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), mat.clone()); p.userData.k = i / 5; g.add(p); smoke.push(p); }
  return 0.45;
}
// 玉如意：淡青玉，灵芝云头，柄微微弯，尾巴挂一缕红穗子，横放在一只深色小木座上。
function ruyi(g) {
  B(g, 0.5, 0.04, 0.14, 0, 0.02, 0, '#3E2418');                                          // 木座
  for (const s of [-1, 1]) B(g, 0.04, 0.07, 0.1, s * 0.16, 0.07, 0, '#3E2418');           // 两个托架
  const r = new THREE.Group(); r.position.set(0, 0.12, 0); r.rotation.z = 0.08; g.add(r);
  const JADE = '#A8DEC0';
  for (const [x, y, rad] of [[-0.06, 0, 0.022], [0.06, 0.008, 0.022], [0.16, 0.012, 0.022]]) {
    add(r, new THREE.CapsuleGeometry(rad, 0.1, 4, 10), JADE, x, y, 0, { rz: Math.PI / 2 + (x > 0 ? -0.06 : 0.04) });
  }
  // 云头：三瓣
  SP(r, 0.06, -0.2, 0.03, 0, JADE, { s: [1, 0.6, 1.1] });
  SP(r, 0.045, -0.235, 0.035, 0.065, JADE, { s: [1, 0.6, 1] });
  SP(r, 0.045, -0.235, 0.035, -0.065, JADE, { s: [1, 0.6, 1] });
  SP(r, 0.022, -0.19, 0.068, 0, '#E9F7EF', { line: false });                               // 云头上一点亮
  SP(r, 0.035, 0.24, 0.015, 0, JADE);                                                       // 尾
  CY(r, 0.006, 0.006, 0.06, 0.255, -0.03, 0, '#C0392B', { line: false });                  // 穗绳
  CY(r, 0.012, 0.028, 0.07, 0.255, -0.09, 0, '#C0392B');                                    // 穗子
  return 0.3;
}

// 一颗四角小星星，朝着镜头。
function star() {
  const s = new THREE.Shape(), n = 4, R = 0.09, r = 0.022;
  for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n, d = i % 2 ? r : R; i ? s.lineTo(Math.sin(a) * d, Math.cos(a) * d) : s.moveTo(0, d); }
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicNodeMaterial({ color: '#FFE9A8', transparent: true, opacity: 0, depthWrite: false, depthTest: false }));
  m.renderOrder = 6; return m;
}

// 一圈柔光：贴着东西的暖金色光晕，叠加着画、不被别的东西挡住，暗处也一眼看见。
function haloTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,236,170,1)'); r.addColorStop(0.35, 'rgba(255,205,90,.55)'); r.addColorStop(1, 'rgba(255,190,60,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let HALO = null;
function halo(size) {
  HALO ??= haloTex();
  const m = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: HALO, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
  m.scale.setScalar(size); m.renderOrder = 5; return m;
}
// 头顶一颗上下跳的金色菱形，像「这儿有东西」的记号；隔着墙也看得见（东西本身要进了屋才露面）。
function marker() {
  const g = new THREE.Group();
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicNodeMaterial({ color: '#FFD54F', depthTest: false, transparent: true }));
  gem.scale.set(1, 1.5, 1); gem.renderOrder = 7; g.add(gem);
  const rim = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), new THREE.MeshBasicNodeMaterial({ color: '#5A3A10', depthTest: false, transparent: true, side: THREE.BackSide }));
  rim.scale.set(1, 1.5, 1); rim.renderOrder = 6; g.add(rim);
  const aura = halo(0.9); aura.renderOrder = 5; g.add(aura);
  return g;
}

export function buildLoot(look) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const smoke = [];
  const h = look === 'box' ? jewelBox(body) : look === 'censer' ? censer(body, smoke) : ruyi(body);
  body.traverse(o => { if (o.isMesh) o.castShadow = true; });
  const glint = star(); glint.position.set(0.1, h + 0.08, 0.05); root.add(glint);
  const glint2 = star(); glint2.position.set(-0.12, h * 0.5, 0.08); root.add(glint2);
  const glow = halo(1.1); glow.position.y = h * 0.5; root.add(glow);
  const mark = marker(); mark.position.y = h + 0.75; root.add(mark);
  root.userData.mark = mark;
  const ph = Math.random() * 6;
  root.userData.tick = (t, cam) => {
    body.position.y = 0.015 + Math.sin(t * 2 + ph) * 0.012;                                // 轻轻浮
    const k = ((t + ph) % 2.2) / 2.2, a = k < 0.25 ? Math.sin(k / 0.25 * Math.PI) : 0;    // 每 2.2 秒亮一下
    glint.material.opacity = a * 0.95; glint.scale.setScalar(0.6 + a * 1.4);
    glint.quaternion.copy(cam.quaternion); glint.rotateZ(t * 0.8);
    const k2 = ((t + ph + 1.1) % 2.2) / 2.2, a2 = k2 < 0.25 ? Math.sin(k2 / 0.25 * Math.PI) : 0;
    glint2.material.opacity = a2 * 0.9; glint2.scale.setScalar(0.5 + a2 * 1.1);
    glint2.quaternion.copy(cam.quaternion); glint2.rotateZ(-t);
    glow.material.opacity = 0.55 + 0.35 * Math.sin(t * 3 + ph);   // 一直呼吸着发光
    mark.position.y = h + 0.75 + Math.abs(Math.sin(t * 3 + ph)) * 0.18; mark.rotation.y = t * 1.5;
    for (const p of smoke) {
      const u = (t * 0.25 + p.userData.k) % 1;
      p.position.set(Math.sin(u * 7 + p.userData.k * 9) * 0.03, 0.4 + u * 0.45, 0);
      p.scale.setScalar(0.6 + u * 1.4); p.material.opacity = 0.45 * Math.sin(u * Math.PI);
    }
  };
  return root;
}
