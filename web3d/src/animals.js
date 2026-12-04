// 牲口和宠物：牛、马、狗、猫、画眉鸟笼（模型 tools/blender/build_qj_animals.py → public/models/qj_*.glb）。
// main.js 每次 load() 之后调 addAnimals(world, theme, scene)，每帧调 tickAnimals(list, dt, clock)：
// dt 是实际秒（暂停时 0），clock 是一天里的游戏分钟 0..1440。动物直接挂在 scene 上，不进 world.group（那个会被合并成静态网格）。
//
// 每只动物一个 glb，里面是命名的子节点，原点在关节上：body → head（→ jaw / ear_l / ear_r）、tail、leg_fl / leg_fr / leg_bl / leg_br；
// 鸟笼是 cage、bird（→ bird_head、bird_tail、wing_l、wing_r）。动画只转这些节点、挪 body 和整只的位置，不 traverse 场景。
// 模型本地朝 +z；绕 x 转正角 = 头低下 / 腿往后摆，绕 x 转负角 = 抬起来；rotation.y 正角 = 往自己左边扭。
//
// 两种模式：
//   富户（?rich）：猪圈那块地改成牛棚马厩（qj_stable 在西、qj_cattle_shed 在东，都靠北边篱笆），牛马朝南站在棚檐下，
//                  马低头吃门前料槽，牛低头吃棚前那堆干草；狗、猫在院子里；堂屋门口两边各一个鸟笼架挂一只画眉。
//   贫寒（默认）：猪圈没盖，不放牛棚马厩和牛马，不挂鸟笼；只有一条黄狗、一只狸花猫（穷人家也养）。
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ROOMS, SITE, STATIONS, findPath, isFree, groundY, rot } from './plan.js';
import { RICH } from './plan-pack.js';

const floorAt = (x, z) => groundY(x, z);

const loader = new GLTFLoader();
const cache = new Map();
const load = id => {
  if (!cache.has(id)) cache.set(id, loader.loadAsync(`${import.meta.env.BASE_URL}models/${id}.glb`).then(g => g.scene));
  return cache.get(id);
};
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const isNight = c => c >= 21 * 60 || c < 6 * 60;
const QUAD = ['body', 'head', 'jaw', 'ear_l', 'ear_r', 'tail', 'leg_fl', 'leg_fr', 'leg_bl', 'leg_br'];
const BIRD = ['cage', 'bird', 'bird_head', 'bird_tail', 'wing_l', 'wing_r'];

// 放一个模型：先挂一个空组占位，glb 到了再 clone 进去，按名字找到关节节点（只在加载时找一次）。
function spawn(scene, id, names, { x = 0, y = 0, z = 0, ry = 0 } = {}) {
  const root = new THREE.Group();
  root.position.set(x, y, z); root.rotation.y = ry;
  scene.add(root);
  const a = { id, root, J: null, rest: null };
  load(id).then(src => {
    if (!root.parent) return;   // 已经换场景了
    const m = src.clone(true);
    m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    root.add(m);
    if (names) {
      a.J = {}; a.rest = {};
      for (const n of names) { const o = m.getObjectByName(n); if (o) { a.J[n] = o; a.rest[n] = o.position.clone(); } }
    }
  }).catch(e => console.warn('animal', id, e));
  return a;
}

// 姿势参数往目标值平滑靠拢（指数衰减），切姿势不跳。
function ease(cur, tgt, dt, k = 3) {
  const f = 1 - Math.exp(-k * dt);
  for (const key in tgt) cur[key] = (cur[key] ?? tgt[key]) + (tgt[key] - (cur[key] ?? tgt[key])) * f;
}

// 四足动物的公共摆法：p = { by 身子上下, bp 身子俯仰, lf 前腿, lb 后腿, hx 低头, hy 扭头, tx/tz 尾巴 }，
// walk = 走路摆腿的幅度（0..1），phase = 步伐相位。走路是对角步：左前和右后同相。
function poseQuad(a, p, walk, phase, swing) {
  const J = a.J, R = a.rest;
  J.body.position.y = R.body.y + p.by;
  J.body.rotation.x = p.bp;
  const s = Math.sin(phase) * swing * walk, c = Math.sin(phase + Math.PI) * swing * walk;
  J.leg_fl.rotation.x = p.lf + s; J.leg_br.rotation.x = p.lb + s * 0.9;
  J.leg_fr.rotation.x = p.lf + c; J.leg_bl.rotation.x = p.lb + c * 0.9;
  J.head.rotation.x = p.hx; J.head.rotation.y = p.hy;
  if (J.tail) { J.tail.rotation.x = p.tx; J.tail.rotation.z = p.tz; }
}

// 沿寻路点走：每帧往下一个点挪，朝向慢慢转过去。到了返回 true。
function walkAlong(a, dt, speed, turn = 5) {
  const r = a.root, tgt = a.path[0];
  if (!tgt) return true;
  const dx = tgt.x - r.position.x, dz = tgt.z - r.position.z, d = Math.hypot(dx, dz);
  const want = Math.atan2(dx, dz);
  r.rotation.y += clamp(angDiff(r.rotation.y, want), -turn * dt, turn * dt);
  const facing = Math.abs(angDiff(r.rotation.y, want)) < 1.2 ? 1 : 0.3;   // 掉头时先原地转
  const step = Math.min(d, speed * dt * facing);
  if (d > 1e-4) { r.position.x += (dx / d) * step; r.position.z += (dz / d) * step; }
  r.position.y = floorAt(r.position.x, r.position.z);
  if (d - step < 0.03) a.path.shift();
  return a.path.length === 0;
}

// ============================================================================ 场地
const roomRect = id => ROOMS.find(r => r.id === id) ?? SITE?.unbuilt?.find(r => r.id === id) ?? null;
// 房间里随机一个空地（离房间边至少 m 米、不压家具）。
function freeSpot(ids, m = 0.6, near = null, minD = 0) {
  const rooms = ids.map(roomRect).filter(Boolean);
  for (let k = 0; k < 60 && rooms.length; k++) {
    const r = pick(rooms);
    const x = rand(r.x0 + m, r.x1 - m), z = rand(r.z0 + m, r.z1 - m);
    if (!isFree(x, z) || !isFree(x + 0.3, z) || !isFree(x - 0.3, z) || !isFree(x, z + 0.3) || !isFree(x, z - 0.3)) continue;
    if (near && Math.hypot(x - near.x, z - near.z) < minD) continue;
    return { x, z };
  }
  return null;
}
// 院门：院落外框南墙上最宽的那个门洞。
function gateDoor() {
  const c = SITE?.compoundRect;
  if (!c) return { x: 29.4, z: 26.6 };
  const M = SITE.M ?? 0.7;
  const d = (SITE.doors ?? []).filter(d => d.along === 'x' && Math.abs(d.y * M - c.z1) < 1e-3).sort((a, b) => b.len - a.len)[0];
  return d ? { x: (d.x + d.len / 2) * M, z: d.y * M } : { x: 29.4, z: c.z1 };
}

// ============================================================================ 牛：拴在牛棚前，低头吃草、抬头张望、反刍；尾巴甩、耳朵抖
function cowTick(a, dt, clock, T) {
  const s = a.s;
  s.left -= dt;
  if (s.left <= 0) {
    const night = isNight(clock);
    s.state = night ? pick(['doze', 'doze', 'chew']) : pick(['graze', 'graze', 'graze', 'look', 'chew']);
    s.left = { graze: rand(6, 14), look: rand(3, 6), chew: rand(5, 10), doze: rand(10, 20) }[s.state];
    s.yaw = s.state === 'look' ? rand(-0.6, 0.6) : rand(-0.15, 0.15);
  }
  const tgt = {
    graze: { hx: 1.08, hy: s.yaw * 0.4 }, look: { hx: -0.12, hy: s.yaw }, chew: { hx: 0.2, hy: s.yaw }, doze: { hx: 0.45, hy: 0.1 },
  }[s.state];
  ease(s.p, { by: 0, bp: 0, lf: 0, lb: 0, tx: 0.05, ...tgt }, dt, s.state === 'look' ? 2.2 : 1.4);
  // 吃草时头还会小幅拱一拱
  if (s.state === 'graze') { s.p.hx += Math.sin(T * 2.1) * 0.02; s.p.hy += Math.sin(T * 0.9) * 0.05; }
  // 尾巴：平时慢慢晃，偶尔一阵猛甩（赶苍蝇）
  if (Math.random() < dt * 0.12) s.swish = 1.6;
  s.swish = Math.max(0, s.swish - dt);
  s.p.tz = Math.sin(T * 1.3) * 0.12 + Math.sin(T * 7.5) * 0.55 * Math.min(1, s.swish);
  s.p.tx = 0.05 + Math.abs(Math.sin(T * 7.5)) * 0.15 * Math.min(1, s.swish);
  poseQuad(a, s.p, 0, 0, 0);
  // 嚼：吃草和反刍时下巴左右磨
  const chew = s.state === 'doze' ? 0 : 1;
  a.J.jaw.rotation.x = chew * (0.06 + 0.06 * Math.sin(T * 9));
  a.J.jaw.rotation.y = chew * Math.sin(T * 4.5) * 0.12;
  // 耳朵：随机抖一下
  earFlick(a, s, dt, 0.25);
  // 呼吸
  a.J.body.position.y += Math.sin(T * 1.4) * 0.006;
}

function earFlick(a, s, dt, rate) {
  for (const e of ['ear_l', 'ear_r']) {
    if (Math.random() < dt * rate) s[e] = 0.35;
    s[e] = Math.max(0, (s[e] ?? 0) - dt);
    const k = s[e] > 0 ? Math.sin((s[e] / 0.35) * Math.PI) : 0;
    a.J[e].rotation.x = -k * 0.5;
    a.J[e].rotation.z = (e === 'ear_l' ? 1 : -1) * k * 0.25;
  }
}

// ============================================================================ 马：拴在马厩门前，低头吃料槽、抬头、甩头、跺脚
function horseTick(a, dt, clock, T) {
  const s = a.s;
  s.left -= dt;
  if (s.left <= 0) {
    const night = isNight(clock);
    s.state = night ? pick(['doze', 'doze', 'look']) : pick(['eat', 'eat', 'look', 'look', 'toss']);
    s.left = { eat: rand(5, 12), look: rand(3, 7), toss: 1.2, doze: rand(10, 20) }[s.state];
    s.yaw = rand(-0.5, 0.5);
  }
  const tgt = {
    eat: { hx: 1.25, hy: 0.05 }, look: { hx: 0.0, hy: s.yaw }, doze: { hx: 0.55, hy: 0.05 },
    toss: { hx: -0.35 + Math.sin(T * 9) * 0.15, hy: Math.sin(T * 6) * 0.2 },
  }[s.state];
  ease(s.p, { by: 0, bp: 0, lf: 0, lb: 0, tx: 0.1, ...tgt }, dt, s.state === 'toss' ? 5 : 1.6);
  if (s.state === 'eat') s.p.hx += Math.sin(T * 2.5) * 0.03;
  if (Math.random() < dt * 0.15) s.swish = 1.4;
  s.swish = Math.max(0, s.swish - dt);
  s.p.tz = Math.sin(T * 1.1) * 0.1 + Math.sin(T * 6.5) * 0.45 * Math.min(1, s.swish);
  s.p.tx = 0.1 + Math.abs(Math.sin(T * 6.5)) * 0.25 * Math.min(1, s.swish);
  poseQuad(a, s.p, 0, 0, 0);
  // 跺脚：隔一阵子抬一只蹄子跺一下
  if (!s.stomp && Math.random() < dt * (isNight(clock) ? 0.02 : 0.08)) s.stomp = { leg: pick(['leg_fl', 'leg_fr', 'leg_bl']), u: 0 };
  if (s.stomp) {
    s.stomp.u += dt / 0.55;
    const k = Math.sin(Math.min(1, s.stomp.u) * Math.PI);
    a.J[s.stomp.leg].rotation.x += s.stomp.leg === 'leg_bl' ? k * 0.35 : -k * 0.45;
    if (s.stomp.u >= 1) s.stomp = null;
  }
  a.J.jaw.rotation.x = s.state === 'eat' || s.state === 'look' ? 0.04 + 0.05 * Math.sin(T * 8) : 0;
  earFlick(a, s, dt, 0.35);
  for (const e of ['ear_l', 'ear_r']) a.J[e].rotation.y = Math.sin(T * 0.7 + (e === 'ear_l' ? 0 : 2)) * 0.3;   // 马耳朵来回转
  a.J.body.position.y += Math.sin(T * 1.2) * 0.006;
}

// ============================================================================ 狗：院子、大门口一带溜达，到了就坐下或趴下；夜里趴在院门门洞旁
const DOG_POSE = {
  stand: { by: 0, bp: 0, lf: 0, lb: 0, hx: 0, hy: 0 },
  sit: { by: -0.2, bp: -0.6, lf: 0.6, lb: -0.75, hx: 0.42, hy: 0 },
  lie: { by: -0.29, bp: 0.03, lf: -1.45, lb: -1.45, hx: 0.12, hy: 0 },
  sleep: { by: -0.31, bp: 0.03, lf: -1.45, lb: -1.45, hx: 0.55, hy: 0.7 },
};
function dogTick(a, dt, clock, T) {
  const s = a.s, r = a.root;
  const night = isNight(clock);
  s.left -= dt;
  if (s.state === 'go') {
    if (walkAlong(a, dt, s.speed)) {
      s.state = s.after ?? pick(['stand', 'sit', 'lie', 'lie']);
      s.left = { stand: rand(2, 5), sit: rand(6, 15), lie: rand(10, 30), sleep: 1e9 }[s.state];
      if (s.face != null) s.turnTo = s.face;
      s.after = null; s.face = null;
    }
  } else if (night && s.state !== 'sleep' && !s.toBed) {
    s.toBed = true; goTo(a, s.bed, 'sleep', s.bed.face, 0.9);
  } else if (!night && s.state === 'sleep') {
    s.toBed = false; s.state = 'stand'; s.left = rand(2, 4);
  } else if (s.left <= 0 && s.state !== 'sleep') {
    const p = freeSpot(s.rooms, 0.7, r.position, 2.5);
    if (p) goTo(a, p, null, null, rand(0.8, 1.4)); else s.left = 2;
  }
  if (s.turnTo != null) {   // 到了以后转向要朝的方向
    const d = angDiff(r.rotation.y, s.turnTo);
    r.rotation.y += clamp(d, -3 * dt, 3 * dt);
    if (Math.abs(d) < 0.02) s.turnTo = null;
  }
  const moving = s.state === 'go' ? 1 : 0;
  s.walk += (moving - s.walk) * (1 - Math.exp(-8 * dt));
  s.phase += dt * TAU * (1.6 + s.speed * 1.2) * s.walk;
  const base = DOG_POSE[s.state === 'go' ? 'stand' : s.state] ?? DOG_POSE.stand;
  const look = s.state === 'stand' || s.state === 'sit' ? Math.sin(T * 0.6) * 0.5 * Math.sin(T * 0.23) : 0;
  ease(s.p, { ...base, hy: base.hy + look, tx: 0, tz: 0 }, dt, 4);
  // 尾巴：卷尾，走路和站着摇得欢，趴着慢慢摆，睡着不动
  const wag = { go: 1, stand: 1, sit: 0.6, lie: 0.3, sleep: 0.05 }[s.state] ?? 0.3;
  s.p.tz = Math.sin(T * (wag > 0.5 ? 9 : 3)) * 0.45 * wag;
  poseQuad(a, s.p, s.walk, s.phase, 0.45);
  a.J.body.position.y += Math.abs(Math.sin(s.phase)) * 0.015 * s.walk + Math.sin(T * (s.state === 'sleep' ? 1.2 : 2.2)) * 0.004;
  a.J.head.rotation.x += Math.sin(s.phase * 2) * 0.04 * s.walk;
  a.J.jaw.rotation.x = s.state === 'stand' || s.state === 'go' ? 0.12 + Math.sin(T * 6) * 0.05 : 0.02;   // 张着嘴哈气
  earFlick(a, s, dt, s.state === 'sleep' ? 0.05 : 0.2);
}
function goTo(a, p, after, face, speed) {
  const s = a.s;
  a.path = findPath({ x: a.root.position.x, z: a.root.position.z }, p);
  s.state = 'go'; s.after = after; s.face = face; s.speed = speed;
}

// ============================================================================ 猫：几个晒太阳的地方轮换（台阶、院墙头、草垛顶、院子当中），偶尔起身走几步换地方
const CAT_POSE = {
  stand: { by: 0, bp: 0, lf: 0, lb: 0, hx: 0, hy: 0 },
  sit: { by: -0.125, bp: -0.6, lf: 0.6, lb: -0.75, hx: 0.42, hy: 0 },
  loaf: { by: -0.135, bp: 0.02, lf: -1.45, lb: -1.45, hx: 0.08, hy: 0 },
  sleep: { by: -0.14, bp: 0.02, lf: -1.45, lb: -1.45, hx: 0.5, hy: 0.9 },
};
function catTick(a, dt, clock, T) {
  const s = a.s, r = a.root;
  const night = isNight(clock);
  s.left -= dt;
  if (s.state === 'go') {
    if (walkAlong(a, dt, 0.55)) {
      const sp = s.target;
      if (sp.y > 0.05) jump(a, { x: sp.x, y: sp.y, z: sp.z }, sp.face);
      else rest(a, sp);
    }
  } else if (s.state === 'jump') {
    const j = s.jump;
    j.u = Math.min(1, j.u + dt / j.dur);
    const u = j.u, h = Math.max(j.from.y, j.to.y) + 0.35;
    r.position.x = j.from.x + (j.to.x - j.from.x) * u;
    r.position.z = j.from.z + (j.to.z - j.from.z) * u;
    // 抛物线：起点 → 顶点 h → 终点
    const y0 = j.from.y, y1 = j.to.y;
    r.position.y = (1 - u) * (1 - u) * y0 + 2 * u * (1 - u) * (2 * h - (y0 + y1) / 2) + u * u * y1;
    r.rotation.y += clamp(angDiff(r.rotation.y, j.dir), -10 * dt, 10 * dt);
    if (u >= 1) { if (j.then) j.then(); else rest(a, s.target); }
  } else if (s.left <= 0 || (night && !s.asleep && s.target !== s.spots[0])) {
    // 换个地方：夜里回台阶边睡觉；白天在别的点里挑一个
    const next = night ? s.spots[0] : pick(s.spots.filter(p => p !== s.target));
    leave(a, next);
  }
  if (s.turnTo != null) {
    const d = angDiff(r.rotation.y, s.turnTo);
    r.rotation.y += clamp(d, -3 * dt, 3 * dt);
    if (Math.abs(d) < 0.02) s.turnTo = null;
  }
  const moving = s.state === 'go' ? 1 : 0;
  s.walk += (moving - s.walk) * (1 - Math.exp(-8 * dt));
  s.phase += dt * TAU * 2.4 * s.walk;
  const key = s.state === 'go' ? 'stand' : s.state === 'jump' ? 'stand' : s.pose;
  const base = CAT_POSE[key] ?? CAT_POSE.stand;
  const look = s.pose === 'sit' || s.pose === 'loaf' ? Math.sin(T * 0.5) * 0.6 * Math.max(0, Math.sin(T * 0.17)) : 0;
  ease(s.p, { ...base, hy: base.hy + look, tx: 0, tz: 0 }, dt, s.state === 'jump' ? 10 : 4);
  if (s.state === 'jump') s.p.bp = (s.jump.to.y > s.jump.from.y ? -0.45 : 0.35) * Math.sin(s.jump.u * Math.PI);
  // 尾巴慢慢摆；走路时竖起来
  s.p.tx = s.state === 'go' ? -0.9 : s.pose === 'sleep' ? 0.2 : 0;
  s.p.tz = Math.sin(T * (s.pose === 'sleep' ? 0.6 : 1.4)) * (s.pose === 'sleep' ? 0.15 : 0.5);
  poseQuad(a, s.p, s.walk, s.phase, 0.5);
  a.J.body.position.y += Math.sin(T * (s.pose === 'sleep' ? 1.1 : 1.8)) * 0.003;
  earFlick(a, s, dt, 0.15);
}
// 从当前点离开：在高处先跳下来，再走到下一个点（高处的点先走到墙根/草垛脚下，再跳上去）。
function leave(a, next) {
  const s = a.s, r = a.root;
  s.target = next; s.asleep = false;
  const cur = s.at;
  const walk = () => {
    const dest = next.y > 0.05 ? next.foot : next;
    a.path = findPath({ x: r.position.x, z: r.position.z }, dest);
    s.state = 'go';
  };
  if (cur && cur.y > 0.05) {
    s.state = 'jump';
    s.jump = { from: r.position.clone(), to: new THREE.Vector3(cur.foot.x, floorAt(cur.foot.x, cur.foot.z), cur.foot.z), u: 0, dur: 0.55,
      dir: Math.atan2(cur.foot.x - r.position.x, cur.foot.z - r.position.z), then: walk };
  } else walk();
}
function jump(a, to, face) {
  const s = a.s, r = a.root;
  s.state = 'jump';
  s.jump = { from: r.position.clone(), to: new THREE.Vector3(to.x, to.y, to.z), u: 0, dur: 0.6, dir: Math.atan2(to.x - r.position.x, to.z - r.position.z), then: null };
}
function rest(a, sp) {
  const s = a.s;
  s.state = 'rest'; s.at = sp; s.turnTo = sp.face;
  s.pose = isNight(s.clock) ? 'sleep' : pick(['loaf', 'loaf', 'sit', 'sleep']);
  s.asleep = s.pose === 'sleep' && isNight(s.clock);
  s.left = rand(25, 70);
}

// ============================================================================ 画眉：在栖杆上跳来跳去、转头、翘尾巴、偶尔扑翅；笼子轻轻晃
function birdTick(a, dt, clock, T) {
  const s = a.s, J = a.J, R = a.rest;
  s.left -= dt;
  if (s.left <= 0) {
    const night = isNight(clock);
    s.act = night ? 'sleep' : pick(['look', 'look', 'look', 'hop', 'hop', 'flap', 'turn']);
    s.left = { look: rand(0.4, 1.4), hop: 0.28, flap: 0.7, turn: 0.3, sleep: 5 }[s.act];
    if (s.act === 'hop' || s.act === 'turn') { s.from = s.x; s.to = clamp(s.x + rand(-0.09, 0.09), -0.09, 0.09); s.u = 0; }
    if (s.act === 'turn') s.dir = s.dir ? 0 : Math.PI;
    if (s.act === 'look') { s.hy = rand(-0.7, 0.7); s.hx = rand(-0.4, 0.3); }
    if (Math.random() < 0.3) s.flick = 0.25;
  }
  let hop = 0;
  if (s.act === 'hop' || s.act === 'turn') {
    s.u = Math.min(1, s.u + dt / 0.28);
    s.x = s.from + (s.to - s.from) * s.u;
    hop = Math.sin(s.u * Math.PI) * 0.035;
  }
  J.bird.position.set(R.bird.x + s.x, R.bird.y + hop, R.bird.z);
  J.bird.rotation.y += angDiff(J.bird.rotation.y, s.dir) * Math.min(1, dt * 18);
  const sleep = s.act === 'sleep';
  // 鸟转头是一下一下的：快速转到目标角度
  const f = Math.min(1, dt * 25);
  J.bird_head.rotation.y += ((sleep ? 2.4 : s.hy) - J.bird_head.rotation.y) * f;
  J.bird_head.rotation.x += ((sleep ? 0.5 : s.hx) - J.bird_head.rotation.x) * f;
  s.flick = Math.max(0, s.flick - dt);
  J.bird_tail.rotation.x = -Math.sin((s.flick / 0.25) * Math.PI) * 0.6 + (hop > 0 ? -0.3 : 0);
  const flap = s.act === 'flap' || hop > 0.01 ? Math.abs(Math.sin(T * 38)) * 0.9 : 0;
  J.wing_l.rotation.z = flap; J.wing_r.rotation.z = -flap;
  J.wing_l.rotation.y = -flap * 0.3; J.wing_r.rotation.y = flap * 0.3;
  a.root.rotation.z = Math.sin(T * 1.3 + s.seed) * 0.02 + hop * 0.3;   // 笼子跟着鸟跳轻轻晃
  a.root.rotation.x = Math.sin(T * 0.9 + s.seed) * 0.015;
}

// 鸟笼架：一根木杆，顶上一根横担伸向门口，鸟笼挂在横担头上（挂钩高 2.3 米）。
function cageStand(scene, x, z, dir) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const wood = new THREE.MeshStandardNodeMaterial({ color: '#5A3A26', roughness: 0.7 });
  const stone = new THREE.MeshStandardNodeMaterial({ color: '#8E8A82', roughness: 0.9 });
  const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.16, 0.19, 0.14, 12), stone, 0, 0.07, 0);
  add(new THREE.CylinderGeometry(0.035, 0.045, 2.45, 8), wood, 0, 1.34, 0);
  const arm = add(new THREE.BoxGeometry(0.62, 0.05, 0.05), wood, dir * 0.26, 2.45, 0);
  add(new THREE.SphereGeometry(0.05, 10, 8), wood, 0, 2.6, 0);
  add(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 4), wood, dir * 0.48, 2.37, 0);
  void arm;
  scene.add(g);
  return { root: g, x: x + dir * 0.48, y: 2.31, z };
}

// ============================================================================ 入口
export function addAnimals(world, theme, scene) {
  const list = [];
  const extras = [];   // 静态的棚子、鸟笼架：不动，但也挂在 scene 上，换场景时由 main.js 一起拿掉
  const keep = o => { list.push(o); return o; };
  const yardH = (theme?.wallHeights?.yard ?? 1.3) + 0.12;   // 院墙墙帽顶面
  const gate = gateDoor();

  // ---- 牛棚马厩（富户）：猪圈那块地（rooms.json pigsty，约 x 41.3–47.6, z 20.3–26.6）
  if (RICH) {
    const pg = roomRect('pigsty') ?? { x0: 41.3, z0: 20.3, x1: 47.6, z1: 26.6 };
    const zc = pg.z0 + 1.3;                              // 棚子进深 2.5，后背贴北边篱笆
    const stX = pg.x0 + 1.55, shX = pg.x1 - 1.7;         // 马厩在西、牛棚在东
    extras.push(spawn(scene, 'qj_stable', null, { x: stX, z: zc }));
    extras.push(spawn(scene, 'qj_cattle_shed', null, { x: shX, z: zc }));
    // 牛马都朝南（脸朝镜头）、屁股在棚檐下。院墙高，靠南、靠东的地面会被墙挡住，所以都站在这块地的西北半边。
    // 马：低头时嘴在料槽上（料槽在马厩本地 (0.45, 前 2.45)，马嘴低头时在身前 0.9 米）
    const horse = keep(spawn(scene, 'qj_horse', QUAD, { x: stX + 0.45, z: zc + 2.45 - 0.9, ry: 0 }));
    horse.kind = 'horse'; horse.tick = horseTick;
    // 牛：低头吃棚前那堆干草（牛棚本地 (-0.7, 前 2.45)，牛嘴低头时在身前 0.82 米）
    const cow = keep(spawn(scene, 'qj_cow', QUAD, { x: shX - 0.7, z: zc + 2.45 - 0.85, ry: 0 }));
    cow.kind = 'cow'; cow.tick = cowTick;
    // 鸟笼：堂屋正门两边（门在堂屋南墙上），各一根鸟笼架，横担伸向门口
    const hall = roomRect('hall');
    const door = (SITE?.doors ?? []).filter(d => d.along === 'x' && hall && Math.abs(d.y * SITE.M - hall.z1) < 1e-3 && d.x * SITE.M > hall.x0 && d.x * SITE.M < hall.x1)
      .sort((a, b) => b.len - a.len)[0];
    const dx0 = door ? door.x * SITE.M : 28.7, dx1 = door ? (door.x + door.len) * SITE.M : 30.1;
    const zz = (hall?.z1 ?? 12.6) + 0.6;
    for (const [sx, dir] of [[dx0 - 0.4, 1], [dx1 + 0.4, -1]]) {
      const st = cageStand(scene, sx, zz, dir);
      extras.push(st);
      const b = keep(spawn(scene, 'qj_birdcage', BIRD, { x: st.x, y: st.y, z: st.z, ry: rand(-0.6, 0.6) }));
      b.kind = 'bird'; b.tick = birdTick;
    }
    // 正院里 F 路的鸟笼架（station type 'birdcage'，theme-qijia.js 的 birdcage builder）：挂钩在架子横担头下，
    // 本地 (0, 1.72, 0.03)。笼子原点就是挂钩顶，挂在 1.70。
    for (const st of STATIONS.filter(s => s.type === 'birdcage')) {
      const [hx, hz] = rot(st.ry, 0, 0.03);
      const b = keep(spawn(scene, 'qj_birdcage', BIRD, { x: st.x + hx, y: groundY(st.x, st.z) + 1.70, z: st.z + hz, ry: st.ry + rand(-0.5, 0.5) }));
      b.kind = 'bird'; b.tick = birdTick;
    }
  }

  // ---- 狗：院子、大门口（富户还有偏院）
  const dogRooms = RICH ? ['yard', 'gate', 'threshing'] : ['yard', 'gate'];
  const start = freeSpot(['yard'], 1.0) ?? { x: 30, z: 16 };
  const dog = keep(spawn(scene, 'qj_dog', QUAD, { x: start.x, z: start.z, ry: rand(0, TAU) }));
  dog.kind = 'dog'; dog.tick = dogTick;
  // 夜里趴在院门里侧东边，头朝院门。院墙高，贴着墙根趴镜头看不见，所以离南墙留出一段（富户墙 1.9 米，留得更多）。
  const bed = { x: gate.x + 1.1, z: gate.z - (RICH ? 2.1 : 1.5), face: Math.PI };
  dog.s = { state: 'stand', left: rand(1, 4), rooms: dogRooms, bed, p: {}, walk: 0, phase: 0, speed: 1 };

  // ---- 猫：晒太阳的点。[0] 是堂屋门边台阶（夜里睡这儿）；其余是院墙头、草垛顶、院子里。
  const hall = roomRect('hall');
  const hy = hall ? floorAt((hall.x0 + hall.x1) / 2, hall.z1 - 0.3) : 0;
  const hallDoorX = (() => {
    const d = (SITE?.doors ?? []).filter(d => d.along === 'x' && hall && Math.abs(d.y * SITE.M - hall.z1) < 1e-3).sort((a, b) => b.len - a.len)[0];
    return d ? d.x * SITE.M : 28.7;
  })();
  const step = hy > 0.05   // 富户堂屋有台基（台明往南多出 0.3）：猫趴在台明上；贫寒的趴在门边墙根
    ? { x: hallDoorX - 1.1, y: hy + 0.02, z: hall.z1 + 0.15, face: Math.PI / 2, foot: { x: hallDoorX - 1.1, z: hall.z1 + 0.7 } }
    : { x: hallDoorX - 0.45, y: 0, z: (hall?.z1 ?? 12.6) + 0.3, face: Math.PI / 2 };
  const spots = [step];
  const wallX = gate.x - 2.9;                              // 院门西边一段南院墙
  spots.push({ x: wallX, y: yardH, z: gate.z, face: -Math.PI / 2, foot: { x: wallX, z: gate.z - 0.6 } });
  if (!RICH) {                                             // 贫寒：院子西南角的草垛（extras-qijia: qj_haystack 'yard' 1,7 3×3）
    const yd = roomRect('yard');
    if (yd) { const hx = yd.x0 + 2.5 * 0.7, hz = yd.z0 + 8.5 * 0.7; spots.push({ x: hx, y: 1.42, z: hz, face: Math.PI / 2, foot: { x: hx + 1.45, z: hz } }); }
  } else {
    const play = STATIONS.find(s => s.type === 'cat_play');
    if (play) spots.push({ x: play.x, y: 0, z: play.z, face: Math.PI / 4 });
  }
  const sunny = freeSpot(['yard'], 1.2);
  if (sunny) spots.push({ ...sunny, y: 0, face: rand(0, TAU) });
  const ok = spots;
  const first = ok[1] ?? ok[0];
  const cat = keep(spawn(scene, 'qj_cat', QUAD, { x: first.x, y: first.y, z: first.z, ry: first.face }));
  cat.kind = 'cat'; cat.tick = catTick;
  cat.s = { spots: ok, p: {}, walk: 0, phase: 0, clock: (window.__vf?.clock ?? 540) % 1440 };
  cat.s.target = first; rest(cat, first);

  for (const a of list) if (!a.s) a.s = { left: 0, p: {}, swish: 0, x: 0, dir: 0, hx: 0, hy: 0, flick: 0, seed: rand(0, 10) };
  list.extras = extras;
  list.T = 0;
  // main.js 换场景时 scene.remove(a.root ?? a)：棚子和鸟笼架也放进同一个列表的「附件」里，跟着拿掉。
  for (const e of extras) list.push({ root: e.root, tick: null });
  if (typeof window !== 'undefined') window.__animals = list;
  return list;
}

export function tickAnimals(list, dt, clock) {
  if (!list?.length || !(dt > 0)) return;
  list.T = (list.T ?? 0) + dt;
  const T = list.T;
  for (const a of list) {
    if (!a.tick || !a.J) continue;
    if (a.s) a.s.clock = clock;
    a.tick(a, dt, clock, T);
  }
}
