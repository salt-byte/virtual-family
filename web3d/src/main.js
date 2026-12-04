import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildHouse } from './house.js';
import { modern } from './theme-modern.js';
import { ancient } from './theme-ancient.js';
import { qijia } from './theme-qijia.js';
import { OLD } from './plan.js';
import { Figure } from './people.js';
import { Person } from './sim.js';
import { STATIONS, ROOMS } from './plan.js';
import { clearMats } from './kit.js';
import { pass, mrt, output, normalView, mix, float } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { texturize } from './textures.js';
import { settled } from './models.js';
import { mergeStatic } from './merge.js';
import { addAnimals, tickAnimals } from './animals.js';
import { CAM_OFF } from './view.js';
import { setFocus } from './xray.js';

const THEMES = OLD ? { modern, ancient } : { qijia };
const MAX_LIGHTS = 12;
const $ = s => document.querySelector(s);

// ---------------------------------------------------------------------------- renderer
const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));   // 视网膜屏上像素少一半多，后处理省很多
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);
await renderer.init();
const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2（浏览器不支持 WebGPU，已回退）';

const scene = new THREE.Scene();
const sky = new THREE.Color();
scene.background = sky;

// An orthographic camera looking down at the house from the south-east, the way a life sim does.
const VIEW = 15;
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const target = OLD ? new THREE.Vector3(8, 0, 10) : new THREE.Vector3(30, 0, 16);   // 农家院：开局对着院子
// 从南边略偏东看进屋（像 Virtual Families）：方位偏 20°、俯角 40°，一间屋的长边正好横着铺满屏幕。

cam.position.copy(target).add(CAM_OFF);
cam.zoom = OLD ? 1.45 : 3.0;   // 镜头近：一间屋子差不多占半个屏幕
const controls = new OrbitControls(cam, renderer.domElement);
controls.target.copy(target);
controls.enableDamping = true;
controls.minPolarAngle = 0.5; controls.maxPolarAngle = 1.2;
controls.minZoom = 0.6; controls.maxZoom = 10;
controls.enableZoom = OLD;   // 固定远近，只能拖动平移
controls.screenSpacePanning = false;
// 固定视角：不能转，左键拖动平移、滚轮缩放。?orbit 临时恢复旋转。
if (!new URLSearchParams(location.search).has('orbit')) {
  controls.enableRotate = false;
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
}
function resize() {
  const a = innerWidth / innerHeight;
  cam.left = -VIEW * a; cam.right = VIEW * a; cam.top = VIEW; cam.bottom = -VIEW;
  cam.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize); resize();

// Sun, sky light.
const hemi = new THREE.HemisphereLight('#ffffff', '#8a7a66', 1.2);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff3dc', 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 90 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
// 阴影不每帧重画：太阳走得很慢，人走路的影子隔两帧更新一次看不出来，阴影这一遍的开销少三分之二。
sun.shadow.autoUpdate = false;
let shadowTick = 0;
sun.target.position.copy(target);
scene.add(sun, sun.target);

// 画面风格（后处理栈）。泛光一直在：夜里的灯和灯笼会晕开。
const pipeline = new THREE.RenderPipeline(renderer);
// 场景多输出一张法线图，给环境光遮蔽用：墙角、家具脚下暗一点，东西才「落」在地上。
const scenePass = pass(scene, cam);
scenePass.setMRT(mrt({ output, normal: normalView }));
const aoPass = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), cam);
aoPass.resolutionScale = 0.5;
aoPass.radius.value = 0.6; aoPass.distanceExponent.value = 1.2; aoPass.scale.value = 1.3;
const col = scenePass.getTextureNode('output').mul(mix(float(1), aoPass.getTextureNode().r, 0.85));
const glow = bloom(col, 0.0, 0.5, 0.82);
pipeline.outputNode = col.add(glow);

// ---------------------------------------------------------------------------- world
let world = null, theme = null, people = [], lights = [], animals = [], allLamps = [], lampKey = null;
function placeLights(t) {
  const key = `${Math.round(t.x)},${Math.round(t.z)}`;   // 镜头挪过一米才重排
  if (key === lampKey) return; lampKey = key;
  const near = allLamps.map(l => [l, Math.hypot(l.p.x - t.x, l.p.z - t.z) - l.power]).sort((a, b) => a[1] - b[1]).slice(0, lights.length);
  near.forEach(([l], i) => { const pl = lights[i]; pl.position.copy(l.p); pl.color.set(l.hex); pl.distance = l.range; pl.userData.power = l.power; });
}
const labels = $('#labels');
const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.4, 40), new THREE.MeshBasicNodeMaterial({ color: '#E5533C', transparent: true, opacity: 0.95, depthWrite: false }));
ring.rotation.x = -Math.PI / 2; ring.renderOrder = 2;
let selected = null;

function load(id) {
  if (world) {
    scene.remove(world.group);
    world.group.traverse(o => { if (o.isMesh) { o.geometry.dispose(); } });
    for (const l of lights) scene.remove(l);
    for (const p of people) scene.remove(p.fig.root);
    for (const st of STATIONS) for (const s of st.spots) s.taken = null;
    labels.innerHTML = '';
    clearMats();
  }
  theme = THEMES[id]();
  world = buildHouse(theme);
  scene.add(world.group);
  world.group.updateMatrixWorld(true);
  // The strongest lamps become real lights; the rest only glow.
  lights = [];
  // 灯比真光源多（灯台、蜡烛、灶火……）：固定 MAX_LIGHTS 个真光源，跟着镜头挪到离画面中心最近的那几盏灯上（placeLights）。
  // 数量不变，着色器不用重编；镜头一次只看一间屋，照亮的正好是看得见的灯。
  allLamps = world.lamps.map(l => ({ ...l, p: l.parent.localToWorld(new THREE.Vector3(l.x, l.y, l.z)) }));
  for (let i = 0; i < Math.min(MAX_LIGHTS, allLamps.length); i++) {
    const pl = new THREE.PointLight('#ffffff', 0, 5, 1.6);
    scene.add(pl); lights.push(pl);
  }
  lampKey = null;
  people = theme.people.map((def, i) => {
    const fig = new Figure(def);
    scene.add(fig.root);
    const p = new Person(fig, def, theme, i);
    const tag = document.createElement('div');
    tag.className = 'tag'; tag.innerHTML = `<b>${def.name}</b><span></span>`;
    labels.appendChild(tag); p.tag = tag;
    return p;
  });
  selected = people[0];
  window.__vf = { people, get clock() { return clock; }, set clock(v) { clock = v; }, load };
  document.documentElement.dataset.theme = id;
  $('#themeName').textContent = theme.name;
  $('#themeBtn').textContent = id === 'modern' ? '换成古代大宅' : '换成现代别墅';
  texturize(world);
  for (const a of animals) scene.remove(a.root ?? a);
  animals = OLD ? [] : addAnimals(world, theme, scene);   // 牲口和宠物（animals.js），不进 world.group，不参与合并
  // 模型都挂上以后，把不会动的东西按材质合并成几个大网格（旧布局有会动的小件，不合并）。
  const built = world;
  settled().then(() => {
    if (world !== built || OLD) return;
    const r = mergeStatic(world.group);
    console.log(`[merge] ${r.before} meshes -> ${r.after}`);
  });   // 家具叠写实纹理：木纹、织纹、绒面、花岗岩台面
}

// 客厅质感试验：换材质前先把卡通材质换回来，换完再按当前设置重建。


// ---------------------------------------------------------------------------- clock & light
let clock = 9 * 60, speed = 1;   // game minutes; 1 real second = 1 game minute at ×1
const c = (h) => new THREE.Color(h);
function light(m) {
  const h = (m / 60) % 24;
  const elev = Math.sin(((h - 6) / 12) * Math.PI);           // >0 by day
  const day = THREE.MathUtils.smoothstep(elev, -0.1, 0.35);
  const dusk = Math.max(0, 1 - Math.abs(elev - 0.1) / 0.3) * (1 - day * 0.5);
  const night = 1 - THREE.MathUtils.smoothstep(elev, -0.15, 0.12);
  const az = ((h - 6) / 12) * Math.PI;
  const tg = controls.target;   // 太阳和阴影跟着镜头看的地方走
  sun.target.position.copy(tg);
  sun.position.set(tg.x + Math.cos(az) * 30, Math.max(4, elev * 34), tg.z - 8 + Math.sin(az) * 10);
  sun.intensity = 3.2 * day + 0.4 * dusk;
  sun.color.copy(c('#FFF3DC')).lerp(c('#FFB070'), dusk);
  hemi.intensity = 0.5 + 0.85 * day;
  hemi.color.copy(c('#FFFFFF')).lerp(c('#7C8FC8'), night);
  hemi.groundColor.copy(c('#8a7a66')).lerp(c('#2A2A40'), night);
  sky.copy(c(theme.sky.day)).lerp(c(theme.sky.dusk), dusk).lerp(c(theme.sky.night), night);
  placeLights(controls.target);
  for (const l of lights) l.intensity = l.userData.power * (0.15 + 0.85 * night) * (night > 0.05 ? 1 : 0.0);
  for (const g of theme.glows) g.emissiveIntensity = 0.15 + 2.6 * night;
  glow.strength.value = 0.15 + 0.75 * night;
  return { h, night };
}

// ---------------------------------------------------------------------------- input & UI
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let down = null;
renderer.domElement.addEventListener('pointerdown', e => (down = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, cam);
  const hit = ray.intersectObjects(people.map(p => p.fig.root), true)[0];
  if (hit) selected = people.find(p => p.fig === hit.object.userData.figure) || selected;
});
labels.addEventListener('click', e => {
  const t = e.target.closest('.tag'); if (!t) return;
  selected = people.find(p => p.tag === t) || selected;
});
// 点下面信息栏里的名字：镜头跟到这个人所在的屋。
$('#selName').style.cursor = 'pointer';
$('#selName').onclick = () => selected && goRoom(roomAt(selected.pos.x, selected.pos.z));
$('#themeBtn').onclick = () => OLD && load(theme.id === 'modern' ? 'ancient' : 'modern');
document.querySelectorAll('[data-speed]').forEach(b => (b.onclick = () => {
  speed = +b.dataset.speed;
  document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b));
}));
$('#skip').onclick = () => {   // jump to the next part of the day
  const h = (clock / 60) % 24;
  const stops = [7, 12, 18.5, 22, 30.9];
  const next = stops.find(s => s > h + 0.05) ?? 31;
  clock += (next - h) * 60 - 20;
};
$('#backend').textContent = backend;


// ---------------------------------------------------------------------------- loop
load(OLD ? 'ancient' : 'qijia');
// 贫寒 / 富贵两个模式：布局在页面加载时定（默认富户，plan-pack 读 ?poor 换贫寒农家），切换就是带上或去掉参数重新加载。
if (!OLD) {
  const rich = !new URLSearchParams(location.search).has('poor');
  $('#themeBtn').textContent = rich ? '看贫寒农家' : '看富户大院';
  $('#themeBtn').onclick = () => { const u = new URL(location.href); rich ? u.searchParams.set('poor', '') : u.searchParams.delete('poor'); location.href = u.toString().replace('poor=', 'poor'); };
  $('#themeName').textContent = rich ? '程府' : '程家小院';
}
// ---------------------------------------------------------------------------- 一屏一间屋
// 镜头对准一间屋，缩放到这间屋（连墙高）正好占满屏幕；拖动去别的屋，← → 键前后换，点下面信息栏的名字跟到那人所在的屋。
// 拖动照样能平移。
const roomList = OLD ? [] : ROOMS.filter(r => !r.outside);
const roomAt = (x, z) => roomList.find(r => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1);
let camGoal = null, curRoom = null;
function frameRoom(r) {
  const H = r.outdoor ? 1.0 : 1.3;   // 后墙只算下半截：墙顶出画也没关系，屋里的地面尽量铺满
  const fwd = CAM_OFF.clone().negate().normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const c = new THREE.Vector3((r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2);
  for (const x of [r.x0, r.x1]) for (const z of [r.z0, r.z1]) for (const y of [0, H]) {
    const p = new THREE.Vector3(x, y + (r.floorY ?? 0), z).sub(c);
    const sx = p.dot(right), sy = p.dot(up);
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  const a = innerWidth / innerHeight;
  // 上面标题栏、下面信息栏各占掉一点：可用高度按 78% 算，画面中心往下挪一点。
  const zoom = Math.min(2 * VIEW * a / ((x1 - x0) * 0.98), 2 * VIEW * 0.8 / (y1 - y0), 9);
  const mid = c.clone().addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2 - (VIEW / zoom) * 0.08);
  // 沿视线挪回地面（y = 0）上，平移起来和拖动一致
  mid.addScaledVector(fwd, -mid.y / fwd.y);
  return { target: mid, zoom };
}
function goRoom(r) {
  if (!r) return;
  curRoom = r; camGoal = frameRoom(r);
}
if (roomList.length) {
  addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = roomList.indexOf(curRoom), n = roomList.length;
    goRoom(roomList[((i < 0 ? 0 : i + (e.key === 'ArrowRight' ? 1 : -1)) + n) % n]);
  });
  addEventListener('resize', () => curRoom && goRoom(curRoom));
  controls.addEventListener('start', () => { camGoal = null; });   // 一拖动就不再自动飞
  const start = roomList.find(r => r.id === 'hall') ?? roomList[0];
  goRoom(start);
  controls.target.copy(camGoal.target);
  cam.position.copy(camGoal.target).add(CAM_OFF); cam.zoom = camGoal.zoom; cam.updateProjectionMatrix();
}
window.__cam = { cam, controls, goRoom, rooms: roomList }; window.__r = { renderer, scene, lights: () => lights };
const focusPts = [], _fp = Array.from({ length: 8 }, () => new THREE.Vector3());
let last = performance.now(), elapsed = 0;
let fpsT = 0, fpsN = 0;
const v = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
  const gameDt = dt * speed;
  clock += gameDt;
  const { h } = light(clock);
  for (const p of people) p.update(dt, clock % 1440, gameDt, speed);
  for (const f of world.tick) f(elapsed);
  tickAnimals(animals, gameDt > 0 ? dt : 0, clock % 1440);
  if (camGoal) {   // 换屋：镜头平滑飞过去
    const k = 1 - Math.exp(-dt * 6);
    const d = camGoal.target.clone().sub(controls.target).multiplyScalar(k);
    controls.target.add(d); cam.position.add(d);
    cam.zoom += (camGoal.zoom - cam.zoom) * k; cam.updateProjectionMatrix();
    if (d.length() < 1e-4 && Math.abs(camGoal.zoom - cam.zoom) < 1e-3) camGoal = null;
  }
  controls.update();
  // 透视圈：每个人的胸口 + 画面中心，挡在前面的树冠、亭子顶镂空（xray.js）
  focusPts.length = 0;
  for (const p of people) { if (focusPts.length >= 7) break; const r = p.fig.root.position; focusPts.push([_fp[focusPts.length].set(r.x, r.y + p.fig.height * 0.55, r.z), 1.1]); }
  focusPts.push([_fp[focusPts.length].set(controls.target.x, 0.6, controls.target.z), 2.8 * 3 / cam.zoom]);   // 画面中心：拉远时圈跟着放大
  setFocus(focusPts);

  // the selection ring and labels
  if (selected) { ring.position.set(selected.fig.root.position.x, 0.12, selected.fig.root.position.z); if (!ring.parent) scene.add(ring); }
  for (const p of people) {
    const r = p.fig.root;
    v.set(r.position.x, r.position.y + (['lie', 'swim'].includes(p.pose) && p.mode === 'act' ? 0.6 : p.fig.height + 0.25), r.position.z);
    if (['lie', 'swim'].includes(p.pose) && p.mode === 'act') { v.x -= Math.sin(p.face) * 0.6 * (p.pose === 'swim' ? -1 : 1); v.z -= Math.cos(p.face) * 0.6 * (p.pose === 'swim' ? -1 : 1); }
    v.project(cam);
    p.tag.style.transform = `translate(-50%, -100%) translate(${(v.x * 0.5 + 0.5) * innerWidth}px, ${(-v.y * 0.5 + 0.5) * innerHeight}px)`;
    p.tag.classList.toggle('sel', p === selected);
    p.tag.querySelector('span').textContent = p === selected ? p.label : (p.why === 'night' && p.mode === 'act' ? 'z z z' : '');
  }
  if (selected) {
    $('#selName').textContent = selected.def.name;
    $('#selDoing').textContent = selected.label;
    const prog = selected.why === 'free' && selected.mode === 'act' ? 1 - selected.left / selected.total : selected.mode === 'act' ? 1 : 0;
    $('#selBar').style.width = `${Math.round(prog * 100)}%`;
  }
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  const part = h < 5 ? '深夜' : h < 8 ? '清晨' : h < 11 ? '上午' : h < 13 ? '晌午' : h < 17 ? '下午' : h < 19.5 ? '傍晚' : h < 22 ? '晚上' : '深夜';
  $('#clock').textContent = `第 ${Math.floor(clock / 1440) + 1} 天 · ${part} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

  if (shadowTick++ % 3 === 0) sun.shadow.needsUpdate = true;
  pipeline.render();
  fpsN++; fpsT += dt;
  if (fpsT > 0.5) { $('#fps').textContent = `${Math.round(fpsN / fpsT)} fps`; fpsN = 0; fpsT = 0; }
});
