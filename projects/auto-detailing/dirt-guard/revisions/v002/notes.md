# v002 · Dirt guard for a five-gallon wash bucket

[Both sides](review/guard.png) · [Editable SolidCraft file](work/cad/guard.sc) · [Print comparison](exports/guard-v002-p1p/compare.md)

## Fit before printing

The bucket's actual inside diameter is unverified. Measure in two directions, including any inward deformation. A quick check is to rotate a 250 mm (9.84 inch) cardboard strip horizontally across the center, 34–38 mm above the floor. It should rotate without bending. The support tips span just over 222 mm, so check for at least 226 mm of unobstructed bottom and a reasonably flat seat. Ensure any raised center mark clears the vanes, which start 17 mm from center. A larger bucket allows more movement around the rim.

## Geometry

Same geometry as v001. The 246 mm disk has a 4.4 mm deck and six 94 × 2.6 × 34 mm radial fins placed under 3 mm spokes. The fins hold the deck up and are intended to limit recirculation. There is no one-way valve. Eight rings with 12 through 54 apertures in steps of six provide 264 drains. Approximately 59% of the deck is open including the 30 mm lift hole. The center opening lets a finger hook under the hub.

One part shown twice in the Blender review, left as used, right as printed. Orange is illustrative. Print flat on the grate with fins upward. Remove strings and smooth any burrs around the openings before rubbing a mitt across the surface. In use, submerge edge-first to release air, set fins down and check it sits flat. Rinse beneath it after washing.

## Print and validation

Use [Balanced PETG](exports/guard-v002-p1p/guard-v002-p1p-balanced.3mf) for normal use. Choose Quick to shorten the first trial. Verify 0.4 mm nozzle, dry PETG and textured PEI before printing. No supports or brim. Clean the bed and monitor first-layer adhesion over the wide grate. Do not auto-orient it.

The sealed geometry displaces about 136 g of fresh water, excluding external bubbles. Quick gains a third wall and Light uses denser infill in the small space between two walls. The aim is to avoid a buoyant print while retaining the full grate. Slicer weights are estimates. Verify the finished guard sinks and stays down before use. Printed strength, bucket fit and sediment performance have not been physically tested.

SolidCraft CLI 0.64.0 built the recipe in an isolated process. The original open calibration design was left alone. The saved model exposes Deck, Sump, Lift and Diameter. Diameter adjusts only the rim around the fixed drain array. Larger changes require a new layout. The plate is already near the P1P width limit.

For future revisions use tools/studio.py revise auto-detailing dirt-guard. In the new revision save the edited guard.sc and run work/cad/slice_guard.py instead of the generic defaults. Run check.py and inspect_slices.py from work/cad for this geometry. generate.py recreates the original JSON recipe, so avoid running it over custom recipe edits. The Blender scene is a static review of v001 geometry, unchanged for v002.
