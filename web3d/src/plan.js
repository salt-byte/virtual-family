// 布局：房间、墙和门、家具位置（station）和人用的位置（spot），加一张走路用的格子。
// 默认读 Godot 的 game/packs/qijia（plan-pack.js），网址加 ?old 用原来那座房子（plan-legacy.js）。
// 单位米；x 往东，z 往南（离镜头越近 z 越大）。
import { legacy } from './plan-legacy.js';
import { fromPack, groundY as packGroundY } from './plan-pack.js';

export const OLD = new URLSearchParams(location.search).has('old');
const L = OLD ? legacy() : fromPack();
export const { W, D, HOUSE_D, CELL, ROOMS, WALLS, STATIONS } = L;
export const SITE = L.site ?? null;
// (x, z) 处地面高度（米）：富户模式下屋子有台基（plan-pack.js 的 floorY），其余都是 0。
export const groundY = OLD ? () => 0 : packGroundY;
const NX = Math.round(W / CELL), NZ = Math.round(D / CELL);
export const rot = (ry, x, z) => [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];

// Station spots in world space.
for (const st of STATIONS) {
  st.spots.forEach((s, i) => {
    const [px, pz] = rot(st.ry, s.p[0], s.p[1]);
    const [ax, az] = rot(st.ry, s.ap[0], s.ap[1]);
    s.world = { x: st.x + px, z: st.z + pz, y: s.y, face: st.ry + s.f };
    s.approach = { x: st.x + ax, z: st.z + az };
    if (s.edge) { const [ex, ez] = rot(st.ry, s.edge[0], s.edge[1]); s.edgeWorld = { x: st.x + ex, z: st.z + ez, face: st.ry }; }
    s.station = st; s.id = `${st.type}@${st.x},${st.z}#${i}`;
  });
}
export const spotsOf = type => STATIONS.filter(s => s.type === type).flatMap(s => s.spots);

// ---------------------------------------------------------------------------- walking grid
const blocked = new Uint8Array(NX * NZ);
const idx = (i, j) => j * NX + i;
export const cellOf = (x, z) => [Math.min(NX - 1, Math.max(0, Math.floor(x / CELL))), Math.min(NZ - 1, Math.max(0, Math.floor(z / CELL)))];
const centre = (i, j) => ({ x: (i + 0.5) * CELL, z: (j + 0.5) * CELL });

for (const st of STATIONS) {
  if (st.noBlock) continue;
  const [hw, hd] = Math.abs(Math.sin(st.ry)) > 0.5 ? [st.d / 2, st.w / 2] : [st.w / 2, st.d / 2];
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const c = centre(i, j);
    if (Math.abs(c.x - st.x) < hw + 0.15 && Math.abs(c.z - st.z) < hd + 0.15) blocked[idx(i, j)] = 1;
  }
}

// Does a step from cell a to neighbouring cell b go through a wall?
// Only straight steps (one of i, j changes); diagonal steps are checked as their two halves.
function wallBetween(ai, aj, bi, bj) {
  if (ai !== bi && aj !== bj) return wallBetween(ai, aj, bi, aj) || wallBetween(bi, aj, bi, bj) ||
    wallBetween(ai, aj, ai, bj) || wallBetween(ai, bj, bi, bj);
  const axis = ai !== bi ? 'x' : 'z';
  const line = (axis === 'x' ? Math.max(ai, bi) : Math.max(aj, bj)) * CELL;
  const along = ((axis === 'x' ? aj : ai) + 0.5) * CELL;
  for (const w of WALLS) {
    if (w.axis !== axis || Math.abs(w.at - line) > 1e-4 || along < w.from || along > w.to) continue;
    if (w.doors.some(([a, b]) => along > a && along < b)) continue;
    return true;
  }
  return false;
}
const free = (i, j) => i >= 0 && j >= 0 && i < NX && j < NZ && !blocked[idx(i, j)];

function nearestFree(i, j) {
  if (free(i, j)) return [i, j];
  for (let r = 1; r < 6; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++)
    if (free(i + di, j + dj)) return [i + di, j + dj];
  return [i, j];
}

// A* over the grid, eight ways, no cutting corners or walls; then pulled straight where it can.
export const pathStats = { calls: 0, fails: 0, fallbacks: [] };
export function findPath(from, to) {
  pathStats.calls++;
  const [si, sj] = nearestFree(...cellOf(from.x, from.z));
  const [ti, tj] = nearestFree(...cellOf(to.x, to.z));
  const g = new Float32Array(NX * NZ).fill(Infinity), came = new Int32Array(NX * NZ).fill(-1);
  const open = [[0, si, sj]]; g[idx(si, sj)] = 0;
  const h = (i, j) => Math.hypot(i - ti, j - tj);
  while (open.length) {
    let b = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[b][0]) b = k;
    const [, i, j] = open.splice(b, 1)[0];
    if (i === ti && j === tj) break;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (!free(ni, nj) || wallBetween(i, j, ni, nj)) continue;
      if (di && dj && (!free(i + di, j) || !free(i, j + dj) || wallBetween(i, j, i + di, j) || wallBetween(i, j, i, j + dj) || wallBetween(i + di, j, ni, nj) || wallBetween(i, j + dj, ni, nj))) continue;
      const ng = g[idx(i, j)] + (di && dj ? 1.414 : 1);
      if (ng < g[idx(ni, nj)]) { g[idx(ni, nj)] = ng; came[idx(ni, nj)] = idx(i, j); open.push([ng + h(ni, nj), ni, nj]); }
    }
  }
  const cells = [];
  for (let c = idx(ti, tj); c !== -1; c = came[c]) { cells.push([c % NX, Math.floor(c / NX)]); if (c === idx(si, sj)) break; }
  if (cells.at(-1)?.[0] !== si || cells.at(-1)?.[1] !== sj) {   // no way: walk straight
    pathStats.fails++;
    if (pathStats.fallbacks.length < 50) pathStats.fallbacks.push({ from: { x: from.x, z: from.z }, to: { x: to.x, z: to.z } });
    return [to];
  }
  cells.reverse();
  // String-pull: skip cells while the straight line stays on free cells and through no wall.
  const pts = [cells[0]];
  let k = 0;
  while (k < cells.length - 1) {
    let far = k + 1;
    for (let m = cells.length - 1; m > k + 1; m--) if (clear(cells[k], cells[m])) { far = m; break; }
    pts.push(cells[far]); k = far;
  }
  const out = pts.slice(1).map(([i, j]) => centre(i, j));
  out.push({ x: to.x, z: to.z });
  // 拉直是从格子中心算的；人其实站在格子里任意一点（刚起身、半路改主意），头一段从人站的地方直走
  // 可能擦过门框或家具角，不保险就先回到本格中心。最后一段到目标点同理。
  if (!legClear(from, out[0])) out.unshift(centre(si, sj));
  if (out.length > 1 && !legClear(out.at(-2), to)) out.splice(out.length - 1, 0, centre(ti, tj));
  return out;
}

// 两个格子中心连线真按几何算一遍：过墙的地方要落在门洞里，离门框至少 MARGIN（人有肩宽）。
// 只按格子走一遍会漏掉「斜着擦过门框」：线从门洞那格旁边的格子穿过墙线。
const MARGIN = 0.15;
function throughDoors(a, b) {
  return throughDoorsXY((a[0] + 0.5) * CELL, (a[1] + 0.5) * CELL, (b[0] + 0.5) * CELL, (b[1] + 0.5) * CELL);
}
function throughDoorsXY(ax, az, bx, bz) {
  for (const w of WALLS) {
    const [pa, pb, qa, qb] = w.axis === 'x' ? [ax, bx, az, bz] : [az, bz, ax, bx];
    if ((pa - w.at) * (pb - w.at) >= 0) continue;
    const q = qa + (qb - qa) * (w.at - pa) / (pb - pa);
    if (q < w.from - MARGIN || q > w.to + MARGIN) continue;
    if (!w.doors.some(([d0, d1]) => q > d0 + MARGIN && q < d1 - MARGIN)) return false;
  }
  return true;
}

function legClear(a, b) {
  const ac = cellOf(a.x, a.z), bc = cellOf(b.x, b.z);
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1);
  for (let s = 1; s < n; s++) {
    const t = s / n, [i, j] = cellOf(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    if (!free(i, j) && !(i === ac[0] && j === ac[1]) && !(i === bc[0] && j === bc[1])) return false;
  }
  return throughDoorsXY(a.x, a.z, b.x, b.z);
}

function clear(a, b) {
  if (!throughDoors(a, b)) return false;
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 3);
  let [pi, pj] = a;
  for (let s = 1; s <= n; s++) {
    const t = s / n;
    const i = Math.round(a[0] + (b[0] - a[0]) * t), j = Math.round(a[1] + (b[1] - a[1]) * t);
    if (i === pi && j === pj) continue;
    if (!free(i, j) || wallBetween(pi, pj, i, j)) return false;
    if (i !== pi && j !== pj && (!free(pi, j) || !free(i, pj) || wallBetween(pi, pj, pi, j) || wallBetween(pi, pj, i, pj))) return false;
    pi = i; pj = j;
  }
  return true;
}

// 走过去站的点（approach）要落在空格子里、和座位在墙的同一边；布局数据没摆好时就近挪到合格的格子里
// （旧布局的沙发前站点被茶几占了、桌头座位的站点穿过墙落在厨房里）。
for (const st of STATIONS) for (const s of st.spots) {
  const a = s.approach, w = s.world;
  const ok = (x, z) => { const [i, j] = cellOf(x, z); return free(i, j) && throughDoorsXY(x, z, w.x, w.z); };
  if (ok(a.x, a.z)) continue;
  const [ci, cj] = cellOf(a.x, a.z);
  let best = null;
  for (let di = -3; di <= 3; di++) for (let dj = -3; dj <= 3; dj++) {
    const i = ci + di, j = cj + dj, c = centre(i, j);
    if (i < 0 || j < 0 || i >= NX || j >= NZ || !ok(c.x, c.z)) continue;
    // 格子里离原站点最近的一点（离格子边留 0.05）
    const p = { x: Math.min(c.x + CELL / 2 - 0.05, Math.max(c.x - CELL / 2 + 0.05, a.x)), z: Math.min(c.z + CELL / 2 - 0.05, Math.max(c.z - CELL / 2 + 0.05, a.z)) };
    if (!throughDoorsXY(p.x, p.z, w.x, w.z)) continue;
    const dd = Math.hypot(p.x - a.x, p.z - a.z);
    if (!best || dd < best.dd) best = { ...p, dd };
  }
  if (best) { s.approach = { x: best.x, z: best.z }; s.movedApproach = true; }
}

// 调试：无界面跑测（tools/simcheck.mjs）从这里读墙、家具和寻路统计。
export const isFree = (x, z) => { const [i, j] = cellOf(x, z); return free(i, j); };
export const crossesWall = (a, b) => { const [ai, aj] = cellOf(a.x, a.z), [bi, bj] = cellOf(b.x, b.z); return wallBetween(ai, aj, bi, bj); };
if (typeof window !== 'undefined') window.__vfPlan = { W, D, CELL, ROOMS, WALLS, STATIONS, SITE, OLD, findPath, pathStats, isFree, cellOf, crossesWall };
