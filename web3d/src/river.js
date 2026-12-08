// 弯曲的小溪：中线左右摆、河面宽窄不一，两岸是从水边泥滩斜着爬上去的土坡，坡顶长草，再缓缓落回草地。
// 地图上的河是一个长方形（不能走的格子），弯来弯去都收在这个长方形里；桥那一段收直、放宽，桥墩站在水里。
// 外面的草地在 y≈0，河没法往下挖，就把两岸垫高一点（坡顶 0.18 米），水面在 0.02，看着就是低下去的一道河沟。
import * as THREE from 'three/webgpu';
import { uv, positionWorld, texture, mix, smoothstep, saturation, vec3, mx_fractal_noise_float } from 'three/tsl';
import { tex } from './textures.js';
import { stream } from './water.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 河的形状：中线 cx(z)、半宽 hw(z)。离桥越近摆得越小、越宽，到桥底下是直的。
export function riverShape(x0, x1, z0, z1, bridge) {
  const mid = (x0 + x1) / 2, room = (x1 - x0) / 2;
  const near = z => bridge ? smooth(1.2, 6, Math.max(bridge[0] - z, z - bridge[1], 0)) : 1;   // 0 在桥下，1 远离桥
  const hw = z => { const k = near(z); return (room - 1.15 + 0.35 * Math.sin(z * 0.37 + 1.1)) * k + (room - 0.55) * (1 - k); };
  const cx = z => mid + near(z) * (0.95 * Math.sin(z * 0.21 + 0.6) + 0.3 * Math.sin(z * 0.57 + 2.0)) * Math.min(1, (room - hw(z)) / 1.0);
  return { cx, hw, z0, z1 };
}

// 岸坡的横截面：离水边的距离 → 高度、贴图混合（0 泥，1 草）。负的在水底下。
const BANK = [[-0.35, -0.04, 0], [0, 0.02, 0], [0.3, 0.11, 0.15], [0.6, 0.17, 0.55], [1.0, 0.16, 1], [1.6, 0.0, 1]];

function bankMat() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const p = positionWorld.xz;
  const mud = saturation(texture(tex('g_rammed_earth'), p.div(2.0)).rgb, 0.8).mul(vec3(0.5, 0.45, 0.38));
  const grass = saturation(texture(tex('g_grass'), p.div(3.0)).rgb, 0.75).mul(vec3(0.92, 0.95, 1.0));
  const n = mx_fractal_noise_float(p.mul(1.3), 3, 2, 0.5).mul(0.35);
  m.colorNode = mix(mud, grass, smoothstep(0.35, 0.65, uv().x.add(n)));
  return m;
}

export function buildRiver(g, shape, bedMat, step = 0.35) {
  const { cx, hw, z0, z1 } = shape, n = Math.ceil((z1 - z0) / step);
  // 水面（y 0.03），底下一层卵石河床（y 0，宽出一点压在岸坡底下）：每一排两个点（左岸、右岸），uv.x 0..1 横过河。
  for (const [y, extra, mat, order] of [[-0.03, 0.4, bedMat, 0], [0.03, 0.05, null, 2]]) {
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const z = z0 + (z1 - z0) * i / n, c = cx(z), h = hw(z) + extra;
      pos.push(c - h, y, z, c + h, y, z); uvs.push(0, 0, 1, 0);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const w = new THREE.Mesh(geo, mat ?? stream(0, 1, { uv: true }));
    w.receiveShadow = true; w.renderOrder = order;
    g.add(w);
  }
  // 两岸土坡。
  const mat = bankMat(), k = BANK.length;
  for (const side of [-1, 1]) {
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const z = z0 + (z1 - z0) * i / n, e = cx(z) + side * hw(z);
      for (const [d, y, t] of BANK) { pos.push(e + side * d, y, z); uvs.push(t, 0); }
      if (i) for (let j = 0; j < k - 1; j++) {
        const a = (i - 1) * k + j, b = i * k + j;
        if (side > 0) idx.push(a, b, a + 1, a + 1, b, b + 1); else idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    g.add(m);
  }
}

// 岸上某处的位置：离水边 d 米（负数在水里），返回 [x, y]。
export function bankAt(shape, z, side, d) {
  const e = shape.cx(z) + side * shape.hw(z);
  let y = BANK[0][1];
  for (let j = 1; j < BANK.length; j++) if (d <= BANK[j][0]) { const [d0, y0] = BANK[j - 1], [d1, y1] = BANK[j]; y = y0 + (y1 - y0) * (d - d0) / (d1 - d0); return [e + side * d, y]; }
  return [e + side * d, 0];
}
