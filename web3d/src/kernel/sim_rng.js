// 照 game/kernel/sim/sim_rng.gd 翻：确定性的随机数，同一个种子、同样的调用顺序，结果和 Godot 版一模一样。
// Godot 的 RandomNumberGenerator 是 PCG32（XSH-RR，inc 默认 1442695040888963407）；
// randf 用两个 32 位数拼一个更细的 float32（Godot 4 的 RandomPCG::randf）；randi_range 用无偏的有界取余。
// 64 位状态用 BigInt 存。
const MASK = (1n << 64n) - 1n;
const MUL = 6364136223846793005n;
const INC = ((1442695040888963407n << 1n) | 1n) & MASK;
const toU64 = v => BigInt.asUintN(64, BigInt(v));
const toI64 = v => BigInt.asIntN(64, v);

export class SimRng {
  constructor(seed = 0) { this.setSeed(seed); }

  setSeed(seed) {
    this.seed = toI64(toU64(seed));
    this.state = 0n;
    this._next();
    this.state = (this.state + toU64(seed)) & MASK;
    this._next();
  }

  _next() {   // pcg32_random_r
    const old = this.state;
    this.state = (old * MUL + INC) & MASK;
    const xorshifted = Number(((old >> 18n) ^ old) >> 27n & 0xFFFFFFFFn);
    const rot = Number(old >> 59n);
    return ((xorshifted >>> rot) | (xorshifted << ((-rot) & 31))) >>> 0;
  }

  _bounded(bound) {   // pcg32_boundedrand_r
    const threshold = ((0x100000000 - bound) >>> 0) % bound;
    for (;;) { const r = this._next(); if (r >= threshold) return r % bound; }
  }

  // Godot 4.7 的 RandomPCG::randf：先取一个数定指数（前导零个数），再取一个数当尾数，
  // 尾数把最高位和最低位都置 1（rand() | 0x80000001），转成 float32 再乘 2^(-32-clz)。
  randf() {
    const e = this._next();
    if (e === 0) return 0;
    return Math.fround((this._next() | 0x80000001) >>> 0) * 2 ** (-32 - Math.clz32(e));
  }

  randi_range(a, b) {
    if (a === b) return a;
    return this._bounded((Math.abs(a - b) + 1) >>> 0) + Math.min(a, b);
  }

  chance(p) { return p >= 1.0 || this.randf() < p; }

  pick(arr) { return arr.length === 0 ? null : arr[this.randi_range(0, arr.length - 1)]; }

  // 按权重挑一个（权重不大于 0 的永远挑不中）。
  weighted_pick(items, weights) {
    let total = 0, last = -1;
    const n = Math.min(items.length, weights.length);
    for (let i = 0; i < n; i++) if (weights[i] > 0) { total += weights[i]; last = i; }
    if (last < 0) return null;
    let roll = this.randf() * total;
    for (let i = 0; i < last; i++) if (weights[i] > 0) { roll -= weights[i]; if (roll < 0) return items[i]; }
    return items[last];
  }

  // 存档：种子和状态写成字符串（64 位整数经 JSON 会丢精度），和 Godot 版一样是有符号的十进制。
  get_state() { return { seed: String(this.seed), state: String(toI64(this.state)) }; }
  set_state(d) { this.seed = toI64(toU64(BigInt(d.seed))); this.state = toU64(BigInt(d.state)); }
}
