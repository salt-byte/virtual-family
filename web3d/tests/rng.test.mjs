// 和 Godot 打出来的标准答案比（game3d/tools/rng_probe.gd 生成）。
import { readFileSync } from 'node:fs';
import { SimRng } from '../src/kernel/sim_rng.js';
const gold = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const hex = x => Buffer.from(new Float64Array([x]).buffer).toString('hex');
let bad = 0;
for (const row of gold) {
  const r = new SimRng(BigInt(row.seed));
  if (String(BigInt.asIntN(64, r.state)) !== row.state0) { bad++; console.log('state0', row.seed, String(BigInt.asIntN(64, r.state)), row.state0); }
  const f = [], i = [];
  for (let k = 0; k < 6; k++) f.push(hex(r.randf()));
  for (let k = 0; k < 6; k++) i.push(r.randi_range(-3, 7 + k * 1000));
  if (f.join() !== row.f.join()) { bad++; console.log('randf', row.seed, f, row.f); }
  if (i.join() !== row.i.join()) { bad++; console.log('randi', row.seed, i, row.i); }
  if (r.get_state().state !== row.state) { bad++; console.log('state', row.seed); }
}
console.log(bad ? `✗ ${bad} 处不一样` : `✓ 随机数和 Godot 一致（${gold.length} 个种子）`);
process.exit(bad ? 1 : 0);
