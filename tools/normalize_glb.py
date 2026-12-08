"""Blender headless: convert+normalize models to .glb.
Run: blender -b --python tools/normalize_glb.py -- tools/jobs.json

Each job: {src, dst, height(meters, optional)}
Pokemon jobs may add:
  skinned: true        keep armature + skin weights (default false = legacy static bake)
  axis: "max"          scale so the LONGEST non-effect axis == height (serpents/fish)
  rotate_x: degrees    rotate root objects about X AFTER scaling (lay serpents flat)
  matfix: {matname: {"blend": true, "rgba": [r,g,b,a]}}   material patches
  anims: [fbx, ...]    extra FBX files whose actions are retargeted onto this rig

Skinned path: imports rig, strips Icosphere/cameras, forces rest pose,
applies all object transforms, scales to canonical height, grounds at Z=0,
centers XY, exports GLB with skin kept. Bounds for height use evaluated
(deformed) vertices over meshes NOT named like effect parts (*fire*/*smoke*/
*eff*/*fireball*/*projection*) — the game keys on those names for shaders.
"""
import bpy, json, os, sys, re
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--")+1:]
jobs = json.load(open(argv[0]))
only = set(a.lower() for a in argv[1:]) if len(argv) > 1 else None
results = []

EFF_RE = re.compile(r'fire|smoke|eff|effect|fireball|projection', re.I)

def is_eff_mesh(name):
    base = name.lower()
    return bool(EFF_RE.search(base)) and not re.search(r'eye|body|head|vine|leaf|wing|tail', base)

def eval_bbox(eff=None):
    """World AABB over evaluated (deformed) mesh verts.
    eff=None -> all meshes; True -> only effect-named; False -> exclude them."""
    dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9,)*3); hi = Vector((-1e9,)*3); found = False
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        if eff is not None and is_eff_mesh(o.name) != eff:
            continue
        eo = o.evaluated_get(dg)
        me = eo.to_mesh()
        mw = eo.matrix_world
        for v in me.vertices:
            w = mw @ v.co
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
            found = True
        eo.to_mesh_clear()
    return (lo, hi) if found else (None, None)

def raw_bbox():
    """World AABB over raw mesh verts (no deform) — for legacy static path."""
    lo = Vector((1e9,)*3); hi = Vector((-1e9,)*3); found = False
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        for v in o.data.vertices:
            w = o.matrix_world @ v.co
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
            found = True
    return (lo, hi) if found else (None, None)

def import_src(src):
    ext = os.path.splitext(src)[1].lower()
    if ext == ".obj":
        bpy.ops.wm.obj_import(filepath=src)
    elif ext in (".gltf", ".glb"):
        bpy.ops.import_scene.gltf(filepath=src)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=src)
    else:
        raise RuntimeError("unsupported " + ext)

def apply_all():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def scale_and_ground(job):
    """Rotate (if needed) -> scale to target height -> ground at Z=0 -> center XY.
    Returns final dims [w,h,d] in Blender axes (z=up).
    Rotation order: lay_flat (conditional +90X for serpents, only when still
    vertical), rotate_x (unconditional), rotate_y (yaw). Applied BEFORE scaling
    so the height axis is the post-rotation up-axis."""
    # 1. rotations
    rots = []
    rx = job.get("lay_flat") and 90 or job.get("rotate_x", 0)
    if job.get("lay_flat"):
        lo, hi = eval_bbox()
        if (hi.z - lo.z) <= (hi.y - lo.y) * 1.2:
            rx = 0
    if rx:
        rots.append(Matrix.Rotation(rx * 3.14159265 / 180.0, 4, 'X'))
    ry = job.get("rotate_y", 0)
    if ry:
        rots.append(Matrix.Rotation(ry * 3.14159265 / 180.0, 4, 'Z'))
    for axis, deg in job.get("rot", []):
        rots.append(Matrix.Rotation(deg * 3.14159265 / 180.0, 4, axis))
    if rots:
        for o in bpy.data.objects:
            if o.parent is None:
                for R in rots:
                    o.matrix_world = R @ o.matrix_world
        bpy.context.view_layer.update()
        apply_all()
    # 2. scale to canonical height
    target_h = job.get("height")
    if target_h:
        lo, hi = eval_bbox(eff=False)
        ext = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) if job.get("axis") == "max" else hi.z - lo.z
        if ext > 1e-9:
            f = target_h / ext
            S = Matrix.Diagonal((f, f, f, 1.0))
            for o in bpy.data.objects:
                if o.parent is None:
                    o.matrix_world = S @ o.matrix_world
            bpy.context.view_layer.update()
            apply_all()
    # ground + center on ALL meshes (effects included — they're part of the silhouette)
    lo, hi = eval_bbox()
    cx, cy = (lo.x+hi.x)/2, (lo.y+hi.y)/2
    for o in bpy.data.objects:
        if o.parent is None:
            o.location.x -= cx; o.location.y -= cy; o.location.z -= lo.z
    bpy.context.view_layer.update()
    apply_all()
    lo, hi = eval_bbox()
    return [round(hi.x-lo.x, 3), round(hi.z-lo.z, 3), round(hi.y-lo.y, 3)]

def export(dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB',
                              export_yup=True, export_apply=True,
                              export_texcoords=True, export_normals=True,
                              export_materials='EXPORT', export_animations=True,
                              export_animation_mode='ACTIONS',
                              export_rest_position_armature=True,
                              export_def_bones=False)

def matname(m):
    return re.sub(r'\.\d{3}$', '', m.name)

def do_matfix(matfix):
    for pat, fix in matfix.items():
        for m in bpy.data.materials:
            if matname(m) != pat:
                continue
            m.use_nodes = True
            if fix.get("blend"):
                m.blend_method = 'BLEND'
            if fix.get("rgba"):
                for n in m.node_tree.nodes:
                    if n.type == 'BSDF_PRINCIPLED':
                        n.inputs['Base Color'].default_value = fix["rgba"]
                        n.inputs['Alpha'].default_value = fix["rgba"][3]

def add_anims(anim_paths):
    """Import extra FBX anim rigs, move their actions to our armature, drop them."""
    if not anim_paths:
        return
    before = set(bpy.data.objects)
    for p in anim_paths:
        bpy.ops.import_scene.fbx(filepath=p)
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        if o.type == 'ARMATURE' and o.animation_data and arm:
            act = o.animation_data.action
            if act:
                tr = arm.animation_data_create().nla_tracks.new()
                tr.name = act.name
                tr.strips.new(act.name, int(act.frame_range[0]), act)
    for o in new:
        bpy.data.objects.remove(o)

def run_skinned(job):
    src, dst = job["src"], job["dst"]
    import_src(src)
    for o in [o for o in bpy.data.objects
              if o.type in ('CAMERA', 'LIGHT') or o.name == 'Icosphere']:
        bpy.data.objects.remove(o)
    # unparent everything (keep world transform): baked normalization must write
    # consistent world-space data into bones AND verts — child local rotations
    # (FBX -90X counter-rotations) otherwise desync the exported skinning
    for o in bpy.data.objects:
        if o.parent is not None:
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
    bpy.context.view_layer.update()
    # rest pose: clear any pose offsets (pose/bind mismatches bake wrong geometry)
    for o in bpy.data.objects:
        if o.type == 'ARMATURE':
            o.data.pose_position = 'REST'
            if job.get("pose_as_rest"):
                # degenerate bind (e.g. geodude's rod): bake authored pose into
                # verts, adopt it as rest, then re-bind so skinning still works
                o.data.pose_position = 'POSE'
                for me in bpy.data.objects:
                    if me.type != 'MESH':
                        continue
                    mod = next((m for m in me.modifiers
                                if m.type == 'ARMATURE' and m.object == o), None)
                    if not mod:
                        continue
                    bpy.ops.object.select_all(action='DESELECT')
                    me.select_set(True)
                    bpy.context.view_layer.objects.active = me
                    bpy.ops.object.modifier_apply(modifier=mod.name)
                    nm = me.modifiers.new(name='Armature', type='ARMATURE')
                    nm.object = o
                bpy.ops.object.select_all(action='DESELECT')
                o.select_set(True)
                bpy.context.view_layer.objects.active = o
                bpy.ops.object.mode_set(mode='POSE')
                bpy.ops.pose.select_all(action='SELECT')
                bpy.ops.pose.armature_apply(selected=False)
                bpy.ops.object.mode_set(mode='OBJECT')
            for pb in o.pose.bones:
                pb.location = (0, 0, 0)
                pb.rotation_quaternion = (1, 0, 0, 0)
                pb.rotation_euler = (0, 0, 0)
                pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()
    apply_all()
    # drop now-childless wrapper empties (C2G's Y_UP/Root)
    for o in [o for o in bpy.data.objects
              if o.type == 'EMPTY' and len(o.children) == 0]:
        bpy.data.objects.remove(o)
    do_matfix(job.get("matfix", {}))
    add_anims(job.get("anims"))
    dims = scale_and_ground(job)
    export(dst)
    return dims

def run_static(job):
    """Legacy path: bake to posed static mesh (world props, pokeballs)."""
    src, dst = job["src"], job["dst"]
    import_src(src)
    for o in [o for o in bpy.data.objects
              if o.type in ('CAMERA', 'LIGHT') or o.name == 'Icosphere']:
        bpy.data.objects.remove(o)
    for o in bpy.data.objects:
        if o.parent is not None:
            mw = o.matrix_world.copy()
            o.parent = None; o.matrix_world = mw
    bpy.ops.object.select_all(action='DESELECT')
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        for mod in list(o.modifiers):
            if mod.type == 'ARMATURE':
                try:
                    bpy.ops.object.modifier_apply(modifier=mod.name)
                except Exception as e:
                    print("ARMATURE APPLY FAIL", src, o.name, e)
        o.select_set(False)
    for o in [o for o in bpy.data.objects if o.type == 'ARMATURE']:
        bpy.data.objects.remove(o)
    bpy.context.view_layer.update()
    lo, hi = raw_bbox()
    if lo is None:
        print("NO MESH", src); return None
    target_h = job.get("height")
    if target_h:
        h = hi.z - lo.z
        if h > 1e-9:
            f = target_h / h
            for o in bpy.data.objects:
                if o.parent is None:
                    o.scale = (o.scale.x*f, o.scale.y*f, o.scale.z*f)
            bpy.context.view_layer.update()
    lo, hi = raw_bbox()
    cx, cy = (lo.x+hi.x)/2, (lo.y+hi.y)/2
    for o in bpy.data.objects:
        if o.parent is None:
            o.location.x -= cx; o.location.y -= cy; o.location.z -= lo.z
    bpy.context.view_layer.update()
    apply_all()
    export(dst)
    lo, hi = raw_bbox()
    return [round(hi.x-lo.x, 3), round(hi.z-lo.z, 3), round(hi.y-lo.y, 3)]

for job in jobs:
    if only and os.path.basename(job["dst"]).replace('.glb', '').lower() not in only:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        dims = run_skinned(job) if job.get("skinned") else run_static(job)
        if dims is None:
            results.append({"dst": job["dst"], "error": "no mesh"}); continue
        print("OK", os.path.basename(job["dst"]), "dims WxHxD", dims,
              "imgs:", len(bpy.data.images),
              "skins:", sum(1 for o in bpy.data.objects if o.type == 'ARMATURE'),
              "actions:", len(bpy.data.actions))
        results.append({"dst": job["dst"], "dims": dims})
    except Exception as e:
        print("FAIL", job["src"], e)
        results.append({"dst": job["dst"], "error": str(e)})

json.dump(results, open(os.path.join(os.path.dirname(argv[0]), "normalize_report.json"), "w"), indent=1)
print("DONE", len(results), "/", len(jobs) if not only else len(only))
