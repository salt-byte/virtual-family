// 小溪的水面：一条沿 z 流的河（x0..x1 是两岸）。
// 不再是一片匀净的浅蓝加白点：
//   - 横着看，中间深（墨绿）、两边浅（透出河底卵石的黄绿），越靠岸越透明；
//   - 顺水方向拉长的分形噪声当水纹，随时间往下游漂，快慢两层叠在一起；
//   - 法线跟着水纹起伏，太阳照上去才有零碎的反光；
//   - 贴岸一线细白沫。
import * as THREE from 'three/webgpu';
import { uv, positionWorld, color, mix, smoothstep, time, float, vec3, abs, clamp, normalize, transformNormalToView, mx_fractal_noise_float } from 'three/tsl';

export function stream(x0, x1, o = {}) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.06, metalness: 0.0, transparent: true });
  m.depthWrite = false;
  const p = positionWorld;
  const flow = o.flow ?? 0.35;                                   // 米/秒，往 +z
  const u = o.uv ? uv().x : p.x.sub(x0).div(x1 - x0);           // 0..1 横过河（弯河用网格自带的 uv.x）
  const edge = abs(u.sub(0.5)).mul(2);                           // 0 河心，1 岸边
  const deep = float(1).sub(smoothstep(0.35, 1.0, edge));        // 1 深，0 浅
  // 两层水纹：大的慢、拉得长（水流的条纹）；小的快（表面碎波）。
  const n1 = (dx, dz) => mx_fractal_noise_float(vec3(p.x.add(dx).mul(0.55), p.z.add(dz).sub(time.mul(flow)).mul(0.16), time.mul(0.04)), 3, 2.0, 0.5);
  const n2 = (dx, dz) => mx_fractal_noise_float(vec3(p.x.add(dx).mul(1.8), p.z.add(dz).sub(time.mul(flow * 1.6)).mul(0.9), time.mul(0.2)), 2, 2.0, 0.5);
  const h = (dx, dz) => n1(dx, dz).mul(0.75).add(n2(dx, dz).mul(0.25));
  const e = 0.06, hc = h(0, 0);
  const gx = h(e, 0).sub(hc).div(e), gz = h(0, e).sub(hc).div(e);
  const k = 0.1;   // 小溪水平缓，起伏要小，不然像海浪
  m.normalNode = transformNormalToView(normalize(vec3(gx.mul(-k), 1, gz.mul(-k))));
  // 颜色：浅处偏黄绿（底下的卵石和泥），深处墨绿；水纹亮处带一点天光。
  const shallow = color(o.shallow ?? '#9AA67E'), mid = color(o.mid ?? '#5F8F86'), dark = color(o.deep ?? '#3B6A66');
  let c = mix(shallow, mid, smoothstep(0.0, 0.5, deep));
  c = mix(c, dark, smoothstep(0.5, 1.0, deep));
  c = mix(c, color('#A9C6CC'), clamp(hc.mul(1.2).add(0.25), 0, 1).mul(0.32));   // 天光：水面整体带一层浅青灰的反光，纹路亮处更亮
  // 贴岸白沫：离岸 3% 以内，被碎波打散成一截一截。
  const foam = smoothstep(0.93, 0.985, edge).mul(smoothstep(-0.05, 0.25, n2(0, 0)));
  m.colorNode = mix(c, color('#E8EEEA'), foam.mul(0.55));
  m.opacityNode = mix(float(0.5), float(0.93), smoothstep(0.0, 0.6, deep)).add(foam.mul(0.3));
  return m;
}
