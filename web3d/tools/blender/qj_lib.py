"""程家小院家具建模的公共工具（Blender 5.x 无界面跑）。

约定：单位米；Blender 里 X 左右、Y 前后（正面朝 -Y）、Z 向上；原点在底面中心。
glTF 导出默认 +Y up，转换后正面朝 +Z，和 web3d/src/models.js 的约定一致。
贴图从 web3d/public/tex/ 读，缩到 512、可调色，存成 jpg 放 tools/blender/tex/，再内嵌进 glb。
"""
import bpy, bmesh, math, os, random
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
WEB3D = os.path.normpath(os.path.join(HERE, '..', '..'))
SRC_TEX = os.path.join(WEB3D, 'public', 'tex')
CACHE = os.path.join(HERE, 'tex')
OUT = os.path.join(WEB3D, 'public', 'models')
os.makedirs(CACHE, exist_ok=True)

# ----------------------------------------------------------------------------- textures
def _save_jpg(name, arr):
    """arr: HxWx3 float 0..1 → tools/blender/tex/<name>.jpg"""
    h, w = arr.shape[:2]
    path = os.path.join(CACHE, name + '.jpg')
    img = bpy.data.images.new('tmp_' + name, w, h, alpha=False)
    rgba = np.ones((h, w, 4), np.float32); rgba[..., :3] = np.clip(arr, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path; img.file_format = 'JPEG'
    img.save(filepath=path, quality=86)
    bpy.data.images.remove(img)
    return path

def derived(name, src, tint=(1, 1, 1), lift=0.0, gain=1.0, sat=1.0, size=512):
    """public/tex/<src>.jpg 缩到 size，调色：c' = lift + gain * tint * c，sat 调饱和度。"""
    path = os.path.join(CACHE, name + '.jpg')
    if os.path.exists(path): return path
    img = bpy.data.images.load(os.path.join(SRC_TEX, src + '.jpg'))
    img.scale(size, size)
    a = np.empty(size * size * 4, np.float32); img.pixels.foreach_get(a)
    a = a.reshape(size, size, 4)[..., :3]
    bpy.data.images.remove(img)
    if sat != 1.0:
        g = a.mean(axis=2, keepdims=True); a = g + (a - g) * sat
    a = lift + gain * a * np.array(tint, np.float32)
    return _save_jpg(name, a)

def weave_mat(name='p_reed_mat', size=512):
    """炕席：苇篾人字纹编织（程序生成）。"""
    path = os.path.join(CACHE, name + '.jpg')
    if os.path.exists(path): return path
    rng = np.random.default_rng(3)
    y, x = np.mgrid[0:size, 0:size]
    cell = 32
    d = ((x // cell + y // cell) % 2).astype(bool)          # 横纹 / 竖纹交替
    t = np.where(d, y, x)                                   # 篾条的横向坐标
    s = np.where(d, x, y)                                   # 沿篾条方向
    strip = t // 8
    k = (np.sin((t % 8) / 8 * math.pi) * 0.25 + 0.75)       # 每根篾条中间亮、两边暗
    noise = rng.random((size // 8 + 1, size // 8 + 1)) * 0.18
    var = noise[strip % (size // 8), (s // 64) % (size // 8)]
    grain = 0.04 * np.sin(s * 0.9 + strip * 7.0)
    edge = np.where((x % cell == 0) | (y % cell == 0), 0.78, 1.0)
    base = np.array([0.80, 0.66, 0.42], np.float32)
    lum = (k * (0.9 + var) + grain) * edge
    return _save_jpg(name, lum[..., None] * base)

# ----------------------------------------------------------------------------- materials
MATS = {}
TILE = {}       # 材质名 → 一张贴图对应多少米

def material(name, tex=None, color=(0.8, 0.8, 0.8), rough=0.8, metal=0.0, tile=1.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if tex:
        im = bpy.data.images.load(tex)
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = im
        nt.links.new(n.outputs['Color'], bsdf.inputs['Base Color'])
    else:
        bsdf.inputs['Base Color'].default_value = (*color, 1.0)
    MATS[name] = m; TILE[name] = tile
    return m

def srgb(h):
    """'#RRGGBB' → 线性色（Blender 的 Base Color 是线性的）。"""
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

def std_mats():
    """各件共用的材质。"""
    M = {}
    M['plaster'] = material('plaster', derived('t_plaster', 'g_lime_wall', tint=(0.97, 0.93, 0.86)), rough=0.95, tile=1.4)
    M['brick'] = material('brick', derived('t_brick', 'g_kitchen_floor', tint=(1.0, 0.98, 0.96)), rough=0.9, tile=0.6)
    M['brick_top'] = material('brick_top', derived('t_brick_top', 'g_brick_floor', tint=(0.92, 0.9, 0.88)), rough=0.8, tile=0.9)
    M['elm'] = material('elm', derived('t_elm', 'm_oak_board', tint=(0.66, 0.5, 0.38), sat=0.85), rough=0.6, tile=1.0)
    M['elm_dk'] = material('elm_dk', derived('t_elm_dk', 'm_walnut_board', tint=(1.05, 0.92, 0.82)), rough=0.6, tile=0.9)
    M['oldwood'] = material('oldwood', derived('t_oldwood', 'm_oak_board', tint=(0.62, 0.52, 0.42), sat=0.6), rough=0.9, tile=1.0)
    M['rosewood'] = material('rosewood', derived('t_rosewood', 'g_rosewood'), rough=0.4, tile=0.8)
    M['lacquer'] = material('lacquer', derived('t_lacquer', 'g_rosewood', tint=(0.55, 0.32, 0.26)), rough=0.3, tile=0.8)
    M['gold'] = material('gold', color=srgb('#C9A04A'), rough=0.6, metal=0.15)   # 灶王爷像、铜件：别太反光，夜里会像一盏灯
    M['bronze'] = material('bronze', derived('t_bronze', 'm_concrete', tint=(0.52, 0.38, 0.22), gain=0.9), rough=0.45, metal=0.75, tile=0.4)
    M['iron'] = material('iron', derived('t_iron', 'm_concrete', tint=(0.24, 0.23, 0.22), gain=0.8), rough=0.55, metal=0.6, tile=0.6)
    M['soot'] = material('soot', color=srgb('#14100D'), rough=1.0)
    M['stone'] = material('stone', derived('t_stone', 'g_stone_slab', tint=(1.0, 0.98, 0.95), sat=0.7), rough=0.9, tile=1.1)
    M['granite'] = material('granite', derived('t_granite', 'm_granite', lift=0.3, gain=0.55, tint=(1.0, 0.98, 0.95)), rough=0.85, tile=0.7)
    M['glaze'] = material('glaze', derived('t_glaze', 'm_concrete', tint=(0.34, 0.2, 0.11), gain=0.85), rough=0.18, tile=0.5)
    M['clay'] = material('clay', derived('t_clay', 'm_concrete', tint=(0.78, 0.55, 0.4)), rough=0.9, tile=0.5)
    M['water'] = material('water', color=srgb('#1C2A2E'), rough=0.05)
    M['reed'] = material('reed', weave_mat(), rough=0.85, tile=0.5)
    M['brocade'] = material('brocade', derived('t_brocade', 'g_red_brocade'), rough=0.75, tile=0.5)
    M['indigo'] = material('indigo', derived('t_indigo', 'm_cotton', tint=(0.36, 0.42, 0.55), gain=0.8), rough=0.85, tile=0.6)
    M['cotton'] = material('cotton', derived('t_cotton', 'm_linen', tint=(1.02, 0.99, 0.92)), rough=0.9, tile=0.5)
    M['rope'] = material('rope', color=srgb('#A8946A'), rough=1.0)
    M['flour'] = material('flour', color=srgb('#CFC8B8'), rough=1.0)
    M['grain'] = material('grain', derived('t_grain', 'g_rammed_earth', tint=(0.95, 0.85, 0.6), gain=0.8, sat=0.7), rough=0.95, tile=0.3)
    M['porcelain'] = material('porcelain', derived('t_porcelain', 'g_white_marble', tint=(0.98, 0.98, 1.0)), rough=0.2, tile=0.3)
    M['redpaper'] = material('redpaper', color=srgb('#A8322A'), rough=0.9)
    M['ash'] = material('ash', color=srgb('#8C8780'), rough=1.0)
    M['gourd'] = material('gourd', color=srgb('#C9A060'), rough=0.55)
    M['candle'] = material('candle', color=srgb('#B23A2E'), rough=0.6)
    M['fruit'] = material('fruit', color=srgb('#D9822E'), rough=0.5)
    M['straw'] = material('straw', derived('t_straw', 'm_linen', tint=(1.0, 0.82, 0.5), gain=0.95), rough=0.95, tile=0.4)
    return M

# ----------------------------------------------------------------------------- scene
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear(); TILE.clear()

def _obj(name, bm, mat, uv='box', grain=None, bevel=0.0, seg=2, sharp=0.6):
    """bmesh → 物体：先倒角，再做 UV（box 投影，按材质 tile 定密度），再标锐边。"""
    if bevel > 0:
        edges = [e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > sharp]
        if edges:
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if mat is not None: me.materials.append(mat)
    o['uv'] = uv; o['grain'] = grain if grain is not None else -1
    return o

def finish(o, smooth_angle=0.6):
    """UV（box 投影）+ 平滑/锐边。lathe 出来的物体自带 UV，跳过投影。"""
    me = o.data
    bm = bmesh.new(); bm.from_mesh(me)
    if o.get('uv') == 'box':
        lay = bm.loops.layers.uv.verify()
        g = o.get('grain', -1)
        if g == -1:   # 纹理方向：沿包围盒最长的轴
            vs = [v.co for v in bm.verts]
            ext = [max(v[i] for v in vs) - min(v[i] for v in vs) for i in range(3)]
            g = ext.index(max(ext))
        rnd = random.Random(o.name)
        off = (rnd.random(), rnd.random())
        for f in bm.faces:
            mi = f.material_index
            mname = me.materials[mi].name if len(me.materials) > mi else ''
            tile = TILE.get(mname, 1.0)
            n = f.normal; ax = max(range(3), key=lambda i: abs(n[i]))
            a, b = [i for i in range(3) if i != ax]
            if b == g: a, b = b, a
            for l in f.loops:
                c = l.vert.co
                l[lay].uv = (c[a] / tile + off[0], c[b] / tile + off[1])
    for f in bm.faces: f.smooth = True
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) != 2 or e.calc_face_angle(0) > smooth_angle)
    bm.to_mesh(me); bm.free()

def place(bm, loc=(0, 0, 0), rot=None):
    m = Matrix.Translation(Vector(loc))
    if rot:
        m = m @ (Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)

# ----------------------------------------------------------------------------- primitives
def box(name, size, at, mat, bevel=0.01, seg=2, rot=None, grain=None):
    """size=(sx,sy,sz)；at=(cx,cy,z底)。"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector((0, 0, size[2] / 2)), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
    place(bm, at, rot)
    return _obj(name, bm, mat, grain=grain)

def cyl(name, r, h, at, mat, seg=24, r2=None, bevel=0.0, bseg=2, axis='Z', grain=None):
    """竖直圆柱 / 圆台，at=(cx,cy,z底)；axis='X'/'Y' 时 at 是中心、沿该轴躺倒。"""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    bmesh.ops.translate(bm, vec=Vector((0, 0, h / 2)), verts=bm.verts)
    if bevel > 0:
        edges = [e for e in bm.edges if e.calc_face_angle(0) > 0.6]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=bseg, profile=0.5, affect='EDGES', clamp_overlap=True)
    if axis == 'X':
        bmesh.ops.translate(bm, vec=Vector((0, 0, -h / 2)), verts=bm.verts)
        place(bm, at, (0, math.pi / 2, 0))
    elif axis == 'Y':
        bmesh.ops.translate(bm, vec=Vector((0, 0, -h / 2)), verts=bm.verts)
        place(bm, at, (math.pi / 2, 0, 0))
    else:
        place(bm, at)
    return _obj(name, bm, mat, grain=grain if grain is not None else (2 if axis == 'Z' else {'X': 0, 'Y': 1}[axis]))

def lathe(name, prof, mat, seg=32, at=(0, 0, 0), tile=None, close_top=False, close_bottom=False, scale=(1, 1, 1)):
    """绕 Z 轴旋转剖面 prof=[(r,z),...]；自带圆柱 UV。"""
    tile = tile or TILE.get(mat.name, 1.0)
    rmax = max(p[0] for p in prof) or 0.1
    circ = 2 * math.pi * rmax / tile
    circ = max(1, round(circ))
    bm = bmesh.new()
    rings = []
    for (r, z) in prof:
        ring = [bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)]
        rings.append(ring)
    lay = bm.loops.layers.uv.verify()
    s = [0.0]
    for k in range(1, len(prof)):
        s.append(s[-1] + math.dist(prof[k], prof[k - 1]))
    for k in range(len(prof) - 1):
        for i in range(seg):
            j = (i + 1) % seg
            vs = [rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]]
            if len(set(vs)) < 3: continue
            try: f = bm.faces.new(vs)
            except ValueError: continue
            uvs = [(i / seg * circ, s[k] / tile), ((i + 1) / seg * circ, s[k] / tile), ((i + 1) / seg * circ, s[k + 1] / tile), (i / seg * circ, s[k + 1] / tile)]
            for l, uv in zip(f.loops, uvs): l[lay].uv = uv
    for flag, ring in ((close_bottom, rings[0]), (close_top, rings[-1])):
        if flag and prof[0 if ring is rings[0] else -1][0] > 1e-6:
            f = bm.faces.new(ring if ring is rings[-1] else list(reversed(ring)))
            for l in f.loops:
                l[lay].uv = (l.vert.co.x / tile, l.vert.co.y / tile)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:      # 近水平的面（盘面、顶面）用平面投影，免得贴图放射状拉伸
        if abs(f.normal.z) > 0.8:
            for l in f.loops: l[lay].uv = (l.vert.co.x / tile, l.vert.co.y / tile)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    place(bm, at)
    return _obj(name, bm, mat, uv='own')

def prism(name, pts, depth, mat, plane='XZ', at=(0, 0, 0), bevel=0.0, seg=2, grain=None, rot=None):
    """二维轮廓挤出：plane='XZ' 时 pts 是 (x,z)，沿 Y 挤出 depth（以 at.y 为中心）；'XY' 时 pts 是 (x,y)，沿 Z 往上挤。"""
    bm = bmesh.new()
    if plane == 'XZ':
        vs = [bm.verts.new((x, -depth / 2, z)) for x, z in pts]
        vec = Vector((0, depth, 0))
    elif plane == 'YZ':
        vs = [bm.verts.new((-depth / 2, y, z)) for y, z in pts]
        vec = Vector((depth, 0, 0))
    else:
        vs = [bm.verts.new((x, y, 0)) for x, y in pts]
        vec = Vector((0, 0, depth))
    f = bm.faces.new(vs)
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=vec, verts=[e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        edges = [e for e in bm.edges if e.calc_face_angle(0) > 0.6]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
    place(bm, at, rot)
    return _obj(name, bm, mat, grain=grain)

def boolean(o, cutter, op='DIFFERENCE'):
    """把 cutter 从 o 里挖掉（或求交），用求值后的网格替换，cutter 删掉。"""
    md = o.modifiers.new('bool', 'BOOLEAN'); md.object = cutter; md.operation = op; md.solver = 'EXACT'
    dg = bpy.context.evaluated_depsgraph_get()
    ev = o.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = o.data; o.modifiers.clear(); o.data = me
    bpy.data.meshes.remove(old)
    bpy.data.objects.remove(cutter)
    return o

def cutter_box(size, at):
    return box('_cut', size, at, None, bevel=0)

def cutter_cyl(r, h, at, axis='Z', seg=24):
    return cyl('_cut', r, h, at, None, seg=seg, axis=axis)

def set_mat_by(o, mat, pred):
    """面中心满足 pred(center) 的面改成 mat。"""
    me = o.data
    if mat.name not in [m.name for m in me.materials]: me.materials.append(mat)
    idx = [m.name for m in me.materials].index(mat.name)
    for p in me.polygons:
        if pred(p.center): p.material_index = idx

# ----------------------------------------------------------------------------- export
def export(model_id):
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in objs: finish(o)
    # 合并成一个网格，减少 draw call。
    with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.join()
    o = objs[0]
    o.name = model_id; o.data.name = model_id
    lo = Vector([min((o.matrix_world @ v.co)[i] for v in o.data.vertices) for i in range(3)])
    hi = Vector([max((o.matrix_world @ v.co)[i] for v in o.data.vertices) for i in range(3)])
    path = os.path.join(OUT, model_id + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=False, export_apply=True,
                              export_image_format='AUTO', export_yup=True)
    sz = hi - lo
    print(f'SIZE {model_id} w={sz.x:.3f} d={sz.y:.3f} h={sz.z:.3f}  x[{lo.x:.2f},{hi.x:.2f}] y[{lo.y:.2f},{hi.y:.2f}] z[{lo.z:.2f},{hi.z:.2f}]'
          f'  tris={sum(len(p.vertices) - 2 for p in o.data.polygons)}  kb={os.path.getsize(path) // 1024}')
