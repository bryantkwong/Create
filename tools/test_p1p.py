import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import p1p


class P1PTest(unittest.TestCase):
    def test_volume(self):
        p1p.check_box(20, 10, 251, 251, 250)
        p1p.check_box(5, 30, 200, 250, 100)
        for bounds in [(17, 27, 80, 80, 4), (30, 30, 257, 99, 10),
                       (30, 30, 50, 90, 251), (-1, 40, 60, 60, 50)]:
            with self.assertRaises(ValueError):
                p1p.check_box(*bounds)

    def test_round_guard(self):
        # A 246 mm disk clears the corner. The same square does not.
        p1p.check_box(5, 5, 251, 251, 38.4, 123)
        with self.assertRaises(ValueError):
            p1p.check_box(5, 5, 251, 251, 38.4)
        with self.assertRaises(ValueError):
            p1p.check_box(3, 3, 43, 43, 10, 20)
        with self.assertRaises(ValueError):
            p1p.check_box(5, 5, 251, 251, 38.4, 110)

    @unittest.skipUnless(p1p.PROFILES.is_dir(), 'Requires Bambu Studio on macOS')
    def test_presets(self):
        with TemporaryDirectory() as directory:
            for mode, (_, walls, fill, pattern, top, bottom) in p1p.MODES.items():
                machine, process, material = p1p.settings(Path(directory), mode, 'Generic PLA')
                self.assertEqual(machine['printable_height'], '250')
                self.assertEqual(machine['nozzle_diameter'], ['0.4'])
                self.assertIn('P1P', machine['machine_start_gcode'])
                self.assertTrue(machine['machine_end_gcode'])
                self.assertIn(machine['name'], material['compatible_printers'])
                self.assertEqual(int(process['wall_loops']), walls)
                self.assertEqual(process['sparse_infill_density'], fill)
                self.assertEqual(process['sparse_infill_pattern'], pattern)
                self.assertEqual(int(process['top_shell_layers']), top)
                self.assertEqual(int(process['bottom_shell_layers']), bottom)


if __name__ == '__main__':
    unittest.main()
