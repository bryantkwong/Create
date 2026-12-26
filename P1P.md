# Design for the Bambu Lab P1P

**Default setup** — standard-flow 0.4 mm stainless nozzle, 1.75 mm Generic PLA, Textured PEI Plate, one part and one material per plate. Verify the physical nozzle, plate and spool before printing. These are workspace assumptions. No printer was queried.

## Fit and orientation

Bambu Lab specifies 256 × 256 × 256 mm nominal travel. Use the stock **250 mm printable height** and 256 × 256 mm plate. Keep the front-left rectangle from (0,0) to (18,28) mm clear of the part, brim and supports. Do not disable exclusions. Aim for 5 mm of edge clearance where practical. Check the actual footprint including adhesion features. Split oversized parts at accessible joints with alignment features instead of scaling a dimensioned model.

- Start with the dimensions, interfaces, load direction, temperature and appearance requirements. Use a flat, broad base on XY, Z up. The script arranges the part and preserves the chosen build orientation.
- For strength, put major tensile and bending stresses in the layer plane. Add ribs, wider roots and fillets around bosses. Avoid loading a thin tab across layer lines. More infill cannot compensate for poor orientation or PLA creep.
- Use the standard preset line widths as a guide. Two outer lines total about 0.84 mm, three lines about 1.29 mm, four about 1.74 mm. Start around 1.3 mm for ordinary walls and 1.8–2.4 mm for functional walls. Check actual paths and local thickness. Six requested loops only fit where there is room.
- Start sliding fits around 0.2–0.3 mm **per side**. A 10 mm pin with 0.2 mm radial clearance takes a 10.4 mm hole. For moving joints, start around 0.3–0.5 mm per side. Print a small fit coupon in the intended orientation and material first. Measure before compensating for shrinkage or hole error.
- Prefer downward-facing chamfers to underside fillets. Start around 45° from vertical or steeper toward vertical. Use teardrop horizontal holes, short bridges and accessible supports. Consider a 0.3 mm bottom chamfer on mating edges to reduce first-layer interference. These dimensions are trial values, not guaranteed tolerances.
- Give narrow or tall parts a brim when needed. Reorient, split or support islands. Inspect the layer preview for extrusion gaps, unsupported starts, long bridges, closed cavities trapping support and sparse roofs. Use the actual layer preview to check critical Z dimensions across presets.

## Choose a project

| Mode | Layer | Walls | Sparse infill | Top / bottom layers | Choose for |
|---|---:|---:|---|---:|---|
| Balanced | 0.20 mm | 3 | 15% gyroid | 5 / 4 | General use and first fit checks |
| Strong | 0.20 mm | 6 | 25% gyroid | 6 / 5 | Functional parts with enough section for extra walls |
| Quick | 0.28 mm | 2 | 12% grid | 4 / 3 | Rough prototypes where detail can be sacrificed |
| Light | 0.20 mm | 2 | 8% cubic | 4 / 3 | Low-load shells. Inspect wide roofs for sag |
| Fine | 0.12 mm | 3 | 15% gyroid | 7 / 6 | Curves, shallow slopes and small vertical details |

These are custom starting points based on the installed P1P Standard, Strength, Extra Draft and Fine processes. The material profile controls temperature, cooling and flow. Generic PLA uses 220 °C nozzle, 65 °C textured plate and 12 mm³/s maximum volumetric speed in the tested version. Check the actual spool range. Consider PETG for tougher or warmer applications after checking requirements. Validate loads with real prints. No strength rating is implied.

## Build from a saved SolidCraft revision

Run from Design on macOS with Bambu Studio and SolidCraft in Applications. Replace the example path with a new saved design. The example revision already has outputs.

```sh
python3 tools/p1p.py projects/printing/p1p-calibration/revisions/v001/work/cad/xyz.sc
```

- Default generates all five. For a subset, repeat `--mode balanced --mode strong`. Other options include `--filament "Bambu PLA Basic"`, `--filament "Generic PETG"`, `--supports` for automatic supports and `--brim` for an outer brim. Defaults are supports off and automatic brim.
- The tool exports an STL from the saved native file, resolves installed profiles including their inherited settings and machine templates, then calls Bambu Studio locally. It reads the sliced 3MF back and checks the printer, plate, material ID, process settings, geometry bounds and embedded toolpath. It rejects bounding boxes crossing the excluded corner even when a cutout could clear it. Check actual toolpaths in Studio.
- Open the chosen file under `exports/<part>-vNNN-p1p/` **as a project** to retain settings. See `compare.md` for estimates and warnings, and `review/` for the plate thumbnail. A thumbnail cannot verify individual layers. Confirm the selected device, plate, spool and support placement in Studio. Re-slice after any changes.
- Use `python3 tools/studio.py revise <product> <project>` before regenerating an existing output set. Keep separate parts in separate .sc files. Assemblies, multicolor jobs, custom nozzles and other plates need separate setup and validation.

### Build from a Blender model

`tools/p1p.py` only reads `.sc` files, so a Blender part needs one more step before slicing.

1. Model at 1 Blender unit = 1 mm, Z up, in the print orientation. Size bores, pegs and sockets from numbers in a script, not by eye. Model purely mechanical mating parts in SolidCraft.
2. Export each part with `kit.export_part()` from `tools/blender_kit.py`. It writes the STL in mm and stops if the mesh is open or has unexpected loose pieces.
3. Run `python3 tools/solid.py wrap <revision>/work/3d/build/part.stl`. It saves `work/cad/part.sc` and confirms that the size did not change.
4. Check the part as described below, then run `tools/p1p.py` on the `.sc`.

The wrapped `.sc` holds a mesh with no parametric history. Change the shape in Blender, then repeat steps 2 to 4, in a new revision if the part was already sliced. Name the `.blend` or build script as the editable source in notes.md. Sculpts often need `--supports` and `--brim`.

### Check a part quickly

```sh
python3 tools/solid.py check <revision>/work/cad/part.sc --size 40,25,10
python3 tools/solid.py check <revision>/work/cad/part.sc --section x=12
```

This works on any `.sc`, including wrapped Blender meshes, and takes a second or two. It reports the size, volume and any open body, compares the P1P limits and the size you expect, and saves an overall view and a cutaway in `review/`. Open both pictures. Choose a section through the bore, socket or wall that matters. Wall thickness and overhangs still need checking by eye and in the slicer preview.

## Sources

- [Bambu Lab Wiki on nominal volume, stock limits and the cutter exclusion](https://wiki.bambulab.com/en/knowledge-sharing/print-volume-limitations)
- [Bambu Studio's official BBL profiles](https://github.com/bambulab/BambuStudio/tree/master/resources/profiles/BBL). The installed profiles take precedence. Tested with Bambu Studio 02.07.01.62 under `/Applications/BambuStudio.app/Contents/Resources/profiles/BBL/`. See `machine/Bambu Lab P1P.json`, `machine/Bambu Lab P1P 0.4 nozzle.json`, their parent profiles, and P1P entries under process and filament.

### Large circular parts

For a centered, flat circular base drawn around the Z axis at X=Y=0, use `--round-footprint` only without supports or brim. This checks the radial extent of every STL vertex and the sliced first-layer bounds, reserving at least 1 mm clearance to the edges and cutter rectangle. It avoids false positives when Bambu Studio rotates the enclosing square. Still inspect the preview. The ordinary rectangular check remains the default.
