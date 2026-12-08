// 花园里的四角亭：石台基、正面三级台阶、四根红柱、三面美人靠、攒尖瓦顶加宝顶，是全院最高的地方。
// 亭子中心在 station 原点，台阶朝 +z。F 路在 builders.pavilion 里调用。
import * as THREE from 'three/webgpu';
import { box, cyl, ball } from './kit.js';
import { solidTex } from './textures.js';
import { xray } from './xray.js';

export function buildPavilion(g, st) {
  const W = Math.min(st.w, st.d), base = 0.45, colH = 2.4;
  const stone = solidTex('g_white_marble', 0.8, { r: 0.6 });
  const lacquer = solidTex('g_red_lacquer', 1.2, { r: 0.4 });
  // 顶和檐下（额枋、彩画、宝顶）挡住亭子里的人时一起镂空（xray.js，圈放大 2.4 倍：有人在里面整个顶掀掉）
  const tile = xray(solidTex('g_roof_tile', 1.0, { r: 0.7 }), 2.4);
  const beam = xray(solidTex('g_red_lacquer', 1.2, { r: 0.4 }), 2.4);
  const paint = xray(new THREE.MeshStandardNodeMaterial({ color: '#2F5E6E', roughness: 0.6 }), 2.4);
  const gold = xray(new THREE.MeshStandardNodeMaterial({ color: '#C9A04A', roughness: 0.35, metalness: 0.6 }), 2.4);
  box(g, W, base, W, 0, 0, 0, stone, { round: 0.03 });                                   // 台基
  for (let k = 0; k < 3; k++) box(g, 1.2, base - k * 0.15, 0.3, 0, 0, W / 2 + 0.15 + k * 0.3, stone, { round: 0.02 });   // 台阶
  const c = W / 2 - 0.25;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    cyl(g, 0.12, colH, sx * c, base, sz * c, lacquer, { seg: 16 });                       // 柱子
    cyl(g, 0.17, 0.12, sx * c, base, sz * c, stone, { seg: 16 });                         // 柱础
  }
  for (const [ax, sgn] of [['x', -1], ['x', 1], ['z', -1]]) {                             // 三面美人靠（南面留门）
    const [x, z, sx, sz] = ax === 'x' ? [sgn * c, 0, 0.3, 2 * c] : [0, sgn * c, 2 * c, 0.3];
    box(g, sx, 0.06, sz, x, base + 0.42, z, lacquer, { round: 0.01 });                    // 坐板
    box(g, ax === 'x' ? 0.05 : 2 * c, 0.42, ax === 'x' ? 2 * c : 0.05, x * 1.06, base, z * 1.06, lacquer, { round: 0.01 });   // 坐板下的挡板
    const back = box(g, ax === 'x' ? 0.04 : 2 * c, 0.45, ax === 'x' ? 2 * c : 0.04, x * 1.12, base + 0.48, z * 1.12, lacquer, { round: 0.01 });
    if (ax === 'x') back.rotation.z = -sgn * 0.35; else back.rotation.x = sgn * 0.35;     // 靠背往外斜
  }
  const top = base + colH;
  box(g, W - 0.2, 0.18, W - 0.2, 0, top - 0.18, 0, beam, { round: 0.02 });              // 檐下额枋
  box(g, W - 0.1, 0.06, W - 0.1, 0, top - 0.24, 0, paint, { round: 0.01 });            // 一圈青绿彩画
  // 攒尖顶：四棱锥转 45° 让四条脊对着四个角；下面一圈出檐，四角稍稍翘起。
  const R = W * 0.95, roofH = 1.5;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(R, roofH, 4, 1), tile);
  roof.rotation.y = Math.PI / 4; roof.position.y = top + roofH / 2; roof.castShadow = roof.receiveShadow = true;
  g.add(roof);
  const eave = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.0, R * 1.05, 0.1, 4, 1), tile);
  eave.rotation.y = Math.PI / 4; eave.position.y = top + 0.03; eave.castShadow = true;
  g.add(eave);
  for (let k = 0; k < 4; k++) {                                                            // 四角翘起的仔角梁
    const a = Math.PI / 4 + k * Math.PI / 2, rx = Math.cos(a) * R * 0.72, rz = Math.sin(a) * R * 0.72;
    const tip = box(g, 0.14, 0.12, 0.5, rx, top + 0.02, rz, tile, { round: 0.03 });
    tip.rotation.y = -a + Math.PI / 2; tip.rotation.x = -0.45;
  }
  cyl(g, 0.09, 0.25, 0, top + roofH - 0.05, 0, gold, { seg: 12, rt: 0.04 });         // 宝顶
  ball(g, 0.1, 0, top + roofH + 0.25, 0, gold);
}
