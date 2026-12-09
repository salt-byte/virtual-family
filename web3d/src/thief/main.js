// 程府夜盗：起家富户大院改成的潜入偷窃关。夜里溜进程府，避开打灯笼巡夜的家丁，别把睡着的一家人吵醒，
// 偷走三样东西，从大门溜出去。碰撞、视线、躲柜子、追人的做法从夜里溜门搬来（geom.js、nav.js）。
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, mix, float, texture, uv, vec2, vec3, vec4, uniform, getViewPosition, positionWorld, dot, smoothstep, max } from 'three/tsl';
import { YAW, PITCH, TO_CAM } from '../view.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { buildHouse, floorAt } from '../house.js';
import { qijia } from '../theme-qijia.js';
import { Chibi } from './chibi.js';
import { buildLoot } from './loot.js';
import { groundY, ROOMS, WALLS, STATIONS } from '../plan.js';
import { texturize } from '../textures.js';
import { settled } from '../models.js';
import { mergeStatic } from '../merge.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
// 2.5D：和起家主画面同一个斜角（俯角 40°、偏 14°，view.js），看得见墙和家具的正面。镜头固定，只跟着小偷走。
import { box, cyl, ball, torus } from '../kit.js';
import { BOUNDS, SOLIDS, SIGHT, WALL_RUNS, footprint, HIDES, LOOT, START, EXIT, GUARDS, SLEEPERS } from './level.js';
import { move, castRay, lineOfSight, angleDiff } from './geom.js';
import { makeNav } from './nav.js';
import './thief.css';

const $ = s => document.querySelector(s);
const Q = new URLSearchParams(location.search);   // 调性能用的开关：?noao ?nobloom ?nooc ?lamps=N
const MAX_LAMPS = Q.has('lamps') ? +Q.get('lamps') : 6;   // 一屏也就一两间屋，离镜头最近的六盏够了；每多一盏，每个像素都要多算一遍

// ---------------------------------------------------------------------------- 渲染
const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: Q.has('webgl') });   // ?webgl：强制走 WebGL（无头测试用）
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
document.body.prepend(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
const VIEW = 15;
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
function resize() {
  const a = innerWidth / innerHeight;
  Object.assign(cam, { left: -VIEW * a, right: VIEW * a, top: VIEW, bottom: -VIEW });
  cam.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize); resize();

// 卡通的蓝夜：整座院子看得清，只是罩一层冷蓝；屋里的灯、灯笼是暖色点缀。
const hemi = new THREE.HemisphereLight('#9FB4EC', '#4E5682', 1.65);
const moon = new THREE.DirectionalLight('#AFC2FF', 1.05);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 90 });   // 只罩屏幕看得到的那块，阴影图里少画东西，影子也更清楚
moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.03; moon.shadow.radius = 3;
scene.add(hemi, moon, moon.target);
// 跟着小偷的一盏很淡的暖光：身边几米的地面、墙脚、门框看得清。
const selfLight = new THREE.PointLight('#FFE9CC', 2.2, 5.5, 1.4); scene.add(selfLight);

const pipeline = new THREE.RenderPipeline(renderer);
const scenePass = pass(scene, cam);
scenePass.setMRT(mrt({ output, normal: normalView }));
const aoPass = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), cam);
aoPass.resolutionScale = 0.5;
aoPass.radius.value = 0.6; aoPass.distanceExponent.value = 1.2; aoPass.scale.value = 1.3;
const lit = Q.has('noao') ? scenePass.getTextureNode('output') : scenePass.getTextureNode('output').mul(mix(float(1), aoPass.getTextureNode().r, 0.6));
// 关灯：每个像素按它在地上的位置（从深度反推世界坐标）查「亮过没有」那张图，没亮过的压暗。斜着看墙和人也各按自己站的地方算。
const camWorld = uniform(new THREE.Matrix4()), camProjInv = uniform(new THREE.Matrix4());
const fogMap = { tex: null, x0: uniform(0), z0: uniform(0), w: uniform(1), h: uniform(1) };
const fogTexNode = texture(new THREE.DataTexture(new Uint8Array(4), 1, 1));
const vpos = getViewPosition(uv(), scenePass.getTextureNode('depth').r, camProjInv);
const wpos = camWorld.mul(vec4(vpos, 1)).xyz;
const seen = fogTexNode.sample(vec2(wpos.x.sub(fogMap.x0).div(fogMap.w), float(1).sub(wpos.z.sub(fogMap.z0).div(fogMap.h)))).r;
// 小偷身边一圈（约 4 米）总是看得清，没去过的屋子也只压暗一半：墙、门、家具的位置都认得出。
const playerXZ = uniform(new THREE.Vector2());
const near = float(1).sub(smoothstep(3.2, 5.2, wpos.xz.sub(playerXZ).length()));
const seenV = max(seen, near);
const col = mix(lit, vec3(0.05, 0.07, 0.13), float(1).sub(seenV).mul(0.55));
const glow = Q.has('nobloom') ? null : bloom(col, 0.5, 0.5, 0.88);
pipeline.outputNode = Q.has('nobloom') ? col : col.add(glow);

// ---------------------------------------------------------------------------- 宅院
const theme = qijia();
const world = buildHouse(theme);
scene.add(world.group);
world.group.updateMatrixWorld(true);
texturize(world);
scene.background = new THREE.Color('#2A3558');
for (const g of theme.glows) g.emissiveIntensity = 2.6;
// 俯视不要顶：底面高过人头的东西（亭子顶和额枋、葡萄架顶和垂下的葡萄、树冠的叶片）全拿掉，树冠没了剩下的光树干也拿掉，院子地面和人一眼看全，
// 也就用不着透视镂空。灯、灯笼的发光件留着。模型是异步加载的，等齐了再剥一遍，然后才合并。
const HEAD = 1.7;
function stripOverhead(root) {
  const bb = new THREE.Box3(), m = new THREE.Matrix4(), p = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const glows = new Set(theme.glows), gone = [];
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh) return;
    if (o.isInstancedMesh) {
      let hit = false;
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); p.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld); if (p.y > HEAD) { o.setMatrixAt(i, zero); hit = true; } }
      if (hit) o.instanceMatrix.needsUpdate = true;
      return;
    }
    if ([].concat(o.material).some(x => glows.has(x) || (x.emissive && x.emissive.getHex() !== 0 && x.emissiveIntensity > 0.5))) return;
    bb.setFromObject(o);
    const bare = bb.max.y > 3.2 && bb.max.x - bb.min.x < 0.8 && bb.max.z - bb.min.z < 0.8;   // 细高的：树干
    if (bb.min.y > HEAD || bare) gone.push(o);
  });
  for (const o of gone) o.removeFromParent();
}
stripOverhead(world.group);
// 挡住小偷的东西整件淡下去：比人高的墙段、柱子、门、高柜子、照壁……各自是一件，不合并进大网格。
// 每帧从小偷胸口、头顶、左右肩往镜头方向打几根线，碰到哪件，哪件在 0.2 秒里淡到三成；不挡了再慢慢回来。
// 一整件一起淡，边就是它自己的边，没有圆洞，也不抖。没挡着的照样实心。
const occluders = [], stationBoxes = STATIONS.map(footprint);
function collectOccluders(root, perObject = null) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(), size = new THREE.Vector3();
  const groups = new Map();
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material)) return;
    box.setFromObject(o);
    if (box.max.y < 1.4 || box.isEmpty()) return;   // 不到 1.4 米的挡不住人（椅背、桌子不算）
    // 一件东西：墙上的东西归那一段墙，家具的零件归那件家具（按落点），一扇门的两片门板归那扇门；都不是就自己一件。
    let owner = o;
    if (perObject) owner = perObject(o) ?? o;
    else {
      const c = box.getCenter(size);
      const wi = WALL_RUNS.findIndex(w => c.x > w.x0 - 0.35 && c.x < w.x1 + 0.35 && c.z > w.z0 - 0.35 && c.z < w.z1 + 0.35);
      const si = wi >= 0 ? -1 : stationBoxes.findIndex(b => c.x > b.x0 - 0.1 && c.x < b.x1 + 0.1 && c.z > b.z0 - 0.1 && c.z < b.z1 + 0.1);
      owner = wi >= 0 ? 'w' + wi : si >= 0 ? 's' + si : o;
    }
    if (!groups.has(owner)) groups.set(owner, []);
    groups.get(owner).push(o);
  });
  // 每件东西按材质合成一两个网格（不然几百个零件各画一次，再加阴影一次，卡）；材质各复制一份好单独淡出。
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), tmpM = new THREE.Matrix4();
  for (const [owner, meshes] of groups) {
    const b = new THREE.Box3(); for (const m of meshes) b.expandByObject(m);
    const animated = root === doorGroup;   // 门板要转，不能烘成一块
    const mats = new Map(), byMat = new Map(), canon = new Map();
    // 看起来一样的材质（同色、同贴图）当成一种，一件东西就只剩一两个网格
    const sameMat = m => { if (m.colorNode || m.positionNode) return m; const k = [m.type, m.color?.getHexString(), m.map?.uuid, m.emissive?.getHexString(), m.side].join('|'); if (!canon.has(k)) canon.set(k, m); return canon.get(k); };
    for (const m0 of meshes) {
      const m = m0; m.material = sameMat(m.material);
      if (!mats.has(m.material)) { const c = m.material.clone(); c.transparent = true; mats.set(m.material, c); }   // 一开始就是半透明材质，淡出只改 opacity，不用重新编译
      if (animated) { m.material = mats.get(m.material); continue; }
      if (!byMat.has(m.material)) byMat.set(m.material, []);
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.morphAttributes = {};
      g.applyMatrix4(tmpM.multiplyMatrices(inv, m.matrixWorld));
      byMat.get(m.material).push({ g, shadow: m.castShadow });
      m.parent.remove(m);
    }
    for (const [mat, list] of byMat) {
      const merged = new THREE.Mesh(mergeGeometries(list.map(x => x.g)), mats.get(mat));
      merged.castShadow = list.some(x => x.shadow); merged.receiveShadow = true; merged.userData.keep = true;
      root.add(merged);
    }
    occluders.push({ box: b.expandByScalar(0.02), mats: [...mats.values()], o: 1 });
  }
}
const occRay = new THREE.Ray(), toCamV = TO_CAM.clone(), occHit = new THREE.Vector3(), occSide = new THREE.Vector3(TO_CAM.z, 0, -TO_CAM.x).normalize(), occPts = [0, 1, 2, 3].map(() => new THREE.Vector3());
function updateOcclusion(dt) {
  const h = player.fig.height, y = player.gy, pts = occPts;   // 每帧不新建向量
  pts[0].set(player.x, y + h * 0.5, player.z); pts[1].set(player.x, y + h * 0.95, player.z);
  pts[2].set(player.x, y + h * 0.6, player.z).addScaledVector(occSide, 0.3); pts[3].set(player.x, y + h * 0.6, player.z).addScaledVector(occSide, -0.3);
  for (const oc of occluders) {
    let hit = false;
    if (!player.hidden) for (const p of pts) {
      if (oc.box.containsPoint(p)) continue;   // 人站在里面（门洞、柱子边）不算挡
      occRay.set(p, toCamV);
      if (occRay.intersectBox(oc.box, occHit) && occHit.distanceTo(p) > 0.25) { hit = true; break; }
    }
    const want = hit ? 0.3 : 1, o0 = oc.o;
    oc.o += Math.sign(want - oc.o) * Math.min(Math.abs(want - oc.o), dt / 0.2 * 0.7);
    if (oc.o === o0) continue;
    for (const m of oc.mats) m.opacity = oc.o;
  }
}
settled().then(() => {
  stripOverhead(world.group);
  if (!Q.has('nooc')) collectOccluders(world.group);
  if (!Q.has('nooc')) collectOccluders(doorGroup, o => { let p = o; while (p.parent && p.parent !== doorGroup) p = p.parent; return p; });   // 一扇门（两片门板）算一件
  mergeStatic(world.group);
});

// 屋里的灯比真光源多：固定几个真光源，跟着小偷挪到离他最近的那几盏灯上。
const allLamps = world.lamps.map(l => ({ ...l, p: l.parent.localToWorld(new THREE.Vector3(l.x, l.y, l.z)) }));
const lamps = Array.from({ length: Math.min(MAX_LAMPS, allLamps.length) }, () => { const pl = new THREE.PointLight('#ffffff', 0, 5, 1.6); scene.add(pl); return pl; });
let lampKey = null;
function placeLamps(t) {
  const key = `${Math.round(t.x)},${Math.round(t.z)}`;
  if (key === lampKey) return; lampKey = key;
  allLamps.map(l => [l, Math.hypot(l.p.x - t.x, l.p.z - t.z) - l.power]).sort((a, b) => a[1] - b[1]).slice(0, lamps.length)
    .forEach(([l], i) => { const pl = lamps[i]; pl.position.copy(l.p); pl.color.set(l.hex); pl.distance = l.range; pl.intensity = l.power * 0.9; });
}

// ---------------------------------------------------------------------------- 人
const R = 0.2;   // 碰撞半径
const nav = makeNav(SOLIDS, R, BOUNDS);
const figDefs = Object.fromEntries(theme.people.map(p => [p.id, p]));
// 家里人换上古装：交领、老爷戴冠穿长袍。只在这一页改，起家主画面不动。
const ANCIENT = {
  father: { collar: '#E8DCC0', robe: '#3F5F8A', hairStyle: 'guan' },
  mother: { collar: '#C2463E' },
  grandpa: { collar: '#E8DCC0', robe: '#6E5A48', hairStyle: 'cap' },
  grandma: { collar: '#E8DCC0' },
  child: { collar: '#F2E6C8' },
};
for (const [id, extra] of Object.entries(ANCIENT)) if (figDefs[id]) figDefs[id] = { ...figDefs[id], look: { ...figDefs[id].look, ...extra } };

// 人都是 Q 版大头小人（chibi.js）；小偷再放大一点好认（1.2 倍，其他人 1.1 倍），碰撞半径不变。
function addFigure(def, k = 1.1) {
  const fig = new Chibi(def);
  fig.root.scale.multiplyScalar(k); fig.height *= k; fig.S *= k;
  scene.add(fig.root);
  return fig;
}
const tagsEl = $('#tags');
function makeTag() { const t = document.createElement('div'); t.className = 'ntag'; t.innerHTML = '<i></i><b></b>'; tagsEl.append(t); return t; }

// 小偷：一身黑，背个布袋，偷到东西布袋就鼓起来。
const player = {
  x: START.x, z: START.z, face: START.face, gy: 0, ph: 0, hug: 0, hidden: null, loot: [], moving: false, running: false,
  // 夜行衣：紧袖深靛短衣、深色裤扎浅色绑腿、深头巾蒙面；红布带、红头巾结、浅色交领和布袋是从上面认出自己的亮点。
  fig: addFigure({ id: 'thief', name: '你', body: 'mother', look: { skin: '#E4B48C', hair: '#141414', top: '#283049', trim: '#283049', collar: '#D8CDB4', belt: '#C0392B', bottom: '#20263A', leggings: '#C9BEA6', shoe: '#111', hairStyle: 'wrap', wrap: '#1C2236', wrapTie: '#C0392B', mask: '#1C2236' } }, 1.2),
};
{
  // 包袱：一块赭黄布兜起来，四角在顶上扎个结，斜背在右后肩；扁一点、偏一边，从上往下看不会当成脑袋。偷到东西鼓起来。
  const g = new THREE.Group(); g.position.set(0.07, 0.2, -0.17); g.rotation.z = -0.35; player.fig.j.torso.add(g);
  ball(g, 0.2, 0, -0.05, 0, '#8E6A34', { s: [1.15, 0.85, 0.7] });
  torus(g, 0.155, 0.014, 0, 0.0, 0, '#4E3418', { s: [1.15, 1, 0.75] }).rotation.x = Math.PI / 2;   // 扎口的绳
  ball(g, 0.055, 0, 0.12, 0, '#7A5A2A');                                                            // 顶上的结
  for (const s of [-1, 1]) box(g, 0.07, 0.035, 0.03, s * 0.065, 0.15, 0, '#7A5A2A', { round: 0.012 }).rotation.z = s * 0.7;   // 结的两只角
  player.sack = g; g.scale.setScalar(0.7);
}

// 视野扇形：贴着地面画，碰到墙和高家具就截断。
const FAN_RAYS = 40;
function makeFan() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((FAN_RAYS + 1) * 3), 3));
  const idx = []; for (let i = 1; i < FAN_RAYS; i++) idx.push(0, i, i + 1);
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicNodeMaterial({ color: '#FFC94A', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  m.frustumCulled = false; m.renderOrder = 3; scene.add(m);
  m.material.visible = false;   // 不画视野扇形（照截图的做法）：看不见，只靠头上的问号、感叹号和家丁朝向。判定照旧。
  // 扇形描一圈亮边：和扇面共用同一组顶点，按顺序连起来正好是圆心→弧→圆心。
  const eg = new THREE.BufferGeometry(); eg.setAttribute('position', geo.attributes.position);
  eg.setIndex([...Array(FAN_RAYS + 1).keys(), 0]);
  m.edge = new THREE.Line(eg, new THREE.LineBasicNodeMaterial({ color: '#FFF4C8', transparent: true, opacity: 0.85, depthWrite: false }));
  m.edge.material.visible = false;
  m.edge.frustumCulled = false; m.edge.renderOrder = 4; m.add(m.edge);
  return m;
}

// 灯笼：家丁右手提着，真的会照亮周围。
function makeLantern(fig) {
  const g = new THREE.Group();
  g.position.set(0, -(fig.B.ELBOW - fig.B.WRIST) - 0.1, 0.06);
  cyl(g, 0.006, 0.16, 0, -0.16, 0, '#3A2A1E');
  const shade = ball(g, 0.1, 0, -0.3, 0, '#E8503A', { glow: 2.2, glowColor: '#FF8A50', s: [1, 1.25, 1] });
  torus(g, 0.06, 0.012, 0, -0.18, 0, '#2A1E14', { rx: Math.PI / 2 });
  torus(g, 0.06, 0.012, 0, -0.42, 0, '#2A1E14', { rx: Math.PI / 2 });
  fig.j.elbowR.add(g);
  const light = new THREE.PointLight('#FFB070', 5, 7, 1.6);
  scene.add(light);
  return { g, shade, light };
}

const npcs = [];
for (const def of GUARDS) {
  const p0 = def.route[0];
  const fig = addFigure({ id: def.id, name: def.name, body: 'father', look: { ...def.look, stern: true } });
  const n = { kind: 'guard', def, name: def.name, fig, x: p0.x, z: p0.z, face: p0.face ?? 0, base: p0.face ?? 0, gy: 0, ph: 0,
    mode: 'route', leg: 0, wait: p0.wait ?? 0, t: 0, path: [], suspicion: 0, range: 7, half: 0.72, speed: def.speed };
  n.lantern = makeLantern(fig);
  // 路线点之间用找路连起来，免得穿过家具
  n.legs = def.route.map((p, i) => { const q = def.route[(i + 1) % def.route.length]; return nav.findPath(p, q) ?? [q]; });
  n.path = n.legs[0].map(p => ({ ...p }));
  n.fan = makeFan(); n.tag = makeTag();
  // 脚下一圈淡环，前面一个小尖角：没有视野扇形，从上面也看得出他朝哪边。
  {
    const mat = new THREE.MeshBasicNodeMaterial({ color: '#FFE2A8', transparent: true, opacity: 0.2, depthWrite: false });   // 淡淡一圈，不抢眼
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40), mat);
    const tip = new THREE.Mesh(new THREE.CircleGeometry(0.2, 3), mat);
    tip.rotation.z = -Math.PI / 2; tip.position.y = -0.62;   // 三角的一个角朝前（整组绕 x 转了 -90°，本地 -y 才是身前 +z）
    const g = new THREE.Group(); g.add(ring, tip); g.rotation.x = -Math.PI / 2; g.position.y = 0.04; g.renderOrder = 2;
    fig.root.add(g);
  }
  npcs.push(n);
}
for (const s of SLEEPERS) {
  const def = figDefs[s.id];
  const fig = addFigure(def);
  const w = s.spot.world;
  const n = { kind: 'sleeper', id: s.id, def, name: def.name.split(' ')[0], fig, spot: s.spot, x: w.x, z: w.z, face: w.face, base: w.face, gy: 0, ph: Math.random() * 9,
    mode: 'sleep', path: [], suspicion: 0, drowsy: 0, t: 0, range: s.id === 'child' ? 4.5 : 5.5, half: 0.7, speed: s.id === 'child' ? 0.9 : 0.85,
    light: s.id === 'child' ? 0.7 : s.id.startsWith('grand') ? 1.25 : 1 };   // 老人觉轻，小孩睡得死
  n.fan = makeFan(); n.fan.visible = false; n.tag = makeTag();
  npcs.push(n);
}

// ---------------------------------------------------------------------------- 赃物、躲藏处、出口
const goldRing = () => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.022, 8, 40), new THREE.MeshBasicNodeMaterial({ color: '#FFD54F', transparent: true, opacity: 0.9, depthWrite: false }));
  m.rotation.x = Math.PI / 2; m.renderOrder = 4; return m;
};
const loot = LOOT.map(l => {
  const g = new THREE.Group();
  const gy = groundY(l.x, l.z) + 0.08;
  g.position.set(l.x, gy + l.y, l.z); g.rotation.y = l.face;
  g.add(buildLoot(l.look));
  scene.add(g);
  const ring = goldRing(); ring.visible = false;   // 地上的金圈不要了，东西本身会闪
  return { ...l, mesh: g, ring, taken: false };
});
const exitRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.66, 48), new THREE.MeshBasicNodeMaterial({ color: '#66FF99', transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
exitRing.rotation.x = -Math.PI / 2; exitRing.position.set(EXIT.x, 0.06, EXIT.z); exitRing.visible = false; scene.add(exitRing);
// 躲藏处：地上一圈淡淡的虚线，走近了才亮
const hides = HIDES.map(h => {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.28, 32), new THREE.MeshBasicNodeMaterial({ color: '#A8C8FF', transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.position.set(h.x, groundY(h.x, h.z) + 0.1, h.z); m.renderOrder = 4; scene.add(m);
  return { ...h, ring: m };
});

// ---------------------------------------------------------------------------- 镜头：跟着小偷，拖动转，滚轮远近
// 镜头贴近：一屏差不多一间屋带一点隔壁，人在屏幕上约十分之一高。
const camState = { yaw: YAW, zoom: 4.2, target: new THREE.Vector3(START.x, 0, START.z) };
// 镜头固定：不转、不缩放，只跟着小偷平移。
const off = new THREE.Vector3();
function updateCamera(dt) {
  if (camState.free) { cam.updateMatrixWorld(); camWorld.value.copy(cam.matrixWorld); camProjInv.value.copy(cam.projectionMatrixInverse); return; }   // 截图调试用：外面自己摆镜头
  camState.target.lerp(new THREE.Vector3(player.x, player.gy, player.z), 1 - Math.exp(-dt * 6));
  off.set(Math.cos(PITCH) * Math.sin(camState.yaw), Math.sin(PITCH), Math.cos(PITCH) * Math.cos(camState.yaw)).multiplyScalar(45);
  cam.position.copy(camState.target).add(off);
  cam.lookAt(camState.target);
  cam.updateMatrixWorld(); camWorld.value.copy(cam.matrixWorld); camProjInv.value.copy(cam.projectionMatrixInverse);
  cam.zoom += (camState.zoom - cam.zoom) * (1 - Math.exp(-dt * 8)); cam.updateProjectionMatrix();
  moon.target.position.copy(camState.target);
  playerXZ.value.set(player.x, player.z);
  selfLight.position.set(player.x, player.gy + 1.8, player.z);
  moon.position.set(camState.target.x - 14, 26, camState.target.z - 18);
  placeLamps(camState.target);
}

// ---------------------------------------------------------------------------- 输入
const keys = new Set();
addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.code === 'KeyE' && !e.repeat) interact();
  if (e.code === 'KeyR' && state !== 'play') location.reload();
  if (e.code === 'Space' && state === 'intro') start();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

let state = 'intro', t0 = 0, caughtBy = '';
function start() { state = 'play'; $('#overlay').hidden = true; t0 = performance.now(); }
$('#overlay').addEventListener('click', () => state === 'intro' && start());

function nearestInteractable() {
  if (player.hidden) return { kind: 'unhide', label: `从${player.hidden.name}里出来` };
  let best = null, bd = 0.75;
  for (const l of loot) if (!l.taken) { const d = Math.hypot(l.reach.x - player.x, l.reach.z - player.z); if (d < bd) { bd = d; best = { kind: 'loot', l, label: `拿走${l.name}` }; } }
  for (const h of hides) { const d = Math.hypot(h.x - player.x, h.z - player.z); if (d < bd) { bd = d; best = { kind: 'hide', h, label: `躲进${h.name}` }; } }
  return best;
}
function interact() {
  if (state !== 'play') return;
  const it = nearestInteractable();
  if (!it) return;
  if (it.kind === 'loot') {
    it.l.taken = true; it.l.ring.visible = false; player.loot.push(it.l);
    player.act = { kind: 'snatch', t: 0, l: it.l };
    player.face = Math.atan2(it.l.x - player.x, it.l.z - player.z);   // 转身对着东西伸手   // 伸手一抓、塞进布袋（动作做完东西才消失、布袋才鼓）
    noise(player, 2.2, 0.5);   // 拿东西有一点响动
    refreshHud();
  }
  if (it.kind === 'hide') { player.hidden = it.h; player.act = { kind: 'duck', t: 0 }; }   // 先缩头一钻，再不见
  if (it.kind === 'unhide') { player.hidden = null; player.act = null; player.fig.root.visible = true; }
}
function refreshHud() {
  $('#loot').innerHTML = loot.map(l => `<li class="${l.taken ? 'got' : ''}"><b>${l.name}</b><span>${l.where}</span></li>`).join('')
    + `<li class="${player.loot.length === loot.length ? '' : 'dim'}"><b>从大门溜出去</b></li>`;
  exitRing.visible = player.loot.length === loot.length;
  $('#purse').textContent = player.loot.reduce((a, l) => a + l.value, 0);
}
refreshHud();

function end(win) {
  state = win ? 'won' : 'caught';
  const secs = Math.round((performance.now() - t0) / 1000);
  $('#ovTitle').textContent = win ? '得手了' : '被逮住了';
  $('#ovBody').innerHTML = win
    ? `摸走${player.loot.map(l => l.name).join('、')}，共值 ${player.loot.reduce((a, l) => a + l.value, 0)} 两银子。用了 ${Math.floor(secs / 60)} 分 ${secs % 60} 秒。`
    : `${caughtBy}一把揪住了你的后领。`;
  $('#ovHint').textContent = '按 R 再来一回';
  $('#overlay').className = win ? 'win' : 'lose'; $('#overlay').hidden = false;
  $('#alarm').hidden = true;
}

// ---------------------------------------------------------------------------- 响动
// 跑起来脚步声大，拿东西有一点声；隔着墙声音小一半。睡着的人听见了会慢慢醒，家丁听见了过来看。
function noise(src, radius, amount) {
  for (const n of npcs) {
    const d = Math.hypot(n.x - src.x, n.z - src.z);
    const r = lineOfSight(n, src, SIGHT) ? radius : radius * 0.5;
    if (d > r) continue;
    const k = amount * (1 - d / r);
    if (n.mode === 'sleep') { n.drowsy += k * n.light; n.heard = { x: src.x, z: src.z }; }
    else if (n.kind === 'guard' && n.mode === 'route' && k > 0.02) hear(n, src);
  }
}
function say(n, text, secs, loud) { n.sayText = text; n.sayUntil = performance.now() / 1000 + secs; n.sayLoud = !!loud; }
function hear(n, src) {   // 听见动静：走过去看看
  n.mode = 'investigate'; n.last = { x: src.x, z: src.z };
  n.path = nav.findPath(n, n.last) ?? [n.last];
}

// ---------------------------------------------------------------------------- 每帧：小偷
const WALK = 1.9, RUN = 3.5;
// 贴墙：离墙不到一拳、没在跑，就转过身背靠着墙；按方向键顺着墙横着挪，往外走就离开墙。贴着墙的人不显眼，家丁疑心涨得慢三成。
const HUG_GAP = 0.12;
function nearestWall(x, z) {
  let best = null;
  for (const w of WALL_RUNS) {
    if (w.style === 'fence') continue;
    const cx = Math.max(w.x0, Math.min(x, w.x1)), cz = Math.max(w.z0, Math.min(z, w.z1)), d = Math.hypot(x - cx, z - cz);
    if (d > 1e-4 && (!best || d < best.d)) best = { d, nx: (x - cx) / d, nz: (z - cz) / d };
  }
  return best;
}
function updatePlayer(dt) {
  player.moving = false;
  if (player.hidden) { player.hug = 0; return; }
  const w = nearestWall(player.x, player.z), near = w && w.d < R + HUG_GAP && !player.act;
  let fx = 0, fz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) fz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) fz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) fx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) fx += 1;
  const turnTo = (a, k) => { player.face += angleDiff(a, player.face) * (1 - Math.exp(-dt * k)); };
  if (!fx && !fz) {   // 站着：贴着墙就一直贴着
    if (player.hug && near) turnTo(Math.atan2(w.nx, w.nz), 12); else player.hug = 0;
    return;
  }
  const n = Math.hypot(fx, fz); fx /= n; fz /= n;
  // 方向跟着镜头：W 往画面里走
  const s = Math.sin(camState.yaw), c = Math.cos(camState.yaw);
  const dx = fx * c + fz * s, dz = -fx * s + fz * c;
  player.running = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const out = near ? dx * w.nx + dz * w.nz : 1;
  if (near && !player.running && out < 0.4) {   // 贴墙：只留顺着墙的那一截，再轻轻往墙上靠着别离开
    const tx = dx - out * w.nx, tz = dz - out * w.nz, tl = Math.hypot(tx, tz);
    turnTo(Math.atan2(w.nx, w.nz), 12);
    const fc = Math.cos(player.face), fs = Math.sin(player.face);
    if (tl > 0.25) {
      const sp = WALK * 0.75;
      move(player, R, (tx / tl) * sp * dt - w.nx * 0.3 * dt, (tz / tl) * sp * dt - w.nz * 0.3 * dt, SOLIDS, npcs.filter(m => m.mode !== 'sleep').map(m => ({ x: m.x, z: m.z, r: R })));
      player.hug = Math.sign(tx * fc - tz * fs) || player.hug || 1;
      player.moving = true; player.ph += dt * sp * 3.4;
      noise(player, 1.1, dt * 0.2);
    } else player.hug = player.hug || 1;
    return;
  }
  player.hug = 0;
  const sp = player.running ? RUN : WALK;
  const circles = npcs.filter(m => m.mode !== 'sleep').map(m => ({ x: m.x, z: m.z, r: R }));
  move(player, R, dx * sp * dt, dz * sp * dt, SOLIDS, circles);
  player.face += angleDiff(Math.atan2(dx, dz), player.face) * (1 - Math.exp(-dt * 14));
  player.moving = true;
  player.ph += dt * sp * (player.running ? 4.2 : 3.4);   // 蹑脚的步子慢一点
  if (player.running) noise(player, 5.5, dt * 0.9);
  else noise(player, 1.4, dt * 0.25);
}

// ---------------------------------------------------------------------------- 每帧：家丁和家里人
// 家丁：route 按路线走、停、张望 → investigate 听见动静走过去 → search 原地张望 → return 回路线。
// 家里人：sleep 睡着，响动攒够了醒 → rise 起身 → investigate 去响动的地方看 → search → back 走回床边 → lie 躺回去。
// 谁看见小偷都是疑心涨，涨满了 chase：喊人、追；碰到就逮住。
const CHASE_SPEED = 3.2, SEARCH_TIME = 3.5, CATCH_DIST = R * 2 + 0.15;

// 转身最快每秒 6 弧度（转半圈约半秒）：拐角、回头都是看得见的转，不是一帧拧过去。
const turnStep = (d, dt) => Math.max(-6 * dt, Math.min(6 * dt, d));
function followPath(n, speed, dt) {
  let step = speed * dt;
  while (n.path.length && step > 0) {
    const p = n.path[0], dx = p.x - n.x, dz = p.z - n.z, d = Math.hypot(dx, dz);
    if (d > 1e-4) n.face += turnStep(angleDiff(Math.atan2(dx, dz), n.face) * (1 - Math.exp(-dt * 10)), dt);
    if (d <= step) { n.x = p.x; n.z = p.z; step -= d; n.path.shift(); }
    else { n.x += (dx / d) * step; n.z += (dz / d) * step; step = 0; }
  }
  n.walking = true; n.ph += dt * speed * 4.2;
  return n.path.length === 0;
}

function startChase(n) {
  if (n.mode === 'chase') return;
  n.mode = 'chase'; n.suspicion = 1; n.replan = 0; n.path = [];
  $('#alarm').hidden = false;
  $('#alarm').textContent = n.kind === 'guard' ? `${n.name.split(' ')[1]}：「有贼！」` : `${n.name}：「来人啊，有贼！」`;
  // 一喊，附近醒着的家丁都听见了
  for (const m of npcs) if (m !== n && m.kind === 'guard' && m.mode === 'route' && Math.hypot(m.x - n.x, m.z - n.z) < 12) hear(m, player);
  for (const m of npcs) if (m.mode === 'sleep' && Math.hypot(m.x - n.x, m.z - n.z) < 8) m.drowsy = 1;
}
function giveUp(n) {
  n.suspicion = 0;
  if (n.kind === 'guard') { const home = n.def.route[n.leg]; n.mode = 'return'; n.path = nav.findPath(n, home) ?? [home]; }
  else { n.mode = 'back'; n.path = nav.findPath(n, n.spot.approach) ?? [n.spot.approach]; }
  if (!npcs.some(m => m.mode === 'chase')) $('#alarm').hidden = true;
}

function updateNpc(n, dt) {
  n.t += dt; n.walking = false;
  const dist = Math.hypot(player.x - n.x, player.z - n.z);
  const toPlayer = Math.atan2(player.x - n.x, player.z - n.z);

  switch (n.mode) {
    case 'sleep': {
      // 人就在床边也会被惊动：越近越快；跑过去最快，蹑脚走过去慢，站着不动、躲着、贴墙几乎不动。
      const bd = Math.hypot(player.x - n.x, player.z - n.z);
      if (bd < 2.6 && !player.hidden) {
        const act = player.running ? 2.4 : player.moving ? 0.3 : player.hug ? 0.03 : 0.15;
        n.drowsy += dt * act * n.light * (1 - bd / 2.6) * 1.6; n.heard = { x: player.x, z: player.z };
      } else n.drowsy = Math.max(0, n.drowsy - dt * 0.07);
      // 惊动到三成：翻个身嘟囔一句；七成：半醒「嗯？谁……」
      if (n.drowsy > 0.3 && !n.stirred) { n.stirred = true; say(n, n.id === 'child' ? '嗯……娘……' : '唔……', 1.6); n.toss = 1; }
      if (n.drowsy > 0.7 && !n.stirred2) { n.stirred2 = true; say(n, '嗯？谁……', 1.6); n.toss = 1; }
      if (n.drowsy < 0.15) n.stirred = n.stirred2 = false;
      n.toss = Math.max(0, (n.toss ?? 0) - dt * 1.5);
      if (n.drowsy >= 1) {   // 醒了：坐起来喊一嗓子，附近的家丁往这屋来
        n.mode = 'rise'; n.t = 0; n.last = n.heard ?? { x: player.x, z: player.z };
        say(n, '有贼！', 2.2, true);
        $('#alarm').hidden = false; $('#alarm').textContent = `${n.name}：「有贼！来人啊！」`;
        clearTimeout(n.alarmT); n.alarmT = setTimeout(() => { if (!npcs.some(m => m.mode === 'chase')) $('#alarm').hidden = true; }, 2600);
        for (const m of npcs) if (m.kind === 'guard' && ['route', 'return', 'search'].includes(m.mode) && Math.hypot(m.x - n.x, m.z - n.z) < 16) hear(m, n.last);
      }
      return;
    }
    case 'rise': case 'lie': {   // 从床上挪到床边站着 / 从床边躺回去，0.8 秒
      const k = Math.min(1, n.t / 0.8), e = k * k * (3 - 2 * k);
      const a = n.spot.approach, w = n.spot.world;
      const [from, to] = n.mode === 'rise' ? [w, a] : [a, w];
      n.x = from.x + (to.x - from.x) * e; n.z = from.z + (to.z - from.z) * e;
      if (k >= 1) {
        if (n.mode === 'rise') { n.mode = 'investigate'; n.path = nav.findPath(n, n.last) ?? [n.last]; }
        else { n.mode = 'sleep'; n.drowsy = 0; n.face = w.face; }
      }
      return;
    }
    case 'chase': {
      const visible = !player.hidden && dist < 12 && lineOfSight(n, player, SIGHT);
      if (visible) { n.last = { x: player.x, z: player.z }; n.sawHide = false; }
      else if (player.hidden && n.wasVisible) n.sawHide = true;   // 当着面躲进柜子，照样揪出来
      n.wasVisible = visible;
      if (n.sawHide) n.last = { x: player.x, z: player.z };
      if (dist < CATCH_DIST && (!player.hidden || n.sawHide)) { caughtBy = n.name; end(false); return; }
      n.replan = (n.replan ?? 0) - dt;
      if (n.replan <= 0) { n.path = nav.findPath(n, n.last) ?? [n.last]; n.replan = 0.25; }
      if (followPath(n, n.kind === 'guard' ? CHASE_SPEED : CHASE_SPEED * 0.8, dt) && !visible && !n.sawHide) { n.mode = 'search'; n.searchT = SEARCH_TIME; n.base = n.face; n.t = 0; }
      return;
    }
    case 'investigate':
      if (n.suspicion > 0.3) { n.face += angleDiff(toPlayer, n.face) * (1 - Math.exp(-dt * 3)); return; }
      if (followPath(n, n.speed * 1.2, dt)) { n.mode = 'search'; n.searchT = SEARCH_TIME; n.base = n.face; n.t = 0; }
      return;
    case 'search':
      n.face = n.base + Math.sin(n.t * 2.2) * 1.3;
      n.searchT -= dt;
      if (n.searchT <= 0) giveUp(n);
      return;
    case 'return':
      if (followPath(n, n.speed * 1.2, dt)) { n.mode = 'route'; n.wait = 0; n.path = []; }
      return;
    case 'back':
      if (followPath(n, n.speed, dt)) { n.mode = 'lie'; n.t = 0; }
      return;
  }

  // route：家丁巡夜
  if (n.suspicion > 0.3) { n.face += angleDiff(toPlayer, n.face) * (1 - Math.exp(-dt * 3)); return; }
  if (n.wait > 0) {
    n.wait -= dt;
    const cur = n.def.route[n.leg];
    const want = n.base + Math.sin(n.t * 1.1) * (cur.look ?? 0);   // 到了停点慢慢转过去，不一下子拧过去；回头那一下转得快
    n.face += turnStep(angleDiff(want, n.face) * (1 - Math.exp(-dt * (cur.back ? 14 : 8))), dt);
    return;
  }
  if (!n.path.length) n.path = n.legs[n.leg].map(p => ({ ...p }));
  if (followPath(n, n.speed, dt)) {
    n.leg = (n.leg + 1) % n.def.route.length;
    const p = n.def.route[n.leg];
    n.wait = p.wait ?? p.back ?? 0; n.base = p.back ? n.face + Math.PI : (p.face ?? n.face); n.t = 0;
    n.path = n.wait ? [] : n.legs[n.leg].map(q => ({ ...q }));
  }
}

// 视野：扇形里打一排线，碰到墙或高家具截断。小偷在里面、中间没挡，疑心就涨；跑着涨得快；贴身撞上当场发现。
function updateSight(n, dt) {
  const awake = !['sleep', 'rise', 'lie'].includes(n.mode);
  n.fan.visible = awake;
  if (!awake) return;
  const near = SIGHT.filter(b => b.x1 > n.x - n.range && b.x0 < n.x + n.range && b.z1 > n.z - n.range && b.z0 < n.z + n.range);
  const pos = n.fan.geometry.attributes.position;
  const half = n.mode === 'search' ? n.half * 1.3 : n.half;
  pos.setXYZ(0, n.x, groundY(n.x, n.z) + 0.14, n.z);
  for (let i = 0; i < FAN_RAYS; i++) {
    const a = n.face - half + (2 * half * i) / (FAN_RAYS - 1);
    const dx = Math.sin(a), dz = Math.cos(a);
    const t = castRay(n.x, n.z, dx, dz, n.range, near);
    const x = n.x + dx * t, z = n.z + dz * t;
    pos.setXYZ(i + 1, x, groundY(x - dx * 0.05, z - dz * 0.05) + 0.14, z);
  }
  pos.needsUpdate = true;

  if (state === 'play' && n.mode !== 'chase') {
    let seen = false;
    if (!player.hidden) {
      const d = Math.hypot(player.x - n.x, player.z - n.z);
      const offA = Math.abs(angleDiff(Math.atan2(player.x - n.x, player.z - n.z), n.face));
      if (d < CATCH_DIST + 0.05) { seen = true; n.suspicion = 1; }
      else if (d < n.range && offA < half && lineOfSight(n, player, near)) {
        seen = true;
        n.suspicion += n.mode === 'search' ? 1 : dt * (0.45 + 1.7 * (1 - d / n.range)) * (player.running ? 1.6 : player.hug ? 0.7 : 1);
      }
    }
    if (!seen) n.suspicion = Math.max(0, n.suspicion - dt * 0.3);
    if (n.suspicion >= 1) { n.last = { x: player.x, z: player.z }; n.wasVisible = true; startChase(n); }
  }
  const s = n.mode === 'chase' || n.mode === 'search' ? 1 : Math.min(1, n.suspicion);
  n.fan.material.color.setRGB(1, 0.79 - 0.6 * s, 0.29 - 0.29 * s);
  n.fan.material.opacity = 0.35 + 0.25 * s;
  n.fan.edge.material.color.setRGB(1, 0.96 - 0.6 * s, 0.78 - 0.6 * s);
}

// ---------------------------------------------------------------------------- 摆人
function placeFigure(o, pose, moving, dt, over = null) {
  const gt = groundY(o.x, o.z);
  o.gy = o.gy + (gt - o.gy) * Math.min(1, dt * 8);
  const r = o.fig.root, B = o.fig.B;
  if (pose === 'lie') {   // 躺着以脚为轴放倒，脚往床尾挪半个身子
    const sp = o.spot.world, h = o.fig.height;
    r.position.set(sp.x + Math.sin(sp.face) * h * 0.5, o.gy + (sp.y ?? 0) + B.BODY[0] * 0.5 * o.fig.S + 0.08, sp.z + Math.cos(sp.face) * h * 0.5);
    r.rotation.set(-Math.PI / 2, sp.face, 0);
  } else {
    r.position.set(o.x, o.gy + 0.08, o.z);
    r.rotation.set(0, o.face, 0);
  }
  o.fig.animate(dt, pose, o.ph, moving, over);
}

const tmp = new THREE.Vector3();
function placeTag(n) {
  let text = '', cls = '', fill = 0;
  if ((n.sayUntil ?? 0) > performance.now() / 1000) { text = n.sayText; cls = n.sayLoud ? 'say loud' : 'say'; fill = n.mode === 'sleep' ? Math.min(1, n.drowsy) : 0; }
  else if (n.mode === 'sleep' && n.drowsy > 0.3) { text = '?'; cls = 'stir'; fill = Math.min(1, n.drowsy); }
  else if (n.mode === 'sleep') { text = 'z z z'; cls = 'zz'; fill = Math.min(1, n.drowsy); }
  else if (n.mode === 'chase') { text = '!'; cls = 'alert'; fill = 1; }
  else if (['investigate', 'search', 'rise'].includes(n.mode)) { text = '?'; fill = Math.max(n.suspicion, 0.35); }
  else if (n.suspicion > 0.05) { text = '?'; fill = n.suspicion; }
  n.tag.className = `ntag ${cls}`;
  const b = n.tag.querySelector('b');
  if (b.textContent !== text) {   // 冒出来、问号变感叹号时弹一下
    b.textContent = text;
    if (text && cls !== 'zz' && cls !== 'stir') b.animate([{ transform: 'scale(.3)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
  }
  const bar = n.tag.querySelector('i');
  bar.style.width = `${Math.round(fill * 100)}%`;
  if (cls === '') bar.style.background = `hsl(${46 - 22 * fill}, 100%, 55%)`;   // 越怀疑越橙
  else bar.style.background = '';
  const lying = n.mode === 'sleep' || n.mode === 'lie';
  tmp.set(n.fig.root.position.x, n.gy + (lying ? 1.1 : n.fig.height + 0.45), n.fig.root.position.z).project(cam);
  n.tag.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * innerWidth}px, ${(-tmp.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
  n.tag.style.display = text ? '' : 'none';
}

// ---------------------------------------------------------------------------- 墙头
// 从正上方看，矮墙、院墙都只剩一条细线，房间形状认不出来。每段墙上盖一道粗的浅色墙头、外面一圈深色描边，
// 一眼看出哪儿是屋、门洞在哪。墙头统一浮在 CAP_Y（比所有墙都高、比关灯那层低），和关灯层一样往镜头那边挪一点对齐墙脚。
const CAP_Y = 3.95, caps = new THREE.Group();   // 2.5D 看得见墙本身，浮着的墙头不再放进场景
{
  const CAP = 0.34, EDGE = 0.07;
  const light = new THREE.MeshBasicNodeMaterial({ color: '#E6DDC8' }), dark = new THREE.MeshBasicNodeMaterial({ color: '#2A2520' });
  for (const w of WALL_RUNS) {
    if (w.style === 'fence') continue;
    const cx = (w.x0 + w.x1) / 2, cz = (w.z0 + w.z1) / 2;
    const [lx, lz] = w.axis === 'x' ? [CAP, w.z1 - w.z0] : [w.x1 - w.x0, CAP];
    const y = CAP_Y;
    const o = new THREE.Mesh(new THREE.BoxGeometry(lx + EDGE * 2, 0.05, lz + EDGE * 2), dark); o.position.set(cx, y, cz);
    const c = new THREE.Mesh(new THREE.BoxGeometry(lx, 0.05, lz), light); c.position.set(cx, y + 0.03, cz);
    caps.add(o, c);
  }
}

// ---------------------------------------------------------------------------- 门
// 每个门洞装两扇木门（大门更高更宽）：深色门板、浅色门框，上半截一排竖棂，斜着看也认得出是门。
// 人（小偷、醒着的家丁和家里人）走到一米以内门往外推开，走过去一会儿再合上；转 0.3 秒，门轴在门框上。
// 关着的门挡视线，开着不挡。小偷推门会「吱」一声，传两米半，睡着的人离得近会翻身。
const doors = [], doorGroup = new THREE.Group(); scene.add(doorGroup);
{
  const wood = new THREE.MeshStandardNodeMaterial({ color: '#4A2C1A', roughness: 0.75 });
  const frame = new THREE.MeshStandardNodeMaterial({ color: '#B98A55', roughness: 0.7 });
  const stud = new THREE.MeshStandardNodeMaterial({ color: '#D9B36A', roughness: 0.4, metalness: 0.5 });
  for (const w of WALLS) {
    if (w.style === 'fence') continue;
    for (const [d0, d1] of w.doors) {
      const m = (d0 + d1) / 2, width = d1 - d0, gate = w.style === 'yard';
      const [cx, cz] = w.axis === 'x' ? [w.at, m] : [m, w.at];
      const fy = Math.max(floorAt(cx + (w.axis === 'x' ? 0.3 : 0), cz + (w.axis === 'z' ? 0.3 : 0)), floorAt(cx - (w.axis === 'x' ? 0.3 : 0), cz - (w.axis === 'z' ? 0.3 : 0)));
      const H = Math.max(0.85, (theme.wallHeights?.[w.style] ?? w.h ?? (w.tall ? 3.0 : 0.55)) - 0.05);
      const g = new THREE.Group(); g.position.set(cx, fy, cz); g.rotation.y = w.axis === 'x' ? Math.PI / 2 : 0; doorGroup.add(g);   // 本地 x 顺着墙
      const leaves = [];
      for (const s of [-1, 1]) {
        const hinge = new THREE.Group(); hinge.position.set(s * width / 2, 0, 0); g.add(hinge);
        const lw = width / 2 - 0.02, T = gate ? 0.09 : 0.06;
        const panel = (bw, bh, bx, by, mat, d = T) => { const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, d), mat); b.position.set(bx, by, 0); b.castShadow = true; hinge.add(b); return b; };
        panel(lw, H, -s * lw / 2, H / 2, wood);                                   // 门板
        panel(lw, 0.05, -s * lw / 2, H - 0.025, frame, T + 0.02);                 // 上下框、外侧竖框
        panel(lw, 0.05, -s * lw / 2, 0.06, frame, T + 0.02);
        panel(0.05, H, -s * 0.025, H / 2, frame, T + 0.02);
        const top = Math.max(0.3, H * 0.35);
        for (let k = 1; k <= 3; k++) panel(0.025, top, -s * (lw * k / 4), H - 0.05 - top / 2, frame, T + 0.01);   // 竖棂
        panel(lw, 0.035, -s * lw / 2, H - 0.05 - top, frame, T + 0.015);
        if (gate) for (let r = 1; r <= 3; r++) for (let k = 1; k <= 3; k++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), stud); b.position.set(-s * lw * k / 4, (H - top) * r / 4, T / 2 + 0.01); hinge.add(b); }   // 大门门钉
        // 一扇门板的零件按材质并成一块（门板、框、门钉各一块），不然十几扇门几百个小方块各画一次
        const parts = new Map();
        for (const c of [...hinge.children]) { c.updateMatrix(); const gg = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone(); gg.applyMatrix4(c.matrix); if (!parts.has(c.material)) parts.set(c.material, []); parts.get(c.material).push(gg); hinge.remove(c); }
        for (const [mat, list] of parts) { const mm = new THREE.Mesh(mergeGeometries(list), mat); mm.castShadow = true; hinge.add(mm); }
        leaves.push({ hinge, s });
      }
      // 关着时挡视线的那一块，开了挪走
      const sight = w.axis === 'x' ? { x0: w.at - 0.06, x1: w.at + 0.06, z0: d0, z1: d1 } : { x0: d0, x1: d1, z0: w.at - 0.06, z1: w.at + 0.06 };
      SIGHT.push(sight);
      doors.push({ w, cx, cz, d0, d1, axis: w.axis, leaves, open: 0, swing: 1, hold: 0, sight, closed: { ...sight }, gate });
    }
  }
}
const FAR_BOX = { x0: -999, x1: -998, z0: -999, z1: -998 };
function updateDoors(dt) {
  const movers = [player, ...npcs.filter(n => n.mode !== 'sleep' && n.mode !== 'lie')];
  for (const d of doors) {
    let who = null;
    for (const m of movers) {
      if (m === player && player.hidden) continue;
      const along = d.axis === 'x' ? m.z : m.x, across = d.axis === 'x' ? m.x - d.cx : m.z - d.cz;
      const off = Math.max(d.d0 - along, along - d.d1, 0);
      if (Math.hypot(off, across) < 1.0) { who = { m, across }; break; }
    }
    if (who) {
      if (d.hold <= 0) {   // 刚推门（偷看时开的那条缝不算，推开照样吱一声）
        if (d.open < 0.05) d.swing = who.across > 0 ? -1 : 1;   // 往离人远的那边推
        if (who.m === player) noise({ x: d.cx, z: d.cz }, d.gate ? 3.5 : 2.5, 0.35);
      }
      d.hold = 0.6;
    } else d.hold -= dt;
    if (d.peek && d.hold <= 0 && d.open < 0.05) d.swing = (d.axis === 'x' ? player.x - d.cx : player.z - d.cz) > 0 ? -1 : 1;
    const want = d.hold > 0 ? 1 : d.peek ? 0.18 : 0;   // 门边偷看：悄悄推开一条缝
    d.open += Math.sign(want - d.open) * Math.min(Math.abs(want - d.open), dt / 0.3);
    const e = d.open * d.open * (3 - 2 * d.open);
    for (const l of d.leaves) l.hinge.rotation.y = l.s * d.swing * e * 1.45;
    Object.assign(d.sight, d.open > 0.4 ? FAR_BOX : d.closed);
  }
}

// ---------------------------------------------------------------------------- 巡逻路线
const patrolDots = [];
// 地上一串均匀的小点标出家丁走的路。哪儿停、哪儿回头不标，得自己看他走两圈摸出来。
{
  const pts = [];
  for (const n of npcs) if (n.kind === 'guard') {
    let carry = 0.45;   // 整圈连着量间距，路线点上不留痕迹
    n.def.route.forEach((p, i) => {
      let a = p;
      for (const q of n.legs[i]) {
        const d = Math.hypot(q.x - a.x, q.z - a.z);
        let t = carry;
        for (; t < d; t += 0.45) pts.push({ x: a.x + (q.x - a.x) * t / d, z: a.z + (q.z - a.z) * t / d });
        carry = t - d; a = q;
      }
    });
  }
  const dots = (list, r, color, op) => {   // 返回 InstancedMesh，关灯时按位置一颗颗藏
    const im = new THREE.InstancedMesh(new THREE.CircleGeometry(r, 16), new THREE.MeshBasicNodeMaterial({ color, transparent: true, opacity: op, depthWrite: false }), list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), one = new THREE.Vector3(1, 1, 1);
    list.forEach((p, i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, groundY(p.x, p.z) + 0.04, p.z), q, one)));
    im.renderOrder = 2; scene.add(im); im.userData.list = list; im.userData.shown = list.map(() => true);
    return im;
  };
  patrolDots.push(dots(pts, 0.055, '#FFE7A0', 0.6));
}

// ---------------------------------------------------------------------------- 关灯：没去过的屋是暗的
// 院子上空罩一层半透明的深蓝，没去过的地方只剩两三成亮，墙和家具隐约看得见，像屋里没点灯只有月光。
// 罩子的透明度来自一张低分辨率的「亮开」图：每格 0.7 米，走进哪间屋（院子各块也算一间）整间的格子开始变亮，
// 不属于任何一间的地方（大门外、夹道）按小偷身边一圈亮开。每格的亮度 0.8 秒里慢慢升上去（灯一盏盏点起来），
// 图再在 CPU 上模糊一遍，明暗交界软成一米来宽的过渡，不会在墙上一刀切。
// 暗处的家丁、睡着的人、赃物、巡逻点直接藏起来（半透明罩子底下还看得出人影，会暴露位置）。
// 压暗在后期里按像素的世界坐标做（见渲染那段），不再是一层悬空的罩子。
const FOG_Y = 4.4, FC = 0.7, DIM = 0.82, FADE = 0.8;
const zoneRooms = ROOMS.filter(rm => !rm.outside);
const fog = (() => {
  const M = 16, x0 = BOUNDS.x0 - M, z0 = BOUNDS.z0 - M, nx = Math.ceil((BOUNDS.x1 - BOUNDS.x0 + 2 * M) / FC), nz = Math.ceil((BOUNDS.z1 - BOUNDS.z0 + 2 * M) / FC);   // 院外也罩上，一直铺到镜头看得见的边
  const cells = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * FC, z = z0 + (j + 0.5) * FC;
    cells.push({ x, z, room: zoneRooms.find(rm => x >= rm.x0 && x < rm.x1 && z >= rm.z0 && z < rm.z1)?.id ?? null, open: false, v: 0 });
  }
  const data = new Uint8Array(nx * nz * 4);
  const tex = new THREE.DataTexture(data, nx, nz);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const w = nx * FC, h = nz * FC;
  fogTexNode.value = tex; fogMap.x0.value = x0; fogMap.z0.value = z0; fogMap.w.value = w; fogMap.h.value = h;
  return { cells, data, tex, nx, nz, x0, z0, blur: new Float32Array(nx * nz), tmp: new Float32Array(nx * nz), dirty: true };
})();
// 门口偷看：站在门边一米半以内，从小偷的位置透过门洞往里看，六米内、没被墙和高柜子挡住的地方先亮开。
// 关着的门也算（推开一条缝偷看，不出声）。
function peekDoors(x, z) {
  for (const d of doors) {
    const along = d.axis === 'x' ? z : x, across = d.axis === 'x' ? x - d.cx : z - d.cz;
    const off = Math.max(d.d0 - along, along - d.d1, 0);
    d.peek = !player.hidden && Math.hypot(off, across) < 1.7 && Math.abs(across) > 0.15;
    if (!d.peek) continue;
    const near = SIGHT.filter(b => b !== d.sight && b.x1 > x - 7 && b.x0 < x + 7 && b.z1 > z - 7 && b.z0 < z + 7);
    for (let i = 0; i <= 10; i++) {
      const a = d.d0 + 0.15 + (d.d1 - d.d0 - 0.3) * i / 10;
      const px = d.axis === 'x' ? d.cx : a, pz = d.axis === 'x' ? a : d.cz;
      let dx = px - x, dz = pz - z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const t = castRay(x, z, dx, dz, L + 6, near);
      for (let s = L; s < t; s += FC * 0.5) {
        const cx = x + dx * s, cz = z + dz * s;
        const c = fog.cells[Math.floor((cz - fog.z0) / FC) * fog.nx + Math.floor((cx - fog.x0) / FC)];
        if (c && !c.open) { c.open = true; fog.dirty = true; }
      }
    }
  }
}
function revealAround(x, z) {
  peekDoors(x, z);
  const inRooms = zoneRooms.filter(rm => x > rm.x0 - 0.35 && x < rm.x1 + 0.35 && z > rm.z0 - 0.35 && z < rm.z1 + 0.35).map(rm => rm.id);
  // 在屋里（院子各块也算）只亮这间；站在不属于任何屋的地方才按身边一圈亮，免得隔着墙把墙外也照亮。
  for (const c of fog.cells) if (!c.open && (c.room ? inRooms.includes(c.room) : !inRooms.length && Math.hypot(c.x - x, c.z - z) < 4)) c.open = true;
}
// 每帧：开着的格子亮度往 1 走；有变化就重新模糊、写进图里。
function stepFog(dt) {
  let moving = false;
  for (const c of fog.cells) if (c.open && c.v < 1) { c.v = Math.min(1, c.v + dt / FADE); moving = true; }
  if (!moving && !fog.dirty) return;
  fog.dirty = false;
  const { nx, nz, blur, tmp, data } = fog;
  fog.cells.forEach((c, k) => (blur[k] = c.v * c.v * (3 - 2 * c.v)));
  for (let pass = 0; pass < 2; pass++) {            // 横竖各一遍 3 格平均，两遍下来过渡约一米
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let sum = 0, n = 0; for (let d = -1; d <= 1; d++) { const ii = i + d; if (ii >= 0 && ii < nx) { sum += blur[j * nx + ii]; n++; } }
      tmp[j * nx + i] = sum / n;
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let sum = 0, n = 0; for (let d = -1; d <= 1; d++) { const jj = j + d; if (jj >= 0 && jj < nz) { sum += tmp[jj * nx + i]; n++; } }
      blur[j * nx + i] = sum / n;
    }
  }
  // 贴图第 0 行在平面南边（转平以后 v=0 朝 +z），格子第 0 行在北边，要倒过来写。
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) data[((nz - 1 - j) * nx + i) * 4] = Math.round(blur[j * nx + i] * 255);
  fog.tex.needsUpdate = true;
}
function revealed(x, z) {
  const i = Math.floor((x - fog.x0) / FC), j = Math.floor((z - fog.z0) / FC);
  const c = fog.cells[j * fog.nx + i];
  if (Math.hypot(x - player.x, z - player.z) < 4.2) return true;   // 身边一圈总看得见
  return c ? c.v > 0.5 : true;
}
// 暗处的东西藏起来，亮开以后再露面。
function hideInDark() {
  for (const im of patrolDots) {
    const { list, shown } = im.userData; let changed = false;
    list.forEach((p, i) => {
      const on = revealed(p.x, p.z); if (on === shown[i]) return;
      shown[i] = on; changed = true;
      const m = new THREE.Matrix4(); im.getMatrixAt(i, m);
      const pos = new THREE.Vector3().setFromMatrixPosition(m);
      m.compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), new THREE.Vector3().setScalar(on ? 1 : 0));
      im.setMatrixAt(i, m);
    });
    if (changed) im.instanceMatrix.needsUpdate = true;
  }
  for (const l of loot) if (!l.taken) {   // 东西本身进了屋才露面；头顶的金菱形一直在，指着该去哪儿
    const vis = revealed(l.reach.x, l.reach.z), inner = l.mesh.children[0];
    l.mesh.visible = true; for (const c of inner.children) c.visible = vis || c === inner.userData.mark;
  }   // 按站着拿的地方算：东西贴着后墙，那一格常常算不进屋里
}
revealAround(player.x, player.z);

// ---------------------------------------------------------------------------- 小偷的手上动作
// 拿东西：前 0.3 秒弓身伸右手去抓，后 0.3 秒抽回来往背后的布袋里塞。躲：0.25 秒里一缩头钻进去，然后人不见。
function actPose(dt) {
  const a = player.act; if (!a) return null;
  a.t += dt;
  const crouch = { thighL: -0.95, thighR: -0.95, kneeL: 1.65, kneeR: 1.65, lean: 0.55, head: -0.3 };
  if (a.kind === 'snatch') {
    if (a.t > 0.17 && !a.held) { a.held = true; player.fig.j.elbowR.attach(a.l.mesh); a.l.mesh.position.set(0, -0.32, 0.06); a.l.mesh.scale.setScalar(0.7); const inner = a.l.mesh.children[0]; inner.children.forEach((c, i) => (c.visible = i === 0)); }   // 抓到手里
    if (a.t > 0.3 && !a.stuffed) { a.stuffed = true; a.l.mesh.visible = false; player.sack.scale.setScalar(0.7 + 0.15 * player.loot.length); }
    if (a.t > 0.65) { player.act = null; return null; }
    return a.t < 0.3
      ? { ...crouch, lean: 0.85, armR: -1.55, elbowR: -0.1, armRz: -0.1, armL: -0.6, elbowL: -1.4, armLz: 0.6 }
      : { ...crouch, twist: -0.5, armR: 0.9, elbowR: -1.6, armRz: -0.3, armL: -0.6, elbowL: -1.4, armLz: 0.6, headY: -0.6 };
  }
  if (a.kind === 'duck') {
    if (a.t > 0.25) {
      player.act = null; const h = player.hidden;
      if (h) { player.x = h.x; player.z = h.z; player.fig.root.visible = false; }
      return null;
    }
    return { ...crouch, thighL: -1.3, thighR: -1.3, kneeL: 2.1, kneeR: 2.1, lean: 0.9, head: -0.6, armL: -1.6, armR: -1.6, elbowL: -2.2, elbowR: -2.2 };
  }
  return null;
}

// 人淡入淡出：每个人第一次用到时把身上的材质各复制一份，一开始就设成可透明，之后只改 opacity（不重新编译）。
function fadeFigure(n, seen, dt) {
  if (!n.fadeMats) {
    const m = new Map();
    n.fig.root.traverse(o => { if (!o.isMesh) return; const k = o.material; if (!m.has(k)) { const c = k.clone(); c.transparent = true; m.set(k, c); } o.material = m.get(k); });
    n.fadeMats = [...m.values()]; n.alpha = seen ? 1 : 0;
  }
  const a0 = n.alpha;
  n.alpha = seen ? Math.min(1, n.alpha + dt / 0.35) : Math.max(0, n.alpha - dt / 0.35);
  n.fig.root.visible = n.alpha > 0.001;
  if (n.alpha !== a0 || !n.fadeSet) { for (const mt of n.fadeMats) mt.opacity = n.alpha; n.fadeSet = true; }
}

// ---------------------------------------------------------------------------- 寻物指引
// 还没偷的东西不在画面里时，屏幕边上一只金箭头指过去（带名字）；东西进了画面箭头就收起来。三件都到手后改成指大门。
const guideTmp = new THREE.Vector3();
function makeArrow(name) { const a = document.createElement('div'); a.className = 'garrow'; a.innerHTML = `<i></i><span>${name}</span>`; tagsEl.append(a); return a; }
const guides = loot.map(l => ({ l, el: makeArrow(l.name) }));
const exitGuide = { el: makeArrow('大门') };
function placeArrow(el, x, y, z, show) {
  if (!show) { el.style.display = 'none'; return; }
  guideTmp.set(x, y, z).project(cam);
  let nx = guideTmp.x, ny = guideTmp.y;
  if (guideTmp.z > 1) { nx = -nx; ny = -ny; }   // 在镜头背后：方向反过来
  else if (Math.abs(nx) < 0.9 && Math.abs(ny) < 0.85) { el.style.display = 'none'; return; }
  const W = innerWidth, H = innerHeight, m = 46;
  let dx = nx * W / 2, dy = -ny * H / 2;
  const k = Math.min((W / 2 - m) / Math.max(1e-3, Math.abs(dx)), (H / 2 - m) / Math.max(1e-3, Math.abs(dy)));
  dx *= k; dy *= k;
  let sx = W / 2 + dx, sy = H / 2 + dy;
  const card = $('#quest').getBoundingClientRect();   // 别躲到左上角的清单后面
  if (sx < card.right + 20 && sy < card.bottom + 24) { if (Math.abs(dx) * H > Math.abs(dy) * W) sy = card.bottom + 30; else sx = card.right + 30; }
  el.style.display = '';
  el.style.transform = `translate(${sx}px, ${sy}px)`;
  el.firstChild.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(dy, dx)}rad)`;
}
function updateGuides() {
  const play = state === 'play';
  for (const g of guides) placeArrow(g.el, g.l.x, 1.5, g.l.z, play && !g.l.taken);
  placeArrow(exitGuide.el, EXIT.x, 1, EXIT.z, play && player.loot.length === loot.length);
}

// ---------------------------------------------------------------------------- 主循环
let last = performance.now(), elapsed = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
  if (state === 'play') updatePlayer(dt);
  updateDoors(dt); updateOcclusion(dt);
  revealAround(player.x, player.z); stepFog(dt); hideInDark();
  for (const n of npcs) {
    if (state === 'play') updateNpc(n, dt);
    updateSight(n, dt);
    const lying = n.mode === 'sleep' || (n.mode === 'rise' && n.t < 0.4) || (n.mode === 'lie' && n.t > 0.4);
    n.fig.setEyes?.(lying);
    placeFigure(n, lying ? 'lie' : 'stand', n.walking, dt);
    if (n.toss) n.fig.root.rotateZ(Math.sin(n.toss * Math.PI) * 0.35);   // 翻身：往一边侧一下再躺回去
    if (n.lantern) {
      n.lantern.g.getWorldPosition(n.lantern.light.position); n.lantern.light.position.y -= 0.2;
      n.lantern.light.intensity = 5 + Math.sin(elapsed * 7 + n.ph) * 0.4;
    }
    placeTag(n);
    // 暗处的人不露面，但不是一下子没了：走进亮过的地方在 0.35 秒里淡出来，走进暗处淡下去（原来是直接开关，看着像闪现）。
    const seen = revealed(n.x, n.z);
    fadeFigure(n, seen, dt);
    if (n.alpha < 0.02) n.tag.style.display = 'none'; else n.tag.style.opacity = n.alpha;
    if (n.fan.visible && n.alpha < 0.5) n.fan.visible = false;
    if (n.lantern) n.lantern.light.intensity *= n.alpha;   // 不用 visible：灯的个数一变，所有材质都要重新编译，一卡一下
  }
  placeFigure(player, player.hug ? (player.hug > 0 ? 'hugR' : 'hugL') : player.running && player.moving ? 'dash' : 'sneak', player.moving, dt, actPose(dt));
  for (const f of world.tick) f(elapsed);
  for (const l of loot) if (!l.taken && l.mesh.visible) l.mesh.children[0].userData.tick(elapsed, cam);
  exitRing.material.opacity = 0.5 + 0.3 * Math.sin(elapsed * 3);
  for (const h of hides) h.ring.material.opacity = Math.hypot(h.x - player.x, h.z - player.z) < 2.5 ? 0.7 : 0.18;

  if (state === 'play') {
    const it = nearestInteractable();
    $('#prompt').hidden = !it;
    if (it) $('#promptText').textContent = it.label;
    if (player.loot.length === loot.length && Math.hypot(player.x - EXIT.x, player.z - EXIT.z) < 0.75) end(true);
    $('#stance').textContent = player.hidden ? `躲在${player.hidden.name}里` : player.running ? '跑（脚步响）' : '走（轻手轻脚）';
  }
  updateCamera(dt);
  updateGuides();
  pipeline.render();
});

window.__game = { dbg: { ROOMS, WALL_RUNS, SOLIDS, STATIONS, SLEEPERS, LOOT, HIDES, EXIT, START }, occluders, renderer, cam, scene, THREE, player, npcs, loot, camState, get state() { return state; }, start, end, doors, fog, SOLIDS, SIGHT, nav };
