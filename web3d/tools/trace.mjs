// 总核对：用 JS 版逻辑（src/kernel）跑和 Godot 一样的一局，逐小时和 Godot 打的存档比。
//   Godot 那边：godot --headless --path game3d -s res://tools/trace.gd -- gold.jsonl 72
//   这边：    node tools/trace.mjs gold.jsonl [--hours=72] [--seed=1700000000] [--show=5]
// 比的时候 Godot 存档里的浮点 {"$f": "<64 位二进制>"} 还原成数字再比，int/float 的区别不算差异。
// 报出第一个不一样的小时、路径、两边的值；--show=N 多列几处。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Pack } from '../src/kernel/pack.js';
import { World } from '../src/kernel/world.js';
import { WorldSave } from '../src/kernel/world_save.js';
import * as gd from '../src/kernel/gd.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}=`)); return a ? a.split('=')[1] : d; };
const goldPath = process.argv[2];
const HOURS = +arg('hours', 72), SEED = +arg('seed', 1700000000), SHOW = +arg('show', 5), BOT = process.argv.includes('--bot');

const decode = v => {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') {
    const ks = Object.keys(v);
    if (ks.length === 1 && ks[0] === '$f') { const dv = new DataView(new ArrayBuffer(8)); dv.setBigInt64(0, BigInt(v.$f)); return dv.getFloat64(0); }
    const o = {}; for (const k of ks) o[k] = decode(v[k]); return o;
  }
  return v;
};
// 两边规范化成可比的样子：BigInt → 字符串，undefined → null
const norm = v => JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? String(x) : x === undefined ? null : x)));

function diff(a, b, p, out) {
  if (out.length >= SHOW) return;
  if (typeof a === 'number' && typeof b === 'number') { if (a !== b && !(Number.isNaN(a) && Number.isNaN(b))) out.push([p, a, b]); return; }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push([p + '.length', a.length, b.length]);
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], `${p}[${i}]`, out);
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) out.push([`${p}.${k}`, '(没有)', b[k]]);
      else if (!(k in b)) out.push([`${p}.${k}`, a[k], '(没有)']);
      else diff(a[k], b[k], `${p}.${k}`, out);
    }
    return;
  }
  if (a !== b) out.push([p, a, b]);
}

const gold = readFileSync(goldPath, 'utf8').trim().split('\n').map(l => decode(JSON.parse(l)));
const pack = Pack.load_dir(path.resolve(here, '../../game/packs/qijia'));
const w = new World(pack, SEED);
w.set_time(SEED, 8 * 3600);
const rows = [{ h: 0, phase: w.phase, save: WorldSave.to_dict(w) }];
const adopt = w.command({ type: 'adopt', pick: 0 });
rows.push({ h: 0, adopt, events: w.drain_events(), save: WorldSave.to_dict(w) });
for (let h = 1; h <= HOURS; h++) { w.advance(3600); const cmds = BOT ? bot(w, h) : []; rows.push({ h, cmds, events: w.drain_events(), save: WorldSave.to_dict(w) }); }

// 自动玩家：和 game3d/tools/trace.gd 的 _bot 一模一样。
function bot(w, h) {
  const out = [];
  for (const pr of [...w.proposals]) out.push(w.command({ type: 'answer_proposal', id: gd.int(gd.get(pr, 'id', -1)), accept: true }));
  for (const l of [...w.letters]) {
    out.push(w.command({ type: 'read_letter', letter: gd.int(gd.get(l, 'id', -1)) }));
    out.push(w.command({ type: 'answer_letter', letter: gd.int(gd.get(l, 'id', -1)), choice: 0 }));
  }
  if (!gd.is_empty(w.pet_offer)) out.push(w.command({ type: 'answer_stray', accept: true }));
  if (!gd.is_empty(w.pet_buyer)) out.push(w.command({ type: 'answer_buyer', accept: false }));
  if (h % 3 === 0) for (const p of [...w.people]) out.push(w.command({ type: 'praise', person: p.uid }));
  if (h % 24 === 12 && w.people.length) {
    const ids = Object.keys(w.pack.items);
    if (ids.length) {
      const item = ids[Math.trunc(h / 24) % ids.length];
      out.push(w.command({ type: 'buy', item, qty: 1 }));
      out.push(w.command({ type: 'use_item', item, person: w.people[0].uid }));
    }
  }
  for (const sid of Object.keys(w.stories)) out.push(w.command({ type: 'receive_visitor', story: String(sid) }));
  return out;
}

let firstBad = -1;
for (let i = 0; i < Math.min(rows.length, gold.length); i++) {
  const out = [];
  diff(norm(rows[i]), norm(gold[i]), `第${gold[i].h}小时`, out);
  if (out.length) {
    firstBad = i;
    console.log(`✗ 从第 ${gold[i].h} 小时（第 ${i} 行）开始不一样：JS ≠ Godot`);
    for (const [p, a, b] of out) console.log(`  ${p}\n    JS:    ${JSON.stringify(a)?.slice(0, 300)}\n    Godot: ${JSON.stringify(b)?.slice(0, 300)}`);
    break;
  }
}
if (firstBad < 0) console.log(`✓ ${Math.min(rows.length, gold.length)} 行（${HOURS} 小时）和 Godot 完全一样`);
process.exit(firstBad < 0 ? 0 : 1);
