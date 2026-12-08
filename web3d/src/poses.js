// 动作陈列（poses.html）：动作库里每一段动作摆一个小人，一排排放着，检查动作和手里的家什。
// 坐着的垫一个凳子，泡澡的放进一只桶里，睡觉的躺在床板上。
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Figure } from './people.js';
import { CLIPS, sample } from './actions.js';
import { box, cyl } from './kit.js';

const DEFS = [
  { body: 'father', look: { skin: '#E4B48C', hair: '#1E1814', top: '#3F5F8A', trim: '#2F4466', bottom: '#2F3A4A', shoe: '#1E1A18', hairStyle: 'short' } },
  { body: 'mother', look: { skin: '#F2CBA8', hair: '#1E1814', top: '#7A9A6A', trim: '#E8DCC0', bottom: '#3F4A5A', shoe: '#2E2626', hairStyle: 'updo' } },
  { body: 'grandpa', look: { skin: '#D9A880', hair: '#CFCAC2', top: '#6E5A48', trim: '#4A3A2E', bottom: '#3E3630', shoe: '#1E1A18', hairStyle: 'bald', beard: true } },
  { body: 'grandma', look: { skin: '#EDC4A2', hair: '#D8D4CE', top: '#5A6A80', trim: '#3E4A5A', bottom: '#3E3A3A', shoe: '#2E2626', hairStyle: 'band' } },
  { body: 'child', look: { skin: '#F6D2B4', hair: '#1E1814', top: '#E0B04A', trim: '#C2463E', bottom: '#C2463E', shoe: '#2E2626', hairStyle: 'knots' } },
];
const NAMES = { stir: '翻炒', toss: '颠锅', stoke: '添柴', taste: '尝味', scoop: '舀水', chop: '劈柴', stack: '码柴', grind: '推磨', pour_grain: '添粮',
  crank: '摇辘轳', lift_bucket: '提水', hang: '晾衣', shake: '抖衣裳', rake: '耙谷', winnow: '扬场', scatter: '撒食', peer: '看鱼', sprinkle: '喂鱼',
  bird: '逗鸟', cat: '逗猫', feed_horse: '喂马', bow: '上香', pray: '合掌', rummage: '翻旧物', taiji: '太极', write: '写字', ink: '磨墨', read: '看书',
  think: '托腮', comb: '梳头', mirror: '照镜', sew: '刺绣', eat: '吃饭', sip: '喝茶', fan: '扇扇子', chat: '聊天', doze: '打盹', chess: '下棋',
  sleep: '睡觉', soak: '泡澡', scrub: '搓澡', splash: '撩水', idle: '站着', stretch: '伸懒腰' };

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
await renderer.init();
const scene = new THREE.Scene(); scene.background = new THREE.Color('#E9E2D2');
scene.add(new THREE.HemisphereLight('#FFF6E6', '#8A7A62', 1.6));
const sun = new THREE.DirectionalLight('#FFF1DA', 2.4); sun.position.set(8, 14, 10); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 }); scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardNodeMaterial({ color: '#CDBB98', roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

// ?only=chop,stir 只摆这几段（一排）；不写就全摆出来。
const only = new URLSearchParams(location.search).get('only');
const names = only ? only.split(',').filter(n => CLIPS[n]) : Object.keys(CLIPS), COLS = only ? names.length : 8, GAP = 2.3;
// 按屏幕横竖排：往右是 (1,0,-1)，往后是 (-1,0,-1)（镜头在东南上方）。
const at = i => { const c = i % COLS, r = Math.floor(i / COLS), k = GAP / Math.SQRT2; return [(c - r) * k, -(c + r) * k]; };
const rows = Math.ceil(names.length / COLS);
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
const [cx0, cz0] = at(0), [cx1, cz1] = at(names.length - 1);
const center = new THREE.Vector3((cx0 + cx1) / 2, 0, (cz0 + cz1) / 2);
cam.position.copy(center).add(new THREE.Vector3(14, 12, 14)); cam.zoom = 1;
const controls = new OrbitControls(cam, renderer.domElement); controls.target.copy(center);
controls.enableRotate = false; controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
const VIEW = 7;
function resize() { const a = innerWidth / innerHeight; Object.assign(cam, { left: -VIEW * a, right: VIEW * a, top: VIEW, bottom: -VIEW }); cam.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); }
addEventListener('resize', resize); resize();

const tags = document.getElementById('tags'), actors = [];
// 坐着的动作都用 SIT 打底（大腿 -1.45、膝 1.45），泡澡的大腿 -1.2、膝 0.9；蹲着的不算坐。
const kindOf = c => c === CLIPS.sleep ? 'lie' : c.base.kneeL === 1.45 && c.base.thighL === -1.45 ? 'sit' : c.base.thighL === -1.2 && c.base.kneeL === 0.9 ? 'bathe' : 'stand';
names.forEach((name, i) => {
  const c = CLIPS[name], fig = new Figure(DEFS[i % DEFS.length]), B = fig.B;
  const [x, z] = at(i), kind = kindOf(c);
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g); g.add(fig.root);
  fig.root.rotation.y = 0;   // 斜侧着对镜头，往前伸的手看得出来
  if (kind === 'sit') { const h = B.KNEE + 0.03; box(g, 0.4, h, 0.38, -0.12 * Math.SQRT1_2, 0, -0.12 * Math.SQRT1_2, '#8A6440'); fig.root.position.y = h + B.LEG_R - B.HIP; }
  if (kind === 'bathe') { cyl(g, 0.48, 0.58, 0, 0, 0, '#9A7048', { rb: 0.43 }); fig.root.position.y = 0.1 + B.LEG_R - B.HIP; }
  if (kind === 'lie') { box(g, 0.8, 0.45, 1.9, 0, 0, 0, '#B89A6A'); fig.root.rotation.set(-Math.PI / 2, 0, 0, 'YXZ'); fig.root.position.set(0, 0.45 + B.BODY[0] * 0.5 + 0.08, B.HEAD_C * 0.5); }
  const tag = document.createElement('div'); tag.textContent = `${NAMES[name] ?? name} · ${name}`; tags.appendChild(tag);
  actors.push({ fig, c, t: i * 0.37 % c.len, kind, tag, g });
});
const _v = new THREE.Vector3();
let last = performance.now(), ph = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; ph += dt * 3;
  controls.update();
  for (const a of actors) {
    a.t = (a.t + dt) % a.c.len;   // 每段动作自己循环
    a.fig.animate(dt, a.kind, ph, false, sample(a.c, a.t), a.c.props);
    _v.set(0, -0.15, 0).add(a.g.position).project(cam);
    a.tag.style.left = `${(_v.x + 1) / 2 * innerWidth}px`; a.tag.style.top = `${(1 - _v.y) / 2 * innerHeight}px`;
  }
  renderer.render(scene, cam);
});
window.__poses = { actors, cam, controls, at };
