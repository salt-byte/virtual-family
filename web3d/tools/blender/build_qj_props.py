"""程家小院的生活小物件（生活摆设层）：每件一个函数，导出 public/models/qj_<id>.glb。

用法（在 web3d/ 下）：
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_props.py              # 全部
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_props.py -- trunk broom_rack
预览拼图：tools/blender/preview_qj.py（见文件头）。

约定同 build_qj.py：X 左右，Y 前后（正面朝 -Y，背面贴墙的物件背面在 +Y），Z 向上；原点在底面中心。
竹编、草编、玉米粒、豆子、年画、灯笼纸都是程序生成的小贴图（tools/blender/tex/p_*.jpg），几何保持克制。
灯笼只做半透明红纸罩，发光由代码加。
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, qj_lib
importlib.reload(qj_lib)
from qj_lib import *

TAU = math.pi * 2


# ============================================================================ 程序贴图
def _tex_path(name):
    return os.path.join(CACHE, name + '.jpg')


def tex_weave(name, base, dark, size=256, cell=16, seed=1):
    """平纹编织（竹篾 / 荆条）：横篾竖篾一上一下。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size]
    i, j = x // cell, y // cell
    over = ((i + j) % 2 == 0)
    fx, fy = (x % cell + 0.5) / cell, (y % cell + 0.5) / cell
    across = np.where(over, fy, fx)
    along = np.where(over, fx, fy)
    k = 0.45 + 0.55 * np.sin(across * math.pi) ** 0.7          # 篾条圆鼓
    k *= 0.7 + 0.3 * np.sin(along * math.pi) ** 0.4             # 压到下面的地方暗
    n = size // cell + 1
    var = rng.random((2, n, n)) * 0.3
    sid = np.where(over, var[0, j % n, (i // 3) % n], var[1, i % n, (j // 3) % n])
    fib = 0.05 * np.sin(np.where(over, x, y) * 1.7 + np.where(over, j, i) * 3.1)
    lum = np.clip(k * (0.82 + sid) + fib, 0, 1.2)
    base, dark = np.array(base, np.float32), np.array(dark, np.float32)
    return qj_lib._save_jpg(name, dark + (base - dark) * lum[..., None])


def tex_corn(name='p_corn', w=128, h=256):
    """玉米粒：一圈 10 列，沿长度 22 行，相邻列错半格。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    rng = np.random.default_rng(5)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    cols, rows = 10, 22
    cw, rh = w / cols, h / rows
    ci = (x // cw).astype(int)
    yy = y + (ci % 2) * rh / 2
    ri = (yy // rh).astype(int)
    fx, fy = (x % cw) / cw - 0.5, (yy % rh) / rh - 0.5
    d = np.sqrt((fx / 0.48) ** 2 + (fy / 0.46) ** 2)
    k = np.clip(1.15 - d ** 3, 0.0, 1.0)
    var = rng.random((cols, rows + 2))[ci % cols, ri % (rows + 2)] * 0.25
    col = np.array([0.93, 0.66, 0.16], np.float32) * (0.85 + var)[..., None]
    gap = np.array([0.45, 0.28, 0.08], np.float32)
    a = gap + (col - gap) * k[..., None]
    a += (np.clip(0.25 - (fx + 0.12) ** 2 * 6 - (fy + 0.15) ** 2 * 6, 0, 1) * 0.6)[..., None]   # 高光
    return qj_lib._save_jpg(name, a)


def tex_beans(name, col, bg, size=256, n=700, r=(7, 9), seed=2):
    """晒着的豆子：一层随机散布的椭圆小粒（四方连续）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    rng = np.random.default_rng(seed)
    a = np.ones((size, size, 3), np.float32) * np.array(bg, np.float32)
    col = np.array(col, np.float32)
    R = r[1] + 2
    yy, xx = np.mgrid[-R:R + 1, -R:R + 1].astype(np.float32)
    for _ in range(n):
        cx, cy = rng.integers(0, size, 2)
        rx = rng.uniform(*r); ry = rx * rng.uniform(0.75, 0.95); t = rng.uniform(0, math.pi)
        u = (xx * math.cos(t) + yy * math.sin(t)) / rx
        v = (-xx * math.sin(t) + yy * math.cos(t)) / ry
        d = u * u + v * v
        m = d < 1
        shade = (0.55 + 0.45 * np.sqrt(np.clip(1 - d, 0, 1)) + 0.25 * np.clip(-(u + v) * 0.5, 0, 1)) * rng.uniform(0.85, 1.1)
        ys = (np.arange(cy - R, cy + R + 1) % size)[:, None]
        xs = (np.arange(cx - R, cx + R + 1) % size)[None, :]
        blk = a[ys, xs]
        blk[m] = (col * shade[..., None])[m]
        a[ys, xs] = blk
    return qj_lib._save_jpg(name, a)


def tex_straw(name='p_straw_stack', size=256, seed=7):
    """草垛的草：一根根竖向的草秆，金黄、浅黄、发灰的混着，底下是暗处。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    rng = np.random.default_rng(seed)
    a = np.ones((size, size, 3), np.float32) * np.array([0.30, 0.23, 0.13], np.float32)
    cols = np.array([[0.86, 0.72, 0.42], [0.78, 0.62, 0.32], [0.92, 0.82, 0.55], [0.66, 0.6, 0.48], [0.72, 0.55, 0.28]], np.float32)
    for _ in range(1100):
        x0, y0 = rng.uniform(0, size), rng.integers(0, size)
        L, w, sl = rng.integers(40, 200), rng.integers(1, 4), rng.uniform(-0.12, 0.12)
        c = cols[rng.integers(0, len(cols))] * rng.uniform(0.8, 1.1)
        for k in range(L):
            y = (y0 + k) % size
            x = int(x0 + sl * k)
            xs = np.arange(x, x + w) % size
            shade = 0.75 + 0.25 * math.sin(math.pi * (k + 0.5) / L)
            a[y, xs] = c * shade
    return qj_lib._save_jpg(name, a)


def tex_lantern(name='p_lantern', w=128, h=256):
    """灯笼纸：红纸，横向竹篾骨一道道暗线，竖向细褶。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    red = np.array([0.80, 0.12, 0.07], np.float32)
    rib = np.abs(((y / h) * 12) % 1.0 - 0.5) * 2              # 0 在两骨中间、1 在骨上
    k = 1.0 - 0.45 * np.clip((rib - 0.82) / 0.18, 0, 1)
    k *= 0.92 + 0.08 * np.sin(x / w * TAU * 8)
    k *= 0.9 + 0.1 * np.sin((y / h) * math.pi)
    return qj_lib._save_jpg(name, red * k[..., None])


def tex_nianhua(name='p_nianhua', W=384, H=512):
    """年画：胖娃娃抱鲤鱼，莲叶、荷花、水波，上边一道红底金字条。全是纯色块。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    img = np.ones((H, W, 3), np.float32) * np.array([0.90, 0.83, 0.66], np.float32)

    def ell(cx, cy, rx, ry, ang=0.0):
        dx, dy = xx - cx, yy - cy
        c, s = math.cos(ang), math.sin(ang)
        u, v = (dx * c + dy * s) / rx, (-dx * s + dy * c) / ry
        return u * u + v * v <= 1.0

    def rect(x0, y0, x1, y1):
        return (xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)

    def poly(pts):
        inside = np.zeros((H, W), bool)
        for k in range(len(pts)):
            (xi, yi), (xj, yj) = pts[k], pts[k - 1]
            cond = ((yi > yy) != (yj > yy)) & (xx < (xj - xi) * (yy - yi) / (yj - yi + 1e-9) + xi)
            inside ^= cond
        return inside

    def fill(m, c): img[m] = c
    RED, DRED, GOLD = (0.74, 0.14, 0.10), (0.48, 0.10, 0.08), (0.86, 0.66, 0.26)
    GREEN, LGREEN, SKIN, BLACK = (0.18, 0.42, 0.26), (0.32, 0.56, 0.34), (0.95, 0.80, 0.66), (0.08, 0.07, 0.07)
    PINK, ORANGE, BLUE = (0.90, 0.52, 0.56), (0.86, 0.36, 0.12), (0.18, 0.40, 0.46)
    # 边框
    fill(~rect(12, 12, W - 12, H - 12), DRED)
    fill(rect(12, 12, W - 12, H - 12) & ~rect(17, 17, W - 17, H - 17), GOLD)
    fill(rect(17, 17, W - 17, H - 17), (0.93, 0.87, 0.71))
    # 题头：红条 + 四个金方块（像字）
    fill(rect(36, 32, W - 36, 84), RED)
    for k in range(4):
        x0 = 62 + k * 68
        fill(rect(x0, 40, x0 + 48, 76), GOLD)
        fill(rect(x0 + 10, 50, x0 + 38, 55) | rect(x0 + 21, 44, x0 + 27, 72) | rect(x0 + 10, 63, x0 + 38, 67), RED)
    # 水波
    fill(rect(17, 450, W - 17, H - 17), BLUE)
    for row, y0 in enumerate((455, 472)):
        for k in range(-1, 9):
            cx = 30 + k * 46 + row * 23
            fill(ell(cx, y0, 22, 9) & ~ell(cx, y0 + 4, 18, 8), (0.55, 0.72, 0.70))
    # 莲叶、荷花
    fill(ell(88, 418, 82, 40, -0.25), GREEN); fill(ell(88, 414, 56, 24, -0.25), LGREEN)
    fill(ell(300, 425, 78, 36, 0.3), GREEN); fill(ell(300, 421, 52, 20, 0.3), LGREEN)
    for cx, cy in ((62, 140), (322, 140)):
        fill(rect(cx - 3, cy, cx + 3, cy + 110), GREEN)
        for a in (-0.7, 0.0, 0.7):
            fill(ell(cx + 22 * math.sin(a), cy - 18 * math.cos(a) + 6, 13, 26, a), PINK)
        fill(ell(cx, cy + 4, 9, 6), GOLD)
    # 鲤鱼
    fill(poly([(296, 352), (356, 300), (342, 362), (360, 420), (296, 380)]), GOLD)
    fill(poly([(170, 316), (210, 292), (250, 318)]), ORANGE)
    fill(ell(196, 364, 122, 50, -0.12), ORANGE)
    fill(ell(190, 384, 100, 24, -0.12), (0.95, 0.70, 0.32))
    for k in range(5):
        for r in range(2):
            fill(ell(150 + k * 30, 350 + r * 18 - k * 3, 9, 7) & ~ell(150 + k * 30, 354 + r * 18 - k * 3, 9, 7), (0.66, 0.22, 0.08))
    fill(ell(104, 360, 9, 9), (0.97, 0.95, 0.88)); fill(ell(104, 360, 4, 4), BLACK)
    # 娃娃：腿（绿裤）跨在鱼上，红肚兜，胳膊抱鱼，大圆脸
    fill(ell(150, 400, 32, 20, 0.3), GREEN); fill(ell(240, 402, 32, 20, -0.3), GREEN)
    fill(ell(124, 412, 12, 9), SKIN); fill(ell(266, 414, 12, 9), SKIN)
    fill(poly([(192, 200), (256, 268), (192, 338), (128, 268)]), GOLD)
    fill(poly([(192, 210), (246, 268), (192, 328), (138, 268)]), RED)
    fill(ell(192, 266, 20, 20), GOLD); fill(ell(192, 266, 12, 12), RED)
    fill(ell(134, 318, 18, 44, 0.55), SKIN); fill(ell(250, 318, 18, 44, -0.55), SKIN)
    fill(ell(192, 162, 60, 56), SKIN)
    fill(ell(192, 120, 46, 20), BLACK); fill(ell(156, 108, 15, 15), BLACK); fill(ell(228, 108, 15, 15), BLACK)
    fill(ell(156, 108, 6, 6), RED); fill(ell(228, 108, 6, 6), RED)
    fill(ell(160, 182, 13, 10), (0.92, 0.50, 0.44)); fill(ell(224, 182, 13, 10), (0.92, 0.50, 0.44))
    fill(ell(176, 158, 5, 7), BLACK); fill(ell(208, 158, 5, 7), BLACK)
    fill(ell(192, 194, 9, 5), (0.78, 0.18, 0.14))
    # 木版印刷的不匀 + 旧纸
    rng = np.random.default_rng(9)
    nz = rng.random((H // 8 + 1, W // 8 + 1)).repeat(8, 0).repeat(8, 1)[:H, :W]
    img *= (0.93 + 0.07 * nz)[..., None]
    return qj_lib._save_jpg(name, img[::-1].copy())


# ============================================================================ 材质
def P(key):
    """本文件新增的材质（按需建；同名的 material() 只建一次）。"""
    defs = {
        'bamboo': lambda: material('bamboo', derived('t_bamboo2', 'm_oak_board', tint=(0.74, 0.66, 0.46), sat=0.55), rough=0.7, tile=0.6),
        'bark': lambda: material('bark', derived('t_bark', 'm_walnut_board', tint=(0.75, 0.7, 0.62), sat=0.6), rough=0.95, tile=0.5),
        'endgrain': lambda: material('endgrain', derived('t_endgrain2', 'm_oak_board', tint=(0.92, 0.8, 0.64), gain=0.85, sat=0.6), rough=0.9, tile=0.15),
        'hay': lambda: material('hay', tex_straw(), rough=0.95, tile=0.45),
        'feather_dk': lambda: material('feather_dk', derived('t_feather_dk', 'm_rug_wool', tint=(0.55, 0.36, 0.24), gain=0.8, sat=0.8), rough=0.9, tile=0.12),
        'feather': lambda: material('feather', derived('t_feather', 'm_rug_wool', tint=(1.0, 0.62, 0.34), gain=0.95), rough=0.9, tile=0.15),
        'redpaint': lambda: material('redpaint', derived('t_redpaint', 'm_oak_board', tint=(0.62, 0.19, 0.14), sat=0.45, gain=0.8), rough=0.6, tile=0.8),
        'glaze_lt': lambda: material('glaze_lt', derived('t_glaze_lt', 'm_concrete', tint=(0.66, 0.47, 0.29), gain=0.95), rough=0.25, tile=0.5),
        'weave': lambda: material('weave', tex_weave('p_weave_bamboo', (0.84, 0.70, 0.46), (0.30, 0.22, 0.12)), rough=0.85, tile=0.22),
        'wicker': lambda: material('wicker', tex_weave('p_weave_wicker', (0.62, 0.48, 0.32), (0.18, 0.13, 0.09), cell=21, seed=4), rough=0.9, tile=0.3),
        'corn': lambda: material('corn', tex_corn(), rough=0.45, tile=0.2),
        'soybean': lambda: material('soybean', tex_beans('p_soybean', (0.88, 0.72, 0.42), (0.30, 0.22, 0.12)), rough=0.6, tile=0.22),
        'redbean': lambda: material('redbean', tex_beans('p_redbean', (0.55, 0.13, 0.10), (0.22, 0.12, 0.08), r=(6, 8), seed=6), rough=0.4, tile=0.2),
        'nianhua': lambda: material('nianhua', tex_nianhua(), rough=0.85),
        'lantern': lambda: _alpha(material('lantern', tex_lantern(), rough=0.7, tile=0.3), 0.82),
        'chili': lambda: material('chili', color=srgb('#A82418'), rough=0.38),
        'chili_dk': lambda: material('chili_dk', color=srgb('#7E1A12'), rough=0.42),
        'stem': lambda: material('stem', color=srgb('#5B6E2E'), rough=0.7),
        'husk': lambda: material('husk', color=srgb('#D6C08C'), rough=0.9),
        'cab_white': lambda: material('cab_white', color=srgb('#E2DDBE'), rough=0.55),
        'cab_green': lambda: material('cab_green', color=srgb('#86A452'), rough=0.6),
        'radish': lambda: material('radish', color=srgb('#E8E4D4'), rough=0.5),
        'radish_top': lambda: material('radish_top', color=srgb('#A3BE6A'), rough=0.55),
        'leaf': lambda: material('leaf', color=srgb('#4C7434'), rough=0.7),
        'sack': lambda: material('sack', color=srgb('#9A8461'), rough=1.0),
        'lantern_cap': lambda: material('lantern_cap', color=srgb('#231A14'), rough=0.6),
        'towel_red': lambda: material('towel_red', color=srgb('#A8322A'), rough=0.9),
    }
    return defs[key]()


def _alpha(m, a):
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Alpha'].default_value = a
    try: m.surface_render_method = 'BLENDED'
    except Exception: m.blend_method = 'BLEND'
    return m


# ============================================================================ 小工具
def orient(o, p, d, roll=0.0):
    """沿 +Z 建在原点的物体：转到方向 d，起点放到 p。"""
    q = Vector((0, 0, 1)).rotation_difference(Vector(d).normalized())
    o.data.transform(Matrix.Translation(Vector(p)) @ q.to_matrix().to_4x4() @ Matrix.Rotation(roll, 4, 'Z'))
    return o


def rod(name, p1, p2, r, mat, seg=8, r2=None):
    p1, p2 = Vector(p1), Vector(p2)
    o = cyl(name, r, (p2 - p1).length, (0, 0, 0), mat, seg=seg, r2=r2, grain=-1)
    return orient(o, p1, p2 - p1)


def bar(name, p1, p2, w, d, mat, bevel=0.005, seg=1, roll=0.0):
    """方料：截面 w(x)×d(y)，从 p1 到 p2。"""
    p1, p2 = Vector(p1), Vector(p2)
    o = box(name, (w, d, (p2 - p1).length), (0, 0, 0), mat, bevel=bevel, seg=seg, grain=-1)
    return orient(o, p1, p2 - p1, roll)


def xf(objs, M):
    for o in objs: o.data.transform(M)


def ring(name, r_in, r_out, h, mat, seg=24, at=(0, 0, 0), axis='Z'):
    """一圈方截面的环（轮辋、铁箍）。axis='Y' 时环在 XZ 平面里，at 是中心。"""
    o = lathe(name, [(r_in, -h / 2), (r_out, -h / 2), (r_out, h / 2), (r_in, h / 2), (r_in, -h / 2)], mat, seg=seg)
    M = Matrix.Translation(Vector(at))
    if axis == 'Y': M = M @ Matrix.Rotation(math.pi / 2, 4, 'X')
    elif axis == 'X': M = M @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    o.data.transform(M)
    return o


def surf(name, fn, nu, nv, mat, thick=0.0, uvs=(1.0, 1.0)):
    """参数曲面 fn(u,v)->(x,y,z)，u,v∈[0,1]；thick>0 时加厚。"""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.verify()
    g = [[bm.verts.new(fn(i / nu, j / nv)) for i in range(nu + 1)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            f = bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                l[lay].uv = (a / nu * uvs[0], b / nv * uvs[1])
    if thick:
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thick)
    return qj_lib._obj(name, bm, mat, uv='own')


def chili(name, p, d, L=0.08, r=0.012, mat=None, seg=6, stem=False):
    o = lathe(name, [(0.0, 0.0), (r * 0.85, L * 0.08), (r, L * 0.3), (r * 0.6, L * 0.7), (0.0, L)], mat, seg=seg)
    orient(o, p, d, roll=random.random() * TAU)
    out = [o]
    if stem:
        dd = Vector(d).normalized()
        out.append(rod(name + '_st', Vector(p) - dd * 0.012, Vector(p) + dd * 0.004, 0.0035, P('stem'), seg=4))
    return out


def leaf(name, p, d, L, w, mat, roll=0.0, th=0.003):
    pts = [(0.0, 0.0), (w * 0.5, L * 0.3), (w * 0.32, L * 0.75), (0.0, L), (-w * 0.32, L * 0.75), (-w * 0.5, L * 0.3)]
    o = prism(name, pts, th, mat, plane='XZ')
    return orient(o, p, d, roll)


def scene_objs():
    return [o for o in bpy.context.scene.objects if o.type == 'MESH']


def bounds(objs=None):
    objs = objs or scene_objs()
    vs = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    return Vector([min(v[i] for v in vs) for i in range(3)]), Vector([max(v[i] for v in vs) for i in range(3)])


def to_wall(back_y, ground=True):
    """贴墙的物件：整体平移，让最靠后的点正好在 back_y、最低点在 0。"""
    lo, hi = bounds()
    xf(scene_objs(), Matrix.Translation((0, back_y - hi.y, -lo.z if ground else 0)))


def jitter(o, amp, freq=(3, 5), seed=0, axis_z=True):
    """顶点沿径向做一点低频起伏（草垛、菜叶、包袱）。"""
    rng = random.Random(seed)
    ph = [rng.random() * TAU for _ in range(4)]
    for v in o.data.vertices:
        c = v.co
        a = math.atan2(c.y, c.x)
        k = 1 + amp * (math.sin(freq[0] * a + c.z * 7 + ph[0]) * 0.6 + math.sin(freq[1] * a - c.z * 11 + ph[1]) * 0.4)
        v.co = Vector((c.x * k, c.y * k, c.z))


# ============================================================================ 1 条凳
def bench_long():
    M = std_mats()
    H = 0.45
    box('bl_top', (1.2, 0.25, 0.05), (0, 0, H - 0.05), M['elm'], bevel=0.008, grain=0)
    for sx in (-1, 1):
        legs = []
        for sy in (-1, 1):
            a, b = Vector((sx * 0.42, sy * 0.055, H - 0.05)), Vector((sx * 0.5, sy * 0.098, 0.0))
            bar(f'bl_leg{sx}{sy}', b, a, 0.045, 0.035, M['elm'])
            legs.append(b + (a - b) * 0.38)
        rod(f'bl_rail{sx}', legs[0], legs[1], 0.012, M['elm_dk'], seg=6)
    for sy in (-1, 1):   # 牙条
        box(f'bl_apron{sy}', (0.78, 0.018, 0.045), (0, sy * 0.066, H - 0.095), M['elm_dk'], bevel=0.004, grain=0)
    export('qj_bench_long')


# ============================================================================ 2 靠背椅
def chair_wood():
    M = std_mats()
    S = 0.45
    box('ch_seat', (0.46, 0.42, 0.028), (0, 0, S - 0.028), M['elm'], bevel=0.006, grain=0)
    box('ch_seat_frame', (0.47, 0.43, 0.03), (0, 0, S - 0.055), M['elm_dk'], bevel=0.005, grain=0)
    fx, fy, by = 0.2, -0.18, 0.175
    for sx in (-1, 1):
        bar(f'ch_fleg{sx}', (sx * fx, fy, 0), (sx * fx, fy, S - 0.03), 0.034, 0.034, M['elm_dk'])
        bar(f'ch_bleg{sx}', (sx * fx, by, 0), (sx * fx, by + 0.03, 0.92), 0.034, 0.034, M['elm_dk'])
        rod(f'ch_side_rail{sx}', (sx * fx, fy, 0.14), (sx * fx, by + 0.005, 0.14), 0.011, M['elm_dk'], seg=6)
    for sy, z in ((fy, 0.08), (by + 0.003, 0.2)):   # 步步高：前低后高
        rod(f'ch_rail{z}', (-fx, sy, z), (fx, sy, z), 0.011, M['elm_dk'], seg=6)
    box('ch_apron', (0.36, 0.015, 0.04), (0, fy - 0.006, S - 0.095), M['elm_dk'], bevel=0.004, grain=0)
    # 搭脑：一根两头略出头的横梁；靠背板一块
    rod('ch_toprail', (-0.24, by + 0.032, 0.925), (0.24, by + 0.032, 0.925), 0.02, M['elm_dk'], seg=10)
    bar('ch_splat', (0, by + 0.005, S), (0, by + 0.03, 0.91), 0.14, 0.016, M['elm'], bevel=0.003)
    rod('ch_backrail', (-fx, by + 0.008, 0.56), (fx, by + 0.008, 0.56), 0.012, M['elm_dk'], seg=6)
    export('qj_chair_wood')


# ============================================================================ 3 板箱（两只叠放）
def chest_box(prefix, W, D, H, z0, M, red, x=0.0, rot=0.0):
    objs = []
    objs.append(box(f'{prefix}_body', (W, D, H), (0, 0, z0), red, bevel=0.01, grain=0))
    objs.append(box(f'{prefix}_lid_seam', (W + 0.004, D + 0.004, 0.006), (0, 0, z0 + H * 0.78), M['soot'], bevel=0))
    objs.append(box(f'{prefix}_lid_edge', (W + 0.012, D + 0.012, 0.02), (0, 0, z0 + H - 0.02), red, bevel=0.006, grain=0))
    c = 0.055
    for sx in (-1, 1):
        for sy in (-1, 1):
            for zz in (z0 - 0.002, z0 + H - c + 0.002):
                objs.append(box(f'{prefix}_corner{sx}{sy}{zz:.2f}', (c, c, c), (sx * (W / 2 - c / 2 + 0.003), sy * (D / 2 - c / 2 + 0.003), zz), M['gold'], bevel=0.006, seg=1))
    # 面页、锁
    objs.append(box(f'{prefix}_hasp', (0.1, 0.006, 0.12), (0, -D / 2 - 0.003, z0 + H * 0.78 - 0.07), M['gold'], bevel=0.003, seg=1))
    objs.append(box(f'{prefix}_lock', (0.065, 0.022, 0.035), (0, -D / 2 - 0.016, z0 + H * 0.78 - 0.065), M['iron'], bevel=0.004, seg=1))
    objs.append(rod(f'{prefix}_shackle', (0, -D / 2 - 0.016, z0 + H * 0.78 - 0.03), (0, -D / 2 - 0.016, z0 + H * 0.78 + 0.0), 0.006, M['iron'], seg=6))
    for sx in (-1, 1):   # 两侧提环（铁）
        objs.append(box(f'{prefix}_ringplate{sx}', (0.006, 0.07, 0.05), (sx * (W / 2 + 0.003), 0, z0 + H * 0.6), M['gold'], bevel=0.002, seg=1))
        objs.append(ring(f'{prefix}_ring{sx}', 0.03, 0.038, 0.008, M['iron'], seg=12, at=(sx * (W / 2 + 0.012), 0, z0 + H * 0.6 - 0.02), axis='X'))
    # 顶上两道合页
    for sx in (-1, 1):
        objs.append(box(f'{prefix}_hinge{sx}', (0.05, 0.12, 0.004), (sx * W * 0.28, D / 2 - 0.06, z0 + H), M['gold'], bevel=0.001, seg=1))
    xf(objs, Matrix.Translation((x, 0, 0)) @ Matrix.Rotation(rot, 4, 'Z'))
    return objs


def trunk():
    M = std_mats()
    red = P('redpaint')
    box('tr_skid', (0.86, 0.44, 0.03), (0, 0, 0), M['elm_dk'], bevel=0.006, grain=0)
    chest_box('tr_lo', 0.9, 0.5, 0.42, 0.03, M, red)
    chest_box('tr_hi', 0.8, 0.44, 0.42, 0.45, M, red, x=0.02, rot=-0.03)
    export('qj_trunk')


# ============================================================================ 4 脸盆架
def washstand():
    M = std_mats()
    bx, by, fy, fx = 0.22, 0.19, -0.17, 0.22
    for sx in (-1, 1):
        bar(f'ws_post{sx}', (sx * bx, by, 0), (sx * bx, by, 1.43), 0.034, 0.034, M['elm_dk'])
        bar(f'ws_fleg{sx}', (sx * fx, fy, 0), (sx * fx, fy, 0.66), 0.03, 0.03, M['elm_dk'])
        for z in (0.15, 0.64):
            rod(f'ws_side{sx}{z}', (sx * fx, fy, z), (sx * bx, by, z), 0.012, M['elm_dk'], seg=6)
        rod(f'ws_horn{sx}', (sx * 0.23, by, 1.445), (sx * 0.265, by, 1.49), 0.016, M['elm_dk'], seg=8)
    rod('ws_toprail', (-0.235, by, 1.445), (0.235, by, 1.445), 0.02, M['elm_dk'], seg=10)
    for z in (0.15, 0.64):
        rod(f'ws_front{z}', (-fx, fy, z), (fx, fy, z), 0.012, M['elm_dk'], seg=6)
    rod('ws_back_lo', (-bx, by, 0.15), (bx, by, 0.15), 0.012, M['elm_dk'], seg=6)
    for z in (0.9, 1.18):
        rod(f'ws_back{z}', (-bx, by, z), (bx, by, z), 0.013, M['elm_dk'], seg=6)
    box('ws_panel', (0.26, 0.014, 0.25), (0, by, 0.915), M['elm'], bevel=0.003, grain=2)
    box('ws_panel_inset', (0.18, 0.004, 0.17), (0, by - 0.008, 0.955), M['elm_dk'], bevel=0)
    # 铜盆：口沿搭在框上
    cx, cy, z0 = 0.0, -0.005, 0.585
    lathe('ws_basin', [(0.0, 0.0), (0.1, 0.0), (0.15, 0.025), (0.185, 0.06), (0.2, 0.085), (0.218, 0.09), (0.218, 0.096),
                       (0.198, 0.094), (0.178, 0.065), (0.143, 0.033), (0.095, 0.009), (0.0, 0.009)], M['bronze'], seg=32, at=(cx, cy, z0))
    lathe('ws_water', [(0.0, 0.045), (0.148, 0.045)], M['water'], seg=24, at=(cx, cy, z0))
    # 白毛巾搭在搭脑上，前长后短，两头一道红线
    y0, zt = by, 1.445
    path = [(y0 + 0.03, zt - 0.17), (y0 + 0.029, zt - 0.06), (y0 + 0.022, zt + 0.012), (y0, zt + 0.026),
            (y0 - 0.022, zt + 0.012), (y0 - 0.03, zt - 0.06), (y0 - 0.036, zt - 0.22), (y0 - 0.042, zt - 0.4)]
    seglen = [0.0]
    for a, b in zip(path, path[1:]): seglen.append(seglen[-1] + math.dist(a, b))
    Ltot = seglen[-1]

    def along(t):
        s = t * Ltot
        for k in range(len(path) - 1):
            if s <= seglen[k + 1] or k == len(path) - 2:
                f = (s - seglen[k]) / max(1e-6, seglen[k + 1] - seglen[k])
                return path[k][0] + (path[k + 1][0] - path[k][0]) * f, path[k][1] + (path[k + 1][1] - path[k][1]) * f
    x0, x1 = -0.1, 0.17

    def towel(u, v):
        y, z = along(v)
        hang = max(0.0, (y0 - y)) / 0.04
        return (x0 + (x1 - x0) * u, y - 0.008 * math.sin(u * TAU * 1.5) * hang, z)
    surf('ws_towel', towel, 8, 14, M['cotton'], thick=0.006, uvs=(0.6, 1.2))
    for k, vv in enumerate((0.04, 0.94)):
        def stripe(u, v, vv=vv):
            y, z = along(vv + v * 0.025)
            hang = max(0.0, (y0 - y)) / 0.04
            return (x0 - 0.001 + (x1 - x0 + 0.002) * u, y - 0.008 * math.sin(u * TAU * 1.5) * hang - (0.0045 if y < y0 else -0.0045), z)
        surf(f'ws_towel_stripe{k}', stripe, 8, 1, P('towel_red'))
    export('qj_washstand')


# ============================================================================ 5 纺车
def spinning_wheel():
    M = std_mats()
    W = M['elm']
    for sy in (-1, 1):
        box(f'sw_rail{sy}', (1.0, 0.055, 0.055), (0, sy * 0.17, 0), W, bevel=0.006, grain=0)
    for x in (-0.46, 0.46, 0.05):
        box(f'sw_cross{x}', (0.055, 0.4, 0.045), (x, 0, 0.055), W, bevel=0.005, grain=1)
    wx, wz, R = 0.2, 0.46, 0.29
    for sy in (-1, 1):
        bar(f'sw_post{sy}', (wx, sy * 0.15, 0.055), (wx, sy * 0.15, wz + 0.06), 0.05, 0.04, W)
        rod(f'sw_brace{sy}', (wx - 0.22, sy * 0.17, 0.055), (wx - 0.01, sy * 0.15, wz - 0.05), 0.012, W, seg=6)
    rod('sw_axle', (wx, -0.22, wz), (wx, 0.18, wz), 0.014, M['iron'], seg=8)
    cyl('sw_hub', 0.045, 0.2, (wx, 0, wz), M['elm_dk'], seg=12, axis='Y', bevel=0.006)
    n = 8
    tips = {}
    for side, sy in enumerate((-0.075, 0.075)):
        tips[side] = []
        for k in range(n):
            a = TAU * (k + 0.5 * side) / n
            p = Vector((wx + R * math.cos(a), sy, wz + R * math.sin(a)))
            rod(f'sw_spoke{side}_{k}', (wx + 0.04 * math.cos(a), sy * 0.6, wz + 0.04 * math.sin(a)), p, 0.009, W, seg=5)
            tips[side].append(p)
        ring(f'sw_rim{side}', R - 0.008, R + 0.006, 0.014, M['elm_dk'], seg=32, at=(wx, sy, wz), axis='Y')
    for k in range(n):   # 两片辐条之间绕的线，像一圈锯齿
        rod(f'sw_lace{k}a', tips[0][k], tips[1][k], 0.003, M['rope'], seg=4)
        rod(f'sw_lace{k}b', tips[1][k], tips[0][(k + 1) % n], 0.003, M['rope'], seg=4)
    # 摇把
    box('sw_crank', (0.03, 0.025, 0.13), (wx, -0.205, wz - 0.11), M['elm_dk'], bevel=0.005)
    rod('sw_crank_handle', (wx, -0.205, wz - 0.1), (wx, -0.27, wz - 0.1), 0.013, M['elm_dk'], seg=8)
    # 锭子：左头一个木墩托着横放的铁锭，锭上一个线穗
    sx0, sz = -0.36, 0.25
    box('sw_spindle_post', (0.07, 0.08, sz - 0.03), (sx0, 0, 0.055), W, bevel=0.006)
    box('sw_spindle_head', (0.1, 0.1, 0.06), (sx0, 0, sz - 0.03), M['elm_dk'], bevel=0.008)
    rod('sw_spindle', (sx0 + 0.07, 0, sz + 0.005), (sx0 - 0.17, 0, sz + 0.005), 0.0045, M['iron'], seg=6)
    cyl('sw_whorl', 0.022, 0.02, (sx0 + 0.07, 0, sz + 0.005), M['elm_dk'], seg=12, axis='X')
    lathe('sw_cop', [(0.0, 0.0), (0.02, 0.012), (0.034, 0.05), (0.03, 0.08), (0.012, 0.1), (0.0, 0.105)], M['cotton'], seg=12, at=(0, 0, 0)).data.transform(
        Matrix.Translation((sx0 - 0.05, 0, sz + 0.005)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'))
    # 绳弦：从轮子上下绕到锭子
    rod('sw_band_top', (wx - 0.02, 0, wz + R + 0.004), (sx0 + 0.07, 0, sz + 0.027), 0.0025, M['rope'], seg=4)
    rod('sw_band_bot', (wx - 0.02, 0, wz - R - 0.004), (sx0 + 0.07, 0, sz - 0.017), 0.0025, M['rope'], seg=4)
    # 一只小竹筐里放着棉条
    lathe('sw_tray', [(0.0, 0.0), (0.07, 0.0), (0.085, 0.045), (0.078, 0.045), (0.065, 0.006), (0.0, 0.006)], P('weave'), seg=16, at=(-0.2, -0.1, 0.1))
    for k in range(3):
        cyl(f'sw_roving{k}', 0.012, 0.12, (-0.2, -0.13 + k * 0.03, 0.12), M['cotton'], seg=8, axis='X', bevel=0.004)
    export('qj_spinning_wheel')


# ============================================================================ 6 腌菜坛子
def jar_prof(r, h, mouth=0.42):
    return [(0.0, 0.0), (r * 0.58, 0.0), (r * 0.63, h * 0.02), (r * 0.86, h * 0.2), (r, h * 0.48), (r * 0.93, h * 0.68),
            (r * 0.7, h * 0.85), (r * mouth, h * 0.93), (r * mouth, h * 0.97), (r * (mouth + 0.06), h * 0.98), (r * (mouth + 0.06), h), (0.0, h)]


def pickle_jars():
    M = std_mats()
    jars = [(-0.37, 0.02, 0.2, 0.46, M['glaze'], M['clay']), (0.09, -0.03, 0.16, 0.38, M['glaze'], M['porcelain']), (0.45, 0.04, 0.12, 0.29, P('glaze_lt'), M['clay'])]
    for k, (x, y, r, h, gl, bowl) in enumerate(jars):
        o = lathe(f'pj_jar{k}', jar_prof(r, h), gl, seg=28, at=(x, y, 0))
        set_mat_by(o, M['clay'], lambda c, h=h: c.z < h * 0.06)
        rb = r * 0.55
        bh = rb * 0.55
        lathe(f'pj_bowl{k}', [(rb, 0.0), (rb * 0.97, bh * 0.35), (rb * 0.78, bh * 0.8), (rb * 0.45, bh * 0.88), (rb * 0.45, bh), (0.0, bh)],
              bowl, seg=24, at=(x, y, h - 0.004))
        lathe(f'pj_bowl_in{k}', [(rb - 0.004, 0.0), (rb, 0.0)], bowl, seg=24, at=(x, y, h - 0.004))
    # 最大那只上压一块石头
    lathe('pj_stone', [(0.0, 0.0), (0.04, 0.004), (0.05, 0.02), (0.04, 0.036), (0.0, 0.04)], M['stone'], seg=10, at=(-0.37, 0.02, 0.46 + 0.06), scale=(1.2, 0.9, 1))
    export('qj_pickle_jars')


# ============================================================================ 7 米缸
def rice_jar():
    M = std_mats()
    gl = P('glaze_lt')
    H = 0.5
    prof = [(0.0, 0.0), (0.16, 0.0), (0.17, 0.01), (0.215, 0.08), (0.245, 0.2), (0.248, 0.29), (0.235, 0.39), (0.21, 0.45),
            (0.2, 0.475), (0.2, 0.49), (0.208, 0.495), (0.208, H), (0.185, H), (0.185, 0.46), (0.17, 0.44)]
    o = lathe('rj_body', prof, gl, seg=36)
    set_mat_by(o, M['clay'], lambda c: c.z < 0.035 or (c.z > 0.43 and (c.x * c.x + c.y * c.y) ** 0.5 < 0.188))
    lathe('rj_rice', [(0.0, 0.43), (0.17, 0.43)], M['flour'], seg=24)
    # 木盖：圆板拼两块，一道横撑当把手
    lathe('rj_lid', [(0.0, H), (0.225, H), (0.228, H + 0.012), (0.222, H + 0.026), (0.0, H + 0.026)], M['elm'], seg=32)
    box('rj_lid_joint', (0.44, 0.004, 0.002), (0, 0.03, H + 0.026), M['soot'], bevel=0)
    box('rj_lid_cleat', (0.05, 0.3, 0.025), (-0.05, 0.0, H + 0.026), M['elm_dk'], bevel=0.007, grain=1)
    # 葫芦瓢斜搭在盖上
    g = [lathe('rj_gourd', [(0.0, 0.0), (0.05, 0.004), (0.072, 0.02), (0.08, 0.038), (0.076, 0.046), (0.066, 0.046), (0.06, 0.012), (0.0, 0.01)], M['gourd'], seg=18, scale=(1, 1.15, 1)),
         cyl('rj_gourd_neck', 0.02, 0.12, (0, -0.135, 0.03), M['gourd'], seg=10, r2=0.013, axis='Y', bevel=0.005)]
    g[1].data.transform(Matrix.Translation((0, -0.09, 0.033)) @ Matrix.Rotation(-0.25, 4, 'X') @ Matrix.Translation((0, 0.09, -0.033)))
    xf(g, Matrix.Translation((0.08, -0.02, H + 0.026)) @ Matrix.Rotation(0.7, 4, 'Z'))
    export('qj_rice_jar')


# ============================================================================ 8 辣椒串、玉米串
def chili_corn():
    M = std_mats()
    random.seed(11)
    R = random.Random(11)
    cx, top = -0.15, 0.96
    # 辣椒串：中间一根麻绳，辣椒一圈圈朝外朝下
    rod('cc_chili_rope', (cx, 0, 0.02), (cx, 0.035, 1.05), 0.004, M['rope'], seg=4)
    N = 62
    for i in range(N):
        t = i / (N - 1)
        z = 0.06 + t * (top - 0.1)
        a = i * 2.39996
        sp = 0.75 + 0.25 * math.sin(t * math.pi)
        d = (math.cos(a) * sp, 0.5 * math.sin(a) * sp, -0.75)
        p = (cx + 0.012 * math.cos(a), 0.006 * math.sin(a) + t * 0.03, z)
        chili(f'cc_chili{i}', p, d, L=R.uniform(0.07, 0.09), r=R.uniform(0.010, 0.013), mat=P('chili') if R.random() < 0.7 else P('chili_dk'), stem=(i % 3 == 0))
    # 玉米串：七个玉米棒子扎成一束，苞叶往上翻
    T = Vector((0.15, 0.0, 0.9))
    rod('cc_corn_rope', T + Vector((0, 0.01, 0.02)), (0.15, 0.035, 1.05), 0.005, M['rope'], seg=4)
    for k in range(7):
        ang = -0.42 + 0.84 * k / 6 + R.uniform(-0.05, 0.05)
        d = Vector((math.sin(ang) * 0.75, R.uniform(-0.12, 0.12), -math.cos(ang))).normalized()
        o = lathe(f'cc_corn{k}', [(0.0, 0.0), (0.02, 0.008), (0.029, 0.035), (0.031, 0.1), (0.027, 0.16), (0.015, 0.192), (0.0, 0.2)], P('corn'), seg=10, tile=0.2, scale=(1, 0.85, 1))
        orient(o, T + d * 0.035, d, roll=R.random() * TAU)
        for j in range(2):
            up = Vector((math.sin(ang) * 0.5 + R.uniform(-0.3, 0.3), R.uniform(-0.1, 0.1), 1.0))
            leaf(f'cc_husk{k}_{j}', T + d * 0.03, up, R.uniform(0.11, 0.16), R.uniform(0.035, 0.05), P('husk'), roll=R.uniform(-0.6, 0.6))
    lathe('cc_corn_knot', [(0.0, -0.02), (0.022, -0.01), (0.025, 0.01), (0.0, 0.025)], M['rope'], seg=8, at=tuple(T))
    # 两颗钉子
    for x in (cx, 0.15):
        rod(f'cc_nail{x}', (x, 0.05, 1.05), (x, 0.02, 1.055), 0.004, M['iron'], seg=5)
    to_wall(0.05)
    export('qj_chili_corn')


# ============================================================================ 9 年画
def new_year_pic():
    M = std_mats()
    W, H = 0.6, 0.8
    box('nh_board', (W, 0.016, H), (0, 0.002, 0), M['elm_dk'], bevel=0.004, seg=1)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.verify()
    w, h, y = W - 0.016, H - 0.016, -0.0065
    vs = [bm.verts.new((x, y, z)) for x, z in ((-w / 2, 0.008), (w / 2, 0.008), (w / 2, 0.008 + h), (-w / 2, 0.008 + h))]
    f = bm.faces.new(vs)
    for l, uv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): l[lay].uv = uv
    qj_lib._obj('nh_paper', bm, P('nianhua'), uv='own')
    to_wall(0.01)
    export('qj_new_year_pic')


# ============================================================================ 10 扫帚、簸箕、掸子
def broom_rack():
    M = std_mats()
    # 扫帚：高粱苗扎的扇形帚头 + 竹把，斜靠墙
    b0, b1 = Vector((-0.17, -0.06, 0.0)), Vector((-0.14, 0.12, 1.28))
    d = (b1 - b0).normalized()
    head = prism('br_head', [(-0.16, 0.0), (0.16, 0.0), (0.1, 0.25), (0.045, 0.46), (-0.045, 0.46), (-0.1, 0.25)], 0.045, M['straw'], plane='XZ')
    for v in head.data.vertices:   # 帚头中间鼓、两边薄
        v.co.y *= 1.0 - 0.6 * min(1.0, abs(v.co.x) / 0.16)
    orient(head, b0 + d * 0.0, d)
    for k, (s, w) in enumerate(((0.3, 0.15), (0.4, 0.105), (0.47, 0.09))):
        orient(box(f'br_band{k}', (w * 1.1 + 0.02, 0.04, 0.018), (0, 0, 0), M['rope'], bevel=0.004, seg=1), b0 + d * s, d)
    rod('br_handle', b0 + d * 0.42, b1, 0.015, P('bamboo'), seg=8)
    # 簸箕：柳条编，口朝前，立着靠墙
    def dustpan(u, v):
        x = (u - 0.5) * 0.4 * (1 - 0.12 * v)
        y = -0.17 + 0.33 * v
        side = abs(2 * u - 1) ** 4
        z = 0.15 * max(0.0, (v - 0.45) / 0.55) ** 1.6 + 0.09 * side * v ** 0.6
        return (x, y, z)
    dp = surf('br_pan', dustpan, 10, 8, P('wicker'), thick=0.008, uvs=(1.6, 1.4))
    lip = rod('br_pan_lip', (-0.2, -0.17, 0.004), (0.2, -0.17, 0.004), 0.008, P('bamboo'), seg=6)
    rim = []
    for sx in (-1, 1):
        pts = [dustpan(0.5 + sx * 0.5, v) for v in (0.0, 0.35, 0.65, 1.0)]
        for j in range(3):
            rim.append(rod(f'br_pan_rim{sx}{j}', pts[j], pts[j + 1], 0.009, P('bamboo'), seg=6))
    rim.append(rod('br_pan_rim_back', dustpan(0, 1), dustpan(1, 1), 0.009, P('bamboo'), seg=6))
    pan = [dp, lip] + rim
    xf(pan, Matrix.Rotation(1.2, 4, 'X'))
    lo, hi = bounds(pan)
    xf(pan, Matrix.Translation((0.1, 0.145 - hi.y, -lo.z)))
    # 鸡毛掸子：藤把，一大团鸡毛
    q0, q1 = Vector((0.25, -0.05, 0.0)), Vector((0.22, 0.13, 0.98))
    dq = (q1 - q0).normalized()
    rod('br_duster_handle', q0, q1, 0.008, M['elm_dk'], seg=6)
    f = lathe('br_feathers', [(0.0, 0.0), (0.03, 0.03), (0.06, 0.12), (0.072, 0.25), (0.06, 0.36), (0.035, 0.42), (0.0, 0.44)], P('feather_dk'), seg=12)
    jitter(f, 0.12, freq=(5, 9), seed=3)
    orient(f, q0 + dq * 0.52, dq)
    to_wall(0.15)
    export('qj_broom_rack')


# ============================================================================ 11 柴禾筐
def basket_prof(r0, r1, h, t=0.012, rim=0.018):
    """筐：外壁从底 r0 到口 r1，口上一圈粗沿，再从里面下来。"""
    return [(0.0, 0.0), (r0, 0.0), (r0 + (r1 - r0) * 0.5 + 0.004, h * 0.5), (r1, h - rim), (r1 + rim * 0.6, h - rim * 0.5), (r1 + rim * 0.3, h),
            (r1 - t - rim * 0.2, h), (r1 - t, h - rim), (r0 + (r1 - r0) * 0.5 - t, h * 0.5), (r0 - t, t), (0.0, t)]


def firewood_basket():
    M = std_mats()
    wk = P('wicker')
    H = 0.34
    lathe('fb_body', basket_prof(0.17, 0.225, H, rim=0.02), wk, seg=28)
    for sx in (-1, 1):   # 两个提耳
        pts = [(sx * (0.225 + 0.012 * math.sin(math.pi * k / 4)), 0.06 * math.cos(math.pi * k / 4), H + 0.055 * math.sin(math.pi * k / 4)) for k in range(5)]
        for k in range(4):
            rod(f'fb_ear{sx}{k}', pts[k], pts[k + 1], 0.009, P('bamboo'), seg=6)
    R = random.Random(4)
    bark = P('bark')
    for k in range(18):
        a, rr = R.random() * TAU, R.random() ** 0.5 * 0.14
        p = Vector((rr * math.cos(a), rr * math.sin(a), 0.02))
        lean = Vector((R.uniform(-0.25, 0.25), R.uniform(-0.25, 0.25), 1.0)) - Vector((p.x, p.y, 0)) * 0.8
        L = R.uniform(0.42, 0.52)
        rod(f'fb_stick{k}', p, p + lean.normalized() * L, R.uniform(0.008, 0.015), bark, seg=5)
    for k in range(4):   # 几根横着搭在口上的
        a = R.random() * math.pi
        c = Vector((R.uniform(-0.05, 0.05), R.uniform(-0.05, 0.05), H + 0.03 + k * 0.015))
        dv = Vector((math.cos(a), math.sin(a), R.uniform(-0.1, 0.1))) * 0.22
        rod(f'fb_twig{k}', c - dv, c + dv, R.uniform(0.007, 0.011), bark, seg=5)
    export('qj_firewood_basket')


# ============================================================================ 12 扁担和水桶
def bucket(prefix, at, M, water=True):
    objs = [lathe(f'{prefix}_body', [(0.0, 0.0), (0.13, 0.0), (0.155, 0.34), (0.142, 0.34), (0.12, 0.025), (0.0, 0.025)], M['oldwood'], seg=24)]
    for k, z in enumerate((0.05, 0.27)):
        r = 0.13 + 0.025 * z / 0.34 + 0.003
        objs.append(lathe(f'{prefix}_hoop{k}', [(r, z), (r + 0.002, z + 0.02)], M['iron'], seg=24))
    for sy in (-1, 1):   # 两根加长的桶板当提耳
        objs.append(box(f'{prefix}_ear{sy}', (0.07, 0.018, 0.2), (0, sy * 0.147, 0.3), M['oldwood'], bevel=0.005, grain=2))
    objs.append(rod(f'{prefix}_bail', (0, -0.165, 0.47), (0, 0.165, 0.47), 0.016, M['elm_dk'], seg=8))
    if water:
        objs.append(lathe(f'{prefix}_water', [(0.0, 0.27), (0.148, 0.27)], M['water'], seg=24))
    xf(objs, Matrix.Translation(Vector(at)))
    return objs


def carry_pole():
    M = std_mats()
    bucket('cp_l', (-0.55, 0.0, 0), M)
    bucket('cp_r', (0.55, 0.02, 0), M, water=False)
    # 扁担：中间宽厚、两头略窄略翘，搭在两只桶的提梁上
    n = 16
    top, bot = [], []
    for i in range(n + 1):
        x = -0.79 + 1.58 * i / n
        t = x / 0.79
        th = 0.032 - 0.008 * t * t
        zc = 0.486 + 0.012 + 0.02 * t * t
        top.append((x, zc + th / 2)); bot.append((x, zc - th / 2))
    pole = prism('cp_pole', bot + list(reversed(top)), 0.07, P('bamboo'), plane='XZ', bevel=0.004, seg=1, grain=0)
    for v in pole.data.vertices:
        v.co.y *= 1.0 - 0.25 * (v.co.x / 0.79) ** 2
    for sx in (-1, 1):   # 两头的挡钉
        rod(f'cp_peg{sx}', (sx * 0.74, 0, 0.52), (sx * 0.74, 0, 0.56), 0.008, M['iron'], seg=6)
    export('qj_carry_pole')


# ============================================================================ 13 案板桌
def cabbage(name, at, d, L=0.3, r=0.075):
    o = lathe(name, [(0.0, 0.0), (r * 0.5, 0.0), (r * 0.8, L * 0.1), (r * 0.95, L * 0.35), (r, L * 0.6), (r * 0.9, L * 0.82),
                     (r * 0.6, L * 0.95), (0.0, L)], P('cab_white'), seg=14)
    for v in o.data.vertices:
        if v.co.z > L * 0.5:
            a = math.atan2(v.co.y, v.co.x)
            k = 1 + 0.08 * math.sin(a * 5 + v.co.z * 40) * (v.co.z - L * 0.5) / (L * 0.5)
            v.co.x *= k; v.co.y *= k
    set_mat_by(o, P('cab_green'), lambda c: c.z > L * 0.5)
    objs = [o, leaf(name + '_outer', (0, -r * 0.6, L * 0.25), (0, -0.25, 1), L * 0.78, r * 1.6, P('cab_green'), th=0.004)]
    for ob in objs: orient(ob, at, d)
    return objs


def radish(name, at, d, L=0.24, r=0.035):
    o = lathe(name, [(0.0, 0.0), (r * 0.15, 0.02), (r * 0.6, L * 0.3), (r * 0.95, L * 0.7), (r, L * 0.9), (r * 0.6, L), (0.0, L * 1.01)], P('radish'), seg=10)
    set_mat_by(o, P('radish_top'), lambda c: c.z > L * 0.72)
    objs = [o]
    for k in range(3):
        a = (k - 1) * 0.35
        objs.append(leaf(f'{name}_leaf{k}', (0, 0, L), (math.sin(a), 0.1 * k, 1.0), 0.13, 0.04, P('leaf'), roll=a, th=0.003))
    for ob in objs: orient(ob, at, d)
    return objs


def chopping_table():
    M = std_mats()
    T = 0.72
    box('ct_top', (1.2, 0.6, 0.055), (0, 0, T - 0.055), M['oldwood'], bevel=0.008, grain=0)
    lx, ly = 0.54, 0.24
    for sx in (-1, 1):
        for sy in (-1, 1):
            bar(f'ct_leg{sx}{sy}', (sx * lx, sy * ly, 0), (sx * lx, sy * ly, T - 0.055), 0.055, 0.055, M['oldwood'])
        box(f'ct_side{sx}', (0.035, 2 * ly, 0.06), (sx * lx, 0, T - 0.13), M['oldwood'], bevel=0.005, grain=1)
        box(f'ct_low{sx}', (0.035, 2 * ly, 0.04), (sx * lx, 0, 0.12), M['oldwood'], bevel=0.005, grain=1)
    for sy in (-1, 1):
        box(f'ct_apron{sy}', (2 * lx, 0.03, 0.06), (0, sy * ly, T - 0.13), M['oldwood'], bevel=0.005, grain=0)
    box('ct_shelf', (2 * lx - 0.04, 2 * ly - 0.02, 0.022), (0, 0, 0.16), M['oldwood'], bevel=0.004, grain=0)
    # 厚案板
    CB = T + 0.07
    box('ct_board', (0.56, 0.38, 0.07), (-0.2, 0.02, T), M['elm'], bevel=0.01, grain=0)
    # 菜刀：刀身平放，木把
    knife = [box('ct_blade', (0.19, 0.1, 0.004), (0.0, 0.0, 0.0), M['iron'], bevel=0.001, seg=1),
             box('ct_spine', (0.19, 0.008, 0.007), (0.0, 0.046, 0.0), M['iron'], bevel=0.002, seg=1),
             cyl('ct_handle', 0.013, 0.12, (0.155, 0.035, 0.012), M['elm_dk'], seg=8, axis='X', bevel=0.004)]
    xf(knife, Matrix.Translation((-0.24, -0.06, CB)) @ Matrix.Rotation(0.35, 4, 'Z'))
    # 切了一半的萝卜 + 几片
    radish('ct_radish0', (-0.05, 0.12, CB + 0.035), (-1, -0.2, 0.0), L=0.2)
    for k in range(3):
        cyl(f'ct_slice{k}', 0.03, 0.008, (-0.36 + k * 0.045, 0.1 - k * 0.012, CB), P('radish'), seg=12)
    # 白菜两棵、萝卜一根在桌上
    cabbage('ct_cab0', (0.27, 0.16, T + 0.072), (0.15, -1, 0.0))
    cabbage('ct_cab1', (0.47, 0.13, T + 0.07), (-0.1, -1, 0.05), L=0.28, r=0.07)
    radish('ct_radish1', (0.25, -0.21, T + 0.034), (1, 0.15, 0.0), L=0.25)
    # 桌下的一只粗瓷盆
    lathe('ct_bowl', [(0.0, 0.0), (0.08, 0.0), (0.12, 0.05), (0.15, 0.1), (0.14, 0.1), (0.11, 0.055), (0.075, 0.01), (0.0, 0.01)], M['glaze'], seg=24, at=(0.25, 0.0, 0.182))
    export('qj_chopping_table')


# ============================================================================ 14 农具靠墙
def farm_tools():
    M = std_mats()
    WY = 0.15
    box('ft_batten', (1.12, 0.028, 0.08), (0, WY - 0.014, 1.4), M['oldwood'], bevel=0.006, grain=0)
    pegs = {'hoe': -0.47, 'sickle': 0.22, 'hat': 0.45}
    for k, x in pegs.items():
        rod(f'ft_peg_{k}', (x, WY - 0.028, 1.45), (x, WY - 0.1, 1.46), 0.011, M['elm_dk'], seg=6)
    # 锄头：鹅脖子挂在木钉上，锄板在前，把子顺着墙垂下来
    hx = -0.47
    rod('ft_hoe_handle', (hx - 0.01, WY - 0.03, 0.12), (hx, WY - 0.05, 1.42), 0.016, M['oldwood'], seg=8)
    rod('ft_hoe_neck0', (hx, WY - 0.05, 1.41), (hx, WY - 0.09, 1.49), 0.007, M['iron'], seg=6)
    rod('ft_hoe_neck1', (hx, WY - 0.09, 1.49), (hx, WY - 0.15, 1.48), 0.007, M['iron'], seg=6)
    bar('ft_hoe_blade', (hx, WY - 0.165, 1.34), (hx, WY - 0.155, 1.49), 0.15, 0.004, M['iron'], bevel=0.001)
    # 铁锹：锹头着地，斜靠墙
    s0, s1 = Vector((-0.23, -0.1, 0.0)), Vector((-0.22, WY - 0.02, 1.38))
    ds = (s1 - s0).normalized()
    sh = prism('ft_spade', [(-0.11, 0.04), (-0.07, 0.0), (0.07, 0.0), (0.11, 0.04), (0.11, 0.28), (-0.11, 0.28)], 0.005, M['iron'], plane='XZ')
    for v in sh.data.vertices:   # 锹面微微凹
        v.co.y += 0.02 * (v.co.x / 0.11) ** 2
    orient(sh, s0, ds)
    orient(cyl('ft_spade_socket', 0.022, 0.1, (0, 0, 0), M['iron'], seg=8, r2=0.017), s0 + ds * 0.27, ds)
    rod('ft_spade_handle', s0 + ds * 0.3, s1, 0.016, M['oldwood'], seg=8)
    # 耙子：耙头在上，齿朝外
    r0, r1 = Vector((0.0, -0.08, 0.0)), Vector((0.01, WY - 0.05, 1.47))
    rod('ft_rake_handle', r0, r1, 0.015, M['oldwood'], seg=8)
    hy, hz = r1.y, r1.z
    rod('ft_rake_head', (r1.x - 0.16, hy, hz), (r1.x + 0.16, hy, hz), 0.014, M['iron'], seg=6)
    for k in range(7):
        x = r1.x - 0.15 + 0.05 * k
        rod(f'ft_rake_tooth{k}', (x, hy, hz), (x, hy - 0.085, hz - 0.035), 0.0055, M['iron'], seg=5, r2=0.003)
    # 镰刀：挂在木钉上，弯刃
    kx = pegs['sickle']
    rod('ft_sickle_handle', (kx, WY - 0.06, 1.44), (kx, WY - 0.06, 1.12), 0.014, M['elm'], seg=8)
    ring('ft_sickle_ferrule', 0.014, 0.017, 0.02, M['iron'], seg=8, at=(kx, WY - 0.06, 1.43))
    pts = []
    cxs, czs, Ro, Ri = kx + 0.1, 1.43, 0.11, 0.095
    for k in range(9):
        a = math.radians(180 - k * 20)
        pts.append((cxs + Ro * math.cos(a), czs + Ro * math.sin(a) * 0.55))
    for k in range(8, -1, -1):
        a = math.radians(180 - k * 20)
        pts.append((cxs + 0.008 + Ri * math.cos(a), czs + 0.006 + Ri * math.sin(a) * 0.45))
    clean = []
    for p in pts:
        if not clean or math.dist(p, clean[-1]) > 1e-3: clean.append(p)
    prism('ft_sickle_blade', clean, 0.003, M['iron'], plane='XZ', at=(0, WY - 0.06, 0))
    # 斗笠：挂在钉上，冠朝外
    hat = [lathe('ft_hat', [(0.0, 0.11), (0.03, 0.105), (0.09, 0.06), (0.15, 0.012), (0.155, 0.0), (0.148, 0.0), (0.09, 0.048), (0.0, 0.092)], M['straw'], seg=24),
           lathe('ft_hat_rim', [(0.148, -0.002), (0.157, -0.002), (0.157, 0.008), (0.148, 0.008)], P('bamboo'), seg=24, close_top=False)]
    xf(hat, Matrix.Translation((pegs['hat'], WY - 0.012, 1.24)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    rod('ft_hat_string', (pegs['hat'], WY - 0.07, 1.455), (pegs['hat'], WY - 0.07, 1.39), 0.003, M['rope'], seg=4)
    export('qj_farm_tools')


# ============================================================================ 15 草垛
def haystack():
    M = std_mats()
    prof = [(0.7, 0.0), (0.76, 0.12), (0.79, 0.35), (0.78, 0.6), (0.73, 0.85), (0.62, 1.08), (0.46, 1.27), (0.28, 1.4), (0.1, 1.47), (0.0, 1.49)]
    hay = P('hay')
    o = lathe('hs_body', prof, hay, seg=32, tile=0.45)
    jitter(o, 0.035, freq=(3, 7), seed=5)
    # 顶上一个拧成的草帽顶 + 一道草绳
    lathe('hs_cap', [(0.0, 1.44), (0.17, 1.44), (0.13, 1.5), (0.07, 1.57), (0.02, 1.61), (0.0, 1.62)], hay, seg=12)
    lathe('hs_cap_rope', [(0.162, 1.46), (0.172, 1.47), (0.165, 1.49), (0.15, 1.48)], M['rope'], seg=16)
    # 腰上一道草绳
    lathe('hs_band', [(0.805, 0.6), (0.82, 0.615), (0.81, 0.635), (0.79, 0.62)], M['rope'], seg=32)
    # 根脚散落一圈碎草
    lathe('hs_skirt', [(0.81, 0.0), (0.76, 0.03), (0.7, 0.05)], hay, seg=32, tile=0.45)
    R = random.Random(8)
    for k in range(22):   # 几缕支棱出来的草
        a = R.random() * TAU
        z = R.uniform(0.15, 1.15)
        rr = 0.0
        for (r1, z1), (r2, z2) in zip(prof, prof[1:]):
            if z1 <= z <= z2: rr = r1 + (r2 - r1) * (z - z1) / (z2 - z1)
        p = Vector((rr * 0.98 * math.cos(a), rr * 0.98 * math.sin(a), z))
        dv = Vector((math.cos(a), math.sin(a), R.uniform(-0.6, 0.2)))
        leaf(f'hs_wisp{k}', p, dv, R.uniform(0.1, 0.18), 0.025, P('husk'), roll=R.random() * TAU, th=0.002)
    export('qj_haystack')


# ============================================================================ 16 竹筐、背篓
def baskets():
    M = std_mats()
    wv, wk = P('weave'), P('wicker')
    # 背篓：高，下窄上宽，前面两根背带
    bx, by = -0.27, 0.06
    lathe('bk_back', basket_prof(0.13, 0.205, 0.58, rim=0.02), wv, seg=24, at=(bx, by, 0))
    for sx in (-1, 1):
        pts = [(bx + sx * 0.07, by - 0.19, 0.55), (bx + sx * 0.075, by - 0.235, 0.42), (bx + sx * 0.075, by - 0.215, 0.24), (bx + sx * 0.07, by - 0.15, 0.12)]
        for j in range(3):
            bar(f'bk_strap{sx}{j}', pts[j], pts[j + 1], 0.035, 0.008, M['rope'], bevel=0.002)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bar(f'bk_foot{sx}{sy}', (bx + sx * 0.09, by + sy * 0.09, 0.0), (bx + sx * 0.1, by + sy * 0.1, 0.06), 0.02, 0.02, P('bamboo'))
    # 大圆筐
    gx, gy = 0.21, -0.03
    lathe('bk_big', basket_prof(0.21, 0.265, 0.27, rim=0.022), wk, seg=28, at=(gx, gy, 0))
    for sx in (-1, 1):
        pts = [(gx + sx * (0.265 + 0.015 * math.sin(math.pi * k / 4)), gy + 0.07 * math.cos(math.pi * k / 4), 0.24 + 0.05 * math.sin(math.pi * k / 4)) for k in range(5)]
        for k in range(4):
            rod(f'bk_big_ear{sx}{k}', pts[k], pts[k + 1], 0.009, P('bamboo'), seg=6)
    # 小筐歪放在大筐里
    sm = lathe('bk_small', basket_prof(0.13, 0.17, 0.17, rim=0.016), wv, seg=24)
    sm.data.transform(Matrix.Translation((gx + 0.02, gy + 0.01, 0.13)) @ Matrix.Rotation(0.32, 4, 'X') @ Matrix.Rotation(0.2, 4, 'Y'))
    # 地上一个倒扣的小簸箩
    lathe('bk_tray', [(0.0, 0.06), (0.1, 0.058), (0.14, 0.035), (0.15, 0.0), (0.138, 0.0), (0.128, 0.03), (0.0, 0.05)], wv, seg=20, at=(-0.03, -0.18, 0))
    export('qj_baskets')


# ============================================================================ 17 晒匾架
def flat_tray(prefix, at, M):
    """圆竹匾：平底，一圈矮沿，沿口一道竹圈。"""
    r, h = 0.3, 0.05
    objs = [lathe(f'{prefix}', [(0.0, 0.0), (r - 0.02, 0.0), (r, 0.015), (r + 0.004, h), (r - 0.008, h), (r - 0.012, 0.018), (r - 0.03, 0.008), (0.0, 0.008)], P('weave'), seg=32),
            lathe(f'{prefix}_rim', [(r - 0.01, h - 0.012), (r + 0.012, h - 0.01), (r + 0.012, h + 0.004), (r - 0.01, h + 0.004), (r - 0.01, h - 0.012)], P('bamboo'), seg=32)]
    xf(objs, Matrix.Translation(Vector(at)))
    return objs


def spread_chili(prefix, at, n, R, rad=0.25):
    for k in range(n):
        a, rr = R.random() * TAU, R.random() ** 0.5 * rad
        p = Vector(at) + Vector((rr * math.cos(a), rr * math.sin(a), 0.012 + R.random() * 0.01))
        b = R.random() * TAU
        chili(f'{prefix}{k}', p, (math.cos(b), math.sin(b), R.uniform(-0.15, 0.1)), L=R.uniform(0.07, 0.095), r=0.011,
              mat=P('chili') if R.random() < 0.65 else P('chili_dk'), seg=5, stem=(k % 3 == 0))


def bean_layer(name, at, mat, rad=0.27, h=0.022):
    lathe(name, [(0.0, h), (rad * 0.6, h * 0.85), (rad, h * 0.3), (rad + 0.01, 0.0)], mat, seg=24, at=at)


def drying_rack():
    M = std_mats()
    W = M['oldwood']
    px, py = 0.66, 0.31
    for sx in (-1, 1):
        for sy in (-1, 1):
            bar(f'dr_post{sx}{sy}', (sx * px, sy * py, 0), (sx * px, sy * py, 1.0), 0.045, 0.045, W)
    levels = (0.42, 0.9)
    for z in levels:
        for sy in (-1, 1):
            box(f'dr_rail{z}{sy}', (2 * px + 0.05, 0.035, 0.045), (0, sy * py, z - 0.045), W, bevel=0.005, grain=0)
        for sx in (-1, 1):
            box(f'dr_end{z}{sx}', (0.035, 2 * py, 0.04), (sx * px, 0, z - 0.04), W, bevel=0.005, grain=1)
        for k in range(5):   # 横搭的竹竿
            x = -0.56 + k * 0.28
            rod(f'dr_pole{z}_{k}', (x, -py - 0.01, z + 0.012), (x, py + 0.01, z + 0.012), 0.012, P('bamboo'), seg=6)
    box('dr_low_rail', (2 * px, 0.03, 0.03), (0, py, 0.12), W, bevel=0.004, grain=0)
    R = random.Random(21)
    zt = levels[1] + 0.024
    flat_tray('dr_tray_t0', (-0.32, 0.0, zt), M)
    flat_tray('dr_tray_t1', (0.33, 0.01, zt), M)
    spread_chili('dr_chili_t', (-0.32, 0.0, zt), 30, R)
    bean_layer('dr_beans_t', (0.33, 0.01, zt + 0.008), P('soybean'))
    zl = levels[0] + 0.024
    flat_tray('dr_tray_l0', (-0.33, 0.0, zl), M)
    flat_tray('dr_tray_l1', (0.32, -0.01, zl), M)
    bean_layer('dr_beans_l', (-0.33, 0.0, zl + 0.008), P('redbean'))
    spread_chili('dr_chili_l', (0.32, -0.01, zl), 18, R)
    export('qj_drying_rack')


# ============================================================================ 18 石臼和木杵
def stone_mortar():
    M = std_mats()
    lathe('sm_mortar', [(0.0, 0.0), (0.19, 0.0), (0.215, 0.025), (0.225, 0.2), (0.21, 0.29), (0.195, 0.305), (0.16, 0.305),
                        (0.14, 0.285), (0.12, 0.2), (0.08, 0.14), (0.0, 0.125)], M['granite'], seg=8)
    lathe('sm_grain', [(0.0, 0.175), (0.07, 0.17), (0.1, 0.168)], M['grain'], seg=16)
    p = lathe('sm_pestle', [(0.0, 0.0), (0.03, 0.004), (0.037, 0.03), (0.037, 0.09), (0.022, 0.13), (0.019, 0.27), (0.025, 0.33), (0.028, 0.37), (0.0, 0.38)],
              M['elm'], seg=10)
    orient(p, (0.03, 0.0, 0.145), (0.38, 0.22, 1.0))
    export('qj_stone_mortar')


# ============================================================================ 19 洗衣木盆、搓衣板
def wash_tub():
    M = std_mats()
    S = (1, 0.72, 1)
    lathe('wt_tub', [(0.0, 0.0), (0.27, 0.0), (0.3, 0.19), (0.302, 0.2), (0.288, 0.2), (0.26, 0.028), (0.0, 0.028)], M['oldwood'], seg=28, scale=S)
    for k, z in enumerate((0.03, 0.155)):
        r = 0.27 + 0.03 * z / 0.19 + 0.003
        lathe(f'wt_hoop{k}', [(r, z), (r + 0.002, z + 0.018)], M['iron'], seg=28, scale=S)
    for sx in (-1, 1):   # 两头的把手
        box(f'wt_ear{sx}', (0.05, 0.1, 0.035), (sx * 0.305, 0, 0.17), M['oldwood'], bevel=0.008)
    lathe('wt_water', [(0.0, 0.12), (0.274, 0.12)], M['water'], seg=28, scale=S)
    cl = lathe('wt_cloth', [(0.0, 0.1), (0.08, 0.105), (0.12, 0.125), (0.1, 0.145), (0.05, 0.155), (0.0, 0.158)], M['indigo'], seg=12, at=(-0.1, -0.03, 0), scale=(1.2, 0.9, 1))
    jitter(cl, 0.15, freq=(3, 5), seed=2)
    # 搓衣板：前面一道道横棱，斜插在盆里靠着后沿
    L, Th = 0.38, 0.018
    prof = [(Th / 2, 0.0), (Th / 2, L), (-Th / 2, L), (-Th / 2, L - 0.05)]
    nr = 16
    for k in range(nr):
        z = L - 0.05 - (L - 0.12) * k / nr
        prof.append((-Th / 2 - 0.007, z - (L - 0.12) / nr * 0.5))
        prof.append((-Th / 2, z - (L - 0.12) / nr))
    prof.append((-Th / 2, 0.0))
    wb = prism('wt_board', prof, 0.24, M['elm'], plane='YZ', grain=2)
    wb.data.transform(Matrix.Translation((0.1, -0.02, 0.03)) @ Matrix.Rotation(-0.55, 4, 'X'))
    export('qj_wash_tub')


# ============================================================================ 20 独轮车
def wheelbarrow():
    M = std_mats()
    W, Wd = M['oldwood'], M['elm_dk']
    wx, wz, R = 0.38, 0.265, 0.265
    ring('wb_tire', R - 0.012, R, 0.05, M['iron'], seg=32, at=(wx, 0, wz), axis='Y')
    ring('wb_rim', R - 0.05, R - 0.011, 0.06, Wd, seg=32, at=(wx, 0, wz), axis='Y')
    cyl('wb_hub', 0.055, 0.13, (wx, 0, wz), Wd, seg=12, axis='Y', bevel=0.008)
    for k in range(8):
        a = TAU * k / 8 + 0.2
        rod(f'wb_spoke{k}', (wx + 0.05 * math.cos(a), 0, wz + 0.05 * math.sin(a)), (wx + (R - 0.04) * math.cos(a), 0, wz + (R - 0.04) * math.sin(a)), 0.013, W, seg=6)
    rod('wb_axle', (wx, -0.16, wz), (wx, 0.16, wz), 0.014, M['iron'], seg=8)
    # 车架：两根车辕，前段平，后段抬成车把
    zs = 0.34
    for sy in (-1, 1):
        bar(f'wb_shaft{sy}', (-0.22, sy * 0.14, zs), (0.69, sy * 0.14, zs), 0.05, 0.05, W)
        bar(f'wb_handle{sy}', (-0.22, sy * 0.14, zs), (-0.7, sy * 0.24, 0.52), 0.045, 0.045, W)
        rod(f'wb_grip{sy}', (-0.6, sy * 0.22, 0.49), (-0.7, sy * 0.24, 0.52), 0.022, Wd, seg=8)
        bar(f'wb_bearing{sy}', (wx, sy * 0.14, wz - 0.03), (wx, sy * 0.14, zs), 0.06, 0.04, Wd)
        bar(f'wb_leg{sy}', (-0.3, sy * 0.17, 0.0), (-0.28, sy * 0.15, zs + 0.03), 0.045, 0.045, W)
        # 两边的货台：三根横撑上铺板
        for k, y in enumerate((0.19, 0.245)):
            box(f'wb_slat{sy}{k}', (0.9, 0.05, 0.02), (0.22, sy * y, zs + 0.05), W, bevel=0.004, grain=0)
    for x in (-0.18, 0.69):
        box(f'wb_cross{x}', (0.05, 0.6, 0.05), (x, 0, zs - 0.0), W, bevel=0.005, grain=1)
    # 车轮上头的护架：一道弧形木框
    n = 7
    pts = [(wx + (R + 0.05) * math.cos(math.pi * (0.12 + 0.76 * k / (n - 1))), wz + (R + 0.05) * math.sin(math.pi * (0.12 + 0.76 * k / (n - 1)))) for k in range(n)]
    for k in range(n - 1):
        bar(f'wb_guard{k}', (pts[k][0], 0, pts[k][1]), (pts[k + 1][0], 0, pts[k + 1][1]), 0.04, 0.09, W)
    for k in (0, n - 1):
        bar(f'wb_guard_post{k}', (pts[k][0], 0, zs + 0.05), (pts[k][0], 0, pts[k][1] + 0.02), 0.04, 0.08, W)
    # 一侧货台上一只麻袋
    sk = lathe('wb_sack', [(0.0, 0.0), (0.09, 0.005), (0.12, 0.06), (0.12, 0.25), (0.1, 0.33), (0.05, 0.37), (0.03, 0.4), (0.0, 0.41)], P('sack'), seg=12, scale=(1, 0.8, 1))
    jitter(sk, 0.06, freq=(3, 4), seed=1)
    sk.data.transform(Matrix.Translation((0.12, -0.22, zs + 0.18)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y') @ Matrix.Translation((0, 0, -0.2)))
    export('qj_wheelbarrow')


# ============================================================================ 21 院里小柴堆
def firewood_stack():
    M = std_mats()
    bark, endg = P('bark'), P('endgrain')
    R = random.Random(13)
    LEN = 0.44
    counts = (9, 8, 7, 6, 4)
    for row, n in enumerate(counts):
        z = 0.06 + row * 0.105
        for k in range(n):
            x = (k - (n - 1) / 2) * 0.125 + R.uniform(-0.01, 0.01)
            r = R.uniform(0.05, 0.066)
            y = R.uniform(-0.03, 0.03)
            o = cyl(f'fs_log{row}_{k}', r, LEN - 0.05 * R.random(), (x, y, z), bark, seg=6, axis='Y')
            o.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(R.random() * TAU, 4, 'Y') @ Matrix.Translation((-x, -y, -z)))
            set_mat_by(o, endg, lambda c, y=y: abs(c.y - y) > LEN / 2 - 0.06)
    for sx in (-1, 1):   # 两头各一根桩挡着
        rod(f'fs_stake{sx}', (sx * 0.6, 0.0, 0.0), (sx * 0.6, 0.0, 0.5), 0.025, bark, seg=6)
    # 前面一捆细柴，草绳扎着
    cx, cy = -0.28, -0.22
    for k in range(14):
        a, rr = R.random() * TAU, R.random() ** 0.5 * 0.05
        y, z = cy + rr * math.cos(a), 0.055 + rr * math.sin(a)
        rod(f'fs_twig{k}', (cx - 0.3, y, z + R.uniform(-0.01, 0.01)), (cx + 0.3, y + R.uniform(-0.02, 0.02), z), R.uniform(0.006, 0.011), bark, seg=5)
    for k, dx in enumerate((-0.15, 0.15)):
        ring(f'fs_tie{k}', 0.05, 0.058, 0.02, M['rope'], seg=10, at=(cx + dx, cy, 0.055), axis='X')
    export('qj_firewood_stack')


# ============================================================================ 22 灯笼杆
def lantern_post():
    M = std_mats()
    py = 0.11
    box('lp_base', (0.3, 0.3, 0.12), (0, py - 0.02, 0), M['stone'], bevel=0.015)
    bar('lp_post', (0, py, 0.12), (0, py, 2.14), 0.08, 0.08, M['oldwood'], bevel=0.008)
    box('lp_cap', (0.11, 0.11, 0.03), (0, py, 2.14), M['oldwood'], bevel=0.008)
    lathe('lp_finial', [(0.0, 2.17), (0.04, 2.17), (0.035, 2.19), (0.02, 2.2), (0.0, 2.205)], M['oldwood'], seg=8)
    bar('lp_arm', (0, py + 0.04, 2.06), (0, -0.1, 2.06), 0.05, 0.05, M['oldwood'])
    bar('lp_brace', (0, py - 0.04, 1.86), (0, -0.02, 2.06), 0.035, 0.035, M['oldwood'])
    ly = -0.07
    rod('lp_hook', (0, ly, 2.06), (0, ly, 1.95), 0.004, M['iron'], seg=5)
    # 灯笼：上下木盖、半透明红纸罩、金箍、红穗子
    zc, hb = 1.78, 0.3
    body = [(0.06, -hb / 2), (0.1, -hb / 2 + 0.03), (0.135, -0.05), (0.142, 0.0), (0.135, 0.05), (0.1, hb / 2 - 0.03), (0.06, hb / 2)]
    lathe('lp_paper', body, P('lantern'), seg=20, at=(0, ly, zc), tile=0.35)
    for s in (-1, 1):
        lathe(f'lp_lcap{s}', [(0.0, s * (hb / 2 + 0.02)), (0.065, s * (hb / 2 + 0.02)), (0.07, s * hb / 2), (0.06, s * (hb / 2 - 0.01))], P('lantern_cap'), seg=16, at=(0, ly, zc))
        lathe(f'lp_band{s}', [(0.062, s * (hb / 2 - 0.004)), (0.069, s * (hb / 2 + 0.004))], M['gold'], seg=16, at=(0, ly, zc))
    rod('lp_tassel_cord', (0, ly, zc - hb / 2 - 0.02), (0, ly, zc - hb / 2 - 0.06), 0.004, P('lantern_cap'), seg=4)
    lathe('lp_bead', [(0.0, -0.012), (0.012, 0.0), (0.0, 0.012)], M['gold'], seg=8, at=(0, ly, zc - hb / 2 - 0.07))
    lathe('lp_tassel', [(0.0, 0.0), (0.01, 0.0), (0.026, -0.14), (0.0, -0.145)], M['candle'], seg=10, at=(0, ly, zc - hb / 2 - 0.08))
    export('qj_lantern_post')


ALL = {f.__name__: f for f in (bench_long, chair_wood, trunk, washstand, spinning_wheel, pickle_jars, rice_jar, chili_corn, new_year_pic,
                                broom_rack, firewood_basket, carry_pole, chopping_table, farm_tools, haystack, baskets, drying_rack,
                                stone_mortar, wash_tub, wheelbarrow, firewood_stack, lantern_post)}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (args or list(ALL)):
        reset()
        random.seed(name)
        ALL[name]()
