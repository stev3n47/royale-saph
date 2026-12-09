"""Blender headless: export SV game models (.trmdl + .tranm clips) to contract .glb.
Run: blender -b --factory-startup --python tools/extract_game_clips.py -- jobs.json [only...]

Each job: {
  "name": "pikachu",
  "dir": "<extracted pack dir>",
  "model": "pm0025_00_00.trmdl",
  "dst": "staging/pokemon/pikachu.glb",
  "height": 0.4,
  "saddle": true,            # optional
  "clips": {"idle": "pm0025_00_00_00000_defaultwait01_loop.tranm", ...}  # <=15, ordered
}

Differences vs normalize_glb.py (contract for Task 9):
- Pokédex scale + grounding/centering live on the ROOT EMPTY's object transform —
  never applied, so clip translations stay valid for the game's bone-space keys.
- Clips imported via PokemonSwitchImporter (tranm -> actions), renamed in place.
- XZ ground motion on the "origin" bone is flattened to its first frame; the
  vertical axis is kept (armature-local: game is Y-up, so index 1 = vertical).
- Ground/center measured on the first frame of `idle`: body-mesh min z -> 0,
  origin XZ under the waist bone.
"""
import bpy, json, os, sys, re, math, addon_utils
from mathutils import Vector, Matrix

MODULES = r"C:\Users\steve\AppData\Roaming\Blender Foundation\Blender\5.0\scripts\modules"
if MODULES not in sys.path:
    sys.path.insert(0, MODULES)
addon_utils.enable('PokemonSwitchImporter')

argv = sys.argv[sys.argv.index("--") + 1:]
jobs = json.load(open(argv[0]))
only = set(a.lower() for a in argv[1:]) if len(argv) > 1 else None
results = []

EFF_RE = re.compile(r'fire|smoke|eff|effect|fireball|projection', re.I)
PROP_RE = re.compile(r'vine|tuta|whip|arrow|jet', re.I)

def is_eff_mesh(name):
    base = name.lower()
    return bool(EFF_RE.search(base)) and not re.search(r'eye|body|head|vine|leaf|wing|tail', base)

def is_prop_mesh(o, job=None):
    if PROP_RE.search(o.name) or PROP_RE.search(o.data.name):
        return True
    for p in (job or {}).get("props", []):
        if re.search(p, o.name, re.I) or re.search(p, o.data.name, re.I):
            return True
    return False

def eval_bbox(job=None, body_only=True):
    dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3); found = False
    for o in bpy.data.objects:
        if o.type != 'MESH':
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

def armature():
    return next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)

def root():
    """Top-level parent holding the whole model (the importer's rotated empty)."""
    arm = armature()
    o = arm
    while o.parent is not None:
        o = o.parent
    return o

def fcurves_of(act):
    try:
        return act.fcurves
    except AttributeError:
        for layer in act.layers:
            for strip in layer.strips:
                for cb in strip.channelbags:
                    return cb.fcurves
    return []

def import_clips(dirpath, clips, arm):
    """Import each tranm -> rename action to the contract name -> NLA it."""
    made = []
    for name, fn in clips.items():
        before = set(bpy.data.actions)
        bpy.ops.import_scene.gfbanm(filepath=os.path.join(dirpath, fn))
        new = [a for a in bpy.data.actions if a not in before]
        if not new:
            print("  ! no action from", fn); continue
        act = new[0]
        act.name = name
        act.use_fake_user = True
        strip_origin_xz(act)
        tr = arm.animation_data.nla_tracks.new()
        tr.name = name
        tr.strips.new(name, 0, act)
        made.append(name)
    if arm.animation_data:
        arm.animation_data.action = None
    return made

def strip_origin_xz(act):
    """Flatten origin's horizontal (armature-local X,Z) channels to frame 1."""
    for fc in fcurves_of(act):
        if fc.data_path == 'pose.bones["origin"].location' and fc.array_index in (0, 2):
            if len(fc.keyframe_points):
                v0 = fc.keyframe_points[0].co[1]
                for k in fc.keyframe_points:
                    k.co[1] = v0
                    k.interpolation = 'LINEAR'
                fc.update()

def waist_xz(arm):
    bones = arm.data.bones
    for pat in ('waist', 'hips'):
        for b in bones:
            if pat in b.name.lower():
                w = arm.matrix_world @ b.head_local
                return w.x, w.y
    return 0.0, 0.0

def saddle_bone(arm):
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

def add_marker(name, bone_name, world_pos):
    arm = armature()
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.parent = arm
    e.parent_type = 'BONE'
    e.parent_bone = bone_name
    e.matrix_world = Matrix.Translation(Vector(world_pos))
    return e

def export(dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB',
                              export_yup=True, export_apply=True,
                              export_texcoords=True, export_normals=True,
                              export_materials='EXPORT', export_animations=True,
                              export_animation_mode='ACTIONS',
                              export_rest_position_armature=True,
                              export_def_bones=False, export_extras=True)

def run(job):
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    bpy.ops.import_scene.trmdl(filepath=os.path.join(job["dir"], job["model"]))
    for o in [o for o in bpy.data.objects
              if o.type == 'MESH' and re.search(r'_lod\d+(_mesh)?$', o.name, re.I)]:
        bpy.data.objects.remove(o)
    arm = armature()
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)

    made = import_clips(job["dir"], job.get("clips", {}), arm)
    print("clips:", made)

    # SV models import facing +Y; contract wants -Y (glTF +Z) -> yaw 180 on root
    r = root()
    r.rotation_euler.rotate_axis('Z', math.pi)
    bpy.context.view_layer.update()

    # rest-pose body height -> root scale (never applied to the armature)
    arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    lo, hi = eval_bbox(job)
    model_h = hi.z - lo.z
    if job.get("height") and model_h > 1e-9:
        r.scale = (r.scale.x * job["height"] / model_h,) * 3
        bpy.context.view_layer.update()

    # ground + center on frame 1 of idle
    idle = bpy.data.actions.get("idle") or (bpy.data.actions[0] if bpy.data.actions else None)
    if idle is not None:
        arm.animation_data.action = idle
        bpy.context.scene.frame_set(1)
        bpy.context.view_layer.update()
    lo, hi = eval_bbox(job)
    cx, cy = waist_xz(arm)
    r.location.x -= cx; r.location.y -= cy; r.location.z -= lo.z
    bpy.context.view_layer.update()

    # bake rotation+location into verts/bone rests (validators read raw vertex
    # bounds, and facing must live in the data) — SCALE stays on the root node:
    # clips key bone translations in game units
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=False)

    props = [o for o in bpy.data.objects if o.type == 'MESH' and is_prop_mesh(o, job)]
    if props:
        bpy.context.scene["props"] = sorted({o.name for o in props} | {o.data.name for o in props})
    if job.get("saddle"):
        b = saddle_bone(arm)
        if b:
            pos = arm.matrix_world @ arm.data.bones[b].head_local
            # project up from the bone head to the back surface (contract: marker
            # sits ON the body, not inside the torso)
            dg = bpy.context.evaluated_depsgraph_get()
            rc = bpy.context.scene.ray_cast(dg, Vector((pos.x, pos.y, hi.z + 1.0)), Vector((0, 0, -1)))
            if rc[0]:
                pos = Vector((pos.x, pos.y, rc[1].z))
            # scenes[0].extras.markers (glTF axes: Blender xyz -> x,z,-y)
            bpy.context.scene["markers"] = {"saddle": {"bone": b, "position": [pos.x, pos.z, -pos.y]}}
            add_marker("saddle", b, pos)
    export(job["dst"])
    lo, hi = eval_bbox()
    return {"dst": job["dst"], "clips": made,
            "dims": [round(hi.x - lo.x, 3), round(hi.z - lo.z, 3), round(hi.y - lo.y, 3)]}

for job in jobs:
    if only and job["name"].lower() not in only:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('PokemonSwitchImporter')
    try:
        res = run(job)
        print("OK", job["name"], res["dims"], "clips:", len(res["clips"]))
        results.append(res)
    except Exception as e:
        print("FAIL", job["name"], e)
        results.append({"dst": job["dst"], "error": str(e)})

json.dump(results, open(os.path.join(os.path.dirname(argv[0]), "gameclips_report.json"), "w"), indent=1)
print("DONE")
