"""Export a Blender studio scene as a web-viewable .glb for the design viewer.

    blender -b scene.blend --python tools/blend_web.py -- [options]

Options (all optional):
    --out PATH          output .glb (default: <revision>/exports/web/<stem>.glb when the
                        .blend lives in a revision, else next to the .blend)
    --backdrop NAME     object to bake as studio backdrop; repeatable. Default: meshes
                        whose name looks like a set piece (cyclorama, backdrop, sweep,
                        floor, ground, podium, plinth, pedestal, table, stage, wall) or
                        that have the custom property web_backdrop = True
    --bake-res N        baked texture size in px (default 2048)
    --samples N         Cycles samples for the bake (default 512)
    --max-tris N        triangle budget for the largest subject mesh, smaller ones in proportion
                        (default 120000; 0 keeps full detail). Only the .glb is simplified
    --no-denoise        keep the raw bake (grainy below a few thousand samples)
    --no-bake           export backdrop materials as-is (no baked lighting or shadows)
    --no-draco          skip Draco mesh compression
    --studio MODE       round (default): replace large backdrops (the cyclorama sweep) with a
                        closed round infinity-cove studio, so the scene can be viewed from every
                        side; keep: export the scene's own backdrop as it is
    --studio-radius M   round studio wall radius in metres (default 1.25)
    --studio-height M   round studio height in metres (default 2.0)

What ends up in the .glb:
    * every render-visible mesh with modifiers applied, plus the scene cameras
    * backdrop meshes carry baked Cycles lighting (diffuse direct + indirect, including the
      subject's shadow) as their base colour, flagged in material extras web_baked and
      web_bake_scale (the linear multiplier undoing the 0..1 normalisation)
    * scene extras web_viewer: JSON with lights (area/point/spot/sun in glTF Y-up world
      space with radiometric intensities), world colour/strength, active camera, colour
      management (view transform, look, exposure) and render size
    * colour LUT: Blender's own view transform + look, sampled as an N^3 lattice over
      log2(scene linear) in [LUT_MIN_EV, LUT_MAX_EV], stored as zlib + base64 RGB8 in
      web_viewer.color.lut. The viewer applies exposure, then the LUT, so it shows the same
      display colours as the Cycles render (AgX looks included)
    * world environment textures are copied next to the .glb as <stem>.env.<ext>

The .blend on disk is never modified: every change happens in this headless session.
"""

from __future__ import annotations

import argparse
import base64
import ctypes
import json
import math
import re
import shutil
import sys
import tempfile
import zlib
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

BACKDROP_RE = re.compile(r"cyclo|backdrop|sweep|floor|ground|podium|plinth|pedestal|table|stage|wall|studio", re.I)

# Blender Z-up -> glTF Y-up: (x, y, z) -> (x, z, -y). A proper rotation, so a light's local
# frame carries over unchanged (Blender lights and three.js lights both face local -Z).
YUP = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="blend_web.py")
    p.add_argument("--out")
    p.add_argument("--backdrop", action="append", default=[])
    p.add_argument("--bake-res", type=int, default=2048)
    p.add_argument("--samples", type=int, default=512)
    p.add_argument("--no-bake", action="store_true")
    p.add_argument("--max-tris", type=int, default=120000)
    p.add_argument("--no-denoise", action="store_true")
    p.add_argument("--no-draco", action="store_true")
    p.add_argument("--studio", choices=["round", "keep"], default="round")
    p.add_argument("--studio-radius", type=float, default=1.25)
    p.add_argument("--studio-height", type=float, default=2.0)
    return p.parse_args(argv)


def default_out(blend: Path) -> Path:
    parts = blend.parts
    if "revisions" in parts:
        i = parts.index("revisions")
        if i + 1 < len(parts) - 1:
            return Path(*parts[: i + 2]) / "exports" / "web" / f"{blend.stem}.glb"
    return blend.with_suffix(".glb")


def log(msg: str) -> None:
    print(f"[blend_web] {msg}", flush=True)


def vec(v) -> list[float]:
    return [round(float(x), 6) for x in v]


def yup_point(p: Vector) -> list[float]:
    return vec((YUP @ p.to_4d()).to_3d())


def yup_dir(d: Vector) -> list[float]:
    return vec((YUP.to_3x3() @ d).normalized())


# ---------------------------------------------------------------- backdrop baking


def use_gpu() -> str:
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except KeyError:
        return "CPU"
    for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        devices = [d for d in prefs.devices if d.type == kind]
        if devices:
            for d in prefs.devices:
                d.use = d.type == kind
            bpy.context.scene.cycles.device = "GPU"
            return kind
    bpy.context.scene.cycles.device = "CPU"
    return "CPU"


def find_backdrops(scene: bpy.types.Scene, names: list[str]) -> list[bpy.types.Object]:
    objs = [o for o in scene.objects if o.type == "MESH" and not o.hide_render]
    if names:
        found = [o for o in objs if o.name in names]
        missing = set(names) - {o.name for o in found}
        if missing:
            raise SystemExit(f"--backdrop not found among render-visible meshes: {sorted(missing)}")
        return found
    return [o for o in objs if o.get("web_backdrop") or BACKDROP_RE.search(o.name)]


def freeze_mesh(obj: bpy.types.Object) -> None:
    """Apply modifiers so the baked UVs match the exported mesh exactly."""
    deps = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(deps), preserve_all_data_layers=True, depsgraph=deps)
    obj.modifiers.clear()
    obj.data = mesh


def simplify(objs: list[bpy.types.Object], budget: int) -> None:
    """Cut dense meshes (print-resolution sculpts) to what a screen can show. Collapse keeps detail where it curves."""
    size = {o: (o.matrix_world.to_3x3() @ o.dimensions).length if not o.dimensions.length else o.dimensions.length for o in objs}
    biggest = max(size.values(), default=0) or 1
    for o in objs:
        freeze_mesh(o)
        o.data.calc_loop_triangles()
        tris = len(o.data.loop_triangles)
        target = max(6000, int(budget * size[o] / biggest))
        if tris <= target * 1.2:
            continue
        mod = o.modifiers.new("Web simplify", "DECIMATE")
        mod.ratio = target / tris
        freeze_mesh(o)
        o.data.calc_loop_triangles()
        log(f"  simplified {o.name}: {tris:,} -> {len(o.data.loop_triangles):,} triangles")


def unwrap(obj: bpy.types.Object) -> None:
    mesh = obj.data
    uv = mesh.uv_layers.new(name="web_bake")
    mesh.uv_layers.active = uv
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def build_round_studio(scene: bpy.types.Scene, replaced: list[bpy.types.Object], subject_xy: tuple[float, float], radius: float, height: float) -> bpy.types.Object:
    """A closed infinity cove: floor curving into a round wall, curving into a dark ceiling.

    UVs are laid out by hand (u = angle, v = arc length along the profile), so the texel
    density is even over the whole room and the bake has a single wrap seam.
    """
    floor_z = min((o.matrix_world @ Vector(c)).z for o in replaced for c in o.bound_box)
    cove, top = min(0.5, radius * 0.36), min(0.4, radius * 0.25)
    # Profile in (r, z), floor centre -> floor cove -> wall -> ceiling cove -> ceiling centre.
    prof: list[tuple[float, float, bool]] = []  # (r, z, is_ceiling)
    for i in range(16):
        prof.append(((radius - cove) * i / 16, 0.0, False))
    for i in range(17):
        a = -math.pi / 2 + (math.pi / 2) * i / 16
        prof.append((radius - cove + cove * math.cos(a), cove + cove * math.sin(a), False))
    for i in range(1, 8):
        prof.append((radius, cove + (height - top - cove) * i / 8, False))
    for i in range(13):
        a = (math.pi / 2) * i / 12
        prof.append((radius - top + top * math.cos(a), height - top + top * math.sin(a), i >= 6))
    for i in range(1, 17):
        prof.append(((radius - top) * (1 - i / 16), height, True))
    arc = [0.0]
    for (r0, z0, _), (r1, z1, _) in zip(prof, prof[1:]):
        arc.append(arc[-1] + math.hypot(r1 - r0, z1 - z0))
    total = arc[-1]

    seg = 160
    cx, cy = subject_xy
    verts, faces, uvs, mats = [], [], [], []
    for j in range(seg):
        a = 2 * math.pi * j / seg
        for r, z, _ in prof:
            verts.append((cx + r * math.cos(a), cy + r * math.sin(a), floor_z + z))
    n = len(prof)
    for j in range(seg):
        j1 = (j + 1) % seg
        u0, u1 = j / seg, (j + 1) / seg
        for i in range(n - 1):
            a, b, c, d = j * n + i, j1 * n + i, j1 * n + i + 1, j * n + i + 1
            faces.append((a, d, c, b))  # wound so normals face into the room
            uvs.append([(u0, arc[i] / total), (u0, arc[i + 1] / total), (u1, arc[i + 1] / total), (u1, arc[i] / total)])
            mats.append(1 if prof[i][2] and prof[i + 1][2] else 0)
    mesh = bpy.data.meshes.new("Round Studio")
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name="web_bake")
    for poly, quad, m in zip(mesh.polygons, uvs, mats):
        poly.material_index = m
        poly.use_smooth = True
        for li, uv in zip(poly.loop_indices, quad):
            layer.data[li].uv = uv
    mesh.validate()

    src = next((s.material for o in replaced for s in o.material_slots if s.material), None)
    wall = src.copy() if src else bpy.data.materials.new("Studio wall")
    ceiling = bpy.data.materials.new("Studio ceiling")
    if not ceiling.node_tree:
        ceiling.use_nodes = True
    cb = next(nd for nd in ceiling.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
    cb.inputs["Base Color"].default_value = (0.06, 0.06, 0.06, 1)
    cb.inputs["Roughness"].default_value = 1.0
    mesh.materials.append(wall)
    mesh.materials.append(ceiling)
    obj = bpy.data.objects.new("Round Studio", mesh)
    scene.collection.objects.link(obj)
    obj["web_backdrop"] = True
    # v (arc length) where the wall blur fades in: from 25% to 55% of the studio radius, clear of the subject's shadow
    obj["web_soften"] = [0.25 * radius / total, 0.55 * radius / total]
    for o in replaced:
        o.hide_render = True  # out of the bake and the export; the .blend on disk is untouched
    return obj


def denoise(rgb: np.ndarray, wrap: bool) -> np.ndarray:
    """Clean a baked HDR image (h, w, 3) with the Open Image Denoise library inside Blender.

    Cycles does not denoise bakes, and the backdrop is one smooth gradient, where grain shows most.
    wrap: the left and right edges meet (the round studio), so pad with the far side to avoid a seam.
    """
    app = Path(bpy.app.binary_path).resolve().parents[1]
    lib = next((f for f in app.rglob("libOpenImageDenoise.*") if f.suffix in (".dylib", ".so")), None)
    if lib is None:
        raise SystemExit("Open Image Denoise not found in Blender. Use --no-denoise with many more --samples.")
    o = ctypes.CDLL(str(lib))
    ptr, size = ctypes.c_void_p, ctypes.c_size_t
    o.oidnNewDevice.restype = o.oidnNewFilter.restype = ptr
    o.oidnNewDevice.argtypes = [ctypes.c_int]
    o.oidnNewFilter.argtypes = [ptr, ctypes.c_char_p]
    o.oidnSetSharedFilterImage.argtypes = [ptr, ctypes.c_char_p, ptr, ctypes.c_int, size, size, size, size, size]
    o.oidnSetFilterBool.argtypes = [ptr, ctypes.c_char_p, ctypes.c_bool]
    o.oidnGetDeviceError.argtypes = [ptr, ctypes.POINTER(ctypes.c_char_p)]
    for fn in (o.oidnCommitDevice, o.oidnCommitFilter, o.oidnExecuteFilter, o.oidnReleaseFilter, o.oidnReleaseDevice):
        fn.argtypes = [ptr]
        fn.restype = None
    pad = min(128, rgb.shape[1] // 4) if wrap else 0
    src = np.ascontiguousarray(np.concatenate([rgb[:, -pad:], rgb, rgb[:, :pad]], axis=1) if pad else rgb, dtype=np.float32)
    dst = np.zeros_like(src)
    h, w = src.shape[:2]
    dev = o.oidnNewDevice(1)  # CPU: the GPU is busy with Cycles
    o.oidnCommitDevice(dev)
    flt = o.oidnNewFilter(dev, b"RT")
    for name, arr in ((b"color", src), (b"output", dst)):
        o.oidnSetSharedFilterImage(flt, name, arr.ctypes.data, 3, w, h, 0, 0, 0)
    o.oidnSetFilterBool(flt, b"hdr", True)
    o.oidnCommitFilter(flt)
    o.oidnExecuteFilter(flt)
    msg = ctypes.c_char_p()
    failed = o.oidnGetDeviceError(dev, ctypes.byref(msg))
    o.oidnReleaseFilter(flt)
    o.oidnReleaseDevice(dev)
    if failed or not np.isfinite(dst).all():
        raise SystemExit(f"Denoising failed: {(msg.value or b'unknown').decode()}")
    return dst[:, pad : w - pad] if pad else dst


def fill_gaps(rgb: np.ndarray) -> np.ndarray:
    """Fill texels outside the UV islands from their surroundings, so mipmaps never pull black into a seam."""
    levels = [(rgb * (m := (rgb.sum(axis=2, keepdims=True) > 0).astype(np.float32)), m)]
    while min(levels[-1][0].shape[:2]) > 1 and all(s % 2 == 0 for s in levels[-1][0].shape[:2]):
        c, w = (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2] for a in levels[-1])
        keep = np.minimum(w, 1.0)
        levels.append((c / np.maximum(w, 1e-6) * keep, keep))
    c, w = levels[-1]
    full = c / np.maximum(w, 1e-6)
    for c, w in reversed(levels[:-1]):
        full = c + full.repeat(2, axis=0).repeat(2, axis=1) * (1 - w)
    return full


def soften_wall(rgb: np.ndarray, start: float, end: float, sigma: float = 0.03) -> np.ndarray:
    """Blur the round studio beyond the floor area (v from start to end), where one-sided area lights cut a hard edge.

    The floor around the subject keeps its shadows. sigma is a fraction of the image width; u wraps around.
    """
    h, w = rgb.shape[:2]
    s = sigma * w
    tall = np.concatenate([rgb[::-1], rgb, rgb[::-1]])  # mirrored in v
    fu = np.exp(-2 * (math.pi * s * np.fft.rfftfreq(w)) ** 2)[None, :, None]
    fv = np.exp(-2 * (math.pi * s * np.fft.fftfreq(3 * h)) ** 2)[:, None, None]
    soft = np.fft.irfft2(np.fft.rfft2(tall, axes=(0, 1)) * fu * fv, s=(3 * h, w), axes=(0, 1))[h : 2 * h]
    k = np.clip(((np.arange(h) + 0.5) / h - start) / (end - start), 0, 1)
    k = (k * k * (3 - 2 * k))[:, None, None]
    return np.maximum(rgb * (1 - k) + soft * k, 0).astype(np.float32)


def bake_object(obj: bpy.types.Object, res: int, res_y: int | None = None, clean: bool = True) -> tuple[bpy.types.Image, float]:
    res_y = res_y or res
    freeze_mesh(obj)
    # Own copies of the materials so nothing shared with the subject changes.
    for slot in obj.material_slots:
        if slot.material:
            slot.material = slot.material.copy()
    if not obj.material_slots:
        obj.data.materials.append(bpy.data.materials.new(f"{obj.name} backdrop"))
    if "web_bake" not in obj.data.uv_layers:
        unwrap(obj)

    target = bpy.data.images.new(f"{obj.name}_bake_hdr", res, res_y, float_buffer=True, alpha=False)
    nodes = []
    for slot in obj.material_slots:
        mat = slot.material
        if not mat.node_tree:
            mat.use_nodes = True
        n = mat.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = target
        mat.node_tree.nodes.active = n
        nodes.append((mat, n))

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT", "COLOR"}, margin=16, use_clear=True, uv_layer="web_bake")

    px = np.empty(res * res_y * 4, dtype=np.float32)
    target.pixels.foreach_get(px)
    rgb = px.reshape(-1, 4)[:, :3]
    if clean and rgb.any():
        room = obj.name == "Round Studio"
        img3 = denoise(fill_gaps(rgb.reshape(res_y, res, 3)), wrap=room)
        if room:
            img3 = soften_wall(img3, *obj["web_soften"])
        rgb = img3.reshape(-1, 3)
    scale = float(np.percentile(rgb.max(axis=1), 99.95)) or 1.0
    lin = np.clip(rgb / scale, 0.0, 1.0)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    out = np.ones((res * res_y, 4), dtype=np.float32)
    out[:, :3] = srgb

    img = bpy.data.images.new(f"{obj.name}-baked", res, res_y, alpha=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(out.ravel())
    img.file_format = "PNG"
    img.pack()
    bpy.data.images.remove(target)

    # Replace with a plain textured material the glTF exporter understands.
    mat = bpy.data.materials.new(f"{obj.name} (baked)")
    if not mat.node_tree:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 1.0
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "web_bake"
    nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    mat["web_baked"] = True
    mat["web_bake_scale"] = scale
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    # Keep only the bake UV so the exported TEXCOORD_0 is the one the texture uses.
    for layer in [l for l in obj.data.uv_layers if l.name != "web_bake"]:
        obj.data.uv_layers.remove(layer)
    obj["web_backdrop"] = True
    return img, scale


# ---------------------------------------------------------------- scene metadata


LUT_N = 48
LUT_MIN_EV = -14.0
LUT_MAX_EV = 8.0


def color_lut(scene: bpy.types.Scene) -> dict:
    """Run a lattice of scene-linear colours through the scene's view transform and look."""
    n = LUT_N
    steps = np.exp2(np.linspace(LUT_MIN_EV, LUT_MAX_EV, n, dtype=np.float32))
    # Layout: x = b * n + r, y = g (image rows run bottom to top in Blender).
    r = np.tile(steps, n * n)
    b = np.repeat(np.tile(np.arange(n), n), n)
    g = np.repeat(np.arange(n), n * n)
    px = np.ones((n * n * n, 4), dtype=np.float32)
    px[:, 0] = r
    px[:, 1] = steps[g]
    px[:, 2] = steps[b]
    img = bpy.data.images.new("web_lut", n * n, n, float_buffer=True, alpha=False)
    img.pixels.foreach_set(px.ravel())

    vs = scene.view_settings
    exposure, gamma = vs.exposure, vs.gamma
    settings = scene.render.image_settings
    fmt, depth, mode = settings.file_format, settings.color_depth, settings.color_mode
    vs.exposure, vs.gamma = 0.0, 1.0  # the viewer applies exposure live
    settings.file_format, settings.color_depth, settings.color_mode = "PNG", "16", "RGB"
    try:
        with tempfile.TemporaryDirectory() as tmp:
            path = str(Path(tmp) / "lut.png")
            img.save_render(path, scene=scene)
            out = bpy.data.images.load(path)
            out.colorspace_settings.name = "Non-Color"
            raw = np.empty(n * n * n * 4, dtype=np.float32)
            out.pixels.foreach_get(raw)
            bpy.data.images.remove(out)
    finally:
        vs.exposure, vs.gamma = exposure, gamma
        settings.file_format, settings.color_depth, settings.color_mode = fmt, depth, mode
        bpy.data.images.remove(img)
    rgb = np.clip(np.rint(raw.reshape(-1, 4)[:, :3] * 255), 0, 255).astype(np.uint8)
    # Reorder to WebGL 3D texture order: index = (b * n + g) * n + r.
    lut = rgb.reshape(n, n, n, 3)  # [g][b][r]
    lut = np.ascontiguousarray(lut.transpose(1, 0, 2, 3))  # [b][g][r]
    data = base64.b64encode(zlib.compress(lut.tobytes(), 9)).decode("ascii")
    return {"size": n, "min_ev": LUT_MIN_EV, "max_ev": LUT_MAX_EV, "encoding": "zlib-base64-rgb8", "data": data}


def light_info(obj: bpy.types.Object) -> dict | None:
    L = obj.data
    mw = obj.matrix_world
    loc, rot, scl = mw.decompose()
    m = YUP @ Matrix.LocRotScale(loc, rot, None)
    color = vec(L.color)
    base = {
        "name": obj.name,
        "color": color,
        "position": yup_point(loc),
        "direction": yup_dir(rot @ Vector((0, 0, -1))),
        "matrix": [round(x, 6) for col in m.transposed() for x in col],  # column-major, three.js order
        "shadow": bool(getattr(L, "use_shadow", True)),
    }
    if L.type == "AREA":
        sx = L.size * scl.x
        sy = (L.size_y if L.shape in {"RECTANGLE", "ELLIPSE"} else L.size) * scl.y
        if L.shape in {"DISK", "ELLIPSE"}:  # equal-area rectangle
            sx, sy = sx * math.sqrt(math.pi) / 2, sy * math.sqrt(math.pi) / 2
        area = max(sx * sy, 1e-8)
        # Lambertian emitter: radiance = P / (pi * A), on-axis intensity = P / pi.
        return {**base, "type": "area", "width": sx, "height": sy, "power": L.energy, "radiance": L.energy / (math.pi * area), "shape": L.shape}
    if L.type == "POINT":
        return {**base, "type": "point", "power": L.energy, "intensity": L.energy / (4 * math.pi), "radius": L.shadow_soft_size}
    if L.type == "SPOT":
        return {
            **base,
            "type": "spot",
            "power": L.energy,
            "intensity": L.energy / (4 * math.pi),
            "angle": L.spot_size / 2,
            "blend": L.spot_blend,
            "radius": L.shadow_soft_size,
        }
    if L.type == "SUN":
        return {**base, "type": "sun", "irradiance": L.energy, "angle": L.angle}
    return None


def world_info(scene: bpy.types.Scene, out: Path) -> dict:
    w = scene.world
    info: dict = {"color": [0.05, 0.05, 0.05], "strength": 1.0, "environment": None}
    if not w:
        return info
    if not w.node_tree:
        info["color"] = vec(w.color)
        return info
    nodes = w.node_tree.nodes
    bg = next((n for n in nodes if n.type == "BACKGROUND"), None)
    if bg:
        info["color"] = vec(bg.inputs["Color"].default_value[:3])
        info["strength"] = float(bg.inputs["Strength"].default_value)
    env = next((n for n in nodes if n.type == "TEX_ENVIRONMENT" and n.image), None)
    if env:
        src = Path(bpy.path.abspath(env.image.filepath)).resolve()
        rot_z = 0.0
        mapping = next((n for n in nodes if n.type == "MAPPING"), None)
        if mapping:
            rot_z = float(mapping.inputs["Rotation"].default_value[2])
        if src.is_file():
            dest = out.with_name(f"{out.stem}.env{src.suffix.lower()}")
            shutil.copy2(src, dest)
            info["environment"] = {"file": dest.name, "rotation": rot_z}
        else:
            log(f"world environment image not found on disk: {src}")
    return info


def main() -> None:
    args = parse_args()
    blend = Path(bpy.data.filepath).resolve()
    if not bpy.data.filepath:
        raise SystemExit("Open a saved .blend: blender -b scene.blend --python tools/blend_web.py")
    out = Path(args.out).resolve() if args.out else default_out(blend)
    out.parent.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene

    backdrops = find_backdrops(scene, args.backdrop)
    studio = None
    if args.studio == "round" and backdrops:
        # Large set pieces (the sweep) give way to the round studio; small ones (the podium) stay.
        big = [o for o in backdrops if max(o.dimensions) >= 1.0]
        if big:
            subject = [o for o in scene.objects if o.type == "MESH" and not o.hide_render and o not in backdrops]
            pts = [o.matrix_world @ Vector(c) for o in subject for c in o.bound_box] or [Vector((0, 0, 0))]
            xy = ((min(p.x for p in pts) + max(p.x for p in pts)) / 2, (min(p.y for p in pts) + max(p.y for p in pts)) / 2)
            room = build_round_studio(scene, big, xy, args.studio_radius, args.studio_height)
            backdrops = [o for o in backdrops if o not in big] + [room]
            centre = YUP @ Vector((xy[0], xy[1], 0, 1))
            studio = {"shape": "round", "radius": args.studio_radius, "height": args.studio_height, "centre": vec(centre.to_3d()), "replaced": [o.name for o in big]}
            log(f"round studio r={args.studio_radius} m h={args.studio_height} m replaces {[o.name for o in big]}")
    log(f"backdrop: {[o.name for o in backdrops] or 'none'}")
    baked = []
    if backdrops and not args.no_bake:
        scene.render.engine = "CYCLES"
        log(f"baking on {use_gpu()} at {args.bake_res}px, {args.samples} samples")
        scene.cycles.samples = args.samples
        scene.cycles.use_denoising = False
        for obj in backdrops:
            wide = obj.get("web_backdrop") and obj.name == "Round Studio"
            img, scale = bake_object(obj, args.bake_res * 2 if wide else args.bake_res, args.bake_res, clean=not args.no_denoise)
            baked.append({"object": obj.name, "image": img.name, "scale": round(scale, 6), "denoised": not args.no_denoise})
            log(f"  baked {obj.name} (scale {scale:.4f})")

    if args.max_tris:  # after the bake, so shadows come from the full model
        bpy.context.view_layer.update()
        simplify([o for o in scene.objects if o.type == "MESH" and not o.hide_render and o not in backdrops], args.max_tris)

    lights = [i for o in scene.objects if o.type == "LIGHT" and not o.hide_render for i in [light_info(o)] if i]
    vs = scene.view_settings
    meta = {
        "version": 1,
        "source": blend.name,
        "units": "metres",
        "camera": scene.camera.name if scene.camera else None,
        "render": {"width": scene.render.resolution_x, "height": scene.render.resolution_y, "engine": scene.render.engine},
        "color": {"view_transform": vs.view_transform, "look": vs.look, "exposure": vs.exposure, "gamma": vs.gamma, "lut": color_lut(scene)},
        "world": world_info(scene, out),
        "lights": lights,
        "max_tris": args.max_tris,
        "backdrops": [o.name for o in backdrops],
        "studio": studio,
        "baked": baked,
    }
    scene["web_viewer"] = json.dumps(meta)

    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        use_active_scene=True,
        use_renderable=True,
        export_apply=True,
        export_yup=True,
        export_cameras=True,
        export_lights=False,  # carried in extras: glTF has no area lights
        export_extras=True,
        export_animations=False,
        export_image_format="AUTO",
        export_draco_mesh_compression_enable=not args.no_draco,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=16,
        export_draco_normal_quantization=12,
        export_draco_texcoord_quantization=14,
    )
    size = out.stat().st_size / 1e6
    log(f"wrote {out} ({size:.1f} MB): {len(lights)} lights, {len(baked)} baked backdrops")


if __name__ == "__main__":
    main()
