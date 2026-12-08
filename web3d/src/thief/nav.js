// 家里人追人、回路线用的找路：整块地划成 20 厘米的格子，离墙和家具不到一个身位的格子不能走，
// 在格子上跑 A*（八个方向，不切墙角），再把路拉直。

const CELL = 0.2;

// bounds：{ x0, z0, x1, z1 }，找路只在这块地里。
export function makeNav(solids, radius, { x0: X0, z0: Z0, x1: X1, z1: Z1 }) {
  const NX = Math.ceil((X1 - X0) / CELL), NZ = Math.ceil((Z1 - Z0) / CELL);
  const clear = radius + 0.04;
  const blocked = new Uint8Array(NX * NZ);
  const idx = (i, j) => j * NX + i;
  const centre = (i, j) => ({ x: X0 + (i + 0.5) * CELL, z: Z0 + (j + 0.5) * CELL });
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const c = centre(i, j);
    for (const b of solids) {
      const dx = c.x - Math.max(b.x0, Math.min(c.x, b.x1)), dz = c.z - Math.max(b.z0, Math.min(c.z, b.z1));
      if (dx * dx + dz * dz < clear * clear) { blocked[idx(i, j)] = 1; break; }
    }
  }
  const free = (i, j) => i >= 0 && j >= 0 && i < NX && j < NZ && !blocked[idx(i, j)];
  const cellOf = p => [Math.floor((p.x - X0) / CELL), Math.floor((p.z - Z0) / CELL)];
  function nearestFree([i, j]) {
    if (free(i, j)) return [i, j];
    for (let r = 1; r < 8; r++) for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++)
      if (free(i + di, j + dj)) return [i + di, j + dj];
    return [i, j];
  }
  // 两点连线上每 10 厘米取一点，都落在能走的格子里就算直通。
  function straight(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(d / 0.1));
    for (let k = 0; k <= n; k++) {
      const [i, j] = cellOf({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
      if (!free(i, j)) return false;
    }
    return true;
  }

  function findPath(from, to) {
    const [si, sj] = nearestFree(cellOf(from)), [ti, tj] = nearestFree(cellOf(to));
    const g = new Float32Array(NX * NZ).fill(Infinity), came = new Int32Array(NX * NZ).fill(-1), done = new Uint8Array(NX * NZ);
    const heap = [];   // [f, cell]，小顶堆
    const push = (f, c) => { heap.push([f, c]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    const h = (i, j) => Math.hypot(i - ti, j - tj);
    g[idx(si, sj)] = 0; push(h(si, sj), idx(si, sj));
    const goal = idx(ti, tj);
    while (heap.length) {
      const [, c] = pop();
      if (done[c]) continue; done[c] = 1;
      if (c === goal) break;
      const i = c % NX, j = (c / NX) | 0;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (!free(ni, nj) || (di && dj && (!free(i + di, j) || !free(i, j + dj)))) continue;
        const n = idx(ni, nj), ng = g[c] + (di && dj ? Math.SQRT2 : 1);
        if (ng < g[n]) { g[n] = ng; came[n] = c; push(ng + h(ni, nj), n); }
      }
    }
    if (came[goal] === -1 && goal !== idx(si, sj)) return null;
    const cells = [];
    for (let c = goal; c !== -1; c = came[c]) cells.push(centre(c % NX, (c / NX) | 0));
    cells.reverse();
    cells[cells.length - 1] = { x: to.x, z: to.z };
    // 拉直：从当前点能直通到的最远一点，跳过中间的格子。
    const out = [];
    let cur = { x: from.x, z: from.z }, k = 0;
    while (k < cells.length) {
      let far = k;
      for (let m = cells.length - 1; m > k; m--) if (straight(cur, cells[m])) { far = m; break; }
      out.push(cells[far]); cur = cells[far]; k = far + 1;
    }
    return out;
  }
  return { findPath, straight };
}
