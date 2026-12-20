# Working in Design

## Brief every creative project

- Follow [BRIEFING.md](BRIEFING.md) for every medium. Identify the product, project and revision. Read the request, existing brief, references and relevant notes before editing. Use tools/studio.py for new projects and revisions.
- Lead a short requirements conversation before creating a new design. Ask the user a focused first round about the highest-impact gaps. Use the available question tool. Ask follow-ups only where the answers change the work. For revisions, ask about changed or unresolved requirements only. Respect explicit requests to skip questions or proceed using judgment.
- Write and maintain the project-level brief.md using templates/brief.md. Fill it in for the user. Record priorities, constraints, references, expected outputs, acceptance checks, assumptions and unresolved decisions. New explicit user instructions supersede older defaults. Preserve the reason for changes.
- Show a concise summary and link the brief before production. Resolve essential uncertainties before dependent work. If the user asks to review or approve the brief first, wait for their approval. Keep optional defaults visible and never infer approval.
- Use requirement IDs to guide design choices and check the result. Record targets, evidence, untested items and feedback in the current revision’s notes.md. Update the brief when decisions change. Never rewrite earlier revision notes.

## Production

- Keep originals and previous revisions intact. Save new editable work under the current revision. Check linked media and the active app document before making changes.
- Use LightCraft for RAW development, PhotoCraft for layers, SolidCraft for CAD and Blender for 3D, animation and video. Use absolute paths for MCP calls. Verify whether the session is headless or connected to a window.
- Save native files before ending an app session. Record settings, dependencies and changes in notes.md. Render a preview to review and verify dimensions, color, duration or model scale as appropriate.
- Keep exports separate from editable files. Copy approved outputs into delivery with revision names. Never publish externally without authorization.

## P1P fabrication

- Read [P1P.md](P1P.md) before modeling physical parts. Default all printable designs to the Bambu Lab P1P. Keep render-only work separate. Use SolidCraft for parametric solids, millimeters and Z up. Design to the stock exclusion and height limits before detailing.
- Save one oriented printable part per `work/cad/<part>.sc`. After each printable revision, run `python3 tools/p1p.py <absolute-path-to-part.sc>` for each part. Generate all five Bambu Studio projects unless the user requests a subset. Choose material, supports and brim per geometry and known printer setup. Disclose any default assumptions.
- This is a required finishing step for Codex, not a background save hook. Check the preview and compare.md, verify part dimensions against the brief and inspect warnings. Check first-layer contact, unsupported features, top surfaces, holes and load direction. Record the recommended project and tradeoffs in notes.md. Link the editable source, recommended 3MF and comparison in the handoff. Never send a print automatically.
