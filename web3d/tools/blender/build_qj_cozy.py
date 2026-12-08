"""让屋子有人气的软装和小摆设：被褥、地席地毯、蒲团、盆花、茶具果盘、书、灯台、针线笸箩、玩具、挂轴、花池、葫芦架。
每件一个函数，导出 public/models/qj_<id>.glb。

用法（在 web3d/ 下）：
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_cozy.py                 # 全部
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_cozy.py -- quilt_stack orchid
预览拼图：tools/blender/preview_qj.py（见文件头）。

约定同 build_qj_props.py：X 左右，Y 前后（正面朝 -Y，贴墙物件背面在 +Y），Z 向上；原点在底面中心。
蓝印花布、绣片、栽绒毯、圆毯、草编圈、布老虎、山水画心都是程序贴图（tools/blender/tex/c_*.jpg），改了贴图代码要先删掉对应的 jpg。
灯台的纸罩是不透明浅米色，发光由代码加；灯罩中心高 1.05。
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, qj_lib
importlib.reload(qj_lib)
from qj_lib import *
import build_qj_props as BP
import build_qj_rich as RB
from build_qj_props import rod, bar, ring, surf, orient, xf, bounds, scene_objs, P
from build_qj_rich import R, coords, canvas, m_ell, m_seg, m_poly, m_rect, paint, fbm, vnoise, blur, _save, fit_uv, quad, blob, vase, prof_len

TAU = math.pi * 2


def _tex_path(name):
    return os.path.join(CACHE, name + '.jpg')


# ============================================================================ 程序贴图
def tex_lanyin(name='c_lanyin', S=256):
    """蓝印花布：靛蓝底，白色四瓣小花错行排列，花间小白点，刻版边缘有点破。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    img = canvas(S, S, (0.10, 0.17, 0.34))
    img *= (0.88 + 0.2 * fbm(S, S, 3, 8, 3))[..., None]
    white = (0.86, 0.86, 0.80)
    brk = np.clip(fbm(S, S, 11, 32, 2) * 1.6 - 0.2, 0, 1)        # 防染浆不匀
    m = np.zeros((S, S), np.float32)
    step = 64
    for row in range(5):
        for col in range(5):
            cx = col * step + (row % 2) * step / 2
            cy = row * step
            for dx in (-S, 0, S):
                for dy in (-S, 0, S):
                    x, y = cx + dx, cy + dy
                    if x < -30 or x > S + 30 or y < -30 or y > S + 30: continue
                    for a in range(4):
                        ang = a * math.pi / 2 + math.pi / 4
                        m = np.maximum(m, m_ell(xx, yy, x + 9 * math.cos(ang), y + 9 * math.sin(ang), 8, 4.5, ang=ang, soft=1.2))
                    m = np.maximum(m, m_ell(xx, yy, x, y, 3, 3) * 0.0)
                    # 小点
                    m = np.maximum(m, m_ell(xx, yy, x + step / 2, y, 2.6, 2.6))
                    m = np.maximum(m, m_ell(xx, yy, x + step / 4, y + step / 2 - 6, 2.0, 2.0))
                    m = np.maximum(m, m_ell(xx, yy, x - step / 4, y + step / 2 - 6, 2.0, 2.0))
    # 花心留蓝
    paint(img, m * (0.75 + 0.25 * brk), white)
    for row in range(5):
        for col in range(5):
            cx = col * step + (row % 2) * step / 2; cy = row * step
            for dx in (-S, 0, S):
                for dy in (-S, 0, S):
                    paint(img, m_ell(xx, yy, cx + dx, cy + dy, 2.5, 2.5), (0.12, 0.19, 0.36))
    img *= (0.94 + 0.06 * np.sin(xx * 2.2) * np.sin(yy * 2.2))[..., None]   # 布纹
    return _save(name, img)


def tex_embroid(name='c_embroid', S=256):
    """枕顶绣片：深红缎底、金线圆框、粉牡丹绿叶。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    img = canvas(S, S, (0.48, 0.08, 0.07))
    img *= (0.9 + 0.12 * fbm(S, S, 5, 6, 2))[..., None]
    c = S / 2
    rr = np.sqrt((xx - c) ** 2 + (yy - c) ** 2)
    paint(img, np.clip(4 - np.abs(rr - 108), 0, 1), (0.85, 0.66, 0.28))
    paint(img, np.clip(2 - np.abs(rr - 98), 0, 1), (0.85, 0.66, 0.28))
    for ang in (0.5, 1.9, 3.3, 4.6, 5.8):
        lx, ly = c + 58 * math.cos(ang), c + 58 * math.sin(ang)
        paint(img, m_ell(xx, yy, lx, ly, 30, 13, ang=ang, soft=2), (0.22, 0.46, 0.26))
        paint(img, m_seg(xx, yy, (c, c), (lx, ly), 1.5), (0.3, 0.55, 0.3))
    for r, col in ((52, (0.86, 0.42, 0.5)), (40, (0.94, 0.6, 0.66)), (28, (0.9, 0.45, 0.52)), (17, (0.98, 0.75, 0.78))):
        lob = r * (1 + 0.12 * np.cos(6 * np.arctan2(yy - c, xx - c)))
        paint(img, np.clip(lob - rr, 0, 1.5) / 1.5, col)
    paint(img, m_ell(xx, yy, c, c, 8, 8), (0.92, 0.75, 0.3))
    img *= (0.92 + 0.08 * np.sin((xx + yy) * 1.4))[..., None]          # 丝线走向
    return _save(name, img)


def tex_coil(name='c_coil', S=256):
    """蒲团草编：横向一根根草秆，四道一组的盘绕圈，圈与圈之间是暗缝，缝上有斜扎的草绳。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    rng = np.random.default_rng(8)
    xx, yy = coords(S, S)
    band = (yy % 64) / 64
    k = 0.55 + 0.45 * np.sin(band * math.pi) ** 0.6
    fib = np.zeros((S, S), np.float32)
    rows = rng.random(S).astype(np.float32)
    fib += rows[yy.astype(int)] * 0.25
    fib += 0.12 * np.sin(xx * 0.25 + rows[yy.astype(int)] * 30)
    col = np.array([0.78, 0.64, 0.38], np.float32)
    img = col * (k * (0.85 + fib))[..., None]
    var = fbm(S, S, 9, 4, 2)
    img *= (0.85 + 0.25 * var)[..., None]
    # 扎绳：每圈缝上一排斜短线
    for r in range(4):
        y0 = r * 64
        for i in range(10):
            x0 = i * S / 10 + (r % 2) * S / 20
            for dy in (0, S):
                paint(img, m_seg(xx, yy, (x0 - 5, y0 - 9 + dy), (x0 + 5, y0 + 9 + dy), 2.6), (0.6, 0.47, 0.26), 0.9)
    return _save(name, img)


def tex_tiger(name='c_tiger', S=256):
    """布老虎：橘黄布，黑色粗细不匀的波浪条纹。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    img = canvas(S, S, (0.90, 0.56, 0.12))
    img *= (0.92 + 0.1 * fbm(S, S, 2, 6, 2))[..., None]
    ph = xx / S * 5 + 0.12 * np.sin(yy / S * TAU * 2) + 0.05 * np.sin(yy / S * TAU * 5)
    s = np.abs(np.sin(ph * math.pi))
    w = 0.86 + 0.08 * np.sin(yy / S * TAU * 3)
    paint(img, np.clip((s - w) * 20, 0, 1), (0.08, 0.06, 0.05))
    return _save(name, img)


def tex_rug_wool(name='c_rug_wool', W=1024, H=732):
    """栽绒地毯：深红地、靛蓝边框（卷草小花）、中间八瓣团花、四角角隅纹。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    RED, DRED = (0.50, 0.10, 0.08), (0.36, 0.06, 0.05)
    BLUE, DBLUE = (0.13, 0.19, 0.38), (0.08, 0.11, 0.24)
    CREAM, GOLD = (0.86, 0.78, 0.6), (0.80, 0.60, 0.26)
    img = canvas(W, H, RED)
    img *= (0.88 + 0.22 * fbm(W, H, 4, 3, 3))[..., None]          # 抽绒色差（abrash）
    e = np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(yy, H - 1 - yy))
    paint(img, (e < 16).astype(np.float32), DBLUE)
    paint(img, ((e >= 16) & (e < 22)).astype(np.float32), CREAM)
    paint(img, ((e >= 22) & (e < 96)).astype(np.float32), BLUE)
    paint(img, ((e >= 96) & (e < 102)).astype(np.float32), CREAM)
    paint(img, ((e >= 102) & (e < 108)).astype(np.float32), DBLUE)
    # 边框里的卷草和小花：沿四条边各走一遍
    bm = ((e >= 26) & (e < 92)).astype(np.float32)
    mid = 59
    for horiz, fixed in ((True, mid), (True, H - 1 - mid), (False, mid), (False, W - 1 - mid)):
        L = W if horiz else H
        n = int(L / 70)
        for i in range(n + 1):
            t = i * L / n
            cx, cy = (t, fixed) if horiz else (fixed, t)
            paint(img, bm * m_ell(xx, yy, cx, cy, 16, 16), CREAM)
            paint(img, bm * m_ell(xx, yy, cx, cy, 10, 10), (0.7, 0.2, 0.12))
            paint(img, bm * m_ell(xx, yy, cx, cy, 4, 4), GOLD)
            t2 = t + L / n / 2
            for s in (-1, 1):
                if horiz: p, q = (t2 - 14, fixed + s * 16), (t2 + 14, fixed - s * 16)
                else: p, q = (fixed + s * 16, t2 - 14), (fixed - s * 16, t2 + 14)
                paint(img, bm * m_seg(xx, yy, p, q, 3.2), GOLD, 0.9)
    # 中心团花
    cx, cy = W / 2, H / 2
    th = np.arctan2(yy - cy, xx - cx)
    rr = np.sqrt(((xx - cx) / 1.12) ** 2 + (yy - cy) ** 2)
    def lobed(R0, n, amp): return np.clip((R0 * (1 + amp * np.cos(n * th)) - rr) / 1.5, 0, 1)
    paint(img, lobed(178, 8, 0.12), CREAM)
    paint(img, lobed(170, 8, 0.12), BLUE)
    paint(img, lobed(128, 8, 0.1), DRED)
    paint(img, lobed(120, 8, 0.1), (0.62, 0.14, 0.1))
    for k in range(8):
        a = k * TAU / 8
        paint(img, m_ell(xx, yy, cx + 98 * math.cos(a) * 1.12, cy + 98 * math.sin(a), 22, 10, ang=a), GOLD)
        a2 = a + TAU / 16
        paint(img, m_ell(xx, yy, cx + 148 * math.cos(a2) * 1.12, cy + 148 * math.sin(a2), 9, 9), CREAM)
    paint(img, lobed(62, 6, 0.15), CREAM)
    paint(img, lobed(54, 6, 0.15), BLUE)
    paint(img, lobed(26, 6, 0.0), GOLD)
    paint(img, lobed(12, 6, 0.0), DRED)
    # 角隅：四分之一团花
    for (qx, qy) in ((108, 108), (W - 109, 108), (108, H - 109), (W - 109, H - 109)):
        r2 = np.sqrt((xx - qx) ** 2 + (yy - qy) ** 2)
        fm = (e >= 108).astype(np.float32)
        paint(img, fm * np.clip((128 - r2) / 1.5, 0, 1), CREAM)
        paint(img, fm * np.clip((121 - r2) / 1.5, 0, 1), BLUE)
        paint(img, fm * np.clip((70 - r2) / 1.5, 0, 1), (0.62, 0.14, 0.1))
        paint(img, fm * np.clip((40 - r2) / 1.5, 0, 1), GOLD)
    # 地子上散点小花
    rng = np.random.default_rng(12)
    for i in range(7):
        for j in range(5):
            x = 170 + i * (W - 340) / 6; y = 165 + j * (H - 330) / 4
            if ((x - cx) / 1.12) ** 2 + (y - cy) ** 2 < 215 ** 2: continue
            if min(math.hypot(x - qx, y - qy) for qx in (108, W - 109) for qy in (108, H - 109)) < 150: continue
            for a in range(4):
                ang = a * math.pi / 2
                paint(img, m_ell(xx, yy, x + 8 * math.cos(ang), y + 8 * math.sin(ang), 7, 4, ang=ang), GOLD, 0.9)
            paint(img, m_ell(xx, yy, x, y, 3.5, 3.5), CREAM)
    # 绒头：细噪点 + 轻微模糊
    rng = np.random.default_rng(1)
    img *= (0.9 + 0.12 * rng.random((H, W)).astype(np.float32))[..., None]
    img = blur(img, 1)
    return _save(name, img)


def tex_rug_round(name='c_rug_round', S=512):
    """小圆毯：米黄地、蓝边、中心八瓣蓝花、一圈小花枝。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(S, S)
    c = S / 2
    BEIGE, BLUE, DBLUE, LBLUE = (0.86, 0.76, 0.55), (0.18, 0.28, 0.5), (0.11, 0.16, 0.32), (0.45, 0.56, 0.72)
    img = canvas(S, S, BEIGE)
    img *= (0.9 + 0.14 * fbm(S, S, 6, 4, 3))[..., None]
    rr = np.sqrt((xx - c) ** 2 + (yy - c) ** 2) / c
    th = np.arctan2(yy - c, xx - c)
    paint(img, (rr > 0.9).astype(np.float32), DBLUE)
    paint(img, ((rr > 0.86) & (rr <= 0.9)).astype(np.float32), BLUE)
    paint(img, np.clip((0.006 - np.abs(rr - 0.83)) * c, 0, 1), BLUE)
    # 边上小回纹点
    for k in range(36):
        a = k * TAU / 36
        paint(img, m_ell(xx, yy, c + 0.95 * c * math.cos(a), c + 0.95 * c * math.sin(a), 4, 4), (0.8, 0.7, 0.5))
    # 中心花
    lob = 0.3 * (1 + 0.22 * np.abs(np.cos(4 * th)))
    paint(img, np.clip((lob - rr) * c / 1.5, 0, 1), BLUE)
    lob = 0.2 * (1 + 0.25 * np.abs(np.cos(4 * th + math.pi / 4)))
    paint(img, np.clip((lob - rr) * c / 1.5, 0, 1), LBLUE)
    paint(img, np.clip((0.08 - rr) * c / 1.5, 0, 1), DBLUE)
    paint(img, np.clip((0.035 - rr) * c / 1.5, 0, 1), (0.8, 0.62, 0.3))
    # 一圈花枝
    for k in range(8):
        a = k * TAU / 8 + TAU / 16
        x, y = c + 0.6 * c * math.cos(a), c + 0.6 * c * math.sin(a)
        paint(img, m_seg(xx, yy, (c + 0.38 * c * math.cos(a), c + 0.38 * c * math.sin(a)), (x, y), 2), (0.35, 0.45, 0.4))
        for s in (-1, 1):
            la = a + s * 0.9
            paint(img, m_ell(xx, yy, x - 0.08 * c * math.cos(a) + 16 * math.cos(la), y - 0.08 * c * math.sin(a) + 16 * math.sin(la), 13, 5, ang=la), (0.35, 0.48, 0.42))
        for p in range(5):
            pa = p * TAU / 5 + a
            paint(img, m_ell(xx, yy, x + 9 * math.cos(pa), y + 9 * math.sin(pa), 8, 6, ang=pa), BLUE)
        paint(img, m_ell(xx, yy, x, y, 4, 4), (0.85, 0.7, 0.4))
        a2 = a + TAU / 16
        paint(img, m_ell(xx, yy, c + 0.72 * c * math.cos(a2), c + 0.72 * c * math.sin(a2), 6, 6), LBLUE)
    rng = np.random.default_rng(3)
    img *= (0.92 + 0.1 * rng.random((S, S)).astype(np.float32))[..., None]
    return _save(name, blur(img, 1))


def tex_landscape(name='c_landscape', W=320, H=800):
    """立轴整幅（含装裱）：浅绿灰绫天头地头、两道惊燕、旧纸画心上的淡墨山水（远山、主峰、松、茅亭、小舟、题款印章）。"""
    path = _tex_path(name)
    if os.path.exists(path): return path
    xx, yy = coords(W, H)
    MOUNT, MOUNT_DK, BORDER = (0.72, 0.74, 0.66), (0.5, 0.55, 0.5), (0.66, 0.56, 0.36)
    img = canvas(W, H, MOUNT)
    img *= (0.94 + 0.06 * fbm(W, H, 2, 10, 2))[..., None]
    # 天头深一点的绫、惊燕
    paint(img, m_rect(xx, yy, 0, 0, W, 150), MOUNT_DK, 0.35)
    for x in (W * 0.36, W * 0.64):
        paint(img, m_rect(xx, yy, x - 5, 0, x + 5, 150), (0.82, 0.8, 0.7))
        paint(img, m_rect(xx, yy, x - 5, 0, x + 5, 150) * np.clip(np.abs(xx - x) - 3.5, 0, 1), BORDER, 0.6)
    # 画心
    x0, x1, y0, y1 = 26, W - 26, 170, H - 110
    paint(img, m_rect(xx, yy, x0 - 4, y0 - 4, x1 + 4, y1 + 4), BORDER)
    pm = m_rect(xx, yy, x0, y0, x1, y1)
    paper = np.array((0.86, 0.80, 0.65), np.float32) * (0.9 + 0.12 * fbm(W, H, 7, 5, 4))[..., None]
    img = img * (1 - pm[..., None]) + paper * pm[..., None]
    ph = y1 - y0
    INK = (0.16, 0.16, 0.15)
    tex_hi = fbm(W, H, 33, 24, 3)
    def ridge(base, amp, seed, peaks=()):
        r = H * 0 + base + amp * (fbm(W, 1, seed, 4, 3)[0] - 0.5) * 2
        for (px, ph_, pw) in peaks:
            r = r - ph_ * np.exp(-((xx[0] - px) / pw) ** 2)
        return r[None, :]
    def mountain(rg, fade, a, col=INK, hard=2.0):
        d = yy - rg
        m = np.clip(d / hard, 0, 1) * np.clip(1 - d / fade, 0, 1) ** 1.3
        m = m * (0.55 + 0.6 * tex_hi) * pm
        paint(img, np.clip(m, 0, 1), col, a)
        edge = np.clip(1 - np.abs(d - 1.5) / 1.5, 0, 1) * pm
        paint(img, edge, col, a * 0.9)
    # 远山（淡、带一点花青）
    mountain(ridge(y0 + ph * 0.33, 12, 41, ((x1 - 60, 40, 40),)), 70, 0.28, (0.3, 0.38, 0.42), hard=3)
    # 主峰：左边高耸
    mountain(ridge(y0 + ph * 0.5, 14, 42, ((x0 + 80, ph * 0.36, 46), (x0 + 140, ph * 0.22, 30))), 150, 0.55)
    # 右侧中景坡
    mountain(ridge(y0 + ph * 0.62, 10, 43, ((x1 - 50, 50, 50),)), 90, 0.45)
    # 近景石坡
    mountain(ridge(y0 + ph * 0.86, 8, 44, ((x0 + 50, 40, 60),)), 60, 0.75)
    # 松树几棵：干 + 墨点叶
    rng = np.random.default_rng(6)
    for (tx, ty, th_) in ((x0 + 40, y0 + ph * 0.86, 70), (x0 + 62, y0 + ph * 0.87, 56), (x0 + 22, y0 + ph * 0.88, 48)):
        paint(img, m_seg(xx, yy, (tx, ty), (tx + 4, ty - th_), 1.6) * pm, INK, 0.85)
        for _ in range(9):
            cy_ = ty - th_ * rng.uniform(0.45, 1.0)
            paint(img, m_ell(xx, yy, tx + rng.uniform(-12, 14), cy_, rng.uniform(5, 9), 2.6, soft=1.5) * pm, INK, 0.75)
    # 茅亭
    px, py = x0 + 96, y0 + ph * 0.84
    paint(img, m_poly(xx, yy, [(px - 13, py - 16), (px + 13, py - 16), (px, py - 27)]) * pm, INK, 0.7)
    for dx in (-8, 8):
        paint(img, m_seg(xx, yy, (px + dx, py - 16), (px + dx, py), 0.9) * pm, INK, 0.7)
    # 水面小舟
    bx, by = x0 + 170, y0 + ph * 0.74
    paint(img, m_ell(xx, yy, bx, by, 12, 2.2) * (yy > by) * pm, INK, 0.8)
    paint(img, m_seg(xx, yy, (bx + 2, by), (bx + 2, by - 9), 0.7) * pm, INK, 0.7)
    paint(img, np.clip(1 - np.abs(yy - (by + 5)) / 0.8, 0, 1) * (np.abs(xx - bx) < 22) * pm, INK, 0.25)
    # 题款（右上一列小字）+ 印章
    for k in range(10):
        paint(img, m_rect(xx, yy, x1 - 22, y0 + 18 + k * 12, x1 - 14, y0 + 26 + k * 12) * (0.5 + 0.5 * tex_hi), INK, 0.8)
    paint(img, m_rect(xx, yy, x1 - 24, y0 + 145, x1 - 12, y0 + 157), (0.72, 0.16, 0.1))
    paint(img, m_rect(xx, yy, x1 - 22, y0 + 147, x1 - 14, y0 + 155) * (tex_hi > 0.5), (0.86, 0.75, 0.6), 0.6)
    # 旧：边缘发黄
    img *= (1 - 0.08 * np.clip(1 - np.minimum(np.minimum(xx, W - xx), np.minimum(yy, H - yy)) / 20, 0, 1))[..., None]
    return _save(name, img)


# ============================================================================ 材质
def C(key):
    defs = {
        'satin_red': lambda: material('satin_red', derived('c_satin_red', 'g_red_brocade', tint=(1.05, 0.95, 0.95), gain=1.0, size=256), rough=0.55, tile=0.45),
        'lanyin': lambda: material('lanyin', tex_lanyin(), rough=0.85, tile=0.3),
        'coarse': lambda: material('coarse', derived('c_coarse', 'm_linen', tint=(1.0, 0.95, 0.84), size=256), rough=0.95, tile=0.35),
        'ochre': lambda: material('ochre', derived('c_ochre', 'm_linen', tint=(0.86, 0.64, 0.34), size=256), rough=0.9, tile=0.35),
        'embroid': lambda: material('embroid', tex_embroid(), rough=0.65),
        'coil': lambda: material('coil', tex_coil(), rough=0.92),
        'tiger': lambda: material('tiger', tex_tiger(), rough=0.85, tile=0.12),
        'rug_wool': lambda: material('rug_wool', tex_rug_wool(), rough=0.95),
        'rug_round': lambda: material('rug_round', tex_rug_round(), rough=0.95),
        'landscape': lambda: material('landscape', tex_landscape(), rough=0.85),
        'leaf_a': lambda: material('leaf_a', color=srgb('#4E7A36'), rough=0.7),
        'leaf_b': lambda: material('leaf_b', color=srgb('#3B6230'), rough=0.72),
        'leaf_c': lambda: material('leaf_c', color=srgb('#6E9142'), rough=0.68),
        'leaf_y': lambda: material('leaf_y', color=srgb('#8A9A48'), rough=0.7),
        'chrys_y': lambda: material('chrys_y', color=srgb('#E3AE36'), rough=0.7),
        'chrys_o': lambda: material('chrys_o', color=srgb('#D98A2A'), rough=0.7),
        'chrys_w': lambda: material('chrys_w', color=srgb('#EDE5CC'), rough=0.7),
        'chrys_c': lambda: material('chrys_c', color=srgb('#B07A24'), rough=0.8),
        'peony': lambda: material('peony_p', color=srgb('#DB6F8A'), rough=0.65),
        'peony_l': lambda: material('peony_l', color=srgb('#F0AAB8'), rough=0.65),
        'peony_d': lambda: material('peony_d', color=srgb('#B84A66'), rough=0.65),
        'stamen': lambda: material('stamen', color=srgb('#E6BE48'), rough=0.7),
        'orchid': lambda: material('orchid_f', color=srgb('#E6E2BE'), rough=0.6),
        'orchid_lip': lambda: material('orchid_lip', color=srgb('#B65A68'), rough=0.6),
        'orchid_leaf': lambda: material('orchid_leaf', color=srgb('#35592C'), rough=0.6),
        'plum': lambda: material('plum', color=srgb('#C42E3A'), rough=0.6),
        'plum_l': lambda: material('plum_l', color=srgb('#E05A64'), rough=0.6),
        'branch': lambda: material('branch', derived('c_branch', 'm_walnut_board', tint=(0.55, 0.45, 0.4), sat=0.5, gain=0.8, size=256), rough=0.9, tile=0.15),
        'pome': lambda: material('pome', color=srgb('#B8302A'), rough=0.45),
        'pome_dk': lambda: material('pome_dk', color=srgb('#8E2A22'), rough=0.5),
        'pome_fl': lambda: material('pome_fl', color=srgb('#E0462E'), rough=0.6),
        'peach': lambda: material('peach', color=srgb('#EBA88E'), rough=0.6),
        'peach_r': lambda: material('peach_r', color=srgb('#D9707A'), rough=0.6),
        'jujube': lambda: material('jujube', color=srgb('#8C2216'), rough=0.4),
        'zisha': lambda: R('zisha'),
        'shade': lambda: material('shade', derived('c_shade', 'm_linen', tint=(1.04, 0.98, 0.86), size=256), rough=0.9, tile=0.3),
        'oil': lambda: material('oil', color=srgb('#5A4020'), rough=0.1),
        'soil': lambda: material('soil', color=srgb('#4A3A2A'), rough=1.0),
        'thread_r': lambda: material('thread_r', color=srgb('#B2342C'), rough=0.85),
        'thread_b': lambda: material('thread_b', color=srgb('#3C5A8A'), rough=0.85),
        'thread_y': lambda: material('thread_y', color=srgb('#D9A640'), rough=0.85),
        'eye_w': lambda: material('eye_w', color=srgb('#EFE8D6'), rough=0.6),
        'eye_k': lambda: material('eye_k', color=srgb('#151210'), rough=0.4),
        'toy_red': lambda: material('toy_red', color=srgb('#BE3428'), rough=0.6),
        'toy_green': lambda: material('toy_green', color=srgb('#4C8A4A'), rough=0.6),
        'toy_yellow': lambda: material('toy_yellow', color=srgb('#E2B03A'), rough=0.6),
        'toy_blue': lambda: material('toy_blue', color=srgb('#3E6AA6'), rough=0.6),
        'drumskin': lambda: material('drumskin', color=srgb('#E8D6B0'), rough=0.7),
        'rose_r': lambda: material('rose_r', color=srgb('#C2303A'), rough=0.65),
        'rose_p': lambda: material('rose_p', color=srgb('#E688A0'), rough=0.65),
        'rose_y': lambda: material('rose_y', color=srgb('#EDC64E'), rough=0.65),
        'imp_p': lambda: material('imp_p', color=srgb('#E05C8C'), rough=0.65),
        'gourd_g': lambda: material('gourd_g', color=srgb('#8EA250'), rough=0.55),
        'gourd_flower': lambda: material('gourd_flower', color=srgb('#F2EEDC'), rough=0.7),
        'vine': lambda: material('vine', color=srgb('#5E7034'), rough=0.8),
    }
    return defs[key]()


LEAVES = ('leaf_a', 'leaf_b', 'leaf_c')


def leafmat(rng=random):
    return C(rng.choice(LEAVES))


# ============================================================================ 小工具
def soft_box(name, size, at, mat, r=0.03, n=(3, 2, 1), jit=0.004, seed=0, bulge=(0.006, 0.006, 0.01), pinch=(), pinch_d=0.006,
             rot=0.0, edge=(0.0, 0.35, 1.0)):
    """软的方块（被子、枕头、布头）：网格立方体，角倒圆，面鼓起，几道横向压缝（pinch，离底的高度），低频起伏。
    at=(cx,cy,z底)。"""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    r = min(r, hx * 0.95, hy * 0.95, hz * 0.95)
    def axis(h, k, extra=()):
        a = [-h + r * t for t in edge]
        mid = [-h + r + 2 * (h - r) * i / k for i in range(1, k)]
        b = [h - r * t for t in reversed(edge)]
        out = []
        for x in sorted(a + mid + b + list(extra)):
            if not out or x - out[-1] > 1e-4: out.append(x)
        return out
    xs, ys, zs = axis(hx, n[0]), axis(hy, n[1]), axis(hz, n[2], [p - hz for p in pinch])
    bm = bmesh.new(); V = {}
    def gv(i, j, k):
        key = (i, j, k)
        if key not in V: V[key] = bm.verts.new((xs[i], ys[j], zs[k]))
        return V[key]
    NX, NY, NZ = len(xs) - 1, len(ys) - 1, len(zs) - 1
    for i in range(NX):
        for j in range(NY):
            for k in (0, NZ):
                bm.faces.new((gv(i, j, k), gv(i + 1, j, k), gv(i + 1, j + 1, k), gv(i, j + 1, k)))
    for i in range(NX):
        for k in range(NZ):
            for j in (0, NY):
                bm.faces.new((gv(i, j, k), gv(i + 1, j, k), gv(i + 1, j, k + 1), gv(i, j, k + 1)))
    for j in range(NY):
        for k in range(NZ):
            for i in (0, NX):
                bm.faces.new((gv(i, j, k), gv(i, j + 1, k), gv(i, j + 1, k + 1), gv(i, j, k + 1)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    rng = random.Random(seed)
    ph = [rng.random() * TAU for _ in range(6)]
    lim = Vector((hx - r, hy - r, hz - r))
    for v in bm.verts:
        c = v.co.copy()
        q = Vector((max(-lim.x, min(lim.x, c.x)), max(-lim.y, min(lim.y, c.y)), max(-lim.z, min(lim.z, c.z))))
        d = c - q
        p = q + d.normalized() * r if d.length > 1e-9 else c
        ux, uy, uz = c.x / hx, c.y / hy, c.z / hz
        p.x += math.copysign(bulge[0], c.x) * max(0, 1 - uy * uy) * max(0, 1 - uz * uz) * abs(ux) ** 2
        p.y += math.copysign(bulge[1], c.y) * max(0, 1 - ux * ux) * max(0, 1 - uz * uz) * abs(uy) ** 2
        if c.z > 0: p.z += bulge[2] * max(0, 1 - ux * ux) * max(0, 1 - uy * uy)
        for pz in pinch:
            f = math.exp(-((c.z - (pz - hz)) / 0.007) ** 2)
            p.x -= math.copysign(pinch_d, c.x) * f * abs(ux) ** 4
            p.y -= math.copysign(pinch_d, c.y) * f * abs(uy) ** 4
        bottom = c.z < -hz + 1e-4
        p.x += jit * math.sin(9 * c.y + 13 * c.z + ph[0]) + jit * 0.5 * math.sin(21 * c.y - 17 * c.z + ph[3])
        p.y += jit * math.sin(8 * c.x + 12 * c.z + ph[1]) + jit * 0.5 * math.sin(19 * c.x + 23 * c.z + ph[4])
        if not bottom: p.z += jit * 0.8 * math.sin(10 * c.x + 7 * c.y + ph[2]) + jit * 0.4 * math.sin(25 * c.x - 18 * c.y + ph[5])
        v.co = p
    zmin = min(v.co.z for v in bm.verts)
    bmesh.ops.translate(bm, vec=Vector((0, 0, -zmin)), verts=bm.verts)
    place(bm, at, (0, 0, rot))
    return qj_lib._obj(name, bm, mat)


def frame(d, twist=0.0):
    """方向 d 的局部坐标系：(轴, 侧向, 面法线)；侧向尽量水平。"""
    dn = Vector(d).normalized()
    side = dn.cross(Vector((0, 0, 1)))
    if side.length < 1e-4: side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(dn).normalized()
    if twist:
        side, up = side * math.cos(twist) + up * math.sin(twist), up * math.cos(twist) - side * math.sin(twist)
    return dn, side, up


def leaf_s(name, p, d, L, w, mat, droop=0.25, fold=0.25, twist=0.0, nv=4, shape='lance', nu=2):
    """弯叶片（单面）：沿 d 长 L、宽 w，中脉对折 fold，顺着长度往下垂 droop（世界 -Z）。
    shape: lance 披针 / heart 心形 / oval 卵形 / strap 带状（兰叶）。"""
    p = Vector(p)
    dn, side, up = frame(d, twist)
    def width(v):
        if shape == 'heart': return w * 0.5 * (math.sin(math.pi * min(1.0, v * 0.92 + 0.08)) ** 0.6) * (1.0 + 0.3 * (1 - v) ** 3)
        if shape == 'oval': return w * 0.5 * math.sin(math.pi * v) ** 0.55
        if shape == 'strap': return w * 0.5 * (1 - v ** 3) * min(1.0, v * 8 + 0.3)
        return w * 0.5 * math.sin(math.pi * v) ** 0.8 * (1 - 0.3 * v)
    def fn(u, v):
        x = (u - 0.5) * 2
        wd = width(v)
        q = p + dn * (v * L) + side * (x * wd) + up * (abs(x) * wd * fold)
        q.z -= droop * L * v * v
        return tuple(q)
    return surf(name, fn, nu, nv, mat)


def star_flower(name, p, d, r, n, mat, layers=3, cup=0.6, inner=0.45, h=None, seed=0, shrink=0.22, lift=None):
    """放射状花（菊、凤仙、梅、葫芦花）：几层星形扇面，越往里越小越立。"""
    rng = random.Random(seed)
    h = h if h is not None else r * 0.5
    lift = lift if lift is not None else h / max(1, layers)
    bm = bmesh.new()
    for l in range(layers):
        rl = r * (1 - shrink * l)
        up = cup * (0.4 + 0.6 * l / max(1, layers - 1))
        c = bm.verts.new((0, 0, l * lift))
        off = rng.random() * TAU
        ring_v = []
        for i in range(2 * n):
            a = off + math.pi * i / n
            if i % 2 == 0:
                rr = rl * rng.uniform(0.88, 1.08)
                z = l * lift + rr * up
            else:
                rr = rl * inner
                z = l * lift + rr * up * 0.6
            ring_v.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), z)))
        for i in range(2 * n):
            bm.faces.new((c, ring_v[i], ring_v[(i + 1) % (2 * n)]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = qj_lib._obj(name, bm, mat, uv='own')
    return orient(o, p, d, roll=rng.random() * TAU)


def cup_flower(name, p, d, r, mats, layers=3, lobes=5, nu=20, h=None, seed=0, open_=1.0):
    """杯状重瓣花（牡丹、月季）：每层一圈波浪边的花瓣碗，里层小而立。mats 按层取。"""
    rng = random.Random(seed)
    out = []
    h = h if h is not None else r * 0.8
    for l in range(layers):
        t = l / max(1, layers - 1)
        rl = r * (1 - 0.55 * t)
        hl = h * (0.45 + 0.6 * t) / open_
        ph = rng.random() * TAU
        nl = lobes + l
        def fn(u, v, rl=rl, hl=hl, ph=ph, nl=nl, l=l):
            a = u * TAU
            sc = 0.82 + 0.18 * abs(math.sin(nl * a / 2 + ph)) ** 0.5
            rr = rl * v * sc
            z = hl * v ** 1.8 * (0.9 + 0.2 * math.sin(nl * a + ph)) + l * h * 0.08
            return (rr * math.cos(a), rr * math.sin(a), z)
        o = surf(f'{name}_l{l}', fn, nu, 2, mats[min(l, len(mats) - 1)])
        orient(o, p, d, roll=rng.random() * TAU)
        out.append(o)
    return out


def ball(name, r, at, mat, seg=12, rings=6, sz=1.0, sx=1.0, pinch=0.0):
    """球 / 扁球（at 是底部中心）；pinch>0 时顶上凹一点（橘子、桃子）。"""
    prof = []
    for i in range(rings + 1):
        a = math.pi * i / rings
        rr = r * math.sin(a)
        z = r * (1 - math.cos(a)) * sz
        if pinch and i == rings - 1: z -= pinch
        prof.append((rr, z))
    prof[-1] = (0.0, prof[-1][1] - pinch * 1.5)
    o = lathe(name, prof, mat, seg=seg, at=at)
    if sx != 1.0:
        for v in o.data.vertices:
            v.co.x = at[0] + (v.co.x - at[0]) * sx
    return o


def gourd_shape(name, at, s, mat, seg=12, hang=True):
    """葫芦：下大上小两个肚，hang=True 时 at 是顶端蒂、往下垂。"""
    prof = [(0.0, 0.0), (0.45, 0.02), (0.75, 0.1), (0.9, 0.25), (0.8, 0.42), (0.42, 0.55), (0.38, 0.62), (0.55, 0.72), (0.5, 0.86), (0.25, 0.97), (0.08, 1.0), (0.0, 1.0)]
    prof = [(x * s * 0.5, z * s) for x, z in prof]
    o = lathe(name, prof, mat, seg=seg)
    x, y, z = at
    o.data.transform(Matrix.Translation((x, y, z - s if hang else z)))
    return o


def jit_obj(o, amp, seed=0, freq=9.0):
    """顶点低频随机位移（世界坐标），让软东西 / 植物不那么规整。"""
    rng = random.Random(seed)
    ph = [rng.random() * TAU for _ in range(3)]
    for v in o.data.vertices:
        c = v.co
        v.co = Vector((c.x + amp * math.sin(freq * c.y + 1.3 * freq * c.z + ph[0]),
                       c.y + amp * math.sin(freq * c.x + 1.1 * freq * c.z + ph[1]),
                       c.z + amp * 0.6 * math.sin(freq * c.x + 0.9 * freq * c.y + ph[2])))
    return o


def tri_count():
    return sum(len(p.vertices) - 2 for o in scene_objs() for p in o.data.polygons)


# ============================================================================ 1 被褥垛
def quilt_stack():
    M = std_mats()
    rng = random.Random(3)
    # 自下而上：靛蓝印花布、大红缎面、米白粗布；每床对折三层，侧面两道压缝
    z = 0.0
    specs = ((C('lanyin'), 0.88, 0.48, 0.115, 0.0), (C('satin_red'), 0.86, 0.47, 0.11, 0.025), (C('coarse'), 0.84, 0.46, 0.105, -0.03))
    for k, (mat, w, d, h, rot) in enumerate(specs):
        soft_box(f'qs_quilt{k}', (w, d, h), (rng.uniform(-0.01, 0.01), rng.uniform(-0.008, 0.008), z), mat, r=0.035, n=(3, 2, 1),
                 jit=0.004, seed=k + 1, bulge=(0.008, 0.01, 0.008), pinch=(h * 0.36, h * 0.68), pinch_d=0.007, rot=rot)
        z += h - 0.012                         # 上面压着，互相陷进去一点
    # 枕头：赭黄粗布荞麦枕，两头绣片
    pw, pd, phh = 0.52, 0.22, 0.12
    px, py, pz = 0.08, -0.02, z
    soft_box('qs_pillow', (pw, pd, phh), (px, py, pz), C('ochre'), r=0.05, n=(3, 2, 1), jit=0.005, seed=9,
             bulge=(0.004, 0.012, 0.015), rot=-0.06, edge=(0.0, 0.25, 0.65, 1.0))
    for sx in (-1, 1):
        o = soft_box(f'qs_pillow_end{sx}', (0.012, pd - 0.03, phh - 0.03), (0, 0, 0), C('embroid'), r=0.004, n=(1, 1, 1), jit=0.0, bulge=(0, 0, 0), seed=10)
        o.data.transform(Matrix.Translation((px, py, pz + 0.012)) @ Matrix.Rotation(-0.06, 4, 'Z') @ Matrix.Translation((sx * (pw / 2 + 0.002), 0, 0)))
        fit_uv(o, 'YZ')
    export('qj_quilt_stack')


# ============================================================================ 2 炕桌
def kang_table():
    M = std_mats()
    W, D, T = 0.75, 0.5, 0.215
    wood = M['elm']
    box('kt_top', (W, D, 0.03), (0, 0, T - 0.03), wood, bevel=0.008, seg=2, grain=0)
    box('kt_top_edge', (W - 0.02, D - 0.02, 0.006), (0, 0, T - 0.036), M['elm_dk'], bevel=0.002, seg=1, grain=0)
    lx, ly = W / 2 - 0.05, D / 2 - 0.05
    for sx in (-1, 1):
        for sy in (-1, 1):
            # 三弯腿：上直下外撇，脚头内翻
            p0 = (sx * lx, sy * ly, T - 0.03)
            p1 = (sx * (lx + 0.004), sy * (ly + 0.004), 0.07)
            p2 = (sx * (lx + 0.018), sy * (ly + 0.018), 0.0)
            bar(f'kt_leg{sx}{sy}', p1, p0, 0.034, 0.034, wood, bevel=0.006)
            bar(f'kt_foot{sx}{sy}', p2, p1, 0.03, 0.03, wood, bevel=0.006)
    for sy in (-1, 1):
        box(f'kt_apron_y{sy}', (W - 0.12, 0.016, 0.045), (0, sy * (ly + 0.002), T - 0.075), wood, bevel=0.004, grain=0)
    for sx in (-1, 1):
        box(f'kt_apron_x{sx}', (0.016, D - 0.12, 0.045), (sx * (lx + 0.002), 0, T - 0.075), wood, bevel=0.004, grain=1)
    # 茶壶（粗瓷酱釉）
    tx, ty = -0.14, 0.04
    body = [(0.0, 0.0), (0.04, 0.0), (0.045, 0.006), (0.06, 0.025), (0.064, 0.045), (0.056, 0.068), (0.036, 0.078), (0.034, 0.078)]
    lathe('kt_pot', body, M['glaze'], seg=20, at=(tx, ty, T))
    lathe('kt_lid', [(0.036, 0.0), (0.03, 0.008), (0.012, 0.012), (0.008, 0.016), (0.009, 0.022), (0.0, 0.024)], M['glaze'], seg=16, at=(tx, ty, T + 0.076))
    rod('kt_spout', (tx + 0.05, ty, T + 0.025), (tx + 0.1, ty, T + 0.072), 0.011, M['glaze'], seg=8, r2=0.006)
    h = ring('kt_handle', 0.026, 0.033, 0.01, M['glaze'], seg=14, at=(tx - 0.062, ty, T + 0.045), axis='Y')
    # 两只茶碗 + 一只倒扣
    for k, (x, y) in enumerate(((0.06, 0.11), (0.14, 0.0))):
        lathe(f'kt_bowl{k}', [(0.0, 0.0), (0.022, 0.0), (0.024, 0.006), (0.04, 0.03), (0.042, 0.042), (0.038, 0.042), (0.034, 0.03), (0.0, 0.008)],
              M['porcelain'], seg=20, at=(x, y, T))
        lathe(f'kt_tea{k}', [(0.0, 0.032), (0.035, 0.032)], R('tea'), seg=12, at=(x, y, T))
    # 一碟红枣
    dx, dy = 0.04, -0.12
    lathe('kt_dish', [(0.0, 0.0), (0.05, 0.0), (0.055, 0.004), (0.08, 0.016), (0.084, 0.02), (0.08, 0.02), (0.052, 0.008), (0.0, 0.006)],
          M['porcelain'], seg=24, at=(dx, dy, T))
    rng = random.Random(5)
    pos = [(0, 0, 0.01)] + [(0.032 * math.cos(a), 0.032 * math.sin(a), 0.012) for a in (i * TAU / 6 for i in range(6))] + \
          [(0.012 * math.cos(a), 0.014 * math.sin(a), 0.026) for a in (0.3, 2.4, 4.4)]
    for k, (x, y, z) in enumerate(pos):
        o = lathe(f'kt_date{k}', [(0.0, 0.0), (0.008, 0.004), (0.0105, 0.013), (0.008, 0.022), (0.0, 0.026)], C('jujube'), seg=7)
        o.data.transform(Matrix.Translation((dx + x, dy + y, T + z)) @ Matrix.Rotation(rng.uniform(0, TAU), 4, 'Z') @ Matrix.Rotation(math.pi / 2 + rng.uniform(-0.3, 0.3), 4, 'X') @ Matrix.Translation((0, 0, -0.013)))
    export('qj_kang_table')


# ============================================================================ 3 苇席
def rug_reed():
    M = std_mats()
    W, D = 2.0, 1.4
    box('rr_mat', (W - 0.06, D - 0.06, 0.007), (0, 0, 0.0), M['reed'], bevel=0.002, seg=1)
    b = 0.045
    for sy in (-1, 1):
        box(f'rr_edge_y{sy}', (W, b, 0.012), (0, sy * (D / 2 - b / 2), 0.0), M['indigo'], bevel=0.004, seg=2, grain=0)
    for sx in (-1, 1):
        box(f'rr_edge_x{sx}', (b, D - 2 * b + 0.004, 0.0115), (sx * (W / 2 - b / 2), 0, 0.0), M['indigo'], bevel=0.004, seg=2, grain=1)
    export('qj_rug_reed')


# ============================================================================ 4 栽绒地毯
def rug_wool():
    W, D = 2.8, 2.0
    o = box('rw_rug', (W - 0.06, D, 0.011), (0, 0, 0.0), C('rug_wool'), bevel=0.004, seg=2)
    fit_uv(o, 'XY')
    # 两头流苏
    for sx in (-1, 1):
        o = box(f'rw_fringe{sx}', (0.03, D - 0.04, 0.004), (sx * (W / 2 - 0.015), 0, 0.0), C('coarse'), bevel=0.001, seg=1, grain=1)
    export('qj_rug_wool')


# ============================================================================ 5 小圆毯
def rug_round():
    o = cyl('rd_rug', 0.75, 0.011, (0, 0, 0), C('rug_round'), seg=56, bevel=0.003, bseg=1)
    fit_uv(o, 'XY')
    export('qj_rug_round')


# ============================================================================ 6 蒲团
def cushion():
    prof = [(0.0, 0.0), (0.18, 0.0), (0.2, 0.008), (0.21, 0.028), (0.21, 0.055), (0.2, 0.077), (0.18, 0.09), (0.13, 0.098), (0.06, 0.1), (0.0, 0.1)]
    o = lathe('cu_body', prof, C('coil'), seg=36)
    # 盘绕草圈的 UV：u 绕一圈，v 沿剖面（高度 + 向里收的半径），贴图横纹 = 一圈圈草绳
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me)
    lay = bm.loops.layers.uv.verify()
    tile, circ = 0.075, 16
    for f in bm.faces:
        uvs = []
        for l in f.loops:
            c = l.vert.co
            a = (math.atan2(c.y, c.x) / TAU) % 1.0
            rr = math.hypot(c.x, c.y)
            uvs.append([a * circ, (c.z + (0.21 - rr)) / tile])
        us = [u for u, _ in uvs]
        if max(us) - min(us) > circ / 2:
            for uv in uvs:
                if uv[0] < circ / 2: uv[0] += circ
        for l, uv in zip(f.loops, uvs): l[lay].uv = uv
    bm.to_mesh(me); bm.free()
    jit_obj(o, 0.004, seed=2, freq=14)
    # 底面贴回平
    for v in o.data.vertices:
        if v.co.z < 0.002: v.co.z = 0.0
    export('qj_cushion')


# ============================================================================ 7 菊花盆
def flower_pot_chrys():
    M = std_mats()
    prof = [(0.0, 0.0), (0.11, 0.0), (0.115, 0.01), (0.152, 0.16), (0.168, 0.17), (0.171, 0.19), (0.152, 0.19), (0.142, 0.17), (0.0, 0.17)]
    lathe('ch_pot', prof, M['clay'], seg=28)
    lathe('ch_soil', [(0.0, 0.165), (0.145, 0.165)], C('soil'), seg=16)
    rng = random.Random(7)
    base = Vector((0, 0, 0.17))
    # 茎和叶
    heads = []
    for k in range(9):
        a = k * TAU / 9 + rng.uniform(-0.3, 0.3)
        rr = rng.uniform(0.06, 0.14) if k else 0.0
        hz = rng.uniform(0.44, 0.52) if rr < 0.08 else rng.uniform(0.38, 0.46)
        top = Vector((rr * math.cos(a), rr * math.sin(a), hz))
        foot = base + Vector((rr * 0.25 * math.cos(a), rr * 0.25 * math.sin(a), 0))
        rod(f'ch_stem{k}', foot, top, 0.0045, C('leaf_b'), seg=4)
        heads.append((top, a, rr))
        for j in range(3):
            t = 0.25 + j * 0.25
            pp = foot.lerp(top, t)
            la = a + rng.uniform(-1.8, 1.8)
            leaf_s(f'ch_leaf{k}_{j}', pp, (math.cos(la), math.sin(la), 0.3), rng.uniform(0.06, 0.085), 0.04, leafmat(rng), droop=0.35, fold=0.3, nv=3, shape='oval')
    cols = ('chrys_y', 'chrys_y', 'chrys_w', 'chrys_o', 'chrys_y', 'chrys_w', 'chrys_y', 'chrys_w', 'chrys_o')
    for k, (top, a, rr) in enumerate(heads):
        d = Vector((math.cos(a) * rr * 2.5, math.sin(a) * rr * 2.5, 1.0))
        r = rng.uniform(0.04, 0.05)
        star_flower(f'ch_head{k}', top, d, r, 14, C(cols[k]), layers=4, cup=0.55, inner=0.35, h=r * 0.9, seed=k, shrink=0.2)
        star_flower(f'ch_eye{k}', top + d.normalized() * r * 0.55, d, r * 0.3, 8, C('chrys_c'), layers=1, cup=0.8, inner=0.6, seed=k + 50)
    export('qj_flower_pot_chrys')


# ============================================================================ 8 牡丹盆
def flower_pot_peony():
    M = std_mats()
    prof = [(0.0, 0.0), (0.15, 0.0), (0.16, 0.012), (0.19, 0.06), (0.225, 0.19), (0.235, 0.255), (0.245, 0.27), (0.243, 0.285), (0.225, 0.285), (0.215, 0.255), (0.0, 0.255)]
    lathe('pe_pot', prof, R('qinghua'), seg=36, tile=prof_len(prof))
    lathe('pe_soil', [(0.0, 0.258), (0.218, 0.258)], C('soil'), seg=18)
    rng = random.Random(11)
    base = Vector((0, 0, 0.26))
    # 木质茎几枝
    tops = []
    for k, (a, rr, hz) in enumerate(((0.4, 0.08, 0.66), (2.5, 0.1, 0.6), (4.4, 0.09, 0.56), (1.4, 0.15, 0.5), (3.6, 0.15, 0.48))):
        top = Vector((rr * math.cos(a), rr * math.sin(a), hz))
        mid = base.lerp(top, 0.5) + Vector((rng.uniform(-0.02, 0.02), rng.uniform(-0.02, 0.02), 0))
        rod(f'pe_stem{k}a', base + Vector((rr * 0.2 * math.cos(a), rr * 0.2 * math.sin(a), 0)), mid, 0.008, C('branch'), seg=5, r2=0.006)
        rod(f'pe_stem{k}b', mid, top, 0.006, C('leaf_b'), seg=5, r2=0.004)
        tops.append((top, a, rr))
        # 三出复叶
        for j in range(3):
            pp = mid.lerp(top, 0.15 + 0.3 * j) if j < 2 else mid
            la = a + rng.uniform(-1.6, 1.6)
            for s in (-0.5, 0.0, 0.5):
                leaf_s(f'pe_leaf{k}_{j}_{s}', pp, (math.cos(la + s), math.sin(la + s), 0.15 - abs(s) * 0.3), rng.uniform(0.1, 0.13), 0.065,
                       leafmat(rng), droop=0.35, fold=0.25, nv=3, shape='oval')
    # 三朵大花（含一个半开）+ 一个花苞
    for k, (top, a, rr) in enumerate(tops[:3]):
        d = Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 1.0))
        r = 0.095 if k < 2 else 0.075
        mats = (C('peony'), C('peony_l'), C('peony'), C('peony_d'))
        cup_flower(f'pe_fl{k}', top, d, r, mats, layers=4, lobes=5, nu=18, h=r * (0.75 if k < 2 else 1.1), seed=k + 3)
        ball(f'pe_stamen{k}', 0.014, top + d.normalized() * 0.03, C('stamen'), seg=8, rings=4, sz=0.6)
        ball(f'pe_calyx{k}', 0.022, top - d.normalized() * 0.012, C('leaf_a'), seg=8, rings=4, sz=0.8)
    for k, (top, a, rr) in enumerate(tops[3:]):
        ball(f'pe_bud{k}', 0.024, top, C('peony_d'), seg=8, rings=5, sz=1.3)
    export('qj_flower_pot_peony')


# ============================================================================ 9 兰花
def orchid():
    M = std_mats()
    prof = [(0.0, 0.0), (0.045, 0.0), (0.05, 0.006), (0.058, 0.06), (0.066, 0.075), (0.066, 0.085), (0.058, 0.085), (0.052, 0.072), (0.0, 0.072)]
    lathe('or_pot', prof, M['porcelain'], seg=24)
    lathe('or_band', [(0.0595, 0.05), (0.0615, 0.05), (0.0625, 0.056), (0.0605, 0.056)], R('qinghua'), seg=24)
    lathe('or_soil', [(0.0, 0.074), (0.055, 0.074)], R('moss'), seg=12)
    rng = random.Random(4)
    base = Vector((0, 0, 0.074))
    # 细长兰叶：从中间放射，弯弓下垂
    for k in range(13):
        a = k * TAU / 13 + rng.uniform(-0.2, 0.2)
        up = rng.uniform(1.0, 2.6)
        L = rng.uniform(0.2, 0.3)
        leaf_s(f'or_leaf{k}', base + Vector((0.008 * math.cos(a), 0.008 * math.sin(a), 0)), (math.cos(a), math.sin(a), up), L, rng.uniform(0.012, 0.016),
               C('orchid_leaf') if k % 3 else C('leaf_b'), droop=rng.uniform(0.35, 0.6), fold=0.35, twist=rng.uniform(-0.6, 0.6), nv=6, shape='strap')
    # 两枝花葶，每枝 3-4 朵
    for s, (a, hz) in enumerate(((0.8, 0.4), (3.6, 0.36))):
        top = Vector((0.06 * math.cos(a), 0.06 * math.sin(a), hz))
        foot = base
        mid = foot.lerp(top, 0.6) + Vector((0, 0, 0.0))
        rod(f'or_scape{s}a', foot, mid, 0.0025, C('leaf_c'), seg=4)
        rod(f'or_scape{s}b', mid, top, 0.002, C('leaf_c'), seg=4)
        for j in range(4 if s == 0 else 3):
            t = 0.55 + j * 0.15
            pp = foot.lerp(top, min(1.0, t)) if t <= 1.0 else top
            fa = a + (j - 1.5) * 0.9
            d = (math.cos(fa), math.sin(fa), 0.4)
            star_flower(f'or_fl{s}_{j}', pp, d, 0.017, 5, C('orchid'), layers=1, cup=0.2, inner=0.3, seed=s * 10 + j)
            star_flower(f'or_lip{s}_{j}', pp + Vector(d).normalized() * 0.002, d, 0.006, 3, C('orchid_lip'), layers=1, cup=0.5, inner=0.5, seed=s * 10 + j + 5)
    export('qj_orchid')


# ============================================================================ 10 梅瓶插梅
def plum_vase():
    vase('pv_vase', (0, 0, 0), 0.4, 0.125, kind='meiping', seg=28)
    rng = random.Random(21)
    mouth = Vector((0, 0, 0.39))
    flowers = []
    # 两枝：主枝向右上斜出、折几折；副枝向左
    for b, (dirs, rads) in enumerate((
            ([(0.02, 0.0, 0.14), (0.04, -0.01, 0.12), (-0.02, 0.0, 0.1), (0.05, 0.01, 0.1)], 0.009),
            ([(-0.03, 0.01, 0.12), (-0.05, 0.0, 0.08), (-0.02, -0.01, 0.07)], 0.007))):
        p = mouth + Vector((0.01 * (1 - 2 * b), 0, 0))
        r = rads
        for k, dv in enumerate(dirs):
            q = p + Vector(dv)
            rod(f'pv_br{b}_{k}', p, q, r, C('branch'), seg=6, r2=r * 0.8)
            # 小侧枝
            sd = Vector((rng.choice((-1, 1)) * rng.uniform(0.04, 0.07), rng.uniform(-0.03, 0.03), rng.uniform(0.02, 0.06)))
            sp = p.lerp(q, 0.6)
            rod(f'pv_tw{b}_{k}', sp, sp + sd, r * 0.45, C('branch'), seg=4, r2=r * 0.2)
            flowers += [sp + sd * t for t in (0.5, 1.0)]
            flowers += [p.lerp(q, t) for t in (0.3, 0.9)]
            p = q; r *= 0.8
        flowers.append(p)
    for k, fp in enumerate(flowers):
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 0.3), rng.uniform(0.2, 1)))
        off = d.normalized() * 0.006
        if k % 4 == 3:
            ball(f'pv_bud{k}', 0.006, fp + off, C('plum'), seg=6, rings=3)
            continue
        star_flower(f'pv_fl{k}', fp + off, d, 0.014, 5, C('plum') if k % 3 else C('plum_l'), layers=1, cup=0.35, inner=0.75, seed=k)
        star_flower(f'pv_ct{k}', fp + off + d.normalized() * 0.002, d, 0.004, 6, C('stamen'), layers=1, cup=0.6, inner=0.5, seed=k + 99)
    export('qj_plum_vase')


# ============================================================================ 11 石榴树盆景
def pomegranate():
    M = std_mats()
    prof = [(0.0, 0.0), (0.26, 0.0), (0.28, 0.02), (0.36, 0.2), (0.39, 0.36), (0.395, 0.42), (0.37, 0.43), (0.355, 0.4), (0.0, 0.4)]
    lathe('pg_vat', prof, M['glaze'], seg=32)
    lathe('pg_band', [(0.384, 0.3), (0.392, 0.3), (0.394, 0.33), (0.386, 0.33)], M['clay'], seg=32)
    lathe('pg_soil', [(0.0, 0.405), (0.36, 0.405)], C('soil'), seg=18)
    rng = random.Random(31)
    for k in range(5):
        a = rng.random() * TAU; rr = rng.uniform(0.12, 0.3)
        blob(f'pg_moss{k}', 0.04, (rr * math.cos(a), rr * math.sin(a), 0.395), R('moss'), sub=1, scale=(1.3, 1.3, 0.4), amp=0.3, seed=k)
    # 树干：粗、扭，分三杈
    pts = [Vector((0.0, 0.0, 0.4)), Vector((0.03, 0.01, 0.6)), Vector((-0.02, -0.01, 0.8)), Vector((0.01, 0.0, 0.92))]
    rads = [0.045, 0.036, 0.03, 0.026]
    for k in range(3):
        rod(f'pg_trunk{k}', pts[k], pts[k + 1], rads[k], R('pine_bark'), seg=8, r2=rads[k + 1])
    crowns = [Vector((0.22, 0.05, 1.12)), Vector((-0.24, 0.02, 1.15)), Vector((0.02, -0.18, 1.2)), Vector((0.0, 0.15, 1.3))]
    for k, c in enumerate(crowns):
        start = pts[2 + (k % 2)]
        mid = start.lerp(c, 0.55) + Vector((0, 0, 0.04))
        rod(f'pg_br{k}a', start, mid, 0.022, R('pine_bark'), seg=6, r2=0.016)
        rod(f'pg_br{k}b', mid, c, 0.016, R('pine_bark'), seg=6, r2=0.01)
    # 叶团：深浅几种绿
    clumps = [((0.2, 0.04, 1.14), 0.17, (1.2, 1.1, 0.75)), ((-0.21, 0.02, 1.17), 0.17, (1.2, 1.1, 0.72)), ((0.02, -0.15, 1.24), 0.17, (1.25, 1.0, 0.7)),
              ((0.0, 0.13, 1.3), 0.17, (1.2, 1.1, 0.72))]
    for k, (c, r, sc) in enumerate(clumps):
        blob(f'pg_leaf{k}', r, c, C(('leaf_b', 'leaf_a', 'leaf_b', 'leaf_a')[k]), sub=2, scale=sc, amp=0.22, seed=k + 4, freq=4.5, amp2=0.08, freq2=11)
        # 叶团表面插一圈单叶，打散多面体的棱角，带出深浅
        for j in range(11):
            a = j * TAU / 11 + rng.uniform(-0.25, 0.25)
            el = rng.uniform(-0.3, 1.0)
            n = Vector((math.cos(a) * math.cos(el) * sc[0], math.sin(a) * math.cos(el) * sc[1], math.sin(el) * sc[2]))
            pp = Vector(c) + n * r * 0.92
            leaf_s(f'pg_lf{k}_{j}', pp, (n.x, n.y, n.z + 0.3), rng.uniform(0.07, 0.09), 0.03, C(rng.choice(('leaf_a', 'leaf_c', 'leaf_b'))), droop=0.3, fold=0.3, nv=3)
    # 果：挂在叶团下沿和外侧，带花萼小冠
    fruits = [(0.28, -0.1, 0.98), (0.1, -0.27, 1.08), (-0.28, -0.1, 1.04), (-0.08, -0.22, 1.12), (0.22, 0.15, 1.0), (-0.16, 0.22, 1.08), (0.33, 0.02, 1.06)]
    for k, (x, y, z) in enumerate(fruits):
        r = rng.uniform(0.04, 0.05)
        ball(f'pg_fruit{k}', r, (x, y, z - r * 2), C('pome' if k % 3 else 'pome_dk'), seg=10, rings=6, sz=0.95)
        lathe(f'pg_crown{k}', [(0.012, 0.0), (0.009, 0.012), (0.014, 0.022), (0.0, 0.01)], C('pome_dk'), seg=6, at=(x, y, z - 0.005))
    for k, (x, y, z) in enumerate(((0.06, -0.3, 1.2), (-0.33, 0.04, 1.2), (0.3, -0.1, 1.22))):
        star_flower(f'pg_fl{k}', Vector((x, y, z)), (x, y, 0.4), 0.02, 6, C('pome_fl'), layers=2, cup=0.6, inner=0.5, seed=k)
    # 树冠整体往里收一点，宽度不超过缸口太多（约定 0.8 见方）
    for o in scene_objs():
        if o.name.startswith(('pg_vat', 'pg_band', 'pg_soil', 'pg_moss')): continue
        for v in o.data.vertices:
            if v.co.z > 0.5:
                v.co.x *= 0.86; v.co.y *= 0.86
    export('qj_pomegranate')


# ============================================================================ 12 茶盘茶具
def tea_set():
    M = std_mats()
    W, D, H = 0.36, 0.26, 0.026
    box('ts_tray', (W, D, 0.014), (0, 0, 0.0), M['rosewood'], bevel=0.004, seg=1, grain=0)
    for sy in (-1, 1):
        box(f'ts_rim_y{sy}', (W, 0.014, H), (0, sy * (D / 2 - 0.007), 0.0), M['rosewood'], bevel=0.004, seg=2, grain=0)
    for sx in (-1, 1):
        box(f'ts_rim_x{sx}', (0.014, D - 0.02, H), (sx * (W / 2 - 0.007), 0, 0.0), M['rosewood'], bevel=0.004, seg=2, grain=1)
    for k in range(7):        # 沥水缝
        box(f'ts_slot{k}', (W - 0.06, 0.004, 0.001), (0, -0.09 + k * 0.03, 0.014), M['soot'], bevel=0.0)
    z0 = 0.014
    # 紫砂壶：扁圆
    px, py = -0.06, 0.03
    lathe('ts_pot', [(0.0, 0.0), (0.035, 0.0), (0.04, 0.004), (0.057, 0.03), (0.059, 0.05), (0.05, 0.075), (0.032, 0.088), (0.03, 0.088)], C('zisha'), seg=20, at=(px, py, z0))
    lathe('ts_lid', [(0.034, 0.0), (0.03, 0.006), (0.012, 0.012), (0.008, 0.016), (0.013, 0.026), (0.0, 0.031)], C('zisha'), seg=16, at=(px, py, z0 + 0.086))
    rod('ts_spout', (px + 0.048, py, z0 + 0.03), (px + 0.098, py, z0 + 0.078), 0.01, C('zisha'), seg=8, r2=0.005)
    ring('ts_handle', 0.024, 0.031, 0.009, C('zisha'), seg=14, at=(px - 0.062, py, z0 + 0.05), axis='Y')
    # 四只小杯
    for k, (x, y) in enumerate(((0.05, 0.06), (0.11, 0.06), (0.05, -0.02), (0.11, -0.02))):
        lathe(f'ts_cup{k}', [(0.0, 0.0), (0.014, 0.0), (0.015, 0.004), (0.024, 0.024), (0.026, 0.032), (0.023, 0.032), (0.021, 0.024), (0.0, 0.006)],
              M['porcelain'], seg=16, at=(x, y, z0))
        lathe(f'ts_tea{k}', [(0.0, 0.024), (0.021, 0.024)], R('tea'), seg=10, at=(x, y, z0))
    # 茶荷 / 茶则
    lathe('ts_tealeaf_dish', [(0.0, 0.0), (0.02, 0.0), (0.03, 0.008), (0.028, 0.009), (0.0, 0.003)], M['porcelain'], seg=14, at=(-0.07, -0.075, z0))
    blob('ts_tealeaves', 0.016, (-0.07, -0.075, z0 + 0.002), C('leaf_b'), sub=1, scale=(1.2, 1.0, 0.35), amp=0.3, seed=2)
    export('qj_tea_set')


# ============================================================================ 13 果盘
def fruit_plate():
    M = std_mats()
    lathe('fp_plate', [(0.0, 0.0), (0.06, 0.0), (0.065, 0.006), (0.11, 0.02), (0.13, 0.03), (0.125, 0.031), (0.105, 0.022), (0.06, 0.01), (0.0, 0.009)],
          M['porcelain'], seg=32)
    lathe('fp_band', [(0.111, 0.0225), (0.124, 0.0295), (0.123, 0.0305), (0.11, 0.0235)], R('qinghua'), seg=32)
    rng = random.Random(2)
    z = 0.009
    items = [('o', (0.045, 0.02)), ('o', (-0.035, 0.045)), ('p', (-0.04, -0.035)), ('o', (0.02, -0.05)), ('p', (0.06, -0.015)), ('o', (-0.06, 0.0))]
    for k, (kind, (x, y)) in enumerate(items):
        if kind == 'o':
            r = 0.031
            ball(f'fp_or{k}', r, (x, y, z + 0.006), M['fruit'], seg=12, rings=7, sz=0.88, pinch=0.003)
            cyl(f'fp_or_st{k}', 0.003, 0.004, (x, y, z + 0.006 + r * 1.76 - 0.003), C('leaf_b'), seg=5)
        else:
            r = 0.033
            ball(f'fp_pe{k}', r, (x, y, z + 0.004), C('peach'), seg=12, rings=7, sz=1.05)
            lathe(f'fp_pe_tip{k}', [(0.016, 0.0), (0.0, 0.012)], C('peach_r'), seg=8, at=(x, y, z + 0.004 + r * 2.1 - 0.006))
    # 第二层：一只桃 + 一只橘，带一片叶
    ball('fp_top_pe', 0.034, (0.0, 0.0, 0.052), C('peach'), seg=12, rings=7, sz=1.05)
    lathe('fp_top_tip', [(0.017, 0.0), (0.0, 0.012)], C('peach_r'), seg=8, at=(0.0, 0.0, 0.052 + 0.0714 - 0.006))
    leaf_s('fp_leaf0', (0.0, 0.006, 0.112), (0.3, 1.0, 0.2), 0.07, 0.03, C('leaf_a'), droop=0.4, fold=0.2, nv=3)
    leaf_s('fp_leaf1', (0.0, -0.004, 0.11), (-0.6, -1.0, 0.1), 0.06, 0.026, C('leaf_c'), droop=0.4, fold=0.2, nv=3)
    export('qj_fruit_plate')


# ============================================================================ 14 线装书 + 画轴
def book_stack():
    M = std_mats()
    rng = random.Random(6)
    z = 0.0
    covers = (R('indigo_cl'), R('indigo_cl'), R('book_y'), R('indigo_cl'), R('book_y'))
    for k in range(5):
        w, d, h = rng.uniform(0.2, 0.23), rng.uniform(0.15, 0.17), rng.uniform(0.016, 0.024)
        x, y, rot = rng.uniform(-0.03, 0.0), rng.uniform(-0.015, 0.015), rng.uniform(-0.12, 0.12)
        objs = [box(f'bk_pages{k}', (w - 0.004, d - 0.006, h - 0.003), (0, 0, 0.0015), R('pages'), bevel=0.001, seg=1),
                box(f'bk_cvb{k}', (w, d, 0.0016), (0, 0, 0.0), covers[k], bevel=0.0005, seg=1),
                box(f'bk_cvt{k}', (w, d, 0.0016), (0, 0, h - 0.0016), covers[k], bevel=0.0005, seg=1),
                box(f'bk_spine{k}', (0.004, d, h), (-w / 2 + 0.002, 0, 0.0), covers[k], bevel=0.0008, seg=1),
                box(f'bk_label{k}', (0.03, 0.1, 0.0008), (w / 2 - 0.03, 0.0, h), R('paper'), bevel=0.0)]
        for s in range(4):        # 订线
            objs.append(box(f'bk_stitch{k}_{s}', (0.016, 0.0018, h + 0.001), (-w / 2 + 0.008, -d / 2 + 0.02 + s * (d - 0.04) / 3, -0.0005), R('paper'), bevel=0.0))
        xf(objs, Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, 'Z'))
        z += h
    # 一卷画轴横搁在书上：绫面卷筒 + 两头轴头 + 系带
    L, r = 0.27, 0.019
    zc = z + r
    cyl('bk_scroll', r, L, (0.0, 0.0, zc), R('mount'), seg=14, axis='X')
    cyl('bk_scroll_band', r + 0.001, 0.015, (0.06, 0.0, zc), R('goldsilk'), seg=14, axis='X')
    for sx in (-1, 1):
        cyl(f'bk_knob{sx}', 0.007, 0.022, (sx * (L / 2 + 0.011), 0.0, zc), M['rosewood'], seg=8, axis='X')
    rod('bk_tie', (0.06, -r, zc), (0.07, -0.05, z + 0.002), 0.002, R('tassel'), seg=4)
    xf(scene_objs(), Matrix.Rotation(0.18, 4, 'Z'))
    export('qj_book_stack')


# ============================================================================ 15 落地灯台
def oil_lamp():
    M = std_mats()
    wood = M['elm_dk']
    # 十字底座 + 中间圆台
    for k in range(2):
        o = bar(f'ol_foot{k}', (-0.135, 0, 0.0), (0.135, 0, 0.0), 0.03, 0.035, wood, bevel=0.006)
        o.data.transform(Matrix.Rotation(k * math.pi / 2 + math.pi / 4, 4, 'Z') @ Matrix.Translation((0, 0, 0.0175)))
    lathe('ol_base', [(0.0, 0.0), (0.06, 0.0), (0.06, 0.03), (0.045, 0.05), (0.03, 0.06), (0.0, 0.06)], wood, seg=16)
    lathe('ol_pole', [(0.0, 0.05), (0.02, 0.05), (0.017, 0.2), (0.016, 0.88), (0.02, 0.9), (0.0, 0.9)], wood, seg=12)
    for k in range(4):       # 底下四根斜撑
        a = k * math.pi / 2 + math.pi / 4
        rod(f'ol_brace{k}', (0.1 * math.cos(a), 0.1 * math.sin(a), 0.03), (0.018 * math.cos(a), 0.018 * math.sin(a), 0.22), 0.007, wood, seg=6)
    # 灯盘、油灯碗、灯芯
    lathe('ol_tray', [(0.0, 0.9), (0.09, 0.9), (0.095, 0.91), (0.095, 0.925), (0.085, 0.925), (0.08, 0.915), (0.0, 0.915)], wood, seg=24)
    lathe('ol_bowl', [(0.0, 0.0), (0.025, 0.0), (0.04, 0.012), (0.052, 0.03), (0.048, 0.031), (0.036, 0.016), (0.0, 0.01)], M['glaze'], seg=16, at=(0, 0, 0.915))
    lathe('ol_oil', [(0.0, 0.025), (0.043, 0.025)], C('oil'), seg=12, at=(0, 0, 0.915))
    rod('ol_wick', (0.03, 0, 0.94), (0.05, 0, 0.955), 0.002, R('paper'), seg=4)
    # 纸罩：方形，竹框（灯罩 z 0.95..1.15，中心 1.05）
    z0, z1, s = 0.95, 1.15, 0.125
    pts = [(-s, -s), (s, -s), (s, s), (-s, s)]
    for k in range(4):
        (ax, ay), (bx, by) = pts[k], pts[(k + 1) % 4]
        cx, cy = (ax + bx) / 2, (ay + by) / 2
        L = math.hypot(bx - ax, by - ay)
        o = box(f'ol_paper{k}', (L, 0.002, z1 - z0 - 0.01), (0, 0, z0 + 0.005), C('shade'), bevel=0.0)
        o.data.transform(Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.atan2(by - ay, bx - ax), 4, 'Z'))
        for z in (z0, z1 - 0.008):
            o = box(f'ol_frame{k}_{z}', (L + 0.012, 0.01, 0.008), (0, 0, z), wood, bevel=0.002, seg=1, grain=0)
            o.data.transform(Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.atan2(by - ay, bx - ax), 4, 'Z'))
        box(f'ol_post{k}', (0.01, 0.01, z1 - z0), (ax, ay, z0), wood, bevel=0.002, seg=1, grain=2)
        # 罩子坐在灯盘外沿上的四根细撑
        rod(f'ol_hold{k}', (ax * 0.7, ay * 0.7, 0.925), (ax, ay, z0 + 0.004), 0.004, wood, seg=4)
    export('qj_oil_lamp')


# ============================================================================ 16 针线笸箩
def sewing_basket():
    M = std_mats()
    prof = [(0.0, 0.0), (0.135, 0.0), (0.162, 0.045), (0.172, 0.088), (0.165, 0.088), (0.155, 0.046), (0.13, 0.008), (0.0, 0.008)]
    lathe('sb_basket', prof, P('weave'), seg=32, tile=0.22)
    ring('sb_rim', 0.164, 0.18, 0.014, P('bamboo'), seg=32, at=(0, 0, 0.088))
    rng = random.Random(8)
    # 布头：几块叠着的软片
    for k, (mat, w, d, x, y, z, rot) in enumerate(((R('redsilk'), 0.14, 0.1, -0.04, 0.03, 0.008, 0.3), (C('lanyin'), 0.13, 0.09, 0.03, 0.05, 0.016, -0.5),
                                                   (C('ochre'), 0.12, 0.08, 0.02, -0.04, 0.012, 0.9), (C('satin_red'), 0.1, 0.07, -0.06, -0.05, 0.02, -0.2))):
        soft_box(f'sb_cloth{k}', (w, d, 0.012), (x, y, z), mat, r=0.005, n=(2, 2, 1), jit=0.004, seed=k, bulge=(0.0, 0.0, 0.004), rot=rot)
    # 线团
    for k, (mat, x, y, z) in enumerate(((C('thread_r'), 0.07, -0.02, 0.098), (C('thread_b'), -0.02, -0.07, 0.085), (C('thread_y'), 0.02, 0.09, 0.1))):
        blob(f'sb_ball{k}', 0.033, (x, y, z), mat, sub=2, scale=(1, 1, 0.92), amp=0.06, seed=k, freq=6, amp2=0.05, freq2=14)
    # 线轴（木芯绕白线）
    cyl('sb_spool', 0.012, 0.05, (-0.08, 0.06, 0.05), R('paper'), seg=10, axis='X')
    for sx in (-1, 1):
        cyl(f'sb_spool_end{sx}', 0.017, 0.005, (-0.08 + sx * 0.027, 0.06, 0.05), M['elm'], seg=10, axis='X')
    # 剪刀：老式铁剪，两片刃 + 两个环柄
    sx0, sy0, sz0, rot = -0.01, -0.005, 0.048, 0.5
    objs = []
    for s in (-1, 1):
        objs.append(prism(f'sb_blade{s}', [(0.0, -0.006), (0.075, -0.002), (0.085, 0.0), (0.0, 0.006)], 0.0025, M['iron'], plane='XY'))
        objs[-1].data.transform(Matrix.Rotation(s * 0.08, 4, 'Z'))
        objs.append(rod(f'sb_shank{s}', (0.0, 0.0, 0.001), (-0.035, s * 0.016, 0.001), 0.003, M['iron'], seg=5))
        objs.append(ring(f'sb_loop{s}', 0.009, 0.0125, 0.003, M['iron'], seg=12, at=(-0.045, s * 0.02, 0.0015)))
    xf(objs, Matrix.Translation((sx0, sy0, sz0)) @ Matrix.Rotation(rot, 4, 'Z') @ Matrix.Rotation(0.12, 4, 'X'))
    # 顶针、针插
    ring('sb_thimble', 0.007, 0.0095, 0.008, P('brass') if False else R('brass'), seg=10, at=(0.1, 0.05, 0.03))
    export('qj_sewing_basket')


# ============================================================================ 17 孩子的玩具
def toys():
    M = std_mats()
    # 布老虎：身子横向（沿 X），头朝 -X 偏前
    tx, ty = -0.04, 0.03
    tg = C('tiger')
    soft_box('ty_body', (0.17, 0.09, 0.085), (tx + 0.02, ty, 0.012), tg, r=0.035, n=(2, 1, 1), jit=0.003, seed=1, bulge=(0.004, 0.008, 0.01))
    for sx in (-1, 1):
        for sy in (-1, 1):
            soft_box(f'ty_leg{sx}{sy}', (0.035, 0.03, 0.03), (tx + 0.02 + sx * 0.055, ty + sy * 0.032, 0.0), tg, r=0.012, n=(1, 1, 1), jit=0.0, seed=2, bulge=(0, 0, 0))
    hx, hy, hz = tx - 0.085, ty - 0.005, 0.03
    blob('ty_head', 0.06, (hx, hy, hz + 0.06), tg, sub=2, scale=(0.85, 1.05, 0.95), amp=0.04, seed=3)
    # 脸：大眼（白底黑仁）、红鼻、白嘴围、"王"字
    for s in (-1, 1):
        ball(f'ty_eye_w{s}', 0.016, (hx - 0.044, hy + s * 0.025, hz + 0.075), C('eye_w'), seg=10, rings=5, sz=0.9, sx=0.5)
        ball(f'ty_eye_k{s}', 0.008, (hx - 0.052, hy + s * 0.025, hz + 0.082), C('eye_k'), seg=8, rings=4, sx=0.5)
        o = lathe(f'ty_ear{s}', [(0.0, 0.0), (0.02, 0.0), (0.018, 0.012), (0.01, 0.02), (0.0, 0.022)], tg, seg=10)
        o.data.transform(Matrix.Translation((hx + 0.005, hy + s * 0.04, hz + 0.105)) @ Matrix.Scale(0.45, 4, (1, 0, 0)))
        ball(f'ty_ear_in{s}', 0.01, (hx - 0.004, hy + s * 0.04, hz + 0.107), C('toy_red'), seg=8, rings=4, sx=0.3)
    ball('ty_muzzle', 0.026, (hx - 0.04, hy, hz + 0.03), C('eye_w'), seg=10, rings=5, sz=0.8, sx=0.6)
    ball('ty_nose', 0.01, (hx - 0.058, hy, hz + 0.05), C('toy_red'), seg=8, rings=4, sx=0.7)
    for k, dz in enumerate((0.0, 0.009, 0.018)):
        box(f'ty_wang{k}', (0.003, 0.022 if k != 1 else 0.016, 0.003), (hx - 0.054 + dz * 0.25, hy, hz + 0.094 + dz), C('eye_k'), bevel=0.0)
    box('ty_wang_v', (0.003, 0.003, 0.02), (hx - 0.054, hy, hz + 0.094), C('eye_k'), bevel=0.0)
    # 尾巴：翘起
    tp = [Vector((tx + 0.1, ty, 0.07)), Vector((tx + 0.13, ty + 0.01, 0.1)), Vector((tx + 0.125, ty + 0.02, 0.135))]
    rod('ty_tail0', tp[0], tp[1], 0.009, tg, seg=6, r2=0.008)
    rod('ty_tail1', tp[1], tp[2], 0.008, C('eye_k'), seg=6, r2=0.005)
    # 拨浪鼓：躺在地上，柄朝外
    dx, dy = 0.08, -0.08
    # 鼓面竖着（鼓轴沿 X），柄沿 -Y 平躺在地上；整组在原点建好再挪过去
    rd = 0.035
    drum = [cyl('ty_drum', rd, 0.026, (0, 0, rd), C('toy_red'), seg=16, bevel=0.003, axis='X')]
    drum += [cyl(f'ty_skin{s}', rd - 0.004, 0.002, (s * 0.0135, 0, rd), C('drumskin'), seg=16, axis='X') for s in (-1, 1)]
    drum.append(rod('ty_handle', (0.0, -rd + 0.002, rd - 0.02), (0.0, -0.15, 0.005), 0.005, M['elm'], seg=6))
    drum.append(rod('ty_handle_top', (0.0, rd - 0.004, rd), (0.0, rd + 0.012, rd), 0.004, M['elm'], seg=6))
    for s in (-1, 1):
        drum.append(rod(f'ty_string{s}', (s * 0.014, 0.0, rd), (s * 0.03, -0.01, 0.006), 0.0008, R('paper'), seg=3))
        drum.append(ball(f'ty_bead{s}', 0.005, (s * 0.032, -0.012, 0.0), M['soot'], seg=6, rings=3))
    xf(drum, Matrix.Translation((dx, dy + 0.04, 0.0)) @ Matrix.Rotation(-0.7, 4, 'Z'))
    # 小风车：竹签斜靠在老虎身上，四片彩纸叶
    p0, p1 = Vector((0.1, 0.1, 0.0)), Vector((0.05, 0.055, 0.235))
    rod('ty_stick', p0, p1, 0.003, P('bamboo'), seg=5)
    hub = p1 + Vector((0, -0.006, 0))
    cols = (C('toy_red'), C('toy_yellow'), C('toy_green'), C('toy_blue'))
    for k in range(4):
        a = k * math.pi / 2 + 0.3
        u = Vector((math.cos(a), 0, math.sin(a)))
        v = Vector((-math.sin(a), 0, math.cos(a)))
        pts = [hub, hub + u * 0.045, hub + u * 0.045 + v * 0.03 + Vector((0, -0.01, 0)), hub + u * 0.012 + v * 0.012]
        bm = bmesh.new()
        f = bm.faces.new([bm.verts.new(q) for q in pts])
        qj_lib._obj(f'ty_vane{k}', bm, cols[k])
    ball('ty_pin', 0.004, hub + Vector((0, -0.006, -0.004)), C('toy_yellow'), seg=6, rings=3)
    export('qj_toys')


# ============================================================================ 18 山水挂轴
def wall_scroll():
    M = std_mats()
    rw = M['rosewood']
    W, H0, H1 = 0.56, 0.015, 1.43
    box('ws_backing', (W, 0.003, H1 - H0), (0, 0.008, H0), R('mount'), bevel=0.0)
    quad('ws_face', W, H1 - H0, (0, 0.0062, H0), C('landscape'))
    box('ws_stick', (W + 0.02, 0.012, 0.014), (0, 0.006, H1 - 0.007), rw, bevel=0.003, seg=1)
    cyl('ws_roller', 0.015, W + 0.01, (0, 0, H0), rw, seg=12, axis='X')
    for sx in (-1, 1):
        cyl(f'ws_knob{sx}', 0.012, 0.035, (sx * (W / 2 + 0.0225), 0, H0), R('jade_wh'), seg=10, axis='X', bevel=0.004)
    # 挂绳：两头系在天杆上，三角形挂到钉子
    apex = Vector((0, 0.008, 1.5))
    for sx in (-1, 1):
        rod(f'ws_cord{sx}', (sx * 0.2, 0.008, H1), apex, 0.0018, R('tassel'), seg=4)
    # 惊燕带垂下的两截
    export('qj_wall_scroll')


# ============================================================================ 19 砖砌花池
def flower_bed():
    W, D, Hw, T = 1.4, 0.7, 0.42, 0.11
    br = R('brick_gray')
    for sy in (-1, 1):
        box(f'fb_wall_y{sy}', (W - 0.02, T, Hw - 0.05), (0, sy * (D / 2 - T / 2 - 0.01), 0.0), br, bevel=0.004, seg=1, grain=0)
    for sx in (-1, 1):
        box(f'fb_wall_x{sx}', (T, D - 2 * T - 0.02, Hw - 0.05), (sx * (W / 2 - T / 2 - 0.01), 0, 0.0), br, bevel=0.004, seg=1, grain=1)
    # 压顶：一圈立砖 / 平砖，稍出挑
    for sy in (-1, 1):
        box(f'fb_cap_y{sy}', (W, T + 0.02, 0.05), (0, sy * (D / 2 - (T + 0.02) / 2), Hw - 0.05), R('stone_lt'), bevel=0.006, seg=1, grain=0)
    for sx in (-1, 1):
        box(f'fb_cap_x{sx}', (T + 0.02, D - 2 * (T + 0.02), 0.05), (sx * (W / 2 - (T + 0.02) / 2), 0, Hw - 0.05), R('stone_lt'), bevel=0.006, seg=1, grain=1)
    sz = Hw - 0.06
    box('fb_soil', (W - 2 * T, D - 2 * T, 0.02), (0, 0, sz - 0.02), C('soil'), bevel=0.0)
    rng = random.Random(41)
    # 绿丛：几团低矮叶冠
    clumps = [(-0.42, 0.0, 0.11), (-0.12, 0.06, 0.12), (0.18, -0.03, 0.12), (0.45, 0.04, 0.1), (-0.28, -0.1, 0.08), (0.32, 0.12, 0.08), (0.02, -0.12, 0.08)]
    for k, (x, y, r) in enumerate(clumps):
        blob(f'fb_bush{k}', r * 0.85, (x, y, sz - 0.03), C('leaf_b'), sub=1, scale=(1.3, 1.0, 1.0), amp=0.25, seed=k, freq=4.5)
        for j in range(7):     # 叶团外面一圈单片叶，盖住多面体的棱
            a = j * TAU / 7 + rng.uniform(-0.3, 0.3)
            pp = Vector((x + r * 0.5 * math.cos(a), y + r * 0.4 * math.sin(a), sz - 0.02 + r * rng.uniform(0.6, 1.3)))
            leaf_s(f'fb_bl{k}_{j}', pp, (math.cos(a), math.sin(a), rng.uniform(0.1, 0.7)), rng.uniform(0.07, 0.1), 0.04, leafmat(rng), droop=0.35, fold=0.3, nv=3)
    # 月季（杯状）：红、粉、黄
    roses = [(-0.44, 0.04, 'rose_r'), (-0.36, -0.08, 'rose_p'), (-0.1, 0.12, 'rose_y'), (-0.16, 0.0, 'rose_r'), (0.16, 0.04, 'rose_p'), (0.22, -0.1, 'rose_r'),
             (0.46, 0.1, 'rose_y'), (0.4, -0.04, 'rose_p'), (0.0, -0.08, 'rose_y')]
    for k, (x, y, cn) in enumerate(roses):
        z = sz - 0.02 + rng.uniform(0.17, 0.22)
        d = Vector((rng.uniform(-0.4, 0.4), rng.uniform(-0.6, 0.2), 1))
        cup_flower(f'fb_rose{k}', Vector((x, y, z)), d, 0.035, (C(cn),), layers=2, lobes=5, nu=12, h=0.035, seed=k)
    # 凤仙花：小星形一簇簇
    for k in range(20):
        x, y = rng.uniform(-0.55, 0.55), rng.uniform(-0.2, 0.2)
        z = sz - 0.02 + rng.uniform(0.12, 0.2)
        star_flower(f'fb_imp{k}', Vector((x, y, z)), (rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), 1), 0.018, 5,
                    C(('imp_p', 'rose_r', 'chrys_w', 'imp_p')[k % 4]), layers=1, cup=0.3, inner=0.5, seed=k + 70)
    # 几片挑出来的长叶，打破叶团轮廓
    for k in range(10):
        x, y = rng.uniform(-0.55, 0.55), rng.uniform(-0.18, 0.18)
        a = rng.random() * TAU
        leaf_s(f'fb_leaf{k}', (x, y, sz + 0.12), (math.cos(a), math.sin(a), 0.6), 0.1, 0.035, leafmat(rng), droop=0.4, nv=3)
    export('qj_flower_bed')


# ============================================================================ 20 葫芦架
def gourd_vine():
    M = std_mats()
    bam = P('bamboo')
    H = 1.62
    # 两副人字竹架（x=±0.4），顶上一根横梁，中间一道横撑
    for sx in (-1, 1):
        x = sx * 0.36
        for sy in (-1, 1):
            rod(f'gv_leg{sx}{sy}', (x, sy * 0.2, 0.0), (x, -sy * 0.03, H + 0.06), 0.013, bam, seg=6, r2=0.011)
        rod(f'gv_tie{sx}', (x, -0.1, 0.85), (x, 0.1, 0.85), 0.008, bam, seg=5)
        ring(f'gv_rope{sx}', 0.013, 0.018, 0.02, M['rope'], seg=8, at=(x, 0, H), axis='X')
    rod('gv_ridge', (-0.41, 0.0, H + 0.01), (0.41, 0.0, H + 0.01), 0.012, bam, seg=6)
    for sy in (-1, 1):
        rod(f'gv_rail{sy}', (-0.4, sy * 0.095, 0.85), (0.4, sy * 0.095, 0.85), 0.008, bam, seg=5)
    rng = random.Random(51)
    # 藤：从地上沿竹竿往上盘，到顶上横走
    def leg_pt(sx, sy, t):
        x = sx * 0.36
        return Vector((x, sy * 0.2 + (-sy * 0.03 - sy * 0.2) * t, (H + 0.06) * t))
    vines = []
    for (sx, sy) in ((-1, -1), (1, -1), (1, 1)):
        prev = leg_pt(sx, sy, 0.0) + Vector((0.02, -0.01 * sy, 0))
        for k in range(1, 8):
            t = k / 7 * 0.97
            q = leg_pt(sx, sy, t) + Vector((0.025 * math.cos(k * 2.1), 0.02 * math.sin(k * 2.1), 0))
            rod(f'gv_vine{sx}{sy}_{k}', prev, q, 0.005, C('vine'), seg=4)
            vines.append(q); prev = q
    prev = Vector((-0.36, 0.0, H + 0.02))
    for k in range(1, 9):
        q = Vector((-0.36 + 0.72 * k / 8, 0.03 * math.sin(k * 1.7), H + 0.03 + 0.015 * math.cos(k * 2.3)))
        rod(f'gv_vtop{k}', prev, q, 0.005, C('vine'), seg=4)
        vines.append(q); prev = q
    # 大叶（心形），深浅不一，下垂
    for k, vp in enumerate(vines):
        for j in range(2 if vp.z > H - 0.1 else 1):
            a = rng.random() * TAU
            if abs(vp.x) > 0.3: a = math.atan2(math.sin(a), abs(math.cos(a)) * (-1 if vp.x > 0 else 1))   # 外侧的叶子朝里长，别撑出架子
            leaf_s(f'gv_leaf{k}_{j}', vp, (math.cos(a), math.sin(a) * 0.6, rng.uniform(-0.1, 0.5)), rng.uniform(0.1, 0.13), rng.uniform(0.1, 0.13),
                   C(rng.choice(('leaf_a', 'leaf_b', 'leaf_c', 'leaf_y'))), droop=0.5, fold=0.2, nv=3, nu=4, shape='heart')
    # 葫芦：挂在横梁和横撑下面，黄熟的、青的
    hangs = [(-0.22, 0.02, H - 0.02, 0.24, 'gourd'), (0.08, -0.02, H - 0.01, 0.2, 'gourd_g'), (0.27, 0.03, H - 0.02, 0.22, 'gourd'),
             (-0.1, -0.095, 0.84, 0.18, 'gourd'), (0.2, 0.095, 0.84, 0.16, 'gourd_g')]
    for k, (x, y, z, s, mn) in enumerate(hangs):
        rod(f'gv_stalk{k}', (x, y, z + 0.01), (x, y, z - 0.03), 0.004, C('vine'), seg=4)
        gourd_shape(f'gv_gourd{k}', (x, y, z - 0.025), s, M['gourd'] if mn == 'gourd' else C('gourd_g'), seg=10)
    for k in range(5):        # 白花
        vp = vines[rng.randrange(len(vines))]
        star_flower(f'gv_fl{k}', vp + Vector((0, -0.02, 0.01)), (0, -0.5, 1), 0.025, 5, C('gourd_flower'), layers=1, cup=0.4, inner=0.6, seed=k)
    export('qj_gourd_vine')


ALL = {f.__name__: f for f in (quilt_stack, kang_table, rug_reed, rug_wool, rug_round, cushion, flower_pot_chrys, flower_pot_peony, orchid,
                               plum_vase, pomegranate, tea_set, fruit_plate, book_stack, oil_lamp, sewing_basket, toys, wall_scroll,
                               flower_bed, gourd_vine)}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (args or list(ALL)):
        reset()
        random.seed(name)
        ALL[name]()
