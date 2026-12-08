"""程家大院（清代北方富户）的家具和陈设：每件一个函数，导出 public/models/qj_<id>.glb。

用法（在 web3d/ 下）：
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_rich.py                 # 全部
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_rich.py -- canopy_bed dresser
预览拼图：tools/blender/preview_qj.py（见文件头）。

约定同 build_qj.py：X 左右，Y 前后（正面朝 -Y，贴墙物件背面在 +Y），Z 向上；原点在底面中心。
例外：palace_lantern 原点在顶部挂点，整件往 -Z 方向垂下。
雕花、字画、青花、刺绣都用程序生成的小贴图（tools/blender/tex/r_*.jpg），几何保持克制。
宫灯灯罩、鱼缸水面是半透明材质（alphaMode BLEND），发光由代码加。
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, qj_lib
importlib.reload(qj_lib)
from qj_lib import *
import build_qj_props as BP
from build_qj_props import rod, bar, ring, surf, orient, xf, bounds, to_wall, scene_objs, _alpha

TAU = math.pi * 2


# ============================================================================ 程序贴图（画布坐标：x 向右、y 向下，存盘时翻转）
def _tex_path(name):
    return os.path.join(CACHE, name + '.jpg')


def _save(name, img):
    return qj_lib._save_jpg(name, np.ascontiguousarray(img[::-1]))


def coords(W, H):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    return xx, yy


def canvas(W, H, col):
    return np.ones((H, W, 3), np.float32) * np.array(col, np.float32)


def m_ell(xx, yy, cx, cy, rx, ry, ang=0.0, soft=1.0):
    """椭圆，返回 0..1 的软边遮罩。"""
    dx, dy = xx - cx, yy - cy
    c, s = math.cos(ang), math.sin(ang)
    u, v = (dx * c + dy * s) / rx, (-dx * s + dy * c) / ry
    d = np.sqrt(u * u + v * v)
    return np.clip((1 - d) * min(rx, ry) / soft, 0, 1)


def m_seg(xx, yy, p, q, w, soft=0.8):
    """线段 p→q，半宽 w。"""
    px, py = p; qx, qy = q
    dx, dy = qx - px, qy - py
    L2 = dx * dx + dy * dy + 1e-9
    t = np.clip(((xx - px) * dx + (yy - py) * dy) / L2, 0, 1)
    d = np.sqrt((xx - px - t * dx) ** 2 + (yy - py - t * dy) ** 2)
    return np.clip((w - d) / soft + 0.5, 0, 1)


def m_poly(xx, yy, pts):
    inside = np.zeros(xx.shape, bool)
    n = len(pts)
    for i in range(n):
        (xi, yi), (xj, yj) = pts[i], pts[(i + 1) % n]
        cond = ((yi > yy) != (yj > yy)) & (xx < (xj - xi) * (yy - yi) / (yj - yi + 1e-9) + xi)
        inside ^= cond
    return inside.astype(np.float32)


def m_rect(xx, yy, x0, y0, x1, y1):
    return ((xx >= x0) & (xx < x1) & (yy >= y0) & (yy < y1)).astype(np.float32)


def paint(img, m, col, a=1.0):
    m = (m * a)[..., None]
    img *= (1 - m)
    img += m * np.array(col, np.float32)
    return img


def vnoise(W, H, cells, seed):
    """四方连续的值噪声（双线性），0..1。"""
    rng = np.random.default_rng(seed)
    cx, cy = cells if isinstance(cells, tuple) else (cells, cells)
    g = rng.random((cy, cx)).astype(np.float32)
    xx, yy = coords(W, H)
    fx, fy = xx / W * cx, yy / H * cy
    x0, y0 = np.floor(fx).astype(int), np.floor(fy).astype(int)
    tx, ty = fx - x0, fy - y0
    tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
    a, b = g[y0 % cy, x0 % cx], g[y0 % cy, (x0 + 1) % cx]
    c, d = g[(y0 + 1) % cy, x0 % cx], g[(y0 + 1) % cy, (x0 + 1) % cx]
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


def fbm(W, H, seed, base=4, octaves=4):
    out = np.zeros((H, W), np.float32); amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += amp * vnoise(W, H, base * 2 ** o, seed + o); tot += amp; amp *= 0.5
    return out / tot


def blur(a, r=1):
    for _ in range(r):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
    return a


def load_arr(path, W, H=None):
    H = H or W
    img = bpy.data.images.load(path); img.scale(W, H)
    a = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(H, W, 4)[::-1, :, :3].copy()


def emboss(h, k=1.8):
    return 1 + k * (h - np.roll(np.roll(h, 2, 0), 2, 1))


def tex_carve(name='r_carve', W=512, H=128):
    """雕花牙板：卷草纹浮雕，上下两道起线，四方连续（横向）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    h = np.zeros((H, W), np.float32)
    h = np.maximum(h, m_rect(xx, yy, 0, 5, W, 10)); h = np.maximum(h, m_rect(xx, yy, 0, H - 10, W, H - 5))
    P = 256
    vine = 64 + 24 * np.sin(TAU * xx / P)
    h = np.maximum(h, np.clip(4.5 - np.abs(yy - vine), 0, 1))
    for k in range(W // P * 2 + 1):
        xe = P / 4 + k * P / 2
        up = 1 if k % 2 == 0 else -1
        cx, cy = xe + 18, 64 + up * 2
        pts = []
        for i in range(70):
            t = i / 69 * 2.6 * math.pi
            r = 30 - 9.5 * t / math.pi
            pts.append((cx + r * math.cos(t + math.pi) * 1.1, cy + up * r * math.sin(t + math.pi)))
        for p, q in zip(pts[:-1], pts[1:]):
            for dx in (-W, 0, W):
                h = np.maximum(h, m_seg(xx, yy, (p[0] + dx, p[1]), (q[0] + dx, q[1]), 3.2))
        for dx in (-W, 0, W):
            h = np.maximum(h, m_ell(xx, yy, xe - 30 + dx, 64 - up * 22, 14, 6, ang=up * 0.5, soft=2))
            h = np.maximum(h, m_ell(xx, yy, xe + 50 + dx, 64 + up * 26, 11, 5, ang=-up * 0.6, soft=2))
    h = blur(h, 2)
    wood = load_arr(derived('t_rosewood', 'g_rosewood'), W, W)[:H]
    img = wood * (0.42 + 0.68 * h)[..., None] * emboss(h, 1.6)[..., None]
    return _save(name, img)


def tex_carve_panel(name='r_carve_panel', S=256):
    """方形绦环板：四角委角起线框 + 中间如意云头团花。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    h = np.zeros((S, S), np.float32)
    frame = m_rect(xx, yy, 14, 14, S - 14, S - 14) - m_rect(xx, yy, 21, 21, S - 21, S - 21)
    h = np.maximum(h, frame)
    c = S / 2
    for k in range(4):
        a = k * math.pi / 2
        h = np.maximum(h, m_ell(xx, yy, c + 42 * math.cos(a), c + 42 * math.sin(a), 30, 30, soft=2) - m_ell(xx, yy, c + 42 * math.cos(a), c + 42 * math.sin(a), 22, 22, soft=2))
        h = np.maximum(h, m_ell(xx, yy, c + 78 * math.cos(a + math.pi / 4), c + 78 * math.sin(a + math.pi / 4), 16, 8, ang=a + math.pi / 4, soft=2))
    h = np.maximum(h, m_ell(xx, yy, c, c, 24, 24, soft=2))
    h = np.maximum(h, m_ell(xx, yy, c, c, 60, 60, soft=1) - m_ell(xx, yy, c, c, 55, 55, soft=1))
    h = blur(h, 2)
    wood = load_arr(derived('t_rosewood', 'g_rosewood'), S)
    img = wood * (0.42 + 0.68 * h)[..., None] * emboss(h, 1.6)[..., None]
    return _save(name, img)


def tex_marble_ink(name='r_marble_ink', S=256):
    """大理石圆屏：白底灰黑山峦纹（云石画）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    img = canvas(S, S, (0.86, 0.85, 0.82))
    img *= (0.94 + 0.08 * fbm(S, S, 3, 8, 3))[..., None]
    for i, (base, amp, dark) in enumerate(((0.38, 50, 0.35), (0.55, 40, 0.55), (0.74, 30, 0.75))):
        ridge = S * base + amp * (fbm(S, 1, 10 + i, 3, 4)[0] - 0.5) * 2 + 10 * np.sin(xx[0] / S * TAU * (i + 1))
        d = (yy - ridge[None, :]) / (S * 0.25)
        m = np.clip(d * 6, 0, 1) * np.clip(1 - d * 1.2, 0.25, 1)
        streak = 0.7 + 0.3 * fbm(S, S, 20 + i, 16, 2)
        paint(img, m * streak, (0.22 * dark, 0.24 * dark, 0.25 * dark), 0.75)
    veins = np.abs(fbm(S, S, 40, 4, 4) - 0.5)
    paint(img, np.clip(1 - veins * 30, 0, 1), (0.45, 0.45, 0.45), 0.35)
    return _save(name, img)


def tex_pine_crane(name='r_pine_crane', W=256, H=420):
    """中堂立轴：松鹤延年（纸本设色，色块表达）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    img = canvas(W, H, (0.86, 0.79, 0.62))
    img *= (0.95 + 0.05 * fbm(W, H, 5, 6, 3))[..., None]
    # 远山
    for i, (base, col, a) in enumerate(((0.32, (0.55, 0.6, 0.62), 0.45), (0.45, (0.42, 0.5, 0.52), 0.55))):
        ridge = H * base + 40 * (fbm(W, 1, 30 + i, 3, 3)[0] - 0.5) * 2 - 30 * np.exp(-((xx[0] - W * (0.7 - 0.3 * i)) / 40) ** 2)
        m = np.clip((yy - ridge[None, :]) / 8, 0, 1) * np.clip(1 - (yy - ridge[None, :]) / 90, 0, 1)
        paint(img, m, col, a)
    # 红日
    paint(img, m_ell(xx, yy, W * 0.76, H * 0.14, 20, 20), (0.78, 0.26, 0.16), 0.85)
    # 近处石坡
    ridge = H * 0.82 + 20 * np.sin(xx[0] / W * 5) - 30 * np.exp(-((xx[0] - 50) / 50) ** 2)
    m = np.clip((yy - ridge[None, :]) / 3, 0, 1)
    paint(img, m, (0.36, 0.34, 0.3), 0.8)
    paint(img, m * np.clip(fbm(W, H, 50, 12, 2) * 2 - 0.9, 0, 1), (0.25, 0.38, 0.28), 0.6)
    # 松：主干从左下斜上，枝条横出，松针团
    trunk = [(40, H), (55, H * 0.75), (48, H * 0.55), (70, H * 0.38), (95, H * 0.22)]
    for p, q in zip(trunk[:-1], trunk[1:]):
        paint(img, m_seg(xx, yy, p, q, 7), (0.33, 0.22, 0.15))
    for (p, q) in (((52, H * 0.6), (150, H * 0.5)), ((66, H * 0.4), (170, H * 0.32)), ((60, H * 0.48), (10, H * 0.42)), ((90, H * 0.25), (150, H * 0.18))):
        paint(img, m_seg(xx, yy, p, q, 3), (0.33, 0.22, 0.15))
    rng = np.random.default_rng(4)
    for (cx, cy, r) in ((150, H * 0.48, 30), (175, H * 0.3, 26), (20, H * 0.4, 22), (150, H * 0.16, 24), (100, H * 0.2, 22), (110, H * 0.5, 24)):
        for _ in range(6):
            paint(img, m_ell(xx, yy, cx + rng.uniform(-r, r) * 0.6, cy + rng.uniform(-r, r) * 0.25, r * 0.6, r * 0.22, soft=2), (0.17, 0.3, 0.22), 0.9)
    # 两只鹤
    for (cx, cy, s, look) in ((150, H * 0.76, 1.0, -1), (195, H * 0.84, 0.85, 1)):
        paint(img, m_ell(xx, yy, cx, cy, 20 * s, 11 * s, ang=0.25 * look), (0.95, 0.94, 0.9))
        paint(img, m_ell(xx, yy, cx - look * 18 * s, cy + 2, 10 * s, 6 * s, ang=-0.3 * look), (0.1, 0.1, 0.1))
        paint(img, m_seg(xx, yy, (cx + look * 14 * s, cy - 6 * s), (cx + look * 22 * s, cy - 34 * s), 2.2 * s), (0.12, 0.12, 0.12))
        paint(img, m_ell(xx, yy, cx + look * 24 * s, cy - 36 * s, 5 * s, 4 * s), (0.95, 0.94, 0.9))
        paint(img, m_ell(xx, yy, cx + look * 24 * s, cy - 39 * s, 2.5 * s, 2.5 * s), (0.85, 0.12, 0.08))
        paint(img, m_seg(xx, yy, (cx + look * 27 * s, cy - 36 * s), (cx + look * 36 * s, cy - 34 * s), 1.2 * s), (0.4, 0.35, 0.25))
        for dx in (-4, 4):
            paint(img, m_seg(xx, yy, (cx + dx * s, cy + 8 * s), (cx + dx * s * 1.3, cy + 34 * s), 1.2), (0.12, 0.12, 0.12))
    # 题款、印章
    for k in range(9):
        paint(img, m_rect(xx, yy, 20, 20 + k * 11, 27, 27 + k * 11), (0.15, 0.13, 0.12), 0.7)
    paint(img, m_rect(xx, yy, 18, 125, 30, 137), (0.75, 0.15, 0.1))
    return _save(name, img)


def tex_screen_paint(name='r_screen_paint', W=1024, H=256):
    """屏风下部画心：青绿山水通景（四扇连成一幅）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    img = canvas(W, H, (0.84, 0.76, 0.56))
    img *= (0.94 + 0.06 * fbm(W, H, 7, 8, 3))[..., None]
    paint(img, np.clip((yy - H * 0.78) / 4, 0, 1), (0.62, 0.72, 0.7), 0.6)
    for i, (base, amp, col) in enumerate(((0.3, 60, (0.42, 0.58, 0.6)), (0.45, 55, (0.22, 0.48, 0.42)), (0.6, 45, (0.16, 0.34, 0.5)))):
        n = fbm(W, 1, 60 + i, 5, 4)[0]
        ridge = H * base + amp * (n - 0.5) * 2.4
        d = yy - ridge[None, :]
        m = np.clip(d / 3, 0, 1) * np.clip(1 - (yy - H * 0.8) / 10, 0, 1)
        paint(img, m, col, 0.95)
        paint(img, m * np.clip(d / 50, 0, 1), (0.72, 0.55, 0.32), 0.55)    # 山脚赭石
    rng = np.random.default_rng(8)
    for _ in range(6):   # 亭台
        cx, cy = rng.uniform(60, W - 60), rng.uniform(H * 0.6, H * 0.72)
        paint(img, m_rect(xx, yy, cx - 8, cy - 8, cx + 8, cy + 4), (0.72, 0.2, 0.14))
        paint(img, m_poly(xx, yy, [(cx - 14, cy - 8), (cx + 14, cy - 8), (cx, cy - 18)]), (0.25, 0.22, 0.2))
    for _ in range(40):  # 树
        cx, cy = rng.uniform(0, W), rng.uniform(H * 0.55, H * 0.78)
        paint(img, m_ell(xx, yy, cx, cy, 6, 9, soft=1.5), (0.12, 0.28, 0.18), 0.9)
    for _ in range(4):   # 帆
        cx, cy = rng.uniform(40, W - 40), rng.uniform(H * 0.82, H * 0.92)
        paint(img, m_poly(xx, yy, [(cx, cy), (cx + 14, cy), (cx + 6, cy - 16)]), (0.95, 0.92, 0.85))
    return _save(name, img)


def tex_couplet(name='r_couplet', W=128, H=512):
    """对联：左右两条（贴图左半、右半），洒金红纸，黑字用笔画色块示意。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    img = canvas(W, H, (0.62, 0.08, 0.06))
    img *= (0.9 + 0.12 * fbm(W, H, 11, 8, 2))[..., None]
    rng = np.random.default_rng(12)
    gold = np.zeros((H, W), np.float32)
    for _ in range(260):
        gold = np.maximum(gold, m_ell(xx, yy, rng.uniform(0, W), rng.uniform(0, H), rng.uniform(0.8, 2.2), rng.uniform(0.8, 2.2), soft=0.7))
    paint(img, gold, (0.88, 0.66, 0.3), 0.85)
    ink = (0.05, 0.04, 0.04)
    for half in (0, 1):
        x0 = half * 64
        for k in range(7):
            cy = 44 + k * 68
            cx = x0 + 32
            for _ in range(rng.integers(5, 8)):
                t = rng.integers(0, 4)
                ox, oy = rng.uniform(-14, 14), rng.uniform(-18, 18)
                if t == 0:   paint(img, m_seg(xx, yy, (cx + ox - 12, cy + oy), (cx + ox + 12, cy + oy - 1), 2.6), ink)
                elif t == 1: paint(img, m_seg(xx, yy, (cx + ox, cy + oy - 14), (cx + ox, cy + oy + 14), 2.6), ink)
                elif t == 2: paint(img, m_seg(xx, yy, (cx + ox + 8, cy + oy - 10), (cx + ox - 10, cy + oy + 12), 2.4), ink)
                else:        paint(img, m_seg(xx, yy, (cx + ox - 6, cy + oy - 6), (cx + ox + 10, cy + oy + 12), 2.4), ink)
            paint(img, m_seg(xx, yy, (cx - 18, cy - 22), (cx + 18, cy - 22), 2.4), ink)
    return _save(name, img)


def tex_calli(name='r_calli', W=256, H=176):
    """书案上的宣纸：右起竖写几行墨字（笔画色块），左下一方红印。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    img = canvas(W, H, (0.94, 0.92, 0.86))
    rng = np.random.default_rng(21)
    ink = (0.06, 0.05, 0.05)
    for col in range(6):
        cx = W - 30 - col * 34
        for k in range(rng.integers(3, 6)):
            cy = 22 + k * 30
            for _ in range(rng.integers(3, 6)):
                ox, oy = rng.uniform(-7, 7), rng.uniform(-8, 8)
                t = rng.integers(0, 3)
                if t == 0: p, q = (cx + ox - 7, cy + oy), (cx + ox + 7, cy + oy - 1)
                elif t == 1: p, q = (cx + ox, cy + oy - 8), (cx + ox, cy + oy + 8)
                else: p, q = (cx + ox + 5, cy + oy - 6), (cx + ox - 6, cy + oy + 7)
                paint(img, m_seg(xx, yy, p, q, 1.4), ink)
    paint(img, m_rect(xx, yy, 40, H - 40, 52, H - 28), (0.75, 0.15, 0.1))
    return _save(name, img)


def tex_fu(name='r_fu', S=256):
    """斗方「福」：红底、金线框、黑字（笔画色块）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    img = canvas(S, S, (0.66, 0.08, 0.06))
    img *= (0.92 + 0.1 * fbm(S, S, 13, 8, 2))[..., None]
    fr = m_rect(xx, yy, 12, 12, S - 12, S - 12) - m_rect(xx, yy, 18, 18, S - 18, S - 18)
    paint(img, fr, (0.86, 0.66, 0.3))
    u = S / 12.0
    ink = (0.04, 0.03, 0.03)
    def R(x0, y0, x1, y1): paint(img, m_rect(xx, yy, x0 * u, y0 * u, x1 * u, y1 * u), ink)
    def L(p, q, w=0.32): paint(img, m_seg(xx, yy, (p[0] * u, p[1] * u), (q[0] * u, q[1] * u), w * u), ink)
    # 礻
    L((2.6, 1.6), (3.2, 2.4), 0.35)
    R(1.5, 3.0, 4.2, 3.6)
    L((4.1, 3.4), (1.6, 6.4), 0.32)
    R(2.75, 4.8, 3.35, 10.6)
    L((3.4, 5.6), (4.3, 6.4), 0.3)
    # 畐
    R(5.4, 1.6, 10.6, 2.2)
    for (x0, y0, x1, y1) in ((6.5, 3.0, 9.6, 5.2), (5.8, 6.0, 10.4, 10.6)):
        R(x0, y0, x1, y0 + 0.55); R(x0, y1 - 0.55, x1, y1); R(x0, y0, x0 + 0.55, y1); R(x1 - 0.55, y0, x1, y1)
    R(5.8, 8.0, 10.4, 8.55); R(7.83, 6.0, 8.38, 10.6)
    return _save(name, img)


def tex_qinghua(name='r_qinghua', S=512):
    """青花：上到下 口沿线、蕉叶、如意云肩、缠枝牡丹主纹、莲瓣。横向四方连续（一圈三朵）。v=1 在口沿。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    img = canvas(S, S, (0.93, 0.94, 0.95))
    blue = (0.1, 0.17, 0.5)
    heap = 0.75 + 0.35 * fbm(S, S, 21, 16, 2)
    def B(m, a=1.0): paint(img, np.clip(m, 0, 1) * np.clip(heap, 0, 1), blue, a)
    def hline(y, w=2.0): B(np.clip(w - np.abs(yy - y), 0, 1))
    for y in (6, 12, 124, 130, 172, 178, 426, 432, 500):
        hline(y, 2.2)
    B(m_rect(xx, yy, 0, 0, S, 4))
    # 蕉叶
    n = 8
    for k in range(n + 1):
        cx = k * S / n
        tri = m_poly(xx, yy, [(cx - 26, 120), (cx + 26, 120), (cx, 22)])
        inner = m_poly(xx, yy, [(cx - 20, 116), (cx + 20, 116), (cx, 34)])
        B(tri - inner)
        B(inner, 0.35)
        B(m_seg(xx, yy, (cx, 116), (cx, 34), 1.2))
    # 如意云肩
    for k in range(13):
        cx = k * S / 12
        B(m_ell(xx, yy, cx, 150, 18, 16) - m_ell(xx, yy, cx, 150, 13, 11))
        B(m_ell(xx, yy, cx, 152, 7, 7), 0.8)
    # 缠枝牡丹
    vine = 300 + 70 * np.sin(TAU * xx / (S / 3))
    B(np.clip(2.6 - np.abs(yy - vine), 0, 1))
    for k in range(4):
        cx = S / 12 + k * S / 3
        cy = 300 + 70 * math.sin(TAU * cx / (S / 3))
        for dx in (-S, 0, S):
            for r, a in ((52, 0.45), (40, 1.0), (30, 0.5), (20, 1.0), (10, 0.9)):
                B(m_ell(xx, yy, cx + dx, cy, r, r * 0.8) - m_ell(xx, yy, cx + dx, cy, r - 4, r * 0.8 - 4), a)
            B(m_ell(xx, yy, cx + dx, cy, 36, 28), 0.3)
            for ang in (0.6, 2.2, 3.8, 5.2):
                lx, ly = cx + dx + 78 * math.cos(ang), cy + 50 * math.sin(ang)
                B(m_ell(xx, yy, lx, ly, 22, 9, ang=ang + 0.8), 0.85)
        cx2 = cx + S / 6
        cy2 = 300 + 70 * math.sin(TAU * cx2 / (S / 3))
        for dx in (-S, 0, S):
            B(m_ell(xx, yy, cx2 + dx, cy2, 26, 22) - m_ell(xx, yy, cx2 + dx, cy2, 22, 18))
            B(m_ell(xx, yy, cx2 + dx, cy2, 14, 12), 0.6)
    # 莲瓣
    for k in range(9):
        cx = k * S / 8
        petal = m_ell(xx, yy, cx, 470, 26, 34) * (yy > 438)
        B(petal - m_ell(xx, yy, cx, 474, 20, 28) * (yy > 444))
        B(m_ell(xx, yy, cx, 474, 20, 28) * (yy > 444), 0.3)
    img = blur(img, 1)
    return _save(name, img)


def tex_peony(name='r_peony', W=512, H=320):
    """绣绷上半幅牡丹：左边绣完（缎面色），右边只有粉笔描的稿线。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    img = canvas(W, H, (0.93, 0.9, 0.82))
    img *= (0.95 + 0.05 * np.sin(xx * 2.2) * np.sin(yy * 2.2))[..., None]
    done = np.clip((300 + 30 * np.sin(yy / 30) - xx) / 4, 0, 1)
    sketch = (0.62, 0.5, 0.52)
    def flower(cx, cy, R, col_out, col_in):
        petals = []
        for ring_i, (rr, n, off) in enumerate(((R, 7, 0.0), (R * 0.72, 6, 0.4), (R * 0.45, 5, 0.1))):
            for k in range(n):
                a = TAU * k / n + off
                petals.append((cx + rr * 0.55 * math.cos(a), cy + rr * 0.45 * math.sin(a), rr * 0.55, rr * 0.4, a, ring_i))
        for (px, py, rx, ry, a, ri) in petals:
            m = m_ell(xx, yy, px, py, rx, ry, ang=a)
            t = ri / 2
            col = tuple(col_out[i] * (1 - t) + col_in[i] * t for i in range(3))
            paint(img, m * done, col)
            shade = np.clip(1 - np.sqrt(((xx - px) / rx) ** 2 + ((yy - py) / ry) ** 2), 0, 1)
            paint(img, m * done * (1 - shade), tuple(c * 0.7 for c in col), 0.6)
            edge = m - m_ell(xx, yy, px, py, rx - 2, ry - 2, ang=a)
            paint(img, np.clip(edge, 0, 1), sketch if True else col, 0.9)
        paint(img, m_ell(xx, yy, cx, cy, R * 0.15, R * 0.12) * done, (0.95, 0.8, 0.3))
    for (p, q) in (((250, H), (230, 190)), ((230, 190), (160, 150)), ((236, 210), (340, 170)), ((240, 240), (120, 270))):
        paint(img, m_seg(xx, yy, p, q, 3) * done, (0.32, 0.4, 0.2))
        paint(img, m_seg(xx, yy, p, q, 3.5) - m_seg(xx, yy, p, q, 2.5), sketch, 0.7)
    for (cx, cy, a) in ((120, 260, 0.4), (180, 230, -0.6), (300, 210, 0.5), (360, 250, -0.3), (90, 200, 0.9), (280, 260, -1.0)):
        m = m_ell(xx, yy, cx, cy, 34, 14, ang=a)
        paint(img, m * done, (0.3, 0.48, 0.26))
        paint(img, m * done * np.clip((yy - cy) / 14, 0, 1), (0.2, 0.34, 0.18), 0.6)
        paint(img, np.clip(m - m_ell(xx, yy, cx, cy, 32, 12, ang=a), 0, 1), sketch, 0.8)
    flower(180, 130, 110, (0.82, 0.3, 0.42), (0.95, 0.65, 0.7))
    flower(360, 110, 70, (0.78, 0.22, 0.32), (0.95, 0.6, 0.66))
    return _save(name, img)


def tex_floral(name='r_floral', S=256):
    """小花被面：枣红缎底，白粉黄小团花（四方连续）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    img = canvas(S, S, (0.6, 0.1, 0.14))
    img *= (0.88 + 0.14 * fbm(S, S, 17, 4, 3))[..., None]
    def tor(cx, cy):
        dx = (xx - cx + S / 2) % S - S / 2; dy = (yy - cy + S / 2) % S - S / 2
        return dx, dy
    cols = [(0.95, 0.78, 0.8), (0.97, 0.92, 0.8), (0.95, 0.8, 0.3)]
    for j in range(4):
        for i in range(4):
            cx, cy = i * 64 + (32 if j % 2 else 0) + 16, j * 64 + 20
            dx, dy = tor(cx, cy)
            col = cols[(i + j) % 3]
            for k in range(5):
                a = TAU * k / 5 + j
                paint(img, m_ell(dx, dy, 11 * math.cos(a), 11 * math.sin(a), 9, 6, ang=a, soft=1.2), col)
            paint(img, m_ell(dx, dy, 0, 0, 5, 5), (0.9, 0.6, 0.15))
            for a in (0.8, 3.6):
                paint(img, m_ell(dx, dy, 24 * math.cos(a), 24 * math.sin(a), 10, 4, ang=a + 0.4), (0.3, 0.5, 0.28))
    return _save(name, img)


def tex_go(name='r_go', S=256):
    """围棋盘：浅木底 19 路墨线。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    wood = load_arr(os.path.join(SRC_TEX, 'm_oak_board.jpg'), S)
    g = wood.mean(axis=2, keepdims=True)
    img = (0.55 + 0.6 * (g - g.mean())) * np.array((1.32, 1.08, 0.72), np.float32)   # 榧木色：浅黄，不要发橙
    m0, m1 = 14, S - 14
    for k in range(19):
        p = m0 + (m1 - m0) * k / 18
        paint(img, np.clip(1.0 - np.abs(xx - p), 0, 1) * (yy >= m0 - 1) * (yy <= m1 + 1), (0.1, 0.08, 0.06), 0.9)
        paint(img, np.clip(1.0 - np.abs(yy - p), 0, 1) * (xx >= m0 - 1) * (xx <= m1 + 1), (0.1, 0.08, 0.06), 0.9)
    for i in (3, 9, 15):
        for j in (3, 9, 15):
            paint(img, m_ell(xx, yy, m0 + (m1 - m0) * i / 18, m0 + (m1 - m0) * j / 18, 2.5, 2.5, soft=0.6), (0.1, 0.08, 0.06))
    return _save(name, img)


def tex_robe(name='r_robe', S=256):
    """绣花长衫：湖蓝缎底，金线团花，四边石青镶边（u 两头是袖口，v 两头是下摆）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    img = canvas(S, S, (0.16, 0.36, 0.5))
    img *= (0.85 + 0.2 * fbm(S, S, 23, 4, 3))[..., None]
    gold = (0.85, 0.66, 0.3)
    for j in range(4):
        for i in range(3):
            cx, cy = 42 + i * 86 + (43 if j % 2 else 0), 34 + j * 64
            for dx in (-S, 0, S):
                paint(img, m_ell(xx, yy, cx + dx, cy, 18, 18) - m_ell(xx, yy, cx + dx, cy, 15, 15), gold)
                for k in range(6):
                    a = TAU * k / 6
                    paint(img, m_ell(xx, yy, cx + dx + 8 * math.cos(a), cy + 8 * math.sin(a), 5, 3, ang=a), (0.9, 0.75, 0.45))
                paint(img, m_ell(xx, yy, cx + dx, cy, 3.5, 3.5), (0.85, 0.3, 0.25))
    band = (0.07, 0.09, 0.14)
    for (x0, y0, x1, y1) in ((0, 0, S, 16), (0, S - 16, S, S), (0, 0, 12, S), (S - 12, 0, S, S)):
        paint(img, m_rect(xx, yy, x0, y0, x1, y1), band)
    for y in (18, S - 18):
        paint(img, np.clip(1.6 - np.abs(yy - y), 0, 1) * (xx > 12) * (xx < S - 12), gold)
    for x in (14, S - 14):
        paint(img, np.clip(1.6 - np.abs(xx - x), 0, 1), gold)
    return _save(name, img)


def tex_lantern_silk(name='r_lantern_silk', W=128, H=192):
    """宫灯灯片：米黄绢，红边，中间一枝红花绿叶。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    img = canvas(W, H, (0.93, 0.8, 0.55))
    img *= (0.95 + 0.05 * fbm(W, H, 31, 8, 2))[..., None]
    fr = 1 - m_rect(xx, yy, 8, 8, W - 8, H - 8)
    paint(img, fr, (0.68, 0.12, 0.08))
    paint(img, m_rect(xx, yy, 12, 12, W - 12, H - 12) - m_rect(xx, yy, 14, 14, W - 14, H - 14), (0.78, 0.58, 0.25))
    paint(img, m_seg(xx, yy, (50, 150), (70, 90), 2), (0.3, 0.38, 0.2))
    paint(img, m_seg(xx, yy, (62, 110), (88, 80), 1.6), (0.3, 0.38, 0.2))
    for (cx, cy, a) in ((44, 120, 0.6), (78, 118, -0.5), (90, 96, 0.4)):
        paint(img, m_ell(xx, yy, cx, cy, 12, 5, ang=a), (0.3, 0.5, 0.28))
    for (cx, cy, r) in ((68, 82, 16), (92, 72, 10)):
        for k in range(6):
            a = TAU * k / 6
            paint(img, m_ell(xx, yy, cx + r * 0.5 * math.cos(a), cy + r * 0.5 * math.sin(a), r * 0.5, r * 0.36, ang=a), (0.82, 0.2, 0.2))
        paint(img, m_ell(xx, yy, cx, cy, r * 0.25, r * 0.25), (0.95, 0.8, 0.3))
    return _save(name, img)


def tex_caihua(name='r_caihua', W=256, H=128):
    """柱头彩绘：旋子彩画的简化色带。v=1 在上。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    img = canvas(W, H, (0.15, 0.25, 0.5))
    gold = (0.85, 0.65, 0.28)
    paint(img, m_rect(xx, yy, 0, 0, W, 8), gold)
    paint(img, m_rect(xx, yy, 0, 8, W, 36), (0.14, 0.42, 0.38))
    paint(img, m_rect(xx, yy, 0, 36, W, 40), gold)
    paint(img, m_rect(xx, yy, 0, 88, W, 92), gold)
    paint(img, m_rect(xx, yy, 0, 92, W, 118), (0.14, 0.42, 0.38))
    paint(img, m_rect(xx, yy, 0, 118, W, H), (0.55, 0.1, 0.07))
    for k in range(5):
        cx = k * W / 4
        for dx in (-W, 0, W):
            for r, col in ((24, (0.92, 0.92, 0.88)), (20, (0.14, 0.42, 0.38)), (13, (0.92, 0.92, 0.88)), (9, (0.15, 0.25, 0.5)), (4, gold)):
                paint(img, m_ell(xx, yy, cx + dx, 64, r, r), col)
            for j in range(8):
                a = TAU * j / 8
                paint(img, m_ell(xx, yy, cx + dx + 17 * math.cos(a), 64 + 17 * math.sin(a), 4, 2.5, ang=a), (0.15, 0.25, 0.5))
        for dx in (-W, 0, W):
            paint(img, m_poly(xx, yy, [(cx + W / 8 + dx, 44), (cx + W / 8 + 14 + dx, 64), (cx + W / 8 + dx, 84), (cx + W / 8 - 14 + dx, 64)]), gold)
    for y in (22, 105):
        for k in range(16):
            paint(img, m_ell(xx, yy, k * 16 + 8, y, 5, 5), (0.92, 0.92, 0.88), 0.9)
    return _save(name, img)


# ============================================================================ 材质
def R(key):
    defs = {
        'carve': lambda: material('carve', tex_carve(), rough=0.42),
        'carve_panel': lambda: material('carve_panel', tex_carve_panel(), rough=0.42),
        'hongmu': lambda: material('hongmu', derived('r_hongmu', 'g_rosewood', tint=(1.12, 0.78, 0.62), gain=1.05), rough=0.4, tile=0.8),
        'marble_ink': lambda: material('marble_ink', tex_marble_ink(), rough=0.2),
        'marble': lambda: material('marble', derived('r_marble', 'g_white_marble', tint=(0.97, 0.96, 0.94)), rough=0.3, tile=0.6),
        'hanbaiyu': lambda: material('hanbaiyu', derived('r_hanbaiyu', 'g_white_marble', tint=(0.93, 0.91, 0.87), sat=0.6), rough=0.7, tile=0.9),
        'brass': lambda: material('brass', color=srgb('#B48C3C'), rough=0.38, metal=0.65),
        'mirror': lambda: material('mirror', color=srgb('#C9B27C'), rough=0.12, metal=0.9),
        'redsilk': lambda: material('redsilk', derived('r_redsilk', 'm_linen', tint=(0.66, 0.1, 0.08), gain=0.9, size=256), rough=0.6, tile=0.5),
        'goldsilk': lambda: material('goldsilk', derived('r_goldsilk', 'g_red_brocade', sat=0.0, tint=(1.15, 0.86, 0.45), gain=1.25, size=256), rough=0.6, tile=0.4),
        'creamsilk': lambda: material('creamsilk', derived('r_creamsilk', 'm_linen', tint=(1.04, 0.98, 0.86), size=256), rough=0.75, tile=0.5),
        'mount': lambda: material('mount', derived('r_mount', 'm_linen', tint=(0.84, 0.86, 0.8), size=256), rough=0.85, tile=0.5),
        'mount_dk': lambda: material('mount_dk', derived('r_mount_dk', 'm_linen', tint=(0.42, 0.48, 0.46), size=256), rough=0.85, tile=0.5),
        'pine_crane': lambda: material('pine_crane', tex_pine_crane(), rough=0.85),
        'screen_paint': lambda: material('screen_paint', tex_screen_paint(), rough=0.8),
        'couplet': lambda: material('couplet', tex_couplet(), rough=0.85),
        'fu': lambda: material('fu', tex_fu(), rough=0.8),
        'qinghua': lambda: material('qinghua', tex_qinghua(), rough=0.15),
        'peony': lambda: material('peony', tex_peony(), rough=0.7),
        'floral': lambda: material('floral', tex_floral(), rough=0.6, tile=0.35),
        'go': lambda: material('go', tex_go(), rough=0.45),
        'robe': lambda: material('robe', tex_robe(), rough=0.55),
        'lsilk': lambda: _alpha(material('lsilk', tex_lantern_silk(), rough=0.7), 0.78),
        'caihua': lambda: material('caihua', tex_caihua(), rough=0.6),
        'redlac': lambda: material('redlac', derived('r_redlac', 'm_oak_board', tint=(0.66, 0.14, 0.1), sat=0.25, gain=0.85), rough=0.38, tile=1.2),
        'blacklac': lambda: material('blacklac', color=srgb('#17110E'), rough=0.3),
        'jade': lambda: material('jade', color=srgb('#A9C29A'), rough=0.2),
        'jade_wh': lambda: material('jade_wh', color=srgb('#E4E1CF'), rough=0.22),
        'celadon': lambda: material('celadon', color=srgb('#9FB8A2'), rough=0.18),
        'coral': lambda: material('coral', color=srgb('#C2402E'), rough=0.4),
        'indigo_cl': lambda: material('indigo_cl', derived('r_indigo_cl', 'm_linen', tint=(0.24, 0.3, 0.45), gain=0.85, size=256), rough=0.85, tile=0.25),
        'book_y': lambda: material('book_y', derived('r_book_y', 'm_linen', tint=(0.85, 0.68, 0.36), size=256), rough=0.85, tile=0.25),
        'pages': lambda: material('pages', color=srgb('#E3D8BC'), rough=0.9),
        'calli': lambda: material('calli', tex_calli(), rough=0.9),
        'paper': lambda: material('paper', color=srgb('#F0EADA'), rough=0.9),
        'ink': lambda: material('ink', color=srgb('#141414'), rough=0.3),
        'inkstone': lambda: material('inkstone', derived('r_inkstone', 'm_granite', tint=(0.3, 0.3, 0.32), gain=0.7, sat=0.2), rough=0.55, tile=0.3),
        'bamboo_y': lambda: material('bamboo_y', color=srgb('#C7A66A'), rough=0.5),
        'water_t': lambda: _alpha(material('water_t', color=srgb('#3E7A72'), rough=0.05), 0.55),
        'goldfish': lambda: material('goldfish', color=srgb('#E2541E'), rough=0.4),
        'duckweed': lambda: material('duckweed', color=srgb('#6E9A36'), rough=0.6),
        'lily': lambda: material('lily', color=srgb('#4A7A34'), rough=0.5),
        'taihu': lambda: material('taihu', derived('r_taihu3', 'm_concrete', tint=(0.82, 0.84, 0.88), lift=0.0, gain=0.78, sat=0.2), rough=0.92, tile=0.7),
        'grass': lambda: material('grass_b', color=srgb('#5D7E36'), rough=0.8),
        'moss': lambda: material('moss', color=srgb('#4A5632'), rough=0.9),
        'pine': lambda: material('pine', color=srgb('#25402A'), rough=0.85),
        'pine_bark': lambda: material('pine_bark', derived('r_pine_bark', 'm_walnut_board', tint=(0.62, 0.5, 0.42), sat=0.6), rough=0.9, tile=0.15),
        'zisha': lambda: material('zisha', color=srgb('#6E3B2A'), rough=0.7),
        'stone_lt': lambda: material('stone_lt', derived('r_stone_lt2', 'm_granite', tint=(1.0, 0.98, 0.95), lift=0.32, gain=0.55, sat=0.5), rough=0.8, tile=0.6),
        'gobang_b': lambda: material('go_black', color=srgb('#1A1A1C'), rough=0.25),
        'gobang_w': lambda: material('go_white', color=srgb('#ECE8DD'), rough=0.25),
        'floral_q': lambda: material('floral_q', tex_floral(), rough=0.6, tile=0.35),
        'tile_roof': lambda: material('tile_roof', derived('r_roof', 'g_roof_tile', tint=(0.72, 0.74, 0.78), sat=0.2, gain=0.85), rough=0.85, tile=1.0),
        'tile_gray': lambda: material('tile_gray', color=srgb('#55585C'), rough=0.8),
        'brick_gray': lambda: material('brick_gray', derived('r_brick_gray', 'm_brick', tint=(0.62, 0.66, 0.7), sat=0.15, gain=1.0), rough=0.9, tile=0.7),
        'tassel': lambda: material('tassel', color=srgb('#B21E16'), rough=0.7),
        'enamel': lambda: material('enamel', color=srgb('#EFE9DA'), rough=0.2),
        'cushion': lambda: material('cushion', derived('t_brocade', 'g_red_brocade'), rough=0.7, tile=0.35),
        'brocade_s': lambda: material('brocade_s', derived('r_brocade_s', 'g_red_brocade', size=256), rough=0.75, tile=0.5),
        'tea': lambda: material('tea', color=srgb('#7A5A20'), rough=0.05),
        'thread': lambda: None,
    }
    return defs[key]()


def flat_col(name, hexc, rough=0.6):
    return material(name, color=srgb(hexc), rough=rough)


# ============================================================================ 小工具
def fit_uv(o, plane='XZ', u=(0, 1), v=(0, 1), rect=None):
    """平面投影 UV：rect=(a0,b0,a1,b1) 映射到 u、v 区间（默认用物体包围盒）。"""
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me)
    lay = bm.loops.layers.uv.verify()
    a, b = {'XZ': (0, 2), 'XY': (0, 1), 'YZ': (1, 2)}[plane]
    if rect is None:
        cs = [vv.co for vv in bm.verts]
        rect = (min(c[a] for c in cs), min(c[b] for c in cs), max(c[a] for c in cs), max(c[b] for c in cs))
    a0, b0, a1, b1 = rect
    for f in bm.faces:
        for l in f.loops:
            c = l.vert.co
            s = (c[a] - a0) / (a1 - a0 + 1e-9); t = (c[b] - b0) / (b1 - b0 + 1e-9)
            l[lay].uv = (u[0] + s * (u[1] - u[0]), v[0] + t * (v[1] - v[0]))
    bm.to_mesh(me); bm.free()
    o['uv'] = 'own'
    return o


def quad(name, w, h, at, mat, plane='XZ', uvr=(0, 0, 1, 1)):
    """单面贴图片：plane='XZ' 时立在 y=at.y，x 居中，z 从 at.z 往上 h；'XY' 时平放在 z=at.z，以 at 为中心。"""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.verify()
    x, y, z = at
    if plane == 'XZ':
        pts = ((x - w / 2, y, z), (x + w / 2, y, z), (x + w / 2, y, z + h), (x - w / 2, y, z + h))
    else:
        pts = ((x - w / 2, y - h / 2, z), (x + w / 2, y - h / 2, z), (x + w / 2, y + h / 2, z), (x - w / 2, y + h / 2, z))
    f = bm.faces.new([bm.verts.new(p) for p in pts])
    u0, v0, u1, v1 = uvr
    for l, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))): l[lay].uv = uv
    return qj_lib._obj(name, bm, mat, uv='own')


def prof_len(prof):
    return sum(math.dist(prof[i], prof[i + 1]) for i in range(len(prof) - 1))


def carve_apron(name, L, z_top, z_end, z_mid, y, th=0.02, drop=0.035, n=28, rot=0.0, plane='XZ', mat=None, tile_h=None):
    """雕花牙板：上边平直，下边两头是牙头、中间壸门弧，正面贴卷草纹。在 XZ 平面里建，再绕 Z 转 rot。"""
    pts = [(-L / 2, z_top), (L / 2, z_top)]
    for i in range(n + 1):
        x = L / 2 - L * i / n
        e = L / 2 - abs(x)
        z = z_mid + (z_end - z_mid) * math.exp(-(e / (0.06 + 0.02 * L)) ** 2) - drop * math.exp(-(x / 0.07) ** 2)
        pts.append((x, z))
    clean = []
    for p in pts:
        if not clean or math.dist(p, clean[-1]) > 1e-4: clean.append(p)
    o = prism(name, clean, th, mat or R('carve'), at=(0, y, 0), bevel=0.002, seg=1)
    hh = z_top - min(p[1] for p in clean)
    fit_uv(o, 'XZ', u=(0, L / ((tile_h or hh) * 4)), v=(0, 1))
    if rot: o.data.transform(Matrix.Rotation(rot, 4, 'Z'))
    return o


def blob(name, r, at, mat, sub=2, scale=(1, 1, 1), amp=0.15, seed=0, freq=3.0, amp2=0.0, freq2=7.0):
    """变形球：icosphere 加低频起伏（amp2>0 时再叠一层高频皱褶）。"""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    rng = random.Random(seed)
    waves = [(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized() * freq * rng.uniform(0.7, 1.6), rng.random() * TAU, rng.uniform(0.5, 1)) for _ in range(5)]
    waves2 = [(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized() * freq2 * rng.uniform(0.7, 1.4), rng.random() * TAU, rng.uniform(0.5, 1)) for _ in range(6)]
    for v in bm.verts:
        k = sum(a * math.sin(d.dot(v.co) / r + ph) for d, ph, a in waves) / 3
        k += amp2 / max(amp, 1e-6) * sum(a * abs(math.sin(d.dot(v.co) / r + ph)) - 0.5 * a for d, ph, a in waves2) / 3
        v.co = v.co * (1 + amp * k)
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
    place(bm, at)
    return qj_lib._obj(name, bm, mat)


def blade(name, base, d, L, w, mat, th=0.002):
    return BP.leaf(name, base, d, L, w, mat, roll=random.random() * TAU, th=th)


def tuft(prefix, at, n=7, L=0.12, mat=None, spread=0.5):
    mat = mat or R('grass')
    for k in range(n):
        a = TAU * k / n + random.random()
        d = (math.cos(a) * spread * random.uniform(0.5, 1), math.sin(a) * spread * random.uniform(0.5, 1), 1)
        blade(f'{prefix}{k}', at, d, L * random.uniform(0.6, 1.1), 0.014, mat)


def vase(name, at, h, r, mat=None, kind='meiping', seg=24):
    """瓷瓶：梅瓶 / 玉壶春 / 葫芦 / 罐。青花贴图 v 0→1 从底到口。"""
    if kind == 'meiping':
        p = [(0.0, 0.0), (0.62, 0.0), (0.66, 0.02), (0.58, 0.25), (0.72, 0.55), (0.98, 0.78), (0.9, 0.86), (0.45, 0.92), (0.3, 0.94), (0.32, 1.0), (0.24, 1.0), (0.22, 0.95)]
    elif kind == 'yuhuchun':
        p = [(0.0, 0.0), (0.55, 0.0), (0.6, 0.04), (0.92, 0.2), (1.0, 0.33), (0.85, 0.5), (0.4, 0.68), (0.32, 0.8), (0.42, 0.95), (0.55, 1.0), (0.5, 1.0), (0.36, 0.94)]
    elif kind == 'gourd':
        p = [(0.0, 0.0), (0.6, 0.0), (0.92, 0.12), (1.0, 0.28), (0.86, 0.45), (0.42, 0.56), (0.62, 0.68), (0.66, 0.8), (0.4, 0.92), (0.22, 0.97), (0.22, 1.0), (0.16, 1.0), (0.15, 0.95)]
    elif kind == 'jar':
        p = [(0.0, 0.0), (0.7, 0.0), (0.74, 0.03), (0.95, 0.35), (1.0, 0.55), (0.88, 0.8), (0.6, 0.92), (0.58, 1.0), (0.5, 1.0), (0.5, 0.95)]
    else:   # 觚 / 直颈瓶
        p = [(0.0, 0.0), (0.7, 0.0), (0.74, 0.05), (1.0, 0.28), (0.85, 0.42), (0.36, 0.52), (0.32, 0.82), (0.5, 1.0), (0.44, 1.0), (0.28, 0.85)]
    prof = [(x * r, z * h) for x, z in p]
    mat = mat or R('qinghua')
    return lathe(name, prof, mat, seg=seg, at=at, tile=prof_len(prof))


def drawer_front(prefix, w, h, at, wood, brass, pull='ring'):
    """抽屉脸：一块板 + 铜面页 + 拉手。at=(cx, 前脸 y, z 底)。"""
    x, y, z = at
    box(f'{prefix}_face', (w, 0.012, h), (x, y - 0.006, z), wood, bevel=0.003, seg=1, grain=0)
    box(f'{prefix}_plate', (min(0.05, w * 0.4), 0.003, min(0.035, h * 0.6)), (x, y - 0.013, z + h / 2 - min(0.035, h * 0.6) / 2), brass, bevel=0.001, seg=1)
    if pull == 'ring':
        ring(f'{prefix}_pull', 0.008, 0.011, 0.003, brass, seg=10, at=(x, y - 0.016, z + h / 2 - 0.012), axis='Y')
    else:
        cyl(f'{prefix}_pull', 0.006, 0.012, (x, y - 0.012, z + h / 2), brass, seg=8, axis='Y')


def finish_export(model_id):
    export(model_id)


# ============================================================================ 1 架子床
def canopy_bed():
    M = std_mats()
    rw, brass, rs = M['rosewood'], R('brass'), R('redsilk')
    W, D, H = 2.1, 1.5, 2.3
    fx, fy, by = W / 2, -D / 2, D / 2
    # 床座：四条腿、束腰、雕花牙板、大边
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'bed_leg{sx}{sy}', (0.09, 0.09, 0.36), (sx * (fx - 0.045), sy * (by - 0.045), 0), rw, bevel=0.01, grain=2)
            box(f'bed_hoof{sx}{sy}', (0.1, 0.1, 0.03), (sx * (fx - 0.05), sy * (by - 0.05), 0), rw, bevel=0.01, grain=2)
    box('bed_waist', (W - 0.05, D - 0.05, 0.05), (0, 0, 0.36), M['lacquer'], bevel=0.005, grain=0)
    box('bed_frame', (W, D, 0.09), (0, 0, 0.41), rw, bevel=0.012, seg=2, grain=0)
    carve_apron('bed_apron_f', W - 0.18, 0.36, 0.2, 0.3, fy + 0.03, th=0.022)
    carve_apron('bed_apron_b', W - 0.18, 0.36, 0.2, 0.3, by - 0.03, th=0.022)
    for sx in (-1, 1):
        carve_apron(f'bed_apron_s{sx}', D - 0.18, 0.36, 0.2, 0.3, 0, th=0.022, rot=math.pi / 2).data.transform(Matrix.Translation((sx * (fx - 0.03), 0, 0)))
    # 褥子（床面 0.55）、枕头、叠好的锦被
    box('bed_mattress', (W - 0.1, D - 0.1, 0.05), (0, 0, 0.5), R('creamsilk'), bevel=0.02, seg=2, grain=0)
    for k, y in enumerate((-0.26, 0.2)):
        box(f'bed_pillow{k}', (0.2, 0.4, 0.11), (-fx + 0.22, y, 0.545), R('goldsilk'), bevel=0.045, seg=2, grain=1)
        for sy in (-1, 1):
            box(f'bed_pillow_end{k}{sy}', (0.16, 0.006, 0.07), (-fx + 0.22, y + sy * 0.2, 0.565), R('brocade_s'), bevel=0.003, seg=1)
    box('bed_quilt0', (0.42, 1.22, 0.14), (fx - 0.33, 0.02, 0.545), R('brocade_s'), bevel=0.05, seg=2, grain=1)
    box('bed_quilt1', (0.38, 1.16, 0.08), (fx - 0.33, 0.03, 0.68), R('goldsilk'), bevel=0.035, seg=2, grain=1)
    # 六柱 + 顶架
    pz0, pz1 = 0.5, 2.2
    posts = [(sx * (fx - 0.035), sy * (by - 0.035)) for sx in (-1, 1) for sy in (-1, 1)] + [(sx * 0.55, fy + 0.035) for sx in (-1, 1)]
    for k, (x, y) in enumerate(posts):
        box(f'bed_post{k}', (0.055, 0.055, pz1 - pz0), (x, y, pz0), rw, bevel=0.008, grain=2)
    for sy in (-1, 1):
        box(f'bed_beam_x{sy}', (W, 0.07, 0.06), (0, sy * (by - 0.035), pz1), rw, bevel=0.008, grain=0)
    for sx in (-1, 1):
        box(f'bed_beam_y{sx}', (0.07, D, 0.06), (sx * (fx - 0.035), 0, pz1), rw, bevel=0.008, grain=1)
    for sy in (-1, 1):   # 顶上压一圈线脚（空心框，不是整块板）
        box(f'bed_cornice_x{sy}', (W + 0.04, 0.09, 0.04), (0, sy * (by - 0.025), pz1 + 0.06), rw, bevel=0.01, grain=0)
    for sx in (-1, 1):
        box(f'bed_cornice_y{sx}', (0.09, D - 0.14, 0.04), (sx * (fx - 0.025), 0, pz1 + 0.06), rw, bevel=0.01, grain=1)
    quad('bed_roofcloth', W - 0.1, D - 0.1, (0, 0, pz1 + 0.005), rs, plane='XY')
    # 楣板（挂檐）：前、两侧，雕花
    for k, (L, y, rot, tx) in enumerate(((W - 0.07, fy + 0.02, 0, 0), (D - 0.07, 0, math.pi / 2, -(fx - 0.02)), (D - 0.07, 0, math.pi / 2, fx - 0.02))):
        o = carve_apron(f'bed_valance{k}', L, pz1, 2.02, 2.08, 0.0 if rot else y, th=0.02, drop=0.03, rot=rot)
        if rot: o.data.transform(Matrix.Translation((tx, 0, 0)))
    # 围子：棂格（上横、下横、中腰、竖棂错落）
    def railing(prefix, p0, p1, z0=0.5, z1=0.86, step=0.11):
        p0, p1 = Vector(p0), Vector(p1)
        L = (p1 - p0).length; d = (p1 - p0).normalized()
        for z, t in ((z1 - 0.03, 0.03), (z0 + 0.17, 0.02)):
            o = box(f'{prefix}_rail{z:.2f}', (L, 0.028, t), ((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, z), rw, bevel=0.004, seg=1, grain=0)
            if abs(d.y) > 0.5: o.data.transform(Matrix.Translation(((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation((-(p0.x + p1.x) / 2, -(p0.y + p1.y) / 2, 0)))
        n = max(2, int(L / step))
        for i in range(1, n):
            q = p0 + d * (L * i / n)
            for (za, zb, on) in ((z0 + 0.05, z0 + 0.17, i % 2 == 0), (z0 + 0.19, z1 - 0.03, True)):
                if not on: continue
                box(f'{prefix}_bal{i}_{za:.2f}', (0.016, 0.016, zb - za), (q.x, q.y, za), rw, bevel=0, grain=2)
            if i % 2 == 1:   # 下层横向短棂，错落
                q2 = p0 + d * (L * (i + 1) / n)
                o = box(f'{prefix}_short{i}', ((q2 - q).length, 0.014, 0.014), ((q.x + q2.x) / 2, (q.y + q2.y) / 2, z0 + 0.1), rw, bevel=0, grain=0)
                if abs(d.y) > 0.5: o.data.transform(Matrix.Translation(((q.x + q2.x) / 2, (q.y + q2.y) / 2, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation((-(q.x + q2.x) / 2, -(q.y + q2.y) / 2, 0)))
    railing('bed_rb', (-fx + 0.06, by - 0.035), (fx - 0.06, by - 0.035))
    for sx in (-1, 1):
        railing(f'bed_rs{sx}', (sx * (fx - 0.035), fy + 0.06), (sx * (fx - 0.035), by - 0.06))
        railing(f'bed_rf{sx}', (sx * (fx - 0.06), fy + 0.035), (sx * 0.58, fy + 0.035))
    # 帐子：后帐一整幅贴在后柱外；前帐两幅半挽，用金钩挂在角柱上；侧面只有短帐檐
    def back_fn(u, v):
        return (-fx + 0.06 + (W - 0.12) * u, by + 0.0 + 0.018 * math.sin(u * math.pi * 16), pz1 - v * (pz1 - 0.52))
    surf('bed_curtain_b', back_fn, 32, 4, rs, uvs=(W / 0.5, 3.2))
    zt, zk, zb = pz1 - 0.01, 1.28, 0.6
    for s in (-1, 1):
        xo = s * (fx - 0.07)
        def fn(u, v, s=s, xo=xo):
            z = zt - v * (zt - zb)
            if z >= zk:
                t = ((zt - z) / (zt - zk)) ** 0.85; w = 0.5 * (1 - t) + 0.07 * t
            else:
                t = ((zk - z) / (zk - zb)) ** 0.7; w = 0.07 + 0.2 * t
            fold = 0.022 * math.sin(u * math.pi * 7 + v * 1.5) * (w / 0.5 + 0.25)
            return (xo - s * w * u, fy + 0.075 + fold + 0.03 * u * (1 - abs(z - zk) / 1.0), z)
        surf(f'bed_curtain_f{s}', fn, 9, 16, rs, uvs=(1.0, 3.0))
        ring(f'bed_hook{s}', 0.03, 0.042, 0.035, M['gold'], seg=12, at=(xo - s * 0.035, fy + 0.08, zk))
        rod(f'bed_tassel_cord{s}', (xo - s * 0.035, fy + 0.06, zk - 0.02), (xo - s * 0.035, fy + 0.06, zk - 0.12), 0.004, R('tassel'), seg=4)
        lathe(f'bed_tassel{s}', [(0.0, 0.0), (0.012, 0.0), (0.024, -0.12), (0.0, -0.125)], R('tassel'), seg=8, at=(xo - s * 0.035, fy + 0.06, zk - 0.12))
    # 帐檐：一圈红缎短帘，下沿齿边
    for k, (p0, p1) in enumerate((((-fx + 0.04, fy + 0.06), (fx - 0.04, fy + 0.06)), ((-fx + 0.06, fy + 0.06), (-fx + 0.06, by - 0.06)), ((fx - 0.06, fy + 0.06), (fx - 0.06, by - 0.06)))):
        def vfn(u, v, p0=p0, p1=p1):
            x = p0[0] + (p1[0] - p0[0]) * u; y = p0[1] + (p1[1] - p0[1]) * u
            return (x, y, pz1 - v * (0.2 + 0.02 * math.sin(u * 40)))
        surf(f'bed_valance_cloth{k}', vfn, 24, 1, rs, uvs=(4, 0.4))
    export('qj_canopy_bed')


# ============================================================================ 2 太师椅
def taishi_chair():
    M = std_mats()
    rw = M['rosewood']
    W, D = 0.62, 0.5
    S = 0.465
    lx, ly = W / 2 - 0.03, D / 2 - 0.03
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'tc_leg{sx}{sy}', (0.048, 0.048, 0.39), (sx * lx, sy * ly, 0), rw, bevel=0.006, grain=2)
            box(f'tc_hoof{sx}{sy}', (0.056, 0.056, 0.025), (sx * lx + sx * 0.003, sy * ly + sy * 0.003, 0), rw, bevel=0.006)
    box('tc_waist', (W - 0.04, D - 0.04, 0.03), (0, 0, 0.39), M['lacquer'], bevel=0.004, grain=0)
    box('tc_seat', (W, D, 0.045), (0, 0, 0.42), rw, bevel=0.008, seg=2, grain=0)
    carve_apron('tc_apron_f', W - 0.1, 0.39, 0.3, 0.35, -D / 2 + 0.03, th=0.018, drop=0.02)
    carve_apron('tc_apron_b', W - 0.1, 0.39, 0.3, 0.35, D / 2 - 0.03, th=0.018, drop=0.02)
    for sx in (-1, 1):
        carve_apron(f'tc_apron_s{sx}', D - 0.1, 0.39, 0.31, 0.35, 0, th=0.018, drop=0.015, rot=math.pi / 2).data.transform(Matrix.Translation((sx * (lx), 0, 0)))
        box(f'tc_stretch_s{sx}', (0.022, D - 0.06, 0.022), (sx * lx, 0, 0.1), rw, bevel=0.004, grain=1)
    box('tc_footrest', (W - 0.06, 0.05, 0.028), (0, -ly, 0.06), rw, bevel=0.005, grain=0)
    box('tc_stretch_b', (W - 0.06, 0.022, 0.022), (0, ly, 0.1), rw, bevel=0.004, grain=0)
    box('tc_cushion', (W - 0.1, D - 0.08, 0.018), (0, -0.005, S), R('cushion'), bevel=0.008, seg=2, grain=0)
    # 靠背：屏风式，中间嵌大理石圆屏，上边雕花绦环板，顶上卷书搭脑
    bz0, bz1, byy = S, 0.97, D / 2 - 0.03
    for sx in (-1, 1):
        box(f'tc_bpost{sx}', (0.045, 0.045, bz1 - bz0), (sx * lx, byy, bz0), rw, bevel=0.006, grain=2)
    box('tc_back', (2 * lx - 0.04, 0.022, bz1 - bz0 - 0.02), (0, byy, bz0), rw, bevel=0.004, grain=2)
    o = box('tc_back_top', (0.34, 0.006, 0.09), (0, byy - 0.013, 0.86), R('carve_panel'), bevel=0.0)
    fit_uv(o, 'XZ', u=(0, 1), v=(0.15, 0.85))
    ring('tc_disc_frame', 0.112, 0.13, 0.03, rw, seg=32, at=(0, byy - 0.01, 0.68), axis='Y')
    d = cyl('tc_disc', 0.112, 0.012, (0, byy - 0.012, 0.68), R('marble_ink'), seg=32, axis='Y')
    fit_uv(d, 'XZ')
    for z in (0.53, 0.82):
        box(f'tc_back_rail{z}', (2 * lx - 0.04, 0.03, 0.022), (0, byy - 0.004, z), rw, bevel=0.004, seg=1, grain=0)
    box('tc_crest', (W - 0.02, 0.06, 0.06), (0, byy + 0.005, bz1), rw, bevel=0.012, seg=2, grain=0)
    for sx in (-1, 1):
        cyl(f'tc_crest_roll{sx}', 0.04, 0.07, (sx * (W / 2 - 0.005), byy + 0.005, bz1 + 0.04), rw, seg=16, axis='Y', bevel=0.008)
    # 扶手：宽扶手板，侧面开光
    az = 0.7
    for sx in (-1, 1):
        x = sx * lx
        p = box(f'tc_arm_panel{sx}', (0.02, D - 0.08, az - S), (x, 0, S), rw, bevel=0.003, grain=1)
        boolean(p, cutter_box((0.1, D - 0.2, 0.12), (x, -0.01, S + 0.06)))
        box(f'tc_arm{sx}', (0.075, D - 0.02, 0.032), (x, 0.0, az), rw, bevel=0.01, seg=2, grain=1)
        cyl(f'tc_arm_scroll{sx}', 0.03, 0.075, (x, -D / 2 + 0.015, az + 0.016), rw, seg=14, axis='X', bevel=0.006)
        box(f'tc_arm_post{sx}', (0.04, 0.04, az - S), (x, -ly, S), rw, bevel=0.006, grain=2)
    export('qj_taishi_chair')


# ============================================================================ 3 八仙桌
def eight_table():
    M = std_mats()
    rw = M['rosewood']
    S, H = 1.0, 0.85
    box('et_top', (S, S, 0.04), (0, 0, H - 0.04), rw, bevel=0.01, seg=2, grain=0)
    box('et_edge', (S - 0.02, S - 0.02, 0.025), (0, 0, H - 0.065), rw, bevel=0.008, seg=2, grain=0)
    l = S / 2 - 0.04
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'et_leg{sx}{sy}', (0.062, 0.062, H - 0.065), (sx * l, sy * l, 0), rw, bevel=0.008, grain=2)
    Lg = 2 * l - 0.062
    for k in range(4):
        rot = k * math.pi / 2
        T = Matrix.Rotation(rot, 4, 'Z')
        objs = []
        objs.append(carve_apron(f'et_apron{k}', Lg, H - 0.065, 0.7, 0.74, -l, th=0.02, drop=0.0))
        # 罗锅枨：中间拱起
        pts_lo, pts_hi = [], []
        n = 24
        for i in range(n + 1):
            x = -Lg / 2 + Lg * i / n
            e = abs(x)
            z = 0.6 + 0.06 * (1 / (1 + math.exp((e - 0.22) / 0.035)))
            pts_lo.append((x, z)); pts_hi.append((x, z + 0.028))
        objs.append(prism(f'et_hump{k}', pts_lo + list(reversed(pts_hi)), 0.026, rw, at=(0, -l, 0), bevel=0.003, seg=1, grain=0))
        for sx in (-1, 1):
            objs.append(box(f'et_strut{k}{sx}', (0.022, 0.016, 0.745 - 0.68), (sx * 0.12, -l, 0.68), rw, bevel=0.002, seg=1))
        xf(objs, T)
    export('qj_eight_table')


# ============================================================================ 4 条案
def long_altar():
    M = std_mats()
    rw = M['rosewood']
    L, Dp, TOP = 2.2, 0.42, 0.88
    n = 8
    curve = [(L / 2 - 0.02 - t * 0.16, TOP + 0.07 * (1 - t) ** 1.8) for t in (i / n for i in range(n + 1))]
    pts = [(-L / 2, TOP - 0.05), (L / 2, TOP - 0.05), (L / 2, TOP + 0.07)] + curve
    pts += [(-x, z) for x, z in reversed(curve)] + [(-L / 2, TOP + 0.07)]
    clean = []
    for p in pts:
        if not clean or math.dist(p, clean[-1]) > 1e-4: clean.append(p)
    prism('la_top', clean, Dp, rw, bevel=0.006, grain=0)
    lx, ly = L / 2 - 0.28, Dp / 2 - 0.05
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'la_leg{sx}{sy}', (0.06, 0.06, TOP - 0.05 - 0.05), (sx * lx, sy * ly, 0.05), rw, bevel=0.01, grain=2)
        box(f'la_foot{sx}', (0.08, Dp + 0.02, 0.05), (sx * lx, 0, 0), rw, bevel=0.014, grain=1)
        p = box(f'la_panel{sx}', (0.02, 2 * ly - 0.05, 0.62), (sx * lx, 0, 0.12), rw, bevel=0.004, grain=2)
        c = cyl('_cut', 0.1, 0.2, (sx * lx, 0, 0.45), None, seg=28, axis='X')
        c.data.transform(Matrix.Translation((0, 0, 0.45)) @ Matrix.Diagonal((1, 1, 1.9, 1)) @ Matrix.Translation((0, 0, -0.45)))
        boolean(p, c)
        box(f'la_rail{sx}', (0.04, 2 * ly, 0.04), (sx * lx, 0, 0.74), rw, bevel=0.008, grain=1)
    # 卷云牙头的长牙板
    apron = [(-lx - 0.02, TOP - 0.05), (lx + 0.02, TOP - 0.05), (lx + 0.02, TOP - 0.24)]
    for i in range(1, 11):
        t = i / 10
        apron.append((lx + 0.02 - 0.2 * t, TOP - 0.24 + 0.15 * math.sin(t * math.pi / 2) - 0.03 * math.sin(t * math.pi * 2)))
    mid = apron[3:]
    apron += [(-x, z) for x, z in reversed(mid)]
    apron.append((-lx - 0.02, TOP - 0.24))
    for sy in (-1, 1):
        o = prism(f'la_apron{sy}', apron, 0.022, R('carve'), at=(0, sy * (ly + 0.025), 0), bevel=0.003, seg=1)
        fit_uv(o, 'XZ', u=(0, 2 * lx / 0.4), v=(0, 2.2))
    # 陈设：一对青花梅瓶、中间座钟、钟前小铜炉
    for sx in (-1, 1):
        vase(f'la_vase{sx}', (sx * 0.72, 0.02, TOP + 0.025), 0.38, 0.11, kind='meiping')
        cyl(f'la_vase_stand{sx}', 0.085, 0.025, (sx * 0.72, 0.02, TOP), rw, seg=16, bevel=0.006)
    cz = TOP
    box('la_clock_base', (0.26, 0.16, 0.04), (0, 0.06, cz), rw, bevel=0.01, grain=0)
    box('la_clock_body', (0.2, 0.13, 0.32), (0, 0.06, cz + 0.04), rw, bevel=0.01, grain=2)
    box('la_clock_cap', (0.24, 0.15, 0.03), (0, 0.06, cz + 0.36), rw, bevel=0.008, grain=0)
    lathe('la_clock_finial', [(0.0, 0.0), (0.05, 0.0), (0.04, 0.03), (0.015, 0.05), (0.025, 0.07), (0.0, 0.09)], M['gold'], seg=12, at=(0, 0.06, cz + 0.39))
    ring('la_clock_bezel', 0.062, 0.075, 0.012, M['gold'], seg=28, at=(0, -0.008, cz + 0.27), axis='Y')
    dial = cyl('la_clock_dial', 0.064, 0.006, (0, -0.007, cz + 0.27), R('enamel'), seg=28, axis='Y')
    for k in range(12):
        a = TAU * k / 12
        box(f'la_clock_tick{k}', (0.006, 0.002, 0.012), (0.052 * math.cos(a), -0.011, cz + 0.27 + 0.052 * math.sin(a) - 0.006), R('ink'), bevel=0)
    bar('la_clock_hand0', (0, -0.012, cz + 0.27), (0.03, -0.012, cz + 0.29), 0.005, 0.002, R('ink'), bevel=0)
    bar('la_clock_hand1', (0, -0.012, cz + 0.27), (-0.01, -0.012, cz + 0.32), 0.004, 0.002, R('ink'), bevel=0)
    box('la_clock_window', (0.12, 0.004, 0.13), (0, -0.006, cz + 0.07), R('mirror'), bevel=0.002, seg=1)
    lathe('la_pendulum', [(0.0, -0.004), (0.025, -0.004), (0.025, 0.004), (0.0, 0.004)], M['gold'], seg=14, at=(0, 0, 0)).data.transform(
        Matrix.Translation((0, -0.01, cz + 0.11)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    bx, byy = 0.0, -0.11
    lathe('la_burner', [(0.0, 0.025), (0.04, 0.025), (0.06, 0.035), (0.068, 0.06), (0.062, 0.078), (0.066, 0.084), (0.058, 0.086), (0.052, 0.078)], M['bronze'], seg=20, at=(bx, byy, TOP))
    for k in range(3):
        a = TAU * k / 3 + math.pi / 2
        cyl(f'la_burner_foot{k}', 0.009, 0.03, (bx + 0.04 * math.cos(a), byy + 0.04 * math.sin(a), TOP), M['bronze'], seg=8, r2=0.006)
    for sx in (-1, 1):
        ring(f'la_burner_ear{sx}', 0.008, 0.013, 0.006, M['bronze'], seg=8, at=(bx + sx * 0.06, byy, TOP + 0.098), axis='X')
    export('qj_long_altar')


# ============================================================================ 5 中堂 + 对联
def scroll_couplets():
    M = std_mats()
    rw = M['rosewood']
    # 中堂立轴：绫裱 + 画心，上天杆、下地轴
    W, H0, H1 = 0.78, 0.06, 1.56
    box('sc_mount', (W, 0.006, H1 - H0), (0, 0, H0), R('mount'), bevel=0.0)
    box('sc_tiantou', (W, 0.007, 0.26), (0, 0, H1 - 0.28), R('mount_dk'), bevel=0.0)
    box('sc_ditou', (W, 0.007, 0.12), (0, 0, H0 + 0.02), R('mount_dk'), bevel=0.0)
    box('sc_border', (0.6, 0.008, 1.06), (0, -0.0005, 0.22), R('goldsilk'), bevel=0.0)
    quad('sc_painting', 0.56, 1.02, (0, -0.0055, 0.24), R('pine_crane'))
    for sx in (-1, 1):
        box(f'sc_jingyan{sx}', (0.012, 0.0075, 0.28), (sx * 0.12, -0.0005, H1 - 0.28), R('mount'), bevel=0.0)
    box('sc_stick', (W + 0.02, 0.012, 0.016), (0, 0, H1 - 0.01), rw, bevel=0.004, seg=1)
    cyl('sc_roller', 0.016, W + 0.02, (0, 0, H0), rw, seg=12, axis='X')
    for sx in (-1, 1):
        cyl(f'sc_knob{sx}', 0.02, 0.045, (sx * (W / 2 + 0.032), 0, H0), R('jade_wh'), seg=12, axis='X', bevel=0.006)
    # 对联：两条，各自托裱、底下小轴
    for k, sx in enumerate((-1, 1)):
        x = sx * 0.76
        box(f'sc_cp_mount{k}', (0.24, 0.006, 1.48), (x, 0, 0.06), R('mount'), bevel=0.0)
        quad(f'sc_cp{k}', 0.19, 1.36, (x, -0.0035, 0.12), R('couplet'), uvr=(k * 0.5, 0, k * 0.5 + 0.5, 1))
        box(f'sc_cp_stick{k}', (0.26, 0.01, 0.014), (x, 0, 1.54), rw, bevel=0.003, seg=1)
        cyl(f'sc_cp_roller{k}', 0.012, 0.27, (x, 0, 0.055), rw, seg=10, axis='X')
    to_wall(0.015)
    export('qj_scroll_couplets')


# ============================================================================ 6 博古架
def curio_shelf():
    M = std_mats()
    rw = M['rosewood']
    W, D, H = 1.4, 0.4, 2.0
    t = 0.022
    xi = W / 2 - 0.025
    for sx in (-1, 1):
        box(f'cs_side{sx}', (0.03, D, H - 0.04), (sx * (W / 2 - 0.015), 0, 0.04), rw, bevel=0.005, grain=2)
        box(f'cs_foot{sx}', (0.05, D + 0.01, 0.06), (sx * (W / 2 - 0.025), 0, 0), rw, bevel=0.008)
    box('cs_top', (W + 0.03, D + 0.02, 0.03), (0, 0, H - 0.03), rw, bevel=0.008, grain=0)
    box('cs_base', (W - 0.06, D - 0.02, 0.1), (0, 0, 0.04), rw, bevel=0.005, grain=0)
    carve_apron('cs_apron', W - 0.1, 0.12, 0.05, 0.08, -D / 2 + 0.02, th=0.016, drop=0.015)
    H_ = [(-xi, xi, 0.14), (-xi, 0.12, 0.52), (0.12, xi, 0.42), (-xi, -0.2, 0.92), (-0.2, xi, 0.85),
          (-xi, 0.3, 1.3), (0.3, xi, 1.22), (-xi, -0.1, 1.65), (-0.1, xi, 1.6)]
    V_ = [(0.12, 0.14, 0.85), (-0.2, 0.52, 1.3), (0.3, 0.85, 1.6), (-0.1, 1.3, H - 0.03)]
    for k, (x0, x1, z) in enumerate(H_):
        box(f'cs_h{k}', (x1 - x0, D - 0.01, t), ((x0 + x1) / 2, 0, z - t), rw, bevel=0.003, seg=1, grain=0)
    for k, (x, z0, z1) in enumerate(V_):
        box(f'cs_v{k}', (t, D - 0.01, z1 - z0), (x, 0, z0), rw, bevel=0.003, seg=1, grain=2)
    # 一格里做个圆光门洞（挂落）：上方一块带圆洞的板
    p = box('cs_moon', (0.5 - t, 0.018, 0.4 - t), (0.05 + 0.0, -D / 2 + 0.03, 0.92 - 0.02), rw, bevel=0.003, grain=2)
    boolean(p, cutter_cyl(0.17, 0.2, (0.05, -D / 2 + 0.03, 1.1), axis='Y', seg=32))
    # 左下两只抽屉（带铜拉手）
    for k, z in enumerate((0.14, 0.33)):
        drawer_front(f'cs_dr{k}', 0.76, 0.16, (-xi + 0.4 + 0.0 - 0.0, -D / 2 + 0.01, z + 0.005), rw, R('brass'))
    # 陈设
    vase('cs_vase0', (0.4, 0.0, 0.42), 0.34, 0.1, kind='meiping')
    box('cs_book0', (0.24, 0.2, 0.05), (0.4, 0.0, 0.14), R('indigo_cl'), bevel=0.004, seg=1, grain=0)
    box('cs_book1', (0.22, 0.19, 0.05), (0.41, 0.0, 0.19), R('book_y'), bevel=0.004, seg=1, grain=0)
    box('cs_book2', (0.23, 0.2, 0.05), (0.39, 0.0, 0.24), R('indigo_cl'), bevel=0.004, seg=1, grain=0)
    # 玉璧 + 座
    box('cs_bi_stand', (0.12, 0.06, 0.03), (-0.44, 0.0, 0.52), rw, bevel=0.006)
    ring('cs_bi', 0.03, 0.09, 0.016, R('jade'), seg=28, at=(-0.44, 0.0, 0.64), axis='Y')
    vase('cs_jar', (-0.04, 0.0, 0.52), 0.17, 0.08, kind='jar')
    vase('cs_gourd', (-0.44, 0.0, 0.92), 0.3, 0.085, kind='gourd', mat=R('celadon'))
    # 青花盘 + 盘架
    p = cyl('cs_plate', 0.13, 0.014, (0.05, 0.05, 1.0), R('qinghua'), seg=28, axis='Y')
    fit_uv(p, 'XZ', u=(0.1, 0.5), v=(0.3, 0.7))
    box('cs_plate_stand', (0.1, 0.06, 0.02), (0.05, 0.03, 0.85), rw, bevel=0.004)
    bar('cs_plate_leg', (0.05, 0.08, 0.85), (0.05, 0.065, 0.97), 0.015, 0.008, rw, bevel=0)
    # 铜鼎
    lathe('cs_ding', [(0.0, 0.03), (0.05, 0.03), (0.075, 0.05), (0.08, 0.1), (0.083, 0.11), (0.0, 0.11)], M['bronze'], seg=20, at=(0.49, 0.0, 0.85))
    for k in range(3):
        a = TAU * k / 3 + math.pi / 2
        cyl(f'cs_ding_foot{k}', 0.01, 0.035, (0.49 + 0.05 * math.cos(a), 0.05 * math.sin(a), 0.85), M['bronze'], seg=8)
    for sx in (-1, 1):
        box(f'cs_ding_ear{sx}', (0.012, 0.03, 0.04), (0.49 + sx * 0.06, 0, 0.96), M['bronze'], bevel=0.004)
    # 第四层：书函、玉雕（白玉葫芦）、青花瓶
    for k in range(3):
        box(f'cs_case{k}', (0.26, 0.22, 0.055), (-0.42 + 0.005 * k, 0.0, 1.3 + k * 0.057), R('indigo_cl') if k != 1 else R('book_y'), bevel=0.004, seg=1, grain=0)
        box(f'cs_case_tab{k}', (0.02, 0.004, 0.025), (-0.42 + 0.005 * k, -0.112, 1.315 + k * 0.057), R('jade_wh'), bevel=0)
    box('cs_jade_stand', (0.12, 0.08, 0.025), (0.1, 0.0, 1.3), rw, bevel=0.006)
    vase('cs_jade', (0.1, 0.0, 1.325), 0.14, 0.05, kind='gourd', mat=R('jade_wh'))
    vase('cs_vase1', (0.49, 0.0, 1.22), 0.3, 0.075, kind='yuhuchun')
    # 顶层：一对小罐、珊瑚盆景
    for sx in (-1, 1):
        vase(f'cs_small{sx}', (-0.38 + sx * 0.12, 0.0, 1.65), 0.14, 0.055, kind='jar')
    lathe('cs_coral_pot', [(0.0, 0.0), (0.06, 0.0), (0.075, 0.05), (0.07, 0.06), (0.0, 0.06)], R('blacklac'), seg=16, at=(0.3, 0.0, 1.6))
    random.seed(3)
    for k in range(7):
        a = TAU * k / 7
        p0 = Vector((0.3, 0.0, 1.66))
        p1 = p0 + Vector((0.06 * math.cos(a), 0.03 * math.sin(a), 0.12 + 0.05 * random.random()))
        rod(f'cs_coral{k}', p0, p1, 0.008, R('coral'), seg=5, r2=0.004)
        rod(f'cs_coral{k}b', p0 + (p1 - p0) * 0.6, p1 + Vector((0.04 * math.cos(a + 1), 0.0, 0.05)), 0.005, R('coral'), seg=5, r2=0.003)
    export('qj_curio_shelf')


# ============================================================================ 7 雕花屏风（四扇）
def screen_carved():
    M = std_mats()
    rw = R('hongmu')
    n, pw, H = 4, 0.465, 1.9
    ang = math.radians(15)
    def panel(k):
        objs = []
        w = pw - 0.01
        objs.append(box(f'sp{k}_stileL', (0.04, 0.035, H - 0.03), (-w / 2 + 0.02, 0, 0.03), rw, bevel=0.006, grain=2))
        objs.append(box(f'sp{k}_stileR', (0.04, 0.035, H - 0.03), (w / 2 - 0.02, 0, 0.03), rw, bevel=0.006, grain=2))
        for z, h in ((0.1, 0.04), (0.66, 0.035), (0.76, 0.035), (H - 0.05, 0.05)):
            objs.append(box(f'sp{k}_rail{z}', (w - 0.06, 0.03, h), (0, 0, z), rw, bevel=0.005, seg=1, grain=0))
        objs.append(carve_apron(f'sp{k}_apron', w - 0.08, 0.1, 0.04, 0.07, 0, th=0.016, drop=0.012))
        q = quad(f'sp{k}_paint', w - 0.08, 0.66 - 0.14, (0, -0.004, 0.14), R('screen_paint'), uvr=(k / n, 0.02, (k + 1) / n, 0.98))
        objs.append(q)
        objs.append(box(f'sp{k}_paint_back', (w - 0.08, 0.004, 0.66 - 0.14), (0, 0.004, 0.14), R('goldsilk'), bevel=0))
        o = box(f'sp{k}_band', (w - 0.08, 0.016, 0.065), (0, 0, 0.695), R('carve'), bevel=0.0)
        fit_uv(o, 'XZ', u=(0, 1.5), v=(0, 1))
        objs.append(o)
        # 上部棂格：方格 + 中间一圈圆光
        x0, x1, z0, z1 = -w / 2 + 0.04, w / 2 - 0.04, 0.795, H - 0.05
        nx, nz = 4, 11
        for i in range(1, nx):
            x = x0 + (x1 - x0) * i / nx
            objs.append(box(f'sp{k}_lv{i}', (0.013, 0.018, z1 - z0), (x, 0, z0), rw, bevel=0, grain=2))
        for j in range(1, nz):
            z = z0 + (z1 - z0) * j / nz
            objs.append(box(f'sp{k}_lh{j}', (x1 - x0, 0.018, 0.013), (0, 0, z - 0.0065), rw, bevel=0, grain=0))
        zc = (z0 + z1) / 2
        objs.append(ring(f'sp{k}_moon', 0.13, 0.15, 0.022, rw, seg=28, at=(0, 0, zc), axis='Y'))
        objs.append(ring(f'sp{k}_moonin', 0.0, 0.13, 0.004, R('creamsilk'), seg=28, at=(0, 0.002, zc), axis='Y'))
        for sx in (-1, 1):
            objs.append(box(f'sp{k}_foot{sx}', (0.05, 0.26, 0.04), (sx * (w / 2 - 0.02), 0, 0), rw, bevel=0.01, grain=1))
        for z in (0.35, 1.5):
            objs.append(box(f'sp{k}_hinge{z}', (0.018, 0.04, 0.05), (w / 2, 0, z), R('brass'), bevel=0.003, seg=1))
        return objs
    p = Vector((0, 0, 0))
    for k in range(n):
        a = ang if k % 2 == 0 else -ang
        d = Vector((math.cos(a), math.sin(a), 0))
        c = p + d * pw / 2
        xf(panel(k), Matrix.Translation(c) @ Matrix.Rotation(a, 4, 'Z'))
        p = p + d * pw
    lo, hi = bounds()
    xf(scene_objs(), Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))
    export('qj_screen_carved')


# ============================================================================ 8 梳妆台
def dresser():
    M = std_mats()
    rw, brass = M['rosewood'], R('brass')
    W, D, T = 0.9, 0.45, 0.78
    box('dr_top', (W, D, 0.035), (0, 0, T - 0.035), rw, bevel=0.008, seg=2, grain=0)
    l, m = W / 2 - 0.03, D / 2 - 0.03
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'dr_leg{sx}{sy}', (0.045, 0.045, T - 0.035), (sx * l, sy * m, 0), rw, bevel=0.006, grain=2)
        box(f'dr_stretch{sx}', (0.022, D - 0.06, 0.022), (sx * l, 0, 0.12), rw, bevel=0.004, grain=1)
    box('dr_box', (W - 0.06, D - 0.06, 0.13), (0, 0, T - 0.165), rw, bevel=0.004, grain=0)
    for k, x in enumerate((-0.2, 0.2)):
        drawer_front(f'dr_dr{k}', 0.38, 0.11, (x, -(D - 0.06) / 2, T - 0.155), rw, brass)
    carve_apron('dr_apron', W - 0.1, T - 0.165, T - 0.25, T - 0.21, -m + 0.005, th=0.016, drop=0.02)
    box('dr_foot', (W - 0.06, 0.04, 0.022), (0, -m, 0.06), rw, bevel=0.004, grain=0)
    # 镜台：三只小抽屉的小柜，后面立铜镜
    cz = T
    box('dr_cab', (0.48, 0.24, 0.13), (0, 0.06, cz), rw, bevel=0.006, grain=0)
    box('dr_cab_top', (0.5, 0.26, 0.018), (0, 0.06, cz + 0.13), rw, bevel=0.005, grain=0)
    for k, x in enumerate((-0.15, 0.0, 0.15)):
        drawer_front(f'dr_cd{k}', 0.13, 0.09, (x, 0.06 - 0.12, cz + 0.02), rw, brass, pull='knob')
    mz = cz + 0.148
    for sx in (-1, 1):
        bar(f'dr_mpost{sx}', (sx * 0.2, 0.12, mz), (sx * 0.2, 0.15, mz + 0.5), 0.03, 0.03, rw, bevel=0.005)
        lathe(f'dr_mfinial{sx}', [(0.0, 0.0), (0.022, 0.0), (0.018, 0.02), (0.008, 0.03), (0.0, 0.04)], M['gold'], seg=10, at=(sx * 0.2, 0.15, mz + 0.5))
    bar('dr_mrail', (-0.22, 0.13, mz + 0.06), (0.22, 0.13, mz + 0.06), 0.025, 0.03, rw, bevel=0.004)
    o = box('dr_crest', (0.42, 0.02, 0.08), (0, 0.15, mz + 0.42), R('carve_panel'), bevel=0.0)
    fit_uv(o, 'XZ', u=(0, 1), v=(0.3, 0.7))
    # 铜镜：略往后仰
    tilt = Matrix.Translation((0, 0.13, mz + 0.24)) @ Matrix.Rotation(-0.12, 4, 'X') @ Matrix.Translation((0, -0.13, -(mz + 0.24)))
    a = ring('dr_mframe', 0.15, 0.17, 0.025, rw, seg=32, at=(0, 0.13, mz + 0.24), axis='Y')
    b = cyl('dr_mirror', 0.152, 0.01, (0, 0.122, mz + 0.24), R('mirror'), seg=32, axis='Y')
    c = cyl('dr_mback', 0.155, 0.006, (0, 0.14, mz + 0.24), M['bronze'], seg=32, axis='Y')
    xf([a, b, c], tilt)
    # 台上：胭脂盒（红漆圆盒、青花小盒）、梳子、发簪
    lathe('dr_rouge0', [(0.0, 0.0), (0.04, 0.0), (0.042, 0.02), (0.044, 0.022), (0.044, 0.035), (0.03, 0.042), (0.0, 0.043)], R('redlac'), seg=18, at=(-0.3, -0.12, T))
    lathe('dr_rouge1', [(0.0, 0.0), (0.03, 0.0), (0.032, 0.015), (0.034, 0.028), (0.02, 0.034), (0.0, 0.035)], R('qinghua'), seg=16, at=(-0.2, -0.15, T), tile=0.06)
    box('dr_comb', (0.08, 0.035, 0.008), (0.27, -0.13, T), R('jade_wh'), bevel=0.003, seg=1, rot=(0, 0, 0.3))
    rod('dr_pin', (0.18, -0.16, T + 0.004), (0.3, -0.18, T + 0.004), 0.003, M['gold'], seg=5)
    lathe('dr_pin_head', [(0.0, -0.008), (0.008, 0.0), (0.0, 0.008)], R('coral'), seg=8, at=(0.18, -0.16, T + 0.006))
    vase('dr_vial', (0.32, -0.02, T), 0.1, 0.03, kind='yuhuchun')
    export('qj_dresser')


# ============================================================================ 9 顶箱柜
def tall_cabinet():
    M = std_mats()
    rw, brass = M['rosewood'], R('brass')
    W, D = 1.1, 0.55
    fy = -D / 2
    def section(prefix, z0, h, doors_h, plate_h):
        box(f'{prefix}_body', (W, D, h), (0, 0, z0), rw, bevel=0.008, seg=2, grain=2)
        # 门框（边框略凸）+ 门心板
        for sx in (-1, 1):
            box(f'{prefix}_stile{sx}', (0.05, 0.012, h - 0.02), (sx * (W / 2 - 0.025), fy - 0.004, z0 + 0.01), rw, bevel=0.003, seg=1, grain=2)
        box(f'{prefix}_mid', (0.03, 0.014, h - 0.02), (0, fy - 0.005, z0 + 0.01), rw, bevel=0.003, seg=1, grain=2)
        box(f'{prefix}_gap', (0.004, 0.004, h - 0.02), (0, fy - 0.012, z0 + 0.01), M['soot'], bevel=0)
        for z in (z0 + 0.01, z0 + h - 0.06):
            box(f'{prefix}_rail{z:.2f}', (W - 0.02, 0.012, 0.05), (0, fy - 0.004, z), rw, bevel=0.003, seg=1, grain=0)
        for sx in (-1, 1):
            x = sx * (W / 4 + 0.004)
            for zz in ((z0 + 0.065, z0 + h - 0.065),) if h < 1 else ((z0 + 0.065, z0 + 0.065 + (h - 0.13) * 0.62 - 0.02), (z0 + 0.065 + (h - 0.13) * 0.62 + 0.02, z0 + h - 0.065)):
                box(f'{prefix}_panel{sx}{zz[0]:.2f}', (W / 2 - 0.09, 0.006, zz[1] - zz[0]), (x, fy - 0.0, zz[0]), M['lacquer'], bevel=0.002, seg=1, grain=2)
            if h >= 1:
                box(f'{prefix}_tbar{sx}', (W / 2 - 0.08, 0.012, 0.04), (x, fy - 0.004, z0 + 0.065 + (h - 0.13) * 0.62 - 0.02), rw, bevel=0.003, seg=1, grain=0)
        # 面页（中间长条铜板）、拉手、锁；合页
        zp = z0 + (h * 0.55 if h >= 1 else h * 0.5)
        box(f'{prefix}_plate', (0.13, 0.004, plate_h), (0, fy - 0.013, zp - plate_h / 2), brass, bevel=0.002, seg=1)
        for sx in (-1, 1):
            ring(f'{prefix}_pull{sx}', 0.012, 0.016, 0.004, brass, seg=12, at=(sx * 0.035, fy - 0.019, zp - plate_h * 0.25), axis='Y')
            cyl(f'{prefix}_boss{sx}', 0.008, 0.008, (sx * 0.035, fy - 0.016, zp - plate_h * 0.25 + 0.02), brass, seg=8, axis='Y')
            for zz in ((z0 + 0.12, z0 + h - 0.2) if h >= 1 else (z0 + h * 0.3,)):
                box(f'{prefix}_hinge{sx}{zz:.2f}', (0.05, 0.004, 0.09), (sx * (W / 2 - 0.035), fy - 0.012, zz), brass, bevel=0.001, seg=1)
        box(f'{prefix}_lock', (0.03, 0.02, 0.05), (0, fy - 0.02, zp + plate_h * 0.1), brass, bevel=0.004, seg=1)
    box('tc_base', (W - 0.01, D - 0.01, 0.06), (0, 0, 0), rw, bevel=0.006, grain=0)
    carve_apron('tc_apron', W - 0.1, 0.12, 0.06, 0.09, fy + 0.012, th=0.016, drop=0.012)
    section('tc_lo', 0.06, 1.74, 1.5, 0.36)
    box('tc_seam', (W - 0.02, D - 0.02, 0.012), (0, 0, 1.8), M['soot'], bevel=0)
    section('tc_hi', 1.812, 0.55, 0.45, 0.17)
    box('tc_cornice', (W + 0.02, D + 0.02, 0.038), (0, 0, 2.362), rw, bevel=0.01, grain=0)
    export('qj_tall_cabinet')


# ============================================================================ 10 书架
def bookshelf():
    M = std_mats()
    rw = M['rosewood']
    W, D, H = 1.2, 0.4, 1.9
    l, m = W / 2 - 0.02, D / 2 - 0.02
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'bs_post{sx}{sy}', (0.04, 0.04, H), (sx * l, sy * m, 0), rw, bevel=0.006, grain=2)
    levels = (0.12, 0.56, 1.0, 1.44)
    for k, z in enumerate(levels + (H - 0.03,)):
        box(f'bs_shelf{k}', (W - 0.02, D - 0.02, 0.022 if k < 4 else 0.03), (0, 0, z - (0.022 if k < 4 else 0)), rw, bevel=0.003, seg=1, grain=0)
    for k, z in enumerate(levels[1:]):
        for sx in (-1, 1):   # 两侧护栏
            box(f'bs_siderail{k}{sx}', (0.02, D - 0.06, 0.02), (sx * l, 0, z + 0.12), rw, bevel=0.003, grain=1)
        box(f'bs_backrail{k}', (W - 0.06, 0.02, 0.02), (0, m, z + 0.12), rw, bevel=0.003, grain=0)
    carve_apron('bs_apron', W - 0.06, 0.1, 0.03, 0.06, -m, th=0.016, drop=0.012)
    box('bs_back_low', (W - 0.06, 0.012, 0.08), (0, m, 0.02), rw, bevel=0.002)
    carve_apron('bs_crest_apron', W - 0.06, H - 0.03, H - 0.11, H - 0.075, -m, th=0.014, drop=-0.01)
    random.seed(10)
    def book_stack(prefix, x, z, n, y=0.0):
        for i in range(n):
            mat = random.choice((R('indigo_cl'), R('indigo_cl'), R('book_y')))
            w, d, h = random.uniform(0.2, 0.26), random.uniform(0.15, 0.2), random.uniform(0.035, 0.055)
            box(f'{prefix}{i}', (w, d, h), (x + random.uniform(-0.01, 0.01), y, z), mat, bevel=0.003, seg=1, grain=0)
            box(f'{prefix}{i}_pg', (w - 0.01, 0.004, h - 0.012), (x, y - d / 2 - 0.001, z + 0.006), R('pages'), bevel=0)
            z += h
        return z
    # 第一层：三摞书函
    for k, x in enumerate((-0.38, -0.1, 0.22)):
        book_stack(f'bs_b0_{k}_', x, levels[0], 3 + k % 2)
    box('bs_case_big', (0.18, 0.3, 0.24), (0.47, 0.0, levels[0]), R('book_y'), bevel=0.008, grain=2)
    # 第二层：书 + 卷轴堆
    book_stack('bs_b1_', -0.38, levels[1], 4)
    for k in range(6):
        x = 0.05 + (k % 3) * 0.055 + (0.027 if k >= 3 else 0)
        z = levels[1] + 0.022 + (0.045 if k >= 3 else 0)
        cyl(f'bs_scroll{k}', 0.022, 0.34, (x + 0.1, 0.0, z), R('creamsilk') if k % 2 else R('goldsilk'), seg=10, axis='Y')
        for sy in (-1, 1):
            cyl(f'bs_scroll_end{k}{sy}', 0.012, 0.02, (x + 0.1, sy * 0.18, z), rw, seg=8, axis='Y')
    # 第三层：一摞书、青花小瓶、铜炉
    book_stack('bs_b2_', 0.32, levels[2], 3)
    vase('bs_vase', (-0.36, 0.0, levels[2]), 0.26, 0.07, kind='yuhuchun')
    lathe('bs_censer', [(0.0, 0.0), (0.045, 0.0), (0.06, 0.03), (0.062, 0.05), (0.05, 0.06), (0.0, 0.06)], M['bronze'], seg=16, at=(-0.05, 0.0, levels[2]))
    # 第四层：竖放的书函 + 白玉山子
    for k in range(5):
        box(f'bs_upright{k}', (0.05, 0.22, 0.26 - 0.01 * k), (-0.42 + k * 0.052, 0.0, levels[3]), R('indigo_cl') if k % 3 else R('book_y'), bevel=0.003, grain=2)
    box('bs_jade_stand', (0.16, 0.1, 0.025), (0.25, 0.0, levels[3]), rw, bevel=0.006)
    blob('bs_jade_mtn', 0.07, (0.25, 0.0, levels[3] + 0.07), R('jade_wh'), sub=2, scale=(1.2, 0.6, 0.9), amp=0.3, seed=2)
    export('qj_bookshelf')


# ============================================================================ 11 书案
def study_desk():
    M = std_mats()
    rw = M['rosewood']
    W, D, T = 1.6, 0.7, 0.82
    box('sd_top', (W, D, 0.04), (0, 0, T - 0.04), rw, bevel=0.008, seg=2, grain=0)
    lx, ly = W / 2 - 0.16, D / 2 - 0.05
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'sd_leg{sx}{sy}', (0.05, 0.05, T - 0.04), (sx * lx, sy * ly, 0), rw, bevel=0.012, seg=2, grain=2)
        for z in (0.14, 0.2):
            box(f'sd_stretch{sx}{z}', (0.025, 2 * ly, 0.025), (sx * lx, 0, z), rw, bevel=0.005, grain=1)
    apron = [(-lx - 0.03, T - 0.04), (lx + 0.03, T - 0.04), (lx + 0.03, T - 0.16)]
    for i in range(1, 9):
        t = i / 8
        apron.append((lx + 0.03 - 0.14 * t, T - 0.16 + 0.09 * math.sin(t * math.pi / 2) - 0.02 * math.sin(t * math.pi * 2)))
    apron += [(-x, z) for x, z in reversed(apron[3:])]
    apron.append((-lx - 0.03, T - 0.16))
    for sy in (-1, 1):
        o = prism(f'sd_apron{sy}', apron, 0.02, R('carve'), at=(0, sy * (ly + 0.02), 0), bevel=0.003, seg=1)
        fit_uv(o, 'XZ', u=(0, 2 * lx / 0.3), v=(0, 1.6))
    # 宣纸 + 两根镇纸
    quad('sd_paper', 0.56, 0.38, (-0.05, -0.08, T + 0.002), R('calli'), plane='XY')
    for k, y in enumerate((-0.25, 0.09)):
        box(f'sd_weight{k}', (0.42, 0.028, 0.016), (-0.05, y, T + 0.002), M['bronze'] if k else R('jade_wh'), bevel=0.005, seg=1, grain=0)
    # 几笔墨字（色块）
    # 砚台（端砚：墨池深）+ 墨锭
    box('sd_inkstone', (0.16, 0.24, 0.03), (0.48, 0.02, T), R('inkstone'), bevel=0.008, seg=2)
    box('sd_inkwell', (0.12, 0.05, 0.002), (0.48, 0.1, T + 0.029), R('ink'), bevel=0)
    box('sd_inkstick', (0.022, 0.08, 0.012), (0.48, -0.04, T + 0.03), R('ink'), bevel=0.003, seg=1)
    # 笔架（山形）+ 毛笔
    pts = [(-0.11, 0.0), (0.11, 0.0), (0.11, 0.02), (0.08, 0.045), (0.05, 0.03), (0.0, 0.07), (-0.05, 0.03), (-0.08, 0.045), (-0.11, 0.02)]
    prism('sd_brushrest', pts, 0.03, rw, at=(0.12, 0.2, T), bevel=0.004, seg=1)
    for k, x in enumerate((-0.02, 0.025)):
        rod(f'sd_brush{k}', (0.12 + x - 0.12, 0.18 + 0.01 * k, T + 0.045 + 0.005 * k), (0.12 + x + 0.13, 0.22 + 0.01 * k, T + 0.04), 0.005, R('bamboo_y'), seg=6)
        rod(f'sd_brush_tip{k}', (0.12 + x - 0.12, 0.18 + 0.01 * k, T + 0.045 + 0.005 * k), (0.12 + x - 0.16, 0.175 + 0.01 * k, T + 0.046), 0.006, R('ink'), seg=6, r2=0.001)
    # 笔筒（青花）+ 几支笔
    lathe('sd_brushpot', [(0.0, 0.0), (0.055, 0.0), (0.058, 0.01), (0.058, 0.15), (0.052, 0.15), (0.052, 0.02)], R('qinghua'), seg=20, at=(-0.6, 0.18, T), tile=0.3)
    for k in range(5):
        a = TAU * k / 5
        rod(f'sd_pot_brush{k}', (-0.6 + 0.02 * math.cos(a), 0.18 + 0.02 * math.sin(a), T + 0.02), (-0.6 + 0.05 * math.cos(a), 0.18 + 0.05 * math.sin(a), T + 0.27), 0.005, R('bamboo_y'), seg=5)
    # 水丞 + 几册书
    lathe('sd_waterpot', [(0.0, 0.0), (0.025, 0.0), (0.04, 0.02), (0.035, 0.04), (0.012, 0.05), (0.0, 0.05)], R('celadon'), seg=14, at=(0.35, 0.22, T))
    for k in range(3):
        box(f'sd_book{k}', (0.22, 0.16, 0.025), (-0.55, -0.15 + 0.005 * k, T + 0.025 * k), R('indigo_cl') if k != 1 else R('book_y'), bevel=0.003, seg=1, grain=0)
    export('qj_study_desk')


# ============================================================================ 12 绣墩
def round_stool():
    M = std_mats()
    rw = M['rosewood']
    H = 0.45
    prof = [(0.13, 0.0), (0.15, 0.02), (0.18, 0.12), (0.19, 0.21), (0.18, 0.31), (0.15, 0.4), (0.14, 0.425),
            (0.12, 0.425), (0.13, 0.4), (0.163, 0.31), (0.173, 0.21), (0.163, 0.12), (0.133, 0.02), (0.11, 0.0), (0.13, 0.0)]
    shell = lathe('rs_shell', prof, rw, seg=32, tile=0.6)
    for k in range(4):
        a = TAU * k / 4 + math.pi / 4
        c = cyl('_cut', 0.055, 0.3, (0, 0, 0), None, seg=16, axis='Z')
        c.data.transform(Matrix.Translation((0.18 * math.cos(a), 0.18 * math.sin(a), 0.21)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Diagonal((1.5, 0.9, 1, 1)) @ Matrix.Translation((0, 0, -0.15)))
        boolean(shell, c)
    shell['uv'] = 'box'
    cyl('rs_seat', 0.15, 0.02, (0, 0, 0.41), rw, seg=32, bevel=0.006)
    cyl('rs_cushion', 0.142, 0.02, (0, 0, 0.43), R('cushion'), seg=32, bevel=0.008)
    for z, r in ((0.05, 0.157), (0.375, 0.155)):
        for k in range(16):
            a = TAU * k / 16
            lathe(f'rs_nail{z}{k}', [(0.0, -0.007), (0.007, -0.004), (0.008, 0.0), (0.007, 0.004), (0.0, 0.007)], R('brass'), seg=6).data.transform(
                Matrix.Translation((r * math.cos(a), r * math.sin(a), z)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
    cyl('rs_bottom', 0.13, 0.01, (0, 0, 0.0), rw, seg=24)
    export('qj_round_stool')


# ============================================================================ 13 茶几
def side_table():
    M = std_mats()
    rw = M['rosewood']
    S, T = 0.45, 0.7
    box('st_top', (S, S, 0.03), (0, 0, T - 0.03), rw, bevel=0.007, seg=2, grain=0)
    box('st_marble', (S - 0.08, S - 0.08, 0.004), (0, 0, T - 0.002), R('marble'), bevel=0)
    box('st_waist', (S - 0.03, S - 0.03, 0.025), (0, 0, T - 0.055), M['lacquer'], bevel=0.003)
    l = S / 2 - 0.025
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'st_leg{sx}{sy}', (0.035, 0.035, T - 0.055), (sx * l, sy * l, 0), rw, bevel=0.005, grain=2)
            box(f'st_hoof{sx}{sy}', (0.042, 0.042, 0.02), (sx * (l + 0.003), sy * (l + 0.003), 0), rw, bevel=0.005)
    for k in range(4):
        o = carve_apron(f'st_apron{k}', S - 0.07, T - 0.055, T - 0.13, T - 0.1, -l, th=0.014, drop=0.012)
        o.data.transform(Matrix.Rotation(k * math.pi / 2, 4, 'Z'))
    box('st_shelf', (S - 0.04, S - 0.04, 0.018), (0, 0, 0.12), rw, bevel=0.004, grain=0)
    # 盖碗茶：托 + 碗 + 盖，再一只空杯
    def gaiwan(prefix, x, y):
        lathe(f'{prefix}_saucer', [(0.0, 0.0), (0.03, 0.0), (0.06, 0.008), (0.062, 0.012), (0.03, 0.006), (0.0, 0.006)], R('qinghua'), seg=18, at=(x, y, T), tile=0.12)
        lathe(f'{prefix}_bowl', [(0.0, 0.006), (0.02, 0.006), (0.025, 0.012), (0.045, 0.045), (0.05, 0.065), (0.047, 0.065), (0.042, 0.048)], R('qinghua'), seg=18, at=(x, y, T), tile=0.1)
        lathe(f'{prefix}_lid', [(0.0, 0.09), (0.012, 0.09), (0.012, 0.08), (0.03, 0.074), (0.046, 0.062), (0.043, 0.059)], R('qinghua'), seg=18, at=(x, y, T), tile=0.08)
    gaiwan('st_gw', -0.05, 0.03)
    lathe('st_cup', [(0.0, 0.0), (0.018, 0.0), (0.03, 0.035), (0.028, 0.035), (0.0, 0.03)], R('qinghua'), seg=14, at=(0.1, -0.08, T), tile=0.06)
    lathe('st_tea', [(0.0, 0.028), (0.026, 0.028)], R('tea'), seg=14, at=(0.1, -0.08, T))
    export('qj_side_table')


# ============================================================================ 14 鱼缸
def fish_vat():
    M = std_mats()
    R0 = 0.45
    outer = [(0.0, 0.0), (0.28, 0.0), (0.3, 0.02), (0.36, 0.12), (0.42, 0.3), (0.445, 0.48), (0.45, 0.62), (0.447, 0.67), (0.45, 0.69), (0.44, 0.7), (0.42, 0.7)]
    lathe('fv_outer', outer, R('qinghua'), seg=40, tile=prof_len(outer))
    inner = [(0.42, 0.7), (0.425, 0.65), (0.42, 0.5), (0.38, 0.3), (0.3, 0.08), (0.0, 0.06)]
    lathe('fv_inner', inner, M['porcelain'], seg=40)
    lathe('fv_water', [(0.0, 0.6), (0.423, 0.6)], R('water_t'), seg=40)
    lathe('fv_bottom_water', [(0.0, 0.061), (0.3, 0.061)], flat_col('fv_deep', '#2E4A3E', 0.6), seg=24)
    # 浮萍、两片睡莲叶
    random.seed(14)
    for k in range(34):
        a, r = random.random() * TAU, 0.38 * math.sqrt(random.random())
        if 0.05 < a < 1.3 and r > 0.15: continue
        x, y = r * math.cos(a), r * math.sin(a)
        cyl(f'fv_weed{k}', random.uniform(0.012, 0.022), 0.003, (x, y, 0.601), R('duckweed'), seg=6)
    for k, (x, y, rr) in enumerate(((-0.12, 0.18, 0.07), (0.2, -0.15, 0.055))):
        pts = [(x + rr * math.cos(t), y + rr * math.sin(t)) for t in (0.25 + (TAU - 0.5) * i / 14 for i in range(15))] + [(x, y)]
        prism(f'fv_lily{k}', pts, 0.003, R('lily'), plane='XY', at=(0, 0, 0.602))
    # 两条金鱼：浮在水面下一点
    for k, (x, y, a) in enumerate(((0.16, 0.12, 0.6), (0.05, 0.26, 2.4))):
        body = lathe(f'fv_fish{k}', [(0.0, -0.04), (0.012, -0.03), (0.016, -0.01), (0.013, 0.015), (0.006, 0.03), (0.0, 0.033)], R('goldfish'), seg=8)
        tail = prism(f'fv_tail{k}', [(0.0, -0.035), (0.025, -0.065), (0.0, -0.055), (-0.025, -0.065)], 0.003, R('goldfish'), plane='XZ')   # 尾鳍平铺成扇形
        for o in (body, tail):
            o.data.transform(Matrix.Translation((x, y, 0.585)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(-math.pi / 2, 4, 'X'))
    export('qj_fish_vat')


# ============================================================================ 15 假山
def rockery():
    """太湖石：瘦、皱、漏、透。一座高峰 + 一座矮峰 + 底石，几处穿洞，石缝长草。"""
    random.seed(15)
    taihu = R('taihu')
    stones = [  # (中心, 半径, 缩放, 细分, 种子, [(洞中心, 半径, 轴)])
        ((0.0, 0.0, 0.16), 0.5, (1.55, 1.1, 0.4), 2, 1, [((0.35, -0.3, 0.2), 0.09, 'Y')]),
        ((0.12, 0.05, 0.95), 0.36, (0.95, 0.75, 2.3), 3, 2, [((0.12, 0.0, 0.62), 0.1, 'Y'), ((0.2, 0.0, 1.05), 0.085, 'Y'), ((0.05, 0.0, 1.42), 0.07, 'Y'), ((0.1, 0.05, 0.85), 0.07, 'X')]),
        ((0.3, 0.02, 1.62), 0.2, (1.6, 0.9, 0.75), 2, 3, [((0.42, 0.0, 1.62), 0.05, 'Y')]),
        ((-0.45, -0.05, 0.55), 0.26, (1.0, 0.85, 1.9), 3, 4, [((-0.45, 0.0, 0.62), 0.075, 'Y'), ((-0.4, 0.0, 0.88), 0.05, 'Y')]),
        ((0.62, -0.2, 0.3), 0.2, (1.1, 1.0, 1.2), 2, 5, []),
        ((-0.7, -0.35, 0.12), 0.15, (1.3, 1.0, 0.8), 1, 6, []),
    ]
    for k, (c, r, sc, sub, seed, holes) in enumerate(stones):
        o = blob(f'rk_stone{k}', r, c, taihu, sub=sub, scale=sc, amp=0.22, seed=seed, freq=2.4, amp2=0.12, freq2=6.5)
        for j, (hc, hr, ax) in enumerate(holes):
            cut = cyl('_cut', hr, 1.4, hc, None, seg=9, axis=ax)
            cut.data.transform(Matrix.Translation(Vector(hc)) @ Matrix.Rotation(random.uniform(-0.5, 0.5), 4, 'X') @ Matrix.Rotation(random.uniform(-0.5, 0.5), 4, 'Z')
                               @ Matrix.Diagonal((1.0, 1.0, random.uniform(1.1, 1.6), 1.0)) @ Matrix.Translation(-Vector(hc)))
            boolean(o, cut)
        for j in range(3 if sub == 3 else 1):   # 表面坑洼：小球挖窝
            v = random.choice([vv for vv in o.data.vertices if vv.co.y < c[1]]).co.copy()
            cut = blob('_cut', r * random.uniform(0.18, 0.3), (v.x, v.y, v.z), None, sub=1, seed=seed * 10 + j)
            boolean(o, cut)
    for o in scene_objs():   # 压平底面
        for v in o.data.vertices:
            if v.co.z < 0: v.co.z = 0
    lo, hi = bounds()
    xf(scene_objs(), Matrix.Diagonal((1.6 / (hi.x - lo.x), 1.2 / (hi.y - lo.y), 1.8 / (hi.z - lo.z), 1.0)) @ Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, 0)))
    # 石缝里的小草：从上往下打射线，长在石头表面上
    rocks = scene_objs()
    def surface_z(x, y):
        best = None
        for o in rocks:
            ok, loc, nor, _ = o.ray_cast(Vector((x, y, 3.0)), Vector((0, 0, -1)))
            if ok and (best is None or loc.z > best): best = loc.z
        return best if best is not None else 0.0
    for k, (x, y) in enumerate(((0.38, -0.42), (-0.25, -0.45), (0.66, -0.45), (-0.62, -0.5), (0.05, -0.35), (-0.5, -0.15), (0.5, -0.1), (-0.1, -0.52))):
        tuft(f'rk_grass{k}_', (x, y, max(0.01, surface_z(x, y) - 0.005)), n=6, L=0.09 + 0.04 * (k % 3))
    export('qj_rockery')


# ============================================================================ 16 花架盆景
def bonsai_stand():
    M = std_mats()
    rw = M['rosewood']
    S, T = 0.4, 0.82
    box('bn_top', (S, S, 0.03), (0, 0, T - 0.03), rw, bevel=0.007, seg=2, grain=0)
    box('bn_marble', (S - 0.08, S - 0.08, 0.004), (0, 0, T - 0.002), R('marble'), bevel=0)
    l = S / 2 - 0.03
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'bn_leg{sx}{sy}', (0.032, 0.032, T - 0.03), (sx * l, sy * l, 0.0), rw, bevel=0.005, grain=2)
    for k in range(4):
        o = carve_apron(f'bn_apron{k}', S - 0.07, T - 0.03, T - 0.11, T - 0.08, -l, th=0.014, drop=0.01)
        o.data.transform(Matrix.Rotation(k * math.pi / 2, 4, 'Z'))
    box('bn_shelf', (S - 0.04, S - 0.04, 0.016), (0, 0, 0.18), rw, bevel=0.003, grain=0)
    box('bn_base', (S + 0.02, S + 0.02, 0.03), (0, 0, 0.0), rw, bevel=0.006, grain=0)
    # 盆：长方紫砂盆
    pz = T
    box('bn_pot', (0.3, 0.2, 0.065), (0, 0, pz + 0.008), R('zisha'), bevel=0.008, seg=2)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'bn_potfoot{sx}{sy}', (0.03, 0.03, 0.01), (sx * 0.12, sy * 0.07, pz), R('zisha'), bevel=0.002, seg=1)
    box('bn_soil', (0.28, 0.18, 0.004), (0, 0, pz + 0.072), R('moss'), bevel=0)
    blob('bn_rock', 0.035, (0.09, 0.03, pz + 0.085), R('taihu'), sub=1, scale=(1.2, 1, 1.4), amp=0.3, seed=3)
    # 松：弯曲主干 + 三根枝 + 叶团
    pts = [Vector((-0.06, 0.0, pz + 0.07)), Vector((-0.03, 0.01, pz + 0.14)), Vector((-0.07, 0.0, pz + 0.2)), Vector((-0.01, -0.01, pz + 0.25))]
    rads = [0.022, 0.018, 0.014, 0.01]
    for k in range(3):
        rod(f'bn_trunk{k}', pts[k], pts[k + 1], rads[k], R('pine_bark'), seg=8, r2=rads[k + 1])
    for k, (a, b) in enumerate(((pts[1], Vector((0.1, 0.0, pz + 0.16))), (pts[2], Vector((-0.15, 0.02, pz + 0.21))), (pts[3], Vector((0.05, 0.02, pz + 0.27))))):
        rod(f'bn_branch{k}', a, b, 0.008, R('pine_bark'), seg=6, r2=0.004)
    for k, (c, r, sc) in enumerate((((0.11, 0.0, pz + 0.175), 0.06, (1.5, 1.2, 0.45)), ((-0.16, 0.02, pz + 0.225), 0.055, (1.5, 1.2, 0.45)),
                                    ((0.04, 0.01, pz + 0.285), 0.06, (1.6, 1.3, 0.5)), ((-0.01, -0.01, pz + 0.255), 0.04, (1.3, 1.1, 0.5)))):
        blob(f'bn_needles{k}', r, c, R('pine'), sub=3, scale=sc, amp=0.3, seed=k + 7, freq=4)
    export('qj_bonsai_stand')


# ============================================================================ 17 石桌石凳
def stone_table_set():
    st = R('stone_lt')
    T = 0.8
    lathe('sts_top', [(0.0, T - 0.08), (0.38, T - 0.08), (0.4, T - 0.06), (0.4, T - 0.015), (0.385, T), (0.0, T)], st, seg=40)
    lathe('sts_ped', [(0.0, 0.0), (0.22, 0.0), (0.22, 0.05), (0.17, 0.08), (0.14, 0.2), (0.13, 0.45), (0.15, 0.62), (0.22, T - 0.08), (0.0, T - 0.08)], st, seg=24)
    for k in range(4):
        a = k * math.pi / 2
        x, y = 0.6 * math.cos(a), 0.6 * math.sin(a)
        prof = [(0.0, 0.0), (0.14, 0.0), (0.15, 0.03), (0.17, 0.1), (0.18, 0.2), (0.17, 0.32), (0.15, 0.39), (0.14, 0.42), (0.0, 0.42)]
        lathe(f'sts_stool{k}', prof, st, seg=24, at=(x, y, 0))
        for z in (0.06, 0.36):
            ring(f'sts_band{k}{z}', 0.15, 0.162, 0.014, st, seg=24, at=(x, y, z))
    export('qj_stone_table_set')


# ============================================================================ 18 棋桌
def chess_table():
    M = std_mats()
    rw = M['rosewood']
    S, T = 0.7, 0.75
    box('ch_top', (S, S, 0.035), (0, 0, T - 0.035), rw, bevel=0.008, seg=2, grain=0)
    quad('ch_board', S - 0.08, S - 0.08, (0, 0, T + 0.001), R('go'), plane='XY')
    l = S / 2 - 0.03
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'ch_leg{sx}{sy}', (0.042, 0.042, T - 0.035), (sx * l, sy * l, 0), rw, bevel=0.006, grain=2)
    for k in range(4):
        o = carve_apron(f'ch_apron{k}', S - 0.08, T - 0.035, T - 0.12, T - 0.09, -l, th=0.016, drop=0.01)
        o.data.transform(Matrix.Rotation(k * math.pi / 2, 4, 'Z'))
        b = box(f'ch_stretch{k}', (S - 0.08, 0.02, 0.02), (0, -l, 0.12), rw, bevel=0.004, grain=0)
        b.data.transform(Matrix.Rotation(k * math.pi / 2, 4, 'Z'))
    # 棋罐：一黑一白，盖子一只揭开
    jar = [(0.0, 0.0), (0.04, 0.0), (0.055, 0.02), (0.06, 0.045), (0.05, 0.07), (0.035, 0.075), (0.0, 0.075)]
    lathe('ch_jar0', jar, rw, seg=18, at=(-0.24, 0.24, T))
    lathe('ch_lid0', [(0.0, 0.075), (0.04, 0.075), (0.042, 0.085), (0.02, 0.095), (0.0, 0.096)], rw, seg=18, at=(-0.24, 0.24, T))
    lathe('ch_jar1', jar[:-1] + [(0.035, 0.068), (0.0, 0.068)], rw, seg=18, at=(0.24, 0.24, T))
    lathe('ch_lid1', [(0.0, 0.0), (0.04, 0.0), (0.042, 0.01), (0.02, 0.02), (0.0, 0.021)], rw, seg=18, at=(0.24, 0.12, T))
    for k in range(5):
        a = TAU * k / 5
        lathe(f'ch_inj{k}', [(0.0, 0.0), (0.009, 0.002), (0.0, 0.005)], R('gobang_w'), seg=8, at=(0.24 + 0.015 * math.cos(a), 0.24 + 0.015 * math.sin(a), T + 0.068))
    # 盘上几颗子
    random.seed(18)
    step = (S - 0.08) * (256 - 28) / 256 / 18
    for k in range(14):
        i, j = random.randint(4, 14), random.randint(3, 13)
        x = -(S - 0.08) / 2 + (S - 0.08) * 14 / 256 + i * step
        y = -(S - 0.08) / 2 + (S - 0.08) * 14 / 256 + j * step
        lathe(f'ch_stone{k}', [(0.0, 0.0), (0.009, 0.0015), (0.0095, 0.003), (0.0, 0.006)], R('gobang_b') if k % 2 else R('gobang_w'), seg=8, at=(x, y, T + 0.001))
    export('qj_chess_table')


# ============================================================================ 19 衣架
def clothes_rack():
    M = std_mats()
    rw = M['rosewood']
    W, H = 1.0, 1.7
    px = 0.4
    for sx in (-1, 1):
        x = sx * px
        box(f'cr_foot{sx}', (0.08, 0.4, 0.08), (x, 0, 0), rw, bevel=0.015, seg=2, grain=1)
        for sy in (-1, 1):
            prism(f'cr_zhanya{sx}{sy}', [(sy * (0.022 + a), b) for a, b in ((0.0, 0.0), (0.0, 0.14), (0.02, 0.12), (0.1, 0.02), (0.12, 0.0))], 0.02, rw, plane='YZ', at=(x, 0, 0.08))
        box(f'cr_post{sx}', (0.045, 0.045, H - 0.12), (x, 0, 0.08), rw, bevel=0.006, grain=2)
    # 搭脑：两端出头上翘
    pts = [(-W / 2, H - 0.01), (-W / 2 + 0.03, H - 0.06), (W / 2 - 0.03, H - 0.06), (W / 2, H - 0.01), (W / 2 - 0.015, H), (W / 2 - 0.06, H - 0.025), (-W / 2 + 0.06, H - 0.025), (-W / 2 + 0.015, H)]
    prism('cr_top', pts, 0.045, rw, bevel=0.006, seg=1, grain=0)
    for sx in (-1, 1):
        lathe(f'cr_tip{sx}', [(0.0, 0.0), (0.02, 0.0), (0.015, 0.025), (0.0, 0.035)], M['gold'], seg=8, at=(sx * (W / 2 - 0.01), 0, H - 0.01))
    box('cr_mid', (2 * px, 0.035, 0.035), (0, 0, 1.15), rw, bevel=0.006, grain=0)
    o = box('cr_panel', (2 * px - 0.04, 0.02, 0.22), (0, 0, 0.32), R('carve_panel'), bevel=0.002, seg=1)
    fit_uv(o, 'XZ', u=(0, 2.0), v=(0.1, 0.9))
    for z in (0.3, 0.54):
        box(f'cr_rail{z}', (2 * px, 0.035, 0.025), (0, 0, z), rw, bevel=0.005, grain=0)
    # 长衫：搭在搭脑上，前后垂下，两袖顺着横杆
    zt = H - 0.035
    def L(x):
        e = abs(x)
        return 0.32 + 0.78 / (1 + math.exp((e - 0.27) / 0.03))
    def fn(u, v):
        x = -0.46 + 0.92 * u
        t = v * 2 - 1
        Lx = L(x)
        s = abs(t) * Lx
        if s < 0.05:
            z = zt + 0.03 * math.cos(s / 0.05 * math.pi / 2)
            y = math.copysign(0.03 * math.sin(s / 0.05 * math.pi / 2), t)
        else:
            z = zt - (s - 0.05)
            y = math.copysign(0.03 + 0.06 * ((s - 0.05) / 1.0) ** 1.5, t)
        y += 0.012 * math.sin(u * math.pi * 9) * min(1, s * 3)
        return (x, y, z)
    surf('cr_robe', fn, 20, 26, R('robe'), uvs=(1, 1))
    export('qj_clothes_rack')


# ============================================================================ 20 绣架
def embroidery_stand():
    M = std_mats()
    rw = R('hongmu')
    W, D = 0.9, 0.6
    fz = 0.74
    tilt = math.radians(20)
    for sx in (-1, 1):
        x = sx * 0.38
        box(f'es_foot{sx}', (0.05, D, 0.05), (x, 0, 0), rw, bevel=0.01, grain=1)
        for sy in (-1, 1):
            bar(f'es_leg{sx}{sy}', (x, sy * 0.24, 0.04), (x, sy * 0.06, fz - 0.04), 0.035, 0.035, rw, bevel=0.005)
        box(f'es_head{sx}', (0.05, 0.2, 0.04), (x, 0, fz - 0.06), rw, bevel=0.006, grain=1)
    box('es_stretch', (0.72, 0.03, 0.03), (0, 0, 0.18), rw, bevel=0.005, grain=0)
    # 绷子：前后两根圆轴 + 左右两根扁撑，绷面
    objs = []
    for sy in (-1, 1):
        objs.append(cyl(f'es_roller{sy}', 0.022, 0.88, (0, sy * 0.25, 0), rw, seg=14, axis='X'))
        for sx in (-1, 1):
            objs.append(cyl(f'es_cap{sy}{sx}', 0.028, 0.02, (sx * 0.45, sy * 0.25, 0), rw, seg=14, axis='X'))
    for sx in (-1, 1):
        objs.append(box(f'es_side{sx}', (0.04, 0.6, 0.016), (sx * 0.4, 0, -0.008), rw, bevel=0.004, grain=1))
        for sy in (-1, 1):
            objs.append(box(f'es_peg{sx}{sy}', (0.012, 0.012, 0.05), (sx * 0.4, sy * 0.22, -0.025), rw, bevel=0.002))
    objs.append(quad('es_silk', 0.74, 0.48, (0, 0, 0.02), R('peony'), plane='XY'))
    for sx in (-1, 1):   # 绷边的线
        objs.append(rod(f'es_lace{sx}', (sx * 0.37, -0.22, 0.02), (sx * 0.39, 0.22, 0.0), 0.002, R('creamsilk'), seg=4))
    # 一根针 + 线
    objs.append(rod('es_needle', (0.05, -0.03, 0.022), (0.1, -0.06, 0.022), 0.0012, M['iron'], seg=4))
    objs.append(rod('es_thread', (0.05, -0.03, 0.022), (-0.02, 0.0, 0.021), 0.001, R('coral'), seg=3))
    xf(objs, Matrix.Translation((0, 0, fz)) @ Matrix.Rotation(tilt, 4, 'X'))
    # 线团盘：挂在右侧
    lathe('es_tray', [(0.0, 0.0), (0.07, 0.0), (0.075, 0.02), (0.07, 0.02), (0.065, 0.004), (0.0, 0.004)], R('blacklac'), seg=16, at=(0.15, 0.0, 0.21))
    for k, hexc in enumerate(('#C2303A', '#E0A030', '#2E6E8E', '#4E8A3A', '#E7C8C8')):
        a = TAU * k / 5
        cyl(f'es_spool{k}', 0.014, 0.012, (0.15 + 0.04 * math.cos(a), 0.04 * math.sin(a), 0.214), flat_col(f'silk{k}', hexc, 0.5), seg=10, bevel=0.003)
    export('qj_embroidery_stand')


# ============================================================================ 21 小床
def child_bed():
    M = std_mats()
    rw = R('hongmu')
    W, D = 1.4, 0.9
    fx, fy = W / 2, D / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'cb_post{sx}{sy}', (0.05, 0.05, 0.86), (sx * (fx - 0.025), sy * (fy - 0.025), 0), rw, bevel=0.006, grain=2)
            lathe(f'cb_finial{sx}{sy}', [(0.0, 0.0), (0.026, 0.0), (0.03, 0.012), (0.02, 0.025), (0.008, 0.04), (0.0, 0.042)], M['gold'], seg=10, at=(sx * (fx - 0.025), sy * (fy - 0.025), 0.86))
    box('cb_frame', (W - 0.02, D - 0.02, 0.07), (0, 0, 0.33), rw, bevel=0.008, grain=0)
    carve_apron('cb_apron_f', W - 0.1, 0.33, 0.2, 0.26, -fy + 0.02, th=0.016, drop=0.02)
    box('cb_mattress', (W - 0.08, D - 0.08, 0.05), (0, 0, 0.4), R('creamsilk'), bevel=0.02, seg=2, grain=0)
    # 围栏：后、两头高 0.75，前面只有两头一小段
    def rail_run(prefix, p0, p1, z0=0.45, z1=0.75, step=0.09):
        p0, p1 = Vector(p0), Vector(p1)
        L = (p1 - p0).length; d = (p1 - p0).normalized()
        c = (p0 + p1) / 2
        rot = Matrix.Translation((c.x, c.y, 0)) @ Matrix.Rotation(math.atan2(d.y, d.x), 4, 'Z')
        objs = [box(f'{prefix}_top', (L, 0.03, 0.03), (0, 0, z1 - 0.03), rw, bevel=0.006, grain=0),
                box(f'{prefix}_low', (L, 0.025, 0.02), (0, 0, z0), rw, bevel=0.004, grain=0)]
        n = max(2, int(L / step))
        for i in range(1, n):
            x = -L / 2 + L * i / n
            objs.append(box(f'{prefix}_bal{i}', (0.014, 0.014, z1 - z0 - 0.03), (x, 0, z0 + 0.02), rw, bevel=0, grain=2))
        objs.append(box(f'{prefix}_mid', (L, 0.016, 0.014), (0, 0, (z0 + z1) / 2), rw, bevel=0, grain=0))
        xf(objs, rot)
    rail_run('cb_rb', (-fx + 0.05, fy - 0.025), (fx - 0.05, fy - 0.025))
    for sx in (-1, 1):
        rail_run(f'cb_rs{sx}', (sx * (fx - 0.025), -fy + 0.05), (sx * (fx - 0.025), fy - 0.05))
        rail_run(f'cb_rf{sx}', (sx * (fx - 0.05), -fy + 0.025), (sx * (fx - 0.38), -fy + 0.025), z1=0.62)
    # 花被叠在床尾、虎头枕
    box('cb_quilt', (0.36, D - 0.16, 0.12), (fx - 0.26, 0.0, 0.445), R('floral_q'), bevel=0.04, seg=3, grain=1)
    box('cb_quilt2', (0.33, D - 0.2, 0.06), (fx - 0.26, 0.0, 0.565), R('goldsilk'), bevel=0.025, seg=3, grain=1)
    pz = 0.445
    box('cb_pillow', (0.16, 0.3, 0.1), (-fx + 0.17, 0.0, pz), flat_col('tiger', '#D98A2B', 0.7), bevel=0.04, seg=3)
    for sy in (-1, 1):
        box(f'cb_pillow_ear{sy}', (0.04, 0.04, 0.03), (-fx + 0.17, sy * 0.1, pz + 0.09), flat_col('tiger', '#D98A2B', 0.7), bevel=0.012, seg=2)
        cyl(f'cb_pillow_eye{sy}', 0.016, 0.006, (-fx + 0.252, sy * 0.05, pz + 0.065), R('ink'), seg=10, axis='X')
    for k in range(3):
        box(f'cb_pillow_stripe{k}', (0.012, 0.2, 0.004), (-fx + 0.13 + k * 0.03, 0, pz + 0.099), R('ink'), bevel=0)
    cyl('cb_pillow_nose', 0.014, 0.006, (-fx + 0.252, 0.0, pz + 0.038), flat_col('nose', '#B3261E', 0.6), seg=10, axis='X')
    export('qj_child_bed')


# ============================================================================ 22 影壁
def screen_wall():
    M = std_mats()
    hb, bg = R('hanbaiyu'), R('brick_gray')
    W = 3.0
    # 须弥座
    steps = [(W, 0.6, 0.0, 0.1), (W - 0.08, 0.55, 0.1, 0.06), (W - 0.18, 0.47, 0.16, 0.18), (W - 0.08, 0.55, 0.34, 0.06), (W - 0.02, 0.58, 0.4, 0.08)]
    for k, (w, d, z, h) in enumerate(steps):
        o = box(f'sw_base{k}', (w, d, h), (0, 0, z), hb, bevel=0.012, grain=0)
    o = box('sw_waist_carve', (W - 0.18, 0.004, 0.14), (0, -0.237, 0.18), R('carve'), bevel=0)
    fit_uv(o, 'XZ', u=(0, (W - 0.18) / 0.56), v=(0, 1))
    # 墙身
    z0, z1 = 0.48, 2.25
    box('sw_body', (2.84, 0.42, z1 - z0), (0, 0, z0), bg, bevel=0.01, grain=0)
    for sy in (-1, 1):
        y = sy * 0.21
        # 白灰心子 + 砖框
        box(f'sw_heart{sy}', (2.0, 0.012, 1.24), (0, y + sy * 0.004 - sy * 0.0, 0.76), M['plaster'], bevel=0.0)
        for (w, h, x, z) in ((2.16, 0.08, 0, 0.68), (2.16, 0.08, 0, 2.0), (0.08, 1.4, -1.04, 0.68), (0.08, 1.4, 1.04, 0.68)):
            box(f'sw_frame{sy}{x}{z}', (w, 0.03, h), (x, y + sy * 0.012, z), bg, bevel=0.008)
        for sx in (-1, 1):
            for sz, zc in ((1, 0.76), (-1, 2.0)):
                cx = sx * 1.0
                pts = [(cx, zc), (cx - sx * 0.28, zc), (cx, zc + sz * 0.28)]
                prism(f'sw_corner{sy}{sx}{sz}', pts, 0.016, bg, at=(0, y + sy * 0.008, 0), bevel=0.0)
        # 斗方福字：转 45°
        f = quad(f'sw_fu{sy}', 0.5, 0.5, (0, 0, -0.25), R('fu'))
        f.data.transform(Matrix.Translation((0, y + sy * 0.0195, 1.38)) @ Matrix.Rotation(math.pi / 4, 4, 'Y') @ Matrix.Rotation(math.pi if sy > 0 else 0, 4, 'Z'))
        box(f'sw_fu_frame{sy}', (0.56, 0.008, 0.56), (0, y + sy * 0.014, 1.1), R('hongmu'), bevel=0.0).data.transform(
            Matrix.Translation((0, 0, 1.38)) @ Matrix.Rotation(math.pi / 4, 4, 'Y') @ Matrix.Translation((0, 0, -1.38)))
    # 两头砖柱
    for sx in (-1, 1):
        box(f'sw_pier{sx}', (0.2, 0.46, z1 - z0), (sx * 1.32, 0, z0), bg, bevel=0.01, grain=2)
    # 檐下砖砌冰盘檐（层层挑出）
    for k, (w, d, h) in enumerate(((2.92, 0.46, 0.06), (2.96, 0.5, 0.05), (3.0, 0.54, 0.05))):
        box(f'sw_cornice{k}', (w, d, h), (0, 0, z1 + sum(x[2] for x in ((2.92, 0.46, 0.06), (2.96, 0.5, 0.05), (3.0, 0.54, 0.05))[:k])), bg, bevel=0.006, grain=0)
    rz = z1 + 0.16
    # 屋顶：两坡，底瓦面 + 一垄垄筒瓦
    top, eave_y, eave_z = 2.7, 0.3, rz
    pts = [(-eave_y, eave_z), (eave_y, eave_z), (eave_y, eave_z + 0.04), (0.0, top), (-eave_y, eave_z + 0.04)]
    prism('sw_roof', pts, W, R('tile_roof'), plane='YZ', bevel=0.0)
    n = 22
    for i in range(n + 1):
        x = -W / 2 + 0.06 + (W - 0.12) * i / n
        for sy in (-1, 1):
            rod(f'sw_tile{i}{sy}', (x, sy * (eave_y + 0.01), eave_z + 0.05), (x, sy * 0.02, top + 0.005), 0.025, R('tile_gray'), seg=6)
            cyl(f'sw_wadang{i}{sy}', 0.03, 0.012, (x, sy * (eave_y + 0.012), eave_z + 0.05), R('tile_gray'), seg=8, axis='Y')
    # 正脊 + 两头蝎子尾
    box('sw_ridge', (W - 0.04, 0.12, 0.1), (0, 0, top - 0.04), R('tile_gray'), bevel=0.012, grain=0)
    for sx in (-1, 1):
        pts = [(0.0, 0.0), (0.12, 0.0), (0.18, 0.12), (0.14, 0.2), (0.1, 0.12), (0.0, 0.1)]
        prism(f'sw_ridge_end{sx}', [(sx * p[0], p[1]) for p in pts], 0.1, R('tile_gray'), at=(sx * (W / 2 - 0.18), 0, top - 0.04), bevel=0.005)
    export('qj_screen_wall')


# ============================================================================ 23 红漆柱
def red_column():
    M = std_mats()
    hb = R('hanbaiyu')
    box('rc_plinth', (0.3, 0.3, 0.06), (0, 0, 0), hb, bevel=0.012)
    lathe('rc_drum', [(0.0, 0.06), (0.14, 0.06), (0.148, 0.09), (0.145, 0.13), (0.132, 0.16), (0.125, 0.17), (0.0, 0.17)], hb, seg=32)
    shaft = [(0.12, 0.17), (0.118, 1.5), (0.112, 2.7)]
    lathe('rc_shaft', shaft, R('redlac'), seg=24)
    cai = [(0.112, 2.7), (0.111, 2.95)]
    lathe('rc_caihua', cai, R('caihua'), seg=24, tile=0.25)
    lathe('rc_cap', [(0.0, 2.95), (0.12, 2.95), (0.13, 2.965), (0.13, 3.0), (0.0, 3.0)], R('redlac'), seg=24)
    lathe('rc_ring0', [(0.113, 2.69), (0.121, 2.695), (0.121, 2.705), (0.113, 2.71)], M['gold'], seg=24)
    export('qj_red_column')


# ============================================================================ 24 宫灯（原点在顶部挂点，往下垂）
def palace_lantern():
    M = std_mats()
    rw = R('hongmu')
    r_in = 0.12
    def hexagon(r, z):
        return [(r * math.cos(TAU * k / 6 + math.pi / 6), r * math.sin(TAU * k / 6 + math.pi / 6)) for k in range(6)]
    top_z, bot_z = -0.14, -0.5
    # 挂钩、提梁
    ring('pl_hook', 0.012, 0.016, 0.005, R('brass'), seg=10, at=(0, 0, -0.016), axis='Y')
    rod('pl_stem', (0, 0, -0.03), (0, 0, -0.07), 0.006, R('brass'), seg=6)
    lathe('pl_knob', [(0.0, -0.07), (0.025, -0.075), (0.03, -0.085), (0.02, -0.095), (0.0, -0.096)], M['gold'], seg=12)
    # 顶盖：六角两层 + 檐
    prism('pl_cap0', hexagon(0.1, 0), 0.03, rw, plane='XY', at=(0, 0, -0.125), bevel=0.004)
    prism('pl_cap1', hexagon(0.15, 0), 0.03, rw, plane='XY', at=(0, 0, top_z - 0.01), bevel=0.005)
    o = prism('pl_capband', hexagon(0.152, 0), 0.016, R('carve'), plane='XY', at=(0, 0, top_z + 0.002), bevel=0.0)
    # 灯身：六根立柱 + 六片绢
    pts = hexagon(r_in, 0)
    for k in range(6):
        x, y = pts[k]
        box(f'pl_post{k}', (0.018, 0.018, top_z - bot_z), (x, y, bot_z), rw, bevel=0.003, grain=2)
        x2, y2 = pts[(k + 1) % 6]
        cx, cy = (x + x2) / 2, (y + y2) / 2
        a = math.atan2(y2 - y, x2 - x)
        q = quad(f'pl_silk{k}', r_in - 0.012, top_z - bot_z - 0.03, (0, 0, bot_z + 0.015), R('lsilk'))
        q.data.transform(Matrix.Translation((cx * 0.985, cy * 0.985, 0)) @ Matrix.Rotation(a, 4, 'Z'))
        for z in (top_z - 0.02, bot_z + 0.008):
            b = box(f'pl_rail{k}{z:.2f}', (r_in, 0.012, 0.012), (0, 0, z), rw, bevel=0.0)
            b.data.transform(Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(a, 4, 'Z'))
        # 龙头挑 + 角穗
        ox, oy = math.cos(TAU * k / 6 + math.pi / 6), math.sin(TAU * k / 6 + math.pi / 6)
        p0 = Vector((ox * 0.14, oy * 0.14, top_z))
        p1 = Vector((ox * 0.2, oy * 0.2, top_z + 0.04))
        rod(f'pl_dragon{k}', p0, p1, 0.011, M['gold'], seg=6, r2=0.006)
        lathe(f'pl_dragon_head{k}', [(0.0, -0.012), (0.012, -0.006), (0.012, 0.006), (0.0, 0.014)], M['gold'], seg=6, at=tuple(p1))
        rod(f'pl_tcord{k}', p1 - Vector((0, 0, 0.012)), p1 - Vector((0, 0, 0.08)), 0.0025, R('tassel'), seg=4)
        lathe(f'pl_tbead{k}', [(0.0, -0.008), (0.008, 0.0), (0.0, 0.008)], M['gold'], seg=6, at=tuple(p1 - Vector((0, 0, 0.085))))
        lathe(f'pl_tassel{k}', [(0.0, 0.0), (0.008, 0.0), (0.018, -0.13), (0.0, -0.135)], R('tassel'), seg=8, at=tuple(p1 - Vector((0, 0, 0.092))))
    # 底座 + 大穗
    prism('pl_base0', hexagon(0.14, 0), 0.03, rw, plane='XY', at=(0, 0, bot_z - 0.03), bevel=0.005)
    lathe('pl_base1', [(0.0, bot_z - 0.03), (0.08, bot_z - 0.03), (0.05, bot_z - 0.06), (0.0, bot_z - 0.065)], rw, seg=12)
    lathe('pl_bbead', [(0.0, -0.014), (0.014, 0.0), (0.0, 0.014)], M['gold'], seg=8, at=(0, 0, bot_z - 0.08))
    lathe('pl_btassel', [(0.0, 0.0), (0.016, 0.0), (0.035, -0.11), (0.0, -0.115)], R('tassel'), seg=12, at=(0, 0, bot_z - 0.09))
    export('qj_palace_lantern')


ALL = {f.__name__: f for f in (canopy_bed, taishi_chair, eight_table, long_altar, scroll_couplets, curio_shelf, screen_carved, dresser,
                                tall_cabinet, bookshelf, study_desk, round_stool, side_table, fish_vat, rockery, bonsai_stand,
                                stone_table_set, chess_table, clothes_rack, embroidery_stand, child_bed, screen_wall, red_column, palace_lantern)}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (args or list(ALL)):
        reset()
        random.seed(name)
        ALL[name]()
