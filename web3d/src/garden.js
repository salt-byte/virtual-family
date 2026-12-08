// 院里的花木：石榴树、牡丹、花池、葫芦架。
// Blender 里拼的枝叶是一片片几何体，远看像塑料玩具。这里只留模型里的盆、池、架子（model 的 hide 去掉枝叶花果），
// 枝叶换成大树那套叶片贴图（plants.js 的 card，面向镜头的插片，带风），花和果子用小球点上去。
// 叶片插片按世界方向朝镜头，物件转了 ry，就在本地里反着转回来。
import { model } from './models.js';
import { cyl, ball } from './kit.js';
import { card, face, rnd } from './plants.js';

const LEAVES = ['leaf_', 'pome', 'pine_bark', 'branch', 'peony_', 'stamen', 'rose_', 'imp_', 'chrys_', 'gourd_flower', 'orchid_'];

// 一簇叶片：中心 (x, y, z)，半径 rx/ry/rz，n 片，叶片大小 size。
function crown(g, R, ry, x, y, z, [rx, rY, rz], n, size, tint, o = {}) {
  for (let i = 0; i < n; i++) {
    const a = R() * 6.28, d = Math.sqrt(R()), up = R() * 2 - 1;
    const rot = face(R, 0.6); rot[1] -= ry;
    card(g, o.tex ?? 'f_broadleaf', 'mid', x + Math.cos(a) * d * rx, y + up * rY * (1 - d * 0.3), z + Math.sin(a) * d * rz,
      size * (0.8 + R() * 0.4), rot, { tint, k: o.k ?? 0.7, bright: 0.72 + (up + 1) * 0.2 + R() * 0.1 });
  }
}
// 冠面上的点（花、果子挂在外面才看得见）：偏下半圈、偏镜头那面（镜头在西南上方，本地按 ry 换算）。
function onShell(R, ry, [cx, cy, cz], [rx, rY, rz], lo = -0.7, hi = 0.6) {
  const a = R() * 6.28, up = lo + R() * (hi - lo), k = Math.sqrt(1 - up * up) * (0.85 + R() * 0.15);
  return [cx + Math.cos(a) * k * rx, cy + up * rY, cz + Math.sin(a) * k * rz];
}

export const GARDEN = {
  // 石榴树：大釉缸里种的一棵，北方四合院「天棚鱼缸石榴树」那一棵。三四根枝干从土里斜着长出来，
  // 冠子一人多高，叶子小而密、墨绿发亮，挂着十几个红石榴，零星几朵橘红的花。
  qj_pomegranate(g, st) {
    const ry = st.ry ?? 0, R = rnd(Math.round(st.x * 97 + st.z * 31));
    model(g, 'qj_pomegranate', { hide: LEAVES });
    const bark = '#5E4634', top = [0, 1.62, 0], rad = [0.62, 0.48, 0.62];
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + R() * 0.6, lean = 0.18 + R() * 0.12;
      cyl(g, 0.035, 1.05, Math.cos(a) * 0.05, 0.4, Math.sin(a) * 0.05, bark, { rt: 0.022, rz: Math.cos(a) * lean, rx: -Math.sin(a) * lean });
    }
    crown(g, R, ry, ...top, rad, 34, 0.62, '#3F6A34', { k: 0.8 });                          // 里层，深一点把冠子填实
    crown(g, R, ry, top[0], top[1] + 0.1, top[2], [0.72, 0.42, 0.72], 30, 0.48, '#5C8A42');  // 外层，亮一点
    for (let i = 0; i < 14; i++) {
      const [x, y, z] = onShell(R, ry, top, [0.66, 0.5, 0.66], -0.8, 0.3);
      const r = 0.045 + R() * 0.02;
      ball(g, r, x, y, z, R() < 0.3 ? '#9E2A22' : '#C23A2C', { r: 0.45 });
      ball(g, r * 0.32, x, y + r * 0.95, z, '#6E2A1E', { s: [1, 0.8, 1] });                   // 顶上的萼
    }
    for (let i = 0; i < 8; i++) { const [x, y, z] = onShell(R, ry, top, [0.7, 0.5, 0.7], -0.2, 0.8); ball(g, 0.028, x, y, z, '#E8582E', { s: [1, 0.7, 1] }); }
  },

  // 牡丹：青花盆里一丛，叶子从盆沿漫出来，顶上几朵碗大的粉白牡丹，花心深一点。
  qj_flower_pot_peony(g, st) {
    const ry = st.ry ?? 0, R = rnd(Math.round(st.x * 53 + st.z * 89));
    model(g, 'qj_flower_pot_peony', { hide: LEAVES });
    crown(g, R, ry, 0, 0.52, 0, [0.2, 0.14, 0.2], 16, 0.36, '#4F7D3E', { tex: 'f_shrub', k: 0.55 });
    const cols = [['#F2C6D2', '#D9708F'], ['#F7E6EA', '#E3A3B5'], ['#E7899F', '#B8435F']];
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + R() * 0.5, d = i ? 0.12 + R() * 0.05 : 0, [c1, c2] = cols[i % 3];
      const x = Math.cos(a) * d, z = Math.sin(a) * d, y = 0.66 + R() * 0.06 - d * 0.3;
      ball(g, 0.075, x, y, z, c1, { s: [1, 0.62, 1], r: 0.8 });
      ball(g, 0.05, x, y + 0.025, z, c2, { s: [1, 0.6, 1], r: 0.8 });
      ball(g, 0.018, x, y + 0.045, z, '#E8C04A');
    }
  },

  // 砖砌花池：一池矮矮的花草，叶丛压过池沿，上面星星点点开着月季、凤仙、白菊。
  qj_flower_bed(g, st) {
    const ry = st.ry ?? 0, R = rnd(Math.round(st.x * 41 + st.z * 67));
    model(g, 'qj_flower_bed', { hide: LEAVES });
    for (let i = 0; i < 9; i++) crown(g, R, ry, -0.5 + i * 0.125, 0.52, (R() - 0.5) * 0.15, [0.12, 0.08, 0.14], 4, 0.34, '#4E7F3A', { tex: 'f_shrub', k: 0.5 });
    const cols = ['#C8323A', '#E77A9A', '#F2D04E', '#F4F0E4', '#D9568A', '#F08A3A'];
    for (let i = 0; i < 26; i++) {
      const x = -0.55 + R() * 1.1, z = (R() - 0.5) * 0.42, y = 0.58 + R() * 0.1, c = cols[Math.floor(R() * cols.length)];
      ball(g, 0.03 + R() * 0.015, x, y, z, c, { s: [1, 0.7, 1], r: 0.8 });
    }
  },

  // 葫芦架：竹竿、麻绳、藤和挂着的葫芦留着，叶子换成大片的心形叶，爬满整个架子，开几朵白花。
  qj_gourd_vine(g, st) {
    const ry = st.ry ?? 0, R = rnd(Math.round(st.x * 23 + st.z * 61));
    model(g, 'qj_gourd_vine', { hide: ['leaf_', 'gourd_flower'] });
    for (let i = 0; i < 7; i++) crown(g, R, ry, -0.36 + i * 0.12, 0.45 + i % 2 * 0.1 + R() * 0.15, 0, [0.12, 0.25, 0.1], 2, 0.4, '#5E8F3E');
    crown(g, R, ry, 0, 1.2, 0, [0.42, 0.42, 0.14], 15, 0.44, '#5A8A3C');
    crown(g, R, ry, 0, 1.66, 0, [0.46, 0.1, 0.24], 14, 0.5, '#6A9A44');                       // 架顶一层
    for (let i = 0; i < 9; i++) ball(g, 0.026, -0.4 + R() * 0.8, 0.5 + R() * 1.2, (R() - 0.3) * 0.25, '#F4F2E6', { s: [1, 0.6, 1] });
  },
};
