// 无界面读出富户大院的布局（房间、墙、家具），给小偷版调关卡用：node tools/dump-plan.mjs
import { createServer } from 'vite';
globalThis.location = { search: '' };
const s = await createServer({ server: { middlewareMode: true }, logLevel: 'error' });
const { fromPack } = await s.ssrLoadModule('/src/plan-pack.js');
const L = fromPack();
const f = n => Math.round(n * 100) / 100;
const out = L.STATIONS.filter(s => !['riverside', 'bamboo_grove', 'field_ridge', 'hill_path', 'village_tree'].includes(s.room))
  .map(s => [s.room, s.type, s.model || '', f(s.x), f(s.z), f(s.w), f(s.d), Math.round(s.ry * 57.3), s.noBlock ? 'nb' : '', s.spots.map(p => p.pose).join('/')].join(' '));
console.log(out.join('\n'));
await s.close();
