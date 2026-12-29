"""Notes pinned on models in the design viewer, kept in scratch/viewer/.

    python3 tools/viewer_notes.py [product/project] [--all]     list open notes, or every note
    python3 tools/viewer_notes.py --done ID [ID ...]            close notes once the change is made

Each note gives the model, the spot and the way its surface faces, in the model file's own coordinates, and a picture with the
spot ringed. Parts are in mm. Notes on .glb scenes are in metres with Y up, and name the part. A note is feedback on the revision
it was pinned on: make the change in a new revision.
"""
import argparse
import json
import os
import sys
from pathlib import Path

DRAFTS = Path(__file__).resolve().parents[1] / 'scratch/viewer'


def load(folder=DRAFTS):
    """[(notes.json, its notes)] in path order."""
    return [(f, json.loads(f.read_text())) for f in sorted(Path(folder).glob('*/*/*/notes.json')) if not f.is_symlink()]


def show(note, file):
    xyz = lambda v, n: ', '.join(f'{x:.{n}f}' for x in v)
    digits = 2 if note['units'] == 'mm' else 4
    lines = [f"[{note['id']}] {note['status']}, {note['created'][:10]}: {note['text']}", f"  model   {note['file']}"]
    if note.get('part'):
        lines.append(f"  part    {note['part']}")
    lines.append(f"  spot    {xyz(note['point'], digits)} {note['units']}{', Y up' if note['units'] == 'm' else ''}, facing {xyz(note['normal'], 2)}")
    if note.get('picture'):
        lines.append(f"  picture {file.parent / note['picture']}")
    return '\n'.join(lines)


def close(ids, folder=DRAFTS):
    left = set(ids)
    for file, notes in load(folder):
        hit = [n for n in notes if n['id'] in left]
        if not hit:
            continue
        for n in hit:
            n['status'] = 'done'
            left.discard(n['id'])
        temp = file.with_suffix(f'.{os.getpid()}.tmp')
        temp.write_text(json.dumps(notes, indent=1, ensure_ascii=False))
        temp.replace(file)
    return sorted(left)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('project', nargs='?', help='product/project (default: all)')
    parser.add_argument('--all', action='store_true', help='include notes marked done')
    parser.add_argument('--done', nargs='+', metavar='ID')
    args = parser.parse_args()
    if args.done:
        missing = close(args.done)
        if missing:
            sys.exit(f"No such note: {', '.join(missing)}")
        print(f'Closed {len(set(args.done))}')
        return
    count = 0
    for file, notes in load():
        where = '/'.join(file.relative_to(DRAFTS).parts[:3])
        if args.project and not where.startswith(args.project.strip('/') + '/'):
            continue
        notes = [n for n in notes if args.all or n['status'] == 'open']
        if notes:
            print(f'\n{where}')
            print('\n'.join(show(n, file) for n in notes))
            count += len(notes)
    print(f"\n{count} {'note' if count == 1 else 'notes'}" if count else 'No open notes')


if __name__ == '__main__':
    main()
