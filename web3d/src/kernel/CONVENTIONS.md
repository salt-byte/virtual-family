# GDScript → JS 翻译规则（web3d/src/kernel）

原版：`game/kernel/sim/*.gd`（Godot 4.7）。目标：网页版跑同一局（同种子、同开局时间、同样的玩家命令），
**每一步的结果和 Godot 版完全一样**，最后用 `tools/trace.mjs` 和 Godot 打的逐小时存档逐项比对。
所以这是**逐行照译**，不是重写：不改逻辑、不改数值、不合并函数、不"优化"、不调整顺序。原版注释照样翻成中文或保留英文都行。

## 文件和名字
- 一个 `.gd` 对一个 `.js`，同名（`needs_system.gd` → `needs_system.js`），放在 `web3d/src/kernel/`。
- `class_name X` → `export class X`。名字**全部保持原样**：类名、方法名、字段名、常量名都和 GDScript 一样（snake_case 不改成 camelCase），
  别的文件按原名调用，不用互相商量接口。
- `static func f()` → `static f()`；实例方法 → 普通方法；`var x := 0`（成员）→ 构造函数里 `this.x = 0`（顺序照原文）。
- `const X := {...}` / `const N := 5`（类里）→ `static X = {...}`。**模块顶层和 static 字段初始化里不准用别的文件导入的类**
  （循环 import 时会是 undefined）；原文里像 `const handlers = {"adopt": FamilySystem.adopt}` 这种，改成第一次用时再建（懒加载的 static getter）。
- 每个文件只 import 自己用到的：`import { World } from './world.js';`，公用小工具 `import * as gd from './gd.js';`。
- `_init(a, b)` → `constructor(a, b)`。`Person.new()` → `new Person()`。

## 一定要用 gd.js 的地方（和 JS 不一样）
| GDScript | JS |
|---|---|
| `if x:` / `not x` / `x and y` / `x or y` 当 x 可能是数组、字典 | `gd.truthy(x)`（空数组、空字典在 Godot 是假） |
| `a == b` / `a != b`，a、b 可能是数组或字典 | `gd.eq(a, b)`（Godot 4 逐项比较） |
| `x in arr` / `arr.has(x)` | `gd.has(arr, x)`（按 gd.eq 比）；元素是字符串、数字时用 `arr.includes(x)` 也行 |
| `k in dict` / `dict.has(k)` | `gd.has(dict, k)` |
| `dict.get(k, def)` | `gd.get(dict, k, def)`（键存在但值是 null 时返回 null，不是 def） |
| `dict.erase(k)` / `arr.erase(v)` | `gd.erase(c, k)` |
| `arr.find(v)` / `arr.count(v)` | `gd.find` / `gd.count` |
| `x.duplicate()` / `x.duplicate(true)` | `gd.duplicate(x)` / `gd.duplicate(x, true)` |
| `d.merge(o)` / `d.merge(o, true)` | `gd.merge(d, o)` / `gd.merge(d, o, true)` |
| `d.keys()` / `d.values()` / `c.size()` / `c.is_empty()` | `Object.keys(d)` / `Object.values(d)` / `gd.size(c)` / `gd.is_empty(c)`（数组用 `.length` 也行） |
| `arr.sort()` / `arr.sort_custom(f)` | `gd.gdSort(arr)` / `gd.gdSort(arr, f)`——**绝不用 JS 的 `.sort()`**，Godot 的排序不稳定，并列时先后不同 |
| `arr.max()` / `arr.min()` | `gd.arrMax` / `gd.arrMin` |
| `roundi` / `round` | `gd.roundi`（.5 往远离 0 进；JS 的 Math.round 对负数不一样） |
| `posmod` / `fposmod` | `gd.posmod` / `gd.fposmod` |
| `int(x)` | 数字往 0 截断用 `Math.trunc(x)`；不确定是不是字符串、布尔就用 `gd.int(x)` |
| `float(x)` | 数字原样；可能是字符串用 `gd.float(x)` |
| `str(x)` / `"%s" % x` / `"..." % [..]` | `gd.str(x)` / `gd.format(fmt, args)` |
| `hash(s)` | `gd.hash(s)` |
| `clampf/clampi/mini/maxi/minf/maxf/absf/lerpf/is_equal_approx` | gd 里同名函数 |
| `range(a, b)` | 普通 for 循环 |
| `s.substr(i, n)` | `gd.substr(s, i, n)` |
| `push_warning/push_error` | `console.warn` |

## 整数和浮点（最容易错）
JS 里只有一种数字，Godot 分 int 和 float。照原文的**静态类型**判断：
- **整数除法**：两个 int 相除（`var a: int`、`int(...)`、`size()`、uid、整数字面量……）在 Godot 截断 → `Math.trunc(a / b)`。
  有一边是 float（`float(x)`、`2.0`、类型标了 float、从 JSON 读来没 int() 过的数）就是普通除法。拿不准就去看变量声明的类型。
- **int 的 `%`** 和 JS `%` 一样（符号跟被除数）；**float 的 `%`** 在 GDScript 里不合法，原文用的是 `fmod/fposmod`。
- **浮点写成文字**：`str(25.0)` 在 Godot 是 `"25.0"`，JS 是 `"25"`。凡是 `str()`、`"%s"` 的对象**在 GDScript 里是 float**，
  就包一层 `gd.F(x)`：`gd.str(gd.F(p.age))`、`gd.format('%s', [gd.F(x)])`。int、字符串不用包。
  拼字典再 `str()` 的（`hash(str(world.candidate))`）要特别小心：字典里每个 float 字段都得是 `gd.F`，或者手写一个按字段类型拼字符串的函数，
  输出必须和 Godot 的 `str(dict)` 一字不差（格式见 gd.js 的 str：`{ "k": v, ... }`，空字典 `{  }`，数组 `[1, 2.5, "x"]`）。
- Godot 的 JSON 读进来的数字都是 float；JS 里没区别，按上面的规则处理除法和 str 就行。
- 64 位整数：随机数状态用 BigInt（sim_rng.js 已做好），别的地方 JS 的数字够用。

## 字典
- 一律用普通对象 `{}`。GDScript 用 int 当键的字典（比如按 uid），JS 里键会变成字符串：
  取的时候 `d[uid]` 照样能取到；**遍历时 `Object.keys(d)` 拿到的是字符串**，要当数字用就 `Number(k)`。
  在注释里写一句「int 键」提醒。
- 遍历顺序：Godot 按插入顺序。JS 对象对「像整数的字符串键」按数值从小到大排，其余按插入顺序。若原文依赖 int 键的插入顺序且可能不是从小到大，在报告里指出来。

## 随机数
`world.rng` 是 `SimRng`（sim_rng.js，已和 Godot 核对过）：`randf()`、`randi_range(a, b)`、`chance(p)`、`pick(arr)`、`weighted_pick(items, weights)`，
调用次数和顺序必须和原文一模一样（多调一次后面就全错了）。不准用 `Math.random()`。

## 文件读写
- 数据包：`Pack.load_dir(dir)` 在 node 里用 `fs` 读；浏览器里用 `Pack.load_files(files)`，files 是 `{ "pack.json": 解析好的对象, ... }`。
  读文件的地方集中在 pack.js 和 save_store.js，别的文件不碰 IO。
- 存档 `save_store.js`：接受一个 storage 对象（`{ read(path) -> string|null, write(path, text) -> bool }`），node 里传 fs 的，浏览器里传 localStorage 的。

## 写完自查
- `node --check 文件.js` 通过；`node -e "import('./web3d/src/kernel/xxx.js')"` 能加载。
- 每个函数都翻了，一个不漏；行为不确定的地方在文件里写 `// TODO(翻译):` 并在报告里列出来。
