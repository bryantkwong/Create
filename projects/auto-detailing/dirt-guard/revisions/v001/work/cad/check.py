"""Verify closed output mesh and count through-openings from a section at Z=2."""
from collections import Counter,defaultdict
from pathlib import Path
import struct,math

mesh=next(Path(__file__).resolve().parents[2].glob('exports/guard*/*.stl'))
data=mesh.read_bytes()
edges=Counter()
adj=defaultdict(set)
for t in struct.iter_unpack('<12x9f2x',data[84:]):
    tri=[t[i:i+3] for i in (0,3,6)]
    pts=[]
    for a,b in zip(tri,tri[1:]+tri[:1]):
        edges[a,b]+=1
        if min(a[2],b[2])<2<max(a[2],b[2]):
            pts.append(tuple(round(a[j]+(b[j]-a[j])*(2-a[2])/(b[2]-a[2]),6) for j in [0,1]))
    if pts:
        a,b=pts
        adj[a].add(b)
        adj[b].add(a)
assert all(n==1 and edges[b,a]==1 for (a,b),n in edges.items())
assert all(len(v)==2 for v in adj.values())
loops=[]
while adj:
    p=next(iter(adj))
    start=p
    path=[]
    while p in adj:
        path.append(p)
        q=adj.pop(p)
        p=next((x for x in q if x in adj),start)
    loops.append(path)
assert len(loops)==266, len(loops)
spans=sorted((min(map(lambda p:math.hypot(*p),l)),max(map(lambda p:math.hypot(*p),l))) for l in loops)
print('Manifold mesh. Drain cells:',len(loops)-2,'lift radius:',spans[0],'outside radius:',spans[-1])
