// 透视圈：高处挡视线的东西（树冠、灌木、亭子顶、葡萄架……）挡住人或画面中间时，挡住的那一块镂空，
// 像模拟人生那样隔着树也能看见人。做法：每个关注点（每个人的胸口、镜头中心）沿视线往镜头方向拉一根「视线柱」，
// 片元落在柱子里（离视线 < 半径）、在关注点和镜头之间、又比关注点高出一截，就按屏幕抖动图案丢掉，边缘渐变。
// 用法：xray(material) 给材质挂上；每帧 setFocus([...Vector3]) 更新关注点。
import * as THREE from 'three/webgpu';
import { uniform, positionWorld, vec3, float, smoothstep, screenCoordinate, fract, sin, dot, vec2, min, max } from 'three/tsl';
import { TO_CAM } from './view.js';

const N = 8, FAR = new THREE.Vector3(0, -1000, 0);
const pts = Array.from({ length: N }, () => uniform(FAR.clone()));
const rad = Array.from({ length: N }, () => uniform(1.05));   // 每个关注点自己的半径：人 1 米多，画面中心大一圈
const back = vec3(TO_CAM.x, TO_CAM.y, TO_CAM.z);

// 0 = 整块挖空，1 = 照常
function maskNode(k) {
  let m = float(1);
  for (let i = 0; i < N; i++) {
    const p = pts[i], R = rad[i].mul(k);
    const d = positionWorld.sub(p);
    const along = dot(d, back);
    const perp = d.sub(back.mul(along)).length();
    const inCyl = smoothstep(R.mul(0.65), R, perp);                       // 柱子里 0，外面 1
    const ahead = smoothstep(0.15, 0.6, along);                          // 在关注点前面（朝镜头那边）
    const high = smoothstep(0.55, 0.9, positionWorld.y.sub(p.y));       // 比胸口高的才挖（脚边的草、矮凳不动）
    m = min(m, max(inCyl, float(1).sub(ahead.mul(high))));
  }
  return m;
}
// 屏幕抖动：边缘一点点过渡，不是一刀切
const dither = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453));

const done = new WeakSet();
// k：这种东西的镂空放大几倍（亭子顶 2.2：有人在亭子里，整个顶都掀掉）
export function xray(m, k = 1) {
  if (!m || done.has(m)) return m;
  done.add(m);
  const keep = maskNode(k).sub(dither.mul(0.35)).add(0.1);
  m.opacityNode = m.opacityNode ? m.opacityNode.mul(keep.greaterThan(0.5).select(float(1), float(0))) : keep.greaterThan(0.5).select(float(1), float(0));
  if (!m.alphaTest) m.alphaTest = 0.5;
  m.needsUpdate = true;
  return m;
}
// list：[[Vector3, 半径], ...]
export function setFocus(list) {
  for (let i = 0; i < N; i++) { pts[i].value.copy(list[i]?.[0] ?? FAR); rad[i].value = list[i]?.[1] ?? 1; }
}
