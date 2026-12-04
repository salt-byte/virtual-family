// 程家小院：照 Godot 的 game/packs/qijia 摆的北方农家院。堂屋、卧房、灶间、柴房、院子、井台、鸡舍、大门口，
// 院外是竹林、河边、田埂、后山小路、村口大树。家具能用开源模型的用模型（Poly Haven，CC0），其余用方块拼，
// 表面都铺生成的写实贴图。
import * as THREE from 'three/webgpu';
import { box, cyl, ball, torus, mat, water } from './kit.js';
import { lamp } from './house.js';
import { model } from './models.js';
import { floorTex, wallTex, solidTex, blendGround, decalTex } from './textures.js';
import { SITE, spotsOf, ROOMS } from './plan.js';
import { RICH } from './plan-pack.js';
import { GARDEN } from './garden.js';
import { riverShape, buildRiver, bankAt } from './river.js';
import { buildPavilion } from './pavilion.js';   // ?rich 富户大院：life / acts / 名字用富户那套（F 路）

const C = {
  elm: '#8A5A3A', elmDk: '#6A4028', rose: '#6B3420', lacq: '#4A2618', straw: '#C9A86A', strawDk: '#A8884E',
  brick: '#8C8A86', lime: '#EFE6D6', stone: '#A9A49A', stoneLt: '#C4BFB4', iron: '#2E2C2A', clay: '#9A5A3A',
  red: '#B23A2E', blue: '#3F5F8A', indigo: '#2F4466', cotton: '#EDE6D6', leaf: '#5E8C4E', leafDk: '#3F6B3A',
  leafLt: '#86B562', bamboo: '#7FA65A', bambooDk: '#5F8F43', grape: '#5A3A6E', soil: '#6E5038', hen: '#C9763E',
};

import { blob, rnd, bush, tree, bamboo, tuft, leaves } from './plants.js';

// ---------------------------------------------------------------------------- the theme
export function qijia() {
  const fire = new THREE.MeshStandardNodeMaterial({ color: '#E86A2A', roughness: 0.6 });
  fire.emissive = new THREE.Color('#FF7A2A'); fire.emissiveIntensity = 0;
  const flame = new THREE.MeshStandardNodeMaterial({ color: '#FFE2A0', roughness: 0.6 });
  flame.emissive = new THREE.Color('#FFC060'); flame.emissiveIntensity = 0;
  const glows = [fire, flame];
  const L = (g, ctx, x, y, z, p = 4, r = 6) => lamp(ctx, g, x, y, z, '#FFB070', p, r);

  const elm = solidTex('g_elm_floor', 1.0, { r: 0.6 });
  const indigo = new THREE.MeshStandardNodeMaterial({ color: '#34507A', roughness: 0.9 });     // 蓝印花褥子边
  const rosewood = solidTex('g_rosewood', 0.8, { r: 0.5 });
  const stone = solidTex('g_stone_slab', 1.2, { r: 0.9 });
  const brick = solidTex('g_kitchen_floor', 1.0, { r: 0.9 });
  const lime = wallTex('g_lime_wall', 2.0);
  // 富户模式（网址带 ?rich）：青砖院墙、红漆柱、雕花窗、朱漆大门、金砖和青石板铺地。贫寒模式一点不变。
  const RICH_LOOK = !new URLSearchParams(location.search).has('poor');   // 默认富户，网址带 ?poor 是贫寒农家
  const brickWall = wallTex('g_grey_brick_wall', 1.6, { r: 0.85 });
  const lacquerRed = solidTex('g_red_lacquer', 1.2, { r: 0.4 });
  const latticeTex = wallTex('g_carved_lattice', 1.1, { r: 0.8 });
  const quilt = solidTex('g_red_brocade', 0.5, { r: 0.8 });
  const candle = (g, x, y, z) => { cyl(g, 0.025, 0.16, x, y, z, C.red); ball(g, 0.022, x, y + 0.19, z, flame, { s: [1, 1.6, 1] }); };

  const builders = {
    kang(g, st, ctx) {        // 土炕: a brick platform plastered in lime, a reed mat, pillows (no quilt stack or kang table: the five sleeping spots fill it)
      const { w, d } = st;
      model(g, 'qj_kang');      // tools/blender/build_qj.py: brick plinth, lime body, elm edge, reed mat 0.55 up, five pillows
      box(g, 0.22, 0.15, 0.01, w / 2 - 0.25, 0.05, d / 2 - 0.17, fire, { round: 0 });    // the glow at the back of the fire hole
      box(g, 0.2, 0.04, 0.12, w / 2 - 0.25, 0.05, d / 2 - 0.1, fire, { round: 0.01 });   // embers
      L(g, ctx, 0, 1.6, 0.4, 2.5, 5);
      // 炕上摊开的铺盖：一床大红碎花缎面被子盖住下半截（五个人夜里正好躺在被窝里），炕沿上搭一道靛蓝印花褥子边。
      box(g, w - 0.14, 0.05, 0.78, 0, 0.55, 0.22, quilt, { round: 0.025 });
      box(g, w - 0.1, 0.035, 0.16, 0, 0.55, d / 2 - 0.1, indigo, { round: 0.015 });
      for (const x of [-0.98, 0.98]) box(g, 0.06, 0.16, 0.78, x, 0.43, 0.22, quilt, { round: 0.02 });   // 被角从两头垂下来一点
    },
    dining_table(g, st) {     // 饭桌: a square table and two long benches
      // 八仙桌真实高约 0.8 米：原模型 0.5 米高，横向放大 1.25、竖向放大 1.6。
      model(g, 'chinese_tea_table').scale.set(1.25, 1.6, 1.25);
      for (const z of [-0.62, 0.62]) {
        box(g, 1.1, 0.06, 0.24, 0, 0.4, z, elm, { round: 0.01 });
        for (const x of [-0.45, 0.45]) box(g, 0.05, 0.4, 0.18, x, 0, z, elm, { round: 0 });
      }
      for (const [x, z, c] of [[-0.15, -0.1, '#E8D9B0'], [0.18, 0.12, '#6E9A4A'], [0, 0, C.cotton]]) { cyl(g, 0.12, 0.04, x, 0.8, z, C.cotton, { rb: 0.07 }); ball(g, 0.07, x, 0.835, z, c, { s: [1, 0.45, 1] }); }
    },
    stool(g) { model(g, 'chinese_stool', { s: 0.7 }); },
    extra(g, st, ctx) {             // 生活摆设（extras-qijia.js / extras-rich.js）
      if (GARDEN[st.model]) return GARDEN[st.model](g, st, ctx);   // 花木：盆和架子用模型，枝叶用叶片贴图（garden.js）
      model(g, st.model, { s: st.s, y: st.y0, hue: st.hue });
      if (st.model === 'qj_oil_lamp') L(g, ctx, 0, (st.y0 ?? 0) + 1.05 * (st.s ?? 1), 0, 1.6, 4.5);   // 落地灯台：纸罩里一点暖光
    },
    // 洗澡是天黑以后的事：盆边一只矮凳托着油灯，夜里照亮这一角。
    bath_tub(g, st, ctx) {          // 木澡盆（灶间）
      model(g, 'qj_bath_tub');
      box(g, 0.28, 0.32, 0.28, -0.72, 0, 0.1, elm, { round: 0.01 });
      cyl(g, 0.06, 0.03, -0.72, 0.32, 0.1, C.clay ?? '#8A5A3A', { rb: 0.04 }); ball(g, 0.018, -0.72, 0.37, 0.1, flame, { s: [1, 1.7, 1] });
      L(g, ctx, -0.72, 0.6, 0.1, 1.4, 3.5);
    },
    bath_barrel(g, st, ctx) {       // 浴桶（富户净房）
      model(g, 'qj_bath_barrel');
      model(g, 'qj_side_table', { x: -0.3, z: 0.8 });   // 本地 -x 是南（靠西墙转了 90°），+z 是踏脚凳那边
      candle(g, -0.3, 0.7, 0.8);
      L(g, ctx, -0.3, 1.1, 0.8, 1.6, 4);
    },   // 生活摆设（extras-qijia.js）
    altar(g, st, ctx) {       // 供桌: a tall narrow table, an ancestor tablet, an incense burner, two candles
      model(g, 'qj_altar');     // an everted-end table (top 0.9), tablet, incense burner, fruit, two candlesticks
      for (const x of [-0.45, 0.45]) candle(g, x, 0.99, 0.05);   // on the candlesticks
      model(g, 'antique_ceramic_vase_01', { x: 0.25, y: 0.9, z: -0.08, s: 0.5 });
      L(g, ctx, 0, 1.3, 0.3, 1.5, 4);
    },
    keepsake_chest(g) {       // 旧物匣: a small lacquered chest with brass corners
      model(g, 'qj_keepsake_chest');
    },
    desk(g, st) {             // 书案: a plain elm table, paper, brushes, an ink stone, a lamp
      model(g, 'qj_desk');      // top 0.79: paper, ink stone, brush pot, brush rest
      candle(g, 0.5, 0.79, -0.15);
    },
    stove(g, st, ctx) {       // 灶台: a lime-plastered brick stove, an iron wok, the fire mouth, a chimney
      const { w, d } = st;
      model(g, 'qj_stove');     // brick and lime body, top 0.75, wok and lid at x -0.2, arched fire mouth, chimney
      box(g, 0.24, 0.2, 0.01, -0.2, 0.07, d / 2 - 0.215, fire, { round: 0 });         // the glow at the back of the fire mouth
      box(g, 0.2, 0.05, 0.14, -0.2, 0.07, d / 2 - 0.13, fire, { round: 0.01 });       // embers
      model(g, 'wooden_bucket_01', { x: w / 2 + 0.3, z: 0.1, s: 0.8 });
      L(g, ctx, -0.2, 0.4, d / 2 + 0.3, 3, 4);
    },
    vat(g) {                  // 水缸: a big brown-glazed water vat with a gourd ladle on the lid
      model(g, 'qj_vat');       // glazed vat with a rolled lip, plank lid, gourd ladle
    },
    cupboard(g) { model(g, 'chinese_cabinet', { s: 0.5 }); },   // 碗柜
    woodpile(g, st) {         // 柴垛: split logs stacked against the wall, a chopping block with an axe
      model(g, 'qj_woodpile');  // split logs stacked at the back, a stump with an axe at the front right
    },
    millstone(g) {            // 石磨: two grinding stones on a round base, a push pole
      model(g, 'qj_millstone'); // stone pedestal, tray with a spout, lower and upper stones, push pole to the front
    },
    grape_trellis(g, st) {    // 葡萄架: four posts, a lattice of poles, a roof of vine leaves and bunches, stools beneath
      const { w, d } = st;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.08, 2.2, 0.08, sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05), '#7A5235', { round: 0.01 });
      for (let k = 0; k < 6; k++) box(g, w, 0.04, 0.04, 0, 2.2, -d / 2 + k * d / 5, '#7A5235', { round: 0 });
      for (const sx of [-1, 1]) box(g, 0.04, 0.04, d, sx * (w / 2 - 0.05), 2.2, 0, '#7A5235', { round: 0 });
      const R = rnd(3);
      for (let i = 0; i < 26; i++) blob(g, 0.3 + R() * 0.2, (R() - 0.5) * w, 2.3 + R() * 0.15, (R() - 0.5) * d, [C.leaf, C.leafLt, C.leafDk][i % 3], [1.2, 0.35, 1.2]);
      for (let i = 0; i < 9; i++) ball(g, 0.07, (R() - 0.5) * (w - 0.4), 2.0 - R() * 0.15, (R() - 0.5) * (d - 0.3), C.grape, { s: [1, 1.6, 1] });
      for (const sp of st.spots) model(g, 'chinese_stool', { x: sp.p[0], z: sp.p[1], s: 0.6 });
    },
    clothesline(g, st) {      // 晾衣绳: two posts, a rope, a blue jacket, a white sheet, a red-checked cloth
      model(g, 'qj_clothesline');
    },
    trash_basket(g) { model(g, 'wicker_basket_01', { s: 1.3 }); },
    well_head(g, st) {        // 井: a stone well ring, a wooden windlass on two posts, a bucket
      model(g, 'qj_well_head'); // stone deck and curb, windlass with rope and crank, a pail hanging in the mouth
      model(g, 'wooden_bucket_01', { x: 0.45, z: 0.52, s: 0.8 });
    },
    threshold(g, st) { model(g, 'qj_threshold').scale.x = st.w / 2.1; },   // 门槛横在院门门洞里，模型 2.1 米宽，按门宽缩（0.18 高）
    stone_bench(g) { model(g, 'qj_stone_bench'); },   // seat 0.45 up
    coop(g) { model(g, 'qj_coop'); },   // a woven bamboo cage, a hen sitting inside, two pecking at the feeder
    trough(g) { model(g, 'qj_trough'); },
    grain_heap(g) { ball(g, 0.65, 0, 0, 0, '#D9B04A', { s: [1, 0.6, 1] }); },
    // ---- 富户家具（?rich，extras-rich.js 的 RICH_STATIONS）：G 路的 qj_* 模型，正面朝 +z。几件带椅子凳子的按人用的位置摆上去。
    canopy_bed(g) { model(g, 'qj_canopy_bed'); },
    child_bed(g) { model(g, 'qj_child_bed'); },
    taishi_chair(g) { model(g, 'qj_taishi_chair'); },
    long_altar(g, st, ctx) {  // 条案：上面摆香炉、一对蜡烛、一只花瓶
      model(g, 'qj_long_altar');
      for (const x of [-0.7, 0.7]) candle(g, x, 0.95, 0);
      cyl(g, 0.09, 0.1, 0, 0.95, 0, '#7A6A4A', { rt: 0.11 });
      model(g, 'antique_ceramic_vase_01', { x: 0.4, y: 0.95, z: -0.05, s: 0.55 });
      L(g, ctx, 0, 1.4, 0.3, 1.5, 4);
    },
    eight_table(g, st) {      // 八仙桌：北边两把太师椅，东西各一把，南边一个绣墩；桌上一套茶具
      model(g, 'qj_eight_table');
      const [n1, n2, w, e, so] = st.spots;
      for (const sp of [n1, n2]) model(g, 'qj_taishi_chair', { x: sp.p[0], z: sp.p[1] });
      model(g, 'qj_taishi_chair', { x: w.p[0], z: w.p[1], ry: Math.PI / 2 });
      model(g, 'qj_taishi_chair', { x: e.p[0], z: e.p[1], ry: -Math.PI / 2 });
      model(g, 'qj_round_stool', { x: so.p[0], z: so.p[1] });
      cyl(g, 0.07, 0.1, 0, 0.85, 0, C.cotton, { rt: 0.04 });
      for (const [x, z] of [[-0.2, 0.15], [0.2, 0.15], [0, -0.2]]) cyl(g, 0.035, 0.04, x, 0.85, z, C.cotton, { rb: 0.025 });
    },
    study_desk(g, st) {       // 书案朝北放在后面，太师椅在前面背对书案外侧
      model(g, 'qj_study_desk', { z: -0.3 });
      model(g, 'qj_taishi_chair', { z: st.spots[0].p[1], ry: Math.PI });
      candle(g, 0.6, 0.8, -0.45);
    },
    dresser(g, st) { model(g, 'qj_dresser', { z: -0.225 }); model(g, 'qj_round_stool', { z: st.spots[0].p[1] }); },
    embroidery_stand(g, st) { model(g, 'qj_embroidery_stand', { z: -0.2 }); model(g, 'qj_round_stool', { z: st.spots[0].p[1] }); },
    chess_table(g, st) { model(g, 'qj_chess_table'); for (const sp of st.spots) model(g, 'qj_round_stool', { x: sp.p[0], z: sp.p[1] }); },
    fish_vat(g) { model(g, 'qj_fish_vat'); },
    stone_table_set(g) { model(g, 'qj_stone_table_set'); },
    birdcage(g) {             // 鸟笼架：一根弯头木杆和横担
      cyl(g, 0.035, 1.75, 0, 0, -0.15, C.elmDk);
      box(g, 0.05, 0.05, 0.2, 0, 1.72, -0.06, C.elmDk, { round: 0.01 });
      // 笼子和画眉由 animals.js 挂在横担下（挂钩在本地 (0, 1.70, 0.03)），这里只留立杆和横担。
    },
    weapon_rack(g, st) {      // 兵器架：两根立柱两道横档，插着几杆枪和一根棍
      for (const x of [-0.75, 0.75]) box(g, 0.08, 1.4, 0.08, x, 0, 0, C.elmDk, { round: 0.01 });
      for (const y of [0.35, 1.2]) box(g, 1.6, 0.06, 0.1, 0, y, 0, C.elm, { round: 0.01 });
      for (const [x, red] of [[-0.45, 1], [-0.15, 1], [0.15, 0], [0.45, 1]]) {
        cyl(g, 0.018, 1.8, x, 0.02, 0.06, C.elm, { seg: 8 });
        if (red) { cyl(g, 0.03, 0.22, x, 1.8, 0.06, C.iron, { rt: 0.004, seg: 8 }); ball(g, 0.05, x, 1.78, 0.06, C.red, { s: [1, 0.8, 1] }); }
      }
      void st;
    },
    pavilion(g, st) { buildPavilion(g, st); },   // 花园里的亭子（src/pavilion.js），人沿栏杆坐
    garden_walk() {}, dog_walk() {}, taiji() {}, cat_play() {}, feed_horse() {},   // 只是人站的地方
  };

  // Windows on the tall walls: a lattice frame with paper panes. Door frames on every cut.
  function decorateWall(g, w, r0, r1, h, ctx) {
    if (RICH_LOOK) return richWall(g, w, r0, r1, h);
    if (w.style !== 'tall') return;
    const len = r1 - r0;
    for (let c = r0 + 1.6; c < r1 - 1.0; c += 3.2) {
      const [x, z, ry] = w.axis === 'x' ? [w.at + 0.11, c, Math.PI / 2] : [c, w.at + 0.11, 0];
      const f = new THREE.Group(); f.position.set(x, 0, z); f.rotation.y = ry; g.add(f);
      box(f, 1.0, 0.9, 0.03, 0, 1.1, 0, C.cotton, { round: 0 });
      for (let k = 0; k <= 5; k++) box(f, 0.03, 0.9, 0.05, -0.5 + k * 0.2, 1.1, 0.01, C.elmDk, { round: 0 });
      for (let k = 0; k <= 4; k++) box(f, 1.0, 0.03, 0.05, 0, 1.1 + k * 0.225, 0.01, C.elmDk, { round: 0 });
    }
    void len; void ctx;
  }

  // 富户的墙：高墙（屋子北墙、西墙）下面一圈青砖下碱、红漆柱子分开开间、开间里是红框雕花窗；
  // 院墙是青砖墙（材质在 wallMats 里换），墙头每隔一段一个砖垛。
  function richWall(g, w, r0, r1, h) {
    const along = (c, off) => (w.axis === 'x' ? [w.at + off, c] : [c, w.at + off]);
    if (w.style === 'tall') {
      const len = r1 - r0, mid = (r0 + r1) / 2;
      const [dx, dz] = along(mid, 0.12);
      box(g, w.axis === 'x' ? 0.06 : len, 0.85, w.axis === 'x' ? len : 0.06, dx, 0, dz, brickWall, { round: 0 });   // 下碱
      const bays = Math.max(1, Math.round(len / 3.2)), bay = len / bays;
      for (let k = 0; k <= bays; k++) {                                   // 红漆柱：每个开间两边一根，半嵌在墙里
        const [cx, cz] = along(r0 + k * bay, 0.12);
        cyl(g, 0.13, 3.0, cx, 0, cz, lacquerRed, { seg: 16 });
        cyl(g, 0.19, 0.16, cx, 0, cz, stone, { seg: 16 });               // 柱础
        cyl(g, 0.15, 0.22, cx, 2.78, cz, '#2F5E6E', { seg: 16 });        // 柱头一圈青绿彩画
      }
      box(g, w.axis === 'x' ? 0.08 : len, 0.24, w.axis === 'x' ? len : 0.08, along(mid, 0.14)[0], 2.76, along(mid, 0.14)[1], lacquerRed, { round: 0 });   // 额枋
      // 屋顶（前坡）：从墙顶往屋外斜着抬起来，屋脊在墙外面。镜头从南边往北看，正好看见这一坡瓦，
      // 像是房子后半边的屋顶；屋里照样露着。屋脊两头稍稍翘起。
      const f = new THREE.Group();
      f.position.set(w.axis === 'x' ? w.at : mid, h - 0.05, w.axis === 'x' ? mid : w.at);
      f.rotation.y = w.axis === 'x' ? Math.PI / 2 : 0;         // 本地 x 沿墙，本地 -z 朝屋外
      g.add(f);
      const pitchA = 0.55, depth = 2.0, tileRoof = solidTex('g_roof_tile', 1.0, { r: 0.7 });
      const pitch = new THREE.Group(); pitch.rotation.x = pitchA; f.add(pitch);
      box(pitch, len + 0.5, 0.12, depth, 0, 0, -depth / 2 + 0.2, tileRoof, { round: 0.03 });   // 一坡瓦
      box(pitch, len + 0.5, 0.1, 0.14, 0, -0.03, 0.2, '#2E2A28', { round: 0.02 });             // 檐口一道深色瓦当
      const ry = Math.sin(pitchA) * (depth - 0.2), rz = -Math.cos(pitchA) * (depth - 0.2);
      box(f, len + 0.7, 0.26, 0.34, 0, ry - 0.05, rz, tileRoof, { round: 0.06 });              // 正脊
      for (const sx of [-1, 1]) box(f, 0.22, 0.3, 0.3, sx * (len / 2 + 0.38), ry + 0.08, rz, tileRoof, { round: 0.06, rz: sx * -0.4 });   // 翘起的脊头
      for (let k = 0; k < bays; k++) {                                    // 每个开间一扇雕花窗
        const c = r0 + (k + 0.5) * bay;
        const [x, z] = along(c, 0.12);
        const f = new THREE.Group(); f.position.set(x, 0, z); f.rotation.y = w.axis === 'x' ? Math.PI / 2 : 0; g.add(f);
        const ww = Math.min(1.6, bay - 0.7);
        box(f, ww + 0.16, 1.36, 0.05, 0, 0.95, 0, lacquerRed, { round: 0.01 });
        box(f, ww, 1.2, 0.02, 0, 1.03, 0.025, latticeTex, { round: 0 });
      }
    } else if (w.style === 'yard') {
      for (let c = r0 + 3; c < r1 - 1.5; c += 6) {                       // 院墙上每隔六米一个砖垛
        const [x, z] = along(c, 0);
        box(g, 0.5, h + 0.12, 0.5, x, 0, z, brickWall, { round: 0.02 });
        box(g, 0.6, 0.08, 0.6, x, h + 0.12, z, solidTex('g_roof_tile', 1.0), { round: 0.02 });
      }
    }
  }
  function decorateDoor(g, w, d0, d1, h) {
    if (w.style === 'fence') return;
    if (w.style === 'yard' && d1 - d0 > 1) return gatehouse(g, w, d0, d1);
    const at = (c, a, s) => (w.axis === 'x' ? [w.at, c, a, s] : [c, w.at, s, a]);   // 沿墙 c 处：x, z, 沿墙尺寸, 横墙尺寸
    if (w.style === 'tall') {
      for (const e of [d0, d1]) { const [x, z] = at(e, 0.12, 0.12); box(g, 0.12, 2.2, 0.12, x, 0, z, C.elmDk, { round: 0.01 }); }
      return;
    }
    // 矮墙（剖开的屋墙）的门洞：两边一副门框，跟墙头一样高、比墙厚一圈，把墙的断口包住；
    // 地上一道门槛石把两边连起来。不再立高出墙头的木桩。
    const t = w.t ?? 0.2, jw = 0.09, jd = t + 0.1, jh = h + 0.06;
    const wood = RICH_LOOK ? lacquerRed : C.elmDk;
    for (const [e, dir] of [[d0, 1], [d1, -1]]) {
      const [x, z, sx, sz] = at(e + dir * jw / 2, jw, jd);
      box(g, sx, jh, sz, x, 0, z, wood, { round: 0.015 });
      const [cx, cz, csx, csz] = at(e + dir * jw / 2, jw + 0.04, jd + 0.04);
      box(g, csx, 0.04, csz, cx, jh, cz, wood, { round: 0.012 });           // 框头压一道线脚
    }
    const [x, z, sx, sz] = at((d0 + d1) / 2, d1 - d0 - jw * 2, t + 0.06);
    box(g, sx, 0.05, sz, x, 0.06, z, stone, { round: 0.015 });                // 门槛石，比地面稍高
  }

  // 院门门楼（北方农家的随墙门楼）：两边砖砌门垛贴红对联，屋顶架在门垛上；门框、门楣、两个门簪，
  // 门楣上方封一块走马板；两扇黑红漆木门，钉着门钉、挂着门环，白天朝院里开着。门槛在 plan-pack 里放在门框底下。
  function gatehouse(g, w, d0, d1) {
    const span = d1 - d0, mid = (d0 + d1) / 2;
    const f = new THREE.Group();                 // 本地 x 沿墙，+z 朝院外
    if (w.axis === 'x') { f.position.set(w.at, 0, mid); f.rotation.y = Math.PI / 2; } else f.position.set(mid, 0, w.at);
    g.add(f);
    const tile = solidTex('g_roof_tile', 1.0, { r: 0.7 });
    const lacquer = RICH_LOOK ? lacquerRed : mat('#4A1A16', { r: 0.45 }), iron = RICH_LOOK ? mat('#C9A04A', { r: 0.35, m: 0.7 }) : mat('#2A2826', { r: 0.5, m: 0.6 }), paper = mat('#B8302A', { r: 0.8 });
    // 富户：门楼更高更宽，朱漆大门、铜门钉铜门环，门垛换青砖，门前一对抱鼓石。
    const H = RICH_LOOK ? 3.4 : 2.75, Hd = RICH_LOOK ? 2.6 : 2.1, frame = 0.2, pierW = RICH_LOOK ? 0.7 : 0.5, pierD = RICH_LOOK ? 0.9 : 0.7;
    const pierMat = RICH_LOOK ? brickWall : stone;
    const inner = span / 2 - 0.16;               // 门洞半宽：院墙两头伸进门洞 0.15 米，门框往里收，把墙头盖住
    const px = inner + frame + pierW / 2;        // 门垛中心
    for (const sx of [-1, 1]) {
      box(f, pierW, H, pierD, sx * px, 0, 0, pierMat, { round: 0.02 });                       // 门垛
      box(f, pierW + 0.08, 0.1, pierD + 0.08, sx * px, H - 0.1, 0, stone, { round: 0.02 });    // 垛头压顶
      for (const sz of [-1, 1]) box(f, 0.22, 1.3, 0.01, sx * px, 0.55, sz * (pierD / 2 + 0.005), paper, { round: 0 });   // 对联，门里门外各一副
      box(f, frame, Hd, 0.48, sx * (inner + frame / 2), 0, 0, lacquer, { round: 0.01 });        // 门框（比墙头瓦还厚，盖住墙头）
      if (RICH_LOOK) {                                                                           // 抱鼓石：须弥座上立一面石鼓
        box(f, 0.32, 0.45, 0.55, sx * (inner + 0.06), 0, 0.5, solidTex('g_white_marble', 0.8), { round: 0.03 });
        cyl(f, 0.3, 0.2, sx * (inner + 0.06), 0.45 + 0.3, 0.5, solidTex('g_white_marble', 0.8), { rz: Math.PI / 2, seg: 24 });
      } else box(f, 0.3, 0.42, 0.22, sx * (inner + 0.04), 0, 0.42, stone, { round: 0.05 });     // 门墩石（门外）
    }
    box(f, inner * 2 + frame * 2, 0.16, 0.48, 0, Hd, 0, lacquer, { round: 0.01 });              // 门楣
    for (const sx of [-1, 1]) cyl(f, 0.06, 0.08, sx * inner / 2, Hd + 0.08, 0.25, '#C9A04A', { rx: Math.PI / 2, seg: 12 });   // 门簪
    box(f, inner * 2 + frame * 2, H - Hd - 0.16, 0.06, 0, Hd + 0.16, 0, lacquer, { round: 0 });  // 走马板，封到屋檐底下
    box(f, span * 0.5, 0.26, 0.02, 0, Hd + 0.24, 0.04, paper, { round: 0 });                    // 横批
    // 两扇门：门轴在门框里侧，朝院里（-z）开 75°。
    for (const sx of [-1, 1]) {
      const leaf = new THREE.Group();
      leaf.position.x = sx * inner;             // sx=-1 左扇，门轴在左边框；sx=1 右扇，门轴在右边框
      leaf.rotation.y = sx * -0.42 * Math.PI;
      f.add(leaf);
      const lw = inner - 0.01, dir = -sx;      // 门板从门轴往门洞中间伸
      box(leaf, lw, Hd - 0.04, 0.06, dir * lw / 2, 0.02, 0, lacquer, { round: 0.01 });
      const nr = RICH_LOOK ? 6 : 4, nc = RICH_LOOK ? 5 : 3;   // 富户门钉更多：六排五列
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) ball(leaf, RICH_LOOK ? 0.03 : 0.025, dir * (0.12 + c * (lw - 0.24) / (nc - 1)), 0.45 + r * (Hd - 0.9) / (nr - 1), 0.035, iron);   // 门钉
      torus(leaf, 0.06, 0.008, dir * (lw - 0.12), 1.05, 0.04, iron, { rx: 0 });                 // 门环
      box(leaf, 0.24, 0.24, 0.01, dir * lw / 2, 1.45, 0.035, paper, { round: 0, rz: Math.PI / 4 });   // 斗方「福」
    }
    // 两坡瓦顶架在两个门垛上，两头伸出一点；山墙面抹白灰，坡边钉博风板。
    const L = 2 * (px + pierW / 2) + 0.3, Dp = pierD + 0.9, rise = 0.55, eave = 0.08;
    const prof = new THREE.Shape([new THREE.Vector2(-Dp / 2, -eave), new THREE.Vector2(Dp / 2, -eave), new THREE.Vector2(Dp / 2, 0), new THREE.Vector2(0, rise), new THREE.Vector2(-Dp / 2, 0)]);
    const roofGeo = new THREE.ExtrudeGeometry(prof, { depth: L, bevelEnabled: false });
    roofGeo.rotateY(Math.PI / 2); roofGeo.translate(-L / 2, 0, 0);
    const roof = new THREE.Mesh(roofGeo, [lime, tile]);
    roof.position.y = H + eave; roof.castShadow = roof.receiveShadow = true;
    f.add(roof);
    const slopeLen = Math.hypot(Dp / 2, rise) + 0.06, ang = Math.atan2(rise, Dp / 2);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const b = box(f, 0.06, 0.16, slopeLen, sx * (L / 2 + 0.03), 0, sz * Dp / 4, C.elmDk, { round: 0.01 });
      b.position.y = H + eave + rise / 2 - 0.02; b.rotation.x = sz * ang;
    }
    box(f, L + 0.1, 0.14, 0.2, 0, H + eave + rise - 0.05, 0, tile, { round: 0.04 });          // 正脊
    for (const sx of [-1, 1]) box(f, 0.16, 0.12, 0.2, sx * (L / 2 + 0.06), H + eave + rise + 0.02, 0, tile, { round: 0.04, rz: sx * -0.35 });
  }

  // 桥栏杆：一排方桩，顶上一根扶手，中间一道横档；看得见桥面和桥下的水，不像个木槽。
  function bridgeRail(g, xa, xb, z) {
    const n = Math.max(2, Math.round((xb - xa) / 1.0));
    for (let i = 0; i <= n; i++) box(g, 0.1, 0.78, 0.1, xa + 0.05 + (xb - xa - 0.1) * i / n, 0.2, z, C.elmDk, { round: 0.015 });
    box(g, xb - xa, 0.07, 0.09, (xa + xb) / 2, 0.92, z, elm, { round: 0.02 });
    box(g, xb - xa, 0.05, 0.05, (xa + xb) / 2, 0.55, z, C.elmDk, { round: 0.01 });
  }
  // 两岸：土坡（river.js）上错落的石头，成丛的芦苇和草；水里靠岸露几块石头。桥那一段不放。
  function riverBanks(g, shape, za, zb, seed) {
    const R = rnd(seed * 13 + 5);
    const onBridge = z => SITE.decor.some(d => d.color === '#B07A4A' && z > d.y * SITE.M - 0.8 && z < (d.y + d.h) * SITE.M + 0.8);
    for (const side of [-1, 1]) {
      for (let z = za + 0.6; z < zb - 0.4; z += 0.8 + R() * 1.4) {
        if (onBridge(z)) continue;
        const r = R();
        if (r < 0.34) { const [x, y] = bankAt(shape, z, side, 0.05 + R() * 0.4); model(g, ['rock_07', 'rock_09', 'moon_rock_02'][Math.floor(R() * 3)], { x, y: y - 0.05, z, ry: R() * 6.28, s: 1.4 + R() * 1.8 }); }
        if (r > 0.22) for (let k = 0; k < 2 + Math.floor(R() * 3); k++) { const zz = z + (R() - 0.5) * 0.8, [x, y] = bankAt(shape, zz, side, 0.2 + R() * 0.9); tuft(g, x, zz, seed * 97 + Math.floor(z * 10) + k, 1.1 + R() * 0.7, y); }
        if (r < 0.12) { const [x] = bankAt(shape, z + 0.4, side, -0.3 - R() * 0.5); model(g, 'rock_07', { x, y: -0.05, z: z + 0.4, ry: R() * 6.28, s: 1.5 + R() * 1.2 }); }   // 浅水里的石头
      }
    }
  }
  // The ground around and inside the compound, from the pack's site: paths, river and bridge, the field, bushes, rocks.
  function decorateGround(g) {
    const M = SITE.M, c = SITE.compoundRect;
    const yard = RICH_LOOK ? floorTex('g_court_paving', 2.4, { r: 0.85 })   // 富户：整个院落铺青石板
      : blendGround('g_rammed_earth', 2.5, 'g_grass', 3.0, { cover: 0.18, scale: 0.18, sat: 0.75, tint: [0.92, 0.95, 1.0], tintA: [0.86, 0.84, 0.82], satA: 0.7 });
    box(g, c.x1 - c.x0, 0.02, c.z1 - c.z0, (c.x0 + c.x1) / 2, -0.01, (c.z0 + c.z1) / 2, yard, { round: 0 });
    // Plots not built yet: a darker patch staked at the corners.
    for (const r of SITE.unbuilt) {
      if (!(r.x0 >= c.x0 && r.x1 <= c.x1 && r.z0 >= c.z0 && r.z1 <= c.z1)) continue;
      box(g, r.x1 - r.x0 - 0.3, 0.025, r.z1 - r.z0 - 0.3, (r.x0 + r.x1) / 2, -0.005, (r.z0 + r.z1) / 2, floorTex('g_rammed_earth', 2.5, { tint: [0.8, 0.78, 0.76] }), { round: 0 });
      for (const x of [r.x0 + 0.2, r.x1 - 0.2]) for (const z of [r.z0 + 0.2, r.z1 - 0.2]) box(g, 0.06, 0.5, 0.06, x, 0, z, '#9A7048', { round: 0 });
    }
    const earth = floorTex('g_rammed_earth', 2.5, { r: 0.95, tint: [0.86, 0.84, 0.82], sat: 0.7 });
    const pitMat = decalTex('g_rammed_earth', 2.5, { tint: [0.8, 0.78, 0.74], sat: 0.7, feather: 0.55 });
    const slab = floorTex('g_stone_slab', 2.0, { r: 0.9 });
    const field = floorTex('g_rammed_earth', 3.0, { tint: [0.78, 0.72, 0.62], r: 0.95 });
    let seed = 11;
    for (const d of SITE.decor) {
      seed++;
      const x = d.x * M, z = d.y * M, w = d.w * M, h = d.h * M;
      if (d.shape === 'rect') {
        const cx = x + w / 2, cz = z + h / 2;
        switch (d.color) {
          case '#B5AFA3': box(g, w, 0.035, h, cx, 0, cz, slab, { round: 0 }); break;               // the stone path down the middle
          case '#D8B88A': case '#D9C08C': box(g, w, 0.03, h, cx, 0, cz, earth, { round: 0 }); break; // dirt paths, field ridges
          case '#86C6DA':                                                                             // the river
            // 外围草地在 y≈0，河要压在它上面才看得见：先铺一层卵石河床，再盖一层半透明的水。
            // 河床卵石垫底，上面是弯着流的水面和两岸土坡（river.js），坡上再摆石头、芦苇。
            {
              const br = SITE.decor.find(e => e.color === '#B07A4A');
              const shape = riverShape(x, x + w, z, z + h, br ? [br.y * M, (br.y + br.h) * M] : null);
              buildRiver(g, shape, floorTex('g_cobble', 2.0, { tint: [0.62, 0.6, 0.52] }));
              riverBanks(g, shape, z, z + h, seed);
            }
            break;
          case '#B07A4A':                                                                             // the bridge deck
            box(g, w + 0.4, 0.1, h, cx, 0.16, cz, elm, { round: 0.02 });
            for (const k of [-0.36, -0.12, 0.12, 0.36]) box(g, w + 0.5, 0.06, 0.08, cx, 0.1, cz + k * h, C.elmDk, { round: 0.01 });   // 桥面底下的托梁
            for (const f of [0.3, 0.7]) {                                                             // 两座石墩，站在水里
              box(g, 0.55, 0.32, h + 0.2, x + w * f, -0.12, cz, stone, { round: 0.04 });
            }
            break;
          case '#7A5235':
            if (w > 1.5 || h < 0.2) bridgeRail(g, x, x + w, cz);   // the bridge rails: posts and a hand rail, not a solid board
            else { box(g, 0.12, 1.2, 0.12, cx, 0, cz, C.elmDk, { round: 0.01 }); box(g, 0.6, 0.3, 0.04, cx, 0.95, cz + 0.08, elm, { round: 0.01 }); }   // a signpost
            break;
          case '#B5C774': box(g, w, 0.03, h, cx, 0, cz, field, { round: 0 }); break;               // the field
          case '#9DB060': {                                                                           // a row of crops
            for (let k = 0.4; k < w; k += 0.45) blob(g, 0.18, x + k, 0.15, cz, k % 0.9 < 0.45 ? C.leafLt : C.leaf, [1, 1.2, 1]);
            break;
          }
          default: box(g, w, 0.03, h, cx, 0, cz, d.color, { round: 0 });
        }
      } else if (d.shape === 'ellipse') {
        if (d.color === '#A8D8E6') continue;                    // ripples: the water shader draws those
        const ex = x + w / 2, ez = z + h / 2;                   // Godot gives the ellipse's bounding box
        const vt = ROOMS.find(r => r.id === 'village_tree');
        if (vt && ex > vt.x0 && ex < vt.x1 && ez > vt.z0 && ez < vt.z1) continue;   // the 2D tree crown: a real tree stands there
        if (w > 2.5 || h > 2.5) {                               // a big one is a patch of lusher grass on the ground
          const patch = new THREE.Mesh(new THREE.CircleGeometry(0.5, 40), floorTex('g_grass', 3.0, { tint: [0.95, 1.02, 0.95], sat: 0.85, r: 0.95 }));
          patch.rotation.x = -Math.PI / 2; patch.scale.set(w, h, 1); patch.position.set(ex, 0.012, ez); patch.receiveShadow = true;
          g.add(patch);
          continue;
        }
        if (d.color === '#A9A49A') {                            // rocks, sunk in bare earth that fades out into the grass
          const pit = new THREE.Mesh(new THREE.CircleGeometry(0.5, 32), pitMat);
          pit.rotation.x = -Math.PI / 2; pit.scale.set(w * 2.4, h * 2.4, 1); pit.position.set(ex, 0.016, ez); pit.receiveShadow = true; g.add(pit);
          for (const [dx, dz, id, s] of [[0, 0, 'moon_rock_02', 2.2], [w * 0.3, h * 0.2, 'rock_07', 1.6], [-w * 0.25, h * 0.25, 'rock_09', 3]]) model(g, id, { x: ex + dx, z: ez + dz, ry: seed, s });
          const Rr = rnd(seed * 7);                             // grass grows up against the stones, a few leaves blown in
          for (let k = 0; k < 5; k++) { const a = Rr() * 6.28; tuft(g, ex + Math.cos(a) * w * 0.55, ez + Math.sin(a) * h * 0.55, seed * 31 + k, 0.8); }
          leaves(g, ex + w * 0.5, ez - h * 0.3, 0.4, seed);
          continue;
        }
        const bx = Math.min(1.0, Math.max(0.4, w / 2)), bz = Math.min(1.0, Math.max(0.4, h / 2));
        bush(g, ex, ez, bx, bz, d.color, seed);
        const Rb = rnd(seed * 5);                               // a skirt of grass and a few dead leaves under the bush
        for (let k = 0; k < 4; k++) { const a = Rb() * 6.28; tuft(g, ex + Math.cos(a) * bx * 0.9, ez + Math.sin(a) * bz * 0.9, seed * 37 + k, 0.9); }
        leaves(g, ex, ez, Math.max(bx, bz) * 1.1, seed + 3);
      }
    }
    // Outside the compound: the bamboo grove, the big tree at the village mouth, a few more trees.
    for (const r of ROOMS) {
      if (r.id === 'bamboo_grove') for (let k = 0; k < 9; k++) bamboo(g, r.x0 + 1 + (k % 3) * (r.x1 - r.x0 - 2) / 2, r.z0 + 1.2 + Math.floor(k / 3) * (r.z1 - r.z0 - 2.4) / 2, 7, k + 3);
      if (r.id === 'village_tree') {
        const tx = (r.x0 + r.x1) / 2, tz = (r.z0 + r.z1) / 2 - 1;
        tree(g, tx, tz, 1.5, 5);
        const Rt = rnd(55);                                     // leaves under the crown, thinning out away from the trunk
        for (let k = 0; k < 16; k++) { const a = Rt() * 6.28, d = 0.5 + Math.sqrt(Rt()) * 3.2; leaves(g, tx + Math.cos(a) * d, tz + Math.sin(a) * d, 0.5 + Rt() * 0.4, 60 + k); }
        for (let k = 0; k < 10; k++) { const a = Rt() * 6.28; tuft(g, tx + Math.cos(a) * 0.35, tz + Math.sin(a) * 0.35, 80 + k, 0.8); }
      }
      if (r.id === 'bamboo_grove') {                            // dry bamboo leaves and grass between the canes
        const Rg = rnd(77);
        for (let k = 0; k < 14; k++) leaves(g, r.x0 + Rg() * (r.x1 - r.x0), r.z0 + Rg() * (r.z1 - r.z0), 0.6, 90 + k);
        for (let k = 0; k < 24; k++) tuft(g, r.x0 + Rg() * (r.x1 - r.x0), r.z0 + Rg() * (r.z1 - r.z0), 120 + k);
      }
    }
    // Grass along the foot of the compound wall, outside all round and inside where the wall faces the yard;
    // denser in clumps, gaps at the gate.
    const R = rnd(99);
    const gate = ROOMS.find(r => r.id === 'gate'), gx = gate ? (gate.x0 + gate.x1) / 2 : -99;
    const indoor = (x, z) => ROOMS.some(r => !r.outdoor && x > r.x0 - 0.3 && x < r.x1 + 0.3 && z > r.z0 - 0.3 && z < r.z1 + 0.3);
    const foot = (x, z, s) => {
      if (Math.abs(x - gx) < 1.6 && Math.abs(z - c.z1) < 1) return;
      if (indoor(x, z)) return;
      tuft(g, x, z, s, 1.0 + R() * 0.7);
      tuft(g, x + (R() - 0.5) * 0.35, z + (R() - 0.5) * 0.35, s + 1, 0.7 + R() * 0.4);
      if (R() < 0.5) tuft(g, x + (R() - 0.5) * 0.5, z + (R() - 0.5) * 0.5, s + 2, 0.5 + R() * 0.3);
    };
    const jit = () => (R() - 0.5) * 0.12;
    for (let x = c.x0 + 0.3; x < c.x1; x += 0.35 + R() * 0.6) { foot(x, c.z0 - 0.25 + jit(), x * 13); foot(x, c.z1 + 0.28 + jit(), x * 17); foot(x, c.z1 - 0.28 + jit(), x * 29); }
    for (let z = c.z0 + 0.3; z < c.z1; z += 0.35 + R() * 0.6) { foot(c.x0 - 0.25 + jit(), z, z * 19); foot(c.x1 + 0.28 + jit(), z, z * 23); foot(c.x0 + 0.28 + jit(), z, z * 31); foot(c.x1 - 0.28 + jit(), z, z * 37); }
    // Leaves blown into the yard's corners and along the walls, a few on the paths outside.
    const yardR = ROOMS.find(r => r.id === 'yard');
    if (yardR) for (let k = 0; k < 14; k++) {
      const edge = R() < 0.6, x = yardR.x0 + (edge ? (R() < 0.5 ? 0.6 : yardR.x1 - yardR.x0 - 0.6) : R() * (yardR.x1 - yardR.x0)), z = yardR.z0 + R() * (yardR.z1 - yardR.z0);
      leaves(g, x, z, 0.35 + R() * 0.4, 200 + k);
    }
    for (let k = 0; k < 18; k++) {
      const side = k % 4, t = R();
      const x = side < 2 ? c.x0 + t * (c.x1 - c.x0) : side === 2 ? c.x0 - 0.7 : c.x1 + 0.7;
      const z = side === 0 ? c.z0 - 0.7 : side === 1 ? c.z1 + 0.8 : c.z0 + t * (c.z1 - c.z0);
      leaves(g, x, z, 0.4 + R() * 0.3, 300 + k);
    }
  }

  const floors = {
    hall: floorTex('g_kitchen_floor', 1.8, { r: 0.8, tint: [1.12, 1.0, 0.86] }),   // 堂屋青砖地换成灶间那种暖灰的砖，别像水泥地
    bedroom: floorTex('g_elm_floor', 1.8, { r: 0.55 }),
    kitchen: floorTex('g_kitchen_floor', 2.0, { r: 0.9 }),
    woodshed: floorTex('g_kitchen_floor', 2.0, { tint: [0.9, 0.86, 0.8], r: 0.95 }),
    well: floorTex('g_stone_slab', 2.0, { r: 0.9 }),
    gate: floorTex('g_stone_slab', 2.0, { r: 0.9 }),
    coop_run: blendGround('g_rammed_earth', 2.5, 'g_grass', 3.0, { cover: 0.25, scale: 0.4, sat: 0.7 }),
  };
  if (RICH_LOOK) Object.assign(floors, {         // 富户：正厅金砖，卧房和书房深色木地板，院里青石板，花园草地
    hall: floorTex('g_gold_brick', 1.8, { r: 0.35, contrast: 1.15, tint: [1.35, 1.22, 1.05] }),
    bedroom: floorTex('m_walnut_herringbone', 1.8, { r: 0.45 }),
    west_room: floorTex('m_walnut_herringbone', 1.8, { r: 0.45 }),
    side: floorTex('m_walnut_herringbone', 1.8, { r: 0.45 }),
    study: floorTex('g_elm_floor', 1.8, { r: 0.5, tint: [0.85, 0.8, 0.78] }),
    well: floorTex('g_court_paving', 2.4, { r: 0.85 }),
    gate: floorTex('g_court_paving', 2.4, { r: 0.85 }),
    threshing: floorTex('g_court_paving', 2.4, { r: 0.85, tint: [0.95, 0.95, 0.93] }),
    veg_plot: blendGround('g_grass', 3.0, 'g_cobble', 2.0, { cover: 0.25, scale: 0.5, tintA: [0.95, 1.0, 0.92] }),
    pigsty: blendGround('g_rammed_earth', 2.5, 'g_grass', 3.0, { cover: 0.2, scale: 0.4, sat: 0.7 }),
  });

  const C0 = SITE.compoundRect;
  return {
    id: 'qijia', name: '程家小院',
    groundMat: floorTex('g_grass', 3.0, { tint: [0.92, 0.95, 1.0], r: 0.95, sat: 0.75 }),
    plinth: stone,
    wallMat: lime,
    wallMats: { tall: lime, low: lime, yard: RICH_LOOK ? brickWall : wallTex('g_earth_wall', 2.2, { tint: [0.9, 0.86, 0.82] }), fence: mat('#8A6A48', { r: 0.9 }) },
    // 富户：院墙加高到 1.9 米，正房高墙 3.3 米；台基和台阶用汉白玉。
    wallHeights: RICH_LOOK ? { yard: 1.9, tall: 3.3 } : undefined,
    plinthMat: RICH_LOOK ? (fy => (fy > 0 ? solidTex('g_white_marble', 1.0, { r: 0.6 }) : stone)) : undefined,
    stepMat: RICH_LOOK ? solidTex('g_white_marble', 1.0, { r: 0.6 }) : undefined,
    capMat: solidTex('g_roof_tile', 1.2, { r: 0.7 }),
    floors, builders, decorateWall, decorateDoor, decorateGround, glows,
    sky: { day: '#CFE3EA', dusk: '#F0C49A', night: '#18202E' },
    spawn: { x: (C0.x0 + C0.x1) / 2 - 2, z: (C0.z0 + C0.z1) / 2 + 2 },
    view: { x: 29.5, z: 15.5 },
    acts: RICH ? {
      night: '睡觉', meal: '吃饭', bath: '泡在浴桶里，洗得正舒坦', bath_barrel: '泡在浴桶里，洗得正舒坦',
      canopy_bed: '在床上歪一会儿', child_bed: '在小床上打滚', eight_table: '吃饭', taishi_chair: '坐着喝茶',
      long_altar: '给祖宗上炷香', study_desk: '读书写字', dresser: '对着镜子梳头', embroidery_stand: '绣花',
      chess_table: '下棋', fish_vat: '看鱼、撒点鱼食', stone_table_set: '坐石凳上喝茶聊天', birdcage: '逗鸟、添点小米',
      cat_play: '逗猫玩', dog_walk: '遛狗', garden_walk: '在花园里转转', taiji: '打一套拳', feed_horse: '给马添草料',
      grape_trellis: '在葡萄架底下乘凉', stone_bench: '坐石凳上歇会儿', threshold: '坐门槛上晒太阳', stove: '下厨做点心', coop: '看看鸡',
      pavilion: '在亭子里坐着看花',
      goto: {
        night: '回屋睡觉', meal: '去堂屋吃饭',
        canopy_bed: '回屋歇着', child_bed: '回屋', taishi_chair: '找把椅子坐坐', long_altar: '去堂屋上香', study_desk: '去书房',
        dresser: '回屋梳妆', embroidery_stand: '去绣花', chess_table: '找人下棋', fish_vat: '去看鱼', stone_table_set: '去花园坐坐',
        birdcage: '去看鸟', cat_play: '去找猫', dog_walk: '牵狗溜溜', garden_walk: '去花园', taiji: '去偏院打拳', feed_horse: '去马厩',
        grape_trellis: '去葡萄架底下', stone_bench: '去石凳那儿', threshold: '去门口坐坐', stove: '去厨房', coop: '去后院',
        pavilion: '去亭子里坐坐', bath: '回屋洗澡',
      },
    } : {
      night: '睡觉', meal: '吃饭', cook: '烧火做饭',
      kang: '在炕上歪着', dining_table: '吃饭', stool: '坐小板凳上歇脚', desk: '趴桌上写字', stove: '烧火做饭', altar: '给祖宗上炷香',
      woodpile: '劈柴', millstone: '推磨', grape_trellis: '在葡萄架底下乘凉', clothesline: '晾衣裳', well_head: '打水',
      threshold: '坐门槛上晒太阳', stone_bench: '坐石凳上歇会儿', coop: '喂鸡', grain_heap: '翻晒谷子',
      vat: '往缸里舀水', keepsake_chest: '翻翻旧物匣子', bath: '坐进澡盆里搓个热水澡', bath_tub: '坐进澡盆里搓个热水澡',
      // 头顶上「走去……」那句
      goto: {
        night: '回屋睡觉', meal: '回屋吃饭', cook: '去灶间做饭',
        kang: '回屋歇着', stool: '去饭桌那儿', desk: '去写字', stove: '去灶间', altar: '去上香', woodpile: '去柴房劈柴',
        millstone: '去推磨', grape_trellis: '去葡萄架底下', clothesline: '去晾衣裳', well_head: '去井台打水',
        threshold: '去门口坐坐', stone_bench: '去石凳那儿', coop: '去喂鸡', grain_heap: '去晒谷子', vat: '去舀水', keepsake_chest: '去翻旧物', bath: '去灶间洗澡',
      },
    },
    life: RICH ? {
      // 富户：一人一屋，饭在堂屋八仙桌上吃，做饭有厨子（不在这五口人里），夫人偶尔去厨房做点心。
      // 权重按「每个空位」算，太师椅有 11 把、鱼缸边 6 个位置、棋桌和石桌各 4 个，单个位置的权重给得低一些。
      likes: {
        father: { study_desk: 15, feed_horse: 15, dog_walk: 10, taishi_chair: 1.4, chess_table: 3, garden_walk: 4, fish_vat: 0.8, long_altar: 5 },
        mother: { embroidery_stand: 30, dresser: 7.5, garden_walk: 7.5, fish_vat: 1.3, cat_play: 10, stove: 7, taishi_chair: 0.5, stone_table_set: 2.5, pavilion: 4 },
        grandpa: { birdcage: 20, chess_table: 3.7, taishi_chair: 1.4, taiji: 15, stone_table_set: 2.5, grape_trellis: 3.3, study_desk: 5, long_altar: 5, pavilion: 3 },
        grandma: { long_altar: 20, fish_vat: 2.5, garden_walk: 7.5, stone_table_set: 2.5, dresser: 5, cat_play: 15, grape_trellis: 3.3, taishi_chair: 0.45, pavilion: 5 },
        child: { study_desk: 15, chess_table: 5, dog_walk: 15, cat_play: 15, fish_vat: 1.7, garden_walk: 2.5, birdcage: 5, pavilion: 2 },
      },
      // 老太爷、老夫人睡正房的架子床，老爷、夫人睡西屋的架子床，小少爷睡厢房的小床。
      bed: id => {
        const bed = room => spotsOf('canopy_bed').filter(s => s.station.room === room);
        return { grandpa: bed('bedroom')[0], grandma: bed('bedroom')[1], father: bed('west_room')[0], mother: bed('west_room')[1], child: spotsOf('child_bed')[0] }[id];
      },
      // 八仙桌：北边两把太师椅是上座，老太爷坐东边那把（面朝南时的左手），老夫人坐西边；老爷坐东头，夫人坐西头，小少爷坐南边绣墩。
      // 座位顺序：北西、北东、西、东、南；人的顺序：老爷、夫人、老太爷、老夫人、小少爷。
      seat: i => spotsOf('eight_table')[[3, 2, 1, 0, 4][i] ?? i],
      cook: {},
      // 洗澡：睡前在自己屋里的净房泡一会儿，同屋两人错开。[几点开始（分钟）, 洗多久]
      bath: id => {
        const tub = room => spotsOf('bath_barrel').find(s => s.station.room === room);
        const at = { child: ['side', 19 * 60 + 40], grandpa: ['bedroom', 20 * 60], grandma: ['bedroom', 20 * 60 + 30], father: ['west_room', 20 * 60 + 10], mother: ['west_room', 20 * 60 + 40] }[id];
        return at && { spot: tub(at[0]), when: [at[1], 25] };
      },
    } : {
      // 权重按「每个空位」算：有两个位置的家具（柴垛、井、晾衣绳）被挑中的机会是一个位置的两倍。
      likes: {
        father: { woodpile: 3, millstone: 2, well_head: 1.5, stone_bench: 1, threshold: 1, coop: 0.5 },
        mother: { clothesline: 1.5, millstone: 2, well_head: 1, coop: 2, vat: 1.5, grape_trellis: 0.8 },
        grandpa: { threshold: 2.5, stone_bench: 2, grape_trellis: 1.5, altar: 1, woodpile: 0.6 },
        grandma: { grape_trellis: 1.5, altar: 1.5, coop: 1.5, millstone: 1.5, keepsake_chest: 1.5, stone_bench: 1 },
        child: { coop: 2.5, desk: 2.5, grape_trellis: 1, threshold: 1, well_head: 0.6, millstone: 0.8 },
      },
      // 炕头（东头，挨着灶口）暖和，给老两口；孩子睡中间。
      bed: (id, i) => spotsOf('kang')[['father', 'mother', 'child', 'grandma', 'grandpa'].indexOf(id)] ?? spotsOf('kang')[i],
      // 老两口坐北边长凳（上座，脸朝南），爹娘坐南边，孩子坐桌头矮凳。人的顺序：爹、娘、爷、奶、孩子。
      seat: i => [...spotsOf('dining_table'), ...spotsOf('stool')][[2, 3, 0, 1, 4][i] ?? i],
      cook: { mother: 'stove' },
      // 洗澡：晚饭后灶上烧一锅热水，灶间就一只澡盆，一家人轮流洗：孩子先洗，再是老两口，娘、爹最后。
      bath: id => {
        const t = { child: 19 * 60 + 30, grandma: 19 * 60 + 55, grandpa: 20 * 60 + 20, mother: 20 * 60 + 45, father: 21 * 60 + 10 }[id];
        return t != null && { spot: spotsOf('bath_tub')[0], when: [t, 20] };
      },
    },
    people: [
      { id: 'father', name: RICH ? '老爷 程怀瑾' : '程大柱', body: 'father', look: { skin: '#E4B48C', hair: '#1E1814', top: '#3F5F8A', trim: '#2F4466', bottom: '#2F3A4A', shoe: '#1E1A18', hairStyle: 'short' } },
      { id: 'mother', name: RICH ? '夫人 柳晚晴' : '柳晚晴', body: 'mother', look: { skin: '#F2CBA8', hair: '#1E1814', top: '#7A9A6A', trim: '#E8DCC0', bottom: '#3F4A5A', shoe: '#2E2626', hairStyle: 'updo' } },
      { id: 'grandpa', name: RICH ? '老太爷 程敬斋' : '程老栓', body: 'grandpa', look: { skin: '#D9A880', hair: '#CFCAC2', top: '#6E5A48', trim: '#4A3A2E', bottom: '#3E3630', shoe: '#1E1A18', hairStyle: 'bald', beard: true } },
      { id: 'grandma', name: RICH ? '老夫人 苏素纨' : '苏素纨', body: 'grandma', look: { skin: '#EDC4A2', hair: '#D8D4CE', top: '#5A6A80', trim: '#3E4A5A', bottom: '#3E3A3A', shoe: '#2E2626', hairStyle: 'band' } },
      { id: 'child', name: RICH ? '小少爷 程知远' : '程小满', body: 'child', look: { skin: '#F6D2B4', hair: '#1E1814', top: '#E0B04A', trim: '#C2463E', bottom: '#C2463E', shoe: '#2E2626', hairStyle: 'knots' } },
    ],
  };
}

