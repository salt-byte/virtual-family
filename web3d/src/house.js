// The shell both themes share: room floors, walls cut at the doorways, the garden ground,
// and the furniture placed at the plan's stations by the theme's builders.
import * as THREE from 'three/webgpu';
import { ROOMS, WALLS, STATIONS, W, D, HOUSE_D } from './plan.js';
import { box } from './kit.js';

export const TALL = 3.0, LOW = 0.55, T = 0.2;

// 房间台基高度（富户模式下正房、厢房垫高，plan-pack 给每间屋写 floorY；没写就是 0）。
const roomAt = (x, z) => ROOMS.find(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
export const floorAt = (x, z) => roomAt(x, z)?.floorY ?? 0;

export function buildHouse(theme) {
  const g = new THREE.Group();
  const ctx = { lamps: [], glows: [], tick: [] };

  // Ground beyond the plot, then the garden, then each room's floor.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(80, W + 40), Math.max(80, D + 40)), theme.groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, -0.02, D / 2); ground.receiveShadow = true;
  g.add(ground);
  for (const r of ROOMS) {
    const fm = theme.floors[r.id] ?? theme.floorFor?.(r);
    if (!fm) continue;
    const h = r.id === 'garden' || r.outdoor ? 0.04 : 0.1, fy = r.floorY ?? 0;
    const m = new THREE.Mesh(new THREE.BoxGeometry(r.x1 - r.x0, h, r.z1 - r.z0), fm);
    m.position.set((r.x0 + r.x1) / 2, fy + h / 2 - 0.02, (r.z0 + r.z1) / 2); m.receiveShadow = true;
    g.add(m);
  }
  // A plinth under the whole house (old layout), or under each indoor room (Godot layout).
  if (HOUSE_D) box(g, W + 0.5, 0.12, HOUSE_D + 0.5, W / 2, -0.1, HOUSE_D / 2, theme.plinth, { round: 0.04 });
  else for (const r of ROOMS) if (!r.outdoor) {   // 台基：垫高的屋子台明往外多出 0.3 米
    const fy = r.floorY ?? 0, out = fy > 0 ? 0.6 : 0.3;
    box(g, r.x1 - r.x0 + out, 0.12 + fy, r.z1 - r.z0 + out, (r.x0 + r.x1) / 2, -0.1, (r.z0 + r.z1) / 2, theme.plinthMat?.(fy) ?? theme.plinth, { round: 0.04 });
  }
  theme.decorateGround?.(g, ctx);

  // Walls: split into solid runs between doorways.
  for (const w of WALLS) {
    // 墙从地面起，加上两边房间里较高的那个台基高度（墙顶跟着台基抬高）。
    const side = (k, off) => (w.axis === 'x' ? floorAt(w.at + off, k) : floorAt(k, w.at + off));
    const wy = Math.max(side((w.from + w.to) / 2, 0.3), side((w.from + w.to) / 2, -0.3));
    const h = (theme.wallHeights?.[w.style] ?? w.h ?? (w.tall ? TALL : LOW)) + wy, t = w.t ?? T;
    const cuts = [...w.doors].sort((a, b) => a[0] - b[0]);
    let a = w.from;
    const runs = [];
    for (const [d0, d1] of cuts) { if (d0 > a) runs.push([a, d0]); a = d1; }
    if (w.to > a) runs.push([a, w.to]);
    for (const [r0, r1] of runs) {
      const len = r1 - r0 + (w.style ? t : w.tall ? T : 0), mid = (r0 + r1) / 2;
      const [x, z, sx, sz] = w.axis === 'x' ? [w.at, mid, t, len] : [mid, w.at, len, t];
      const wm = (w.style && theme.wallMats?.[w.style]) || (w.tall && theme.tallWallMat) || theme.wallMat;
      box(g, sx, h, sz, x, 0, z, wm, { round: 0.02 });
      if (w.style !== 'fence') box(g, sx + 0.04 + (w.style === 'yard' ? 0.12 : 0), 0.06 + (w.style === 'yard' ? 0.06 : 0), sz + 0.04 + (w.style === 'yard' ? 0.12 : 0), x, h, z, theme.capMat, { round: 0.02 });
      theme.decorateWall?.(g, w, r0, r1, h, ctx);
    }
    for (const [d0, d1] of cuts) {
      theme.decorateDoor?.(g, w, d0, d1, h, ctx);
      // 台阶：门两边地面一高一低时，在低的那边砌几级石阶。
      const mid = (d0 + d1) / 2, hi = side(mid, 0.3), lo = side(mid, -0.3);
      const diff = Math.abs(hi - lo);
      if (diff > 0.05) {
        const dir = hi > lo ? -1 : 1, n = Math.ceil(diff / 0.15), stepH = diff / n, base = Math.min(hi, lo);
        for (let k = 0; k < n; k++) {
          const off = dir * (0.25 + k * 0.3), sh = diff - k * stepH;
          const [x, z, sx, sz] = w.axis === 'x' ? [w.at + off, mid, 0.3, d1 - d0 + 0.3] : [mid, w.at + off, d1 - d0 + 0.3, 0.3];
          box(g, sx, sh, sz, x, base - 0.02, z, theme.stepMat ?? theme.plinth, { round: 0.02 });
        }
      }
    }
  }

  // Furniture.
  for (const st of STATIONS) {
    const sg = new THREE.Group();
    sg.position.set(st.x, 0.08 + floorAt(st.x, st.z), st.z);
    sg.rotation.y = st.ry;
    const fn = theme.builders[st.type];
    if (fn) fn(sg, st, ctx);
    else box(sg, st.w, 0.5, st.d, 0, 0, 0, '#ff00ff');
    g.add(sg);
  }
  theme.decorate?.(g, ctx);
  return { group: g, ...ctx };
}

// A warm light source: a PointLight (only the first few get a real light; the rest just glow).
export function lamp(ctx, g, x, y, z, hex = '#ffcf8a', power = 6, range = 7) {
  ctx.lamps.push({ x, y, z, hex, power, range, parent: g });
}
