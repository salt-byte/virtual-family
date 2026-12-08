// gd.js 和 Godot 打出来的 str / hash / % 格式 / 取整的标准答案比（game3d/tools/str_probe.gd）。
import { readFileSync } from 'node:fs';
import { str, hash, format, F, roundi, posmod, int, float } from '../src/kernel/gd.js';
const g = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const vals = [0, -3, 25, F(1), F(25), F(-0), 0.1, 1 / 3, 2 / 3, 123456.789, F(1e20), 1e-7, 3.14159265358979, 70.5, 64.99999999, F(1e15), 123456789012.5, 0.30000000000000004,
  true, false, null, '砚之', 'a"b', [], [1, 2.5, 'x'], {}, { given: '砚之', age: F(25), n: 3, likes: ['书痴', '喜静'], d: { k: 1.5 } }];
let bad = 0;
const chk = (what, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log('✗', what, a, '≠', b); } };
vals.forEach((v, i) => { chk(`str#${i}`, str(v), g.vals[i].s); chk(`hash#${i}`, hash(str(v)), g.vals[i].h); });
const fm = [format('%s|%s|%s', ['a', 1.5, 2]), format('%d', 7.9), format('%02d:%02d', [3, 5]), format('%.1f', 2.25), format('%.2f', 1.005), format('%.0f', 2.5), format('%.0f', 3.5), format('%5.1f', 3.14159), format('%s', [[1, 2]]), format('%d%%', 50)];
fm.forEach((s, i) => chk(`fmt#${i}`, s, g.fmt[i]));
chk('round', [roundi(2.5), roundi(-2.5), roundi(0.5), roundi(-1.5), Math.floor(-1.5), Math.ceil(-1.5)], g.round);
chk('posmod', [posmod(-7, 3), posmod(-7.5, 3), -7 % 3, int(-7.9), int('12'), int('3.7'), float('2.5')], g.posmod);
console.log(bad ? `✗ ${bad} 处不一样` : `✓ str/hash/格式/取整和 Godot 一致`);
process.exit(bad ? 1 : 0);
