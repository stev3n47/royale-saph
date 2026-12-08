import json, os, glob
RAW = 'raw-assets/extracted'
mons = sorted(os.path.basename(j['dst'])[:-4]
              for j in json.load(open('tools/jobs.json'))
              if 'pokemon' in j['dst'].replace(chr(92), '/'))
print(len(mons), 'mons')
from collections import Counter
kinds = Counter()
for m in mons:
    fs = glob.glob(f'{RAW}/{m}/**/*', recursive=True)
    fbx = [f for f in fs if f.lower().endswith('.fbx') and 'anim' not in os.path.basename(f).lower()]
    dae = [f for f in fs if f.lower().endswith('.dae') and 'lod' not in os.path.basename(f).lower()]
    obj = [f for f in fs if f.lower().endswith('.obj') and 'lod' not in os.path.basename(f).lower()]
    k = ('fbx' if fbx else '') + ('+dae' if dae else '') + ('+obj' if obj else '')
    kinds[k or 'NONE'] += 1
    names = [os.path.basename(f) for f in (fbx or dae or obj)][:4]
    if not fbx and not dae:
        print('NO RIG SRC:', m, names)
    elif len(fbx) + len(dae) > 1:
        print('multi:', m, f'fbx={len(fbx)} dae={len(dae)}', names)
print(kinds)
