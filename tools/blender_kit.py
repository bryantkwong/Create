"""Shared helpers for Blender build and render scripts. Runs inside Blender. See tools/README.md for examples.

    import sys; from pathlib import Path
    REV = next(p for p in Path(__file__).resolve().parents if p.parent.name == 'revisions')
    sys.path.insert(0, str(REV.parents[4] / 'tools')); import blender_kit as kit

Three groups: options and drafts, sculpting and export (1 Blender unit = 1 mm), and the studio look (metres).

Revisions keep using this file after they are finished. Add functions freely, but do not change what the existing ones
build or how they look, or old revisions will no longer rebuild to the same result."""
import argparse
import math
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector
import numpy as np

FAR = 4.0          # sculpt fields are only accurate within this many mm of the surface


# ---------------------------------------------------------------- options and drafts
def options(*places, **settings):
    """Script arguments after `--`: required places by name, optional settings with defaults, and --draft."""
    parser = argparse.ArgumentParser(prog='script.py --')
    for name in places:
        parser.add_argument(name)
    for name, default in settings.items():
        parser.add_argument('--' + name.replace('_', '-'), type=type(default), default=default)
    parser.add_argument('--draft', action='store_true', help='coarse and quick, for looking at the shape only')
    return parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])


def build_dir(folder, draft):
    """Where to write. Drafts get their own `draft` folder, which tools/solid.py wrap refuses."""
    folder = Path(folder).resolve() / ('draft' if draft else '')
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def voxel(size, draft):
    """Voxel size in mm: twice as coarse in a draft, about 8 times fewer voxels."""
    return size * 2 if draft else size


def empty():
    """Start from an empty scene."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---------------------------------------------------------------- sculpting with distance fields (mm)
def smin(a, b, k):
    """Union of two fields with a soft blend about k mm wide. Above FAR (4 mm) the blend starts to show creases."""
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    """Intersection with a soft blend. smax(a, -b, k) cuts b out of a."""
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.maximum(a, b) + h * h * k * 0.25


class Grid:
    """A block of space from lo to hi (mm). Shapes are fields on it: negative inside, positive outside, in mm."""

    def __init__(self, lo, hi, vox):
        self.v = vox
        self.lo = np.floor(np.array(lo) / vox).astype(int)
        self.n = np.ceil(np.array(hi) / vox).astype(int) - self.lo + 1

    def new(self):
        return np.full(tuple(self.n), FAR, np.float32)

    def box(self, a, b):
        """(slices, points) for the part of the grid between two corners."""
        a = np.clip(np.floor(np.array(a) / self.v).astype(int) - self.lo, 0, self.n)
        b = np.clip(np.ceil(np.array(b) / self.v).astype(int) - self.lo + 1, 0, self.n)
        ax = [((self.lo[i] + np.arange(a[i], b[i])) * self.v).astype(np.float32) for i in range(3)]
        return tuple(slice(p, q) for p, q in zip(a, b)), np.stack(np.meshgrid(*ax, indexing='ij'), -1)

    def cone(self, F, a, b, ra, rb):
        """Add a rounded cone from a (radius ra) to b (radius rb)."""
        a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
        m = max(ra, rb) + FAR
        s, P = self.box(np.minimum(a, b) - m, np.maximum(a, b) + m)
        ab = b - a
        h = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
        F[s] = np.minimum(F[s], np.linalg.norm(P - a - h[..., None] * ab, axis=-1) - (ra + (rb - ra) * h))

    def ellipsoid(self, F, center, radii, axes=np.eye(3)):
        c = np.asarray(center, np.float32)
        m = max(radii) + FAR
        s, P = self.box(c - m, c + m)
        q = np.stack([(P - c) @ np.asarray(a, np.float32) / r for a, r in zip(axes, radii)], -1)
        F[s] = np.minimum(F[s], np.clip((np.linalg.norm(q, axis=-1) - 1) * min(radii), None, FAR))

    def limb(self, F, points, r0, r1):
        """Add a smooth tube through the points, tapering from r0 to r1."""
        c = spline(points)
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
        r = r0 + (r1 - r0) * s / s[-1]
        for i in range(len(c) - 1):
            self.cone(F, c[i], c[i + 1], r[i], r[i + 1])

    def cut_bore(self, F, r, floor, center=(0, 0)):
        """Cut a vertical hole of radius r from the top down to z = floor."""
        x, y = center
        s, P = self.box((x - r - 3, y - r - 3, floor - 3), (x + r + 3, y + r + 3, (self.lo[2] + self.n[2]) * self.v))
        F[s] = np.maximum(F[s], -np.maximum(np.hypot(P[..., 0] - x, P[..., 1] - y) - r, floor - P[..., 2]))

    def cut_below(self, F, z):
        """Cut flat at height z, for a base that sits on the plate."""
        s, P = self.box((-1e6,) * 3, (1e6, 1e6, z))
        F[s] = np.maximum(F[s], z - P[..., 2])

    def from_mesh(self, ob):
        """The field of an existing closed mesh object, such as a supplied sculpt."""
        import openvdb as vdb
        me = ob.data
        me.calc_loop_triangles()
        P = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', P)
        T = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get('vertices', T)
        M = np.array(ob.matrix_world)
        P = P.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
        g = vdb.FloatGrid.createLevelSetFromPolygons(P, triangles=T.reshape(-1, 3), halfWidth=FAR / self.v,
                                                     transform=vdb.createLinearTransform(voxelSize=self.v))
        F = self.new()
        g.copyToArray(F, ijk=tuple(int(i) for i in self.lo))
        return F

    def mesh(self, name, F):
        """Turn a field into a closed mesh object. Shapes that reach the edge of the grid are cut flat there."""
        import openvdb as vdb
        F = F.copy()
        for i in range(3):
            s = [slice(None)] * 3
            s[i] = [0, -1]
            F[tuple(s)] = 1.0
        g = vdb.FloatGrid(1.0)
        g.copyFromArray(F, ijk=(0, 0, 0), tolerance=0.0)
        P, T, Q = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
        me = bpy.data.meshes.new(name)
        me.from_pydata((np.asarray(P, float) * self.v + self.lo * self.v).tolist(), [], np.asarray(T).tolist() + np.asarray(Q).tolist())
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        if bm.calc_volume(signed=True) < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        me.shade_smooth()
        return link(bpy.data.objects.new(name, me))


def spline(points, n=14):
    """Smooth curve through the points (Catmull-Rom)."""
    p = np.array(points, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * (2 * p[i] + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t * t
                              + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    return np.array(out + [p[-2]])


# ---------------------------------------------------------------- mesh report and export (mm)
def report(ob):
    """Size, volume, open edges and separate pieces of a mesh object as it will be exported."""
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    P = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', P)
    M = np.array(ob.matrix_world)
    P = P.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
    E = np.empty(len(me.edges) * 2, np.int64)
    me.edges.foreach_get('vertices', E)
    a, b = E.reshape(-1, 2).T
    L = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get('edge_index', L)
    label = np.arange(len(P))                     # connected pieces: spread the lowest vertex number
    while (label[a] != label[b]).any():
        low = np.minimum(label[a], label[b])
        np.minimum.at(label, label[a], low)
        np.minimum.at(label, label[b], low)
        while (label[label] != label).any():
            label = label[label]
    bm = bmesh.new()
    bm.from_mesh(me)
    volume = bm.calc_volume(signed=True) * np.linalg.det(M[:3, :3])
    bm.free()
    out = dict(name=ob.name, size=(P.max(0) - P.min(0)).round(3).tolist(), min=P.min(0).round(3).tolist(), max=P.max(0).round(3).tolist(),
               volume_mm3=round(float(volume), 1), triangles=sum(len(f.vertices) - 2 for f in me.polygons),
               open_edges=int((np.bincount(L, minlength=len(me.edges)) != 2).sum()), pieces=int(len(np.unique(label[np.unique(E)]))))
    ev.to_mesh_clear()
    return out


def export_part(ob, path, pieces=1):
    """Write one printable part as STL in mm, Z up, and return its report.

    Stops if the mesh is open, inside out, or has a different number of separate pieces than expected
    (pieces=None allows any number)."""
    bpy.context.view_layer.update()
    r = report(ob)
    if r['open_edges']:
        raise ValueError(f'{ob.name}: {r["open_edges"]} edges are open or shared by more than two faces')
    if r['volume_mm3'] <= 0:
        raise ValueError(f'{ob.name}: faces point inwards')
    if pieces is not None and r['pieces'] != pieces:
        raise ValueError(f'{ob.name}: {r["pieces"]} separate pieces, expected {pieces}')
    hidden, ob.hide_viewport = ob.hide_viewport, False
    ob.hide_set(False)
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.stl_export(filepath=str(path), export_selected_objects=True, apply_modifiers=True,
                          global_scale=1.0, use_scene_unit=False, forward_axis='Y', up_axis='Z')
    ob.hide_viewport = hidden
    print(f'PART {Path(path).name}: {" x ".join(f"{x:.2f}" for x in r["size"])} mm, {r["volume_mm3"]:.0f} mm3, {r["triangles"]} triangles', flush=True)
    return r


# ---------------------------------------------------------------- studio look (metres, parts in mm under assembly())
COLORS = dict(blue=(.012, .12, .62), yellow=(.86, .46, .035), orange=(.80, .20, .015), green=(.028, .15, .078),
              white=(.86, .86, .84), black=(.012, .012, .012), brown=(.13, .062, .026))


def simple(name, rgb, rough=0.5, sss=0.0, trans=0.0):
    """Plain material. sss for leaves and wax, trans=1 for glass."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    if sss:
        b.inputs['Subsurface Weight'].default_value = sss
        b.inputs['Subsurface Radius'].default_value = (0.002, 0.004, 0.001)
    if trans:
        b.inputs['Transmission Weight'].default_value = trans
    return m


def pla(name, rgb, rough=0.62, layer=0.2):
    """Matte PLA with layer lines along the part's own Z. rgb is a colour or a name from COLORS."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    bsdf = n['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*(COLORS[rgb] if isinstance(rgb, str) else rgb), 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Specular IOR Level'].default_value = 0.35
    tc = n.new('ShaderNodeTexCoord')
    wave = n.new('ShaderNodeTexWave')
    wave.wave_type, wave.bands_direction, wave.wave_profile = 'BANDS', 'Z', 'SIN'
    wave.inputs['Scale'].default_value = 2 * math.pi / (20 * layer)      # one band per layer
    wave.inputs['Distortion'].default_value = 0.0
    noise = n.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 3.0
    mix = n.new('ShaderNodeMix')
    mix.data_type = 'FLOAT'
    mix.inputs['Factor'].default_value = 0.08
    bump = n.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.22
    bump.inputs['Distance'].default_value = 0.00004
    l.new(tc.outputs['Object'], wave.inputs['Vector'])
    l.new(tc.outputs['Object'], noise.inputs['Vector'])
    l.new(wave.outputs['Fac'], mix.inputs['A'])
    l.new(noise.outputs['Fac'], mix.inputs['B'])
    l.new(mix.outputs['Result'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def shade(ob, mat, smooth=True):
    """Give an object one material. Use smooth=False for flat-sided CAD parts."""
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    if ob.type == 'MESH':
        ob.data.shade_smooth() if smooth else ob.data.shade_flat()
    return ob


def assembly(name='assembly', location=(0, 0, 0.014), yaw=0.0, scale=0.001):
    """Parent for parts modelled in mm. The default location is the top of the podium."""
    root = link(bpy.data.objects.new(name, None))
    root.scale = (scale,) * 3
    root.location = location
    root.rotation_euler.z = math.radians(yaw)
    return root


def load_stl(path, name, mat, parent=None, smooth=False):
    bpy.ops.wm.stl_import(filepath=str(path), forward_axis='Y', up_axis='Z')
    ob = bpy.context.active_object
    ob.name = name
    ob.parent = parent
    return shade(ob, mat, smooth)


def append(blend, names):
    """Bring named objects in from another .blend. Returns {name: object}."""
    with bpy.data.libraries.load(str(blend), link=False) as (src, dst):
        missing = set(names) - set(src.objects)
        if missing:
            raise ValueError(f'{blend} has no {", ".join(sorted(missing))}')
        dst.objects = list(names)
    return {o.name: link(o) for o in dst.objects}


def cylinder(name, base, axis, r, h, mat, bevel=0.0, parent=None):
    """A cylinder of height h that starts at base and points along axis."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=r, depth=h)
    ob = bpy.context.active_object
    ob.name = name
    ax = Vector(axis).normalized()
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(ax)
    ob.location = Vector(base) + ax * (h / 2)
    if bevel:
        _bevel(ob, bevel, 6)
    shade(ob, mat)
    ob.parent = parent
    return ob


def _bevel(ob, width, segments):
    md = ob.modifiers.new('Bevel', 'BEVEL')
    md.width, md.segments, md.limit_method = width, segments, 'ANGLE'


def cyclorama():
    """Seamless curved backdrop. tools/web_models.py recognises it by name."""
    R = 0.7
    prof = [(y, 0.0) for y in (-3.0, -1.5, -0.6, 0.0)]
    prof += [(math.sin(a) * R, R - math.cos(a) * R) for a in (math.radians(90 * k / 24) for k in range(1, 25))]
    prof += [(R, 1.5), (R, 3.0)]
    bm = bmesh.new()
    left, right = ([bm.verts.new((x, y + 0.35, z)) for y, z in prof] for x in (-4.0, 4.0))
    for j in range(len(prof) - 1):
        bm.faces.new((left[j], right[j], right[j + 1], left[j + 1]))
    me = bpy.data.meshes.new('Cyc')
    bm.to_mesh(me)
    bm.free()
    return shade(link(bpy.data.objects.new('Cyclorama', me)), simple('Cyclorama', (0.60, 0.58, 0.55), rough=0.9))


def podium(radius=0.095):
    """Round stand, 14 mm high, top at z = 0.014."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=192, radius=radius, depth=0.014, location=(0, 0, 0.007))
    ob = bpy.context.active_object
    ob.name = 'Podium'
    _bevel(ob, 0.0025, 8)
    shade(ob, simple('Podium', (0.86, 0.84, 0.80), rough=0.35))
    return ob


def aim(ob, location, target):
    """Move a light or camera and point it at the target."""
    ob.location = location
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = (Vector(target) - Vector(location)).to_track_quat('-Z', 'Y')
    return ob


def area(name, location, target, size, power, color=(1, 1, 1)):
    """Square softbox."""
    li = bpy.data.lights.new(name, 'AREA')
    li.energy, li.color, li.shape = power, color, 'RECTANGLE'
    li.size = li.size_y = size
    return aim(link(bpy.data.objects.new(name, li)), location, target)


def studio(scale=1.0, target=(0.0, 0.0, 0.075), radius=None):
    """The shared look: backdrop, podium, four softboxes and a dim room.

    scale 1 suits an object about 13 cm tall. Use 2 for one twice as big: lights move out and grow to match."""
    cyclorama()
    podium(0.095 * scale if radius is None else radius)
    t = Vector(target) * scale
    for name, at, size, power, color in (('Key', (-0.55, -0.45, 0.55), 0.7, 22, (1.0, 0.96, 0.9)), ('Fill', (0.65, -0.35, 0.25), 1.0, 6, (0.92, 0.95, 1.0)),
                                         ('Rim', (0.25, 0.55, 0.6), 0.5, 14, (1, 1, 1)), ('Top', (0.0, 0.0, 0.9), 0.8, 5, (1, 1, 1))):
        area(name, Vector(at) * scale, t, size * scale, power * scale ** 2, color)
    w = bpy.data.worlds.new('World')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.85, 0.85, 0.85, 1)
    bg.inputs['Strength'].default_value = 0.04


def camera(location, target, lens=70, fstop=None, focus=None):
    """Create or move the scene camera. fstop turns on depth of field, focused on `focus` or the target."""
    scn = bpy.context.scene
    ob = scn.camera
    if ob is None:
        ob = scn.camera = link(bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera')))
        ob.data.sensor_width = 36
    aim(ob, location, target)
    ob.data.lens = lens
    ob.data.dof.use_dof = fstop is not None
    if fstop is not None:
        ob.data.dof.aperture_fstop = fstop
        ob.data.dof.focus_distance = (Vector(focus or target) - Vector(location)).length
    return ob


def render_setup(width=1200, height=900, samples=64, exposure=-0.7, draft=False):
    """Cycles on the GPU with the shared colour settings. A draft renders at half size with 16 samples."""
    scn = bpy.context.scene
    r = scn.render
    r.engine = 'CYCLES'
    r.resolution_x, r.resolution_y = (width // 2, height // 2) if draft else (width, height)
    r.resolution_percentage = 100
    r.image_settings.file_format = 'PNG'
    scn.cycles.samples = 16 if draft else samples
    scn.cycles.use_denoising = scn.cycles.use_adaptive_sampling = True
    scn.view_settings.view_transform = 'AgX'
    scn.view_settings.look = 'AgX - Punchy'
    scn.view_settings.exposure = exposure
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scn.cycles.device = 'GPU'
    except Exception as error:
        print('GPU unavailable, using the CPU:', error)


def save_scene(rev, name):
    """Save the lit scene where tools/web_models.py looks for it. Call it once the hero camera is set."""
    rev = Path(rev)
    path = rev / 'exports/renders' / f'studio-scene-{name}-{rev.name}.blend'
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path))
    return path


def shoot(path):
    """Render the current camera to a PNG."""
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    bpy.context.scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    print('RENDERED', path, flush=True)
    return Path(path)
