"""Import, rotate all roots about X, apply, print post bounds — rotation sanity test."""
import bpy, sys, os
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--")+1:]
SRC, DEG = argv[0], float(argv[1])

bpy.ops.wm.read_factory_settings(use_empty=True)
ext = os.path.splitext(SRC)[1].lower()
if ext in ('.glb', '.gltf'):
    bpy.ops.import_scene.gltf(filepath=SRC)
elif ext == '.fbx':
    bpy.ops.import_scene.fbx(filepath=SRC)

for o in [o for o in bpy.data.objects if o.type in ('CAMERA','LIGHT') or o.name=='Icosphere']:
    bpy.data.objects.remove(o)
for o in bpy.data.objects:
    if o.parent is not None:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
for o in bpy.data.objects:
    if o.type == 'ARMATURE':
        o.data.pose_position = 'REST'
        for pb in o.pose.bones:
            pb.location=(0,0,0); pb.rotation_quaternion=(1,0,0,0); pb.rotation_euler=(0,0,0); pb.scale=(1,1,1)
bpy.context.view_layer.update()
R = Matrix.Rotation(DEG*3.14159265/180.0, 4, 'X')
for o in bpy.data.objects:
    if o.parent is None:
        o.matrix_world = R @ o.matrix_world
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
lo = Vector((1e9,)*3); hi = Vector((-1e9,)*3)
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    eo = o.evaluated_get(dg); me = eo.to_mesh()
    for v in me.vertices:
        w = o.matrix_world @ v.co
        lo.x=min(lo.x,w.x); lo.y=min(lo.y,w.y); lo.z=min(lo.z,w.z)
        hi.x=max(hi.x,w.x); hi.y=max(hi.y,w.y); hi.z=max(hi.z,w.z)
print("POST dims", [round(hi.x-lo.x,3), round(hi.y-lo.y,3), round(hi.z-lo.z,3)])
print("armatures:", [(o.name, [round(x,2) for x in o.rotation_euler]) for o in bpy.data.objects if o.type=='ARMATURE'])
