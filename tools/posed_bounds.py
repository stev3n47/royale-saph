"""Posed (skinned) bounds of a GLB: joints' world transforms x IBM x verts.
Usage: python tools/posed_bounds.py <glb> [glb2 ...]
"""
import json, struct, sys
import numpy as np

def acc(g, b, bin_off, a):
    comp = {5126: ('f', 4), 5123: ('H', 2), 5125: ('I', 4), 5121: ('B', 1), 5122: ('h', 2)}
    ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    bv = g['bufferViews'][a['bufferView']]
    off = bin_off + bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    dt, n = comp[a['componentType']]
    return np.frombuffer(b, dtype=dt, count=a['count'] * ncomp, offset=off).reshape(a['count'], ncomp)

def nmat(n):
    if 'matrix' in n:
        return np.array(n['matrix']).reshape(4, 4).T
    t = n.get('translation', [0, 0, 0]); q = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    x, y, z, w = q
    R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                  [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                  [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    M = np.eye(4); M[:3, :3] = R @ np.diag(s); M[:3, 3] = t
    return M

def posed_bounds(path):
    b = open(path, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    g = json.loads(b[20:20+jl])
    bin_off = 20 + jl + 8
    world = {}
    def walk(i, p):
        world[i] = p @ nmat(g['nodes'][i])
        for c in g['nodes'][i].get('children', []):
            walk(c, world[i])
    for r in g['scenes'][g.get('scene', 0)]['nodes']:
        walk(r, np.eye(4))
    out_rows = []
    for i, n in enumerate(g['nodes']):
        if 'mesh' not in n:
            continue
        me = g['meshes'][n['mesh']]
        skinned = 'skin' in n
        jm = None
        if skinned:
            skin = g['skins'][n['skin']]
            ibms = acc(g, b, bin_off, g['accessors'][skin['inverseBindMatrices']]).reshape(-1, 4, 4)
            jm = np.array([world[j] @ ibm.T for j, ibm in zip(skin['joints'], ibms)])
        for p in me['primitives']:
            pos = acc(g, b, bin_off, g['accessors'][p['attributes']['POSITION']]).astype(float)
            ph = np.c_[pos, np.ones(len(pos))]
            if skinned and 'JOINTS_0' in p['attributes']:
                ji = acc(g, b, bin_off, g['accessors'][p['attributes']['JOINTS_0']]).astype(int)
                we = acc(g, b, bin_off, g['accessors'][p['attributes']['WEIGHTS_0']]).astype(float)
                we = we / we.sum(1, keepdims=True).clip(1e-9)
                v = np.zeros((len(pos), 4))
                for k in range(4):
                    v += we[:, k:k+1] * np.einsum('nij,nj->ni', np.array(jm)[ji[:, k]], ph)
                pts = v[:, :3]
            else:
                pts = (ph @ world[i].T)[:, :3]
            lo, hi = pts.min(0), pts.max(0)
            out_rows.append((me.get('name'), lo, hi))
    return g, out_rows

for path in sys.argv[1:]:
    g, rows = posed_bounds(path)
    print('=' * 8, path.split('/')[-1])
    lo = np.min([r[1] for r in rows], 0); hi = np.max([r[2] for r in rows], 0)
    for name, l, h in rows:
        print(f'  {name[:44]:46} size {(h-l).round(3)}  y[{l[1]:.2f},{h[1]:.2f}] z[{l[2]:.2f},{h[2]:.2f}]')
    print('  TOTAL size', (hi - lo).round(3), 'ymin', round(lo[1], 3))
