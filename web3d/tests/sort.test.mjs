import { readFileSync } from 'node:fs';
import { gdSort } from '../src/kernel/gd_sort.js';
const gold = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let bad = 0;
for (const g of gold) {
  const a = g.in.map((k, id) => ({ id, k }));
  const asc = gdSort([...a], (x, y) => x.k < y.k).map(x => x.id), desc = gdSort([...a], (x, y) => x.k > y.k).map(x => x.id);
  if (asc.join() !== g.asc.join()) { bad++; console.log('asc', g.in.length); }
  if (desc.join() !== g.desc.join()) { bad++; console.log('desc', g.in.length); }
}
console.log(bad ? `✗ ${bad} 处不一样` : `✓ 排序（含并列）和 Godot 一致（${gold.length} 组）`);
process.exit(bad ? 1 : 0);
