"""洗澡用的两件：贫寒农家灶间里的木澡盆、富户净房里的浴桶。导出 public/models/qj_bath_tub.glb、qj_bath_barrel.glb。

用法（在 web3d/ 下）：
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_bath.py              # 两件都建
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_bath.py -- bath_tub

约定同 build_qj_props.py：X 左右，Y 前后（正面朝 -Y），Z 向上；原点在底面中心。
人坐进去时水面盖住身子，只露肩膀和头，所以水面不透明、颜色比洗衣盆的水浅一点，像冒着热气的温水。
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, qj_lib
importlib.reload(qj_lib)
from qj_lib import *
from build_qj_props import rod, ring, jitter

TAU = math.pi * 2


def staves(prefix, r_bot, r_top, h, n, mat, scale=(1, 1, 1)):
    """桶身外面一圈竖缝：每块桶板之间一道深色细条，看得出是一块块板箍起来的。"""
    sx, sy, _ = scale
    for k in range(n):
        a = TAU * k / n
        p1 = (math.cos(a) * (r_bot + 0.002) * sx, math.sin(a) * (r_bot + 0.002) * sy, 0.01)
        p2 = (math.cos(a) * (r_top + 0.002) * sx, math.sin(a) * (r_top + 0.002) * sy, h - 0.01)
        rod(f'{prefix}_seam{k}', p1, p2, 0.004, mat, seg=4)


# ============================================================================ 木澡盆（贫寒农家，灶间）
def bath_tub():
    M = std_mats()
    warm = material('bathwater', color=srgb('#5F7F7C'), rough=0.08)
    rb, rt, H, T = 0.43, 0.48, 0.56, 0.03
    # 桶身：外壁往上微微张开，口沿一圈厚边，里面掏空到底板
    lathe('bt_body', [(0.0, 0.0), (rb, 0.0), (rt, H), (rt - T, H), (rb - T, 0.04), (0.0, 0.04)], M['oldwood'], seg=36)
    staves('bt', rb, rt, H, 22, M['elm_dk'])
    for k, z in enumerate((0.07, 0.3, 0.5)):          # 三道铁箍
        r = rb + (rt - rb) * z / H + 0.004
        ring(f'bt_hoop{k}', r - 0.004, r + 0.006, 0.03, M['iron'], seg=36, at=(0, 0, z))
    lathe('bt_water', [(0.0, 0.42), (rt - T - 0.005, 0.42)], warm, seg=32)
    # 葫芦瓢浮在水上
    lathe('bt_gourd', [(0.0, 0.0), (0.06, 0.01), (0.085, 0.04), (0.09, 0.05), (0.0, 0.05)], M['gourd'], seg=16, at=(0.16, -0.12, 0.395))
    rod('bt_gourd_handle', (0.24, -0.12, 0.44), (0.33, -0.12, 0.47), 0.016, M['gourd'], seg=8, r2=0.01)
    # 一条粗布巾搭在后沿上，里外各垂一截
    y0, z0 = rt - T / 2, H
    box('bt_towel_top', (0.24, 0.08, 0.016), (-0.12, y0, z0), M['cotton'], bevel=0.005)
    box('bt_towel_in', (0.24, 0.012, 0.14), (-0.12, y0 - 0.042, z0 - 0.13), M['cotton'], bevel=0.004)
    box('bt_towel_out', (0.24, 0.012, 0.2), (-0.12, y0 + 0.042, z0 - 0.19), M['cotton'], bevel=0.004)
    export('qj_bath_tub')


# ============================================================================ 浴桶（富户，净房）
def bath_barrel():
    M = std_mats()
    warm = material('bathwater_rich', color=srgb('#6E8C86'), rough=0.06)
    petal = material('petal', color=srgb('#C2463E'), rough=0.7)
    S = (1.0, 0.74, 1.0)                               # 椭圆桶：长 1.2、宽 0.9 左右
    rb, rt, H, T = 0.55, 0.6, 0.8, 0.035
    lathe('bb_body', [(0.0, 0.0), (rb, 0.0), (rt, H), (rt - T, H), (rb - T, 0.05), (0.0, 0.05)], M['lacquer'], seg=48, scale=S)
    # 口沿压一圈紫檀厚边
    lathe('bb_rim', [(rt - T - 0.01, H - 0.005), (rt + 0.012, H - 0.005), (rt + 0.012, H + 0.025), (rt - T - 0.01, H + 0.025)], M['rosewood'], seg=48, scale=S)
    staves('bb', rb, rt, H, 30, M['rosewood'], scale=S)
    for k, z in enumerate((0.09, 0.42, 0.7)):          # 三道铜箍
        r = rb + (rt - rb) * z / H + 0.004
        ring(f'bb_hoop{k}', r - 0.004, r + 0.008, 0.04, M['bronze'], seg=48, at=(0, 0, z)).scale = S
    # 底下四只矮脚
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'bb_foot{sx}{sy}', (0.09, 0.09, 0.05), (sx * 0.36, sy * 0.24, -0.0), M['rosewood'], bevel=0.01)
    lathe('bb_water', [(0.0, 0.62), (rt - T - 0.008, 0.62)], warm, seg=40, scale=S)
    rng = random.Random(7)
    for k in range(14):                                # 水面上漂的花瓣
        a, r = rng.random() * TAU, 0.12 + rng.random() * 0.36
        p = lathe(f'bb_petal{k}', [(0.0, 0.0), (0.022, 0.0), (0.0, 0.004)], petal, seg=8,
                  at=(math.cos(a) * r * S[0], math.sin(a) * r * S[1], 0.622))
        p.scale = (1.0, 0.6, 1.0); p.rotation_euler = (0, 0, rng.random() * TAU)
    # 搭在桶沿上的白巾
    y0, z0 = rt * S[1] - T / 2, H + 0.025
    box('bb_towel_top', (0.32, 0.09, 0.016), (0.2, y0, z0), M['cotton'], bevel=0.005)
    box('bb_towel_in', (0.32, 0.012, 0.12), (0.2, y0 - 0.048, z0 - 0.11), M['cotton'], bevel=0.004)
    box('bb_towel_out', (0.32, 0.012, 0.26), (0.2, y0 + 0.048, z0 - 0.25), M['cotton'], bevel=0.004)
    # 前面一只踏脚凳，跨进桶用
    box('bb_step', (0.5, 0.26, 0.05), (0, -rt * S[1] - 0.2, 0.25), M['rosewood'], bevel=0.01)
    for sx in (-1, 1):
        box(f'bb_step_leg{sx}', (0.05, 0.22, 0.25), (sx * 0.2, -rt * S[1] - 0.2, 0.0), M['rosewood'], bevel=0.008)
    export('qj_bath_barrel')


ALL = {f.__name__: f for f in (bath_tub, bath_barrel)}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (args or list(ALL)):
        reset()
        random.seed(name)
        ALL[name]()
