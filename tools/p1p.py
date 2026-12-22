"""Build Bambu Studio P1P projects from a saved SolidCraft design."""
import argparse
import json
from pathlib import Path
import shutil
import struct
import math
import xml.etree.ElementTree as ET
import subprocess
import tempfile
import zipfile

BUNDLE = Path('/Applications/BambuStudio.app/Contents')
STUDIO = BUNDLE / 'MacOS/BambuStudio'
PROFILES = BUNDLE / 'Resources/profiles/BBL'
SOLID = '/Applications/SolidCraft.app/Contents/MacOS/solidcraft-cli'
MACHINE = 'Bambu Lab P1P 0.4 nozzle'
PLATE = 'Textured PEI Plate'
MODES = {
    'balanced': ('0.20mm Standard', 3, '15%', 'gyroid', 5, 4),
    'strong': ('0.20mm Strength', 6, '25%', 'gyroid', 6, 5),
    'quick': ('0.28mm Extra Draft', 2, '12%', 'grid', 4, 3),
    'light': ('0.20mm Standard', 2, '8%', 'cubic', 4, 3),
    'fine': ('0.12mm Fine', 3, '15%', 'gyroid', 7, 6),
}


def hm(seconds):
    mins = max(1, round(seconds / 60))
    return f'{mins // 60}h {mins % 60:02}m' if mins >= 60 else f'{mins}m'


def profile(kind, name):
    files = list((PROFILES / kind).rglob(name + '.json'))
    if len(files) != 1:
        raise ValueError(f'Expected one installed {kind} profile for {name}, found {files}')
    data = json.loads(files[0].read_text())
    result = profile(kind, data['inherits']) if 'inherits' in data else {}
    for part in data.get('include', []):
        result.update(profile(kind, part))
    result.update(data)
    for key in ('inherits', 'include'):
        result.pop(key, None)
    return result


def settings(folder, mode, filament, supports=False, brim=False):
    base, walls, density, pattern, top, bottom = MODES[mode]
    machine = profile('machine', MACHINE)
    process = profile('process', base + ' @BBL P1P')
    material = profile('filament', filament + ' @BBL P1P')
    machine.update(printer_settings_id=MACHINE, curr_bed_type=PLATE)
    material.update(filament_settings_id=[material['name']])
    process["top_shell_thickness"] = str(round(float(process["layer_height"]) * top, 3))
    process.update(print_settings_id=process['name'], wall_loops=str(walls),
                   sparse_infill_density=density, sparse_infill_pattern=pattern,
                   top_shell_layers=str(top), bottom_shell_layers=str(bottom),
                   enable_support=str(int(supports)), brim_type='outer_only' if brim else 'auto_brim')
    for name, data in [('machine', machine), ('process', process), ('material', material)]:
        (folder / (name + '.json')).write_text(json.dumps(data, indent=2))
    return machine, process, material


def round_radius(mesh):
    """Enclose every STL triangle in a cylinder about the design Z axis."""
    data = mesh.read_bytes()
    if len(data) != 84 + 50 * struct.unpack_from('<I', data, 80)[0]:
        raise ValueError('Expected binary STL')
    return max(math.hypot(t[i], t[i+1]) for t in
               struct.iter_unpack('<12x9f2x', memoryview(data)[84:]) for i in (0,3,6))


def check_box(x, y, right, back, height, radius=None):
    if not (0 <= x < right <= 256 and 0 <= y < back <= 256 and 0 < height <= 250):
        raise ValueError('Outside stock P1P build limits')
    if radius is not None:
        cx, cy = (right+x)/2, (back+y)/2
        if not (0 < radius and abs(right-x-2*radius) < .1 and abs(back-y-2*radius) < .1):
            raise ValueError('Expected a centered round footprint')
        if min(cx, cy, 256-cx, 256-cy, math.hypot(max(0,cx-18), max(0,cy-28))) <= radius+1:
            raise ValueError('Round footprint too close to bed edge or cutter')
    elif x < 18 and y < 28:
        raise ValueError('Bounding box overlaps the cutter exclusion. Reposition or split the part.')


def verify(file, profiles, radius=None):
    machine, process, material = profiles
    report = json.loads((file.parent / 'result.json').read_text())
    if report['return_code'] or len(report['sliced_plates']) != 1:
        raise ValueError('Expected one successful P1P plate')
    plate = report['sliced_plates'][0]
    if len(plate['objects']) != 1:
        raise ValueError('Expected one object')
    box = plate['objects'][0]['bbox']
    if radius is not None:
        # Studio rotates the original square bounds, overestimating a disk.
        # A Z rotation preserves the STL's radial envelope about its center.
        for axis, extent in [('x', 'width'), ('y', 'depth')]:
            box[axis] += box[extent] / 2 - radius
            box[extent] = radius * 2
    check_box(box['x'], box['y'], box['x'] + box['width'], box['y'] + box['depth'],
              box['z'] + box['height'], radius)
    with zipfile.ZipFile(file) as z:
        if z.testzip() or not z.getinfo('Metadata/plate_1.gcode').file_size:
            raise ValueError('Invalid sliced project')
        z.getinfo('3D/3dmodel.model')
        config = json.loads(z.read('Metadata/project_settings.config'))
        expected = dict(printer_settings_id=MACHINE, curr_bed_type=PLATE,
                        printable_height='250', nozzle_diameter=['0.4'],
                        bed_exclude_area=['0x0','18x0','18x28','0x28'],
                        filament_settings_id=[material['name']], filament_diameter=['1.75'])
        for key in ('layer_height', 'wall_loops', 'sparse_infill_density', 'sparse_infill_pattern',
                    'enable_support', 'brim_type', 'top_shell_layers', 'bottom_shell_layers'):
            expected[key] = process[key]
        for key, value in expected.items():
            if config.get(key) != value:
                raise ValueError(f'{key}: expected {value}, got {config.get(key)}')
        if not config.get('machine_start_gcode') or not config.get('machine_end_gcode'):
            raise ValueError('Missing machine templates')
        footprint = json.loads(z.read('Metadata/plate_1.json'))['bbox_all']
        if radius is not None:
            if any(abs(a-b) > .5 for a,b in zip(footprint, (box['x'], box['y'], box['x']+2*radius, box['y']+2*radius))):
                raise ValueError('First layer does not match round base')
        else:
            check_box(*footprint, box['height'])
        info = ET.fromstring(z.read('Metadata/slice_info.config'))
        if info.find(".//metadata[@key='outside']").get('value') != 'false' or info.findall(".//object[@skipped='true']"):
            raise ValueError('Object skipped or outside bed')
        preview = z.read('Metadata/plate_1.png')
    seconds = round(plate['total_predication'])
    grams = sum(f['total_used_g'] for f in plate['filaments'])
    if not (seconds > 0 and math.isfinite(grams) and grams > 0):
        raise ValueError('Missing slice estimates')
    return box, seconds, grams, plate.get('warning_message', ''), preview


def build(source, modes, filament, supports=False, brim=False, round_footprint=False):
    source = source.resolve(strict=True)
    rev = source.parents[2]
    if source.suffix != '.sc' or source.parent != rev / 'work/cad' or rev.parent.name != 'revisions':
        raise ValueError('Use revisions/vNNN/work/cad/part.sc')
    stem = f'{source.stem}-{rev.name}-p1p'
    dest = rev / 'exports' / stem
    review = rev / 'review' / (stem + '.png')
    if dest.exists() or review.exists():
        raise FileExistsError('Existing output. Create a new revision first.')
    with tempfile.TemporaryDirectory(dir=rev / 'exports') as temp:
        folder = Path(temp)
        out = folder / 'projects'
        out.mkdir()
        mesh = out / (stem + '.stl')
        subprocess.run([SOLID, 'run', '--in', source, '--out', mesh, '--quality', 'fine',
                        '--validation', 'each_feature', '--quiet'], check=True)
        radius = round_radius(mesh) if round_footprint else None
        if round_footprint and (brim or supports):
            raise ValueError('Round check requires a self-supporting part without brim')
        rows = []
        for mode in modes:
            job = folder / mode
            job.mkdir()
            profiles = settings(job, mode, filament, supports, brim)
            if round_footprint:
                profiles[1]['brim_type'] = 'no_brim'
                (job / 'process.json').write_text(json.dumps(profiles[1]))
            file = job / f'{stem}-{mode}.3mf'
            cmd = [STUDIO, '--load-settings', f'{job}/machine.json;{job}/process.json',
                   '--load-filaments', job / 'material.json', '--orient', '0', '--arrange', '1',
                   '--slice', '0', '--outputdir', job, '--export-3mf', file.name, mesh]
            run = subprocess.run(cmd, cwd=job, capture_output=True, text=True)
            if run.returncode:
                raise RuntimeError(f'{mode} Studio exit {run.returncode}: {run.stdout[-1200:]} {run.stderr[-1200:]}')
            box, seconds, grams, warning, image = verify(file, profiles, radius)
            if not rows:
                preview = image
                size = ' × '.join(f'{box[k]:.3f}' for k in ('width','depth','height'))
            base, walls, fill, pattern, top, bottom = MODES[mode]
            row = f'| [{mode}]({file.name}) | {base} | {walls} | {fill} {pattern} | {top}/{bottom} | {hm(seconds)} | {grams:.2f} g | {warning or "—"} |'
            print(row, flush=True)
            rows.append(row)
            shutil.move(file, out / file.name)
        report = (f'# {stem}\n\n{MACHINE} · {PLATE} · {filament} · {size} mm\n\n'
                  f'Supports {"on" if supports else "off"}, brim {"outer" if brim else "off" if round_footprint else "auto"}. '
                  'Bambu Studio estimates only. Confirm spool, plate, nozzle, overhangs and first layer before printing.\n\n'
                  '| Mode | Base | Walls | Infill | Top/bottom | Time | Filament | Warnings |\n'
                  '|---|---|---|---|---|---|---|---|\n')
        (out / 'compare.md').write_text(report + '\n'.join(rows) + '\n')
        out.rename(dest)
        review.write_bytes(preview)
    return dest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--mode', choices=MODES, action='append')
    parser.add_argument('--filament', choices=['Generic PLA', 'Bambu PLA Basic', 'Generic PETG'], default='Generic PLA')
    parser.add_argument('--supports', action='store_true')
    parser.add_argument('--brim', action='store_true')
    parser.add_argument('--round-footprint', action='store_true', help='Verify an origin-centered disk from STL vertices, no brim/supports')
    args = parser.parse_args()
    print(build(args.source, dict.fromkeys(args.mode or MODES), args.filament, args.supports, args.brim, args.round_footprint))
