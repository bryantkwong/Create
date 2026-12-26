"""Give every revision a 360-degree three.js view: export its Blender scene to exports/web/*.glb.

    python3 tools/web_models.py [projects/<product>[/<project>[/revisions/vNNN]]] [--check]

Uses exports/renders/studio-scene*.blend, so run the revision's studio render script first. Revisions that already
have a good .glb are skipped, and nothing else in a revision is touched. --check only lists what is missing.
Bakes run one at a time: two at once on the GPU can come out black. A black bake is retried, then reported as failed.
The design viewer (viewer/) shows the .glb as the revision's lead tile."""
import argparse
import json
import struct
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def scene(rev):
    """The newest lit studio scene. Working .blend files have no lights or set, so they would show as blank."""
    found = sorted((rev / 'exports/renders').glob('studio-scene*.blend'), key=lambda p: p.stat().st_mtime)
    return found[-1] if found else None


def good(glb):
    """False when the file is unreadable, or a baked backdrop is grainy (not denoised) or black (scale
    exactly 1.0), the scene has no lights, or the meshes were
    never simplified for the web."""
    try:
        data = glb.read_bytes()
        size, = struct.unpack_from('<I', data, 12)
        meta = json.loads(json.loads(data[20:20 + size])['scenes'][0]['extras']['web_viewer'])
        return struct.unpack_from('<I', data, 8)[0] == len(data) and 'max_tris' in meta and bool(meta['lights']) and all(b['scale'] != 1.0 and b.get('denoised') for b in meta['baked'])
    except (OSError, ValueError, KeyError, IndexError, struct.error):
        return False


def export(rev, blend, res, samples):
    out = rev / 'exports/web' / f'{blend.stem}.glb'
    temp = out.with_name(out.stem + '.partial.glb')      # the viewer never sees a half-written or black scene
    name = rev.relative_to(ROOT / 'projects')
    for _ in range(3):
        run = subprocess.run(['blender', '-b', blend, '--python-exit-code', '1', '--python', ROOT / 'tools/blend_web.py', '--',
                              '--out', temp, '--bake-res', str(res), '--samples', str(samples)], capture_output=True, text=True)
        if run.returncode == 0 and good(temp):
            temp.replace(out)
            print(f'ok   {name} {out.stat().st_size / 1e6:.1f} MB', flush=True)
            return True
    temp.unlink(missing_ok=True)
    print(f'FAIL {name} (error or black bake)\n{run.stdout[-600:]}{run.stderr[-600:]}', flush=True)
    return False


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('path', nargs='?', type=Path, default=ROOT / 'projects')
    p.add_argument('--bake-res', type=int, default=1024)
    p.add_argument('--samples', type=int, default=96)
    p.add_argument('--check', action='store_true')
    a = p.parse_args()
    base = a.path.resolve()
    revs = [base] if base.parent.name == 'revisions' else sorted(r for r in base.glob('**/revisions/v[0-9]*') if r.is_dir())
    jobs = []
    for rev in revs:
        if any(good(g) for g in (rev / 'exports').rglob('*.glb') if '.partial' not in g.name):
            continue
        blend = scene(rev)
        print(f'{"missing" if blend else "no studio scene (STL view only)"}: {rev.relative_to(ROOT / "projects")}')
        if blend:
            jobs.append((rev, blend, a.bake_res, a.samples))
    if a.check or not jobs:
        sys.exit(0)
    sys.exit(0 if all([export(*job) for job in jobs]) else 1)
