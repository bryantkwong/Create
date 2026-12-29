# Shared tools

Use these in new build and render scripts instead of copying code from another project. Existing revisions keep their own scripts.

| File | Use |
|---|---|
| `studio.py` | New projects, revisions and cleanup |
| `solid.py` | Check any part, turn a Blender STL into `.sc`, and build parametric SolidCraft parts |
| `blender_kit.py` | Blender scripts: drafts, sculpting, STL export, studio look and renders |
| `p1p.py` | Slice `.sc` parts into Bambu Studio projects |
| `web_models.py` | 360° view for the viewer |
| `viewer_notes.py` | List and close the notes pinned on models in the viewer |
| `stress.mjs` | Run the viewer's stress test on a saved setup, with `node` |

Finished revisions still import `solid.py` and `blender_kit.py`. Add functions to them freely, but do not change what the existing ones build or how they look. Run `python3 tools/test_solid.py` and `python3 tools/test_blender_kit.py` after any change.

## Check a part

```sh
python3 tools/solid.py check <revision>/work/cad/part.sc --size 40,25,10
python3 tools/solid.py check <revision>/work/cad/part.sc --section x=12
```

It prints the size and volume, and saves an overall view and a cutaway in `review/`. Open both pictures. It stops with a problem if a body is open, the part is too big for the P1P, or the size is not what you expected.

## Parametric part in SolidCraft

Save as `work/cad/build_part.py`. Run it with `python3 build_part.py`, or change a size with `python3 build_part.py "L=60 mm"`.

```python
"""Plate with a screw hole. Print axes: flat on the plate, Z up."""
import sys
from pathlib import Path
CAD = Path(__file__).resolve().parent
sys.path.insert(0, str(CAD.parents[6] / 'tools'))
import solid

p = solid.Params([
    ('L', '40 mm'),        # length (user)
    ('W', '25 mm'), ('t', '5 mm'),
    ('screw', '4.4 mm'),   # M4 with clearance
], sys.argv[1:])
s = p.part()
s.poly('Plate', 'XY', [('0', '0'), ('L', '0'), ('L', 'W'), ('0', 'W')])
s.extrude('Plate', 't', 'new')
s.circle('Hole', 'XY', ('L/2', 'W/2'), 'screw/2')
s.extrude('Hole', 't', 'cut')
s.fillet('Corners', [(x, y, 't/2') for x in ('0', 'L') for y in ('0', 'W')], 3)
s.save(CAD / 'plate.sc')
```

`s.do('any.command', ...)` runs any other SolidCraft command. Nothing is saved if a feature fails, a sketch is not fully fixed, or a body is open.

## Sculpted part in Blender

Save as `work/3d/build.py`. One Blender unit is 1 mm.

```python
"""Small vase. blender -b --factory-startup --python-exit-code 1 --python build.py -- [--draft]"""
import sys
from pathlib import Path
REV = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REV.parents[4] / 'tools'))
import blender_kit as kit, bpy

BORE, FLOOR, HEIGHT = 8.0, 6.0, 60.0           # tube radius, floor height, total height
opt = kit.options()
out = kit.build_dir(REV / 'work/3d/build', opt.draft)
kit.empty()
g = kit.Grid((-26, -26, -2), (26, 26, HEIGHT + 2), kit.voxel(0.25, opt.draft))
body = g.new(); g.ellipsoid(body, (0, 0, 20), (22, 22, 24))
neck = g.new(); g.cone(neck, (0, 0, 20), (0, 0, HEIGHT), 12, 11)
F = kit.smin(body, neck, 4)                    # blend width in mm, 4 at most
g.cut_below(F, 0)                              # flat base on the plate
F = kit.smax(F, g.box((-99,) * 3, (99, 99, 99))[1][..., 2] - HEIGHT, 1)   # flat rim
g.cut_bore(F, BORE, FLOOR)
kit.export_part(g.mesh('vase', F), out / 'vase.stl')
bpy.ops.wm.save_as_mainfile(filepath=str(out / 'vase.blend'))
```

Look at drafts first. They are written to `work/3d/build/draft/`, and `wrap` refuses them. When the shape is right, build without `--draft`, then:

```sh
python3 tools/solid.py wrap <revision>/work/3d/build/vase.stl
python3 tools/solid.py check <revision>/work/cad/vase.sc
python3 tools/p1p.py <revision>/work/cad/vase.sc
```

`g.from_mesh(object)` turns a supplied sculpt into a field, so it can be blended and cut the same way.

## Studio render and 360° view

Save as `work/3d/studio_render.py`. The studio is in metres, and parts stay in mm under `assembly()`.

```python
"""blender -b --factory-startup --python-exit-code 1 --python studio_render.py -- [--draft]"""
import sys
from pathlib import Path
REV = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REV.parents[4] / 'tools'))
import blender_kit as kit

opt = kit.options(samples=64)
kit.empty()
kit.studio()                                   # scale=2 for an object about 26 cm tall
root = kit.assembly('vase', yaw=-7)
kit.load_stl(REV / 'work/3d/build/vase.stl', 'Vase', kit.pla('PLA blue', 'blue'), root, smooth=True)
kit.render_setup(1200, 900, opt.samples, draft=opt.draft)
kit.camera((0.08, -0.60, 0.20), (0, 0, 0.045), lens=70, fstop=8)
if not opt.draft:
    kit.save_scene(REV, 'vase')                # tools/web_models.py turns this into the 360° view
kit.shoot(REV / ('review/draft.png' if opt.draft else f'exports/renders/vase-{REV.name}.png'))
```

Run one render or 360° export at a time. Two at once on the GPU can come out black.
