"""Runs Blender for real in the background, with a temporary revision folder. Takes a few seconds."""
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest

TOOLS = Path(__file__).resolve().parent
SCRIPT = '''
import json, sys
sys.path.insert(0, TOOLS)
import blender_kit as kit, bpy
o = kit.options('out', height=20.0); kit.empty(); d = kit.build_dir(o.out, o.draft)
g = kit.Grid((-14, -14, -2), (14, 14, 24), kit.voxel(.4, o.draft)); F = g.new()
g.ellipsoid(F, (0, 0, 10), (10, 10, 10)); B = g.new(); g.limb(B, [(6, 0, 6), (9, 0, 12), (8, 0, 18)], 2, 1.5)
F = kit.smin(F, B, 2); g.cut_below(F, 1); g.cut_bore(F, 3, 5)
part = g.mesh('part', F); r = kit.export_part(part, d / 'part.stl')
G = g.from_mesh(part); again = kit.report(g.mesh('again', G))
two = g.new(); g.ellipsoid(two, (-8, 0, 10), (3, 3, 3)); g.ellipsoid(two, (8, 0, 10), (3, 3, 3)); two = g.mesh('two', two); bad = []
try: kit.export_part(two, d / 'two.stl')
except ValueError as e: bad.append(str(e))
bpy.ops.mesh.primitive_plane_add()
try: kit.export_part(bpy.context.active_object, d / 'plane.stl')
except ValueError as e: bad.append(str(e))
(d / 'r.json').write_text(json.dumps(dict(r=r, again=again, two=kit.report(two)['pieces'], bad=bad, height=o.height)))
'''


@unittest.skipUnless(shutil.which('blender'), 'Blender is not installed')
class KitTest(unittest.TestCase):
    def test_sculpt_draft_and_export(self):
        with TemporaryDirectory() as temp:
            script = Path(temp) / 's.py'
            script.write_text(SCRIPT.replace('TOOLS', repr(str(TOOLS)), 1))
            runs = [subprocess.Popen(['blender', '-b', '--factory-startup', '--python-exit-code', '1', '--python', script, '--', temp, *extra],
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) for extra in ([], ['--draft', '--height', '30'])]
            for run in runs:
                log = run.communicate()[0]
                self.assertEqual(run.returncode, 0, log[-1500:])
            full, draft = (json.loads((Path(temp) / p / 'r.json').read_text()) for p in ('', 'draft'))
        self.assertEqual((full['height'], draft['height']), (20, 30))
        self.assertEqual((full['r']['pieces'], full['r']['open_edges'], full['two']), (1, 0, 2))
        self.assertEqual(len(full['bad']), 2)
        self.assertGreater(full['r']['triangles'], 3 * draft['r']['triangles'])
        for a, b in zip(full['r']['size'], draft['r']['size']):
            self.assertAlmostEqual(a, b, delta=0.4)
        self.assertAlmostEqual(full['again']['volume_mm3'] / full['r']['volume_mm3'], 1, delta=0.01)


if __name__ == '__main__':
    unittest.main()
