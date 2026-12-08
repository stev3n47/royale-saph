"""Build jobs.json: the curated list of source files -> staging GLBs."""
import json, os, re, glob, shutil, subprocess

RAW = r"C:\Users\steve\projects\royale-saph\raw-assets\extracted"
STG = r"C:\Users\steve\projects\royale-saph\staging"
jobs = []

def kebab(s):
    s = re.sub(r'_Color\d+$', '', s)
    s = re.sub(r'[_\s]+', '-', s)
    return re.sub(r'(?<=[a-z0-9])(?=[A-Z])', '-', s).lower()

def J(src, dst, height=None):
    if not os.path.isfile(src):
        print("MISSING:", src); return
    jobs.append({"src": src, "dst": dst, "height": height})

def first(d, exts):
    for e in exts:
        hits = glob.glob(f"{d}/**/*{e}", recursive=True)
        if hits: return hits[0]
    return None

# ---------- POKEMON (skinned rigs: fbx > dae > obj; canonical heights m) ----------
PKM = {"bulbasaur": 0.7, "charizard": 1.7, "squirtle": 0.5, "pikachu": 0.4,
       "eevee": 0.3, "gengar": 1.5, "lucario": 1.2, "snorlax": 2.1}
PKM.update(json.load(open(r"C:\Users\steve\projects\royale-saph\tools\heights.json")))
C2G = r"C:\Users\steve\AppData\Local\Temp\c2g\COLLADA2GLTF-bin.exe"

# Serpents authored standing on their tail: scale on longest axis, then lay along +Z.
SERPENT_ROT = {"dratini", "dragonair", "milotic", "rayquaza"}
# Other long-bodied species (fish already swimming horizontally, beldum's
# floating bullet body): scale on longest axis only.
LONG_AXIS = SERPENT_ROT | {"gyarados", "feebas", "magikarp", "beldum"}
# Material patches baked at export (see scripts/model-fixups.json history).
MATFIX = {
    "gastly": {"smoke": {"blend": True, "rgba": [0.24, 0.13, 0.34, 0.42]}},
    "magmar": {"fire_a_eff": {"blend": True}, "fire_eff": {"blend": True}},
}
# Rigs authored lying flat (caught by the render audit): rotate about X to stand.
ROT_X = {}  # beldum ships already-horizontal; no X-rotation needed
# Rigs authored facing -Z (caught by the render audit): yaw them to +Z.
ROT_Y = {"zoroark": 180, "decidueye": 180}
# Oddball orientations: generic [axis, deg] rotations in Blender axes.
ROT = {}
# Degenerate bind poses: adopt the authored pose as rest (verts baked to it).
POSE_AS_REST = set()  # SMD rig binds geodude as a rod along X; pose is correct
# Extra move-prop patterns per mon (beyond the global vine|tuta|whip|arrow|jet):
# mimikyu's "feelers" are flat shadow hands on the floor, torterra's "feeler" is
# a 1.29 m move vine in front of the face — both excluded from bounds + listed.
EXTRA_PROPS = {"mimikyu": [r"feeler"], "torterra": [r"feeler"]}
# Non-default variant picks (form/alt daes that must not be grabbed by the generic rules).
DAE_PREF = {"giratina": "pm0487_11_00", "mimikyu": "pm0819_11_00", "butterfree": "Butterfree"}
# Source dir overrides: mon -> raw-assets/extracted/<dir> (alt game rip).
SRC_DIR = {"tinkaton": "tinkaton-unite"}  # SV dae segfaults COLLADA2GLTF; UNITE Holiday Style fbx has rig+anims
# Rideable mounts: a "saddle" empty goes on the back/spine bone (rider's hips).
SADDLE = {"charizard", "dragonite", "togekiss", "articuno", "zapdos", "moltres",
          "lugia", "rayquaza", "pidgeot", "corviknight", "salamence", "altaria",
          "noivern", "talonflame"}
# Carriers: a "carry" empty at the talons (where a held trainer hangs).
CARRY = {"pidgeotto", "corviknight"}

def pick_rig_src(mon):
    """fbx (non-anim rig) > dae (via C2G) > obj (static fallback)."""
    d = f"{RAW}/{SRC_DIR.get(mon, mon)}"
    fs = glob.glob(f"{d}/**/*", recursive=True)
    low = lambda f: os.path.basename(f).lower()
    fbx = [f for f in fs if low(f).endswith('.fbx') and low(f) != 'anim.fbx']
    if fbx:
        fbx.sort(key=lambda f: ('anim' in low(f), len(f)))   # prefer plain model fbx
        return fbx[0]
    bad = lambda f: 'lod' in low(f) or 'rare' in low(f) or 'uvchannel' in low(f)
    dae = [f for f in fs if low(f).endswith('.dae') and not bad(f)]
    if mon in DAE_PREF:
        hit = [f for f in dae if os.path.splitext(os.path.basename(f))[0] == DAE_PREF[mon]]
        if hit: return hit[0]
    if dae:
        dae.sort(key=lambda f: ('_00_00' not in low(f) and '_10' not in low(f) and 'model' not in low(f), len(f)))
        return dae[0]
    obj = [f for f in fs if low(f).endswith('.obj') and 'lod' not in low(f)]
    return sorted(obj)[0] if obj else None

for mon, h in PKM.items():
    src = pick_rig_src(mon)
    if src and src.lower().endswith('.dae'):
        if '#' in src:  # '#' breaks C2G's URI path parsing — work in a clean dir
            tmp = f"{STG}/_dae_src/{mon}"
            if not os.path.isdir(tmp):
                shutil.copytree(os.path.dirname(src), tmp)
            src = os.path.join(tmp, os.path.basename(src))
        # route dae through COLLADA2GLTF (Blender 5 can't import collada)
        conv = f"{STG}/_dae/{mon}.glb"
        if not os.path.isfile(conv):
            os.makedirs(f"{STG}/_dae", exist_ok=True)
            r = subprocess.run([C2G, "-i", src, "-o", conv, "-b"]).returncode
            if r != 0 or not os.path.isfile(conv):
                print("C2G FAIL", mon); continue
        src = conv
    if src:
        job = {"src": src, "dst": f"{STG}/pokemon/{mon}.glb", "height": h}
        if not src.lower().endswith('.obj'):
            job["skinned"] = True
            if mon in LONG_AXIS: job["axis"] = "max"
            if mon in SERPENT_ROT: job["lay_flat"] = True
            if mon in ROT_X: job["rotate_x"] = ROT_X[mon]
            if mon in ROT_Y: job["rotate_y"] = ROT_Y[mon]
            if mon in ROT: job["rot"] = ROT[mon]
            if mon in POSE_AS_REST: job["pose_as_rest"] = True
            if mon in MATFIX: job["matfix"] = MATFIX[mon]
            if mon in SADDLE: job["saddle"] = True
            if mon in CARRY: job["carry"] = True
            if mon in EXTRA_PROPS: job["props"] = EXTRA_PROPS[mon]
        jobs.append(job)
    else: print("MISSING mon", mon)

# ---------- POKEBALLS (dae -> pre-converted glb in staging/_dae, 0.15m) ----------
BALLS = ["monsterball","greatball","ultraball","masterball","premierball","luxuryball","duskball","timerball"]
NAMES = {"monsterball":"poke-ball","greatball":"great-ball","ultraball":"ultra-ball",
         "masterball":"master-ball","premierball":"premier-ball","luxuryball":"luxury-ball",
         "duskball":"dusk-ball","timerball":"timer-ball"}
for b in BALLS:
    conv = f"{STG}/_dae/{b}.glb"             # pre-converted via COLLADA2GLTF
    if os.path.isfile(conv):
        J(conv, f"{STG}/pokeballs/{NAMES[b]}.glb", 0.15)
    else:
        print("MISSING ball glb", conv)

# ---------- TRAINERS (real Pokémon trainer models, skinned, ~1.7 m) ----------
# Sources: Smash Ultimate (Red+Leaf in one rip), Pokémon Masters EX (dae/fbx),
# Sketchfab (scene.gltf normalized exports). Masters Red kept as -masters.
TR_H = {"trainer-ash": 1.65, "trainer-hau": 1.65, "trainer-hex-maniac": 1.65,
        "trainer-leaf": 1.65, "trainer-brock": 1.75, "trainer-willow": 1.75,
        "trainer-morty": 1.72, "trainer-elesa": 1.72}
# Rigs authored lying flat (seen in the render audit): stand them up about X.
TR_ROT_X = {"trainer-brock": -90, "trainer-elesa": 90, "trainer-hex-maniac": 90,
            "trainer-hilda": 90, "trainer-red-masters": 90,
            "trainer-red": 90, "trainer-leaf": 90, "trainer-willow": 90}
TR_ROT = {}
# Degenerate rips excluded from the roster: morty's Masters rip binds the body
# ~1.7m behind the bones and his authored pose scatters (pose_as_rest explodes);
# skyla's .dae segfaults COLLADA2GLTF (same as tinkaton's).
TR_SKIP = {"trainer-morty", "trainer-skyla"}

def by_basename(d, base):
    hits = [f for f in glob.glob(f"{d}/**/*", recursive=True)
            if os.path.basename(f).lower() == base]
    return hits[0] if hits else None

def pick_trainer_src(d):
    fs = glob.glob(f"{d}/**/*", recursive=True)
    low = lambda f: os.path.basename(f).lower()
    fbx = [f for f in fs if low(f).endswith('.fbx') and not low(f).startswith('mball')]
    if fbx: return sorted(fbx)[0]
    dae = sorted(f for f in fs if low(f).endswith('.dae'))
    if dae: return dae[0]
    gltf = sorted(f for f in fs if low(f).endswith(('.gltf', '.glb')))
    return gltf[0] if gltf else None

TRAIN = {}  # job-name -> (extracted dir, explicit basename or None)
for d in sorted(os.listdir(RAW)):
    if not d.startswith('trainer-') or d in TR_SKIP:
        continue
    if d == 'trainer-smash':
        TRAIN['trainer-red'] = (d, 'ptrainer.fbx')
        TRAIN['trainer-leaf'] = (d, 'ptrainer_female.fbx')
    elif d == 'trainer-red':
        TRAIN['trainer-red-masters'] = (d, None)
    else:
        TRAIN[d] = (d, None)

for name, (d, explicit) in TRAIN.items():
    ddir = f"{RAW}/{d}"
    src = by_basename(ddir, explicit) if explicit else pick_trainer_src(ddir)
    if src and src.lower().endswith('.dae'):
        if '#' in src:  # '#' breaks C2G's URI path parsing — work in a clean dir
            tmp = f"{STG}/_dae_src/{name}"
            if not os.path.isdir(tmp):
                shutil.copytree(os.path.dirname(src), tmp)
            src = os.path.join(tmp, os.path.basename(src))
        conv = f"{STG}/_dae/{name}.glb"
        if not os.path.isfile(conv):
            os.makedirs(f"{STG}/_dae", exist_ok=True)
            r = subprocess.run([C2G, "-i", src, "-o", conv, "-b"]).returncode
            if r != 0 or not os.path.isfile(conv):
                print("C2G FAIL", name); continue
        src = conv
    if src:
        job = {"src": src, "dst": f"{STG}/trainers/{name}.glb",
               "height": TR_H.get(name, 1.7), "skinned": True}
        if name in TR_ROT_X: job["rotate_x"] = TR_ROT_X[name]
        if name in TR_ROT: job["rot"] = TR_ROT[name]
        jobs.append(job)
    else:
        print("MISSING trainer", name)

# ---------- WORLD PROPS ----------
W = f"{STG}/world"

# KayKit Forest (gltf) — natural scale (already 3.5-5.3m trees)
FOREST = f"{RAW}/kaylousberg/KayKit_Forest_Nature_Pack_1.0_FREE/Assets/gltf"
for stem in ["Tree_1_A_Color1","Tree_2_A_Color1","Tree_3_A_Color1","Tree_4_A_Color1","Tree_Bare_1_A_Color1",
             "Bush_1_A_Color1","Bush_2_A_Color1","Bush_3_A_Color1","Bush_4_A_Color1",
             "Grass_1_A_Color1","Grass_2_A_Color1",
             "Rock_1_A_Color1","Rock_2_A_Color1","Rock_3_A_Color1"]:
    J(f"{FOREST}/{stem}.gltf", f"{W}/{kebab(stem)}.glb")

# Quaternius megakit (gltf) — rescale oversized trees into the 4-8m band
Q = f"{RAW}/quaternius/glTF"
QTREES = {"Pine_1": 6.5, "Pine_2": 7.0, "TwistedTree_1": 7.5, "DeadTree_1": 6.0, "CommonTree_1": 6.5}
for stem, h in QTREES.items():
    J(f"{Q}/{stem}.gltf", f"{W}/{kebab(stem)}.glb", h)
for stem in ["Mushroom_Common","Mushroom_Laetiporus","Fern_1","Flower_3_Group","Clover_1",
             "Rock_Medium_1","Pebble_Round_1"]:
    J(f"{Q}/{stem}.gltf", f"{W}/{kebab(stem)}.glb")

# KayKit ResourceBits (gltf) — pickups
RB = f"{RAW}/kaylousberg/KayKit_ResourceBits_1.0_FREE/Assets/gltf"
for stem in ["Gold_Nugget_Large","Gold_Nuggets","Gold_Bar","Iron_Nuggets","Copper_Nuggets","Wood_Log_Stack"]:
    J(f"{RB}/{stem}.gltf", f"{W}/{kebab(stem)}.glb")

print(len(jobs), "blender jobs")
json.dump(jobs, open(r"C:\Users\steve\projects\royale-saph\tools\jobs.json", "w"), indent=1)
