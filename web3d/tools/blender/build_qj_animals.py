"""程家大院的牲口和宠物（黄牛、枣红马、田园犬、狸花猫、画眉鸟笼）和两件牲口房（牛棚、马厩）。

用法（在 web3d/ 下）：
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_animals.py              # 全部
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/build_qj_animals.py -- cow dog

约定同 build_qj.py：单位米，X 左右，Y 前后（正面朝 -Y），Z 向上；整只的原点在四脚着地的底面中心。
导出成 glTF 后正面朝 +Z。

动物要在 three.js 里动，所以不合并成一个网格，而是分件导出成命名的节点，节点原点放在关节上：
  body（原点在两条后腿的胯）→ head（脖子根）→ jaw / ear_l / ear_r
                           → tail（尾根）、leg_fl / leg_fr / leg_bl / leg_br（肩、胯）
鸟笼：cage（笼子，原点在顶上挂钩）、bird（脚踩在栖杆上）→ bird_head、bird_tail、wing_l、wing_r。
左右按动物自己说：动物朝 -Y 时它的左边是 +X（glTF 里朝 +Z，左边也是 +X）。

身体是「沿一条脊线放一串椭圆截面再蒙皮」（tube），圆润但比人物写实一点；皮毛是程序生成的小贴图。
"""
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib, qj_lib
importlib.reload(qj_lib)
from qj_lib import *
from qj_lib import _obj
import build_qj_props as props
from build_qj_props import P, rod, bar, xf, jitter, tex_straw

TAU = math.pi * 2


# ============================================================================ 程序贴图：皮毛
def tex_fur(name, base, size=256, seed=1, var=0.07, stripes=None, dark=None):
    """皮毛：顺着身子（v 方向）的细毛丝，深浅一点点起伏。stripes=(条数, 粗细) 时加狸花的横纹。"""
    path = os.path.join(CACHE, name + '.jpg')
    if os.path.exists(path): return path
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    # 毛丝：横向（u）变化快、纵向（v）变化慢
    n = rng.random((size // 16 + 2, size)).astype(np.float32)
    t = (y / 16) % 1.0
    i0 = (y // 16).astype(int)
    hair = n[i0, x.astype(int)] * (1 - t) + n[i0 + 1, x.astype(int)] * t
    hair = (hair + np.roll(hair, 1, 1) + np.roll(hair, -1, 1)) / 3
    blot = rng.random((9, 9)).astype(np.float32)
    bi = (y / size * 8).astype(int), (x / size * 8).astype(int)
    bt = (y / size * 8) % 1.0, (x / size * 8) % 1.0
    b = (blot[bi[0], bi[1]] * (1 - bt[0]) * (1 - bt[1]) + blot[bi[0] + 1, bi[1]] * bt[0] * (1 - bt[1]) +
         blot[bi[0], bi[1] + 1] * (1 - bt[0]) * bt[1] + blot[bi[0] + 1, bi[1] + 1] * bt[0] * bt[1])
    k = 1 + var * (hair - 0.5) * 2 + var * 0.8 * (b - 0.5)
    a = np.array(base, np.float32)[None, None, :] * k[..., None]
    if stripes:
        cnt, wid = stripes
        ph = y / size * TAU * cnt + 1.6 * np.sin(x / size * TAU * 2 + 0.7) + 0.9 * np.sin(x / size * TAU * 5)
        s = np.sin(ph) + 0.35 * (hair - 0.5)
        m = np.clip((s - (1 - wid * 2)) / 0.25, 0, 1)
        a = a * (1 - m[..., None]) + np.array(dark, np.float32)[None, None, :] * k[..., None] * m[..., None]
    return qj_lib._save_jpg(name, a)


def lin(h):
    """'#RRGGBB' → 0..1 的 sRGB（贴图用，贴图本身就是 sRGB）。"""
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def fur(name, hexcol, tile=0.35, rough=0.85, **kw):
    return material(name, tex_fur('a_' + name, lin(hexcol), seed=hash(name) % 1000, **kw), rough=rough, tile=tile)


def flat(name, hexcol, rough=0.6, metal=0.0):
    return material(name, color=srgb(hexcol), rough=rough, metal=metal)


# ============================================================================ 几何：蒙皮管子、椭球
def densify(pts, n):
    """Catmull-Rom 插值，每两点之间加 n 个点（位置和半径一起插），身子不再一节一节的。"""
    if n <= 0 or len(pts) < 3: return pts
    P = [Vector(p) for p in pts]
    out = []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
        for k in range(n + 1):
            t = k / (n + 1)
            q = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
            q[3] = max(q[3], 0.0); q[4] = max(q[4], 0.0)
            out.append(tuple(q))
    out.append(tuple(P[-1]))
    return out


def tube(name, pts, mat, seg=10, ref=(1, 0, 0), caps=(True, True), cap_k=1.0, closed=False, power=2.0, tile=None, sub=0):
    """沿折线 pts=[(x,y,z,ra,rb),...] 放椭圆截面蒙皮。ra 沿 ref 方向（默认 X，左右），rb 沿 t×ref（朝上或朝前）。
    两头 caps=True 时收成圆头（cap_k 调圆头长短）；半径给 0 的点收成尖。closed=True 是闭合的环（笼头的带子）。"""
    tile = tile or TILE.get(mat.name if mat else '', 0.3)
    if not closed: pts = densify(pts, sub)
    ref = Vector(ref)
    n = len(pts)
    Pp = [Vector(p[:3]) for p in pts]
    T = []
    for i in range(n):
        if closed: d = Pp[(i + 1) % n] - Pp[i - 1]
        else: d = Pp[min(n - 1, i + 1)] - Pp[max(0, i - 1)]
        T.append(d.normalized())
    rings = []   # (centre, s, b, ra, rb)
    prev_s = None
    for i in range(n):
        t = T[i]
        s = ref - ref.dot(t) * t
        if s.length < 1e-3: s = prev_s
        s = s.normalized(); prev_s = s
        b = t.cross(s)
        rings.append((Pp[i], s, b, pts[i][3], pts[i][4], t))
    full = []
    def capr(end):
        c, s, b, ra, rb, t = rings[0] if end == 0 else rings[-1]
        sg = -1 if end == 0 else 1
        r = (ra + rb) / 2 * cap_k
        out = []
        for th in (0.55, 0.95, 1.3):
            out.append((c + t * sg * r * math.sin(th), s, b, ra * math.cos(th), rb * math.cos(th), t))
        return out
    if caps[0] and not closed and rings[0][3] > 1e-4: full += list(reversed(capr(0)))
    full += rings
    if caps[1] and not closed and rings[-1][3] > 1e-4: full += capr(1)
    bm = bmesh.new()
    lay = bm.loops.layers.uv.verify()
    vr = []
    for (c, s, b, ra, rb, t) in full:
        if ra < 1e-4 and rb < 1e-4:
            vr.append([bm.verts.new(c)]); continue
        ring = []
        for k in range(seg):
            a = TAU * k / seg
            ca, sa = math.cos(a), math.sin(a)
            ex = 2.0 / power
            cx = math.copysign(abs(ca) ** ex, ca); sy = math.copysign(abs(sa) ** ex, sa)
            ring.append(bm.verts.new(c + s * ra * cx + b * rb * sy))
        vr.append(ring)
    # 端点：最外一圈收成一个点
    def tip(ring_i, outward):
        c = full[ring_i][0]; t = full[ring_i][5]
        r = (full[ring_i][3] + full[ring_i][4]) / 2
        return bm.verts.new(c + t * outward * r * 0.35)
    if not closed and caps[0] and len(vr[0]) > 1 and rings[0][3] > 1e-4: vr.insert(0, [tip(0, -1)]); full.insert(0, full[0])
    if not closed and caps[1] and len(vr[-1]) > 1 and rings[-1][3] > 1e-4: vr.append([tip(len(full) - 1, 1)]); full.append(full[-1])
    L = [0.0]
    for i in range(1, len(full)): L.append(L[-1] + (full[i][0] - full[i - 1][0]).length)
    m = len(vr)
    pairs = [(i, i + 1) for i in range(m - 1)] + ([(m - 1, 0)] if closed else [])
    for i, j in pairs:
        A, B = vr[i], vr[j]
        vA, vB = L[i] / tile, (L[j] if j > i else L[-1] + (full[0][0] - full[-1][0]).length) / tile
        for k in range(seg):
            k2 = k + 1
            if len(A) == 1 and len(B) == 1: continue
            if len(A) == 1: vs = [A[0], B[k2 % seg], B[k]]; uv = [((k + .5) / seg, vA), (k2 / seg, vB), (k / seg, vB)]
            elif len(B) == 1: vs = [A[k], A[k2 % seg], B[0]]; uv = [(k / seg, vA), (k2 / seg, vA), ((k + .5) / seg, vB)]
            else: vs = [A[k], A[k2 % seg], B[k2 % seg], B[k]]; uv = [(k / seg, vA), (k2 / seg, vA), (k2 / seg, vB), (k / seg, vB)]
            try: f = bm.faces.new(vs)
            except ValueError: continue
            for l, u in zip(f.loops, uv): l[lay].uv = u
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(name, bm, mat, uv='own')


def blob(name, c, r, mat, seg=12, rings=8, rot=None):
    """椭球：中心 c，半轴 r=(rx,ry,rz)，rot=(rx,ry,rz) 弧度。"""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    bmesh.ops.scale(bm, vec=Vector(r), verts=bm.verts)
    place(bm, c, rot)
    return _obj(name, bm, mat)


def loop_pts(c, d, ra, rb, n=12, ref=(1, 0, 0)):
    """绕中心 c、垂直于方向 d 的一圈点（笼头的带子）。"""
    c, d, ref = Vector(c), Vector(d).normalized(), Vector(ref)
    s = (ref - ref.dot(d) * d).normalized(); b = d.cross(s)
    return [tuple(c + s * ra * math.cos(TAU * k / n) + b * rb * math.sin(TAU * k / n)) for k in range(n)]


def strap(name, pts, w, mat, th=0.008, closed=True):
    return tube(name, [(*p, th, w) for p in pts], mat, seg=4, closed=closed, caps=(False, False), ref=(0, 0, 1) if False else (1, 0, 0))


def band(name, c, d, ra, rb, w, mat, n=14):
    """套在头上的一圈皮带：截面扁（厚 th、宽 w）。"""
    pts = loop_pts(c, d, ra, rb, n)
    c, d = Vector(c), Vector(d).normalized()
    bm_pts = []
    return tube(name, [(*p, 0.012, w / 2) for p in pts], mat, seg=4, closed=True, caps=(False, False), ref=tuple(d))


# ============================================================================ 分件导出
def export_rig(model_id, nodes):
    """nodes = [(节点名, 父节点名或 None, 关节点 (x,y,z), [物体...]), ...]，父节点要排在前面。
    每个节点的物体合成一个网格，原点挪到关节上；父子关系保留（glTF 节点层级）。"""
    root = bpy.data.objects.new(model_id, None)
    bpy.context.scene.collection.objects.link(root)
    made = {}
    tris = 0
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for name, parent, pivot, objs in nodes:
        objs = [o for o in objs if o is not None]
        for o in objs: finish(o, smooth_angle=1.25)
        if len(objs) > 1:
            with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs, selected_editable_objects=objs):
                bpy.ops.object.join()
        o = objs[0]
        o.name = name; o.data.name = model_id + '_' + name
        for v in o.data.vertices:
            lo = Vector(map(min, lo, v.co)); hi = Vector(map(max, hi, v.co))
        tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
        pv = Vector(pivot)
        o.data.transform(Matrix.Translation(-pv))
        par = made[parent] if parent else root
        ppv = Vector(par['pivot']) if parent else Vector((0, 0, 0))
        o.parent = par
        o.location = pv - ppv
        o['pivot'] = tuple(pv)
        made[name] = o
    path = os.path.join(OUT, model_id + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=False, export_apply=True,
                              export_image_format='AUTO', export_yup=True)
    sz = hi - lo
    print(f'SIZE {model_id} w={sz.x:.3f} d={sz.y:.3f} h={sz.z:.3f}  x[{lo.x:.2f},{hi.x:.2f}] y[{lo.y:.2f},{hi.y:.2f}] z[{lo.z:.2f},{hi.z:.2f}]'
          f'  tris={tris}  kb={os.path.getsize(path) // 1024}  nodes={[n[0] for n in nodes]}')


def by_z(o, mat, zmax, ymin=-9, ymax=9):
    """面中心低于 zmax 的面改成 mat（肚皮浅色）。"""
    set_mat_by(o, mat, lambda c: c.z < zmax and ymin < c.y < ymax)


# ============================================================================ 四条腿
def leg(prefix, pts, mat, hoof=None, hoof_r=0.06, hoof_h=0.08, paw=None, seg=9):
    """pts: 从关节往下到脚的 (x,y,z,ra,rb)。hoof: 蹄子材质（在最低点做一个小圆台）；paw: 爪子（一个扁椭球）。"""
    if paw is not None:   # 腿一直伸到爪子里，别留缝
        x0, y0, z0, ra, rb = pts[-1]
        pts = pts[:-1] + [(x0, y0, max(paw[2] * 1.2, z0 - 0.03), ra, rb)]
    out = [tube(prefix, pts, mat, seg=seg, caps=(True, hoof is None))]
    x, y = pts[-1][0], pts[-1][1]
    if hoof is not None:
        out.append(cyl(prefix + '_hoof', hoof_r, hoof_h, (x, y - 0.01, 0), hoof, seg=10, r2=hoof_r * 0.8, bevel=0.012))
    if paw is not None:
        r = paw
        out.append(blob(prefix + '_paw', (x, y - r[1] * 0.3, r[2]), r, mat, seg=8, rings=6))
    return out


# ============================================================================ 黄牛
def cow():
    hide = fur('cow_hide', '#B87838', tile=0.5)
    belly = fur('cow_belly', '#D8AE74', tile=0.5)
    dark = flat('cow_muzzle', '#4A3730', rough=0.45)
    hoof = flat('hoof_dk', '#2A2320', rough=0.5)
    horn = flat('cow_horn', '#CDBFA0', rough=0.45)
    eye = flat('eye', '#120D0A', rough=0.15)
    tuftm = fur('cow_tuft', '#5A3A22', tile=0.2)
    # 身子：沿脊线一串截面（胸前 → 臀）
    body = tube('cow_body', [
        (0, -0.78, 0.97, 0.17, 0.24),
        (0, -0.62, 0.97, 0.27, 0.33),
        (0, -0.35, 0.95, 0.31, 0.36),
        (0, 0.0, 0.93, 0.32, 0.36),
        (0, 0.35, 0.96, 0.31, 0.31),
        (0, 0.62, 1.0, 0.27, 0.27),
        (0, 0.80, 1.0, 0.18, 0.21),
    ], hide, seg=16, cap_k=0.7, power=2.2, sub=2)
    by_z(body, belly, 0.72)
    hump = blob('cow_hump', (0, -0.5, 1.2), (0.17, 0.2, 0.13), hide, seg=10, rings=7)
    hips = [blob(f'cow_hip{s}', (s * 0.2, 0.6, 1.12), (0.09, 0.12, 0.08), hide, seg=8, rings=6) for s in (-1, 1)]
    # 脖子 + 头（一个节点，关节在脖子根）
    neck = tube('cow_neck', [
        (0, -0.55, 1.02, 0.22, 0.27),
        (0, -0.78, 1.08, 0.18, 0.22),
        (0, -0.95, 1.14, 0.15, 0.17),
    ], hide, seg=12, caps=(False, False), sub=1)
    dewlap = tube('cow_dewlap', [(0, -0.58, 0.78, 0.06, 0.1), (0, -0.78, 0.86, 0.05, 0.13), (0, -0.95, 0.98, 0.04, 0.07)], belly, seg=8)
    head = tube('cow_head', [
        (0, -0.94, 1.2, 0.13, 0.15),
        (0, -1.05, 1.16, 0.125, 0.14),
        (0, -1.17, 1.06, 0.11, 0.115),
        (0, -1.28, 0.95, 0.1, 0.095),
    ], hide, seg=12, cap_k=0.8, sub=1)
    muzzle = blob('cow_nose', (0, -1.31, 0.93), (0.1, 0.06, 0.08), dark, seg=12, rings=7, rot=(0.6, 0, 0))
    eyes = [blob(f'cow_eye{s}', (s * 0.105, -1.1, 1.15), (0.025, 0.03, 0.025), eye, seg=8, rings=6) for s in (-1, 1)]
    horns = [tube(f'cow_horn{s}', [(s * 0.08, -0.98, 1.3, 0.04, 0.04), (s * 0.17, -0.98, 1.34, 0.032, 0.032),
                                   (s * 0.23, -1.0, 1.42, 0.022, 0.022), (s * 0.24, -1.03, 1.49, 0.0, 0.0)],
                  horn, seg=8, ref=(0, 1, 0)) for s in (-1, 1)]
    poll = blob('cow_poll', (0, -0.98, 1.31), (0.1, 0.07, 0.05), hide, seg=10, rings=6)
    # 下巴（嚼草时动）
    jaw = blob('cow_jaw', (0, -1.18, 0.95), (0.08, 0.13, 0.05), hide, seg=10, rings=6, rot=(0.6, 0, 0))
    # 耳朵：往两边平伸
    ears = {}
    for s, nm in ((1, 'ear_l'), (-1, 'ear_r')):
        ears[nm] = tube(f'cow_{nm}', [(s * 0.12, -1.0, 1.22, 0.012, 0.035), (s * 0.2, -1.0, 1.21, 0.016, 0.055),
                                      (s * 0.28, -1.01, 1.19, 0.01, 0.035), (s * 0.31, -1.01, 1.185, 0.0, 0.0)],
                        hide, seg=8, ref=(0, 0, 1))
    # 尾巴：从尾根垂下来，末梢一撮毛
    tail = tube('cow_tail', [(0, 0.86, 1.17, 0.045, 0.045), (0, 0.93, 1.05, 0.03, 0.03), (0, 0.96, 0.8, 0.022, 0.022),
                             (0, 0.97, 0.55, 0.018, 0.018)], hide, seg=7, caps=(True, False))
    tuft = tube('cow_tuft', [(0, 0.97, 0.58, 0.02, 0.02), (0, 0.97, 0.48, 0.05, 0.05), (0, 0.97, 0.36, 0.035, 0.035),
                             (0, 0.97, 0.3, 0.0, 0.0)], tuftm, seg=8)
    # 腿：前腿（肩）、后腿（胯，带飞节往后弯）
    FY, BY, X = -0.52, 0.58, 0.17
    def front(s): return leg(f'cow_fl{s}', [(s * X, FY, 0.98, 0.14, 0.18), (s * X, FY + 0.02, 0.66, 0.1, 0.12),
                                             (s * X, FY, 0.42, 0.072, 0.08), (s * X, FY - 0.01, 0.15, 0.058, 0.062),
                                             (s * X, FY - 0.02, 0.08, 0.066, 0.07)], hide, hoof=hoof, hoof_r=0.07)
    def back(s): return leg(f'cow_bl{s}', [(s * X, BY, 1.0, 0.15, 0.22), (s * X, BY + 0.07, 0.68, 0.11, 0.14),
                                            (s * X, BY + 0.12, 0.44, 0.068, 0.08), (s * X, BY + 0.07, 0.15, 0.058, 0.062),
                                            (s * X, BY + 0.06, 0.08, 0.066, 0.07)], hide, hoof=hoof, hoof_r=0.07)
    export_rig('qj_cow', [
        ('body', None, (0, BY, 0.98), [body, hump] + hips),
        ('head', 'body', (0, -0.62, 1.05), [neck, dewlap, head, muzzle, poll] + eyes + horns),
        ('jaw', 'head', (0, -1.08, 1.02), [jaw]),
        ('ear_l', 'head', (0.11, -1.0, 1.22), [ears['ear_l']]),
        ('ear_r', 'head', (-0.11, -1.0, 1.22), [ears['ear_r']]),
        ('tail', 'body', (0, 0.86, 1.17), [tail, tuft]),
        ('leg_fl', 'body', (X, FY, 0.98), front(1)),
        ('leg_fr', 'body', (-X, FY, 0.98), front(-1)),
        ('leg_bl', 'body', (X, BY, 1.0), back(1)),
        ('leg_br', 'body', (-X, BY, 1.0), back(-1)),
    ])


# ============================================================================ 枣红马（带笼头）
def horse():
    coat = fur('horse_coat', '#8A3A20', tile=0.5, var=0.05)
    mane_m = fur('horse_mane', '#2A1A14', tile=0.25, var=0.12)
    dark = flat('horse_muzzle', '#3A2A24', rough=0.45)
    hoof = flat('hoof_hs', '#3A3330', rough=0.5)
    eye = flat('eye', '#120D0A', rough=0.15)
    white = flat('horse_white', '#E8E0D0', rough=0.8)
    leather = flat('leather_red', '#7A2A1E', rough=0.55)
    brass = flat('brass', '#B8913E', rough=0.35, metal=0.6)
    body = tube('hs_body', [
        (0, -0.78, 1.16, 0.16, 0.25),
        (0, -0.6, 1.16, 0.24, 0.33),
        (0, -0.3, 1.13, 0.27, 0.33),
        (0, 0.0, 1.12, 0.27, 0.32),
        (0, 0.35, 1.15, 0.27, 0.31),
        (0, 0.62, 1.2, 0.25, 0.28),
        (0, 0.8, 1.2, 0.16, 0.2),
    ], coat, seg=16, cap_k=0.7, sub=2)
    withers = blob('hs_withers', (0, -0.45, 1.42), (0.1, 0.22, 0.08), coat, seg=10, rings=6)
    # 脖子往上斜，头往前下
    neck = tube('hs_neck', [
        (0, -0.52, 1.22, 0.2, 0.32),
        (0, -0.72, 1.45, 0.16, 0.25),
        (0, -0.84, 1.65, 0.125, 0.18),
        (0, -0.9, 1.78, 0.1, 0.12),
    ], coat, seg=12, caps=(False, True), cap_k=0.6, sub=1)
    head = tube('hs_head', [
        (0, -0.86, 1.82, 0.1, 0.12),
        (0, -0.98, 1.72, 0.1, 0.13),
        (0, -1.1, 1.58, 0.085, 0.1),
        (0, -1.2, 1.45, 0.075, 0.085),
        (0, -1.25, 1.38, 0.075, 0.075),
    ], coat, seg=12, cap_k=0.9, sub=1)
    jowl = blob('hs_jowl', (0, -0.95, 1.66), (0.1, 0.1, 0.1), coat, seg=10, rings=6)
    muzzle = blob('hs_nose', (0, -1.25, 1.37), (0.08, 0.07, 0.075), dark, seg=10, rings=6, rot=(0.7, 0, 0))
    blaze = tube('hs_blaze', [(0, -1.0, 1.82, 0.03, 0.006), (0, -1.08, 1.7, 0.022, 0.006), (0, -1.17, 1.56, 0.016, 0.006)], white, seg=6, ref=(1, 0, 0))
    # 把白章贴到脸面上：沿头的前上表面
    for v in blaze.data.vertices: v.co += Vector((0, -0.06, 0.06))
    eyes = [blob(f'hs_eye{s}', (s * 0.093, -0.99, 1.76), (0.024, 0.03, 0.026), eye, seg=8, rings=6) for s in (-1, 1)]
    mane = tube('hs_mane', [(0, -0.42, 1.48, 0.035, 0.06), (0, -0.6, 1.58, 0.04, 0.09), (0, -0.76, 1.74, 0.035, 0.08),
                            (0, -0.86, 1.88, 0.03, 0.05)], mane_m, seg=8)
    forelock = tube('hs_forelock', [(0, -0.9, 1.9, 0.03, 0.02), (0, -0.98, 1.86, 0.035, 0.02), (0, -1.03, 1.78, 0.0, 0.0)], mane_m, seg=6)
    ears = {}
    for s, nm in ((1, 'ear_l'), (-1, 'ear_r')):
        ears[nm] = tube(f'hs_{nm}', [(s * 0.055, -0.88, 1.88, 0.03, 0.02), (s * 0.065, -0.9, 1.96, 0.028, 0.018),
                                     (s * 0.07, -0.92, 2.04, 0.0, 0.0)], coat, seg=8, ref=(1, 0, 0))
    jaw = blob('hs_jaw', (0, -1.12, 1.47), (0.06, 0.12, 0.035), coat, seg=8, rings=6, rot=(0.75, 0, 0))
    # 笼头：鼻革一圈、项革一圈、两边颊革，下巴一个铜环
    hd = Vector((0, -0.27, -0.29)).normalized()
    halter = [band('hs_nose_band', (0, -1.14, 1.53), hd, 0.095, 0.105, 0.035, leather),
              band('hs_crown', (0, -0.9, 1.8), Vector((0, -0.55, 0.3)).normalized(), 0.11, 0.12, 0.035, leather)]
    for s in (-1, 1):
        halter.append(rod(f'hs_cheek{s}', (s * 0.105, -0.92, 1.75), (s * 0.095, -1.12, 1.55), 0.012, leather, seg=5))
        halter.append(blob(f'hs_stud{s}', (s * 0.1, -1.13, 1.55), (0.02, 0.02, 0.02), brass, seg=8, rings=5))
    halter.append(props.ring('hs_ring', 0.025, 0.033, 0.01, brass, seg=12, at=(0, -1.13, 1.42), axis='Y'))
    tail = tube('hs_tail', [(0, 0.82, 1.36, 0.06, 0.06), (0, 0.92, 1.24, 0.08, 0.09), (0, 0.98, 1.0, 0.09, 0.08),
                            (0, 0.98, 0.75, 0.08, 0.07), (0, 0.95, 0.55, 0.05, 0.05), (0, 0.94, 0.46, 0.0, 0.0)], mane_m, seg=9)
    FY, BY, X = -0.5, 0.58, 0.15
    def front(s): return leg(f'hs_fl{s}', [(s * X, FY, 1.12, 0.12, 0.17), (s * X, FY + 0.02, 0.8, 0.08, 0.1),
                                            (s * X, FY, 0.5, 0.055, 0.06), (s * X, FY - 0.01, 0.2, 0.042, 0.046),
                                            (s * X, FY - 0.04, 0.09, 0.05, 0.055)], coat, hoof=hoof, hoof_r=0.058, hoof_h=0.09)
    def back(s): return leg(f'hs_bl{s}', [(s * X, BY, 1.15, 0.13, 0.22), (s * X, BY + 0.08, 0.8, 0.09, 0.12),
                                           (s * X, BY + 0.14, 0.52, 0.05, 0.065), (s * X, BY + 0.08, 0.2, 0.042, 0.046),
                                           (s * X, BY + 0.05, 0.09, 0.05, 0.055)], coat, hoof=hoof, hoof_r=0.058, hoof_h=0.09)
    # 左后蹄白袜子
    socks = [cyl('hs_sock', 0.052, 0.12, (X, BY + 0.06, 0.08), white, seg=10, r2=0.046)]
    export_rig('qj_horse', [
        ('body', None, (0, BY, 1.12), [body, withers]),
        ('head', 'body', (0, -0.6, 1.3), [neck, head, jowl, muzzle, blaze, mane, forelock] + eyes + halter),
        ('jaw', 'head', (0, -1.0, 1.58), [jaw]),
        ('ear_l', 'head', (0.055, -0.88, 1.88), [ears['ear_l']]),
        ('ear_r', 'head', (-0.055, -0.88, 1.88), [ears['ear_r']]),
        ('tail', 'body', (0, 0.82, 1.36), [tail]),
        ('leg_fl', 'body', (X, FY, 1.12), front(1)),
        ('leg_fr', 'body', (-X, FY, 1.12), front(-1)),
        ('leg_bl', 'body', (X, BY, 1.15), back(1) + socks),
        ('leg_br', 'body', (-X, BY, 1.15), back(-1)),
    ])


# ============================================================================ 中华田园犬（黄狗，卷尾，立耳）
def dog():
    coat = fur('dog_coat', '#C48A3E', tile=0.25)
    light = fur('dog_light', '#E9CFA0', tile=0.25)
    nose = flat('dog_nose', '#1A1412', rough=0.3)
    eye = flat('eye', '#120D0A', rough=0.15)
    body = tube('dog_body', [
        (0, -0.27, 0.45, 0.09, 0.12),
        (0, -0.18, 0.45, 0.115, 0.14),
        (0, -0.02, 0.44, 0.105, 0.115),
        (0, 0.13, 0.44, 0.1, 0.1),
        (0, 0.24, 0.45, 0.09, 0.095),
    ], coat, seg=12, cap_k=0.7, sub=2)
    by_z(body, light, 0.36)
    neck = tube('dog_neck', [(0, -0.2, 0.47, 0.075, 0.09), (0, -0.28, 0.56, 0.065, 0.075), (0, -0.31, 0.62, 0.06, 0.065)], coat, seg=10, caps=(False, False))
    chest = blob('dog_chest', (0, -0.27, 0.43), (0.075, 0.06, 0.1), light, seg=10, rings=6)
    head = tube('dog_head', [(0, -0.28, 0.66, 0.07, 0.075), (0, -0.35, 0.66, 0.075, 0.07), (0, -0.41, 0.635, 0.048, 0.048),
                             (0, -0.45, 0.62, 0.032, 0.03)], coat, seg=10, cap_k=0.6, sub=1)
    snout = blob('dog_snout', (0, -0.45, 0.607), (0.034, 0.045, 0.028), light, seg=10, rings=6)
    nose_o = blob('dog_nosetip', (0, -0.49, 0.615), (0.017, 0.013, 0.014), nose, seg=8, rings=5)
    eyes = [blob(f'dog_eye{s}', (s * 0.045, -0.395, 0.675), (0.012, 0.012, 0.012), eye, seg=8, rings=5) for s in (-1, 1)]
    brows = [blob(f'dog_brow{s}', (s * 0.035, -0.385, 0.7), (0.012, 0.01, 0.008), light, seg=6, rings=4) for s in (-1, 1)]
    jaw = blob('dog_jaw', (0, -0.43, 0.585), (0.025, 0.042, 0.013), light, seg=8, rings=5)
    ears = {}
    for s, nm in ((1, 'ear_l'), (-1, 'ear_r')):
        ears[nm] = tube(f'dog_{nm}', [(s * 0.045, -0.31, 0.71, 0.012, 0.03), (s * 0.052, -0.315, 0.75, 0.01, 0.022),
                                      (s * 0.058, -0.32, 0.795, 0.0, 0.0)], coat, seg=6, ref=(0, 1, 0))
    tail = tube('dog_tail', [(0, 0.25, 0.5, 0.03, 0.03), (0, 0.3, 0.58, 0.032, 0.032), (0, 0.29, 0.66, 0.03, 0.03),
                             (0, 0.23, 0.68, 0.026, 0.026), (0.02, 0.18, 0.64, 0.02, 0.02), (0.03, 0.17, 0.6, 0.0, 0.0)], coat, seg=8)
    FY, BY, X = -0.19, 0.18, 0.065
    def front(s): return leg(f'dog_fl{s}', [(s * X, FY, 0.42, 0.045, 0.06), (s * X, FY + 0.01, 0.26, 0.03, 0.033),
                                             (s * X, FY, 0.06, 0.022, 0.024)], coat, paw=(0.022, 0.03, 0.015))
    def back(s): return leg(f'dog_bl{s}', [(s * X, BY, 0.44, 0.05, 0.08), (s * X, BY + 0.05, 0.27, 0.035, 0.04),
                                            (s * X, BY + 0.06, 0.15, 0.024, 0.026), (s * X, BY + 0.03, 0.05, 0.022, 0.024)], coat, paw=(0.022, 0.03, 0.015))
    export_rig('qj_dog', [
        ('body', None, (0, BY, 0.43), [body, chest]),
        ('head', 'body', (0, -0.22, 0.5), [neck, head, snout, nose_o] + eyes + brows),
        ('jaw', 'head', (0, -0.38, 0.59), [jaw]),
        ('ear_l', 'head', (0.045, -0.31, 0.7), [ears['ear_l']]),
        ('ear_r', 'head', (-0.045, -0.31, 0.7), [ears['ear_r']]),
        ('tail', 'body', (0, 0.25, 0.5), [tail]),
        ('leg_fl', 'body', (X, FY, 0.42), front(1)),
        ('leg_fr', 'body', (-X, FY, 0.42), front(-1)),
        ('leg_bl', 'body', (X, BY, 0.44), back(1)),
        ('leg_br', 'body', (-X, BY, 0.44), back(-1)),
    ])


# ============================================================================ 狸花猫
def cat():
    tabby = fur('cat_tabby', '#8E7C62', tile=0.22, var=0.16, stripes=(7, 0.13), dark=lin('#4C3E30'))
    light = fur('cat_light', '#D8C8A8', tile=0.2)
    nose = flat('cat_nose', '#B87A70', rough=0.4)
    iris = flat('cat_iris', '#B8A030', rough=0.15)
    pupil = flat('eye', '#120D0A', rough=0.15)
    body = tube('cat_body', [
        (0, -0.15, 0.2, 0.055, 0.065),
        (0, -0.1, 0.205, 0.065, 0.075),
        (0, 0.02, 0.2, 0.065, 0.07),
        (0, 0.12, 0.21, 0.062, 0.068),
        (0, 0.17, 0.215, 0.05, 0.055),
    ], tabby, seg=12, cap_k=0.8, sub=2)
    by_z(body, light, 0.15)
    neck = tube('cat_neck', [(0, -0.12, 0.22, 0.045, 0.05), (0, -0.17, 0.27, 0.04, 0.042)], tabby, seg=8, caps=(False, False))
    head = blob('cat_head', (0, -0.19, 0.29), (0.05, 0.045, 0.043), tabby, seg=12, rings=8)
    cheeks = blob('cat_cheeks', (0, -0.215, 0.275), (0.045, 0.03, 0.025), light, seg=10, rings=6)
    nose_o = blob('cat_nosetip', (0, -0.238, 0.283), (0.008, 0.005, 0.006), nose, seg=6, rings=4)
    eyes = []
    for s in (-1, 1):
        eyes.append(blob(f'cat_iris{s}', (s * 0.022, -0.226, 0.298), (0.011, 0.006, 0.01), iris, seg=8, rings=5))
        eyes.append(blob(f'cat_pupil{s}', (s * 0.022, -0.231, 0.298), (0.003, 0.003, 0.008), pupil, seg=6, rings=4))
    ears = {}
    for s, nm in ((1, 'ear_l'), (-1, 'ear_r')):
        ears[nm] = tube(f'cat_{nm}', [(s * 0.03, -0.185, 0.318, 0.008, 0.02), (s * 0.034, -0.185, 0.34, 0.006, 0.012),
                                      (s * 0.037, -0.185, 0.36, 0.0, 0.0)], tabby, seg=6, ref=(0, 1, 0))
    tail = tube('cat_tail', [(0, 0.17, 0.22, 0.02, 0.02), (0, 0.24, 0.2, 0.019, 0.019), (0, 0.31, 0.2, 0.018, 0.018),
                             (0, 0.37, 0.24, 0.017, 0.017), (0, 0.4, 0.3, 0.015, 0.015)], tabby, seg=7, cap_k=0.8, tile=0.12, sub=1)
    FY, BY, X = -0.1, 0.12, 0.035
    def front(s): return leg(f'cat_fl{s}', [(s * X, FY, 0.19, 0.026, 0.032), (s * X, FY, 0.1, 0.017, 0.019),
                                             (s * X, FY, 0.03, 0.014, 0.015)], tabby, paw=(0.013, 0.018, 0.01))
    def back(s): return leg(f'cat_bl{s}', [(s * X, BY, 0.2, 0.03, 0.045), (s * X, BY + 0.03, 0.1, 0.02, 0.022),
                                            (s * X, BY + 0.03, 0.06, 0.015, 0.016), (s * X, BY + 0.01, 0.025, 0.014, 0.015)], tabby, paw=(0.013, 0.018, 0.01))
    export_rig('qj_cat', [
        ('body', None, (0, BY, 0.2), [body]),
        ('head', 'body', (0, -0.13, 0.23), [neck, head, cheeks, nose_o] + eyes),
        ('ear_l', 'head', (0.03, -0.185, 0.318), [ears['ear_l']]),
        ('ear_r', 'head', (-0.03, -0.185, 0.318), [ears['ear_r']]),
        ('tail', 'body', (0, 0.17, 0.22), [tail]),
        ('leg_fl', 'body', (X, FY, 0.19), front(1)),
        ('leg_fr', 'body', (-X, FY, 0.19), front(-1)),
        ('leg_bl', 'body', (X, BY, 0.2), back(1)),
        ('leg_br', 'body', (-X, BY, 0.2), back(-1)),
    ])


# ============================================================================ 竹鸟笼 + 画眉（原点在顶上挂钩）
def birdcage():
    M = std_mats()
    bam = P('bamboo')
    lac = M['lacquer']
    brass = flat('brass', '#B8913E', rough=0.35, metal=0.6)
    feather = fur('bird_back2', '#6E4A26', tile=0.08, var=0.1)
    breast = fur('bird_breast2', '#C8873C', tile=0.08)
    white = flat('bird_white', '#F0ECE0', rough=0.6)
    beak = flat('bird_beak', '#D8B448', rough=0.4)
    eye = flat('eye', '#120D0A', rough=0.15)
    cage = []
    # 挂钩 + 提梁
    cage.append(props.ring('bc_hook', 0.018, 0.024, 0.006, brass, seg=12, at=(0, 0, -0.024), axis='Y'))
    cage.append(rod('bc_stem', (0, 0, -0.045), (0, 0, -0.09), 0.005, brass, seg=6))
    cage.append(cyl('bc_knob', 0.022, 0.025, (0, 0, -0.11), lac, seg=12, r2=0.012, bevel=0.005))
    # 笼条：沿圆顶轮廓 20 根
    prof = [(0.015, -0.11), (0.08, -0.125), (0.13, -0.165), (0.15, -0.21), (0.15, -0.46)]
    N = 20
    for k in range(N):
        a = TAU * k / N
        pts = [(r * math.cos(a), r * math.sin(a), z, 0.0035, 0.0035) for r, z in prof]
        cage.append(tube(f'bc_bar{k}', pts, bam, seg=4, caps=(False, False)))
    for z, r in ((-0.21, 0.15), (-0.165, 0.13), (-0.33, 0.15)):
        cage.append(props.ring(f'bc_hoop{z}', r - 0.004, r + 0.004, 0.008, bam, seg=28, at=(0, 0, z)))
    # 底座：一圈漆木底盘
    cage.append(cyl('bc_base', 0.165, 0.035, (0, 0, -0.5), lac, seg=28, bevel=0.008))
    cage.append(cyl('bc_floor', 0.15, 0.006, (0, 0, -0.466), lac, seg=28))
    # 栖杆、两只小瓷食罐
    cage.append(rod('bc_perch', (-0.15, 0, -0.36), (0.15, 0, -0.36), 0.006, bam, seg=6))
    for s in (-1, 1):
        cage.append(lathe(f'bc_cup{s}', [(0.0, 0.0), (0.016, 0.0), (0.02, 0.02), (0.018, 0.022), (0.0, 0.004)], M['porcelain'], seg=12, at=(s * 0.12, -0.05, -0.43)))
    # 画眉：脚踩栖杆（bird 的原点）
    by, bz = 0.0, -0.354
    o = Vector((0, by, bz))
    def at(x, y, z): return (x, by + y, bz + z)
    bird = [tube('bd_body', [(*at(0, -0.035, 0.045), 0.022, 0.026), (*at(0, -0.01, 0.04), 0.03, 0.032), (*at(0, 0.025, 0.03), 0.025, 0.024),
                             (*at(0, 0.045, 0.024), 0.015, 0.014)], feather, seg=10, cap_k=0.7)]
    bird.append(blob('bd_breast', at(0, -0.022, 0.03), (0.024, 0.02, 0.022), breast, seg=10, rings=6))
    for s in (-1, 1):
        bird.append(rod(f'bd_leg{s}', at(s * 0.008, -0.002, 0.022), at(s * 0.008, 0.0, 0.0), 0.0022, beak, seg=4))
        bird.append(rod(f'bd_toe{s}', at(s * 0.008, -0.01, 0.002), at(s * 0.008, 0.008, 0.002), 0.002, beak, seg=4))
    head = [blob('bd_head', at(0, -0.045, 0.067), (0.019, 0.021, 0.019), feather, seg=10, rings=7)]
    head.append(tube('bd_beak', [(*at(0, -0.062, 0.066), 0.006, 0.005), (*at(0, -0.078, 0.064), 0.0, 0.0)], beak, seg=6))
    for s in (-1, 1):
        head.append(blob(f'bd_eye{s}', at(s * 0.0145, -0.052, 0.071), (0.005, 0.005, 0.005), eye, seg=6, rings=4))
        # 画眉的「眉」：白眼圈往后拖一道
        head.append(tube(f'bd_brow{s}', [(*at(s * 0.0155, -0.057, 0.072), 0.0015, 0.004), (*at(s * 0.017, -0.045, 0.076), 0.0015, 0.0035),
                                         (*at(s * 0.016, -0.033, 0.073), 0.0, 0.0)], white, seg=4, ref=(1, 0, 0)))
    tailo = tube('bd_tail', [(*at(0, 0.04, 0.03), 0.012, 0.004), (*at(0, 0.075, 0.017), 0.016, 0.003), (*at(0, 0.1, 0.006), 0.014, 0.002)], feather, seg=6, caps=(False, True), ref=(1, 0, 0))
    wings = {}
    for s, nm in ((1, 'wing_l'), (-1, 'wing_r')):
        wings[nm] = tube(f'bd_{nm}', [(*at(s * 0.025, -0.022, 0.045), 0.004, 0.016), (*at(s * 0.028, 0.005, 0.04), 0.005, 0.019),
                                      (*at(s * 0.024, 0.04, 0.03), 0.003, 0.01), (*at(s * 0.02, 0.06, 0.024), 0.0, 0.0)],
                         P('feather_dk'), seg=6, ref=(0, 0, 1))
    export_rig('qj_birdcage', [
        ('cage', None, (0, 0, 0), cage),
        ('bird', None, tuple(o), bird),
        ('bird_head', 'bird', at(0, -0.03, 0.05), head),
        ('bird_tail', 'bird', at(0, 0.04, 0.03), [tailo]),
        ('wing_l', 'bird', at(0.024, -0.02, 0.045), [wings['wing_l']]),
        ('wing_r', 'bird', at(-0.024, -0.02, 0.045), [wings['wing_r']]),
    ])


# ============================================================================ 牲口房共用
def hay_pile(name, at, r, h, seed=1, mat=None):
    prof = [(r, 0.0), (r * 0.97, h * 0.25), (r * 0.8, h * 0.6), (r * 0.5, h * 0.88), (0.0, h)]
    o = lathe(name, prof, mat or P('hay'), seg=18, at=at, tile=0.45)
    jitter(o, 0.12, freq=(3, 5), seed=seed)
    return o


def straw_scatter(prefix, cx, cy, R, n, seed, mat):
    """地上散落的干草：一片片薄的不规则草皮。"""
    rnd = random.Random(seed)
    for k in range(n):
        a, d = rnd.random() * TAU, R * math.sqrt(rnd.random())
        x, y = cx + d * math.cos(a), cy + d * math.sin(a)
        o = cyl(f'{prefix}{k}', rnd.uniform(0.1, 0.2), 0.008, (x, y, 0), mat, seg=12, r2=0.0)
        o.data.transform(Matrix.Translation((x, y, 0)) @ Matrix.Diagonal((1, rnd.uniform(0.5, 0.9), 1, 1)) @ Matrix.Rotation(rnd.random() * TAU, 4, 'Z') @ Matrix.Translation((-x, -y, 0)))
        jitter(o, 0.35, freq=(3, 7), seed=seed + k)


def log_post(name, x, y, h, r, mat):
    return cyl(name, r, h, (x, y, 0), mat, seg=10, r2=r * 0.92, bevel=0.01)


# ============================================================================ 牛棚：草顶、原木柱、土坯后墙、石槽、地上干草
def cattle_shed():
    M = std_mats()
    W, D, H = 3.1, 2.5, 2.6
    bark = P('bark')
    hay = P('hay')
    thatch = material('thatch', tex_straw(), rough=1.0, tile=0.6)
    earth = material('earth_wall', derived('t_earth_wall', 'g_earth_wall', tint=(1.0, 0.95, 0.88)), rough=0.95, tile=1.2)
    bx, by_ = W / 2 - 0.15, D / 2 - 0.2         # 柱子位置
    fz, bz = 2.05, 2.45                          # 前檐、后檐下皮高
    for sx in (-1, 1):
        log_post(f'cs_post_f{sx}', sx * bx, -by_ + 0.25, fz + 0.05, 0.075, bark)
        log_post(f'cs_post_b{sx}', sx * bx, by_, bz + 0.05, 0.08, bark)
    # 檩条、梁
    rod('cs_beam_f', (-W / 2 + 0.05, -by_ + 0.25, fz + 0.04), (W / 2 - 0.05, -by_ + 0.25, fz + 0.04), 0.07, bark, seg=8)
    rod('cs_beam_b', (-W / 2 + 0.05, by_, bz + 0.04), (W / 2 - 0.05, by_, bz + 0.04), 0.075, bark, seg=8)
    for sx in (-1, 1):
        rod(f'cs_rafter{sx}', (sx * bx, by_ + 0.15, bz + 0.12), (sx * bx, -D / 2, fz - 0.02), 0.045, bark, seg=6)
    # 草顶：单坡，前低后高，四边厚、檐口一道草把卷边
    t = 0.2
    pts = [(D / 2 + 0.02, bz + 0.12), (-D / 2, fz - 0.05), (-D / 2 + 0.05, fz - 0.05 + t), (D / 2 + 0.02, bz + 0.12 + t * 0.9)]
    roof = prism('cs_roof', [(y, z) for y, z in pts], W + 0.1, thatch, plane='YZ', bevel=0.05, seg=2)
    jitter(roof, 0.01, freq=(5, 9), seed=3, axis_z=False)
    tube('cs_eave_roll', [(-W / 2 - 0.05, -D / 2 + 0.05, fz + 0.04, 0.09, 0.09), (W / 2 + 0.05, -D / 2 + 0.05, fz + 0.04, 0.09, 0.09)], thatch, seg=10, ref=(0, 1, 0), tile=0.4)
    tube('cs_ridge_roll', [(-W / 2 - 0.05, D / 2, bz + 0.33, 0.08, 0.08), (W / 2 + 0.05, D / 2, bz + 0.33, 0.08, 0.08)], thatch, seg=10, ref=(0, 1, 0), tile=0.4)
    # 后墙：土坯墙到 1.5 米，西山墙矮墙
    box('cs_backwall', (W - 0.1, 0.22, 1.5), (0, D / 2 - 0.16, 0), earth, bevel=0.03)
    box('cs_backwall_cap', (W - 0.05, 0.28, 0.06), (0, D / 2 - 0.16, 1.5), thatch, bevel=0.02)
    box('cs_sidewall', (0.2, D - 0.6, 1.1), (-W / 2 + 0.12, 0.2, 0), earth, bevel=0.03)
    box('cs_sidewall_cap', (0.26, D - 0.55, 0.06), (-W / 2 + 0.12, 0.2, 1.1), thatch, bevel=0.02)
    # 石槽：沿后墙
    trough = box('cs_trough', (2.2, 0.42, 0.45), (0.2, D / 2 - 0.5, 0), M['stone'], bevel=0.03)
    boolean(trough, cutter_box((2.04, 0.28, 0.3), (0.2, D / 2 - 0.5, 0.22)))
    box('cs_trough_hay', (2.0, 0.26, 0.04), (0.2, D / 2 - 0.5, 0.36), hay, bevel=0.01)
    hay_pile('cs_trough_heap', (0.6, D / 2 - 0.5, 0.38), 0.2, 0.12, seed=4)
    # 地上：干草堆、散草，一把木叉靠在柱子上，拴牛桩
    # 棚前地上一堆干草（牛朝南站在棚檐下、低头吃的就是这堆，animals.js 按这个位置摆牛）：x=-0.7, y=-2.45（出了棚子的占地）
    hay_pile('cs_hay', (-0.7, -2.45, 0), 0.36, 0.3, seed=7)
    hay_pile('cs_hay2', (-1.1, -0.5, 0), 0.24, 0.18, seed=8)
    rod('cs_fork', (bx - 0.15, -by_ + 0.18, 0.0), (bx - 0.02, -by_ + 0.2, 1.4), 0.018, M['elm'], seg=6)
    for k in (-1, 0, 1):
        rod(f'cs_fork_t{k}', (bx - 0.02 + k * 0.04, -by_ + 0.2, 1.38), (bx - 0.01 + k * 0.06, -by_ + 0.21, 1.62), 0.008, M['elm'], seg=5)
    log_post('cs_stake', 1.4, -D / 2 + 0.12, 0.75, 0.05, bark)
    props.ring('cs_stake_rope', 0.05, 0.068, 0.04, M['rope'], seg=12, at=(1.4, -D / 2 + 0.12, 0.62))
    export('qj_cattle_shed')


# ============================================================================ 马厩：瓦顶、木栏、马槽、挂着的马鞍和缰绳、拴马石
def stable():
    M = std_mats()
    W, D, H = 2.75, 2.5, 2.6
    wood = M['elm_dk']
    tile_m = material('roof_tile', derived('t_roof_tile', 'g_roof_tile'), rough=0.8, tile=0.8)
    tile_dk = flat('tile_dk', '#4A4A4C', rough=0.7)
    leather = flat('leather_red', '#7A2A1E', rough=0.55)
    leather_dk = flat('leather_dk', '#4A2A1C', rough=0.55)
    brass = flat('brass', '#B8913E', rough=0.35, metal=0.6)
    hay = P('hay')
    bx, by_ = W / 2 - 0.12, D / 2 - 0.2
    fz, bz = 2.1, 2.4
    for sx in (-1, 1):
        box(f'st_post_f{sx}', (0.13, 0.13, fz + 0.04), (sx * bx, -by_ + 0.25, 0), wood, bevel=0.012)
        box(f'st_post_b{sx}', (0.13, 0.13, bz + 0.04), (sx * bx, by_, 0), wood, bevel=0.012)
        box(f'st_plinth{sx}', (0.22, 0.22, 0.08), (sx * bx, -by_ + 0.25, 0), M['stone'], bevel=0.015)
    box('st_beam_f', (W - 0.1, 0.14, 0.16), (0, -by_ + 0.25, fz - 0.08), wood, bevel=0.012, grain=0)
    box('st_beam_b', (W - 0.1, 0.14, 0.16), (0, by_, bz - 0.08), wood, bevel=0.012, grain=0)
    # 瓦顶：望板 + 一垄垄筒瓦 + 屋脊
    t = 0.08
    roof = prism('st_roof', [(D / 2 + 0.05, bz + 0.1), (-D / 2, fz - 0.02), (-D / 2, fz - 0.02 + t), (D / 2 + 0.05, bz + 0.1 + t)], W + 0.15, tile_m, plane='YZ', bevel=0.01)
    y0, z0, y1, z1 = -D / 2, fz + t - 0.02, D / 2 + 0.05, bz + 0.1 + t
    n = 12
    for k in range(n):
        x = -W / 2 - 0.05 + (k + 0.5) * (W + 0.1) / n
        rod(f'st_tile{k}', (x, y0 - 0.02, z0 - 0.005), (x, y1, z1), 0.04, tile_dk, seg=8)
        cyl(f'st_tile_end{k}', 0.045, 0.025, (x, y0 - 0.03, z0 - 0.005), tile_dk, seg=10, axis='Y')
    box('st_ridge', (W + 0.2, 0.2, 0.16), (0, D / 2 + 0.03, bz + 0.12 + t), tile_dk, bevel=0.03)
    # 后墙：木板墙；两侧木栏三道横杆；正面左半一道栏
    box('st_backwall', (W - 0.16, 0.06, bz - 0.1), (0, by_ + 0.03, 0), wood, bevel=0.006, grain=2)
    for k in range(7):
        box(f'st_backbatten{k}', (0.03, 0.065, bz - 0.15), (-W / 2 + 0.25 + k * (W - 0.5) / 6, by_ - 0.01, 0.05), wood, bevel=0.004)
    for sx in (-1, 1):
        box(f'st_side_post{sx}', (0.1, 0.1, 1.3), (sx * bx, 0.0, 0), wood, bevel=0.01)
        for z in (0.45, 0.8, 1.15):
            box(f'st_rail{sx}_{z}', (0.06, 2 * by_ - 0.1, 0.08), (sx * bx, by_ - (2 * by_ - 0.25) / 2 - 0.05, z), wood, bevel=0.01, grain=1)
    for z in (0.5, 0.95):
        box(f'st_frontrail{z}', (bx - 0.05, 0.06, 0.08), (-bx / 2, -by_ + 0.25, z), wood, bevel=0.01, grain=0)
    box('st_frontpost', (0.1, 0.1, 1.15), (-0.05, -by_ + 0.25, 0), wood, bevel=0.01)
    # 马槽：木槽架在后墙前
    mg = box('st_manger', (1.6, 0.4, 0.3), (0.2, by_ - 0.3, 0.6), wood, bevel=0.015)
    boolean(mg, cutter_box((1.5, 0.3, 0.3), (0.2, by_ - 0.3, 0.68)))
    for sx in (-1, 1):
        box(f'st_manger_leg{sx}', (0.08, 0.08, 0.6), (0.2 + sx * 0.7, by_ - 0.3, 0), wood, bevel=0.01)
    hay_pile('st_manger_hay', (0.2, by_ - 0.3, 0.72), 0.3, 0.14, seed=5)
    hay_pile('st_hay', (bx - 0.4, -by_ + 0.55, 0), 0.3, 0.25, seed=9)
    # 马鞍、笼头缰绳：挂在右前柱上的木钉上（柱子正面朝镜头）
    px, py = bx, -by_ + 0.25
    rod('st_peg', (px, py - 0.06, 1.42), (px, py - 0.3, 1.45), 0.018, wood, seg=6)
    tube('st_saddle', [(px, py - 0.07, 1.42, 0.15, 0.05), (px, py - 0.18, 1.47, 0.17, 0.06), (px, py - 0.3, 1.46, 0.17, 0.06),
                       (px, py - 0.4, 1.5, 0.15, 0.05)], leather_dk, seg=10, ref=(1, 0, 0), cap_k=0.5)
    for sx in (-1, 1):
        box(f'st_saddle_flap{sx}', (0.025, 0.3, 0.34), (px + sx * 0.16, py - 0.23, 1.08), leather, bevel=0.012, rot=(0, sx * -0.12, 0))
        rod(f'st_stirrup_strap{sx}', (px + sx * 0.18, py - 0.23, 1.2), (px + sx * 0.19, py - 0.23, 0.92), 0.008, leather_dk, seg=4)
        props.ring(f'st_stirrup{sx}', 0.035, 0.045, 0.02, brass, seg=12, at=(px + sx * 0.19, py - 0.23, 0.87), axis='Y')
    rod('st_peg2', (px + 0.05, py, 1.9), (px + 0.16, py, 1.92), 0.014, wood, seg=6)
    band('st_rein_loop', (px + 0.1, py, 1.68), (1, 0, 0), 0.07, 0.22, 0.02, leather)
    band('st_rein_loop2', (px + 0.11, py + 0.02, 1.66), (1, 0.1, 0), 0.06, 0.2, 0.018, leather_dk)
    # 拴马石：棚下左前角一根青石桩，顶上雕个蹲兽；门前一只木料槽（马朝南站、低头吃的，animals.js 按这个位置摆马）
    hx, hy = -1.3, -0.5
    box('st_hitch', (0.2, 0.2, 0.9), (hx, hy, 0), M['granite'], bevel=0.02)
    box('st_hitch_cap', (0.24, 0.24, 0.06), (hx, hy, 0.9), M['granite'], bevel=0.015)
    blob('st_hitch_beast', (hx, hy, 1.06), (0.08, 0.09, 0.1), M['granite'], seg=10, rings=7)
    blob('st_hitch_head', (hx, hy - 0.06, 1.15), (0.06, 0.06, 0.055), M['granite'], seg=10, rings=6)
    props.ring('st_hitch_ring', 0.035, 0.045, 0.015, M['iron'], seg=12, at=(hx + 0.11, hy, 0.72), axis='X')
    fx, fy = 0.45, -2.45
    fb = box('st_feedbox', (0.42, 0.36, 0.26), (fx, fy, 0.36), wood, bevel=0.012)
    boolean(fb, cutter_box((0.34, 0.28, 0.3), (fx, fy, 0.42)))
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f'st_feedbox_leg{sx}{sy}', (0.05, 0.05, 0.38), (fx + sx * 0.17, fy + sy * 0.14, 0), wood, bevel=0.008)
    hay_pile('st_feedbox_hay', (fx, fy, 0.55), 0.17, 0.1, seed=12)
    export('qj_stable')


ALL = {'cow': cow, 'horse': horse, 'dog': dog, 'cat': cat, 'birdcage': birdcage, 'cattle_shed': cattle_shed, 'stable': stable}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for name in (args or list(ALL)):
        reset()
        random.seed(name)
        ALL[name]()
