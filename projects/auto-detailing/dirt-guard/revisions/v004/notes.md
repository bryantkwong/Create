# v004 · PLA wash guard

[Recommended Balanced project](exports/guard-v004-p1p/guard-v004-p1p-balanced.3mf) · [Five profiles](exports/guard-v004-p1p/compare.md) · [Both sides](review/guard.png) · [SolidCraft](work/cad/guard.sc)

Use ordinary unfilled PLA on the P1P 0.4 mm nozzle and textured PEI plate. Bambu Studio's Generic PLA profile uses 220 °C nozzle, 65 °C bed and a 12 mm³/s limit. Check against the spool. The same guard is shown twice, in use on the left and as printed on the right. Keep the grate flat on the plate, fins upward. No supports or brim. Inspect the first layer across the bed and remove strings and sharp edges before use.

## Speed and mesh

The [MakerWorld profile](https://makerworld.com/en/models/2623126-car-wash-grit-guard#profileId-2895540) lists 3h 05m 57s and 111 g PETG with P1S primary. Its 0.28 mm layers, two walls and 15% infill informed Quick. The design is original.

| P1P Generic PLA test | Estimated time | Filament |
|---|---:|---:|
| v002 original Quick geometry and three walls | 4h 23m 04s | 156.20 g |
| v002 geometry at v004 Quick settings | 4h 07m 45s | 126.53 g |
| v004 Quick | 2h 56m 58s | 87.01 g |
| v004 Balanced | 3h 00m 40s | 85.32 g |

The first two rows are temporary control slices. At identical settings the redesign saves 70m 47s. Balanced adds 3m 42s to Quick for 0.20 mm layers and three walls. It has no bridge or overhang wall tags. Light saves only 0.32 g versus Balanced and has internal bridging.

The 246 mm disk uses 282 curved slots across 11 rows. Their narrow dimension is 5.7 mm, formerly 10.1 mm. They are longer along the arcs. Total open fraction including the 30 mm lift hole fell from 58.9% to 50.7%. Grit can settle through the grate while the mitt stays above it. This is not a fine particle filter.

The 1.88 mm deck replaces 4.4 mm. Two 2.8 mm high reinforcement rings support the deck alongside six 1.72 mm thick fins. Expect more flex and less space for sediment, with 24.64 mm clearance under the deck instead of 34 mm. Use light mitt pressure. Avoid hot water and hot-car storage with PLA.

## Check before use

Check for at least 250 mm clear inside diameter 25–27 mm above the bucket floor and 226 mm across the flat base. Bucket taper matters at this lower height. Tilt the guard to release bubbles, place fins down and confirm it sinks and stays flat. The sealed solid displaces about 73.9 g of fresh water. All five slicer weights exceed this by at least 11 g. Air trapped underneath or foaming can still lift it. Fit, buoyancy, load capacity and debris retention await physical testing.

SolidCraft CLI generated v003 and v004 uses the same native geometry. The model is one closed shell. The final mesh passed paired-edge and cross-section checks. Bambu Studio sliced all five projects with the cutter exclusion intact, about 5 mm edge clearance and no reported warnings. Blender rendered the final STL. For a new revision use tools/studio.py revise auto-detailing dirt-guard, edit the saved CAD, run work/cad/slice_guard.py and verify with check.py and inspect_slices.py. Update geometry-specific checks when dimensions change.
