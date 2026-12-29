# Design Viewer

A web app for browsing `projects/`, which it never changes: every product, project, revision and file, previewed in its own format. One Next.js app, two ways to run it:

| | Local site | Public site |
|---|---|---|
| Address | http://localhost:3000 | Vercel, or http://localhost:3001 to preview it |
| Shows | Everything in `projects/`, live | Only what `npm run collect` gathered |
| Access | This computer only, no password | Password |

From the workspace root:

```sh
npm run setup        # first time only (installs viewer/ dependencies)
npm run dev          # local site, http://localhost:3000
```

`npm run build && npm start` runs a faster, prebuilt local site on the same address. `npm test` runs the tests. The same commands work inside `viewer/`.

The app reads the workspace one level up. To point it at another workspace, set `DESIGN_ROOT=/path/to/Design`. It rescans on every request, so new revisions appear when you refresh. The ↻ button in the header and window focus also trigger a rescan.

## Public site

1. Choose what to show in `content/public.json`: list a project, then give each revision a name and a sentence. A listed project gets its last three revisions, and needs `exports/web/*.glb` scenes.
2. `npm run collect` copies their 3D scenes, renders and review images to `public/files/`. It never copies print files, CAD, Blender files, scripts, briefs or notes, and stops if one turns up.
3. `npm run preview` builds and serves the public site on http://localhost:3001.
4. `vercel --prod` inside `viewer/` puts it online. Use the CLI, not a GitHub connection: the gathered files are not committed.

- The password is `SITE_PASSWORD`. `COOKIE_SECRET` signs the cookie. Both go in `.env.local` (see `.env.example`) and in Vercel's environment variables. This repo is public, so never commit them. Changing either one asks everyone for the password again.
- Everything except the unlock page and the app's own code and styles needs the password. A visitor who has it can download the 3D files.
- A build on Vercel is always the public site, whatever the settings, and has no access to `projects/`.
- Size: Vercel's free plan takes up to 100 MB per CLI upload, Pro 1 GB. `collect` prints the total.
- Decisions behind it: [public-site-brief.md](public-site-brief.md).

## What it shows

- **Home.** Projects grouped by product, each with a cover image, status, current revision and counts.
- **Project.** The rendered `brief.md`, a revision timeline (current, earlier and superseded, plus "based on" lineage), and tabs for References, Originals, Delivery and All files.
- **Revision.** `notes.md`, then the Review gallery, Exports and Work files grouped by medium. The 3MFs in `exports/print-files` are grouped by part, each with its table from `review/<part>-vNNN-p1p.md` (older revisions: `compare.md` in the part's own folder), and the 3MF that the notes or brief mark as recommended is highlighted.
- **File page.** A full viewer with a metadata panel, the other files in the same folder (← → keys step through them), and a list of other revisions that have the same file.
- **Compare.** The same file across revisions, with a swipe slider for images.
- **⌘K.** Searches projects, revisions and every file.
- **Click any file card** to open a quick preview in a side sheet.

| Type | Preview |
|---|---|
| `.md` | Rendered with GFM tables. Relative links route inside the app. A Source toggle shows the raw text. |
| `.png` `.jpg` … | Fit, 100%, zoom (⌘ + scroll) and drag to pan |
| `.stl` | Interactive three.js view (Z up), with bounding box in mm, triangle count, wireframe and grid, plus [tools](#tools-for-parts). Files over 30 MB ask before loading. |
| `.3mf` | The Bambu plate, top and object thumbnails, estimated time and filament, material, footprint, slicer warnings and key process settings |
| `.sc` | The part in 3D with the same tools as `.stl` (see [Tools for parts](#tools-for-parts)), parameters, feature timeline and bodies |
| `.glb` `.gltf` | Interactive three.js scene. Files from `tools/blend_web.py` open as the Blender studio: render camera, area lights, baked backdrop and shadows, and Blender's exact view transform and look (as a colour LUT). By default the sweep is replaced with a closed round studio, so you can orbit all 360° and see the back. Orbit stays inside the room (toggle). The toolbar sets turntable speed, exposure, backdrop color, and the softboxes: how many (1–8), and the color, angle, height and power of each or of the whole rig (see below). A revision with an `exports/web/*.glb` shows it live as the lead Design tile. Other glTF files open in a neutral room. |
| `.blend` | The preview Blender embeds on save, plus the Blender version. It's read from the first compressed frame, so 20 MB files stay fast. |
| `.py` `.json` `.toml` … | Syntax highlighting, line numbers and wrap. JSON is pretty-printed. |
| video, audio, pdf | Native browser players with Range streaming |
| anything else | Metadata, plus Reveal in Finder, Open in app and Download |

The eye icon shows hidden files (`.gitkeep`, `.DS_Store`, `*.blend1` backups and caches).

## Tools for parts

Local site only. Open an `.stl` or `.sc` file.

- **Measure.** Click two points. They jump to a nearby corner of the mesh, so curves are approximate.
- **Section.** Cut along X, Y or Z, drag the cut, flip the side.
- **Stress test.** Mark what holds the part and where the load goes, enter the weight, choose which way is down and how it is printed. A spot can be round, a band (a strap or rail) or a whole face. "Can only push" is for a part that rests on something and could lift off. It takes about half a minute and shows a colour map, the bend and an estimated margin.
- **Note.** Pin a change on the model for Claude Code. `python3 tools/viewer_notes.py` lists the open ones.

360° `.glb` scenes have Note too, and a slider that pulls the named parts apart.

### What the stress test is worth

It is an estimate with plain elastic PLA: solid walls, a weak infill core, small cubes. It solves on two grids and gives no margin when they differ by more than 15%. It leaves out slow sagging, heat, knocks, screws and wall anchors, tipping and print flaws, and does not count the marked spots themselves. The limits are 20 MPa along the layers and 10 across them. The second is a guess. Infill stiffness is an estimate too.

- Checks: a cantilever within 5% of the textbook, and the duffle hook at 3.0 MPa against 2.8 in its own flat check.
- Code: `src/lib/stress/`, with no dependencies. `node tools/stress.mjs <saved test>` runs the same code from the command line.

## Blender scenes in 3D

Browsers can't read `.blend` files, so export the studio scene first:

```sh
blender -b path/to/studio-scene.blend --python tools/blend_web.py
```

This writes `<revision>/exports/web/<scene>.glb`. It takes about 7 minutes with the round studio (about 2 minutes with `--studio keep`) because it bakes the backdrop lighting in Cycles. By default (`--studio round`), large backdrops such as the cyclorama sweep are replaced with a round infinity cove (1.25 m radius, 2 m high, dark ceiling) that's baked as a whole. `--studio keep` exports the scene's own backdrop instead. Run with `--help` after `--` to see the other options (`--studio-radius`, `--studio-height`, `--backdrop NAME`, `--bake-res`, `--samples`, `--no-bake`, `--no-draco`). The `.blend` itself is never modified. Procedural bump (PLA layer lines) doesn't carry over, and the live subject has no self-shadowing.

### Lights and backdrop

- **All** turns, colors or dims the whole rig. Pick a softbox by name to set it alone. Angle 0° is at the render camera, positive to its right. Double-click a slider to reset it.
- The revision page's 3D tile has the same controls behind its sliders button. Changes last until you reload the page and never touch the file.
- Until you change something, the backdrop shows the Cycles bake. After that, `studio-light.ts` lights it live: it gathers each softbox's light and soft shadow into the backdrop's UVs from depth maps of the subject, and matches wall color and bounced light to the bake. Existing `.glb` files work without re-exporting.
- The podium keeps its own color. The subject still has no shadows on itself.

## Safety

- The local site listens on this computer only and refuses requests addressed to any other host name.
- Every path is confined to `<root>/projects`. The server rejects `..`, absolute paths and symlinks that escape that folder.
- The app never writes, moves or deletes anything in `projects/`. Notes, stress tests and exported meshes go to `scratch/viewer/<product>/<project>/<revision>/`, which git ignores. `server/drafts.ts` is the only code that writes. It takes folder names from a checked project path, refuses links and limits sizes.
- Every POST must come from the viewer's own page on this computer. **Reveal in Finder / Open in app** runs `/usr/bin/open` without a shell, only on paths that passed the same check. A `.sc` part without a current print STL is exported with `solidcraft-cli`, one at a time.
- Raw files are served with `nosniff` and a sandbox CSP.

## Layout

```
app/      Next.js pages and routes: one page for every address, the file API, the unlock page
proxy.ts  local-only check, or the password on the public site
server/   Hono API (scan, parsers, zip/blend thumbnails, raw Range streaming), local site only
src/      React + Tailwind v4 + shadcn/ui (base-ui), wouter routing
          lib/endpoints.ts decides between live and gathered data (SHOWCASE)
          components/viewers/* one viewer per file type; STL, code, markdown and search are lazy chunks
```

`npm test` runs the server tests (path guard, parsers, scan model and HTTP). `npm run typecheck` runs the type check.

### 3D view performance

- `tools/web_models.py` gives every revision with a Blender scene a light `.glb`: denoised backdrop, largest mesh cut to about 120,000 triangles (`blend_web.py --max-tris`, 0 for full detail). Print files are not touched.
- The 3D viewers draw only when something changes. The studio view also asks for the fast GPU, lowers its resolution while moving if frames run slow, and starts at standard resolution when the browser has no GPU.
- Baking uses the first GPU Blender finds (Metal, OptiX, CUDA, HIP, oneAPI), else the CPU.
