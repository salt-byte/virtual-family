// 写实材质：Seedream 生成的无缝贴图（assets/gen/ 的 m_* 一批，拷在 public/tex/）。
// 地面、墙直接铺贴图；家具保留原来的颜色，只叠贴图的明暗和纹理（颜色 × 贴图 ÷ 贴图平均色）。
import * as THREE from 'three/webgpu';
import { texture, positionWorld, normalWorld, vec2, vec3, float, mix, smoothstep, saturation, triplanarTexture, mx_fractal_noise_float, uv } from 'three/tsl';

// 每张贴图的平均色（sRGB，离线算的），用来把贴图换成「围绕 1 起伏的明暗」。
const MEAN = {
  m_bath_tile: [0.745, 0.804, 0.842], m_brick: [0.602, 0.39, 0.304], m_concrete: [0.733, 0.729, 0.723],
  m_cotton: [0.857, 0.857, 0.865], m_damask_wall: [0.942, 0.896, 0.834], m_deck: [0.727, 0.563, 0.418],
  m_granite: [0.188, 0.19, 0.205], m_lawn: [0.313, 0.415, 0.151], m_linen: [0.755, 0.719, 0.715],
  m_marble_tile: [0.919, 0.902, 0.891], m_oak_board: [0.809, 0.656, 0.47], m_oak_floor: [0.766, 0.617, 0.463],
  m_paint_wall: [0.892, 0.862, 0.843], m_paving: [0.755, 0.733, 0.711], m_pool_tile: [0.7, 0.84, 0.935],
  m_rug_wool: [0.776, 0.711, 0.67], m_walnut_board: [0.342, 0.21, 0.139], m_walnut_herringbone: [0.377, 0.239, 0.156],
  g_brick_floor: [0.49, 0.503, 0.507], g_cobble: [0.548, 0.544, 0.535], g_elm_floor: [0.52, 0.344, 0.23],
  g_grass: [0.507, 0.58, 0.172], g_kitchen_floor: [0.476, 0.425, 0.382], g_lime_wall: [0.845, 0.805, 0.778],
  g_rammed_earth: [0.621, 0.462, 0.305], g_red_brocade: [0.581, 0.106, 0.16], g_roof_tile: [0.324, 0.328, 0.349],
  g_rosewood: [0.305, 0.151, 0.204], g_stone_slab: [0.478, 0.507, 0.491], g_white_marble: [0.891, 0.89, 0.89],
  g_grey_brick_wall: [0.52, 0.506, 0.492], g_gold_brick: [0.174, 0.214, 0.228], g_court_paving: [0.489, 0.52, 0.521],
  g_red_lacquer: [0.561, 0.154, 0.111], g_carved_lattice: [0.591, 0.515, 0.504],
  g_earth_wall: [0.714, 0.534, 0.354],
  // 叶簇插片（png，带透明；只算不透明部分）
  f_broadleaf: [0.295, 0.374, 0.13], f_shrub: [0.153, 0.228, 0.08], f_bamboo_leaf: [0.458, 0.461, 0.202],
  f_grass_tuft: [0.471, 0.459, 0.26], f_fallen_leaves: [0.76, 0.456, 0.237],
};
const linMean = n => { const c = new THREE.Color().setRGB(...MEAN[n], THREE.SRGBColorSpace); return vec3(c.r, c.g, c.b); };

const loader = new THREE.TextureLoader();
const cache = new Map();
export function tex(name) {
  if (!cache.has(name)) {
    const t = loader.load(`${import.meta.env.BASE_URL}tex/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    cache.set(name, t);
  }
  return cache.get(name);
}
// 带透明底的 png（叶簇插片），不平铺。
export function texPng(name) {
  const k = name + '.png';
  if (!cache.has(k)) {
    const t = loader.load(`${import.meta.env.BASE_URL}tex/${name}.png`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    cache.set(k, t);
  }
  return cache.get(k);
}

// 地面：按世界坐标平铺，size = 一张图铺多少米。tint 微调整体颜色。
export function floorTex(name, size, { tint = [1, 1, 1], r = 0.7, contrast = 1, sat = 1 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: r, metalness: 0 });
  let c = texture(tex(name), positionWorld.xz.div(size)).rgb;
  if (contrast !== 1) { const mean = linMean(name); c = mean.add(c.sub(mean).mul(contrast)); }   // 砖缝、石纹远看也看得见
  if (sat !== 1) c = saturation(c, sat);
  m.colorNode = c.mul(vec3(...tint));
  return m;
}
// 两种地面按噪声混在一起，交界不规则（院子里夯土和草地的过渡）。cover = 草占多少（0..1）。
export function blendGround(a, sizeA, b, sizeB, { cover = 0.5, scale = 0.25, sat = 1, tint = [1, 1, 1], tintA = [1, 1, 1], satA = 1, r = 0.9 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: r, metalness: 0 });
  const p = positionWorld.xz;
  const n = mx_fractal_noise_float(p.mul(scale), 4, 2, 0.5).mul(0.5).add(0.5)
    .add(mx_fractal_noise_float(p.mul(scale * 8), 2, 2, 0.5).mul(0.08));   // 高频那一层让边缘毛糙
  const k = smoothstep(float(1 - cover - 0.03), float(1 - cover + 0.03), n);
  const ca = saturation(texture(tex(a), p.div(sizeA)).rgb, satA).mul(vec3(...tintA)), cb = saturation(texture(tex(b), p.div(sizeB)).rgb, sat).mul(vec3(...tint));
  m.colorNode = mix(ca, cb, k);
  return m;
}
// 立面：水平方向用 x+z，竖直用 y，几面墙接得上。
export function wallTex(name, size, { tint = [1, 1, 1], r = 0.9 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: r, metalness: 0 });
  m.colorNode = texture(tex(name), vec2(positionWorld.x.add(positionWorld.z), positionWorld.y).div(size)).rgb.mul(vec3(...tint));
  return m;
}
// 任意朝向的面都能贴（三向投影），用在家具、台面这类没有好 UV 的模型上。
function tri(name, size) {
  return triplanarTexture(texture(tex(name)), null, null, float(1 / size), positionWorld, normalWorld).rgb;
}
export function solidTex(name, size, { r = 0.6 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: r, metalness: 0 });
  m.colorNode = tri(name, size);
  return m;
}
// 家具：原来的颜色 × (贴图 ÷ 平均色)，strength 控制纹理多明显。
function detailed(src, name, size, strength) {
  const m = src.clone();
  const base = vec3(src.color.r, src.color.g, src.color.b);
  m.colorNode = base.mul(mix(vec3(1), tri(name, size).div(linMean(name)), strength));
  return m;
}

// 按原来的颜色认家具材质：木头叠木纹，布面叠织纹，地毯叠绒面，台面直接换成黑色花岗岩。
const BY_HEX = {
  d9b48a: ['m_oak_board', 1.2, 0.9], a9784e: ['m_oak_board', 1.2, 0.9], b07a4e: ['m_oak_board', 1.2, 0.9],
  '7a5238': ['m_walnut_board', 1.2, 0.9], '8a6a50': ['m_walnut_board', 1.0, 0.6],
  '9db08a': ['m_linen', 0.5, 1.0], a9bb96: ['m_linen', 0.5, 1.0], e0b04a: ['m_linen', 0.5, 1.0], c8714a: ['m_linen', 0.5, 1.0],
  '2f3e5c': ['m_cotton', 0.6, 1.0], f2a88c: ['m_cotton', 0.6, 1.0],
  e8dcc8: ['m_rug_wool', 1.2, 1.0], d7c4a6: ['m_rug_wool', 1.2, 1.0],
};
const GRANITE = new Set(['f2f0ec']);   // 原来的大理石台面
// 古宅：漆木、紫檀、花梨叠紫檀木纹；红绸叠织锦；白石栏杆叠汉白玉。
Object.assign(BY_HEX, {
  '4a2618': ['g_rosewood', 1.0, 0.9], '6b3420': ['g_rosewood', 1.0, 0.9], b9783f: ['m_walnut_board', 1.0, 0.7],
  c2463e: ['g_red_brocade', 0.4, 0.8], '8e2f2a': ['g_red_brocade', 0.5, 0.8],
  cfcbc2: ['g_white_marble', 1.0, 0.8],
});

export function texturize(world) {
  const made = new Map();
  const granite = solidTex('m_granite', 0.8, { r: 0.25 });
  world.group.traverse(o => {
    if (!o.isMesh || !o.material.isMeshStandardNodeMaterial || o.material.colorNode) return;
    const hex = o.material.color.getHexString();
    if (GRANITE.has(hex)) { o.material = granite; return; }
    const spec = BY_HEX[hex];
    if (!spec) return;
    if (!made.has(o.material)) made.set(o.material, detailed(o.material, ...spec));
    o.material = made.get(o.material);
  });
}

// 软边地面贴花：一块圆形的贴图（按世界坐标平铺），边缘按噪声渐隐，用在石头周围的泥地、草地补丁上。
// 放在一个 CircleGeometry / PlaneGeometry 上（uv 0..1），feather 越大边越虚。
export function decalTex(name, size, { tint = [1, 1, 1], sat = 1, r = 0.95, feather = 0.3, opacity = 1 } = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: r, metalness: 0, transparent: true, depthWrite: false });
  let c = texture(tex(name), positionWorld.xz.div(size)).rgb;
  if (sat !== 1) c = saturation(c, sat);
  m.colorNode = c.mul(vec3(...tint));
  const d = uv().sub(0.5).length().mul(2)
    .add(mx_fractal_noise_float(positionWorld.xz.mul(2.5), 3, 2, 0.5).mul(feather * 0.8));
  m.opacityNode = smoothstep(float(1), float(1 - feather), d).mul(opacity);
  m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1;
  return m;
}
