// 布局直接读 Godot 的 pack（game/packs/qijia）：房间、门、篱笆、开局家具都和 Godot 一样。
// Godot 一格 0.7 米（art.json 的 iso.metres_per_cell）；格子 (x, y) → 世界 (x * M, y * M)，y 对应 z（往南）。
import ROOMS_JSON from '../../game/packs/qijia/rooms.json';
import OBJECTS_JSON from '../../game/packs/qijia/objects.json';
import PACK from '../../game/packs/qijia/pack.json';
import ART from '../../game/packs/qijia/art.json';
import { EXTRAS } from './extras-qijia.js';
import { RICH_STATIONS, EXTRAS_RICH } from './extras-rich.js';

// 两种模式：网址带 ?poor 是贫寒农家（只盖 Godot 里 built:true 的房间，一家五口睡一铺炕）；默认是富户大院：
// 所有房间都盖起来，Godot 的 props / start_objects 只留灶台水缸井鸡笼这类，富户家具按 extras-rich.js 的 RICH_STATIONS 摆。
export const RICH = typeof location !== 'undefined' && !new URLSearchParams(location.search).has('poor');   // 默认富户，?poor 是贫寒农家
// 富户模式下还留着的 Godot 自带家具（其余穷人家的：炕、饭桌、矮凳、供桌、石磨、晾衣绳、猪槽、谷堆……都不摆）
const RICH_KEEP = new Set(['stove', 'vat', 'cupboard', 'woodpile', 'well_head', 'coop', 'grape_trellis', 'stone_bench', 'threshold']);
// 富户模式下改了用处的房间（id 不变）
// 富户模式下屋子的台基高度（米）：正厅、正房最高，两边的屋子低一点，其余（灶间柴房、所有院子）贴地。贫寒模式全是 0。
const RICH_FLOOR_Y = { hall: 0.6, bedroom: 0.6, west_room: 0.45, side: 0.45, study: 0.45 };
let ROOMS_NOW = [];
// (x, z) 所在房间的地面高度（米），不在任何房间里是 0。sim.js 用它抬高人，house.js 用它抬高家具。
export const groundY = (x, z) => ROOMS_NOW.find(r => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1)?.floorY ?? 0;
const RICH_NAMES = { pigsty: '牛棚马厩', veg_plot: '花园', threshing: '偏院', bedroom: '正房', kitchen: '厨房', yard: '正院', coop_run: '后院' };

export const M = ART.iso?.metres_per_cell ?? 0.7;
const OBJ = Object.fromEntries(OBJECTS_JSON.map(o => [o.id, o]));
const R90 = Math.PI / 2;

// 每种物件上人用的位置：p 是相对物件中心的本地坐标（米，+z 是正面），ap 是走到哪里再坐/躺上去。
// y 是坐面/炕面高度，f 是人相对物件朝哪边，pose 是姿势。
function spotsFor(type, w, d) {
  const front = d / 2;
  // 走过去站的点（ap）要离家具边至少半格多，不然落进家具占的格子里（plan.js 给家具四周多占 0.15 米）。
  const sit = (x, z, f = 0, y = 0.45) => ({ p: [x, z], y, f, pose: 'sit', ap: [x, Math.max(z + 0.6, front + 0.55)] });
  const work = (x, f = Math.PI) => ({ p: [x, front + 0.45], y: 0, f, pose: 'work', ap: [x, front + 0.7] });
  switch (type) {
    // 一家人睡一铺炕：并排躺，头朝北墙。p 是身子中点（sim.js 的 place() 以身子中点放躺着的人），
    // 炕深 1.4 米、大人 1.65 米，中点放在炕中线稍往南，头顶刚碰到墙根，脚尖略出炕沿。
    // 五个人分 2.1 米宽：孩子（2 号位）在中间，人挨人 0.42 米。
    case 'kang': return [-0.84, -0.42, 0, 0.42, 0.84].map(x => ({ p: [x, 0.08], y: 0.55, f: 0, pose: 'lie', ap: [x, front + 0.5] }));
    case 'dining_table': return [
      ...[-0.45, 0.45].map(x => ({ p: [x, -0.62], y: 0.45, f: 0, pose: 'sit', ap: [x, -1.2] })),
      ...[-0.45, 0.45].map(x => ({ p: [x, 0.62], y: 0.45, f: Math.PI, pose: 'sit', ap: [x, 1.2] })),
    ];
    case 'stool': return [{ p: [0, 0], y: 0.4, f: 0, pose: 'sit', ap: [0, 0.6] }];
    case 'desk': return [{ p: [0, front + 0.35], y: 0.45, f: Math.PI, pose: 'desk', ap: [0, front + 0.8] }];
    case 'stove': return [work(-0.2)];
    case 'vat': return [work(0)];
    case 'keepsake_chest': return [{ p: [0, front + 0.4], y: 0, f: Math.PI, pose: 'work', ap: [0, front + 0.7] }];
    case 'altar': return [{ p: [0, front + 0.45], y: 0, f: Math.PI, pose: 'work', ap: [0, front + 0.7] }];
    case 'woodpile': return [work(-0.5), work(0.6)];
    case 'millstone': return [{ p: [0, front + 0.3], y: 0, f: Math.PI, pose: 'work', ap: [0, front + 0.6] }];
    case 'well_head': return [work(-0.3), work(0.4)];
    case 'clothesline': return [work(-0.7), work(0.7)];
    case 'grape_trellis': return [sit(-0.8, 0.2), sit(0, 0.2), sit(0.8, 0.2)];   // 坐在架子底下的小板凳上
    case 'threshold': return [sit(-w / 4, 0, 0, 0.18), sit(w / 4, 0, 0, 0.18)];
    case 'stone_bench': return [sit(-0.35, 0), sit(0.35, 0)];
    case 'coop': return [{ p: [0, front + 0.4], y: 0, f: Math.PI, pose: 'feed', ap: [0, front + 0.6] }];
    case 'grain_heap': return [work(-0.3), work(0.4)];
    // ---- 富户家具（extras-rich.js）。躺的：身子沿本地 x（床的长边），头朝本地 +x；床靠西墙（ry 90）时头朝北。
    case 'canopy_bed': return [-0.3, 0.3].map(z => ({ p: [0, z], y: 0.55, f: -R90, pose: 'lie', ap: [z * 1.2, front + 0.8] }));
    case 'child_bed': return [{ p: [0, 0], y: 0.45, f: -R90, pose: 'lie', ap: [0, front + 0.6] }];
    // 八仙桌：北边两把太师椅（上座，脸朝南），东西各一把，南边一个绣墩。人从椅子背后过去坐。
    case 'eight_table': return [
      ...[-0.33, 0.33].map(x => ({ p: [x, -0.68], y: 0.48, f: 0, pose: 'sit', ap: [x, -1.4] })),
      { p: [-0.72, 0], y: 0.48, f: R90, pose: 'sit', ap: [-1.4, 0] },
      { p: [0.72, 0], y: 0.48, f: -R90, pose: 'sit', ap: [1.4, 0] },
      { p: [0, 0.62], y: 0.45, f: Math.PI, pose: 'sit', ap: [0, 1.4] },
    ];
    case 'taishi_chair': return [{ p: [0, 0.02], y: 0.48, f: 0, pose: 'sit', ap: [0, front + 0.55] }];
    case 'long_altar': return [{ p: [0, front + 0.45], y: 0, f: Math.PI, pose: 'work', ap: [0, front + 0.7] }];
    // 书案、梳妆台、绣架：人坐在家具正面的椅子 / 绣墩上，脸朝家具
    case 'study_desk': return [{ p: [0, 0.33], y: 0.48, f: Math.PI, pose: 'desk', ap: [0, front + 0.55] }];
    case 'dresser': return [{ p: [0, 0.2], y: 0.45, f: Math.PI, pose: 'desk', ap: [0, front + 0.55] }];
    case 'embroidery_stand': return [{ p: [0, 0.3], y: 0.45, f: Math.PI, pose: 'desk', ap: [0, front + 0.5] }];
    case 'chess_table': return [
      { p: [-0.55, 0], y: 0.45, f: R90, pose: 'sit', ap: [-1.4, 0] },
      { p: [0.55, 0], y: 0.45, f: -R90, pose: 'sit', ap: [1.4, 0] },
    ];
    case 'stone_table_set': return [
      { p: [0, -0.62], y: 0.42, f: 0, pose: 'sit', ap: [0, -1.4] }, { p: [0, 0.62], y: 0.42, f: Math.PI, pose: 'sit', ap: [0, 1.4] },
      { p: [-0.62, 0], y: 0.42, f: R90, pose: 'sit', ap: [-1.4, 0] }, { p: [0.62, 0], y: 0.42, f: -R90, pose: 'sit', ap: [1.4, 0] },
    ];
    case 'fish_vat': return [-0.25, 0.25].map(x => ({ p: [x, front + 0.3], y: 0, f: Math.PI, pose: 'feed', ap: [x, front + 0.55] }));
    // 亭子（2.8×2.8，台基 0.45 高）：沿西、北、东三面栏杆坐（坐面 0.45 + 台基 0.45），从南面台阶前上去。
    case 'pavilion': return [
      { p: [-1.0, 0.1], y: 0.9, f: R90, pose: 'sit', ap: [-0.7, front + 0.35] },
      { p: [0, -1.0], y: 0.9, f: 0, pose: 'sit', ap: [0, front + 0.35] },
      { p: [1.0, 0.1], y: 0.9, f: -R90, pose: 'sit', ap: [0.7, front + 0.35] },
    ];
    // 洗澡：坐进盆 / 桶正中，脸朝正面，水面盖到胸口。y 是屁股离地的高度（桶底板上面）。从正面（富户浴桶前有踏脚凳）跨进去。
    case 'bath_tub': return [{ p: [0, 0.02], y: 0.06, f: 0, pose: 'bathe', ap: [0, front + 0.5] }];
    case 'bath_barrel': return [{ p: [0, 0.02], y: 0.1, f: 0, pose: 'bathe', ap: [0, front + 0.75] }];
    case 'birdcage': return [{ p: [0, 0.55], y: 0, f: Math.PI, pose: 'feed', ap: [0, 0.8] }];
    // 不摆东西、只站一个人的地方
    case 'garden_walk': case 'dog_walk': return [{ p: [0, 0], y: 0, f: 0, pose: 'stand', ap: [0, 0.01] }];
    case 'taiji': return [{ p: [0, 0], y: 0, f: 0, pose: 'work', ap: [0, 0.01] }];
    case 'cat_play': case 'feed_horse': return [{ p: [0, 0], y: 0, f: 0, pose: 'feed', ap: [0, 0.01] }];
    default: return [];
  }
}

export function fromPack() {
  const site = PACK.site;
  const isBuilt = r => !!r && (r.built || RICH);
  const built = ROOMS_JSON.filter(isBuilt);
  const rect = r => ({ x0: r.x * M, z0: r.y * M, x1: (r.x + r.w) * M, z1: (r.y + r.h) * M });
  const ROOMS = built.map(r => ({ id: r.id, name: (RICH && RICH_NAMES[r.id]) || r.name, ...rect(r), outdoor: !!r.outdoor, outside: !!r.outside, floor: r.floor, floorY: RICH ? RICH_FLOOR_Y[r.id] ?? 0 : 0 }));
  ROOMS_NOW = ROOMS;
  const indoor = built.filter(r => !r.outdoor);

  // ---- 墙：按格子边算。屋子四面都有墙；院落外框没被屋子占的地方是院墙。
  // 一段格子边：key = 轴|位置|序号。plus = 这段边的「+」一侧（东或南）是屋里，minus = 「-」一侧是屋里。
  const edges = new Map();
  const mark = (axis, at, i, side, kind) => {
    const k = `${axis}|${at}|${i}`;
    const e = edges.get(k) ?? { axis, at, i, plus: false, minus: false, kind };
    e[side] = true; if (kind === 'house') e.kind = 'house';
    edges.set(k, e);
  };
  for (const r of indoor) {
    for (let i = r.x; i < r.x + r.w; i++) { mark('z', r.y, i, 'plus', 'house'); mark('z', r.y + r.h, i, 'minus', 'house'); }
    for (let j = r.y; j < r.y + r.h; j++) { mark('x', r.x, j, 'plus', 'house'); mark('x', r.x + r.w, j, 'minus', 'house'); }
  }
  const c = site.compound;
  for (let i = c.x; i < c.x + c.w; i++) { mark('z', c.y, i, 'plus', 'yard'); mark('z', c.y + c.h, i, 'minus', 'yard'); }
  for (let j = c.y; j < c.y + c.h; j++) { mark('x', c.x, j, 'plus', 'yard'); mark('x', c.x + c.w, j, 'minus', 'yard'); }
  for (const f of site.fences ?? []) {
    if (f.room && !built.some(r => r.id === f.room)) continue;
    const axis = f.along === 'x' ? 'z' : 'x', at = f.along === 'x' ? f.y : f.x, s0 = f.along === 'x' ? f.x : f.y;
    for (let i = s0; i < s0 + f.len; i++) if (!edges.has(`${axis}|${at}|${i}`)) edges.set(`${axis}|${at}|${i}`, { axis, at, i, plus: true, minus: true, kind: 'fence' });
  }
  // 高墙：屋子最靠北、靠西的那一层（「-」一侧不是屋里）；其余矮墙，镜头看得进屋。
  const style = e => e.kind === 'fence' ? 'fence' : e.kind === 'yard' ? 'yard' : (e.plus && !e.minus ? 'tall' : 'low');
  const runs = new Map();
  for (const e of edges.values()) {
    const k = `${e.axis}|${e.at}|${style(e)}`;
    (runs.get(k) ?? runs.set(k, []).get(k)).push(e.i);
  }
  const doors = (site.doors ?? []).map(d => ({ axis: d.along === 'x' ? 'z' : 'x', at: d.along === 'x' ? d.y : d.x, from: d.along === 'x' ? d.x : d.y, len: d.len }));
  const WALLS = [];
  for (const [k, list] of runs) {
    const [axis, atS, st] = k.split('|'), at = +atS;
    list.sort((a, b) => a - b);
    let a = list[0];
    for (let n = 1; n <= list.length; n++) {
      if (n < list.length && list[n] === list[n - 1] + 1) continue;
      const b = list[n - 1] + 1;
      const ds = doors.filter(d => d.axis === axis && d.at === at && d.from < b && d.from + d.len > a)
        .map(d => [Math.max(a, d.from) * M, Math.min(b, d.from + d.len) * M]);
      WALLS.push({ axis, at: at * M, from: a * M, to: b * M, doors: ds, tall: st === 'tall', style: st,
        h: { tall: 3.0, low: 0.55, yard: 1.3, fence: 0.8 }[st], t: st === 'fence' ? 0.08 : st === 'yard' ? 0.3 : 0.2 });
      if (n < list.length) a = list[n];
    }
  }

  // ---- 家具：房间里自带的 + 开局摆的。都按「靠北墙、正面朝南」摆，长边沿 x。
  const STATIONS = [];
  const place = (type, room, px, py) => {
    const o = OBJ[type]; if (!o || (RICH && !RICH_KEEP.has(type))) return;
    const w = o.w * M, d = o.h * M;
    STATIONS.push({ type, name: o.name, room: room.id, x: (room.x + px) * M + w / 2, z: (room.y + py) * M + d / 2, w, d, ry: 0,
      outdoor: !!room.outdoor, spots: spotsFor(type, w, d) });
  };
  for (const r of built) for (const p of r.props ?? []) place(p.type, r, p.x, p.y);
  const byId = Object.fromEntries(ROOMS_JSON.map(r => [r.id, r]));
  for (const s of PACK.start_objects ?? []) if (isBuilt(byId[s.room])) place(s.type, byId[s.room], s.x, s.y);
  // 门槛：Godot 摆在大门往北 3 格的院子里，这里挪进院门门洞，宽度和门一样，人从上面跨过去（不挡路）。
  // 正面朝北（院里），坐在门槛上的人脸朝院子，从院里走过去坐。
  const sill = STATIONS.find(s => s.type === 'threshold');
  const gateDoor = (site.doors ?? []).filter(d => d.along === 'x' && d.y === c.y + c.h).sort((a, b) => b.len - a.len)[0];
  if (sill && gateDoor) {
    const w = gateDoor.len * M - 0.32, d = 0.36;   // 门框往里收了 0.16（theme-qijia 的 gatehouse），门槛跟门洞一样宽
    Object.assign(sill, { x: (gateDoor.x + gateDoor.len / 2) * M, z: gateDoor.y * M - 0.05, w, d, ry: Math.PI, noBlock: true, spots: spotsFor('threshold', w, d) });
  }

  // 生活摆设（extras-qijia.js）：没有座位的「家具」，挡路的参与寻路格子。
  for (const e of RICH ? EXTRAS_RICH : EXTRAS) {
    const r = byId[e.room]; if (!isBuilt(r)) continue;
    const ry = ((e.ry ?? 0) * Math.PI) / 180, turned = Math.abs(Math.sin(ry)) > 0.5;
    const W = e.w * M, Dd = e.h * M;
    const w = turned ? Dd : W, d = turned ? W : Dd;   // 物件本地的宽、深（没转之前）
    STATIONS.push({ type: e.type ?? 'extra', model: e.model, s: e.s ?? 1, y0: e.y0 ?? 0, hue: e.hue, noBlock: e.block === false, room: r.id,
      x: (r.x + e.x) * M + W / 2, z: (r.y + e.y) * M + Dd / 2, w, d, ry, outdoor: !!r.outdoor, spots: e.type ? spotsFor(e.type, w, d) : [] });
  }

  // 富户家具（extras-rich.js）：按房间里的米摆，写了 type 的有人用的位置。
  if (RICH) for (const e of RICH_STATIONS) {
    const r = byId[e.room]; if (!r) continue;
    const ry = ((e.ry ?? 0) * Math.PI) / 180;
    const spots = e.type ? spotsFor(e.type, e.w, e.d) : [];
    if (e.face != null) for (const sp of spots) sp.f = e.face;
    STATIONS.push({ type: e.type ?? 'extra', model: e.model, s: e.s ?? 1, y0: e.y0 ?? 0, hue: e.hue, noBlock: e.block === false, room: r.id,
      x: r.x * M + e.x, z: r.y * M + e.z, w: e.w, d: e.d, ry, outdoor: !!r.outdoor, spots });
  }

  // 饭桌两条长凳坐四个人，第五个人坐矮凳。Godot 开局把矮凳摆在堂屋西南角，离饭桌六米，
  // 吃饭时孩子一个人坐在墙角；这里把它挪到饭桌西头，人朝东对着桌子。
  const table = STATIONS.find(s => s.type === 'dining_table'), stool = STATIONS.find(s => s.type === 'stool');
  if (table && stool) {
    stool.x = table.x - table.w / 2 - stool.w / 2 - 0.05; stool.z = table.z;
    stool.spots = [{ p: [0.05, 0], y: 0.4, f: R90, pose: 'sit', ap: [-0.65, 0] }];
  }

  return {
    id: 'pack', W: site.w * M, D: site.h * M, HOUSE_D: null, CELL: M, ROOMS, WALLS, STATIONS,
    site: { ...site, M, compoundRect: rect(c), rich: RICH, unbuilt: ROOMS_JSON.filter(r => !isBuilt(r)).map(r => ({ id: r.id, name: r.name, ...rect(r), outdoor: !!r.outdoor })) },
  };
}
