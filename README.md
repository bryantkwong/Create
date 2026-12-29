# Design

A creative workspace for photo editing, video, graphics, 3D, CAD and sound. Group jobs by product so the same brief, references and originals follow a project across apps.

## Start with a brief

Describe what you want to make. Codex reads the available context, asks focused questions, and writes the project brief for you. The brief connects priorities and constraints to design choices and acceptance checks. Each revision records what changed and how it performed. For a small edit, only the relevant questions and checks are needed.

[Briefing process](BRIEFING.md) · [Blank brief](templates/brief.md) · [Dirt guard example](projects/auto-detailing/dirt-guard/brief.md)

## Start a project

The commands below create the folders and templates. The questions happen in the Codex conversation.

Run these examples from Design with Python 3.11 or newer. Replace `camera` and `launch-film` with lowercase names separated by hyphens.

```sh
python3 tools/studio.py new camera launch-film
python3 tools/studio.py revise camera launch-film
python3 tools/studio.py revise camera launch-film --from v001
```

These create v001, v002 and a v003 based on v001. Save in the app first. Each revision copies the source work folder, skips caches and proxies, and starts fresh notes, review and export folders. Open the new copy before editing. Files linked by absolute path or symlink still point to the previous location. Check linked assets before changing them.

To free space, clean up old revisions. By default this only lists what would go:

```sh
python3 tools/studio.py clean                             # every project, keep the last 3
python3 tools/studio.py clean camera launch-film          # one project
python3 tools/studio.py clean camera launch-film --keep 5
python3 tools/studio.py clean --delete                    # delete permanently
```

Deleted revisions do not go to the Trash and are not in git. The command keeps an old revision if a script, settings file or Blender file in a remaining revision still points to it, and says which file. Reading compressed Blender files needs `zstd` (`brew install zstd`) or Python 3.14; without it the command stops and deletes nothing. It also lists briefs that link to a deleted revision. Briefs, originals, references and delivery are never touched.

```text
projects/camera/launch-film/
├── brief.md                 goals, specifications, credits and approvals
├── originals/               untouched source media shared by revisions
├── references/              mood boards, shot lists and examples
├── revisions/
│   └── v001/
│       ├── notes.md         source revision, changes and feedback
│       ├── work/            editable files grouped by medium
│       │   ├── photo/
│       │   ├── video/
│       │   ├── 3d/
│       │   ├── cad/
│       │   ├── graphics/
│       │   └── audio/
│       ├── review/          previews for comments
│       └── exports/         rendered or converted outputs
└── delivery/                approved copies grouped by revision
```

Keep editable names stable, such as `work/3d/hero.blend`. Include the revision on files that travel, such as `delivery/v003/launch-film-hero-v003-4k.mp4`. Keep large footage in originals and use relative links. Check disk space before copying large projects.

## Browse projects

From this folder, run `npm run setup` once, then `npm run dev`. This opens a web viewer at http://localhost:3000. It never changes your projects. It shows every project, its brief and revisions, and previews Markdown, images, STL (3D), 3MF slices, SolidCraft and Blender files. You can measure, cut and stress test parts, and pin notes on them for Claude Code. See [viewer/README.md](viewer/README.md).

## Shared folders

- Drop unsorted files in `inbox/` and use `scratch/` for temporary experiments. Git ignores both.
- Keep reusable assets in `library/` with source and license notes. Copy assets into a project before customizing them.
- Use `templates/starter/` as a Finder example. The script reads `templates/brief.md` and `templates/revision.md` for future jobs. Move completed projects to `archive/<product>/` after checking linked files.
- Git can track media in projects and library. Check file sizes and rights before staging. Keep a separate backup of irreplaceable originals.

## App connections

Open Design as a trusted Codex project and start a new session to load `.codex/config.toml`. Run `codex mcp list` to check discovery and `python3 tools/check_mcp.py` to test each server directly. The commands use this Mac's application paths. Update absolute paths if moving the repo.

| Server | Use | Connection |
| --- | --- | --- |
| Blender 5.2.2 | Modeling, materials, animation, video editing and rendering | Open Blender. Check the MCP for Blender sidebar connection on localhost port 9876. The bridge is pinned to 2.0.3 for add-on protocol 9. |
| LightCraft 0.23.0 | RAW development and photo adjustments | Native MCP. Check the active library and save settings or exports before closing. |
| PhotoCraft 0.24.6 | Layers, compositing, retouching and exports | Native MCP. Headless reads use Design and writes use projects. |
| SolidCraft 0.64.0 | Parametric CAD and design inspection | Native MCP with project and shared model paths allowed. |

The [ArtCraft](https://getartcraft.com/) apps can run without a window. To work in a visible window, enable AI agents in Launcher and the relevant app, then verify the active document before editing. LightCraft reports no enforced folder confinement. Blender can execute code. Use trusted scripts and keep operations inside the intended project.

For video, use Blender's Video Sequencer and keep the timeline in `work/video/`. FilmCraft requires a separate installation and connection.

Run `python3 tools/test_studio.py` to test revision behavior in a temporary directory.

### Blender and SolidCraft

Agents build models with Python scripts that run both apps in the background, so no window needs to be open. [AGENTS.md](AGENTS.md#choose-the-lead-3d-app) has the rules for choosing an app, and [tools/README.md](tools/README.md) has the shared helpers and starter scripts.

The Blender MCP is optional. It is only for live sessions where you watch or edit in an open Blender window. To set it up, install uv (`brew install uv`), run `uvx mcp-for-blender==2.0.3 install-addon`, and enable **Interface: MCP for Blender** in Blender's add-on preferences. Clients other than Codex also need the `blender` server from `.codex/config.toml` in their own settings, including `BLENDER_MCP_DISABLE_TELEMETRY=1`.

## Printing on the Bambu Lab P1P

[Design limits, profile choices and commands](P1P.md) · [Example comparison and Bambu Studio projects](projects/printing/p1p-calibration/revisions/v001/exports/xyz-v001-p1p/compare.md)

Save the SolidCraft file in the revision's work/cad folder. Run `python3 tools/p1p.py path/to/work/cad/part.sc` to slice three editable 3MF projects (balanced, strong and fast) into the revision's `exports/print-files/` folder, shared by all parts, with a plate preview and time/material comparison in `review/`. For multi-part revisions, also save `work/cad/all-parts.json` and run `python3 tools/p1p.py path/to/work/cad/all-parts.json` to output a combined multi-plate `<project>-all-parts-vNNN.3mf` project with each part on its own named plate and its recommended per-plate print settings included. Codex follows this workflow for printable parts. Manual SolidCraft saves alone do not trigger it.
