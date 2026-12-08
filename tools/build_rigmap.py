"""Generate public/assets/rig-map.json: per-mount bone chains in the
contract order {root, spine[], neck[], head, jaw, wingL[], wingR[], tail[],
legL[], legR[]} using exact exported joint names, each chain root->tip.
Only skeleton groups that exist are emitted."""
import json, re, struct, os

STG = r"C:\Users\steve\projects\royale-saph\staging\pokemon"
OUT = r"C:\Users\steve\projects\royale-saph\public\assets\rig-map.json"

def read_glb(path):
    d = open(path, 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    return json.loads(d[20:20+jl])

def map_species(g):
    nodes = g['nodes']
    parent = {}              # index -> index
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i
    depth_cache = {}
    def depth(i):
        if i in depth_cache: return depth_cache[i]
        seen = set(); d = 0; j = i
        while j in parent and j not in seen:
            seen.add(j); j = parent[j]; d += 1
        depth_cache[i] = d
        return d
    # unique node names -> their index (first occurrence wins)
    idx = {}
    for i, n in enumerate(nodes):
        idx.setdefault(n.get('name', f'#{i}'), i)
    names = list(idx.keys())

    def pick(pat):
        hits = [nm for nm in names if re.search(pat, nm, re.I) and '_sub' not in nm.lower()]
        return sorted(hits, key=lambda nm: depth(idx[nm]))
    def one(pat):
        c = pick(pat)
        return c[0] if c else None

    out = {}
    root = next((nm for nm in names if nm.lower() in ('waist', 'hips', 'pelvis')),
                next((nm for nm in names if nm.lower() in ('origin', 'root')), None))
    if root: out['root'] = root
    out['spine'] = pick(r'spine')
    out['neck'] = pick(r'neck')
    head = next((nm for nm in names if nm.lower() == 'head'), one(r'(^|_)head$'))
    if head: out['head'] = head
    jaw = next((nm for nm in names if nm.lower() == 'jaw'),
               one(r'jaw(?!_?sub)|(^|_)jaw$'))
    if jaw: out['jaw'] = jaw
    for key, pat in (('wingL', r'left.*wing|(^|_)l_wing|wing.*(_l|_l_)|l_upperarm|l_forearm|l_hand'),
                      ('wingR', r'right.*wing|(^|_)r_wing|wing.*(_r|_r_)|r_upperarm|r_forearm|r_hand')):
        c = pick(pat)
        if c: out[key] = c
    out['tail'] = pick(r'tail')
    for key, pat in (('legL', r'left.*(leg|foot|toe|crotch|thigh|knee|calf)|(^|_)l_leg|l_thigh|l_calf'),
                      ('legR', r'right.*(leg|foot|toe|crotch|thigh|knee|calf)|(^|_)r_leg|r_thigh|r_calf')):
        c = pick(pat)
        if c: out[key] = c
    return {k: v for k, v in out.items() if v}

jobs = json.load(open(r"C:\Users\steve\projects\royale-saph\tools\jobs.json"))
mons = sorted({os.path.basename(j['dst']).replace('.glb', '')
               for j in jobs if j.get('saddle') or j.get('carry')})
res = {}
for m in mons:
    p = f"{STG}/{m}.glb"
    if not os.path.isfile(p):
        print('MISSING', m); continue
    res[m] = map_species(read_glb(p))
    print(m, {k: (v if isinstance(v, str) else len(v)) for k, v in res[m].items()})
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(res, open(OUT, 'w'), indent=1)
print('->', OUT)
