"""SolidCraft from scripts: check a part, wrap a Blender mesh as .sc, or build a parametric part.

    python3 tools/solid.py check work/cad/part.sc [--section y=0] [--size 40,25,10]
    python3 tools/solid.py wrap work/3d/build/part.stl [more.stl ...] [--replace]

check   prints size, volume and whether each body is closed, and saves a view and a cutaway in review/.
        Exits with 1 if a body is open, the part is too big for the P1P, or --size does not match.
wrap    saves work/cad/<part>.sc from a Blender STL, so tools/p1p.py can slice it, then checks the size.
        Refuses draft meshes, and never replaces a parametric design unless --replace is given.

In a build script (see tools/README.md):

    import solid
    p = solid.Params([('L', '40 mm'), ('W', 'L/2')], sys.argv[2:])     # "L=50 mm" on the command line overrides
    s = p.part()
    s.poly('Plate', 'XY', [('0', '0'), ('L', '0'), ('L', 'W'), ('0', 'W')]); s.extrude('Plate', '5 mm', 'new')
    s.save(folder / 'plate.sc')

Revisions keep using this file after they are finished. Add functions freely, but do not change what the existing ones
build, or old revisions will no longer rebuild to the same part."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile

CLI = '/Applications/SolidCraft.app/Contents/MacOS/solidcraft-cli'
PLATE, HEIGHT = 256, 250          # P1P limits in mm, see P1P.md
VIEWS = {'x': ('right', ''), 'y': ('front', ',flip'), 'z': ('top', '')}     # camera that faces each cut


def cli(*args):
    run = subprocess.run([CLI, *map(str, args)], capture_output=True, text=True)
    if run.returncode:
        raise RuntimeError(f'solidcraft-cli {args[0]} failed: {run.stderr[-1500:]}{run.stdout[-800:]}')
    return run.stdout


# ---------------------------------------------------------------- measure and look
def measure(sc):
    """{bodies: [{name, size, volume, closed, mesh}], size, min, max, params} in mm and mm3. An open body has volume 0."""
    data = json.loads(cli('eval', sc))
    bodies = [dict(name=b['name'], size=[round(q - p, 3) for p, q in zip(b['bbox']['min'], b['bbox']['max'])],
                   volume=round(b['volume_mm3'] or 0, 1), closed=b['closed'], mesh=b['measured_by'] == 'mesh')
              for b in data['bodies']]
    if not bodies:
        raise ValueError(f'{sc} has no bodies')
    lo = [min(b['bbox']['min'][i] for b in data['bodies']) for i in range(3)]
    hi = [max(b['bbox']['max'][i] for b in data['bodies']) for i in range(3)]
    return dict(bodies=bodies, min=lo, max=hi, size=[round(q - p, 3) for p, q in zip(lo, hi)],
                params={p['name']: p['value'] for p in data.get('params', [])})


def names(sc):
    """(folder, stem) for pictures of a part: the revision's review folder, or next to the file."""
    sc = Path(sc).resolve()
    rev = sc.parents[2] if len(sc.parents) > 3 else sc.parent
    if rev.parent.name == 'revisions':
        return rev / 'review', f'{sc.stem}-{rev.name}'
    return sc.parent, sc.stem


def check(sc, section=None, size=None, tolerance=0.1):
    """Measure a part and save two pictures. Returns (measurements, problems, pictures)."""
    got = measure(sc)
    if section is None:                                   # just off centre, so it never runs along a face
        section = f'y={(got["min"][1] + got["max"][1]) / 2 + 0.013:.3f}'
    m = re.fullmatch(r'([xyz])=(-?[0-9.]+)', section)
    if not m:
        raise ValueError('Give the section as x=, y= or z= and a number in mm')
    axis, at = 'xyz'.index(m[1]), float(m[2])
    if not got['min'][axis] < at < got['max'][axis]:
        raise ValueError(f'{section} misses the part, which spans {got["min"][axis]:.1f} to {got["max"][axis]:.1f} mm')
    problems = [f'{b["name"]} is not closed' for b in got['bodies'] if not b['closed']]
    if max(got['size'][:2]) > PLATE or got['size'][2] > HEIGHT:
        problems.append(f'too big for the P1P ({PLATE} x {PLATE} x {HEIGHT} mm)')
    if size and any(abs(a - b) > tolerance for a, b in zip(got['size'], size)):
        problems.append(f'expected {size} mm')
    folder, stem = names(sc)
    folder.mkdir(exist_ok=True)
    pics = [folder / f'{stem}-check-iso.png', folder / f'{stem}-check-section.png']
    view, flip = VIEWS[m[1]]
    plain = ('--no-grid', '--no-axes')
    with ThreadPoolExecutor() as pool:
        for job in [pool.submit(cli, 'snapshot', sc, '--out', pics[0], '--view', 'iso', *plain),
                    pool.submit(cli, 'snapshot', sc, '--out', pics[1], '--view', view, '--section', section + flip, *plain)]:
            job.result()
    return got, problems, pics


# ---------------------------------------------------------------- Blender mesh to .sc
def stl_size(path):
    data = Path(path).read_bytes()
    count = struct.unpack_from('<I', data, 80)[0] if len(data) > 84 else 0
    if not count or len(data) != 84 + 50 * count:
        raise ValueError(f'{path} is not a binary STL')
    lo, hi = [math.inf] * 3, [-math.inf] * 3
    for tri in struct.iter_unpack('<12x9f2x', memoryview(data)[84:]):
        for i in range(3):
            a, b, c = tri[i], tri[i + 3], tri[i + 6]
            lo[i] = min(lo[i], a, b, c)
            hi[i] = max(hi[i], a, b, c)
    return [round(q - p, 3) for p, q in zip(lo, hi)]


def wrap(stl, sc=None, replace=False):
    """Save an STL as a .sc design and confirm that its size survived. Returns (sc, measurements)."""
    stl = Path(stl).resolve(strict=True)
    if 'draft' in stl.parts:
        raise ValueError(f'{stl.name} is a draft. Build it without --draft first.')
    if sc is None:
        rev = next((p for p in stl.parents if p.parent.name == 'revisions'), None)
        if rev is None:
            raise ValueError('Put the STL in a revision, or say where to save the .sc')
        sc = rev / 'work/cad' / f'{stl.stem}.sc'
    sc = Path(sc).resolve()
    if sc.exists() and not replace and not all(b['mesh'] for b in measure(sc)['bodies']):
        raise FileExistsError(f'{sc.name} is a parametric SolidCraft design. Use --replace to overwrite it.')
    sc.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        script, new = Path(temp) / 'insert.json', Path(temp) / sc.name
        script.write_text(json.dumps(dict(commands=[dict(command='file.insert_mesh', params=dict(path=str(stl)))])))
        cli('run', script, '--save', new, '--quiet')
        got, want = measure(new), stl_size(stl)
        if any(abs(a - b) > 0.01 for a, b in zip(got['size'], want)):
            raise ValueError(f'{stl.name}: size changed from {want} to {got["size"]} mm')
        warn_if_sliced(sc)
        sc.write_bytes(new.read_bytes())
    return sc, got


def warn_if_sliced(sc):
    folder, stem = names(sc)
    if (folder / f'{stem}-p1p.md').exists():
        print(f'WARNING {sc.name} was already sliced. Its print files no longer match. Make a new revision to slice again.')


# ---------------------------------------------------------------- parametric parts
class Params:
    """Named dimensions shared by the parts of one script. Rows are (name, expression) or (name, expression, unit).

    Use unit '' for plain ratios. Expressions may use + - * / ( ) and sqrt(), and any name defined above them."""

    def __init__(self, rows, overrides=()):
        change = dict(a.split('=', 1) for a in overrides)
        unknown = set(change) - {r[0] for r in rows}
        if unknown:
            raise ValueError(f'Unknown parameter: {", ".join(sorted(unknown))}')
        self.rows = [(r[0], change.get(r[0], r[1]), *r[2:]) for r in rows]
        self.values = {}
        for name, expression, *_ in self.rows:
            self.values[name] = self(expression)

    def __call__(self, expression):
        """The number an expression stands for, such as a point on an edge to fillet."""
        return float(eval(re.sub(r'(?<=[0-9.)])\s*mm\b', '', str(expression)), {'__builtins__': {}, 'sqrt': math.sqrt}, self.values))

    def part(self):
        return Part(self)


class Part:
    """A list of SolidCraft commands for one part. Sizes and points are expressions that follow the parameters."""

    def __init__(self, params):
        self.params = params
        self.commands = [dict(command='parameters.add', params=dict(name=r[0], expression=r[1], **({'unit': r[2]} if len(r) > 2 else {})))
                         for r in params.rows]

    def do(self, command, **params):
        """Any SolidCraft command. `solidcraft-cli commands` or the MCP's list_commands names them."""
        self.commands.append(dict(command=command, params=params))

    def _point(self, point):
        zero = f'0*{next(r[0] for r in self.params.rows if len(r) < 3)}'      # a point must name a parameter to be fixed
        return [zero if str(c) == '0' else str(c) for c in point]

    def _sketch(self, name, plane, offset):
        self.do('sketch.create', plane=plane, name=f'{name} sketch', **({'offset': offset} if offset else {}))

    def _finish(self):
        self.do('sketch.solve')
        self.do('sketch.finish')

    def poly(self, name, plane, points, offset=None):
        """A closed outline."""
        self._sketch(name, plane, offset)
        self.do('sketch.line', points=[self._point(p) for p in points], closed=True)
        self._finish()

    def circle(self, name, plane, center, radius, offset=None):
        self._sketch(name, plane, offset)
        self.do('sketch.circle.center', center=self._point(center), radius=radius)
        self._finish()

    def extrude(self, name, distance, operation='join', **more):
        """Extrude the sketch made just before. operation: new, join, cut or intersect."""
        self.do('solid.extrude', distance=distance, operation=operation, name=name, **more)

    def loft(self, name, plane, first, last, offset, operation='join'):
        """Join two outlines, the second at `offset` from the plane."""
        self.poly(f'{name} start', plane, first)
        self.poly(f'{name} end', plane, last, offset)
        self.do('solid.loft', sections=[dict(sketch=f'{name} start sketch'), dict(sketch=f'{name} end sketch')], operation=operation, name=name)

    def _edges(self, points):
        return [[self.params(c) for c in p] for p in points]

    def fillet(self, name, points, radius):
        """Round the edges nearest to these points (x, y, z)."""
        self.do('solid.fillet', edges=self._edges(points), radius=radius, name=name)

    def chamfer(self, name, points, distance):
        self.do('solid.chamfer', edges=self._edges(points), distance=distance, name=name)

    def save(self, sc):
        """Build the part, save it with its command list next to it, and return its measurements.

        Nothing is saved if a feature fails, a sketch can still move, or a body is open."""
        sc = Path(sc).resolve()
        with tempfile.TemporaryDirectory() as temp:
            script, new = Path(temp) / 'build.json', Path(temp) / sc.name
            script.write_text(json.dumps(dict(commands=self.commands), indent=1))
            log = cli('run', script, '--save', new, '--results')
            if set(re.findall(r'"dof": *(\d+)', log)) - {'0'}:
                raise ValueError(f'{sc.name}: a sketch is not fully fixed by its parameters')
            for text in re.findall(r'"warning": *"([^"]+)"', log):
                print(f'{sc.name} warning: {text}')
            got = measure(new)
            for name, value in self.params.values.items():
                if not math.isclose(got['params'][name], value, rel_tol=1e-6, abs_tol=1e-6):
                    raise ValueError(f'{name} is {got["params"][name]} in SolidCraft but {value} here')
            loose = [b['name'] for b in got['bodies'] if not b['closed']]
            if loose:
                raise ValueError(f'{sc.name}: not closed: {", ".join(loose)}')
            warn_if_sliced(sc)
            sc.with_suffix('.build.json').write_bytes(script.read_bytes())
            sc.write_bytes(new.read_bytes())
        print(f'{sc.name}: {" x ".join(f"{x:.2f}" for x in got["size"])} mm, {sum(b["volume"] for b in got["bodies"]):.0f} mm3, {len(got["bodies"])} body')
        return got


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)
    sub = commands.add_parser('check')
    sub.add_argument('sc', type=Path)
    sub.add_argument('--section', help='cut plane in mm, such as y=0 (default: through the middle, seen from the front)')
    sub.add_argument('--size', help='expected width,depth,height in mm')
    sub = commands.add_parser('wrap')
    sub.add_argument('stl', type=Path, nargs='+')
    sub.add_argument('--replace', action='store_true', help='overwrite a parametric design of the same name')
    args = parser.parse_args()
    if args.command == 'wrap':
        for stl in args.stl:
            sc, got = wrap(stl, replace=args.replace)
            print(f'{sc}  {" x ".join(f"{x:.2f}" for x in got["size"])} mm{"" if all(b["closed"] for b in got["bodies"]) else "  NOT CLOSED"}')
        return 0
    got, problems, pics = check(args.sc.resolve(strict=True), args.section, [float(x) for x in args.size.split(',')] if args.size else None)
    print(f'{args.sc.name}: {" x ".join(f"{x:.2f}" for x in got["size"])} mm')
    for b in got['bodies']:
        print(f'  {b["name"]}: {b["volume"]:.0f} mm3, {"closed" if b["closed"] else "OPEN"}, {"mesh" if b["mesh"] else "parametric"}')
    for p in pics:
        print(f'  {p}')
    for p in problems:
        print(f'PROBLEM {p}')
    return 1 if problems else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, RuntimeError) as error:
        sys.exit(f'Error: {error}')
