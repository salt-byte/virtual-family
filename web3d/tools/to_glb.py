"""把一个 glTF / glb / blend 模型整理成 web3d 用的 .glb：原点放到底面中心，变换烘进网格，贴图内嵌。
用法：
  /Applications/Blender.app/Contents/MacOS/Blender -b -P tools/to_glb.py -- <输入> <输出.glb>
输出一行尺寸（米）：宽 x（左右）、深 z（前后，glTF 坐标）、高 y。
"""
import sys
import bpy
from mathutils import Vector

src, dst = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
if src.endswith('.blend'):
    bpy.ops.wm.open_mainfile(filepath=src)
else:
    bpy.ops.import_scene.gltf(filepath=src)

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in bpy.context.scene.objects:
    o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# 所有网格的包围盒，把底面中心挪到原点。
lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
for o in meshes:
    for v in o.data.vertices:
        p = o.matrix_world @ v.co
        lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
shift = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
for o in meshes:
    o.data.transform(__import__('mathutils').Matrix.Translation(-shift))
    o.location = (0, 0, 0)
for o in [o for o in bpy.context.scene.objects if o.type != 'MESH']:
    bpy.data.objects.remove(o)

bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', use_selection=False, export_apply=True)
size = hi - lo
# Blender 的 y 是 glTF 的 -z（前后），z 是 glTF 的 y（高）。
print(f'SIZE {dst} w={size.x:.3f} d={size.y:.3f} h={size.z:.3f}')
