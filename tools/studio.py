"""Create a project, copy editable work into a new revision, or clean up old revisions."""
import argparse
import re
import shutil
import subprocess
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


def versions_of(root):
    """Revision folders of one project, oldest first."""
    found = [p for p in (root / "revisions").iterdir()
             if re.fullmatch(r"v[0-9]{3,}", p.name) and p.is_dir() and not p.is_symlink()]
    return sorted(found, key=lambda p: int(p.name[1:]))


def contents(file):
    """File bytes, unpacked if zstd-compressed, as Blender saves by default."""
    data = file.read_bytes()
    if not data.startswith(b"\x28\xb5\x2f\xfd"):
        return data
    try:
        from compression import zstd  # Python 3.14
        return zstd.decompress(data)
    except ImportError:
        pass
    if not shutil.which("zstd"):
        raise ValueError(f"Install zstd to check what {file} links to; nothing was deleted")
    done = subprocess.run(["zstd", "-dc", str(file)], capture_output=True)
    if done.returncode:
        raise ValueError(f"Cannot read {file}; nothing was deleted")
    return done.stdout


def references(revision):
    """(project, version) pairs that a revision's scripts, settings and Blender files point to."""
    own = revision.parents[1].name
    for file in revision.rglob("*"):
        if file.suffix not in (".py", ".json", ".sh", ".blend") or not file.is_file():
            continue
        data = contents(file)
        for m in re.finditer(rb"revisions/(v[0-9]{3,})", data):  # literal start: fast on large files
            project = re.search(rb"([a-z0-9-]+)/$", data[max(0, m.start() - 200):m.start()])
            yield project[1].decode() if project else own, m[1].decode(), file
        for version in re.findall(rb"\.\./(v[0-9]{3,})/", data):
            yield own, version.decode(), file


def clean(product=None, project=None, keep=3, delete=False):
    """List, or with delete=True remove, all but the newest revisions.

    Returns (old, used): folders removed or to remove, and {folder: file that still points to it}.
    A revision that any remaining revision points to is kept.
    """
    if keep < 1:
        raise ValueError("--keep must be at least 1")
    projects = ROOT / "projects"
    roots = sorted(p.parent for p in projects.glob("*/*/revisions") if p.is_dir())
    chosen = [r for r in roots if product in (None, r.parent.name) and project in (None, r.name)]
    if not chosen:
        raise ValueError("No matching project")
    old = [v for r in chosen for v in versions_of(r)[:-keep]]
    used = {}
    pending = [v for r in roots for v in versions_of(r) if v not in old]
    while old and pending:
        for name, version, file in references(pending.pop()):
            for v in [v for v in old if (v.parents[1].name, v.name) == (name, version)]:
                old.remove(v)
                used[v] = file
                pending.append(v)  # what it points to must stay too
    if delete:
        for v in old:
            shutil.rmtree(v)
    return old, used


def size(path):
    return sum(f.lstat().st_size for f in path.rglob("*") if not f.is_dir())


def report_clean(args):
    old, used = clean(args.product, args.project, args.keep)
    sizes = {v: size(v) for v in old}
    links = [(b, v) for v in old for b in [v.parents[1] / "brief.md"]
             if b.is_file() and f"revisions/{v.name}/" in b.read_text()]
    for v in old:
        if args.delete:
            shutil.rmtree(v)
        print(f"{'deleted' if args.delete else 'would delete'}  {v.relative_to(ROOT)}  {sizes[v] / 1e6:.0f} MB")
    for v, file in used.items():
        print(f"kept, still used  {v.relative_to(ROOT)}  by {file.relative_to(ROOT)}")
    for brief, v in links:
        print(f"brief links to {v.name}  {brief.relative_to(ROOT)}")
    print(f"{len(old)} revisions, {sum(sizes[v] for v in old) / 1e9:.1f} GB")
    if old and not args.delete:
        print("Nothing deleted. Add --delete to remove them permanently.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    for name in ("new", "revise"):
        sub = actions.add_parser(name)
        sub.add_argument("product")
        sub.add_argument("project")
        sub.add_argument("--from", dest="base", metavar="v001")
    sub = actions.add_parser("clean", help="list all but the newest revisions; --delete removes them")
    sub.add_argument("product", nargs="?")
    sub.add_argument("project", nargs="?")
    sub.add_argument("--keep", type=int, default=3, metavar="N")
    sub.add_argument("--delete", action="store_true", help="remove them permanently")
    args = parser.parse_args()
    try:
        if args.action == "clean":
            report_clean(args)
        else:
            print(create(**vars(args)))
    except (OSError, ValueError) as error:
        parser.error(str(error))
