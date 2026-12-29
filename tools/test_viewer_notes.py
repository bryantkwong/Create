import json
import tempfile
import unittest
from pathlib import Path

import viewer_notes


class NotesTest(unittest.TestCase):
    def test_list_and_close(self):
        with tempfile.TemporaryDirectory() as t:
            file = Path(t) / 'cars/guard/v002/notes.json'
            file.parent.mkdir(parents=True)
            note = dict(id='0a1b2c3d', file='projects/cars/guard/revisions/v002/work/cad/g.stl', part=None, point=[1, 2, 3], normal=[0, 0, 1],
                        units='mm', text='Dickere Wand für 5 kg', status='open', picture='note-0a1b2c3d.jpg', created='2026-12-28T10:00:00Z')
            file.write_text(json.dumps([note, dict(note, id='ffffffff')]))
            text = viewer_notes.show(note, file)
            self.assertIn('1.00, 2.00, 3.00 mm, facing 0.00, 0.00, 1.00', text)
            self.assertIn(str(file.parent / 'note-0a1b2c3d.jpg'), text)
            self.assertEqual(viewer_notes.close(['0a1b2c3d', 'nope'], t), ['nope'])
            (_, notes), = viewer_notes.load(t)
            self.assertEqual([n['status'] for n in notes], ['done', 'open'])
            self.assertEqual(notes[0]['text'], note['text'])
            self.assertEqual(list(file.parent.iterdir()), [file])


if __name__ == '__main__':
    unittest.main()
