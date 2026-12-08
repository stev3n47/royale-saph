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

PROP_RE = re.compile(r'vine|tuta|whip|arrow|jet', re.I)

def is_prop_mesh(o, job=None):
    """Move-prop mesh (Vine Whip vines, Spirit Shackle arrows, water jets...):
    hidden by the source game's anims, excluded from ALL bounds.
    'tuta' = vine in some rips; 'feeler' is real anatomy UNLESS the job opts in
    (mimikyu's 'feelers' are shadow hands, torterra's is a move vine)."""
    if PROP_RE.search(o.name) or PROP_RE.search(o.data.name):
        return True
    for p in (job or {}).get("props", []):
        if re.search(p, o.name, re.I) or re.search(p, o.data.name, re.I):
            return True
    return False

def eval_bbox(eff=None, job=None, body_only=False):
    """World AABB over evaluated (deformed) mesh verts.
    eff=None -> all meshes; True -> only effect-named; False -> exclude them.
    body_only -> body meshes only: no effect meshes and no move props."""
    dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9,)*3); hi = Vector((-1e9,)*3); found = False
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        if eff is not None and is_eff_mesh(o.name) != eff:
            continue
        if body_only and (is_eff_mesh(o.name) or (job and is_prop_mesh(o, job))):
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

def hips_center(job=None):
    """XZ point under the hips/root bone — the turning pivot (contract item 2).
    Falls back to the centre of all meshes when no armature bone matches."""
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    if arm:
        bones = arm.data.bones
        for pat in ('waist', 'hips', 'pelvis'):
            for b in bones:
                if pat in b.name.lower():
                    w = arm.matrix_world @ b.head_local
                    return w.x, w.y
        roots = [b for b in bones if b.parent is None]
        if roots:
            w = arm.matrix_world @ roots[0].head_local
            return w.x, w.y
    lo, hi = eval_bbox(job=job, body_only=True)
    if lo is None:
        lo, hi = eval_bbox()
    return ((lo.x+hi.x)/2, (lo.y+hi.y)/2)

def scale_and_ground(job):
    """Rotate (if needed) -> scale to target height -> ground at Z=0 -> center XY.
    Returns final dims [w,h,d] in Blender axes (z=up).
    Bounds for height/ground are BODY meshes only — effect and move-prop meshes
    don't count (flame tails, jets and Vine Whips may dip below the floor).
    Rotation order: lay_flat (conditional +90X for serpents, only when still
    vertical), rotate_x (unconditional), rotate_y (yaw), rot (explicit axis
    list). Applied BEFORE scaling so the height axis is the post-rotation up-axis.
    Centre: under the hips/waist bone, not the bounding-box middle."""
    # 1. rotations
    rots = []
    rx = job.get("lay_flat") and 90 or job.get("rotate_x", 0)
    if job.get("lay_flat"):
        lo, hi = eval_bbox(job=job, body_only=True)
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
    # 2. scale to canonical height — body meshes only
    target_h = job.get("height")
    if target_h:
        lo, hi = eval_bbox(eff=False, job=job, body_only=True)
        if lo is None:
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
    # 3. ground on the body's lowest vertex (feet) + centre on the hips
    lo, hi = eval_bbox(job=job, body_only=True)
    if lo is None:
        lo, hi = eval_bbox()
    cx, cy = hips_center(job)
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
                              export_def_bones=False, export_extras=True)

def dedupe_lods():
    """Source files bundle *_lod1/_lod2 copies on the same rig; keep LOD0."""
    for o in [o for o in bpy.data.objects
              if o.type == 'MESH' and re.search(r'_lod\d+$', o.name, re.I)]:
        bpy.data.objects.remove(o)

def add_marker(name, bone_name, world_pos):
    """Empty parented to a bone -> exports as a child node of that joint.
    world_pos: target world position for the marker."""
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    if not arm or bone_name not in arm.data.bones:
        return None
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.parent = arm
    e.parent_type = 'BONE'
    e.parent_bone = bone_name
    e.matrix_world = Matrix.Translation(Vector(world_pos))
    return e

def saddle_bone():
    """Bone the rider sits on: wings' common parent when it is a spine bone
    (rider sits between the wings), else the topmost spine bone, else
    waist/hips."""
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    if not arm:
        return None
    wings = [b for b in arm.data.bones if re.search(r'wing.*_01$|_wing$', b.name, re.I)]
    if wings and wings[0].parent and 'spine' in wings[0].parent.name.lower():
        return wings[0].parent.name
    spine = [b for b in arm.data.bones if 'spine' in b.name.lower() and '_sub' not in b.name.lower()]
    if spine:
        z = {b.name: (arm.matrix_world @ b.head_local).z for b in spine}
        return max(z, key=z.get)
    for pat in ('waist', 'hips'):
        for b in arm.data.bones:
            if pat in b.name.lower():
                return b.name
    return None

def carry_point():
    """Midpoint between the two feet — where a carried rider hangs."""
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    if not arm:
        return None, None
    feet = [b for b in arm.data.bones
            if re.search(r'foot|talon', b.name, re.I) and '_sub' not in b.name.lower()]
    if len(feet) >= 2:
        ps = [(arm.matrix_world @ b.head_local) for b in feet[:2]]
        mid = (ps[0] + ps[1]) / 2
        parent = feet[0].parent.name if feet[0].parent else 'hips'
        return parent, mid
    return None, None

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
    dedupe_lods()
    # drop now-childless wrapper empties (C2G's Y_UP/Root)
    for o in [o for o in bpy.data.objects
              if o.type == 'EMPTY' and len(o.children) == 0]:
        bpy.data.objects.remove(o)
    # source-side material contract (assets:fix remains the safety net):
    # non-effect mats must be opaque + metallic 0 — importers guess wrong
    for m in bpy.data.materials:
        if m.use_nodes and not is_eff_mesh(m.name):
            m.blend_method = 'OPAQUE'
            for n in m.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED':
                    n.inputs['Metallic'].default_value = 0.0
    do_matfix(job.get("matfix", {}))
    add_anims(job.get("anims"))
    dims = scale_and_ground(job)
    # contract item 8: move props stay in the file, listed for the game to hide
    props = [o for o in bpy.data.objects
             if o.type == 'MESH' and is_prop_mesh(o, job)]
    if props:
        bpy.context.scene["props"] = sorted(
            {o.name for o in props} | {o.data.name for o in props})
    if job.get("saddle"):
        b = saddle_bone()
        if b:
            arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
            add_marker("saddle", b, arm.matrix_world @ arm.data.bones[b].head_local)
    if job.get("carry"):
        parent, mid = carry_point()
        if parent:
            add_marker("carry", parent, mid)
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
