"""程家小院的农家家具：每件一个函数，导出 public/models/qj_<id>.glb。

用法（在 web3d/ 下）：
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj.py            # 全部
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj.py -- kang vat # 指定几件

Blender 坐标：X 左右，Y 前后（正面朝 -Y），Z 向上；原点在底面中心。尺寸按格子占地（一格 0.7 米）。
发光的部分（灶口、炕洞的火、蜡烛火苗）不在模型里，theme-qijia.js 用代码加。
"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, qj_lib
importlib.reload(qj_lib)
from qj_lib import *

TAU = math.pi * 2


def arch_frame(prefix, cx, y_face, z0, w, h, M, depth=0.03):
    """灶口 / 炕洞口外圈的一圈立砖：两边立砖 + 顶上一道横砖。"""
    for sx in (-1, 1):
        box(f'{prefix}_jamb{sx}', (0.06, depth, h + 0.02), (cx + sx * (w / 2 + 0.03), y_face - depth / 2 + 0.005, z0 - 0.01), M['brick'], bevel=0.008)
    box(f'{prefix}_lintel', (w + 0.16, depth + 0.01, 0.065), (cx, y_face - depth / 2 + 0.005, z0 + h), M['brick'], bevel=0.008)


# ============================================================================ 土炕 3×2 格
def kang():
    M = std_mats()
    W, D = 2.1, 1.4
    fy = -D / 2
    # 炕身：下面一道青砖台脚，上面抹白灰。
    base = box('kang_plinth', (W, D, 0.1), (0, 0, 0), M['brick'], bevel=0.012)
    body = box('kang_body', (W - 0.02, D - 0.02, 0.4), (0, 0, 0.1), M['plaster'], bevel=0.015)
    # 炕洞口（烧炕的灶门）在正面右边：挖进去 0.18。
    mx, mw, mh = W / 2 - 0.25, 0.26, 0.2
    for o in (base, body):
        boolean(o, cutter_box((mw, 0.4, mh), (mx, fy, 0.04)))
    box('kang_mouth_back', (mw + 0.02, 0.02, mh + 0.02), (mx, fy + 0.19, 0.03), M['soot'], bevel=0)
    box('kang_mouth_floor', (mw, 0.2, 0.02), (mx, fy + 0.1, 0.03), M['soot'], bevel=0)
    arch_frame('kang_mouth', mx, fy, 0.04, mw, mh, M)
    # 炕面抹灰 + 苇席，席子四边包一道蓝布。
    box('kang_top', (W - 0.02, D - 0.02, 0.03), (0, 0, 0.5), M['plaster'], bevel=0.01)
    mat_w, mat_d = W - 0.12, D - 0.2
    my = fy + 0.12 + mat_d / 2
    box('kang_mat', (mat_w, mat_d, 0.018), (0, my, 0.53), M['reed'], bevel=0.004, grain=0)
    for sy in (-1, 1):
        box(f'kang_mat_hem{sy}', (mat_w + 0.01, 0.035, 0.022), (0, my + sy * (mat_d / 2 - 0.012), 0.528), M['indigo'], bevel=0.006)
    for sx in (-1, 1):
        box(f'kang_mat_hemx{sx}', (0.035, mat_d + 0.01, 0.022), (sx * (mat_w / 2 - 0.012), my, 0.528), M['indigo'], bevel=0.006)
    # 炕沿：一根榆木方子压在正面，略高出席面。
    box('kang_edge', (W + 0.02, 0.11, 0.1), (0, fy + 0.035, 0.457), M['elm'], bevel=0.015, seg=3, grain=0)
    for sx in (-1, 1):   # 两头的木楔
        box(f'kang_edge_cap{sx}', (0.04, 0.12, 0.11), (sx * (W / 2 - 0.01), fy + 0.035, 0.452), M['elm_dk'], bevel=0.01)
    # 枕头：五个圆筒枕，对着五个睡觉的位置（x 间距 0.42，头朝北墙），两头绣红缎。
    # 炕面上不放被垛和炕桌，免得挡住躺着的人（spotsFor('kang') 的位置铺满了整铺炕）。
    for k, x in enumerate((-0.84, -0.42, 0.0, 0.42, 0.84)):
        py = fy + D - 0.17
        cyl(f'kang_pillow{k}', 0.058, 0.3, (x, py, 0.6), M['cotton'] if k % 2 else M['indigo'], seg=16, axis='X', bevel=0.02)
        for sx in (-1, 1):
            cyl(f'kang_pillow_end{k}{sx}', 0.052, 0.012, (x + sx * 0.152, py, 0.6), M['brocade'], seg=16, axis='X', bevel=0.004)
    export('qj_kang')


# ============================================================================ 灶台 2×1 格
def stove():
    M = std_mats()
    W, D = 1.4, 0.7
    fy = -D / 2
    base = box('stove_plinth', (W, D, 0.12), (0, 0, 0), M['brick'], bevel=0.012)
    body = box('stove_body', (W - 0.03, D - 0.03, 0.6), (0, 0, 0.12), M['plaster'], bevel=0.015)
    top = box('stove_top', (W + 0.04, D + 0.04, 0.05), (0, 0, 0.7), M['brick_top'], bevel=0.012)
    # 灶口：拱形，挖进去 0.22。
    gx, gw = -0.2, 0.26
    for o in (base, body):
        boolean(o, cutter_box((gw, 0.5, 0.13), (gx, fy, 0.06)))
        boolean(o, cutter_cyl(gw / 2, 0.5, (gx, fy, 0.19), axis='Y'))
    box('stove_mouth_back', (gw + 0.02, 0.02, 0.27), (gx, fy + 0.23, 0.05), M['soot'], bevel=0)
    box('stove_mouth_floor', (gw, 0.24, 0.02), (gx, fy + 0.11, 0.05), M['soot'], bevel=0)
    for sx in (-1, 1):
        box(f'stove_mouth_jamb{sx}', (0.06, 0.03, 0.15), (gx + sx * (gw / 2 + 0.03), fy - 0.01, 0.05), M['brick'], bevel=0.008)
    # 拱券：一圈立砖（7 块，绕拱心排）
    for k in range(7):
        a = math.pi * k / 6
        r = gw / 2 + 0.03
        box(f'stove_arch{k}', (0.05, 0.03, 0.07), (gx + r * math.cos(a), fy - 0.01, 0.19 + r * math.sin(a) - 0.035), M['brick'], bevel=0.006, rot=(0, -(a - math.pi / 2), 0))
    # 灶下的灰坑：一小堆炉灰
    lathe('stove_ash', [(0.0, 0.0), (0.16, 0.0), (0.12, 0.015), (0.0, 0.025)], M['ash'], seg=16, at=(gx, fy - 0.1, 0.0), close_bottom=False, scale=(1, 0.55, 1))
    # 大锅：嵌在台面上，木锅盖。
    wx, wy, wr = -0.2, 0.0, 0.33
    boolean(top, cutter_cyl(wr - 0.03, 0.2, (wx, wy, 0.65), seg=32))
    lathe('stove_wok', [(0.0, 0.6), (0.12, 0.605), (0.22, 0.63), (0.29, 0.68), (wr - 0.01, 0.735), (wr + 0.005, 0.75), (wr + 0.012, 0.758), (wr - 0.005, 0.758)], M['iron'], seg=40, at=(wx, wy, 0))
    lathe('stove_lid', [(wr - 0.02, 0.752), (wr - 0.02, 0.775), (0.25, 0.795), (0.12, 0.81), (0.0, 0.813)], M['elm'], seg=40, at=(wx, wy, 0), close_bottom=True)
    box('stove_lid_handle', (0.34, 0.045, 0.04), (wx, wy, 0.806), M['elm_dk'], bevel=0.012, grain=0)
    for sx in (-1, 1):
        box(f'stove_lid_handle_leg{sx}', (0.035, 0.045, 0.03), (wx + sx * 0.14, wy, 0.79), M['elm_dk'], bevel=0.008)
    # 小汤罐：右后边一口小铁罐。
    lathe('stove_pot', [(0.0, 0.75), (0.08, 0.75), (0.11, 0.79), (0.115, 0.84), (0.1, 0.87), (0.105, 0.875), (0.09, 0.878)], M['iron'], seg=24, at=(0.17, 0.12, 0), close_bottom=True)
    lathe('stove_pot_lid', [(0.0, 0.89), (0.06, 0.885), (0.1, 0.872), (0.102, 0.866)], M['elm_dk'], seg=24, at=(0.17, 0.12, 0), close_bottom=False)
    cyl('stove_pot_knob', 0.015, 0.025, (0.17, 0.12, 0.885), M['elm_dk'], seg=10)
    # 烟囱：靠墙的砖砌方柱，上面压一块帽砖；正面贴一张灶王爷的红纸。
    cx, cy = W / 2 - 0.2, -fy - 0.16
    box('stove_chimney', (0.28, 0.28, 1.82), (cx, cy, 0.75), M['brick'], bevel=0.012)
    box('stove_chimney_band', (0.32, 0.32, 0.06), (cx, cy, 1.5), M['brick'], bevel=0.01)
    box('stove_chimney_cap', (0.36, 0.36, 0.06), (cx, cy, 2.57), M['brick_top'], bevel=0.012)
    box('stove_chimney_top', (0.22, 0.22, 0.08), (cx, cy, 2.63), M['brick'], bevel=0.01)
    box('stove_god', (0.17, 0.006, 0.24), (cx, cy - 0.143, 1.12), M['redpaper'], bevel=0)
    box('stove_god_inner', (0.11, 0.004, 0.16), (cx, cy - 0.147, 1.16), M['gold'], bevel=0)
    box('stove_shelf', (0.26, 0.1, 0.025), (cx, cy - 0.19, 1.05), M['elm_dk'], bevel=0.006, grain=0)
    # 一摞碗、一只木勺放在右前角。
    for k in range(3):
        lathe(f'stove_bowl{k}', [(0.0, 0.0), (0.035, 0.0), (0.04, 0.008), (0.065, 0.045), (0.06, 0.047), (0.035, 0.012), (0.0, 0.012)], M['porcelain'], seg=20, at=(0.5, -0.2, 0.75 + k * 0.022))
    cyl('stove_ladle_bowl', 0.045, 0.03, (0.22, -0.22, 0.75), M['elm'], seg=16, r2=0.035, bevel=0.01)
    box('stove_ladle_handle', (0.26, 0.022, 0.016), (0.08, -0.24, 0.765), M['elm'], bevel=0.006, rot=(0, -0.08, 0.15), grain=0)
    export('qj_stove')


# ============================================================================ 供桌（翘头案）2×1 格
def altar():
    M = std_mats()
    TOP = 0.9
    L, Dp = 1.44, 0.46
    # 案面：一整块板，两头翘起来（翘头）。轮廓在 XZ 平面里，沿 Y 挤出。
    n = 8
    curve = [(L / 2 - 0.02 - t * 0.13, TOP + 0.07 * (1 - t) ** 1.8) for t in (i / n for i in range(n + 1))]
    pts = [(-L / 2, TOP - 0.045), (L / 2, TOP - 0.045), (L / 2, TOP + 0.06)] + curve
    pts += [(-x, z) for x, z in reversed(curve)] + [(-L / 2, TOP + 0.06)]
    clean = []
    for p in pts:
        if not clean or math.dist(p, clean[-1]) > 1e-4: clean.append(p)
    prism('altar_top', clean, Dp, M['rosewood'], bevel=0.005, grain=0)
    # 腿：四条方腿，缩进 0.2；腿间两侧有带开光的挡板，脚下托子。
    lx, ly = 0.5, 0.17
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'altar_leg{sx}{sy}', (0.055, 0.055, TOP - 0.045 - 0.05), (sx * lx, sy * ly, 0.05), M['rosewood'], bevel=0.008, grain=2)
        box(f'altar_foot{sx}', (0.075, Dp - 0.02, 0.05), (sx * lx, 0, 0), M['rosewood'], bevel=0.012, grain=1)
        p = box(f'altar_panel{sx}', (0.02, 2 * ly - 0.04, 0.58), (sx * lx, 0, 0.18), M['rosewood'], bevel=0.004, grain=2)
        c = cyl('_cut', 0.11, 0.2, (sx * lx, 0, 0.47), None, seg=28, axis='X')
        # 如意形开光：竖着的椭圆
        c.data.transform(Matrix.Translation((0, 0, 0.47)) @ Matrix.Diagonal((1, 1, 1.6, 1)) @ Matrix.Translation((0, 0, -0.47)))
        boolean(p, c)
        box(f'altar_rail_top{sx}', (0.04, 2 * ly, 0.04), (sx * lx, 0, 0.78), M['rosewood'], bevel=0.008, grain=1)
    # 牙板：前后两条，两头是卷云牙头。
    apron = [(-0.55, TOP - 0.045)]
    apron += [(0.55, TOP - 0.045), (0.55, TOP - 0.2)]
    for i in range(1, 9):
        t = i / 8
        apron.append((0.55 - 0.15 * t, TOP - 0.2 + 0.11 * math.sin(t * math.pi / 2) - 0.02 * math.sin(t * math.pi * 2)))
    apron += [(-x, z) for x, z in reversed(apron[3:])]
    apron.append((-0.55, TOP - 0.2))
    for sy in (-1, 1):
        prism(f'altar_apron{sy}', apron, 0.022, M['rosewood'], at=(0, sy * (ly + 0.02), 0), bevel=0.003, grain=0)
    # 供品：牌位、香炉、两只烛台、一盘果子。
    box('altar_tablet_base', (0.2, 0.1, 0.06), (0, 0.12, TOP), M['lacquer'], bevel=0.01, grain=0)
    box('altar_tablet', (0.15, 0.035, 0.3), (0, 0.12, TOP + 0.06), M['lacquer'], bevel=0.006, grain=2)
    cyl('altar_tablet_crown', 0.075, 0.035, (0, 0.12, TOP + 0.36), M['lacquer'], seg=20, axis='Y', bevel=0.005)
    box('altar_tablet_face', (0.1, 0.004, 0.24), (0, 0.12 - 0.0195, TOP + 0.09), M['gold'], bevel=0)
    # 香炉：三足、两耳。
    bx, by = 0.0, -0.06
    lathe('altar_burner', [(0.0, 0.03), (0.06, 0.03), (0.09, 0.045), (0.1, 0.075), (0.095, 0.1), (0.1, 0.108), (0.104, 0.112), (0.09, 0.112), (0.085, 0.1)], M['bronze'], seg=28, at=(bx, by, TOP))
    lathe('altar_ash', [(0.0, 0.098), (0.087, 0.098)], M['ash'], seg=28, at=(bx, by, TOP), close_top=False)
    for k in range(3):
        a = TAU * k / 3 + math.pi / 2
        cyl(f'altar_burner_foot{k}', 0.012, 0.045, (bx + 0.06 * math.cos(a), by + 0.06 * math.sin(a), TOP), M['bronze'], seg=10, r2=0.008)
    for sx in (-1, 1):
        box(f'altar_burner_ear{sx}', (0.012, 0.035, 0.045), (bx + sx * 0.098, by, TOP + 0.1), M['bronze'], bevel=0.004)
    for k, dx in enumerate((-0.02, 0.0, 0.02)):
        cyl(f'altar_incense{k}', 0.003, 0.17, (bx + dx, by + 0.005 * k, TOP + 0.098), M['candle'], seg=6)
    # 烛台：底座、立杆、承盘。蜡烛本身在代码里加（夜里火苗亮）。
    for sx in (-1, 1):
        x = sx * 0.45
        lathe(f'altar_cs{sx}', [(0.0, 0.0), (0.05, 0.0), (0.052, 0.008), (0.035, 0.018), (0.012, 0.03), (0.01, 0.075), (0.035, 0.082), (0.038, 0.09), (0.03, 0.092), (0.0, 0.092)], M['bronze'], seg=20, at=(x, -0.05, TOP))
    # 一盘果子（供果）
    lathe('altar_plate', [(0.0, 0.0), (0.05, 0.0), (0.06, 0.01), (0.1, 0.022), (0.097, 0.024), (0.05, 0.014), (0.0, 0.014)], M['porcelain'], seg=24, at=(-0.24, -0.05, TOP))
    for k, (dx, dy, dz) in enumerate([(-0.035, -0.02, 0), (0.035, -0.015, 0), (0.0, 0.03, 0), (0.0, 0.0, 0.05)]):
        lathe(f'altar_fruit{k}', [(0.0, -0.03), (0.02, -0.027), (0.03, -0.01), (0.03, 0.005), (0.022, 0.024), (0.0, 0.03)], M['fruit'], seg=14, at=(-0.24 + dx, -0.05 + dy, TOP + 0.045 + dz))
    export('qj_altar')


# ============================================================================ 井 2×2 格
def well_head():
    M = std_mats()
    # 井台：一块方石台。
    box('well_deck', (1.4, 1.4, 0.08), (0, 0, 0), M['stone'], bevel=0.02)
    # 井圈：石砌圆筒，上面压一圈井口石。
    lathe('well_curb', [(0.36, 0.1), (0.36, 0.5), (0.49, 0.5), (0.5, 0.49), (0.5, 0.08), (0.52, 0.06), (0.52, 0.08)], M['stone'], seg=36)
    lathe('well_lip', [(0.35, 0.49), (0.345, 0.57), (0.35, 0.585), (0.37, 0.595), (0.52, 0.595), (0.535, 0.585), (0.54, 0.565), (0.535, 0.505), (0.52, 0.49)], M['stone'], seg=36, close_bottom=False)
    lathe('well_water', [(0.0, 0.12), (0.36, 0.12)], M['water'], seg=36)
    lathe('well_dark', [(0.36, 0.12), (0.36, 0.13)], M['soot'], seg=36)
    # 辘轳：两根立柱，横轴（缠绳），右边一个摇把。
    PH = 1.38
    for sx in (-1, 1):
        box(f'well_post{sx}', (0.11, 0.13, PH - 0.08), (sx * 0.64, 0, 0.08), M['oldwood'], bevel=0.015, grain=2)
        box(f'well_post_foot{sx}', (0.2, 0.26, 0.08), (sx * 0.64, 0, 0.08), M['stone'], bevel=0.015)
        box(f'well_post_cap{sx}', (0.15, 0.17, 0.05), (sx * 0.64, 0, PH), M['oldwood'], bevel=0.015)
    AZ = 1.18
    cyl('well_drum', 0.085, 1.16, (0, 0, AZ), M['oldwood'], seg=16, axis='X', bevel=0.01)
    for k in range(9):    # 缠着的井绳
        cyl(f'well_rope_coil{k}', 0.095, 0.026, (-0.12 + k * 0.03, 0, AZ), M['rope'], seg=16, axis='X', bevel=0.008)
    for sx in (-1, 1):    # 铁箍
        cyl(f'well_hoop{sx}', 0.092, 0.025, (sx * 0.5, 0, AZ), M['iron'], seg=16, axis='X', bevel=0.004)
    cyl('well_axle', 0.025, 0.24, (0.75, 0, AZ), M['iron'], seg=10, axis='X')
    box('well_crank_arm', (0.05, 0.05, 0.34), (0.83, 0, AZ - 0.32), M['oldwood'], bevel=0.01, grain=2)
    cyl('well_crank_handle', 0.025, 0.2, (0.93, 0, AZ - 0.3), M['oldwood'], seg=10, axis='X', bevel=0.006)
    # 垂下去的井绳 + 吊桶挂在井口里。
    cyl('well_rope', 0.009, AZ - 0.45, (0.0, -0.095, 0.45), M['rope'], seg=6)
    lathe('well_pail', [(0.0, 0.3), (0.085, 0.3), (0.1, 0.45), (0.095, 0.45), (0.08, 0.31)], M['oldwood'], seg=18, close_bottom=False, at=(0.0, -0.095, 0.0))
    for k in range(2):
        cyl(f'well_pail_hoop{k}', 0.096 - k * 0.006 + 0.004 * (1 - k), 0.012, (0.0, -0.095, 0.425 - k * 0.1), M['iron'], seg=18)
    box('well_pail_bail', (0.2, 0.008, 0.008), (0.0, -0.095, 0.45 + 0.0), M['iron'], bevel=0)
    export('qj_well_head')


# ============================================================================ 水缸 1×1 格
def vat():
    M = std_mats()
    prof = [(0.0, 0.0), (0.19, 0.0), (0.205, 0.012), (0.24, 0.08), (0.29, 0.22), (0.318, 0.36), (0.322, 0.44),
            (0.31, 0.53), (0.296, 0.6), (0.297, 0.618),
            (0.31, 0.625), (0.326, 0.637), (0.333, 0.652), (0.326, 0.666), (0.31, 0.673), (0.292, 0.668), (0.283, 0.655),
            (0.282, 0.62), (0.29, 0.56)]
    v = lathe('vat_body', prof, M['glaze'], seg=40, close_bottom=False)
    set_mat_by(v, M['clay'], lambda c: c.z < 0.075 or (c.z < 0.65 and (c.x * c.x + c.y * c.y) ** 0.5 < 0.292 and c.z > 0.5))
    lathe('vat_water', [(0.0, 0.575), (0.292, 0.575)], M['water'], seg=40)
    # 木盖：两块拼板盖住大半个缸口，底下钉两道横撑。
    R = 0.338
    def plank(y0, y1, z0, name):
        pts = []
        for i in range(48):
            t = TAU * i / 48
            x, y = R * math.cos(t), R * math.sin(t)
            if y > y1 or y < y0:
                yy = min(max(y, y0), y1)
                xx = math.copysign(min(abs(x), (R * R - yy * yy) ** 0.5), x)
                x, y = xx, yy
            pts.append((x, y))
        clean = []
        for p in pts:
            if not clean or math.dist(p, clean[-1]) > 1e-3: clean.append(p)
        if math.dist(clean[0], clean[-1]) < 1e-3: clean.pop()
        prism(name, clean, 0.028, M['elm'], plane='XY', at=(0, 0, z0), bevel=0.006, grain=1)
    plank(-0.06, 0.13, 0.672, 'vat_lid0')
    plank(0.137, R, 0.672, 'vat_lid1')
    box('vat_lid_cleat', (0.05, 0.38, 0.022), (0.0, 0.14, 0.7), M['elm_dk'], bevel=0.006, grain=1)
    # 葫芦瓢扣在盖上。
    lathe('vat_gourd', [(0.0, 0.0), (0.05, 0.004), (0.075, 0.02), (0.085, 0.04), (0.08, 0.05), (0.0, 0.052)], M['gourd'], seg=20, at=(0.06, 0.16, 0.7), scale=(1, 1.15, 1))
    cyl('vat_gourd_neck', 0.022, 0.14, (0.06, 0.06, 0.725), M['gourd'], seg=12, r2=0.014, axis='Y', bevel=0.006)
    export('qj_vat')


# ============================================================================ 石磨 2×2 格
def millstone():
    M = std_mats()
    # 磨台：石砌的圆墩
    lathe('mill_base', [(0.0, 0.0), (0.52, 0.0), (0.52, 0.38), (0.5, 0.4), (0.0, 0.4)], M['stone'], seg=36, close_bottom=False)
    # 磨盘：大石盘，带一圈矮沿，正面一个出面的嘴。
    lathe('mill_tray', [(0.0, 0.48), (0.6, 0.48), (0.6, 0.505), (0.615, 0.52), (0.64, 0.52), (0.66, 0.505), (0.665, 0.42), (0.65, 0.4), (0.0, 0.4)], M['granite'], seg=40)
    box('mill_spout', (0.16, 0.16, 0.08), (0.0, -0.69, 0.42), M['granite'], bevel=0.015)
    # 撒在盘上的面粉，一圈 + 嘴边一小堆
    lathe('mill_flour', [(0.36, 0.48), (0.375, 0.486), (0.41, 0.484), (0.45, 0.4805)], M['flour'], seg=40)
    lathe('mill_flour_heap', [(0.0, 0.53), (0.04, 0.522), (0.08, 0.5), (0.1, 0.48)], M['flour'], seg=16, at=(0.0, -0.5, 0.0), scale=(1.3, 1, 1))
    # 下扇（不转）、上扇（推着转），上扇顶面一圈凸沿兜着粮食，一个磨眼。
    lathe('mill_lower', [(0.0, 0.48), (0.355, 0.48), (0.365, 0.49), (0.365, 0.615), (0.355, 0.625), (0.0, 0.625)], M['granite'], seg=40)
    lathe('mill_upper', [(0.0, 0.76), (0.3, 0.76), (0.31, 0.79), (0.355, 0.79), (0.365, 0.78), (0.365, 0.64), (0.355, 0.63), (0.0, 0.63)], M['granite'], seg=40)
    lathe('mill_grain', [(0.0, 0.775), (0.15, 0.772), (0.28, 0.762)], M['grain'], seg=24)
    lathe('mill_eye', [(0.0, 0.776), (0.04, 0.776)], M['soot'], seg=16, at=(0.12, 0.05, 0.0))
    # 磨耳：上扇侧面一个木桩，推杆插在上面，伸向正面。
    box('mill_ear', (0.1, 0.1, 0.09), (0.4, -0.05, 0.665), M['oldwood'], bevel=0.012)
    cyl('mill_pole', 0.028, 1.05, (0.41, -0.55, 0.72), M['oldwood'], seg=12, axis='Y', bevel=0.008)
    cyl('mill_pole_peg', 0.02, 0.12, (0.41, -0.05, 0.66), M['oldwood'], seg=10, bevel=0.005)
    export('qj_millstone')


ALL = {'kang': kang, 'stove': stove, 'altar': altar, 'well_head': well_head, 'vat': vat, 'millstone': millstone}


# ============================================================================ 书案 2×1 格
def desk():
    M = std_mats()
    TOP = 0.79
    box('desk_top', (1.32, 0.56, 0.045), (0, 0, TOP - 0.045), M['elm'], bevel=0.008, grain=0)
    box('desk_top_edge', (1.34, 0.58, 0.03), (0, 0, TOP - 0.075), M['elm_dk'], bevel=0.008, grain=0)
    lx, ly = 0.58, 0.21
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'desk_leg{sx}{sy}', (0.05, 0.05, TOP - 0.075), (sx * lx, sy * ly, 0), M['elm_dk'], bevel=0.008, grain=2)
        box(f'desk_side_rail{sx}', (0.03, 2 * ly, 0.04), (sx * lx, 0, 0.12), M['elm_dk'], bevel=0.006, grain=1)
    # 前后的牙条 + 两头的抽屉（无抽屉面板只做一道浅线）
    for sy in (-1, 1):
        box(f'desk_apron{sy}', (2 * lx - 0.05, 0.02, 0.07), (0, sy * (ly + 0.012), TOP - 0.145), M['elm_dk'], bevel=0.004, grain=0)
    box('desk_stretcher', (2 * lx, 0.03, 0.035), (0, ly, 0.12), M['elm_dk'], bevel=0.006, grain=0)
    # 纸、镇纸、砚台、笔架、笔筒
    box('desk_paper', (0.48, 0.32, 0.004), (-0.1, -0.03, TOP), M['cotton'], bevel=0, grain=0)
    box('desk_weight', (0.3, 0.025, 0.018), (-0.1, 0.11, TOP + 0.004), M['rosewood'], bevel=0.004, grain=0)
    ink = box('desk_inkstone', (0.13, 0.18, 0.03), (0.38, -0.02, TOP), M['iron'], bevel=0.008)
    boolean(ink, cutter_box((0.09, 0.1, 0.03), (0.38, -0.04, TOP + 0.018)))
    box('desk_ink', (0.09, 0.1, 0.002), (0.38, -0.04, TOP + 0.018), M['soot'], bevel=0)
    lathe('desk_brushpot', [(0.0, 0.0), (0.045, 0.0), (0.048, 0.01), (0.048, 0.13), (0.042, 0.13), (0.042, 0.01)], M['porcelain'], seg=20, at=(-0.48, 0.15, TOP))
    for k, (dx, dy, a) in enumerate([(-0.012, 0.0, 0.12), (0.01, 0.008, -0.1), (0.0, -0.012, 0.05)]):
        cyl(f'desk_brush{k}', 0.005, 0.22, (-0.48 + dx, 0.15 + dy, TOP + 0.02), M['elm'], seg=6)
    cyl('desk_brush_rest', 0.004, 0.2, (0.05, 0.16, TOP + 0.03), M['elm'], seg=6, axis='X')   # 笔架上搁着的毛笔
    box('desk_rest', (0.16, 0.025, 0.035), (0.05, 0.16, TOP), M['rosewood'], bevel=0.006, grain=0)
    export('qj_desk')


# ============================================================================ 旧物匣 1×1 格
def keepsake_chest():
    M = std_mats()
    W, D, H = 0.56, 0.38, 0.32
    box('chest_body', (W, D, H), (0, 0, 0.03), M['lacquer'], bevel=0.012, grain=0)
    box('chest_lid', (W + 0.02, D + 0.02, 0.07), (0, 0, H + 0.03), M['lacquer'], bevel=0.018, grain=0)
    box('chest_lid_line', (W + 0.004, D + 0.004, 0.006), (0, 0, H + 0.025), M['soot'], bevel=0)
    for sx in (-1, 1):   # 底座小脚
        for sy in (-1, 1):
            box(f'chest_foot{sx}{sy}', (0.06, 0.06, 0.03), (sx * (W / 2 - 0.04), sy * (D / 2 - 0.04), 0), M['rosewood'], bevel=0.006)
    # 铜包角、铜面页、锁
    for sx in (-1, 1):
        for sz in (0.03, H + 0.03 + 0.07 - 0.05):
            for sy in (-1, 1):
                box(f'chest_corner{sx}{sy}{sz}', (0.05, 0.05, 0.05), (sx * (W / 2 - 0.02), sy * (D / 2 - 0.02), sz), M['gold'], bevel=0.008)
    box('chest_hasp', (0.1, 0.008, 0.1), (0, -D / 2 - 0.003, H - 0.06), M['gold'], bevel=0.004)
    box('chest_lock', (0.06, 0.015, 0.03), (0, -D / 2 - 0.012, H - 0.05), M['gold'], bevel=0.004)
    for sx in (-1, 1):   # 两边的提环
        cyl(f'chest_ring{sx}', 0.03, 0.008, (sx * (W / 2 + 0.004), 0, H * 0.65), M['gold'], seg=16, axis='X')
    export('qj_keepsake_chest')


# ============================================================================ 柴垛 3×2 格
def woodpile():
    M = std_mats()
    import random
    R = random.Random(7)
    bark = material('bark', derived('t_bark', 'm_walnut_board', tint=(0.75, 0.7, 0.62), sat=0.6), rough=0.95, tile=0.5)
    endg = material('endgrain', derived('t_endgrain2', 'm_oak_board', tint=(0.92, 0.8, 0.64), gain=0.85, sat=0.6), rough=0.9, tile=0.15)
    # 靠后墙码三层劈柴：每根是一段半圆/扇形柱（劈开的面朝外），两头露出浅色木心。
    LEN = 0.6
    rows = 6
    for row in range(rows):
        n = 10 - (row // 2)
        for k in range(n):
            x = -0.95 + 0.06 * (row % 2) + k * 0.19 + (row // 2) * 0.09
            r = 0.075 + R.random() * 0.02
            z = 0.075 + row * 0.135
            for col, y in enumerate((0.33, -0.3 + 0.33)):
                if row >= 4 and col == 1: continue
                o = cyl(f'wp_log{row}_{k}_{col}', r, LEN - 0.04 * R.random(), (x + R.uniform(-0.01, 0.01), y + R.uniform(-0.03, 0.03), z), bark, seg=7, axis='Y', bevel=0.006)
                o.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(R.random() * 6.28, 4, 'Y') @ Matrix.Translation((-x, -y, -z)))
                set_mat_by(o, endg, lambda c, y=y: abs(c.y - y) > LEN / 2 - 0.05)
    # 前头：树墩砧板 + 斧子 + 几块劈好的柴
    cyl('wp_block', 0.2, 0.4, (0.7, -0.48, 0), bark, seg=14, bevel=0.01)
    lathe('wp_block_top', [(0.0, 0.401), (0.19, 0.401)], endg, seg=14, at=(0.7, -0.48, 0))
    box('wp_axe_handle', (0.035, 0.035, 0.55), (0.0, 0.0, 0.0), M['oldwood'], bevel=0.008, grain=2)
    ax = bpy.data.objects['wp_axe_handle']
    ax.data.transform(Matrix.Translation((0.62, -0.48, 0.38)) @ Matrix.Rotation(0.6, 4, 'Y'))
    head = box('wp_axe_head', (0.16, 0.025, 0.1), (0.0, 0.0, -0.05), M['iron'], bevel=0.004)
    head.data.transform(Matrix.Translation((0.62, -0.48, 0.38)) @ Matrix.Rotation(0.6, 4, 'Y') @ Matrix.Translation((0.05, 0, 0.5)))
    for k in range(4):
        o = cyl(f'wp_split{k}', 0.06, 0.32, (0.25 + k * 0.08, -0.5 + (k % 2) * 0.05, 0.06), bark, seg=6, axis='X', bevel=0.005)
    export('qj_woodpile')


# ============================================================================ 石凳 2×1 格
def stone_bench():
    M = std_mats()
    box('bench_slab', (1.3, 0.4, 0.1), (0, 0, 0.35), M['stone'], bevel=0.02, seg=3, grain=0)
    for sx in (-1, 1):
        box(f'bench_leg{sx}', (0.24, 0.32, 0.35), (sx * 0.42, 0, 0), M['stone'], bevel=0.02, seg=2)
    export('qj_stone_bench')


# ============================================================================ 门槛 3×1 格
def threshold():
    M = std_mats()
    box('thr_stone', (2.1, 0.36, 0.12), (0, 0, 0), M['stone'], bevel=0.02, seg=3, grain=0)
    box('thr_wood', (1.9, 0.14, 0.06), (0, 0.06, 0.12), M['oldwood'], bevel=0.012, seg=2, grain=0)
    for sx in (-1, 1):
        box(f'thr_block{sx}', (0.18, 0.3, 0.1), (sx * 0.96, 0.0, 0.12), M['stone'], bevel=0.02)
    export('qj_threshold')


# ============================================================================ 猪槽 3×1 格
def trough():
    M = std_mats()
    t = box('trough_body', (2.0, 0.42, 0.3), (0, 0, 0), M['stone'], bevel=0.025, seg=2, grain=0)
    boolean(t, cutter_box((1.84, 0.28, 0.3), (0, 0, 0.08)))
    box('trough_feed', (1.82, 0.27, 0.05), (0, 0, 0.08), M['ash'], bevel=0)
    export('qj_trough')


# ============================================================================ 鸡笼 2×2 格
def hen(prefix, at, a, M, sit=False):
    """一只母鸡：身子、尾巴、脖子、头、鸡冠、喙、腿。at=(x,y)，a=朝向。"""
    feather = material('feather', derived('t_feather', 'm_rug_wool', tint=(1.0, 0.62, 0.34), gain=0.95), rough=0.9, tile=0.15)
    comb = material('comb', color=srgb('#B02A22'), rough=0.6)
    beak = material('beak', color=srgb('#D9A050'), rough=0.6)
    parts = []
    z0 = 0.0 if sit else 0.09
    parts.append(lathe(f'{prefix}_body', [(0.0, -0.08), (0.05, -0.075), (0.085, -0.04), (0.095, 0.0), (0.085, 0.04), (0.05, 0.07), (0.0, 0.08)], feather, seg=16, scale=(0.95, 1.35, 0.95)))
    parts.append(lathe(f'{prefix}_tail', [(0.0, -0.04), (0.03, -0.03), (0.04, 0.0), (0.03, 0.03), (0.0, 0.05)], feather, seg=10, at=(0, 0.1, 0.06), scale=(0.5, 1.0, 1.4)))
    parts.append(lathe(f'{prefix}_head', [(0.0, -0.04), (0.03, -0.03), (0.04, 0.0), (0.03, 0.03), (0.0, 0.04)], feather, seg=12, at=(0, -0.1, 0.1)))
    parts.append(cyl(f'{prefix}_neck', 0.035, 0.08, (0, -0.085, 0.03), feather, seg=10))
    parts.append(box(f'{prefix}_comb', (0.012, 0.05, 0.035), (0, -0.1, 0.13), comb, bevel=0.005))
    parts.append(box(f'{prefix}_wattle', (0.01, 0.015, 0.025), (0, -0.135, 0.07), comb, bevel=0.004))
    parts.append(cyl(f'{prefix}_beak', 0.012, 0.03, (0, -0.15, 0.1), beak, seg=6, r2=0.002, axis='Y'))
    if not sit:
        for sx in (-1, 1):
            parts.append(cyl(f'{prefix}_leg{sx}', 0.007, 0.09, (sx * 0.03, 0.0, -0.09), beak, seg=6))
    for o in parts:
        o.data.transform(Matrix.Translation((at[0], at[1], z0 + 0.08)) @ Matrix.Rotation(a, 4, 'Z'))


def coop():
    M = std_mats()
    bam = material('bamboo', derived('t_bamboo2', 'm_oak_board', tint=(0.74, 0.66, 0.46), sat=0.55), rough=0.7, tile=0.6)
    R0, H = 0.6, 0.62
    # 竹编罩笼：底圈 + 几道横箍 + 一圈竖篾（竖篾按罩子的圆顶弯）
    def dome_r(z): return R0 * math.sqrt(max(0.0, 1 - (z / H) ** 2))
    lathe('coop_base_ring', [(R0 - 0.02, 0.0), (R0 + 0.02, 0.0), (R0 + 0.02, 0.05), (R0 - 0.02, 0.05)], bam, seg=40, close_top=True)
    for k, z in enumerate((0.2, 0.36, 0.48, 0.56)):
        r = dome_r(z)
        lathe(f'coop_hoop{k}', [(r - 0.012, z - 0.012), (r + 0.012, z - 0.012), (r + 0.012, z + 0.012), (r - 0.012, z + 0.012), (r - 0.012, z - 0.012)], bam, seg=36)
    nrib = 28
    for i in range(nrib):
        a = TAU * i / nrib
        pts = []
        steps = 10
        for j in range(steps + 1):
            z = H * j / steps * 0.98
            pts.append((dome_r(z), z))
        # 每根竖篾：沿弧线排一串小方条
        for j in range(steps):
            (r1, z1), (r2, z2) = pts[j], pts[j + 1]
            mx, mz = (r1 + r2) / 2, (z1 + z2) / 2
            ln = math.dist((r1, z1), (r2, z2))
            tilt = math.atan2(r2 - r1, z2 - z1)
            o = box(f'coop_rib{i}_{j}', (0.012, 0.02, ln + 0.004), (0, 0, -ln / 2 - 0.002), bam, bevel=0.003, seg=1)
            o.data.transform(Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((mx, 0, mz)) @ Matrix.Rotation(tilt, 4, 'Y'))
    lathe('coop_top', [(0.0, H + 0.01), (0.08, H - 0.005), (0.1, H - 0.03)], material('straw2', derived('t_straw', 'm_linen', tint=(1.0, 0.82, 0.5), gain=0.95), rough=0.95, tile=0.4), seg=16)
    # 草垫、食槽
    lathe('coop_straw', [(0.0, 0.012), (R0 - 0.06, 0.008), (R0 - 0.03, 0.0)], M['straw'], seg=32)
    box('coop_feeder', (0.36, 0.1, 0.06), (0.2, -0.62, 0), M['oldwood'], bevel=0.01, grain=0)
    box('coop_feed', (0.32, 0.07, 0.01), (0.2, -0.62, 0.05), M['grain'], bevel=0)
    # 鸡：笼里一只卧着，笼外两只在啄食
    hen('hen0', (-0.1, 0.1), 0.6, M, sit=True)
    hen('hen1', (0.5, -0.78), 2.6, M)
    hen('hen2', (-0.45, -0.68), -0.4, M)
    export('qj_coop')


# ============================================================================ 晾衣绳 4×1 格
def cloth(name, w, h, at, mat, sag=0.03, wave=0.02, nx=10, ny=8):
    """挂着的布：顶边贴着绳子，往下有一点褶。at=(cx, cy, 顶边 z)。"""
    bm = bmesh.new()
    lay = bm.loops.layers.uv.verify()
    grid = [[bm.verts.new((at[0] - w / 2 + w * i / nx, at[1] + wave * math.sin(i / nx * math.pi * 3 + j * 0.2) * (0.4 + j / ny), at[2] - h * j / ny - sag * math.sin(i / nx * math.pi) * 0)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
            for l, (u, v) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                l[lay].uv = (u / nx * w / 0.5, 1 - v / ny * h / 0.5)
    r = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.008)
    o = qj_lib._obj(name, bm, mat, uv='own')
    return o


def clothesline():
    M = std_mats()
    W = 2.8
    px = W / 2 - 0.1
    for sx in (-1, 1):
        box(f'cl_post{sx}', (0.075, 0.075, 1.8), (sx * px, 0, 0), M['oldwood'], bevel=0.012, grain=2)
        box(f'cl_arm{sx}', (0.05, 0.05, 0.05), (sx * px, 0, 1.68), M['oldwood'], bevel=0.008)
        box(f'cl_foot{sx}', (0.2, 0.2, 0.06), (sx * px, 0, 0), M['stone'], bevel=0.02)
    # 绳子：中间稍微下垂
    n = 16
    for i in range(n):
        x1 = -px + 2 * px * i / n; x2 = -px + 2 * px * (i + 1) / n
        z1 = 1.72 - 0.06 * math.sin(math.pi * i / n); z2 = 1.72 - 0.06 * math.sin(math.pi * (i + 1) / n)
        o = cyl(f'cl_rope{i}', 0.007, math.dist((x1, z1), (x2, z2)) + 0.002, ((x1 + x2) / 2, 0, (z1 + z2) / 2), M['rope'], seg=6, axis='X')
        o.data.transform(Matrix.Translation(((x1 + x2) / 2, 0, (z1 + z2) / 2)) @ Matrix.Rotation(math.atan2(z1 - z2, x2 - x1), 4, 'Y') @ Matrix.Translation((-(x1 + x2) / 2, 0, -(z1 + z2) / 2)))
    def rope_z(x): return 1.72 - 0.06 * math.sin(math.pi * (x + px) / (2 * px))
    cloth('cl_jacket', 0.55, 0.62, (-0.75, 0, rope_z(-0.75) - 0.005), M['indigo'])
    cloth('cl_sheet', 0.8, 0.9, (0.1, 0, rope_z(0.1) - 0.005), M['cotton'])
    cloth('cl_cloth', 0.48, 0.48, (0.85, 0, rope_z(0.85) - 0.005), M['brocade'])
    for x in (-0.98, -0.52, -0.28, 0.48, 0.63, 1.07):   # 木夹子
        box(f'cl_peg{x}', (0.015, 0.025, 0.06), (x, 0, rope_z(x) - 0.035), M['elm'], bevel=0.004)
    export('qj_clothesline')


ALL.update({'desk': desk, 'keepsake_chest': keepsake_chest, 'woodpile': woodpile, 'stone_bench': stone_bench,
            'threshold': threshold, 'trough': trough, 'coop': coop, 'clothesline': clothesline})

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (args or list(ALL)):
        reset()
        ALL[name]()
