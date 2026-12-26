# Public site

**Brief status** — Draft · **Applies to** — first version · **Last updated** — 2026-12-23

## Purpose

A website to send to friends that mirrors the local [Design Viewer](README.md): same pages, same live 3D studio. It shows the designs, not the files behind them.

## What matters most

- **Must have**: live, interactive 3D first; the last three revisions of each project; a password.
- **Prefer**: works on phones, loads quickly, fun to play with.
- **Outside scope**: print files, CAD, Blender files, notes, briefs. 
- **Tradeoff**: 3D quality wins over the number of features.

## Requirements and checks

| ID | Requirement | Priority | Source | How to check |
|---|---|---|---|---|
| W1 | Next.js app, hosted on Vercel | Must | User | `next build` passes; deployed when the user approves |
| W2 | Password needed to see the page or any 3D file | Must | User | Request page, scenes and images without the cookie |
| W3 | Only projects with a studio scene: yellow vase, blue vase, pose concepts, shelf sitter | Must | User | Manifest |
| W4 | Last three revisions per project, picked automatically | Must | User | Rerun `npm run collect` after a new revision |
| W5 | Only 3D scenes, preview images and short texts written for the site leave `projects/` | Must | User | `npm run collect` stops on any other file type |
| W6 | Mirrors the local viewer | Must | User (2026-12-24), replaces "new showcase page" | Same screens side by side |
| W7 | Usable on a phone | Should | Proposal | Check at 390 px wide |
| W8 | Asks search engines not to index it | Should | Proposal (link is for friends only) | Response header |

## References and credits

| Source | Use | Rights |
|---|---|---|
| DGAF06 sitting sculpt | Base of the vase bodies | Third-party. User says it is free and open (2026-12-23). The project briefs still say to check the license |
| Pikmin | Character | Nintendo. Labelled as unofficial fan art |

## Questions and assumptions

| Question | Default |
|---|---|
| Vercel project name and account | Ask before the first deploy |
| Include the dirt guard, pot buddy and calibration cube too? | No: the earlier choice was studio scenes only |

## Decisions and changes

| Date | Decision | Source |
|---|---|---|
| 2026-12-23 | Live 3D for the Pikmin models, password on the site, link shared with friends only | User |
| 2026-12-23 | The password and cookie secret live in environment variables, because this GitHub repo is public | Proposal |
| 2026-12-24 | The site is the viewer's own code. The first version is in `scratch/showcase-first-version/` | User: "make it mirror the current website i have locally" |
| 2026-12-24 | Download button kept, for 3D scenes, images and texts | User: "anyone can download" |
| 2026-12-23 | Copied scenes and images are not committed, like the rest of `projects/` | Existing repo rule |
| 2026-12-24 | One Next.js app replaces the Vite viewer and the separate `showcase/` folder: everything locally on port 3000, picked content on Vercel | User |
