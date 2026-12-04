// 开源 / Blender 模型：public/models/<id>.glb（tools/to_glb.py 整理过，原点在底面中心，单位米，正面朝 +z）。
// model() 先放一个空组占位，模型下载好再挂上去，不挡住房子的加载。
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { texture, hue as hueShift, saturation, float } from 'three/tsl';

// 同一块地毯摆在几间屋里会一模一样：hue 把贴图的色相转一个角度（弧度），红毯变蓝毯、金毯；
// 写成 [角度, 饱和度] 还能顺带把颜色压旧一点（1 不变，0.5 灰一半）。
const hued = new Map();
function withHue(m, hs) {
  const [h, sat] = Array.isArray(hs) ? hs : [hs, 1], key = m.uuid + h + '|' + sat;
  if (!hued.has(key)) {
    const n = new THREE.MeshStandardNodeMaterial({ roughness: m.roughness, metalness: m.metalness, normalMap: m.normalMap, side: m.side });
    n.name = m.name;
    n.colorNode = saturation(hueShift(m.map ? texture(m.map).rgb : m.color, float(h)), float(sat));
    hued.set(key, n);
  }
  return hued.get(key);
}

const loader = new GLTFLoader();
const pending = new Map();
let placing = [];   // 这一轮摆下去、还没挂上的模型
// 等这一轮所有模型都挂上（合并静态网格之前要等）。
export const settled = () => { const p = Promise.allSettled(placing); placing = []; return p; };
const load = id => {
  if (!pending.has(id)) pending.set(id, loader.loadAsync(`${import.meta.env.BASE_URL}models/${id}.glb`).then(g => g.scene));
  return pending.get(id);
};

// 在组 g 的 (x, y, z) 放一个模型；ry 转向，s 缩放（默认真实尺寸）。
// hide：按材质名去掉模型里的一部分（花木模型只留花盆、花池，枝叶花果在 garden.js 里用叶片贴图重新长）。
export function model(g, id, { x = 0, y = 0, z = 0, ry = 0, s = 1, hide = null, hue = 0 } = {}) {
  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = ry;
  holder.scale.setScalar(s);
  g.add(holder);
  placing.push(load(id).then(src => {
    const m = src.clone(true);
    const drop = [];
    m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (hide && hide.some(h => o.material?.name?.startsWith(h))) drop.push(o); if (hue && o.material?.map) o.material = withHue(o.material, hue); } });
    for (const o of drop) o.parent.remove(o);
    holder.add(m);
  }).catch(e => console.warn('model', id, e)));
  return holder;
}
