# Auto detailing · Five-gallon bucket dirt guard

**Status** — Draft for review · **Current design** — [v004](revisions/v004/notes.md) · **Updated** — Dec 14, 2026

## Purpose

Design a removable insert for a Home Depot five-gallon wash bucket. During a car wash, the user should be able to rinse a mitt against the grate, lift it away from settled dirt and remove the insert for cleaning. The design should print quickly on the user's Bambu Lab P1P using PLA.

**The main decision is where the dirt should end up.** The current grate lets grit settle below the mitt. Capturing debris on top for removal would require a different collection surface. A finer screen could retain more particles but also hold abrasive grit against the mitt and take longer to rinse.

## Priorities and boundaries

- **Required by the user** — Home Depot five-gallon bucket, P1P, PLA, a shorter print and a more closed mesh than the earlier guard.
- **Proposed priorities** — Keep the mitt off sediment, remain seated, avoid snagging, then minimize time and filament. Confirm the stiffness versus speed tradeoff before changing the deck again.
- **Current design choices** — One piece, no hardware, no supports, no brim and a central finger opening. These choices can change if the use case calls for it.
- **Operating assumptions** — Ordinary unfilled PLA, cool water, light mitt pressure, a 0.4 mm nozzle and textured PEI. Avoid hot water and hot-car storage. Heavy scrubbing, fine filtration and hot-water performance have not been validated.

## Requirements and evidence

| ID | Goal and source | Proposed acceptance check | Current evidence |
|---|---|---|---|
| R1 | Fit the user's bucket and lift out easily. User requirement. | Measure the narrowest internal span at deck height and across the base. Test insertion, seating and removal without forcing or rocking. | 246 mm outer diameter. Proposed minimum clearance envelope is 250 mm inside at 25–27 mm above the floor and 226 mm across the flat base. Actual bucket unmeasured. |
| R2 | Keep the mesh more closed while allowing wash water to drain. User requirement. | Compare slot width and open area with v002. Rinse a clean test mitt over a bucket with visible sediment and check for retained grit, pooling and snagging. | 282 curved slots in 11 rows. Narrow dimension fell from 10.1 to 5.7 mm. Open area fell from 58.9% to 50.7% including the lift hole. Mesh checked digitally. Wash test pending. |
| R3 | Reduce print time without sacrificing useful quality. User requirement. | Compare the same printer, PLA and process. Aim near three hours pending a firm limit. Inspect the finished deck and test normal mitt pressure. | At identical Quick settings, v002 took an estimated 4h 07m 45s and v004 2h 56m 58s. Estimated saving of 70m 47s. Physical stiffness untested. |
| R4 | Print with PLA on the P1P. User requirement. | Confirm printer, material, build plate, actual first-layer footprint, toolpaths and slicer warnings. | All five Generic PLA projects sliced with about 5 mm edge clearance. Verify the actual spool, nozzle and plate before printing. |
| R5 | Stay submerged and stable. Proposed functional requirement. | Tilt to release bubbles, set fins down and check that the guard remains seated through repeated mitt strokes in the intended wash solution. | Estimated displacement is about 73.9 g of water. Balanced uses an estimated 85.32 g PLA. Trapped air can still cause lift. Water test pending. |
| R6 | Remove and clean without damaging the mitt. Proposed functional requirement. | Check finger access, rinse both sides, inspect the rim and rub a spare mitt over the deck for snags. | 30 mm lift opening. Physical review pending. |

## Design approach

The deck prints flat with six fins pointing upward. Flip it over for use. A 1.88 mm deck and shorter 24.64 mm fins save plastic and time. Two underside rings reinforce the thinner deck. Compared with the 4.4 mm deck and 34 mm fins in v002, the new design may flex more and leaves less room for sediment. Overall height is 26.52 mm.

[View the top and underside](revisions/v004/review/guard.png) · [View print orientation](revisions/v004/review/guard-v004-p1p.png)

**First check before another print** — Rotate a 250 mm cardboard strip horizontally through the center at 25–27 mm above the bucket floor. Check both directions and the seating area for ribs or a raised center. If it binds, measure the narrowest span before changing the rim. A strip only screens for obvious fit problems.

## References

- [Harbor Freight GRANT’S 58495](https://www.harborfreight.com/auto-detailing-dirt-guard-35-to-7-gallon-bucket-insert-58495.html) informs the rinse and removal use case. Its advertised compatibility does not verify this bucket’s dimensions.
- [Shopping examples](https://www.google.com/search?udm=28&q=dirt+guard+bucket) provide visual context for removable inserts.
- [MakerWorld profile 2895540](https://makerworld.com/en/models/2623126-car-wash-grit-guard#profileId-2895540) informed the Quick settings. Its listed 3h 05m 57s and 111 g use a P1S profile with PETG. Use the controlled PLA comparison in R3 to assess the redesign.

## Deliverables and review

| Output | Purpose |
|---|---|
| [SolidCraft model](revisions/v004/work/cad/guard.sc) and [STL](revisions/v004/exports/guard-v004-p1p/guard-v004-p1p.stl) | Editable source and printable mesh |
| [Blender scene](revisions/v004/work/3d/guard.blend) and [render](revisions/v004/review/guard.png) | Inspect both sides of the same part |
| [Bambu Studio projects and estimates](revisions/v004/exports/guard-v004-p1p/compare.md) | Compare Quick, Balanced, Light, Strong and Fine |
| [Revision notes](revisions/v004/notes.md) | Reproduction steps, tests and limitations |

**Current recommendation** — [Balanced](revisions/v004/exports/guard-v004-p1p/guard-v004-p1p-balanced.3mf) gives 0.20 mm layers and three walls in an estimated 3h 00m 40s. [Quick](revisions/v004/exports/guard-v004-p1p/guard-v004-p1p-quick.3mf) saves 3m 42s if three hours is a hard ceiling on the estimate.

## Questions before the next design change

1. Should dirt settle below the grate, collect on top for removal, or pass through a removable screen? This determines the opening geometry and cleaning method.
2. Is a three-hour estimate a hard limit, or can the print take longer for a stiffer deck? How firmly will the mitt be pressed?
3. What are the actual bucket spans at the deck and base? Are there ribs or a raised center that could interfere with the fins?

## Decision history

| Revision | Decision | Reason |
|---|---|---|
| v001–v002 | PETG prototype and revised wall settings | Initial material assumption and flotation risk |
| v003 | Narrower slots, thinner deck, two reinforcing rings and shorter fins | User requested a faster print with a more closed mesh |
| v004 | PLA replaces the original PETG assumption | User specified PLA. All five profiles were regenerated. |

**Acceptance** — Digital model and slicer checks are complete. Bucket fit, immersion, stiffness and grit handling still need physical testing. No final approval or delivery has been recorded.
