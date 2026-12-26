"""Gather a revision's older exports/<part>-vNNN-p1p folders into exports/print-files.

usage: python3 tools/print_files.py projects/<product>/<project>/revisions/<vNNN>
Each 3MF is copied with its changed settings named, so Bambu Studio keeps them when the project is opened.
Each compare.md is copied to review/<part>-vNNN-p1p.md. The older folders are left alone. New exports from
tools/p1p.py already use this layout. Changes are found by comparing each 3MF with a stock slice of its preset.
"""
import json
import re
import subprocess
import sys
import tempfile
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import p1p


def config(file):
    with zipfile.ZipFile(file) as z:
        return json.loads(z.read('Metadata/project_settings.config'))


def stock(process, material, folder, mesh):
    """Every setting Studio writes for an unchanged preset, including defaults the profile files omit."""
    folder.mkdir()
    machine, filament = p1p.profile('machine', p1p.MACHINE), p1p.profile('filament', material)
    machine.update(printer_settings_id=p1p.MACHINE, curr_bed_type=p1p.PLATE)
    filament.update(filament_settings_id=[material])
    for name, data in [('machine', machine), ('material', filament),
                       ('process', {**p1p.profile('process', process), 'print_settings_id': process})]:
        (folder / (name + '.json')).write_text(json.dumps(data))
    subprocess.run([p1p.STUDIO, '--load-settings', f'{folder}/machine.json;{folder}/process.json', '--load-filaments',
                    folder / 'material.json', '--orient', '0', '--arrange', '1', '--slice', '0', '--outputdir', folder,
                    '--export-3mf', 'stock.3mf', mesh], cwd=folder, check=True, capture_output=True)
    return config(folder / 'stock.3mf')


def gather(rev):
    rev = Path(rev).resolve(strict=True)
    old = sorted(d for d in (rev / 'exports').glob('*-p1p') if d.is_dir())
    files = {f: f.name.replace('-p1p-', '-') for d in old for f in sorted(d.glob('*.3mf'))}
    if not files:
        raise ValueError('No older print folders in this revision')
    out = rev / 'exports/print-files'
    reports = {d / 'compare.md': rev / 'review' / (d.name + '.md') for d in old if (d / 'compare.md').exists()}
    if any((out / n).exists() for n in files.values()) or any(r.exists() for r in reports.values()):
        raise FileExistsError('Already gathered')
    mesh = min((m for d in old for m in d.glob('*.stl')), key=lambda m: m.stat().st_size)
    with tempfile.TemporaryDirectory() as temp, ThreadPoolExecutor(4) as pool:
        configs = {f: config(f) for f in files}
        preset = {f: (c['print_settings_id'], c['filament_settings_id'][0]) for f, c in configs.items()}
        names = sorted(set(preset.values()))
        base = dict(zip(names, pool.map(lambda n: stock(*n[1], Path(temp) / str(n[0]), mesh), enumerate(names))))
        out.mkdir(exist_ok=True)

        def fix(file):
            keys = sorted(k for k, v in configs[file].items() if v != base[preset[file]].get(k))
            p1p.list_changes(file, keys, out / files[file])
            return f'{files[file]}: {", ".join(keys)}'
        for line in pool.map(fix, files):
            print(line)
    for source, report in reports.items():
        report.write_text(re.sub(r'\]\(([^)/]+)-p1p-([^)/]+\.3mf)\)', r'](../exports/print-files/\1-\2)', source.read_text()))
    return out


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print(gather(sys.argv[1]))
