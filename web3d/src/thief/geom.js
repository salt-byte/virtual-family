// 平面上的碰撞和视线：人是圆，墙和家具是轴对齐矩形 {x0, x1, z0, z1}。（从夜里溜门搬来）

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// 把圆心 p 从所有矩形和圆里推出来。每次只推最近点的法线方向，所以撞墙时沿墙滑开。
export function pushOut(p, r, boxes, circles = []) {
  for (let it = 0; it < 4; it++) {
    let moved = false;
    for (const b of boxes) {
      const cx = clamp(p.x, b.x0, b.x1), cz = clamp(p.z, b.z0, b.z1);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
      } else {   // 圆心已经进了矩形：从最浅的一边出去
        const l = p.x - b.x0, rt = b.x1 - p.x, t = p.z - b.z0, bt = b.z1 - p.z, m = Math.min(l, rt, t, bt);
        if (m === l) p.x = b.x0 - r; else if (m === rt) p.x = b.x1 + r; else if (m === t) p.z = b.z0 - r; else p.z = b.z1 + r;
      }
      moved = true;
    }
    for (const c of circles) {
      const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 1e-6;
      p.x = c.x + (dx / d) * rr; p.z = c.z + (dz / d) * rr;
      moved = true;
    }
    if (!moved) break;
  }
}

// 走一段：拆成不超过 8 厘米的小步，每步都推一次，跑得快也穿不了墙。
export function move(p, r, dx, dz, boxes, circles) {
  const len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / 0.08));
  for (let i = 0; i < n; i++) { p.x += dx / n; p.z += dz / n; pushOut(p, r, boxes, circles); }
}

// 射线 (ox, oz) + t·(dx, dz) 打到矩形的 t，打不到给 Infinity。
export function rayBox(ox, oz, dx, dz, b) {
  let tmin = -Infinity, tmax = Infinity;
  if (Math.abs(dx) < 1e-9) { if (ox < b.x0 || ox > b.x1) return Infinity; }
  else { const t1 = (b.x0 - ox) / dx, t2 = (b.x1 - ox) / dx; tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2)); }
  if (Math.abs(dz) < 1e-9) { if (oz < b.z0 || oz > b.z1) return Infinity; }
  else { const t1 = (b.z0 - oz) / dz, t2 = (b.z1 - oz) / dz; tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2)); }
  if (tmax < 0 || tmin > tmax) return Infinity;
  return Math.max(tmin, 0);
}

export function castRay(ox, oz, dx, dz, maxT, boxes) {
  let t = maxT;
  for (const b of boxes) { const h = rayBox(ox, oz, dx, dz, b); if (h < t) t = h; }
  return t;
}

// a 能不能直接看到 b（中间没有挡视线的东西）。
export function lineOfSight(a, b, boxes) {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
  if (d < 1e-6) return true;
  return castRay(a.x, a.z, dx / d, dz / d, d, boxes) >= d - 1e-6;
}

export const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
