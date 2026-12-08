"""Probe a source file's import state in Blender: per-object world bounds."""
import bpy, sys, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--")+1:]
SRC = argv[0]

bpy.ops.wm.read_factory_settings(use_empty=True)
ext = os.path.splitext(SRC)[1].lower()
if ext in ('.glb', '.gltf'):
    bpy.ops.import_scene.gltf(filepath=SRC)
elif ext == '.fbx':
    bpy.ops.import_scene.fbx(filepath=SRC)
elif ext == '.obj':
    bpy.ops.wm.obj_import(filepath=SRC)

for o in bpy.data.objects:
    if o.parent is not None:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
for o in bpy.data.objects:
    if o.type != 'MESH':
        print(o.type, o.name); continue
    eo = o.evaluated_get(dg); me = eo.to_mesh()
    ws = [o.matrix_world @ v.co for v in me.vertices]
    if not ws: continue
    lo = Vector((min(v.x for v in ws), min(v.y for v in ws), min(v.z for v in ws)))
    hi = Vector((max(v.x for v in ws), max(v.y for v in ws), max(v.z for v in ws)))
    print("MESH", o.name, "size", [round(hi.x-lo.x,3), round(hi.y-lo.y,3), round(hi.z-lo.z,3)],
          "z", round(lo.z,2), "-", round(hi.z,2), "y", round(lo.y,2), "-", round(hi.y,2))
