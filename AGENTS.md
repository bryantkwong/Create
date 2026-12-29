# Working in Design

## Brief every creative project

- Follow [BRIEFING.md](BRIEFING.md) for every medium. Identify the product, project and revision. Read the request, existing brief, references and relevant notes before editing. Use tools/studio.py for new projects and revisions.
- Lead a short requirements conversation before creating a new design. Ask the user a focused first round about the highest-impact gaps. Use the available question tool. Ask follow-ups only where the answers change the work. For revisions, ask about changed or unresolved requirements only. Respect explicit requests to skip questions or proceed using judgment.
- Write and maintain the project-level brief.md using templates/brief.md. Fill it in for the user. Record priorities, constraints, references, expected outputs, acceptance checks, assumptions and unresolved decisions. New explicit user instructions supersede older defaults. Preserve the reason for changes.
- Show a concise summary and link the brief before production. Resolve essential uncertainties before dependent work. If the user asks to review or approve the brief first, wait for their approval. Keep optional defaults visible and never infer approval.
- Use requirement IDs to guide design choices and check the result. Record targets, evidence, untested items and feedback in the current revision’s notes.md. Update the brief when decisions change. Never rewrite earlier revision notes.

## Choose the lead 3D app

- Pick the lead app by what defines the shape, before modeling. Record the choice and reason in the brief's design approach. Follow the user's choice if they name an app.

| Lead | Use when | Examples |
|---|---|---|
| Blender only | Form, look or motion matters and nothing has to fit to a tolerance | Characters, figurines, organic sculpts, scenes, renders, animation |
| Blender first, then SolidCraft | The visible form is organic but some features must fit, or the look is still open and a quick blockout would settle it. SolidCraft then makes the mechanical parts, or rebuilds the agreed shape with editable dimensions | Figurine with a tube bore or pegs, sculpted body on a dimensioned base |
| SolidCraft first | Dimensions, mating parts or later parameter changes define the part. Use Blender for the studio render | Brackets, bins, enclosures, adapters |

- Build with Python scripts in both apps, so any revision can be rebuilt with one command. Keep the script in `work/3d/` or `work/cad/` with dimensions as named values at the top. Start from the examples in [tools/README.md](tools/README.md), which use the shared helpers in `tools/solid.py` and `tools/blender_kit.py`. Do not copy or run code from another project or an older revision. If a helper is missing and other projects would use it, add it to the shared files without changing what the existing ones build.
- While the shape is still changing, build with `--draft` and review that. Build at full detail before measuring fits, slicing or handoff.
- After each build, run `python3 tools/solid.py check <part.sc>` and open both pictures before slicing.
- Use the SolidCraft MCP to look up commands, try a feature or inspect a design. Put what works into the build script. Use the Blender MCP only when the user asks for a live session in an open Blender window, then save the scene and copy the result into the script.
- Blender-led printable parts still follow the P1P steps below. See [Build from a Blender model](P1P.md#build-from-a-blender-model).

## Notes from the viewer

- When the user asks to work through viewer notes, run `python3 tools/viewer_notes.py <product>/<project>` first and open each note's picture. Treat the notes as feedback on the revision they are pinned on: make the changes in a new revision, following the steps above. Close each one with `--done ID` once its change is built and checked.
- The viewer's stress test (also `node tools/stress.mjs`) is an estimate. Report it as one, with what it leaves out, and keep a real load test in the acceptance checks.

## Production

- Keep originals and previous revisions intact. The only exception is `python3 tools/studio.py clean`, which keeps the last 3 revisions per project: run it only when the user asks, show its list first, and add `--delete` only once they want those revisions gone. Then fix the brief links it reports. Save new editable work under the current revision. Check linked media and the active app document before making changes.
- Use LightCraft for RAW development, PhotoCraft for layers, SolidCraft for CAD and Blender for 3D, animation and video. Use absolute paths for MCP calls. Verify whether the session is headless or connected to a window.
- Save native files before ending an app session. Record settings, dependencies and changes in notes.md. Render a preview to review and verify dimensions, color, duration or model scale as appropriate.
- Give every revision with a Blender scene a 360° three.js view: run `python3 tools/web_models.py projects/<product>/<project>` after saving the studio scene. It writes `exports/web/*.glb`, which the viewer shows as the lead tile. Revisions with only an STL use the viewer's STL model. Check it in the viewer before handoff.
- Keep exports separate from editable files. Copy approved outputs into delivery with revision names. Never publish externally without authorization.

## P1P fabrication

- Read [P1P.md](P1P.md) before modeling physical parts. Default all printable designs to the Bambu Lab P1P. Keep render-only work separate. Use SolidCraft for parametric solids and Blender for organic forms, as chosen above. Work in millimeters, Z up. Design to the stock exclusion and height limits before detailing.
- Save one oriented printable part per `work/cad/<part>.sc`, including parts modeled in Blender. After each printable revision, run `python3 tools/p1p.py <absolute-path-to-part.sc>` for each part. Generate only the three Bambu Studio projects, balanced, strong and fast, unless the user requests a subset. Whenever a printable revision has multiple parts (or multiple plates), also write `work/cad/all-parts.json` and run `python3 tools/p1p.py <absolute-path-to-work/cad/all-parts.json>` so `exports/print-files/<project>-all-parts-vNNN.3mf` is always produced with each part on its own named plate carrying its recommended per-plate print settings and filament slot. The 3MFs of every part (and the combined all-parts 3MF) go together in `exports/print-files/`, which holds nothing else: no folder per part, no STL. Choose material, supports and brim per geometry and known printer setup. Disclose any default assumptions.
- This is a required finishing step for Codex, not a background save hook. Check the plate previews and comparisons in `review/<part>-vNNN-p1p.md` and `review/<project>-all-parts-vNNN-p1p.md`, verify part dimensions and per-plate settings against the brief, and inspect warnings. Check first-layer contact, unsupported features, top surfaces, holes and load direction. Record the recommended single-part projects, the combined all-parts project, and tradeoffs in notes.md. Link the editable sources, recommended 3MFs (including `<project>-all-parts-vNNN.3mf`) and comparisons in the handoff. Never send a print automatically.
