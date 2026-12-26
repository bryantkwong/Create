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
FILAMENTS = ('Generic PLA', 'Bambu PLA Basic', 'Generic PETG')
MODES = {
    'balanced': ('0.20mm Standard', 3, '15%', 'gyroid', 5, 4),
    'strong': ('0.20mm Strength', 6, '25%', 'gyroid', 6, 5),
    'fast': ('0.28mm Extra Draft', 2, '12%', 'grid', 4, 3),
}
META_KEYS = {
    'name', 'print_settings_id', 'setting_id', 'description', 'from', 'type',
    'instantiation', 'compatible_printers', 'compatible_printers_condition', 'inherits', 'include',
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


def changed_keys(process):
    """Process settings that differ from the installed stock preset."""
    stock = profile('process', process['print_settings_id'])
    return sorted(k for k, v in process.items() if k != 'print_settings_id' and v != stock.get(k))


def list_changes(file, keys, dest=None, filament_keys=()):
    """Name the changed process settings inside a 3MF, in place or into dest.

    Bambu Studio resets every process setting not named in different_settings_to_system
    to the stock preset when it opens a project. Its command line leaves that list blank.
    filament_keys holds the changed filament settings, one list per filament slot.
    """
    dest = Path(dest or file)
    temp = dest.with_name(dest.name + '.part')
    with zipfile.ZipFile(file) as old, zipfile.ZipFile(temp, 'w', zipfile.ZIP_DEFLATED) as new:
        config = json.loads(old.read('Metadata/project_settings.config'))
        stock = profile('process', config['print_settings_id'])
        for key in keys:
            # Studio copies one value per nozzle variant, so a short list must be filled out.
            if isinstance(config[key], list) and len(config[key]) == 1 and isinstance(stock.get(key), list):
                config[key] *= len(stock[key])
        slots = [';'.join(k) for k in filament_keys]
        slots += [''] * (len(config['filament_settings_id']) - len(slots))
        config['different_settings_to_system'] = [';'.join(keys), *slots, '']
        for item in old.infolist():
            if item.filename == 'Metadata/project_settings.config':
                new.writestr(item, json.dumps(config, indent=4, ensure_ascii=False))
            else:
                with old.open(item) as src, new.open(item, 'w') as out:
                    shutil.copyfileobj(src, out, 1 << 20)
    temp.replace(dest)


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
        if config['different_settings_to_system'][0].split(';') != (changed_keys(process) or ['']):
            raise ValueError('Changed settings not listed. Studio would reset them on open')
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


def plate_outputs(manifest, name=None):
    """Where a combined multi-plate project's 3MF, report and composite preview go."""
    rev = manifest.parents[2]
    base = name or f'{rev.parents[1].name}-all-parts'
    stem = f'{base}-{rev.name}'
    return dict(stem=stem, projects=rev / 'exports/print-files', file=rev / f'exports/print-files/{stem}.3mf',
                report=rev / f'review/{stem}-p1p.md', preview=rev / f'review/{stem}-p1p.png')


def plate_diff(base_process, target_process):
    """Object-level print_params needed on a plate so Bambu Studio slices it with target_process instead of base_process."""
    diff = {k: v for k, v in target_process.items() if k not in META_KEYS and base_process.get(k) != v}
    target_stock = profile('process', target_process['print_settings_id'])
    for k in base_process:
        if k not in META_KEYS and k not in target_process:
            val = target_stock.get(k)
            if val is not None:
                diff[k] = val
    if base_process.get('precise_outer_wall') == '1' and 'precise_outer_wall' not in target_process:
        diff['precise_outer_wall'] = '0'
    return {k: ','.join(v) if isinstance(v, list) else str(v) for k, v in diff.items() if v is not None}


def tile_previews(images):
    """Combine per-plate PNG thumbnails into a single grid image when Pillow is available."""
    if len(images) <= 1:
        return images[0]
    try:
        import io
        from PIL import Image
        opened = [Image.open(io.BytesIO(raw)).convert('RGBA') for raw in images]
        cols = 3 if len(opened) >= 5 else 2
        rows = math.ceil(len(opened) / cols)
        w, h = opened[0].size
        canvas = Image.new('RGBA', (cols * w, rows * h), (255, 255, 255, 255))
        for idx, im in enumerate(opened):
            if im.size != (w, h):
                im = im.resize((w, h))
            canvas.paste(im, ((idx % cols) * w, (idx // cols) * h))
        buf = io.BytesIO()
        canvas.save(buf, format='PNG')
        return buf.getvalue()
    except ImportError:
        return images[0]


def verify_plates(file, base_profiles, plates_spec, filaments_spec):
    """Verify every plate, footprint, G-code, filament slot and per-object setting override in a multi-plate 3MF."""
    _machine, base_process, _base_mat = base_profiles
    report = json.loads((file.parent / 'result.json').read_text())
    if report['return_code'] or len(report['sliced_plates']) != len(plates_spec):
        raise ValueError(f'Expected {len(plates_spec)} sliced P1P plates, got {len(report.get("sliced_plates", []))}')
    sliced_by_idx = {int(p.get('id', i)): p for i, p in enumerate(report['sliced_plates'], start=1)}

    with zipfile.ZipFile(file) as z:
        if z.testzip():
            raise ValueError('Corrupt multi-plate 3MF archive')
        z.getinfo('3D/3dmodel.model')
        config = json.loads(z.read('Metadata/project_settings.config'))
        expected_fils = [f['material']['name'] for f in filaments_spec]
        expected = dict(printer_settings_id=MACHINE, curr_bed_type=PLATE,
                        printable_height='250', nozzle_diameter=['0.4'],
                        bed_exclude_area=['0x0', '18x0', '18x28', '0x28'],
                        filament_settings_id=expected_fils)
        for key in ('layer_height', 'wall_loops', 'sparse_infill_density', 'sparse_infill_pattern',
                    'enable_support', 'brim_type', 'top_shell_layers', 'bottom_shell_layers'):
            expected[key] = base_process[key]
        for key, value in expected.items():
            if config.get(key) != value:
                raise ValueError(f'{key}: expected {value}, got {config.get(key)}')
        if config['different_settings_to_system'][0].split(';') != (changed_keys(base_process) or ['']):
            raise ValueError('Changed base settings not listed in project_settings.config')
        for i, f in enumerate(filaments_spec):
            if f.get('min_layer_time') and (config['slow_down_layer_time'][i] != str(f['min_layer_time'])
                                            or config['different_settings_to_system'][i + 1] != 'slow_down_layer_time'):
                raise ValueError(f'Filament {i + 1}: minimum layer time not kept')
        if not config.get('machine_start_gcode') or not config.get('machine_end_gcode'):
            raise ValueError('Missing machine G-code templates')

        ms = ET.fromstring(z.read('Metadata/model_settings.config'))
        obj_meta = {
            o.get('id'): {m.get('key'): m.get('value') for m in o.findall('metadata')}
            for o in ms.findall('object')
        }
        plate_xml = ms.findall('plate')
        if len(plate_xml) != len(plates_spec):
            raise ValueError(f'Expected {len(plates_spec)} plates in model_settings.config, got {len(plate_xml)}')

        si = ET.fromstring(z.read('Metadata/slice_info.config'))
        si_plates = {
            int(next(m.get('value') for m in p.findall('metadata') if m.get('key') == 'index')): p
            for p in si.findall('plate')
        }

        plate_results = []
        previews = []
        for idx, (spec, pxml) in enumerate(zip(plates_spec, plate_xml), start=1):
            pmeta = {m.get('key'): m.get('value') for m in pxml.findall('metadata')}
            if pmeta.get('plater_name') != spec['name']:
                raise ValueError(f'Plate {idx} name mismatch: expected {spec["name"]}, got {pmeta.get("plater_name")}')
            if not z.getinfo(f'Metadata/plate_{idx}.gcode').file_size:
                raise ValueError(f'Missing G-code for plate {idx} ({spec["name"]})')

            sp = sliced_by_idx[idx]
            if len(sp['objects']) != spec['expected_objects']:
                raise ValueError(f'Plate {idx} ({spec["name"]}): expected {spec["expected_objects"]} objects, got {len(sp["objects"])}')
            max_h = max(obj['bbox']['z'] + obj['bbox']['height'] for obj in sp['objects'])
            if not (0 < max_h <= 250):
                raise ValueError(f'Plate {idx} ({spec["name"]}) height {max_h:.2f} mm exceeds P1P 250 mm limit')

            plate_info = json.loads(z.read(f'Metadata/plate_{idx}.json'))
            footprint = plate_info['bbox_all']
            rad = spec['radius']
            if rad is not None:
                cx, cy = (footprint[0] + footprint[2]) / 2, (footprint[1] + footprint[3]) / 2
                check_box(cx - rad, cy - rad, cx + rad, cy + rad, max_h, rad)
            else:
                for obox in plate_info.get('bbox_objects', []):
                    check_box(*obox['bbox'], max_h)
                check_box(*footprint, max_h)

            sip = si_plates[idx]
            simeta = {m.get('key'): m.get('value') for m in sip.findall('metadata')}
            if simeta.get('outside') != 'false' or sip.findall(".//object[@skipped='true']"):
                raise ValueError(f'Plate {idx} ({spec["name"]}) has objects skipped or outside bed')

            inst_ids = [
                next(m.get('value') for m in inst.findall('metadata') if m.get('key') == 'object_id')
                for inst in pxml.findall('model_instance')
            ]
            if len(inst_ids) != spec['expected_objects']:
                raise ValueError(f'Plate {idx} model_instance count mismatch')
            for oid, own in zip(inst_ids, spec['part_overrides']):
                om = obj_meta[oid]
                if any(om.get(k) != v for k, v in own.items()):
                    raise ValueError(f'Plate {idx} object {oid}: part settings not kept, expected {own}')
                if om.get('extruder') != str(spec['filament']):
                    raise ValueError(f'Plate {idx} object {oid} extruder: expected {spec["filament"]}, got {om.get("extruder")}')
                for k in ('layer_height', 'wall_loops', 'sparse_infill_density', 'sparse_infill_pattern',
                          'top_shell_layers', 'bottom_shell_layers', 'enable_support', 'brim_type'):
                    if k in spec['params'] and k not in own and om.get(k) != spec['params'][k]:
                        raise ValueError(f'Plate {idx} ({spec["name"]}) {k}: expected {spec["params"][k]}, got {om.get(k)}')

            seconds = round(sp['total_predication'])
            grams = sum(f['total_used_g'] for f in sp['filaments'])
            if not (seconds > 0 and math.isfinite(grams) and grams > 0):
                raise ValueError(f'Missing slice estimates on plate {idx}')
            previews.append(z.read(f'Metadata/plate_{idx}.png'))
            plate_results.append((idx, seconds, grams, sp.get('warning_message', '')))

    return plate_results, tile_previews(previews)


def build_plates(manifest):
    """Build one multi-plate Bambu Studio 3MF where each plate carries its own parts, filament and print settings."""
    manifest = Path(manifest).resolve(strict=True)
    rev = manifest.parents[2]
    if manifest.suffix != '.json' or manifest.parent != rev / 'work/cad' or rev.parent.name != 'revisions':
        raise ValueError('Use revisions/vNNN/work/cad/<all-parts>.json')
    spec = json.loads(manifest.read_text())
    plates_in = spec.get('plates') or []
    if not plates_in:
        raise ValueError('Manifest requires a non-empty plates list')
    to = plate_outputs(manifest, spec.get('name'))
    if any(to[k].exists() for k in ('file', 'report', 'preview')):
        raise FileExistsError('Existing multi-plate output. Create a new revision first.')

    raw_fils = spec.get('filaments') or [{'name': spec.get('filament', 'Generic PLA')}]
    filaments_spec = []
    for entry in raw_fils:
        fname = entry if isinstance(entry, str) else entry.get('name', 'Generic PLA')
        fcolor = None if isinstance(entry, str) else entry.get('color')
        if fname not in FILAMENTS:
            raise ValueError(f'Unsupported filament {fname}; expected one of {FILAMENTS}')
        layer_time = None if isinstance(entry, str) else entry.get('min_layer_time')
        filaments_spec.append({'name': fname, 'color': fcolor, 'min_layer_time': layer_time})

    base_mode = spec.get('base_mode', plates_in[0].get('mode', 'balanced'))
    if base_mode not in MODES:
        raise ValueError(f'Unknown base_mode {base_mode}')
    base_sup = bool(spec.get('base_supports', False))
    base_brim = bool(spec.get('base_brim', False))

    seen_names = set()
    with tempfile.TemporaryDirectory(dir=rev / 'exports') as temp:
        folder = Path(temp)
        base_dir = folder / 'base'
        base_dir.mkdir()
        base_profiles = settings(base_dir, base_mode, filaments_spec[0]['name'], base_sup, base_brim)
        base_proc = base_profiles[1]

        fil_paths = []
        for idx, fspec in enumerate(filaments_spec):
            mat = profile('filament', fspec['name'] + ' @BBL P1P')
            mat['filament_settings_id'] = [mat['name']]
            if fspec['color']:
                mat['filament_colour'] = [fspec['color']]
            if fspec['min_layer_time']:
                mat['slow_down_layer_time'] = [str(fspec['min_layer_time'])]
            fspec['material'] = mat
            fp = folder / f'filament_{idx}.json'
            fp.write_text(json.dumps(mat, indent=2))
            fil_paths.append(str(fp))

        exported_meshes = {}
        assemble_plates = []
        verified_specs = []
        for idx, p_in in enumerate(plates_in, start=1):
            pname = (p_in.get('name') or '').strip()
            if not pname or pname in seen_names:
                raise ValueError(f'Each plate requires a unique non-empty name (plate {idx}: {pname!r})')
            seen_names.add(pname)
            mode = p_in.get('mode', base_mode)
            if mode not in MODES:
                raise ValueError(f'Unknown mode {mode} on plate {pname}')
            sup = bool(p_in.get('supports', False))
            brim = bool(p_in.get('brim', False))
            round_fp = bool(p_in.get('round_footprint', False))
            if round_fp and (sup or brim):
                raise ValueError(f'Plate {pname}: round_footprint requires supports and brim off')
            fil_idx = int(p_in.get('filament', 1))
            if not (1 <= fil_idx <= len(filaments_spec)):
                raise ValueError(f'Plate {pname}: filament slot {fil_idx} out of range 1..{len(filaments_spec)}')

            pdir = folder / f'plate_{idx}'
            pdir.mkdir()
            target_proc = settings(pdir, mode, filaments_spec[fil_idx - 1]['name'], sup, brim)[1]
            if round_fp:
                target_proc['brim_type'] = 'no_brim'
            for ok, ov in (p_in.get('overrides') or {}).items():
                target_proc[ok] = ov
            params = plate_diff(base_proc, target_proc)

            raw_parts = p_in.get('parts') or []
            if not raw_parts:
                raise ValueError(f'Plate {pname} lists no parts')
            objs = []
            part_labels = []
            part_overrides = []
            total_count = 0
            meshes_on_plate = []
            for item in raw_parts:
                part_stem = item if isinstance(item, str) else item['part']
                count = 1 if isinstance(item, str) else int(item.get('count', 1))
                own = {} if isinstance(item, str) else {k: str(v) for k, v in (item.get('overrides') or {}).items()}
                if count < 1:
                    raise ValueError(f'Invalid count {count} for {part_stem}')
                sc_path = (rev / 'work/cad' / f'{part_stem}.sc').resolve(strict=True)
                mesh_path = outputs(sc_path)['mesh']
                if not mesh_path.exists():
                    if part_stem not in exported_meshes:
                        tmp_mesh = folder / mesh_path.name
                        subprocess.run([SOLID, 'run', '--in', sc_path, '--out', tmp_mesh, '--quality', 'fine',
                                        '--validation', 'each_feature', '--quiet'], check=True)
                        exported_meshes[part_stem] = tmp_mesh
                    use_mesh = exported_meshes[part_stem]
                else:
                    use_mesh = mesh_path
                meshes_on_plate.append(use_mesh)
                objs.append({'path': str(use_mesh), 'count': count, 'filaments': [fil_idx], 'print_params': {**params, **own}})
                part_overrides += [own] * count
                label = f'{part_stem} ×{count}' if count > 1 else part_stem
                part_labels.append(label + (' (' + ', '.join(f'{k} {v}' for k, v in own.items()) + ')' if own else ''))
                total_count += count

            if round_fp and total_count != 1:
                raise ValueError(f'Plate {pname}: round_footprint requires a single object')
            radius = round_radius(meshes_on_plate[0]) if round_fp else None
            assemble_plates.append({'plate_name': pname, 'need_arrange': True, 'objects': objs})
            verified_specs.append({
                'name': pname, 'mode': mode, 'supports': sup, 'brim': brim, 'round_footprint': round_fp,
                'filament': fil_idx, 'params': params, 'expected_objects': total_count, 'radius': radius, 'part_overrides': part_overrides,
                'parts_label': ', '.join(part_labels), 'process': target_proc,
            })

        list_file = folder / 'assemble.json'
        list_file.write_text(json.dumps({'plates': assemble_plates}, indent=2))
        out_3mf = folder / to['file'].name
        cmd = [STUDIO, '--load-settings', f'{base_dir}/machine.json;{base_dir}/process.json',
               '--load-filaments', ';'.join(fil_paths), '--load-assemble-list', list_file,
               '--slice', '0', '--outputdir', folder, '--export-3mf', out_3mf.name]
        run = subprocess.run(cmd, cwd=folder, capture_output=True, text=True)
        if run.returncode:
            raise RuntimeError(f'Multi-plate Studio exit {run.returncode}: {run.stdout[-1500:]} {run.stderr[-1500:]}')
        list_changes(out_3mf, changed_keys(base_proc), filament_keys=[
            ['slow_down_layer_time'] if f['min_layer_time'] else [] for f in filaments_spec])
        plate_results, preview = verify_plates(out_3mf, base_profiles, verified_specs, filaments_spec)

        rows = []
        tot_sec = 0
        tot_g = 0.0
        for (idx, sec, grams, warning), vspec in zip(plate_results, verified_specs):
            tot_sec += sec
            tot_g += grams
            base_name, walls, fill, pattern, top, bottom = MODES[vspec['mode']]
            finfo = filaments_spec[vspec['filament'] - 1]
            flabel = f'#{vspec["filament"]} {finfo["name"]}' + (f' ({finfo["color"]})' if finfo['color'] else '')
            if finfo['min_layer_time']:
                flabel += f', {finfo["min_layer_time"]} s minimum layer'
            sup_brim = f'sup {"on" if vspec["supports"] else "off"}, brim {"outer" if vspec["brim"] else "off" if vspec["round_footprint"] else "auto"}'
            row = (f'| {idx} · {vspec["name"]} | {vspec["parts_label"]} | {vspec["mode"]} ({base_name}) | '
                   f'{walls} | {fill} {pattern} | {top}/{bottom} | {sup_brim} | {flabel} | '
                   f'{hm(sec)} | {grams:.2f} g | {warning or "—"} |')
            print(row, flush=True)
            rows.append(row)

        to['projects'].mkdir(exist_ok=True)
        for part_stem, tmp_mesh in exported_meshes.items():
            dest_mesh = outputs(rev / 'work/cad' / f'{part_stem}.sc')['mesh']
            if not dest_mesh.exists():
                shutil.move(tmp_mesh, dest_mesh)
        shutil.move(out_3mf, to['file'])
        report = (f'# {to["stem"]}-p1p\n\n'
                  f'{MACHINE} · {PLATE} · {len(verified_specs)} plates · {hm(tot_sec)} total · {tot_g:.2f} g total\n\n'
                  f'Combined multi-plate project: [{to["file"].name}](../exports/print-files/{to["file"].name}). '
                  'Open as a project in Bambu Studio so each plate retains its per-object print settings and filament slot.\n\n'
                  '| Plate | Parts | Mode | Walls | Infill | Top/bottom | Supports & brim | Filament | Time | Filament used | Warnings |\n'
                  '|---|---|---|---:|---|---|---|---|---:|---:|---|\n')
        to['report'].write_text(report + '\n'.join(rows) + '\n')
        to['preview'].write_bytes(preview)
    return to['file']


def outputs(source):
    """Where a part's files go: every part's 3MFs share exports/print-files, which holds nothing else."""
    rev = source.parents[2]
    stem = f'{source.stem}-{rev.name}'
    return dict(stem=stem, projects=rev / 'exports/print-files', mesh=source.with_name(f'{stem}-p1p.stl'),
                report=rev / f'review/{stem}-p1p.md', preview=rev / f'review/{stem}-p1p.png')


def build(source, modes, filament, supports=False, brim=False, round_footprint=False):
    source = source.resolve(strict=True)
    rev = source.parents[2]
    if source.suffix != '.sc' or source.parent != rev / 'work/cad' or rev.parent.name != 'revisions':
        raise ValueError('Use revisions/vNNN/work/cad/part.sc')
    to = outputs(source)
    stem, dest = to['stem'], to['projects']
    if any(to[k].exists() for k in ('mesh', 'report', 'preview')) or list(dest.glob(stem + '-*.3mf')):
        raise FileExistsError('Existing output. Create a new revision first.')
    with tempfile.TemporaryDirectory(dir=rev / 'exports') as temp:
        folder = Path(temp)
        out = folder / 'projects'
        out.mkdir()
        mesh = folder / to['mesh'].name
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
            list_changes(file, changed_keys(profiles[1]))
            box, seconds, grams, warning, image = verify(file, profiles, radius)
            if not rows:
                preview = image
                size = ' × '.join(f'{box[k]:.3f}' for k in ('width','depth','height'))
            base, walls, fill, pattern, top, bottom = MODES[mode]
            row = f'| [{mode}](../exports/print-files/{file.name}) | {base} | {walls} | {fill} {pattern} | {top}/{bottom} | {hm(seconds)} | {grams:.2f} g | {warning or "—"} |'
            print(row, flush=True)
            rows.append(row)
            shutil.move(file, out / file.name)
        report = (f'# {stem}-p1p\n\n{MACHINE} · {PLATE} · {filament} · {size} mm\n\n'
                  f'Supports {"on" if supports else "off"}, brim {"outer" if brim else "off" if round_footprint else "auto"}. '
                  'Bambu Studio estimates only. Confirm spool, plate, nozzle, overhangs and first layer before printing.\n\n'
                  '| Mode | Base | Walls | Infill | Top/bottom | Time | Filament | Warnings |\n'
                  '|---|---|---|---|---|---|---|---|\n')
        dest.mkdir(exist_ok=True)
        for file in out.iterdir():
            file.rename(dest / file.name)
        shutil.move(mesh, to['mesh'])
        to['report'].write_text(report + '\n'.join(rows) + '\n')
        to['preview'].write_bytes(preview)
    return dest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='work/cad/<part>.sc or work/cad/<all-parts>.json')
    parser.add_argument('--mode', choices=MODES, action='append')
    parser.add_argument('--filament', choices=FILAMENTS, default='Generic PLA')
    parser.add_argument('--supports', action='store_true')
    parser.add_argument('--brim', action='store_true')
    parser.add_argument('--round-footprint', action='store_true', help='Verify an origin-centered disk from STL vertices, no brim/supports')
    args = parser.parse_args()
    if args.source.suffix == '.json':
        if any([args.mode, args.supports, args.brim, args.round_footprint]) or args.filament != 'Generic PLA':
            parser.error('Put per-plate modes, filaments, supports and brim inside the JSON manifest.')
        print(build_plates(args.source))
    else:
        print(build(args.source, dict.fromkeys(args.mode or MODES), args.filament, args.supports, args.brim, args.round_footprint))
