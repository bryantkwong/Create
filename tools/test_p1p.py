import json
import unittest
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

import p1p


class P1PTest(unittest.TestCase):
    def test_modes(self):
        self.assertEqual(list(p1p.MODES), ['balanced', 'strong', 'fast'])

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

    @unittest.skipUnless(p1p.PROFILES.is_dir(), 'Requires Bambu Studio on macOS')
    def test_changes_listed(self):
        """Studio resets process settings the 3MF does not name."""
        with TemporaryDirectory() as directory:
            process = p1p.settings(Path(directory), 'balanced', 'Generic PLA', supports=True)[1]
            process['outer_wall_speed'] = ['120']
            file = Path(directory) / 'part.3mf'
            with zipfile.ZipFile(file, 'w') as z:
                z.writestr('Metadata/project_settings.config', json.dumps({**process, 'filament_settings_id': ['x']}))
                z.writestr('Metadata/plate_1.gcode', 'G1 X1')
            p1p.list_changes(file, p1p.changed_keys(process))
            with zipfile.ZipFile(file) as z:
                config = json.loads(z.read('Metadata/project_settings.config'))
                self.assertEqual(z.read('Metadata/plate_1.gcode'), b'G1 X1')
            listed, *rest = config['different_settings_to_system']
            self.assertLessEqual({'enable_support', 'wall_loops', 'sparse_infill_pattern'}, set(listed.split(';')))
            self.assertEqual(rest, ['', ''])
            p1p.list_changes(file, [], filament_keys=[['slow_down_layer_time']])
            with zipfile.ZipFile(file) as z:
                config2 = json.loads(z.read('Metadata/project_settings.config'))
            self.assertEqual(config2['different_settings_to_system'], ['', 'slow_down_layer_time', ''])
            self.assertEqual(len(config['outer_wall_speed']), len(p1p.profile('process', process['print_settings_id'])['outer_wall_speed']))

    def test_outputs_share_one_folder(self):
        cad = Path('/r/projects/pikmin/vase/revisions/v002/work/cad')
        lid, clip = p1p.outputs(cad / 'lid.sc'), p1p.outputs(cad / 'clip.sc')
        multi = p1p.plate_outputs(cad / 'all-parts.json')
        self.assertEqual(lid['projects'], Path('/r/projects/pikmin/vase/revisions/v002/exports/print-files'))
        self.assertEqual(lid['projects'], clip['projects'])
        self.assertEqual(multi['file'], Path('/r/projects/pikmin/vase/revisions/v002/exports/print-files/vase-all-parts-v002.3mf'))
        self.assertEqual(multi['report'], Path('/r/projects/pikmin/vase/revisions/v002/review/vase-all-parts-v002-p1p.md'))
        self.assertNotIn(lid['projects'], (lid['mesh'].parent, lid['report'].parent, lid['preview'].parent))

    @unittest.skipUnless(p1p.PROFILES.is_dir(), 'Requires Bambu Studio on macOS')
    def test_plate_diff_captures_per_plate_settings(self):
        with TemporaryDirectory() as directory:
            d = Path(directory)
            (d / 'b').mkdir()
            (d / 's').mkdir()
            (d / 'f').mkdir()
            base = p1p.settings(d / 'b', 'balanced', 'Generic PLA', supports=False, brim=False)[1]
            strong_brim = p1p.settings(d / 's', 'strong', 'Generic PLA', supports=False, brim=True)[1]
            fast_sup = p1p.settings(d / 'f', 'fast', 'Generic PLA', supports=True, brim=True)[1]

            ds = p1p.plate_diff(base, strong_brim)
            self.assertEqual(ds['wall_loops'], '6')
            self.assertEqual(ds['sparse_infill_density'], '25%')
            self.assertEqual(ds['top_shell_layers'], '6')
            self.assertEqual(ds['bottom_shell_layers'], '5')
            self.assertEqual(ds['brim_type'], 'outer_only')
            self.assertNotIn('print_settings_id', ds)

            df = p1p.plate_diff(base, fast_sup)
            self.assertEqual(df['layer_height'], '0.28')
            self.assertEqual(df['wall_loops'], '2')
            self.assertEqual(df['sparse_infill_pattern'], 'grid')
            self.assertEqual(df['enable_support'], '1')
            self.assertEqual(df['brim_type'], 'outer_only')


if __name__ == '__main__':
    unittest.main()
