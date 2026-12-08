"""把 public/models/qj_*.glb 渲成预览图（游戏镜头：正 45°、30° 俯角、正交），每件一张，再拼成大图。

  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/blender/preview_qj.py -- <输出目录> trunk chair_wood ...
每件存 <输出目录>/p_<id>.png；拼图用 PIL（系统 python3）：python3 tools/blender/preview_qj.py --sheet <输出目录> <sheet.png> id...
"""
import sys, os, math

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models'))


def render(out_dir, ids, res=(560, 460)):
    import bpy
    from mathutils import Vector
    for mid in ids:
        sc = bpy.context.scene
        for o in list(sc.objects): bpy.data.objects.remove(o)
        for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras, bpy.data.lights, bpy.data.worlds):
            for b in list(coll): coll.remove(b)
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS, 'qj_' + mid + '.glb'))
        objs = [o for o in sc.objects if o.type == 'MESH']
        lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
        for o in objs:
            for v in o.data.vertices:
                p = o.matrix_world @ v.co
                lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
        c = (lo + hi) / 2; r = (hi - lo).length / 2
        bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, min(0.0, lo.z - 0.002)))   # 吊挂件（原点在顶）地面跟着最低点
        pl = bpy.context.object
        m = bpy.data.materials.new('ground'); m.use_nodes = True
        next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (0.36, 0.34, 0.31, 1)
        pl.data.materials.append(m)
        cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = r * 2.25
        co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
        el, az = math.radians(30), math.radians(-45)
        d = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el)))
        co.location = c + d * 12
        co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.5
        so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so)
        so.rotation_euler = (math.radians(50), 0, math.radians(30))
        w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
        bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')   # 界面是中文时节点名会被翻译，按类型找
        bg.inputs[0].default_value = (0.6, 0.65, 0.7, 1)
        bg.inputs[1].default_value = 0.8
        engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
        sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in engines else 'BLENDER_EEVEE_NEXT'
        sc.render.resolution_x, sc.render.resolution_y = res
        sc.view_settings.view_transform = 'Standard'
        sc.render.filepath = os.path.join(out_dir, 'p_' + mid + '.png')
        bpy.ops.render.render(write_still=True)


def sheet(out_dir, out, ids, cols=4):
    from PIL import Image, ImageDraw
    ims = [Image.open(os.path.join(out_dir, 'p_' + i + '.png')).convert('RGB') for i in ids]
    w, h = ims[0].size
    rows = (len(ims) + cols - 1) // cols
    S = Image.new('RGB', (w * cols, h * rows), (255, 255, 255))
    dr = ImageDraw.Draw(S)
    for k, (i, im) in enumerate(zip(ids, ims)):
        x, y = (k % cols) * w, (k // cols) * h
        S.paste(im, (x, y))
        dr.text((x + 8, y + 6), 'qj_' + i, fill=(20, 20, 20))
    S.save(out)


if __name__ == '__main__':
    if '--sheet' in sys.argv:
        a = sys.argv[sys.argv.index('--sheet') + 1:]
        sheet(a[0], a[1], a[2:])
    else:
        a = sys.argv[sys.argv.index('--') + 1:]
        render(a[0], a[1:])
