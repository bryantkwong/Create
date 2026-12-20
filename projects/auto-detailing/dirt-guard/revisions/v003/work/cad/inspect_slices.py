"""Review P1P project metadata and estimate the sealed-air float threshold."""
import json, zipfile, re
from pathlib import Path

root = Path(__file__).resolve().parents[2]
files = list((root/'exports').glob('guard*/*.3mf'))
assert len(files)==5
for file in sorted(files):
    with zipfile.ZipFile(file) as z:
        settings = json.loads(z.read('Metadata/project_settings.config'))
        assert settings['filament_type']==['PETG']
        gcode=z.read('Metadata/plate_1.gcode').decode()
        plate=json.loads(z.read('Metadata/plate_1.json'))
        layers=gcode.split('; Z_HEIGHT: ')[1:]
        mass=float(re.search(r'total filament weight .*? : ([\d.]+)',gcode).group(1))
        assert mass>73.864 * 1.10, 'Insufficient mass margin, revise material distribution'
        assert abs(plate['bbox_objects'][0]['area']-23445)<150
        assert not any('; FEATURE: Overhang wall' in layer for layer in layers)
        print(file.name,mass,'g',gcode.splitlines()[9],len(layers),'layers',
              'internal bridge heights',[p.splitlines()[0] for p in layers if '; FEATURE: Bridge' in p])
