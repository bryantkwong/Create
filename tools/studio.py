"""Create a project or copy editable work into a new revision."""
import argparse
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MEDIA = ("photo", "video", "3d", "cad", "graphics", "audio")


def folder(path):
    path.mkdir(parents=True, exist_ok=True)
    (path / ".gitkeep").touch()


def create(action, product, project, base=None):
    if not all(re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", s) for s in (product, project)):
        raise ValueError("Use lowercase letters, digits and single hyphens.")
    root = ROOT / "projects" / product / project
    revisions = root / "revisions"
    if action == "new":
        if base:
            raise ValueError("--from applies only to revise")
        root.mkdir(parents=True)
        brief = (ROOT / "templates/brief.md").read_text()
        (root / "brief.md").write_text(brief.format(product=product, project=project))
        for name in ("originals", "references", "delivery"):
            folder(root / name)
        revisions.mkdir()
        previous = None
        number = 1
    else:
        versions = {p.name: p for p in revisions.iterdir()
                    if re.fullmatch(r"v[0-9]{3,}", p.name) and p.is_dir()}
        latest = max(versions, key=lambda v: int(v[1:]))
        previous = versions.get(base or latest)
        if previous is None or not (previous / "work").is_dir():
            raise ValueError("Missing source revision or work folder")
        number = int(latest[1:]) + 1

    target = revisions / f"v{number:03}"
    target.mkdir()
    try:
        if previous:
            shutil.copytree(previous / "work", target / "work", symlinks=True,
                            ignore=shutil.ignore_patterns("*.blend[0-9]*", "cache", "proxies", "*.tmp", "*.autosave"))
        else:
            for medium in MEDIA:
                folder(target / "work" / medium)
        for name in ("review", "exports"):
            folder(target / name)
        notes = (ROOT / "templates/revision.md").read_text()
        (target / "notes.md").write_text(notes.format(
            revision=target.name, source=previous.name if previous else "originals"))
    except Exception:
        shutil.rmtree(target)
        raise
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["new", "revise"])
    parser.add_argument("product")
    parser.add_argument("project")
    parser.add_argument("--from", dest="base", metavar="v001")
    try:
        print(create(**vars(parser.parse_args())))
    except (OSError, ValueError) as error:
        parser.error(str(error))
