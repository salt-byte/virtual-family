// GDScript 里和 JS 行为不一样的那些内置函数，照 Godot 4.7 的结果写（tests/gd.test.mjs 拿 Godot 打出来的标准答案核对）。
// 翻译规则见 src/kernel/CONVENTIONS.md。

// ---------------------------------------------------------------- 真假
// GDScript 里空数组、空字典、空字符串、0、null 都算假；JS 里 [] 和 {} 是真的。
export function truthy(v) {
  if (v === null || v === undefined || v === false || v === 0 || v === '' || Number.isNaN(v)) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (v instanceof Map) return v.size > 0;
  if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.keys(v).length > 0;
  return true;
}

// ---------------------------------------------------------------- 相等（Godot 4 的 == 对数组、字典是逐项比较）
export function eq(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  if (isDict(a) && isDict(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && eq(a[k], b[k]));
  }
  return false;
}
export const isDict = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

// ---------------------------------------------------------------- 数字
// 每个值是不是「浮点数」JS 分不出来；需要按 Godot 浮点格式写字的地方（str、%s），调用方用 F() 包一下标明是浮点。
// F(x) 只是个记号对象，str()/format 认得它；参与计算前用 +x 或 x.v 取出数值。
export class GFloat { constructor(v) { this.v = v; } valueOf() { return this.v; } }
export const F = v => new GFloat(+v);

export const roundi = x => (x < 0 ? -Math.round(-x) : Math.round(x));   // 0.5 往远离 0 的方向进
export const round = roundi;
export const floori = Math.floor, ceili = Math.ceil;
export const trunc = Math.trunc;
export const posmod = (a, b) => { const m = a % b; return (m !== 0 && (m < 0) !== (b < 0)) ? m + b : m; };
export const fposmod = posmod;
export const fmod = (a, b) => a % b;
export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const clampf = clamp, clampi = clamp;
export const mini = Math.min, maxi = Math.max, minf = Math.min, maxf = Math.max;
export const absf = Math.abs, absi = Math.abs;
export const lerpf = (a, b, t) => a + (b - a) * t;
export const signf = x => (x > 0 ? 1 : x < 0 ? -1 : 0);
export const snappedf = (x, step) => (step !== 0 ? Math.floor(x / step + 0.5) * step : x);
export const is_equal_approx = (a, b) => {
  if (a === b) return true;
  let tol = 0.00001 * Math.abs(a);
  if (tol < 0.00001) tol = 0.00001;
  return Math.abs(a - b) < tol;
};
export const is_zero_approx = x => Math.abs(x) < 0.00001;
// int(x)：浮点往 0 截断；字符串按 Godot 的 String.to_int（"3.7" → 3，前面的数字）；布尔 1/0。
export function int(x) {
  if (x instanceof GFloat) x = x.v;
  if (typeof x === 'number') return Number.isFinite(x) ? Math.trunc(x) : 0;
  if (typeof x === 'boolean') return x ? 1 : 0;
  if (typeof x === 'string') { const m = x.trim().match(/^[+-]?\d+/); return m ? parseInt(m[0], 10) : 0; }
  if (x === null || x === undefined) return 0;
  return 0;
}
export function float(x) {
  if (x instanceof GFloat) return x.v;
  if (typeof x === 'number') return x;
  if (typeof x === 'boolean') return x ? 1 : 0;
  if (typeof x === 'string') { const v = parseFloat(x); return Number.isNaN(v) ? 0 : v; }
  return 0;
}
export const bool = x => truthy(x);
export const is_valid_int = s => typeof s === 'string' && /^[+-]?\d+$/.test(s);
export const is_valid_float = s => typeof s === 'string' && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s);

// ---------------------------------------------------------------- 文字
// Godot 的浮点写法（String::num_real）：整数值写成「25.0」，其余最多 14 位小数（大于 10 的按位数少几位），去掉末尾的 0。
export function numReal(x) {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  if (Number.isInteger(x)) return (Object.is(x, -0) ? '0' : BigInt(x).toString()) + '.0';
  let dec = 14;
  const a = Math.abs(x);
  if (a > 10) dec -= Math.floor(Math.log10(a));
  dec = Math.max(0, Math.min(dec, 16));
  let s = toFixedC(x, dec);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}
// C 的 printf("%.*f")：按二进制的精确值四舍五入，正好一半时进到偶数（JS 的 toFixed 一半时总往上进）。
export function toFixedC(x, d) {
  const s = x.toFixed(d);
  const k = Math.abs(x) * 10 ** d;
  if (d <= 15 && Math.abs(k) < 2 ** 52 && k % 1 === 0.5) {   // 正好一半
    const down = (Math.sign(x) * Math.floor(k) / 10 ** d).toFixed(d);
    return Math.floor(k) % 2 === 0 ? down : s;
  }
  return s;
}

// str(v)：Godot 的 Variant 转文字。数字默认当整数写；浮点要用 F() 标出来（或者本身带小数）。
export function str(v) {
  if (v instanceof GFloat) return numReal(v.v);
  if (v === null || v === undefined) return '<null>';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : numReal(v);
  if (typeof v === 'string') return v;
  if (typeof v === 'bigint') return v.toString();
  if (Array.isArray(v)) return '[' + v.map(strInner).join(', ') + ']';
  if (isDict(v)) { const ks = Object.keys(v); return ks.length ? '{ ' + ks.map(k => `${strKey(k)}: ${strInner(v[k])}`).join(', ') + ' }' : '{  }'; }
  if (v instanceof Map) { return v.size ? '{ ' + [...v].map(([k, x]) => `${strInner(k)}: ${strInner(x)}`).join(', ') + ' }' : '{  }'; }
  if (typeof v.toGdString === 'function') return v.toGdString();
  return String(v);
}
// 数组、字典里面的字符串带引号（Godot 4 的写法）
const strInner = v => (typeof v === 'string' ? JSON.stringify(v) : str(v));
const strKey = k => JSON.stringify(k);

// hash(str)：Godot 的 String::hash，djb2 按 Unicode 码点算，32 位无符号。
export function hash(v) {
  const s = typeof v === 'string' ? v : str(v);
  let h = 5381;
  for (const ch of s) h = (Math.imul(h, 33) + ch.codePointAt(0)) >>> 0;
  return h;
}

// "fmt" % args：支持 %s %d %f %.Nf %Nd %0Nd %5.1f %%（sim 里用到的就这些）。
export function format(fmt, args) {
  const list = Array.isArray(args) ? args : [args];
  let i = 0;
  return fmt.replace(/%(-?)(0?)(\d*)(?:\.(\d+))?([sdfx%])/g, (m, left, zero, width, prec, t) => {
    if (t === '%') return '%';
    const a = list[i++];
    let out;
    if (t === 's') out = str(a);
    else if (t === 'd') out = String(int(a));
    else if (t === 'x') out = (int(a) >>> 0).toString(16);
    else out = toFixedC(float(a), prec !== undefined ? +prec : 6);
    if (width) { const w = +width; while (out.length < w) out = left ? out + ' ' : (zero ? (out[0] === '-' ? '-0' + out.slice(1) : '0' + out) : ' ' + out); }
    return out;
  });
}
export const pad_zeros = (s, n) => { s = String(s); const neg = s[0] === '-'; let b = neg ? s.slice(1) : s; const ip = b.split('.')[0]; while (b.split('.')[0].length < n) b = '0' + b; return (neg ? '-' : '') + b; };

// ---------------------------------------------------------------- 字典、数组
export const has = (d, k) => (d instanceof Map ? d.has(k) : Array.isArray(d) ? d.some(x => eq(x, k)) : Object.prototype.hasOwnProperty.call(d, k));
// d.get(k, default)：键在就返回值（哪怕是 null），不在才返回默认值。
export const get = (d, k, def = null) => (d instanceof Map ? (d.has(k) ? d.get(k) : def) : Object.prototype.hasOwnProperty.call(d, k) ? d[k] : def);
export function erase(c, k) {
  if (Array.isArray(c)) { const i = c.findIndex(x => eq(x, k)); if (i >= 0) c.splice(i, 1); return; }
  if (c instanceof Map) return c.delete(k);
  if (Object.prototype.hasOwnProperty.call(c, k)) { delete c[k]; return true; }
  return false;
}
export const find = (arr, v, from = 0) => { for (let i = from; i < arr.length; i++) if (eq(arr[i], v)) return i; return -1; };
export const count = (arr, v) => arr.reduce((n, x) => n + (eq(x, v) ? 1 : 0), 0);
// duplicate(deep)：浅拷贝只拷一层；deep 时数组、字典逐层拷（对象实例照旧共用）。
export function duplicate(v, deep = false) {
  if (Array.isArray(v)) return deep ? v.map(x => duplicate(x, true)) : v.slice();
  if (v instanceof Map) return new Map(deep ? [...v].map(([k, x]) => [k, duplicate(x, true)]) : v);
  if (isDict(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = deep ? duplicate(v[k], true) : v[k]; return o; }
  return v;
}
// d.merge(other, overwrite)
export function merge(d, o, overwrite = false) { for (const k of Object.keys(o)) if (overwrite || !Object.prototype.hasOwnProperty.call(d, k)) d[k] = o[k]; }
export const keys = d => (d instanceof Map ? [...d.keys()] : Object.keys(d));
export const values = d => (d instanceof Map ? [...d.values()] : Object.values(d));
export const size = c => (Array.isArray(c) || typeof c === 'string' ? c.length : c instanceof Map ? c.size : Object.keys(c).length);
export const is_empty = c => size(c) === 0;
// arr.slice(begin, end)：Godot 4 的 end 不含，负数从后数，和 JS 一样；省略 end 到结尾。
export const range = (a, b, s = 1) => { if (b === undefined) { b = a; a = 0; } const r = []; if (s > 0) for (let i = a; i < b; i += s) r.push(i); else for (let i = a; i > b; i += s) r.push(i); return r; };
// arr.max() / arr.min()：空数组返回 null
export const arrMax = a => (a.length ? a.reduce((m, x) => (x > m ? x : m)) : null);
export const arrMin = a => (a.length ? a.reduce((m, x) => (x < m ? x : m)) : null);
// String.substr(from, len)：len 省略或 -1 到结尾
export const substr = (s, from, len = -1) => (len < 0 ? s.slice(from) : s.slice(from, from + len));

export { gdSort } from './gd_sort.js';
