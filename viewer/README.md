# Design Viewer

A local, read-only web app for browsing `projects/`: every product, project, revision and file, previewed in its own format.

From the workspace root:

```sh
npm run setup        # first time only (installs viewer/ dependencies)
npm run dev          # http://127.0.0.1:5173
```

`npm run build`, `npm start` and `npm test` also work from the root. You can still run the same commands inside `viewer/`.

For a production build served by one Node process, run `npm run build && npm start`. It serves http://127.0.0.1:4173, and `PORT` overrides the port.

The app reads the workspace one level up. To point it at another workspace, set `DESIGN_ROOT=/path/to/Design`. It rescans on every request, so new revisions appear when you refresh. The ↻ button in the header and window focus also trigger a rescan.

## What it shows

- **Home.** Projects grouped by product, each with a cover image, status, current revision and counts.
- **Project.** The rendered `brief.md`, a revision timeline (current, earlier and superseded, plus "based on" lineage), and tabs for References, Originals, Delivery and All files.
- **Revision.** `notes.md`, then the Review gallery, Exports and Work files grouped by medium. In Exports, `tools/p1p.py` bundles show the parsed `compare.md` table, and the 3MF that the notes or brief mark as recommended is highlighted.
- **File page.** A full viewer with a metadata panel, the other files in the same folder (← → keys step through them), and a list of other revisions that have the same file.
- **Compare.** The same file across revisions, with a swipe slider for images.
- **⌘K.** Searches projects, revisions and every file.
- **Click any file card** to open a quick preview in a side sheet.

| Type | Preview |
|---|---|
| `.md` | Rendered with GFM tables. Relative links route inside the app. A Source toggle shows the raw text. |
| `.png` `.jpg` … | Fit, 100%, zoom (⌘ + scroll) and drag to pan |
| `.stl` | Interactive three.js view (Z up), with bounding box in mm, triangle count, wireframe and grid. Files over 30 MB ask before loading. |
| `.3mf` | The Bambu plate, top and object thumbnails, estimated time and filament, material, footprint, slicer warnings and key process settings |
| `.sc` | The SolidCraft thumbnail (when saved), parameters, feature timeline and bodies |
| `.blend` | The preview Blender embeds on save, plus the Blender version. It's read from the first compressed frame, so 20 MB files stay fast. |
| `.py` `.json` `.toml` … | Syntax highlighting, line numbers and wrap. JSON is pretty-printed. |
| video, audio, pdf | Native browser players with Range streaming |
| anything else | Metadata, plus Reveal in Finder, Open in app and Download |

The eye icon shows hidden files (`.gitkeep`, `.DS_Store`, `*.blend1` backups and caches).

## Safety

- The server binds to `127.0.0.1` only.
- Every path is confined to `<root>/projects`. The server rejects `..`, absolute paths and symlinks that escape that folder.
- The app never writes, moves or deletes files.
- The only non-GET route is **Reveal in Finder / Open in app**. It runs `/usr/bin/open` without a shell, only for same-origin requests, and only on paths that passed the same check.
- Raw files are served with `nosniff` and a sandbox CSP.

## Layout

```
server/   Hono API (scan, parsers, zip/blend thumbnails, raw Range streaming)
src/      React + Tailwind v4 + shadcn/ui (base-ui), wouter routing
          components/viewers/* one viewer per file type; STL, code, markdown and search are lazy chunks
```

`npm test` runs the server tests (path guard, parsers, scan model and HTTP). `npm run typecheck` runs the type check.
