"""Runs SolidCraft for real in a temporary revision folder. Takes a few seconds."""
import math
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
import unittest

import solid


def box_stl(path, x, y, z, open_top=False):
    c = [(i & 1 and x, i >> 1 & 1 and y, i >> 2 & 1 and z) for i in range(8)]
    quads = [(0, 2, 3, 1), (0, 1, 5, 4), (1, 3, 7, 5), (3, 2, 6, 7), (2, 0, 4, 6)] + ([] if open_top else [(4, 5, 7, 6)])
    tris = [t for a, b, d, e in quads for t in ((a, b, d), (a, d, e))]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b' ' * 80 + struct.pack('<I', len(tris)) + b''.join(struct.pack('<12fH', 0, 0, 0, *c[a], *c[b], *c[d], 0) for a, b, d in tris))
    return path


@unittest.skipUnless(Path(solid.CLI).exists(), 'SolidCraft is not installed')
class SolidTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.rev = Path(temp.name).resolve() / 'product/project/revisions/v001'
        self.cad = self.rev / 'work/cad'
        self.cad.mkdir(parents=True)

    def plate(self, *overrides):
        p = solid.Params([('L', '40 mm'), ('W', 'L/2'), ('t', '5 mm'), ('r', '3 mm')], overrides)
        s = p.part()
        s.poly('Plate', 'XY', [('0', '0'), ('L', '0'), ('L', 'W'), ('0', 'W')])
        s.extrude('Plate', 't', 'new')
        s.circle('Hole', 'XY', ('L/2', 'W/2'), 'r')
        s.extrude('Hole', 't', 'cut')
        s.chamfer('Corner', [('L', 'W', 't/2')], 2)
        return s

    def test_part_follows_parameters(self):
        for overrides, length in (((), 40), (('L=60 mm',), 60)):
            got = self.plate(*overrides).save(self.cad / 'plate.sc')
            self.assertEqual(got['size'], [length, length / 2, 5])
            self.assertAlmostEqual(got['bodies'][0]['volume'], (length ** 2 / 2 - math.pi * 9 - 2) * 5, delta=0.5)
        self.assertTrue((self.cad / 'plate.build.json').exists())

    def test_bad_input_saves_nothing(self):
        with self.assertRaises(ValueError):
            solid.Params([('L', '40 mm')], ['X=3 mm'])
        s = self.plate()
        s.fillet('Too big', [('0', '0', 't/2')], 500)
        with self.assertRaises(RuntimeError):
            s.save(self.cad / 'bad.sc')
        self.assertEqual(list(self.cad.iterdir()), [])

    def test_wrap_and_check(self):
        sc, got = solid.wrap(box_stl(self.rev / 'work/3d/build/block.stl', 30, 20, 10))
        self.assertEqual((sc, got['size']), (self.cad / 'block.sc', [30, 20, 10]))
        solid.wrap(self.rev / 'work/3d/build/block.stl')                 # a wrapped mesh may be replaced
        got, problems, pics = solid.check(sc, size=[30, 20, 10])
        self.assertEqual(problems, [])
        self.assertTrue(all(p.parent == self.rev / 'review' and p.stat().st_size > 5000 for p in pics))
        self.assertEqual(len(solid.check(sc, size=[30, 20, 11])[1]), 1)
        with self.assertRaises(ValueError):
            solid.check(sc, 'y=50')

    def test_wrap_guards(self):
        self.plate().save(self.cad / 'plate.sc')
        with self.assertRaises(FileExistsError):
            solid.wrap(box_stl(self.rev / 'work/3d/build/plate.stl', 5, 5, 5))
        with self.assertRaises(ValueError):
            solid.wrap(box_stl(self.rev / 'work/3d/build/draft/part.stl', 5, 5, 5))

    def test_open_and_oversized(self):
        sc, _ = solid.wrap(box_stl(self.rev / 'work/3d/build/tray.stl', 300, 20, 10, open_top=True))
        self.assertEqual(len(solid.check(sc)[1]), 2)


if __name__ == '__main__':
    unittest.main()
