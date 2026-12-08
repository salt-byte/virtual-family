// 现代别墅: white walls, oak floors, marble kitchen, black steel, floor-to-ceiling glass,
// a pool on the terrace.
import * as THREE from 'three/webgpu';
import { box, cyl, ball, torus, mat, tiles, planks, water } from './kit.js';
import { lamp } from './house.js';
import { floorTex, wallTex } from './textures.js';
import { model } from './models.js';

const C = {
  oak: '#D9B48A', oakDk: '#A9784E', walnut: '#7A5238', white: '#F6F3EE', bone: '#ECE6DC',
  black: '#2A2A2E', steel: '#9AA0A6', marble: '#F2F0EC', sage: '#9DB08A', sand: '#D8C7AA',
  navy: '#2F3E5C', rust: '#C8714A', mustard: '#E0B04A', leaf: '#5E8C4E', leafDk: '#3F6B3A',
};
const glass = () => mat('#BFE3F2', { r: 0.05, opacity: 0.28 });

export function modern() {
  const glowMat = new THREE.MeshStandardNodeMaterial({ color: '#FFF3D6', roughness: 0.5 });
  glowMat.emissive = new THREE.Color('#FFD9A0'); glowMat.emissiveIntensity = 0;
  const glows = [glowMat];
  const L = (g, ctx, x, y, z, p = 5, r = 7) => lamp(ctx, g, x, y, z, '#FFD7A0', p, r);

  const builders = {
    sofa(g, st, ctx) {        // a low L-less three-seater in sage linen, walnut legs
      const { w, d } = st;
      box(g, w, 0.2, d, 0, 0.12, 0, C.sage, { round: 0.08 });
      for (const s of [-1, 1]) box(g, 0.18, 0.5, d, s * (w / 2 - 0.09), 0.12, 0, C.sage, { round: 0.08 });
      box(g, w, 0.48, 0.22, 0, 0.3, -d / 2 + 0.11, C.sage, { round: 0.1 });
      for (const x of [-0.9, 0, 0.9]) box(g, 0.88, 0.14, d - 0.3, x, 0.32, 0.1, '#A9BB96', { round: 0.07 });
      for (const [x, c] of [[-1.05, C.mustard], [1.05, C.rust]]) box(g, 0.4, 0.36, 0.14, x, 0.46, -d / 2 + 0.3, c, { round: 0.07, rx: -0.25 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, 0.025, 0.12, sx * (w / 2 - 0.1), 0, sz * (d / 2 - 0.1), C.walnut);
      // the rug in front
      box(g, 3.2, 0.015, 2.4, 0, 0, 1.6, '#E8DCC8', { round: 0.005 });
      box(g, 2.9, 0.017, 2.1, 0, 0, 1.6, '#D7C4A6', { round: 0.005 });
      // an arc floor lamp behind the arm
      cyl(g, 0.16, 0.04, w / 2 + 0.25, 0, -0.2, C.black);
      cyl(g, 0.015, 1.9, w / 2 + 0.25, 0.04, -0.2, C.black);
      const shade = ball(g, 0.2, w / 2 - 0.1, 1.85, 0.35, glowMat, { s: [1, 0.6, 1] });
      L(g, ctx, w / 2 - 0.1, 1.7, 0.35, 5);
    },
    teatable(g, st) {         // a round-cornered walnut coffee table with books and a bowl
      box(g, st.w, 0.06, st.d, 0, 0.32, 0, C.walnut, { round: 0.03 });
      box(g, st.w - 0.2, 0.03, st.d - 0.2, 0, 0.12, 0, C.oakDk, { round: 0.01 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, 0.025, 0.32, sx * (st.w / 2 - 0.08), 0, sz * (st.d / 2 - 0.08), C.black);
      box(g, 0.32, 0.05, 0.24, -0.3, 0.38, 0.05, C.rust); box(g, 0.28, 0.04, 0.2, -0.3, 0.43, 0.05, C.white);
      cyl(g, 0.12, 0.06, 0.3, 0.38, 0, C.white, { rb: 0.07 });
      for (const [dx, c] of [[-0.04, '#F2A23A'], [0.04, '#E35A3A'], [0, '#9BC34A']]) ball(g, 0.04, 0.3 + dx, 0.46, dx, c);
    },
    tv(g, st) {               // a slatted walnut media cabinet (Poly Haven, CC0), the screen on it
      model(g, 'modern_wooden_cabinet', { s: 0.9 });
      box(g, 0.5, 0.03, 0.22, 0, 0.61, -0.05, C.black, { round: 0.01 });
      box(g, 0.06, 0.08, 0.06, 0, 0.64, -0.05, C.black, { round: 0 });
      box(g, 1.7, 0.95, 0.05, 0, 0.7, -0.05, C.black, { round: 0.02 });
      box(g, 1.62, 0.87, 0.01, 0, 0.74, -0.02, mat('#1D2A3A', { r: 0.15 }), { round: 0.005 });
      model(g, 'potted_plant_04', { x: 0.95, y: 0.61, z: 0.05, s: 1.3 });
    },
    armchair(g, st) {         // a mid-century leather lounge chair (Poly Haven, CC0) and a little side table
      model(g, 'mid_century_lounge_chair', { s: 0.82 });
      cyl(g, 0.18, 0.5, 0.7, 0, 0.2, C.white, { rt: 0.2 });
    },
    shelf(g, st) {            // cube shelving (Poly Haven, CC0) with a plant beside it
      model(g, 'wooden_display_shelves_01', { ry: -Math.PI / 2, s: 1.25 });
      model(g, 'potted_plant_01', { x: st.w / 2 + 0.25, z: 0.1, s: 1.0 });
    },
    dining(g, st, ctx) {      // a long oak table on two black trestles, six chairs, a pendant above
      box(g, st.w, 0.06, st.d, 0, 0.72, 0, C.oak, { round: 0.03 });
      for (const s of [-1, 1]) box(g, 0.08, 0.72, st.d - 0.2, s * (st.w / 2 - 0.25), 0, 0, C.black, { round: 0.01 });
      for (const sp of st.spots) {
        const c = new THREE.Group();
        c.position.set(sp.p[0], 0, sp.p[1] + (sp.f ? 0.05 : -0.05) * 0); c.rotation.y = sp.f;
        box(c, 0.46, 0.06, 0.44, 0, 0.42, -0.05, C.walnut, { round: 0.03 });
        box(c, 0.46, 0.4, 0.05, 0, 0.48, -0.26, C.walnut, { round: 0.02 });
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(c, 0.018, 0.42, sx * 0.19, 0, -0.05 + sz * 0.18, C.black);
        g.add(c);
      }
      for (const x of [-0.5, 0.5]) { cyl(g, 0.03, 0.2, x, 0.78, 0, C.white, { rt: 0.12, rb: 0.08 }); }
      cyl(g, 0.22, 0.05, 0, 0.78, 0.0, C.sand, { rb: 0.12 });
      for (const [dx, c] of [[-0.06, '#F2A23A'], [0.07, '#E35A3A'], [0, '#9BC34A']]) ball(g, 0.05, dx, 0.86, dx * 0.5, c);
      // three pendants
      for (const x of [-0.65, 0, 0.65]) {
        cyl(g, 0.006, 0.9, x, 1.75, 0, C.black);
        cyl(g, 0.16, 0.2, x, 1.55, 0, C.black, { rt: 0.04 });
        ball(g, 0.07, x, 1.56, 0, glowMat);
      }
      L(g, ctx, 0, 1.4, 0, 7);
    },
    counter(g, st, ctx) {     // white handle-less cabinets, a marble top, a black tall unit
      box(g, st.w, 0.86, st.d, 0, 0, 0, C.white, { round: 0.02 });
      box(g, st.w + 0.04, 0.05, st.d + 0.04, 0, 0.86, 0, C.marble, { r: 0.2, round: 0.01 });
      for (let k = 0; k < 6; k++) box(g, st.w / 6 - 0.02, 0.7, 0.01, -st.w / 2 + st.w / 12 + k * st.w / 6, 0.08, st.d / 2, C.bone, { round: 0.005 });
      box(g, 0.55, 0.02, 0.4, -1.2, 0.91, 0, mat('#3A3A3E', { r: 0.2 }));  // hob
      box(g, 0.5, 0.06, 0.38, 0.6, 0.86, 0, C.steel, { r: 0.2, round: 0.01 });  // sink
      cyl(g, 0.015, 0.3, 0.6, 0.91, -0.15, C.steel, { m: 0.8, r: 0.2 });
      cyl(g, 0.12, 0.08, -1.2, 0.93, 0, C.black, { rt: 0.14 });  // a pan
      // upper cabinets, oak
      box(g, st.w, 0.7, 0.36, 0, 1.55, -st.d / 2 + 0.18, C.oak, { round: 0.02 });
      box(g, st.w - 0.1, 0.03, 0.05, 0, 1.52, -st.d / 2 + 0.33, glowMat);  // under-cabinet strip
      L(g, ctx, 0, 1.4, 0.2, 4, 5);
      // plants on the worktop
      cyl(g, 0.08, 0.14, 1.9, 0.91, 0, C.rust); ball(g, 0.12, 1.9, 1.15, 0, C.leaf);
    },
    island(g, st, ctx) {      // a marble waterfall island with three bar stools
      box(g, st.w, 0.9, st.d, 0, 0, 0, C.marble, { r: 0.25, round: 0.02 });
      box(g, st.w - 0.04, 0.82, 0.02, 0, 0.02, st.d / 2, '#E1DDD6', { round: 0.005 });
      for (const x of [-0.7, 0, 0.7]) {
        cyl(g, 0.17, 0.05, x, 0.68, st.d / 2 + 0.35, C.walnut);
        cyl(g, 0.02, 0.68, x, 0, st.d / 2 + 0.35, C.black);
        torus(g, 0.12, 0.012, x, 0.25, st.d / 2 + 0.35, C.black);
      }
      cyl(g, 0.16, 0.1, -0.5, 0.9, 0, C.white, { rb: 0.08 });
      box(g, 0.4, 0.03, 0.28, 0.4, 0.9, 0, C.oak, { round: 0.01 });
      for (const x of [-0.6, 0.6]) {
        cyl(g, 0.006, 1.0, x, 1.65, 0, C.black);
        ball(g, 0.13, x, 1.6, 0, glowMat);
      }
      L(g, ctx, 0, 1.5, 0, 5);
    },
    fridge(g, st) {
      box(g, st.w, 2.0, st.d, 0, 0, 0, C.steel, { m: 0.6, r: 0.25, round: 0.03 });
      box(g, 0.02, 1.0, 0.04, -0.04, 0.9, st.d / 2, C.black);
      box(g, 0.02, 1.0, 0.04, 0.04, 0.9, st.d / 2, C.black);
    },
    bed(g, st, ctx) {         // a low walnut platform bed, an upholstered headboard, linen
      const { w, d } = st;
      box(g, w + 0.1, 0.25, d, 0, 0.0, 0.02, C.walnut, { round: 0.04 });
      box(g, w, 0.25, d - 0.1, 0, 0.25, 0.04, C.white, { round: 0.1 });
      box(g, w + 0.02, 0.08, d * 0.62, 0, 0.44, 0.38, C.navy, { round: 0.04 });
      box(g, w + 0.25, 1.0, 0.12, 0, 0.1, -d / 2 - 0.02, C.sand, { round: 0.06 });
      for (const x of [-0.45, 0.45]) box(g, 0.6, 0.14, 0.34, x, 0.5, -d / 2 + 0.32, C.bone, { round: 0.07 });
      for (const s of [-1, 1]) {
        box(g, 0.45, 0.45, 0.4, s * (w / 2 + 0.38), 0, -d / 2 + 0.3, C.oak, { round: 0.03 });
        cyl(g, 0.06, 0.2, s * (w / 2 + 0.38), 0.45, -d / 2 + 0.3, C.black);
        cyl(g, 0.12, 0.16, s * (w / 2 + 0.38), 0.65, -d / 2 + 0.3, glowMat, { rt: 0.08 });
      }
      L(g, ctx, w / 2 + 0.38, 0.9, -d / 2 + 0.4, 3, 4);
      box(g, w + 0.8, 0.012, 1.4, 0, 0, d / 2 - 0.3, '#CFC2B0', { round: 0.004 });
    },
    smallbed(g, st, ctx) {    // a white child's bed with a canopy frame and a star lamp
      const { w, d } = st;
      box(g, w, 0.3, d, 0, 0, 0, C.white, { round: 0.04 });
      box(g, w - 0.06, 0.18, d - 0.08, 0, 0.3, 0.02, '#FFFFFF', { round: 0.07 });
      box(g, w, 0.07, d * 0.55, 0, 0.45, 0.3, '#F2B8A0', { round: 0.03 });
      box(g, 0.5, 0.12, 0.3, 0, 0.5, -d / 2 + 0.25, '#FCE6A8', { round: 0.05 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, 0.025, 1.5, sx * (w / 2 - 0.03), 0, sz * (d / 2 - 0.03), C.white);
      for (const sx of [-1, 1]) box(g, 0.03, 0.03, d, sx * (w / 2 - 0.03), 1.5, 0, C.white, { round: 0 });
      for (const sz of [-1, 1]) box(g, w, 0.03, 0.03, 0, 1.5, sz * (d / 2 - 0.03), C.white, { round: 0 });
      ball(g, 0.12, w / 2 + 0.3, 0.5, -d / 2 + 0.3, glowMat);
      L(g, ctx, w / 2 + 0.3, 0.7, -d / 2 + 0.3, 2, 3);
      // a teddy and a toy box
      ball(g, 0.1, 0.25, 0.55, -d / 2 + 0.3, '#B5835A'); ball(g, 0.07, 0.25, 0.7, -d / 2 + 0.3, '#B5835A');
      box(g, 0.5, 0.35, 0.4, w / 2 + 0.4, 0, d / 2 - 0.4, C.mustard, { round: 0.05 });
    },
    wardrobe(g, st) {
      box(g, st.w, 2.2, st.d, 0, 0, 0, C.oak, { round: 0.02 });
      box(g, 0.01, 2.0, 0.02, 0, 0.1, st.d / 2, C.oakDk);
      for (const s of [-1, 1]) box(g, 0.02, 0.6, 0.03, s * 0.06, 1.0, st.d / 2 + 0.01, C.black);
    },
    desk(g, st, ctx) {        // a white desk, a lamp, books, a chair, a globe
      box(g, st.w, 0.04, st.d, 0, 0.7, 0, C.white, { round: 0.015 });
      for (const sx of [-1, 1]) box(g, 0.04, 0.7, st.d - 0.05, sx * (st.w / 2 - 0.03), 0, 0, C.white, { round: 0.005 });
      cyl(g, 0.07, 0.02, -0.4, 0.74, -0.1, C.black); cyl(g, 0.01, 0.35, -0.4, 0.74, -0.1, C.black);
      cyl(g, 0.09, 0.1, -0.35, 1.02, -0.05, glowMat, { rt: 0.04 });
      L(g, ctx, -0.3, 1.0, 0.1, 2, 3);
      box(g, 0.3, 0.02, 0.22, 0.05, 0.74, 0.05, '#FFFFFF'); box(g, 0.28, 0.06, 0.2, 0.4, 0.74, -0.1, C.navy);
      ball(g, 0.1, 0.42, 0.9, -0.1, '#6CA6D9');
      const c = new THREE.Group(); c.position.set(0, 0, 0.6); c.rotation.y = Math.PI;
      box(c, 0.42, 0.05, 0.4, 0, 0.44, 0, C.mustard, { round: 0.03 });
      box(c, 0.42, 0.36, 0.05, 0, 0.5, -0.2, C.mustard, { round: 0.03 });
      cyl(c, 0.025, 0.44, 0, 0, 0, C.black); g.add(c);
    },
    tub(g, st) {              // a freestanding white tub, a black floor tap
      box(g, st.w, 0.55, st.d, 0, 0, 0, C.white, { round: 0.25, r: 0.25 });
      box(g, st.w - 0.15, 0.04, st.d - 0.15, 0, 0.47, 0, water('#7FC4E0', '#BFE6F5', { opacity: 0.9 }), { round: 0.15 });
      cyl(g, 0.02, 0.9, st.w / 2 + 0.15, 0, 0, C.black);
      box(g, 0.2, 0.02, 0.02, st.w / 2 + 0.07, 0.88, 0, C.black);
      box(g, 0.5, 0.012, 0.8, 0, 0, st.d / 2 + 0.5, '#E6E1DA', { round: 0.004 });
    },
    basin(g, st, ctx) {       // a floating oak vanity, a round mirror lit from behind
      box(g, st.w, 0.35, st.d, 0, 0.5, 0, C.oak, { round: 0.02 });
      box(g, 0.45, 0.12, 0.35, 0, 0.85, 0, C.white, { round: 0.06 });
      cyl(g, 0.012, 0.18, 0, 0.85, -0.17, C.black);
      cyl(g, 0.36, 0.02, 0, 1.6, -st.d / 2 + 0.02, mat('#DCE7EC', { r: 0.05, m: 0.5 }), { rx: Math.PI / 2 });
      torus(g, 0.37, 0.015, 0, 1.6, -st.d / 2 + 0.04, glowMat, { rx: 0 });
      L(g, ctx, 0, 1.6, 0.2, 2, 3);
    },
    pool(g, st, ctx) {        // a sunk pool with a stone coping and a lit water surface
      const { w, d } = st;
      // the stone coping is a frame round the water, a little higher than the deck
      const paving = floorTex('m_paving', 1.8, { r: 0.85 });
      for (const s of [-1, 1]) {
        box(g, w + 0.6, 0.1, 0.3, 0, -0.02, s * (d / 2 + 0.15), paving, { round: 0.03 });
        box(g, 0.3, 0.1, d, s * (w / 2 + 0.15), -0.02, 0, paving, { round: 0.03 });
      }
      box(g, w, 0.04, d, 0, -0.06, 0, floorTex('m_pool_tile', 0.6, { tint: [0.75, 0.9, 1.0], r: 0.3 }), { round: 0 });
      const s = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), water('#2F8FC0', '#8FD8F0'));
      s.position.set(0, 0.0, 0); g.add(s);
      for (const x of [-w / 2 + 0.6]) { torus(g, 0.12, 0.015, x, 0.25, -d / 2 + 0.05, C.steel, { rx: 0, s: [1, 1.4, 1] }); }
      // big pots and an outdoor sofa set, an umbrella
      for (const [x, z] of [[-w / 2 - 0.9, -d / 2 + 0.4], [w / 2 + 0.6, d / 2 + 0.2]]) {
        cyl(g, 0.3, 0.5, x, 0, z, C.bone, { rb: 0.22 });
        ball(g, 0.42, x, 0.85, z, C.leaf, { s: [1, 1.15, 1] });
      }
    },
    lounger(g, st) {          // a teak sun lounger with a white pad, a towel
      box(g, st.w, 0.18, st.d, 0, 0.18, 0, '#B07A4E', { round: 0.03 });
      box(g, st.w - 0.05, 0.06, st.d * 0.65, 0, 0.36, 0.3, C.white, { round: 0.03 });
      box(g, st.w - 0.05, 0.06, 0.6, 0, 0.42, -st.d / 2 + 0.38, C.white, { round: 0.03, rx: -0.5 });
      box(g, 0.3, 0.02, 0.55, 0, 0.42, 0.25, '#F2A88C', { round: 0.01 });
      for (const sz of [-1, 1]) for (const sx of [-1, 1]) cyl(g, 0.025, 0.18, sx * 0.3, 0, sz * 0.8, '#8A5E3A');
    },
  };

  // Tall walls get floor-to-ceiling glass panes between black mullions; doorways a black frame.
  function decorateWall(g, w, r0, r1, h) {
    if (!w.tall) return;
    const len = r1 - r0;
    const n = Math.floor(len / 2.6);
    for (let k = 0; k < n; k++) {
      const c = r0 + (k + 0.5) * (len / n);
      if (w.axis === 'z') {
        box(g, 1.7, 2.2, 0.06, c, 0.25, w.at + 0.11, glass(), { round: 0 });
        box(g, 1.8, 0.06, 0.1, c, 0.22, w.at + 0.11, C.black, { round: 0 });
        box(g, 1.8, 0.06, 0.1, c, 2.45, w.at + 0.11, C.black, { round: 0 });
        box(g, 0.04, 2.2, 0.08, c, 0.25, w.at + 0.13, C.black, { round: 0 });
      } else {
        box(g, 0.06, 2.2, 1.7, w.at + 0.11, 0.25, c, glass(), { round: 0 });
        box(g, 0.1, 0.06, 1.8, w.at + 0.11, 0.22, c, C.black, { round: 0 });
        box(g, 0.1, 0.06, 1.8, w.at + 0.11, 2.45, c, C.black, { round: 0 });
        box(g, 0.08, 2.2, 0.04, w.at + 0.13, 0.25, c, C.black, { round: 0 });
      }
    }
  }

  function decorate(g, ctx) {
    // Pot plants in corners (Poly Haven, CC0).
    model(g, 'potted_plant_02', { x: 0.55, z: 5.4 });
    model(g, 'potted_plant_02', { x: 4.5, z: 6.6, ry: 1.2, s: 0.8 });
    model(g, 'potted_plant_01', { x: 10.7, z: 0.5, s: 0.9 });
    // Terrace: a wide teak deck before the house, round topiary, path lights.
    box(g, 16, 0.06, 2.2, 8, 0, 13.1, floorTex('m_deck', 1.4, { r: 0.75 }), { round: 0 });
    for (const [x, z, r] of [[1.0, 18.8, 0.7], [2.4, 19.2, 0.5], [15.0, 18.9, 0.8], [0.8, 14.6, 0.45], [15.3, 14.4, 0.5]]) {
      ball(g, r, x, r * 0.9, z, C.leaf);
      ball(g, r * 0.6, x + r * 0.3, r * 1.4, z - r * 0.2, C.leafDk);
    }
    for (const x of [4, 7, 10, 13]) {
      cyl(g, 0.05, 0.5, x, 0, 14.4, C.black);
      ball(g, 0.07, x, 0.55, 14.4, glowMat);
      lamp(ctx, g, x, 0.6, 14.6, '#FFD7A0', 1.5, 3);
    }
    // A slim tree in the courtyard corner.
    cyl(g, 0.08, 2.6, 15.0, 0, 13.4, '#8A6A50');
    ball(g, 0.9, 15.0, 3.0, 13.4, '#7FA65E', { s: [1, 1.2, 1] });
  }

  return {
    id: 'modern', name: '现代别墅',
    groundMat: floorTex('m_lawn', 4.0, { tint: [1.05, 1.08, 1.0], r: 0.95 }),
    plinth: wallTex('m_concrete', 2.0),
    wallMat: wallTex('m_paint_wall', 2.5),
    tallWallMat: wallTex('m_damask_wall', 1.6),
    capMat: mat('#DDD7CC', { r: 0.6 }),
    floors: {
      living: floorTex('m_oak_floor', 1.6, { r: 0.45 }), dining: floorTex('m_oak_floor', 1.6, { r: 0.45 }),
      kitchen: floorTex('m_marble_tile', 2.4, { tint: [0.94, 0.93, 0.92], r: 0.25, contrast: 1.8 }),
      master: floorTex('m_oak_floor', 1.6, { tint: [0.92, 0.88, 0.84], r: 0.45 }), elders: floorTex('m_oak_floor', 1.6, { tint: [0.92, 0.88, 0.84], r: 0.45 }),
      child: floorTex('m_walnut_herringbone', 1.8, { tint: [1.25, 1.2, 1.15], r: 0.5 }), bath: floorTex('m_bath_tile', 1.2, { tint: [0.9, 0.92, 0.95], r: 0.3, contrast: 1.6 }),
      garden: floorTex('m_lawn', 4.0, { tint: [1.05, 1.08, 1.0], r: 0.95 }),
    },
    builders, decorateWall, decorate, glows,
    sky: { day: '#CFE6F2', dusk: '#F2C9A0', night: '#1B2236' },
    acts: {
      sofa: '窝在沙发上看电视', armchair: '在单人椅上刷手机', dining: '吃饭', counter: '做饭', island: '切水果',
      bed: '睡觉', smallbed: '睡觉', desk: '写作业', tub: '泡澡', basin: '洗漱', pool: '游泳', lounger: '躺着晒太阳',
    },
    people: [
      { id: 'father', name: '爸爸', body: 'father', look: { skin: '#F2C9A5', hair: '#2B211C', top: '#2F3E5C', trim: '#E9E4DA', bottom: '#C9B79C', shoe: '#3A2E28', hairStyle: 'short' } },
      { id: 'mother', name: '妈妈', body: 'mother', look: { skin: '#F6D2B4', hair: '#3A2620', top: '#E9B8A6', trim: '#FFFFFF', bottom: '#F4EEE4', shoe: '#C98F70', hairStyle: 'long', skirt: '#F4EEE4' } },
      { id: 'grandpa', name: '爷爷', body: 'grandpa', look: { skin: '#E8BE9A', hair: '#D9D6D0', top: '#8A6E52', trim: '#F0EBE2', bottom: '#4C4F55', shoe: '#2A2420', hairStyle: 'bald', glasses: true } },
      { id: 'grandma', name: '奶奶', body: 'grandma', look: { skin: '#EFC6A5', hair: '#E4E1DC', top: '#9C6FA6', trim: '#F2E9F4', bottom: '#5A4E60', shoe: '#2E2626', hairStyle: 'bob' } },
      { id: 'child', name: '朵朵', body: 'child', look: { skin: '#F8D6BA', hair: '#3A2620', top: '#F3C24C', trim: '#FFFFFF', bottom: '#6CA6D9', shoe: '#E8574A', hairStyle: 'knots' } },
    ],
  };
}
