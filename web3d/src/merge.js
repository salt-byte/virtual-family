// 性能：把不会动的东西（房子、家具、地面、摆设）按材质合成少数几个大网格。
// 场景里几百个小网格、每个一次绘制，阴影再画一遍，是卡的主要原因；合并后每种材质只画一次。
// 叶片插片、草丛这些 InstancedMesh 本来就是一次绘制，不动；人不在 world.group 里，不受影响。
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SMALL = 0.45;   // 比这还小的东西不投影（碗、蜡烛、凳子上的摆件……），省阴影图
const CHUNK = 14;     // 按 14 米见方的格子分块合并：镜头只看见几块，屏幕外的块整块剔掉

// 材质去重：各个 Blender 模型导出时各带一份同名材质（紫檀、榆木、铁……），程序拼的方块也会各建一份同色材质。
// 名字、颜色、贴图、粗糙度都一样的认成同一种，合并时才能放进同一桶、一次画完。用节点（colorNode）的材质不碰。
const sig = m => (m.colorNode || m.normalNode || m.positionNode) ? null
  : [m.type, m.name, m.color?.getHexString(), m.map?.name, m.map?.image?.width, m.normalMap?.name, m.roughness?.toFixed(2), m.metalness?.toFixed(2),
     m.emissive?.getHexString(), m.emissiveIntensity, m.alphaTest, m.side, m.vertexColors].join('|');

function prepare(geo, m) {
  let g = geo.clone();
  // 只留位置、法线、UV 三样，属性不一样的几何体才能合并。
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.index) {
    const n = g.attributes.position.count, idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  g.morphAttributes = {};
  g.applyMatrix4(m);
  return g;
}

export function mergeStatic(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const box = new THREE.Box3(), size = new THREE.Vector3(), ctr = new THREE.Vector3();
  const victims = [], canon = new Map();
  const same = m => { const k = sig(m); if (k === null) return m; if (!canon.has(k)) canon.set(k, m); return canon.get(k); };
  group.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.userData.keep || Array.isArray(o.material)) return;
    if (o.material.transparent) return;   // 透明的（水、玻璃）保持各自排序
    box.setFromObject(o).getSize(size);
    box.getCenter(ctr);
    const cast = o.castShadow && Math.max(size.x, size.y, size.z) >= SMALL;
    // 特别大的（地面、长墙）不分块，放进「全场」那一桶。
    const chunk = Math.max(size.x, size.z) > CHUNK ? 'all' : `${Math.floor(ctr.x / CHUNK)},${Math.floor(ctr.z / CHUNK)}`;
    const mat = o.material.emissiveIntensity > 0 ? o.material : same(o.material);   // 会亮的（夜里调亮度的）不合
    const key = `${mat.uuid}|${cast}|${o.receiveShadow}|${chunk}`;
    if (!buckets.has(key)) buckets.set(key, { mat, cast, recv: o.receiveShadow, geos: [] });
    buckets.get(key).geos.push(prepare(o.geometry, new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)));
    victims.push(o);
  });
  for (const o of victims) o.parent.remove(o);
  let made = 0;
  for (const b of buckets.values()) {
    // 索引类型要一致：有一个用 32 位就全转 32 位。
    if (b.geos.some(g => g.index.array instanceof Uint32Array)) for (const g of b.geos) if (!(g.index.array instanceof Uint32Array)) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(g.index.array), 1));
    const merged = mergeGeometries(b.geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere(); merged.computeBoundingBox();   // 视锥剔除要用
    const m = new THREE.Mesh(merged, b.mat);
    m.castShadow = b.cast; m.receiveShadow = b.recv;
    m.userData.merged = true;
    group.add(m); made++;
  }
  return { before: victims.length, after: made };
}
