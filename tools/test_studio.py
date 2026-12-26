import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import studio


class RevisionTest(unittest.TestCase):
    def test_branch_and_preserve(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(studio.ROOT / "templates", root / "templates")
            with patch.object(studio, "ROOT", root):
                first = studio.create("new", "demo", "launch")
                brief = first.parents[1] / "brief.md"
                self.assertIn("demo / launch", brief.read_text())
                self.assertIn("Requirements and checks", brief.read_text())
                brief.write_text("R1 Preserve the original crop")
                file = Path("work/3d/scene.blend")
                (first / file).write_text("one")
                (first / "exports/preview.png").touch()
                (first / "work/3d/cache").mkdir()
                second = studio.create("revise", "demo", "launch")
                self.assertEqual((second / file).read_text(), "one")
                (second / file).write_text("two")
                self.assertFalse((second / "exports/preview.png").exists())
                self.assertFalse((second / "work/3d/cache").exists())
                third = studio.create("revise", "demo", "launch", "v001")
                self.assertEqual(third.name, "v003")
                self.assertEqual(brief.read_text(), "R1 Preserve the original crop")
                for revision in (first, second, third):
                    self.assertIn("[Project brief](../../brief.md)", (revision / "notes.md").read_text())
                    self.assertEqual((revision / "../../brief.md").resolve(), brief.resolve())
                self.assertEqual((third / file).read_text(), "one")
                with self.assertRaises(FileExistsError):
                    studio.create("new", "demo", "launch")
                with self.assertRaises(ValueError):
                    studio.create("revise", "demo", "launch", "v999")
                with self.assertRaises(ValueError):
                    studio.create("new", "..", "launch")
                self.assertEqual((first / file).read_text(), "one")
                self.assertEqual((second / file).read_text(), "two")

    def test_clean_keeps_newest_and_used(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(studio.ROOT / "templates", root / "templates")
            with patch.object(studio, "ROOT", root):
                a = [studio.create("new", "demo", "vase")]
                a += [studio.create("revise", "demo", "vase") for _ in range(5)]
                b = studio.create("new", "demo", "sitter")
                (b / "work/3d/build.py").write_text("open(PK + '/vase/revisions/v002/work/3d/a.py')")
                (a[1] / "work/3d/a.py").write_text("open('../v001/x')")
                (a[5] / "notes.md").write_text("Based on ../v003/notes.md")  # prose does not count
                old, used = studio.clean()
                self.assertEqual(old, [a[2]])
                self.assertEqual(set(used), {a[0], a[1]})
                self.assertTrue(all(v.is_dir() for v in a))  # listing deletes nothing
                studio.clean("demo", "sitter", keep=1, delete=True)
                self.assertTrue(all(v.is_dir() for v in a))  # other projects untouched
                studio.clean(delete=True)
                self.assertEqual([v.is_dir() for v in a], [True, True, False, True, True, True])
                self.assertTrue((a[0].parents[1] / "brief.md").is_file())
                self.assertEqual(studio.create("revise", "demo", "vase").name, "v007")
                for bad in ({"keep": 0}, {"product": "nope"}):
                    with self.assertRaises(ValueError):
                        studio.clean(**bad)

    @unittest.skipUnless(shutil.which("zstd"), "needs zstd")
    def test_clean_reads_compressed_blend(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(studio.ROOT / "templates", root / "templates")
            with patch.object(studio, "ROOT", root):
                a = [studio.create("new", "demo", "vase")]
                a += [studio.create("revise", "demo", "vase") for _ in range(4)]
                packed = subprocess.run(["zstd", "-c"], input=b"BLENDER //../../vase/revisions/v001/a.blend",
                                        capture_output=True, check=True).stdout
                blend = a[4] / "work/3d/scene.blend"
                blend.write_bytes(packed)
                self.assertEqual(studio.clean(), ([a[1]], {a[0]: blend}))
                with patch.object(studio.shutil, "which", return_value=None), \
                        patch.dict("sys.modules", {"compression": None}):
                    with self.assertRaises(ValueError):
                        studio.clean(delete=True)
                blend.write_bytes(packed[:20])  # damaged file: stop, delete nothing
                with self.assertRaises(Exception):
                    studio.clean(delete=True)
                self.assertTrue(all(v.is_dir() for v in a))


if __name__ == "__main__":
    unittest.main()
