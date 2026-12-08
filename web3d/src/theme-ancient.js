// 古代大宅: vermilion columns, dark lacquered rosewood, grey square bricks, lattice windows,
// palace lanterns, a lotus pond with koi and a pavilion.
import * as THREE from 'three/webgpu';
import { box, cyl, ball, torus, mat, tiles, planks, water } from './kit.js';
import { lamp } from './house.js';
import { model } from './models.js';
import { floorTex, wallTex, solidTex, blendGround } from './textures.js';

const C = {
  red: '#A8322D', redDk: '#7E2420', lacq: '#4A2618', rose: '#6B3420', huali: '#B9783F', gold: '#D4A64A',
  plaster: '#EFE6D6', brick: '#8C9194', tile: '#4A4F55', jade: '#5E8C7A', celadon: '#9DC3B0',
  porcelain: '#F4F1EA', blue: '#2F4F8F', silkRed: '#C2463E', silkGold: '#E3B55A', bamboo: '#C9B26A',
  stone: '#CFCBC2', pine: '#3F6B4A', pineDk: '#2E5238', blossom: '#F2B8C6',
};

export function ancient() {
  const glowMat = new THREE.MeshStandardNodeMaterial({ color: '#E85A3C', roughness: 0.6 });
  glowMat.emissive = new THREE.Color('#FF7A3A'); glowMat.emissiveIntensity = 0;
  const paperGlow = new THREE.MeshStandardNodeMaterial({ color: '#F6E7C4', roughness: 0.7 });
  paperGlow.emissive = new THREE.Color('#FFC77A'); paperGlow.emissiveIntensity = 0;
  const glows = [glowMat, paperGlow];
  const L = (g, ctx, x, y, z, p = 5, r = 7) => lamp(ctx, g, x, y, z, '#FFB070', p, r);

  // A red palace lantern hanging from y (its top).
  function lantern(g, x, y, z, s = 1) {
    cyl(g, 0.006, 0.25 * s, x, y - 0.25 * s, z, C.lacq);
    cyl(g, 0.1 * s, 0.05 * s, x, y - 0.3 * s, z, C.gold);
    ball(g, 0.2 * s, x, y - 0.5 * s, z, glowMat, { s: [1, 1.15, 1] });
    cyl(g, 0.1 * s, 0.05 * s, x, y - 0.75 * s, z, C.gold);
    for (const a of [0, 1, 2, 3]) cyl(g, 0.004, 0.18 * s, x + Math.cos(a * 1.57) * 0.05 * s, y - 0.95 * s, z + Math.sin(a * 1.57) * 0.05 * s, C.silkGold);
  }
  // A standing palace lamp on a carved pole.
  function standLamp(g, ctx, x, z) {
    box(g, 0.3, 0.06, 0.3, x, 0, z, C.lacq, { round: 0.02 });
    cyl(g, 0.025, 1.4, x, 0.06, z, C.lacq);
    box(g, 0.3, 0.4, 0.3, x, 1.45, z, paperGlow, { round: 0.02 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, 0.015, 0.44, x + sx * 0.15, 1.43, z + sz * 0.15, C.lacq);
    box(g, 0.36, 0.05, 0.36, x, 1.86, z, C.lacq, { round: 0.02 });
    L(g, ctx, x, 1.6, z, 3, 4);
  }
  // A lattice panel w x h facing local +z at (x, y, z): a frame with a grid of thin bars.
  function lattice(g, w, h, x, y, z, frame = C.lacq, n = 6, ry = 0) {
    const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = ry;
    box(p, w, 0.05, 0.05, 0, 0, 0, frame, { round: 0 }); box(p, w, 0.05, 0.05, 0, h - 0.05, 0, frame, { round: 0 });
    box(p, 0.05, h, 0.05, -w / 2, 0, 0, frame, { round: 0 }); box(p, 0.05, h, 0.05, w / 2, 0, 0, frame, { round: 0 });
    for (let k = 1; k < n; k++) box(p, 0.018, h, 0.025, -w / 2 + (k * w) / n, 0, 0, frame, { round: 0 });
    const m = Math.round(n * h / w);
    for (let k = 1; k < m; k++) box(p, w, 0.018, 0.025, 0, (k * h) / m, 0, frame, { round: 0 });
    g.add(p);
    return p;
  }
  function blueVase(g, x, y, z, s = 1) {
    cyl(g, 0.08 * s, 0.05 * s, x, y, z, C.porcelain, { rt: 0.1 * s });
    ball(g, 0.12 * s, x, y + 0.15 * s, z, C.porcelain, { s: [1, 1.1, 1] });
    torus(g, 0.12 * s, 0.012 * s, x, y + 0.15 * s, z, C.blue);
    cyl(g, 0.04 * s, 0.14 * s, x, y + 0.26 * s, z, C.porcelain, { rt: 0.06 * s });
  }

  const builders = {
    sofa(g, st, ctx) {        // 罗汉床 (Poly Haven, CC0), a little kang table with tea on it
      const { w, d } = st;
      model(g, 'chinese_sofa', { s: 1.2 });
      for (const x of [-0.85, 0.85]) box(g, 0.7, 0.08, 0.55, x, 0.5, 0.05, C.silkRed, { round: 0.04 });
      box(g, 0.6, 0.16, 0.45, 0, 0.5, -0.05, C.lacq, { round: 0.02 });  // kang table
      cyl(g, 0.06, 0.06, -0.1, 0.66, -0.05, C.porcelain, { rt: 0.07 });
      for (const dx of [0.08, 0.2]) cyl(g, 0.03, 0.04, dx, 0.66, 0.02, C.porcelain, { rb: 0.02 });
      // a patterned rug
      box(g, 3.0, 0.015, 2.4, 0, 0, 1.6, '#8E2F2A', { round: 0.005 });
      box(g, 2.6, 0.017, 2.0, 0, 0, 1.6, '#C9A35C', { round: 0.005 });
      box(g, 1.2, 0.019, 1.0, 0, 0, 1.6, '#8E2F2A', { round: 0.005 });
      standLamp(g, ctx, w / 2 + 0.35, -0.2);
    },
    teatable(g, st) {         // a square tea table (Poly Haven, CC0) with an incense burner
      model(g, 'chinese_tea_table', { s: 0.95 });
      cyl(g, 0.1, 0.1, -0.2, 0.48, 0, '#8C6A3A', { m: 0.6, r: 0.3, rt: 0.12 });
      for (const a of [0, 2.1, 4.2]) cyl(g, 0.012, 0.05, -0.2 + Math.cos(a) * 0.08, 0.44, Math.sin(a) * 0.08, '#8C6A3A');
      model(g, 'antique_ceramic_vase_01', { x: 0.22, y: 0.475, s: 0.6 });
    },
    tv(g, st, ctx) {          // painted screens and a long altar table before them (Poly Haven, CC0)
      for (const x of [-0.66, 0.66]) model(g, 'chinese_screen_panels', { x, z: -0.05, s: 1.05 });
      model(g, 'chinese_console_table', { z: 0.35, s: 1.2 });
      for (const x of [-0.6, 0.6]) model(g, 'antique_ceramic_vase_01', { x, y: 0.79, z: 0.35, s: 0.9 });
      cyl(g, 0.12, 0.25, 0, 0.79, 0.35, C.jade, { rt: 0.08 });
      ball(g, 0.1, 0, 1.09, 0.35, '#E8F0D8');
    },
    armchair(g, st) {         // 官帽椅 (Poly Haven, CC0), and an orchid on a tall stand
      model(g, 'chinese_armchair', { s: 0.72 });
      box(g, 0.3, 0.9, 0.3, 0.65, 0, 0.0, C.lacq, { round: 0.02 });
      cyl(g, 0.1, 0.12, 0.65, 0.9, 0, C.porcelain, { rb: 0.07 });
      for (let k = 0; k < 5; k++) box(g, 0.02, 0.3, 0.06, 0.65 + (k - 2) * 0.03, 1.0, 0, C.jade, { round: 0.01, rz: (k - 2) * 0.35 });
    },
    shelf(g, st) {            // 书格: an open bookcase over a cupboard (Poly Haven, CC0), a vase beside it
      model(g, 'chinese_cabinet', { s: 0.78 });
      model(g, 'antique_ceramic_vase_01', { x: 0.75, z: 0.1, s: 1.4 });
    },
    dining(g, st, ctx) {      // a long carved table, drum stools, dishes, two lanterns above
      box(g, st.w, 0.08, st.d, 0, 0.74, 0, C.rose, { round: 0.02 });
      box(g, st.w - 0.1, 0.1, st.d - 0.1, 0, 0.64, 0, C.lacq, { round: 0.01 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.08, 0.64, 0.08, sx * (st.w / 2 - 0.08), 0, sz * (st.d / 2 - 0.08), C.lacq, { round: 0.01 });
      for (const sp of st.spots) {      // 绣墩: drum stools
        const [x, z] = sp.p;
        cyl(g, 0.2, 0.44, x, 0, z, C.huali, { rt: 0.17, rb: 0.17 });
        torus(g, 0.19, 0.02, x, 0.22, z, C.gold);
        cyl(g, 0.18, 0.04, x, 0.42, z, C.silkRed);
      }
      for (const [x, z, c] of [[-0.6, 0, '#D9A050'], [0, 0, '#6E9A4A'], [0.6, 0, '#C2463E'], [-0.3, 0.25, '#E8D9B0'], [0.3, -0.25, '#9A5A3A']]) {
        cyl(g, 0.15, 0.04, x, 0.82, z, C.porcelain, { rb: 0.09 });
        ball(g, 0.09, x, 0.86, z, c, { s: [1, 0.45, 1] });
      }
      for (const sp of st.spots) { const [x, z] = sp.p; cyl(g, 0.06, 0.03, x * 0.85, 0.82, z * 0.6, C.porcelain, { rb: 0.04 }); box(g, 0.01, 0.01, 0.22, x * 0.85 + 0.1, 0.83, z * 0.6, C.lacq, { round: 0 }); }
      for (const x of [-0.6, 0.6]) lantern(g, x, 2.6, 0, 0.9);
      L(g, ctx, 0, 1.6, 0, 7);
    },
    counter(g, st, ctx) {     // 灶台: a plastered brick stove, two woks, the fire mouths, a chimney
      box(g, st.w, 0.8, st.d, 0, 0, 0, '#D8CBB4', { round: 0.04 });
      box(g, st.w + 0.04, 0.06, st.d + 0.04, 0, 0.8, 0, '#8F8578', { round: 0.02 });
      for (const x of [-1.2, 0.6]) {
        torus(g, 0.3, 0.035, x, 0.88, 0, '#2E2C2C');
        ball(g, 0.29, x, 0.86, 0, mat('#3A3636', { r: 0.4, m: 0.4 }), { s: [1, 0.25, 1] });
        box(g, 0.3, 0.24, 0.03, x, 0.12, st.d / 2, '#2A2220', { round: 0.03 });
        box(g, 0.22, 0.14, 0.02, x, 0.15, st.d / 2 + 0.01, glowMat, { round: 0.03 });
      }
      for (let k = 0; k < 3; k++) cyl(g, 0.26 - k * 0.01, 0.12, 0.6, 0.9 + k * 0.12, 0, C.bamboo);  // steamers
      ball(g, 0.25, 0.6, 1.26, 0, C.bamboo, { s: [1, 0.3, 1] });
      box(g, 0.5, 2.2, 0.4, 1.9, 0, -0.1, '#D8CBB4', { round: 0.04 });   // chimney
      box(g, 0.6, 0.1, 0.5, 1.9, 2.2, -0.1, '#8F8578', { round: 0.02 });
      // a shelf of jars above
      box(g, 2.0, 0.05, 0.3, -0.6, 1.6, -st.d / 2 + 0.15, C.huali, { round: 0.01 });
      for (let k = 0; k < 5; k++) { cyl(g, 0.09, 0.2, -1.4 + k * 0.38, 1.65, -st.d / 2 + 0.15, ['#7A4A2E', '#3E3A36', '#A8603A'][k % 3], { rt: 0.06 }); }
      // garlic and chillies hanging
      for (let k = 0; k < 6; k++) ball(g, 0.03, 1.4, 1.5 - k * 0.07, -st.d / 2 + 0.05, '#C2302A', { s: [1, 1.8, 1] });
      L(g, ctx, -0.3, 0.6, 0.6, 3, 5);
    },
    island(g, st, ctx) {      // a work table: dough, a cleaver, cabbages, a basket of eggs
      box(g, st.w, 0.08, st.d, 0, 0.8, 0, C.huali, { round: 0.02 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.08, 0.8, 0.08, sx * (st.w / 2 - 0.08), 0, sz * (st.d / 2 - 0.08), C.rose, { round: 0.01 });
      box(g, st.w - 0.2, 0.04, st.d - 0.2, 0, 0.18, 0, C.rose, { round: 0.01 });
      box(g, 0.6, 0.05, 0.4, -0.3, 0.88, 0, '#C99A62', { round: 0.02 });
      ball(g, 0.12, -0.3, 0.97, 0, '#F4EAD8', { s: [1.2, 0.5, 1] });
      for (const [x, z] of [[0.5, 0.15], [0.7, -0.15]]) ball(g, 0.12, x, 0.98, z, '#9CC26A');
      cyl(g, 0.17, 0.12, 0.2, 0.88, -0.2, C.bamboo, { rb: 0.12 });
      for (let k = 0; k < 5; k++) ball(g, 0.04, 0.2 + (k % 3 - 1) * 0.06, 1.0, -0.2 + (k > 2 ? 0.05 : -0.03), '#F2E6CC', { s: [1, 1.25, 1] });
      for (const x of [-0.7, 0.7]) lantern(g, x, 2.6, 0, 0.8);
      L(g, ctx, 0, 1.6, 0, 5);
    },
    fridge(g, st) {           // 水缸: a big glazed water vat with a gourd ladle
      cyl(g, 0.38, 0.75, 0, 0, 0, '#5C3A26', { rt: 0.42, rb: 0.3 });
      torus(g, 0.42, 0.03, 0, 0.75, 0, '#4A2E1E');
      cyl(g, 0.4, 0.02, 0, 0.68, 0, water('#3E6E7E', '#7FAAB4'));
      box(g, 0.45, 0.04, 0.3, 0, 0.77, 0, C.huali, { round: 0.01 });
      ball(g, 0.07, 0.12, 0.86, 0, '#D9B870'); cyl(g, 0.012, 0.3, -0.05, 0.8, 0, '#C9A060', { rz: 1.2 });
    },
    bed(g, st, ctx) {         // 架子床: a canopy bed of lacquered posts, lattice sides, red curtains
      const { w, d } = st;
      box(g, w, 0.45, d, 0, 0, 0, C.rose, { round: 0.02 });
      box(g, w - 0.1, 0.12, d - 0.12, 0, 0.42, 0.02, '#F3E9D6', { round: 0.05 });
      box(g, w - 0.08, 0.1, d * 0.6, 0, 0.5, 0.35, C.silkRed, { round: 0.05 });
      box(g, w - 0.12, 0.06, d * 0.58, 0, 0.6, 0.35, C.silkGold, { round: 0.02, s: 0 });
      for (const x of [-0.42, 0.42]) box(g, 0.6, 0.14, 0.32, x, 0.54, -d / 2 + 0.3, C.silkGold, { round: 0.07 });
      const H = 2.3;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, 0.04, H, sx * (w / 2 - 0.04), 0, sz * (d / 2 - 0.04), C.lacq);
      // the canopy is an open rim of carved beams, so the sleepers show from above
      for (const s of [-1, 1]) {
        box(g, w + 0.1, 0.18, 0.08, 0, H, s * (d / 2 + 0.01), C.lacq, { round: 0.02 });
        box(g, 0.08, 0.18, d + 0.1, s * (w / 2 + 0.01), H, 0, C.lacq, { round: 0.02 });
        box(g, w + 0.16, 0.04, 0.1, 0, H + 0.18, s * (d / 2 + 0.02), C.gold, { round: 0.01 });
        box(g, 0.1, 0.04, d + 0.16, s * (w / 2 + 0.02), H + 0.18, 0, C.gold, { round: 0.01 });
      }
      lattice(g, w - 0.08, 1.4, 0, 0.5, -d / 2 + 0.04, C.lacq, 8);
      for (const s of [-1, 1]) lattice(g, d * 0.45, 1.2, s * (w / 2 - 0.04), 0.5, -d / 4, C.lacq, 4, Math.PI / 2);
      // the curtains, tied back at the front posts
      for (const s of [-1, 1]) box(g, 0.2, 1.6, 0.12, s * (w / 2 - 0.15), 0.6, d / 2 - 0.1, C.silkRed, { round: 0.06 });
      box(g, w, 0.25, 0.05, 0, H - 0.25, d / 2 - 0.04, C.silkRed, { round: 0.02 });
      for (const s of [-1, 1]) { box(g, 0.5, 0.5, 0.45, s * (w / 2 + 0.4), 0, -d / 2 + 0.3, C.lacq, { round: 0.02 }); }
      standLamp(g, ctx, w / 2 + 0.4, -d / 2 + 0.3 + 0.0);
      box(g, w + 0.6, 0.2, 0.4, 0, 0, d / 2 + 0.25, C.rose, { round: 0.02 });   // the bed step
    },
    smallbed(g, st, ctx) {    // a child's daybed with a tiger quilt, a rattle drum and a wooden horse
      const { w, d } = st;
      box(g, w, 0.4, d, 0, 0, 0, C.huali, { round: 0.03 });
      box(g, w - 0.06, 0.1, d - 0.08, 0, 0.4, 0, '#F3E9D6', { round: 0.04 });
      box(g, w, 0.08, d * 0.55, 0, 0.48, 0.3, '#E8963A', { round: 0.03 });
      for (let k = 0; k < 4; k++) box(g, w + 0.01, 0.085, 0.05, 0, 0.48, 0.1 + k * 0.2, '#3A2A1E', { round: 0.01 });
      box(g, 0.45, 0.14, 0.3, 0, 0.5, -d / 2 + 0.22, C.silkRed, { round: 0.05 });
      lattice(g, w, 0.5, 0, 0.4, -d / 2 + 0.02, C.rose, 5);
      // the toy horse
      const hx = w / 2 + 0.4, hz = d / 2 - 0.4;
      box(g, 0.08, 0.06, 0.6, hx, 0, hz, C.rose, { round: 0.03 });
      ball(g, 0.15, hx, 0.35, hz, '#E9D2B0', { s: [1, 0.8, 1.6] });
      ball(g, 0.08, hx, 0.5, hz + 0.22, '#E9D2B0');
      standLamp(g, ctx, w / 2 + 0.35, -d / 2 + 0.3);
    },
    wardrobe(g, st) {         // 顶箱柜: a tall cabinet with a top box and brass face plates
      box(g, st.w, 1.7, st.d, 0, 0, 0, C.rose, { round: 0.01 });
      box(g, st.w, 0.5, st.d, 0, 1.72, 0, C.rose, { round: 0.01 });
      box(g, 0.01, 1.6, 0.02, 0, 0.05, st.d / 2, C.lacq);
      for (const s of [-1, 1]) { box(g, 0.14, 0.3, 0.01, s * 0.1, 0.8, st.d / 2 + 0.005, C.gold, { m: 0.7, r: 0.3, round: 0.01 }); box(g, 0.1, 0.16, 0.01, s * 0.08, 1.85, st.d / 2 + 0.005, C.gold, { m: 0.7, r: 0.3, round: 0.01 }); }
    },
    desk(g, st, ctx) {        // 书案: a painting table with brushes, ink stone, paper, a candle
      box(g, st.w, 0.06, st.d, 0, 0.76, 0, C.huali, { round: 0.01 });
      for (const s of [-1, 1]) box(g, 0.05, 0.12, st.d + 0.02, s * st.w / 2, 0.8, 0, C.huali, { round: 0.02 });   // scrolled ends
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.05, 0.76, 0.05, sx * (st.w / 2 - 0.06), 0, sz * (st.d / 2 - 0.05), C.rose, { round: 0.01 });
      box(g, 0.5, 0.005, 0.35, 0.05, 0.82, 0.05, '#F6F0E2', { round: 0 });
      box(g, 0.14, 0.03, 0.1, -0.35, 0.82, 0.05, '#2A2828', { round: 0.01 });
      for (let k = 0; k < 4; k++) cyl(g, 0.006, 0.25, 0.42 + k * 0.025, 0.82, -0.12, C.bamboo);
      cyl(g, 0.05, 0.1, 0.45, 0.82, -0.12, C.porcelain);
      cyl(g, 0.03, 0.04, -0.4, 0.82, -0.15, C.gold); cyl(g, 0.015, 0.1, -0.4, 0.86, -0.15, '#F6EBD0');
      ball(g, 0.02, -0.4, 0.99, -0.15, paperGlow, { s: [1, 1.6, 1] });
      L(g, ctx, -0.35, 1.1, 0.1, 2, 3);
      const c = new THREE.Group(); c.position.set(0, 0, 0.6);
      cyl(c, 0.2, 0.44, 0, 0, 0, C.huali, { rt: 0.17, rb: 0.17 }); torus(c, 0.19, 0.02, 0, 0.22, 0, C.gold); cyl(c, 0.18, 0.04, 0, 0.42, 0, C.jade);
      g.add(c);
      // a scroll on the wall behind
      box(g, 0.5, 1.0, 0.02, 0, 1.2, -st.d / 2 - 0.05, '#EFE6CE', { round: 0 });
      for (const y of [1.18, 2.2]) cyl(g, 0.015, 0.6, 0, y, -st.d / 2 - 0.04, C.lacq, { rz: Math.PI / 2 });
      ball(g, 0.12, 0.05, 1.7, -st.d / 2 - 0.03, '#4A5A50', { s: [1.3, 0.8, 0.1] });
    },
    tub(g, st) {              // 浴桶: a hooped wooden bathing tub behind a lattice screen
      cyl(g, 0.48, 0.8, 0, 0, 0, '#B9874E', { rt: 0.5, rb: 0.44 });
      for (const y of [0.15, 0.6]) torus(g, 0.47 + y * 0.05, 0.022, 0, y, 0, '#3E3A36');
      cyl(g, 0.46, 0.02, 0, 0.7, 0, water('#9AC6CF', '#D8EEF0'));
      for (let k = 0; k < 7; k++) ball(g, 0.035, Math.cos(k) * 0.3, 0.73, Math.sin(k * 1.7) * 0.3, '#E2475A', { s: [1, 0.3, 1] });  // petals
      box(g, 0.5, 0.4, 0.5, 0, 0, 0.75, C.huali, { round: 0.02 });   // a step stool
      lattice(g, 1.4, 1.6, 0, 0, -0.7, C.lacq, 6);
    },
    basin(g, st, ctx) {       // 盆架: a basin stand with towel rail, a bronze mirror on a stand
      for (const a of [0, 1, 2, 3, 4, 5]) cyl(g, 0.018, 0.7, Math.cos(a * 1.047) * 0.2, 0, Math.sin(a * 1.047) * 0.2 - 0.05, C.rose);
      cyl(g, 0.22, 0.1, 0, 0.7, -0.05, '#B08850', { m: 0.6, r: 0.35, rb: 0.14 });
      cyl(g, 0.02, 1.0, -0.2, 0.7, -0.2, C.rose); cyl(g, 0.02, 1.0, 0.2, 0.7, -0.2, C.rose);
      box(g, 0.5, 0.03, 0.03, 0, 1.6, -0.2, C.rose, { round: 0 });
      box(g, 0.25, 0.4, 0.01, 0.0, 1.2, -0.19, '#F2EEE2', { round: 0 });
      cyl(g, 0.2, 0.02, 0.6, 1.1, -0.15, mat('#C8A060', { m: 0.8, r: 0.25 }), { rx: Math.PI / 2 });
      box(g, 0.08, 1.1, 0.08, 0.6, 0, -0.15, C.rose, { round: 0.01 });
      L(g, ctx, 0, 1.6, 0.2, 2, 3);
    },
    pool(g, st, ctx) {        // 荷花池: a white stone kerb and balustrade, lotus, koi
      const { w, d } = st;
      for (const s of [-1, 1]) {
        box(g, w + 0.5, 0.25, 0.25, 0, -0.05, s * (d / 2 + 0.125), C.stone, { round: 0.04 });
        box(g, 0.25, 0.25, d, s * (w / 2 + 0.125), -0.05, 0, C.stone, { round: 0.04 });
      }
      box(g, w, 0.04, d, 0, -0.06, 0, '#2E4A40', { round: 0 });
      const s = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), water('#2E5E52', '#6FA08A'));
      s.position.set(0, 0.1, 0); g.add(s);
      // the balustrade on the far three sides, a gap on the near side where people feed the fish
      const posts = [];
      for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 7) posts.push([x, d / 2 + 0.2]);
      for (let z = -d / 2; z <= d / 2 + 0.01; z += d / 3) { posts.push([-w / 2 - 0.2, z]); posts.push([w / 2 + 0.2, z]); }
      for (const [x, z] of posts) { box(g, 0.1, 0.6, 0.1, x, 0.2, z, '#E4E0D8', { round: 0.02 }); ball(g, 0.06, x, 0.85, z, '#E4E0D8'); }
      box(g, w + 0.4, 0.06, 0.06, 0, 0.68, d / 2 + 0.2, '#E4E0D8', { round: 0.02 });
      for (const s2 of [-1, 1]) box(g, 0.06, 0.06, d, s2 * (w / 2 + 0.2), 0.68, 0, '#E4E0D8', { round: 0.02 });
      // lotus pads and flowers
      const rnd = mulberry(7);
      for (let k = 0; k < 16; k++) {
        const x = (rnd() - 0.5) * (w - 0.8), z = (rnd() - 0.2) * (d - 0.8) * 0.8;
        cyl(g, 0.18 + rnd() * 0.12, 0.01, x, 0.115, z, k % 2 ? '#5C9A54' : '#4E8A4A');
        if (k % 3 === 0) { ball(g, 0.07, x, 0.17, z, '#F4A6B8', { s: [1, 1.3, 1] }); ball(g, 0.05, x, 0.21, z, '#FBD3DC'); }
        if (k % 5 === 0) cyl(g, 0.01, 0.4, x + 0.1, 0.11, z, '#4E8A4A');
      }
      // koi: little orange-and-white fish circling
      const fish = [];
      for (let k = 0; k < 6; k++) {
        const f = new THREE.Group();
        ball(f, 0.08, 0, 0, 0, k % 2 ? '#F07A2A' : '#F6F2EA', { s: [0.6, 0.4, 1.4] });
        ball(f, 0.04, 0, 0.01, -0.1, '#E8462A', { s: [0.3, 0.6, 1] });
        f.position.y = 0.06; g.add(f);
        fish.push({ f, r: 0.6 + k * 0.35, sp: 0.25 + (k % 3) * 0.1, ph: k * 1.3, cx: (k % 3 - 1) * 1.2 });
      }
      ctx.tick.push(t => { for (const o of fish) { const a = t * o.sp + o.ph; o.f.position.x = o.cx + Math.cos(a) * o.r; o.f.position.z = Math.sin(a) * o.r * 0.5; o.f.rotation.y = -a; } });
    },
    lounger(g, st) {          // 竹躺椅: a bamboo recliner
      for (const sx of [-1, 1]) cyl(g, 0.025, st.d, sx * 0.32, 0.25, 0, C.bamboo, { rx: Math.PI / 2 });
      for (let k = 0; k < 12; k++) cyl(g, 0.018, 0.64, 0, 0.36, -0.75 + k * 0.12, C.bamboo, { rz: Math.PI / 2 });
      box(g, st.w - 0.1, 0.06, 0.6, 0, 0.45, -st.d / 2 + 0.35, C.bamboo, { round: 0.03, rx: -0.5 });
      for (const sz of [-1, 1]) for (const sx of [-1, 1]) cyl(g, 0.025, 0.3, sx * 0.32, 0, sz * 0.8, C.bamboo);
      box(g, 0.3, 0.06, 0.4, 0, 0.38, -st.d / 2 + 0.45, C.silkGold, { round: 0.03 });
    },
  };

  // Tall walls: plaster with vermilion columns, a lattice window between each pair, and a tiled
  // eave along the top. Low walls get a little tiled cap.
  function decorateWall(g, w, r0, r1, h) {
    const along = (t, y, fn) => (w.axis === 'z' ? fn(t, y, w.at) : fn(w.at, y, t));
    const inset = 0.13;
    if (w.tall) {
      const n = Math.max(1, Math.round((r1 - r0) / 3.2));
      for (let k = 0; k <= n; k++) {
        const t = r0 + (k * (r1 - r0)) / n;
        along(t, 0, (x, y, z) => { cyl(g, 0.13, h, x + (w.axis === 'x' ? inset : 0), 0, z + (w.axis === 'z' ? inset : 0), C.red); box(g, 0.34, 0.12, 0.34, x + (w.axis === 'x' ? inset : 0), 0, z + (w.axis === 'z' ? inset : 0), C.stone, { round: 0.03 }); });
        if (k < n) {
          const c = r0 + ((k + 0.5) * (r1 - r0)) / n;
          along(c, 0, (x, y, z) => lattice(g, 1.8, 1.4, x + (w.axis === 'x' ? 0.12 : 0), 0.9, z + (w.axis === 'z' ? 0.12 : 0), C.lacq, 9, w.axis === 'x' ? Math.PI / 2 : 0));
          along(c, 0, (x, y, z) => box(g, w.axis === 'z' ? 2.0 : 0.04, 1.5, w.axis === 'z' ? 0.04 : 2.0, x + (w.axis === 'x' ? 0.1 : 0), 0.85, z + (w.axis === 'z' ? 0.1 : 0), mat('#F6EBD2', { r: 0.9 }), { round: 0 }));
        }
      }
      // A red beam along the top, then the tiled eave leaning out.
      const len = r1 - r0 + 0.4, mid = (r0 + r1) / 2;
      along(mid, 0, (x, y, z) => {
        const [sx, sz] = w.axis === 'z' ? [len, 0.24] : [0.24, len];
        box(g, sx, 0.25, sz, x + (w.axis === 'x' ? inset : 0), h - 0.35, z + (w.axis === 'z' ? inset : 0), C.red, { round: 0.02 });
        box(g, sx, 0.08, sz, x + (w.axis === 'x' ? inset : 0), h - 0.42, z + (w.axis === 'z' ? inset : 0), C.jade, { round: 0.01 });
        const [ex, ez] = w.axis === 'z' ? [len + 0.4, 0.9] : [0.9, len + 0.4];
        box(g, ex, 0.12, ez, x + (w.axis === 'x' ? 0.3 : 0), h + 0.02, z + (w.axis === 'z' ? 0.3 : 0), C.tile, { round: 0.03, [w.axis === 'z' ? 'rx' : 'rz']: w.axis === 'z' ? 0.3 : -0.3 });
        const [rx, rz] = w.axis === 'z' ? [len + 0.4, 0.18] : [0.18, len + 0.4];
        box(g, rx, 0.18, rz, x, h + 0.05, z, '#3C4046', { round: 0.05 });
      });
    } else {
      const len = r1 - r0, mid = (r0 + r1) / 2;
      along(mid, 0, (x, y, z) => { const [sx, sz] = w.axis === 'z' ? [len + 0.1, 0.34] : [0.34, len + 0.1]; box(g, sx, 0.08, sz, x, h + 0.04, z, C.tile, { round: 0.03 }); });
      for (const t of [r0, r1]) along(t, 0, (x, y, z) => cyl(g, 0.1, h + 0.2, x, 0, z, C.red));
    }
  }

  function decorate(g, ctx) {
    // A stone-paved terrace; a pavilion over the recliners; pines, a flowering plum, a rockery;
    // red lanterns on posts along the terrace.
    box(g, 16, 0.06, 2.2, 8, 0, 13.1, tiles('#BFC0BC', '#B2B4B0', '#9A9C98', 0.55, { r: 0.85 }), { round: 0 });
    const px0 = 12.4, px1 = 15.3, pz0 = 15.0, pz1 = 17.4, H = 2.4;
    for (const x of [px0, px1]) for (const z of [pz0, pz1]) { cyl(g, 0.1, H, x, 0, z, C.red); box(g, 0.3, 0.1, 0.3, x, 0, z, C.stone, { round: 0.03 }); }
    for (const z of [pz0, pz1]) box(g, px1 - px0 + 0.2, 0.2, 0.18, (px0 + px1) / 2, H - 0.2, z, C.red, { round: 0.02 });
    for (const x of [px0, px1]) box(g, 0.18, 0.2, pz1 - pz0 + 0.2, x, H - 0.2, (pz0 + pz1) / 2, C.red, { round: 0.02 });
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.3, 4, 1), mat(C.tile, { r: 0.6 }));
    roof.position.set((px0 + px1) / 2, H + 0.6, (pz0 + pz1) / 2); roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, 0.85); roof.castShadow = true; g.add(roof);
    ball(g, 0.14, (px0 + px1) / 2, H + 1.3, (pz0 + pz1) / 2, C.gold);
    lantern(g, (px0 + px1) / 2, H - 0.2, (pz0 + pz1) / 2, 1.0);
    lamp(ctx, g, (px0 + px1) / 2, H - 0.7, (pz0 + pz1) / 2, '#FFB070', 4, 6);
    // pines
    for (const [x, z, s] of [[1.2, 18.6, 1.0], [15.2, 19.0, 0.8]]) {
      cyl(g, 0.12 * s, 2.0 * s, x, 0, z, '#6A4A36', { rz: 0.1 });
      for (const [dx, dy, dz, r] of [[0, 2.0, 0, 0.8], [0.5, 1.6, 0.2, 0.6], [-0.4, 2.4, -0.1, 0.55], [0.2, 2.7, 0.1, 0.45]]) ball(g, r * s, x + dx * s, dy * s, z + dz * s, k(dx) ? C.pine : C.pineDk, { s: [1.3, 0.45, 1.0] });
    }
    // a plum tree in blossom
    cyl(g, 0.08, 1.6, 2.8, 0, 14.6, '#4E3628', { rz: -0.2 });
    for (const [dx, dy, dz] of [[0.2, 1.7, 0], [-0.3, 1.9, 0.2], [0.4, 2.1, -0.2], [0, 2.3, 0.1], [-0.1, 1.5, -0.3]]) ball(g, 0.35, 2.8 + dx, dy, 14.6 + dz, C.blossom);
    // a rockery of lumpy grey stones
    const rnd = mulberry(3);
    for (let i = 0; i < 9; i++) {
      const r = 0.25 + rnd() * 0.35;
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), mat('#9A9890', { r: 0.95 }));
      m.position.set(0.9 + rnd() * 1.2, r * 0.7 + (i > 5 ? 0.5 : 0), 15.6 + rnd() * 1.4); m.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); m.scale.y = 1.3; m.castShadow = m.receiveShadow = true; g.add(m);
    }
    // lantern posts
    for (const x of [4, 7, 10]) {
      box(g, 0.14, 1.5, 0.14, x, 0, 14.4, C.lacq, { round: 0.02 });
      box(g, 0.5, 0.06, 0.08, x + 0.2, 1.5, 14.4, C.lacq, { round: 0.02 });
      lantern(g, x + 0.4, 1.5, 14.4, 0.6);
      lamp(ctx, g, x + 0.4, 1.1, 14.6, '#FFB070', 1.5, 3.5);
    }
  }
  const k = dx => dx > 0;

  return {
    id: 'ancient', name: '古代大宅',
    groundMat: floorTex('g_grass', 3.0, { tint: [0.92, 0.95, 1.0], r: 0.95, sat: 0.75 }),
    plinth: wallTex('g_stone_slab', 2.0),
    wallMat: wallTex('g_lime_wall', 2.5),
    capMat: solidTex('g_roof_tile', 1.2, { r: 0.7 }),
    floors: {
      living: floorTex('g_brick_floor', 1.6, { r: 0.75 }), dining: floorTex('g_brick_floor', 1.6, { r: 0.75 }),
      kitchen: floorTex('g_kitchen_floor', 2.0, { r: 0.9 }),
      master: floorTex('g_elm_floor', 1.8, { r: 0.55 }), elders: floorTex('g_elm_floor', 1.8, { r: 0.55 }),
      child: floorTex('g_elm_floor', 1.8, { tint: [1.12, 1.08, 1.04], r: 0.55 }), bath: floorTex('g_kitchen_floor', 2.0, { tint: [1.05, 1.05, 1.05], r: 0.8 }),
      garden: blendGround('g_rammed_earth', 2.5, 'g_grass', 3.0, { cover: 0.45, scale: 0.22, sat: 0.75, tint: [0.92, 0.95, 1.0] }),
    },
    builders, decorateWall, decorate, glows,
    sky: { day: '#D8E4E0', dusk: '#F0C49A', night: '#18202E' },
    poolPose: 'feed',
    acts: {
      sofa: '在罗汉床上品茶', armchair: '坐在圈椅上看账本', dining: '用膳', counter: '生火做饭', island: '揉面蒸馒头',
      bed: '安寝', smallbed: '睡觉', desk: '描红习字', tub: '沐浴', basin: '梳洗', pool: '在池边喂锦鲤', lounger: '在亭子里乘凉',
    },
    people: [
      { id: 'father', name: '老爷', body: 'father', look: { skin: '#F0C6A0', hair: '#1E1814', top: '#2F4F6F', trim: '#D4A64A', bottom: '#2F4F6F', shoe: '#1E1A18', hairStyle: 'guan', robe: '#2F4F6F' } },
      { id: 'mother', name: '夫人', body: 'mother', look: { skin: '#F6D2B4', hair: '#1E1814', top: '#D97A8A', trim: '#F2D7A0', bottom: '#F2E4D2', shoe: '#C2463E', hairStyle: 'updo', robe: '#B8D4C8' } },
      { id: 'grandpa', name: '老太爷', body: 'grandpa', look: { skin: '#E8BE9A', hair: '#E4E1DC', top: '#6B3A28', trim: '#D4A64A', bottom: '#6B3A28', shoe: '#1E1A18', hairStyle: 'cap', robe: '#6B3A28', beard: true } },
      { id: 'grandma', name: '老夫人', body: 'grandma', look: { skin: '#EFC6A5', hair: '#D8D4CE', top: '#5A3E70', trim: '#E3B55A', bottom: '#5A3E70', shoe: '#2E2626', hairStyle: 'band', robe: '#5A3E70' } },
      { id: 'child', name: '小少爷', body: 'child', look: { skin: '#F8D6BA', hair: '#1E1814', top: '#C2463E', trim: '#F2D7A0', bottom: '#E8D4A8', shoe: '#2E2626', hairStyle: 'knots' } },
    ],
  };
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
