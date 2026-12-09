// 程府夜里这一关：从起家富户大院的布局（plan.js）算出碰撞、挡视线的东西、躲藏处、要偷的东西、
// 家丁巡夜路线和睡觉的人。单位米；x 往东，z 往南。朝向和 people.js 一样：face 是绕 y 轴的角，正前方 (sin f, cos f)。
import { WALLS, STATIONS, SITE } from '../plan.js';

const C = SITE.compoundRect;   // 院墙围起来的那块：x 11.9–47.6，z 6.3–26.6

// 能走的地：院墙里面，加大门外一条路。
export const BOUNDS = { x0: C.x0 - 0.6, z0: C.z0 - 0.6, x1: C.x1 + 0.6, z1: C.z1 + 3.2 };

// ---------------------------------------------------------------------------- 门洞加宽
// 起家的门洞 0.7 米，放大了的小偷和家丁挤不过去。这一关里（只在这个页面的内存里，不动起家的数据）把门洞往两边撑开：
// 屋门 1.3 米、堂屋正门 1.6 米、大门 2.2 米；撑的时候离横着接过来的墙至少留 0.35 米，不和别的门洞叠上。
const DOOR_W = (w, d0, d1) => w.style === 'yard' ? 2.2 : d1 - d0 > 1.2 ? 1.6 : 1.3;
for (const w of WALLS) {
  // 和这道墙相接、方向垂直的墙，在这道墙上的位置
  const cross = WALLS.filter(o => o.axis !== w.axis && o.from <= w.at + 0.25 && o.to >= w.at - 0.25 && o.at > w.from && o.at < w.to).map(o => o.at);
  const doors = [...w.doors].sort((a, b) => a[0] - b[0]);
  doors.forEach((d, i) => {
    const want = DOOR_W(w, d[0], d[1]);
    if (d[1] - d[0] >= want) return;
    const m = (d[0] + d[1]) / 2;
    let lo = w.from + 0.35, hi = w.to - 0.35;
    for (const c of cross) { if (c <= d[0]) lo = Math.max(lo, c + 0.35); if (c >= d[1]) hi = Math.min(hi, c - 0.35); }
    if (i > 0) lo = Math.max(lo, doors[i - 1][1] + 0.4);
    if (i < doors.length - 1) hi = Math.min(hi, doors[i + 1][0] - 0.4);
    let a = m - want / 2, b = m + want / 2;
    if (a < lo) { b += lo - a; a = lo; }
    if (b > hi) { a -= b - hi; b = hi; }
    d[0] = Math.max(a, lo, Math.min(d[0], lo)); d[1] = Math.min(b, Math.max(hi, d[1]));
  });
}

// ---------------------------------------------------------------------------- 墙
// 屋墙（tall / low）在游戏里都是整面墙：low 只是为了镜头看得进屋画矮了。院墙也挡视线；篱笆只挡人。
export const SOLIDS = [], SIGHT = [];
export const WALL_RUNS = [];   // 每段墙（门洞之间）：画墙头用
for (const w of WALLS) {
  const t = Math.max(w.t ?? 0.2, 0.16);
  const cuts = [...w.doors].sort((a, b) => a[0] - b[0]);
  let a = w.from;
  const runs = [];
  for (const [d0, d1] of cuts) { if (d0 > a) runs.push([a, d0]); a = d1; }
  if (w.to > a) runs.push([a, w.to]);
  for (const [r0, r1] of runs) {
    // 门洞两边不加厚（画面上墙多出半个墙厚，碰撞不跟，门洞留足 0.7 米）
    const e0 = cuts.some(([, d1]) => Math.abs(d1 - r0) < 1e-3) ? 0 : t / 2;
    const e1 = cuts.some(([d0]) => Math.abs(d0 - r1) < 1e-3) ? 0 : t / 2;
    const b = w.axis === 'x'
      ? { x0: w.at - t / 2, x1: w.at + t / 2, z0: r0 - e0, z1: r1 + e1 }
      : { x0: r0 - e0, x1: r1 + e1, z0: w.at - t / 2, z1: w.at + t / 2 };
    SOLIDS.push(b);
    if (w.style !== 'fence') SIGHT.push(b);
    WALL_RUNS.push({ ...b, axis: w.axis, style: w.style, h: w.h ?? 0.55 });
  }
}
// 大门外那条路的边：左右和南边各一道看不见的墙。
for (const b of [
  { x0: BOUNDS.x0 - 1, x1: C.x0, z0: C.z1, z1: BOUNDS.z1 + 1 },
  { x0: C.x1, x1: BOUNDS.x1 + 1, z0: C.z1, z1: BOUNDS.z1 + 1 },
  { x0: BOUNDS.x0 - 1, x1: BOUNDS.x1 + 1, z0: BOUNDS.z1 - 0.2, z1: BOUNDS.z1 + 1 },
]) SOLIDS.push(b);

// ---------------------------------------------------------------------------- 家具
// 架子、柜子、屏风、带帐子的床、草垛、柴垛、假山这些比人高，挡视线；其余（桌椅、缸、花盆）只挡人。
const TALL = new Set(['qj_canopy_bed', 'qj_tall_cabinet', 'qj_bookshelf', 'qj_curio_shelf', 'qj_screen_carved', 'qj_screen_wall',
  'qj_clothes_rack', 'qj_haystack', 'qj_firewood_stack', 'qj_rockery']);
const TALL_TYPES = new Set(['woodpile', 'coop', 'canopy_bed']);
const SKIP = new Set(['grape_trellis', 'pavilion']);   // 葡萄架、亭子是顶棚，底下能走（亭子只算四根柱子）
const OUTSIDE = new Set(['riverside', 'bamboo_grove', 'field_ridge', 'hill_path', 'village_tree']);

export const footprint = st => {
  const turned = Math.abs(Math.sin(st.ry)) > 0.5;
  const [hw, hd] = turned ? [st.d / 2, st.w / 2] : [st.w / 2, st.d / 2];
  return { x0: st.x - hw, x1: st.x + hw, z0: st.z - hd, z1: st.z + hd };
};
for (const st of STATIONS) {
  if (OUTSIDE.has(st.room) || st.noBlock) continue;
  if (st.type === 'pavilion') {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = st.x + sx * (st.w / 2 - 0.15), z = st.z + sz * (st.d / 2 - 0.15);
      SOLIDS.push({ x0: x - 0.12, x1: x + 0.12, z0: z - 0.12, z1: z + 0.12 });
    }
    continue;
  }
  if (SKIP.has(st.type)) continue;
  const b = footprint(st);
  SOLIDS.push(b);
  if (TALL.has(st.model) || TALL_TYPES.has(st.type)) SIGHT.push(b);
}

// ---------------------------------------------------------------------------- 躲藏处
// 站到家具正面跟前按 E 钻进去。
const front = (st, gap = 0.32) => {
  const b = footprint(st), f = { x: Math.sin(st.ry), z: Math.cos(st.ry) };
  const reach = Math.abs(f.x) > 0.5 ? (b.x1 - b.x0) / 2 : (b.z1 - b.z0) / 2;
  return { x: st.x + f.x * (reach + gap), z: st.z + f.z * (reach + gap) };
};
const HIDE_NAMES = { qj_tall_cabinet: '大立柜', qj_haystack: '草垛', qj_firewood_stack: '柴垛', qj_rockery: '假山洞' };
export const HIDES = STATIONS.filter(st => HIDE_NAMES[st.model] && !OUTSIDE.has(st.room))
  .filter(st => st.model !== 'qj_firewood_stack' || st.ry === 0)
  .map(st => ({ name: HIDE_NAMES[st.model], station: st, ...front(st) }));

// ---------------------------------------------------------------------------- 要偷的东西
const find = (room, model) => STATIONS.find(s => s.room === room && s.model === model && (model !== 'qj_curio_shelf' || room !== 'hall' || s.x > 30));
const LOOT_DEFS = [
  { id: 'jewel', name: '首饰匣', where: '正房梳妆台上', st: find('bedroom', 'qj_dresser'), y: 0.95, value: 120, look: 'box' },
  { id: 'censer', name: '鎏金香炉', where: '堂屋长案上', st: find('hall', 'qj_long_altar'), y: 1.0, value: 80, look: 'censer' },
  { id: 'ruyi', name: '玉如意', where: '书房多宝格上', st: find('study', 'qj_curio_shelf'), y: 1.1, value: 150, look: 'ruyi' },
];
export const LOOT = LOOT_DEFS.map(d => {
  const at = front(d.st, 0.3);
  return { ...d, x: d.st.x, z: d.st.z, reach: at, face: d.st.ry };
});

// ---------------------------------------------------------------------------- 起点、出口
const gate = { x: 29.4, z: C.z1 };
export const START = { x: gate.x, z: C.z1 + 1.8, face: Math.PI };
export const EXIT = { x: gate.x, z: C.z1 + 1.9 };

// ---------------------------------------------------------------------------- 家丁巡夜
// 路线点之间实际怎么走由 main.js 用找路连起来。wait：停几秒；look：停着时左右张望多大角度；face：停下朝哪。
// back：走到这儿猛地转身往回看几秒再接着走（每圈同一个地方，地上不标）。
const N = Math.PI, S = 0, E = Math.PI / 2, W = -Math.PI / 2;
export const GUARDS = [
  {
    id: 'afu', name: '家丁 阿福', speed: 1.1,
    look: { skin: '#D9A880', hair: '#1E1814', top: '#8A7458', trim: '#5E4E3C', collar: '#E6DCC6', belt: '#B23A2E', bottom: '#3A332C', leggings: '#D8CFBC', shoe: '#1E1A18', hairStyle: 'wrap', wrap: '#4F72A0' },
    // 阿福管前院：大门 → 书房门 → 西屋门 → 堂屋门 → 绕过照壁回大门，绕正院西半边走一圈，都走在廊下和甬道上。
    // 正院东半边（堂屋门以东）他不去，那是留给玩家的空当。
    route: [
      { x: 29.4, z: 25.5, wait: 3, look: 0.7, face: S },     // 大门里头：看一眼门闩
      { x: 25.0, z: 25.0 },                                 // 贴着前院墙往西
      { x: 19.8, z: 22.6, wait: 2, look: 0.7, face: W },    // 书房门口：玉如意在里头
      { x: 19.8, z: 17.0 },                                 // 沿西边往北
      { x: 20.8, z: 14.0, wait: 2, look: 0.8, face: N },    // 西屋门口：老太爷老夫人睡着
      { x: 24.6, z: 14.0, back: 1.6 },                      // 沿廊往东，走开几步猛回头
      { x: 29.4, z: 14.0, wait: 2.5, look: 0.8, face: N },  // 堂屋门口：往里瞅
      { x: 29.4, z: 21.0 },                                 // 甬道直下
      { x: 31.4, z: 23.0 },                                 // 从照壁东边绕过去
      { x: 31.4, z: 25.0 },
    ],
  },
  {
    id: 'agui', name: '家丁 阿贵', speed: 1.0,
    look: { skin: '#E4B48C', hair: '#1E1814', top: '#62788C', trim: '#46566A', collar: '#E6DCC6', belt: '#2A2E34', bottom: '#2E333A', leggings: '#D8CFBC', shoe: '#1E1A18', hairStyle: 'wrap', wrap: '#9A5440' },
    // 阿贵管东边：正房门 → 钻篱笆缺口进后院 → 厢房门 → 出来下花园 → 井台 → 回正房门。去花园走东边一条，回来走西边一条。
    route: [
      { x: 37.4, z: 13.9, wait: 2.5, look: 0.8, face: N },  // 正房门口：老爷夫人和首饰匣
      { x: 41.3, z: 15.7 },                                 // 篱笆缺口
      { x: 44.4, z: 18.2, wait: 2, look: 0.9, face: E },    // 后院：看后墙和河边
      { x: 43.7, z: 14.2, wait: 2, look: 0.8, face: N },    // 厢房门口：小少爷
      { x: 41.3, z: 15.7 },                                 // 原路钻出缺口
      { x: 38.9, z: 17.0 },                                 // 从井和水缸中间穿过去
      { x: 38.9, z: 19.6 },
      { x: 40.2, z: 24.0, wait: 2.5, look: 0.9, face: S },  // 花园尽头：看院墙
      { x: 36.6, z: 22.4 },
      { x: 36.6, z: 17.8, back: 1.6 },                      // 回到井台，猛回头看花园
    ],
  },
];

// ---------------------------------------------------------------------------- 睡觉的人
// 一家五口睡在各自屋里：老爷夫人在正房，老太爷老夫人在西屋，小少爷在厢房。
const bedSpots = type => STATIONS.filter(s => s.type === type).flatMap(s => s.spots);
const canopies = STATIONS.filter(s => s.type === 'canopy_bed');
const bedIn = room => canopies.find(s => s.room === room)?.spots ?? [];
export const SLEEPERS = [
  { id: 'father', spot: bedIn('bedroom')[0] },
  { id: 'mother', spot: bedIn('bedroom')[1] },
  { id: 'grandpa', spot: bedIn('west_room')[0] },
  { id: 'grandma', spot: bedIn('west_room')[1] },
  { id: 'child', spot: bedSpots('child_bed')[0] },
].filter(s => s.spot);
