"""Blender headless: print posed bbox dims for each staged .glb.
Run: blender -b --python tools/measure_bounds.py -- <dir> <glob-ish dir>
Writes lines: OK name.glb dims WxHxD [w, h, d]
"""
import bpy, os, sys, glob
from mathutils import Vector

argv = sys.argv[sys.argv.index("--")+1:]
files = sorted(glob.glob(os.path.join(argv[0], "*.glb")))

def bbox_world():
    lo = Vector((1e9,)*3); hi = Vector((-1e9,)*3)
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi

for f in files:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.ops.import_scene.gltf(filepath=f)
    except Exception as e:
        print("FAIL", os.path.basename(f), e); continue
    bpy.context.view_layer.update()
    lo, hi = bbox_world()
    if lo is None:
        print("NO MESH", os.path.basename(f)); continue
    print("OK", os.path.basename(f), "dims WxHxD",
          [round(hi.x-lo.x, 3), round(hi.z-lo.z, 3), round(hi.y-lo.y, 3)])
