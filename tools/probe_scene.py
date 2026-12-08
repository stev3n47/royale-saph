"""Blender headless: dump object/armature structure after import.
Run: blender -b --python tools/probe_scene.py -- <file>
"""
import bpy, sys, os
from mathutils import Vector

src = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
ext = os.path.splitext(src)[1].lower()
if ext == ".fbx":
    bpy.ops.import_scene.fbx(filepath=src)
elif ext in (".glb", ".gltf"):
    bpy.ops.import_scene.gltf(filepath=src)
elif ext == ".obj":
    bpy.ops.wm.obj_import(filepath=src)

for o in bpy.data.objects:
    loc = tuple(round(v, 3) for v in o.location)
    rot = tuple(round(v, 3) for v in o.rotation_euler)
    scl = tuple(round(v, 3) for v in o.scale)
    info = f"{o.type:8} {o.name:40} loc={loc} rot={rot} scale={scl} parent={o.parent.name if o.parent else '-'}"
    if o.type == 'MESH':
        lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
        dims = tuple(round(hi[i] - lo[i], 3) for i in range(3))
        info += f" vworld_dims={dims} vgroups={len(o.vertex_groups)} mods={[m.type for m in o.modifiers]}"
    if o.type == 'ARMATURE':
        info += f" bones={len(o.data.bones)} pose_pos={o.data.pose_position}"
        posed = [p for p in o.pose.bones
                 if (p.location - Vector((0, 0, 0))).length > 1e-6 or
                    abs(p.rotation_quaternion.w - 1) > 1e-6 or
                    (p.scale - Vector((1, 1, 1))).length > 1e-6]
        info += f" posed_bones={len(posed)}/{len(o.pose.bones)}"
    print(info)
print("IMAGES:", [i.name for i in bpy.data.images])
print("ACTIONS:", [a.name for a in bpy.data.actions])
