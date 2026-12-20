import shutil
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


if __name__ == "__main__":
    unittest.main()
