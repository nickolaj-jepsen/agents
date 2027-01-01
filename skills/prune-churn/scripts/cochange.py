#!/usr/bin/env python3
"""Rank files by how often they change only because something elsewhere changed.

A commit counts as a tag-along for file F when F changed but no other file in the
commit shares F's directory or name stem; i.e. F was edited to keep up with a change
somewhere else. Tests, docs and hub files (registries, barrels, inventory READMEs)
with high tag-along counts are churn magnets.

Two files of the same flat tests/ or docs/ directory do not vouch for each other, and
a code file is not a tag-along of the tests and docs it drove: it counts only beside
unrelated code. The `with` column names the directories a file most often followed.

History is always scanned whole; PATHSPEC and --branch only filter which files are
ranked, so co-changes outside the filter still count. Files no longer tracked are
left out.
"""

import argparse
import fnmatch
import os
import re
import subprocess
import sys
from collections import Counter, defaultdict
from functools import cache
from pathlib import PurePosixPath

LOCKFILES = re.compile(
    r"(^|/)(flake\.lock|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|uv\.lock|poetry\.lock"
    r"|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock|bun\.lockb?)$"
)
TEST = re.compile(r"(^|/)(tests?|__tests__|spec|e2e)/|[._-](test|spec)\.|(^|/)test_")
SNAPSHOT = re.compile(r"__snapshots__/|\.snap$|(^|/)(golden|testdata|fixtures)/")
AGENT = re.compile(
    r"(^|/)(AGENTS|CLAUDE|GEMINI)\.md$|(^|/)\.cursor(rules$|/)|copilot-instructions\.md$"
)
DOC = re.compile(r"\.(md|mdx|rst|adoc)$")
# Stems that unrelated files in different directories share.
GENERIC = {
    "index",
    "default",
    "__init__",
    "mod",
    "main",
    "lib",
    "readme",
    "skill",
    "types",
    "utils",
    "config",
    "package",
}


@cache
def kind(path):
    for name, rx in (
        ("snapshot", SNAPSHOT),
        ("agent", AGENT),
        ("test", TEST),
        ("doc", DOC),
    ):
        if rx.search(path):
            return name
    return "code"


def stem(path):
    s = PurePosixPath(path).name.split(".")[0].lower()
    return re.sub(r"^test_|_test$|_spec$", "", s)


def same_dir(a, b):
    return PurePosixPath(a).parent == PurePosixPath(b).parent


def related(a, b):
    if same_dir(a, b):
        return True
    sa, sb = stem(a), stem(b)
    if sa in GENERIC or sb in GENERIC or min(len(sa), len(sb)) < 3:
        return False
    word = r"(^|[_\-]){}($|[_\-])"
    return bool(
        re.search(word.format(re.escape(sa)), sb)
        or re.search(word.format(re.escape(sb)), sa)
    )


def git(*args):
    proc = subprocess.run(
        ["git", "-c", "core.quotePath=false", *args],
        check=False,
        capture_output=True,
        text=True,
    )
    if proc.returncode:
        sys.exit(f"git {' '.join(args)}: {proc.stderr.strip()}")
    return proc.stdout


def commits(n):
    out = git("log", "--no-merges", "--name-only", f"-n{n}", "--format=%x00")
    for block in out.split("\0"):
        files = [f for f in block.split("\n") if f and not LOCKFILES.search(f)]
        if files:
            yield files


def followed(f, files):
    """The files F tagged along with in this commit, or none."""
    others = [o for o in files if o != f]
    if kind(f) != "code":
        others = [o for o in others if kind(o) == "code" or not same_dir(f, o)]
    elif not any(kind(o) == "code" for o in others):
        return []
    return [] if any(related(f, o) for o in others) else others


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("-n", type=int, default=300, help="commits of history to scan")
    ap.add_argument(
        "--branch", metavar="BASE", help="rank only files changed in BASE...HEAD"
    )
    ap.add_argument(
        "--max-files",
        type=int,
        default=20,
        help="skip bulk commits touching more files",
    )
    ap.add_argument("--top", type=int, default=30)
    ap.add_argument(
        "pathspec", nargs="*", help="rank only files under these paths or globs"
    )
    args = ap.parse_args()

    total, tag, partners = defaultdict(int), defaultdict(int), defaultdict(Counter)
    sizes, bulk = [], 0
    for files in commits(args.n):
        if len(files) > args.max_files:
            bulk += 1
            continue
        sizes.append(len(files))
        for f in files:
            total[f] += 1
            others = followed(f, files)
            if others:
                tag[f] += 1
                partners[f].update({str(PurePosixPath(o).parent) for o in others})

    # git paths are repo-root-relative; resolve symlinks on top/cwd before normalizing pathspecs.
    top = os.path.realpath(git("rev-parse", "--show-toplevel").strip())
    cwd = os.path.realpath(os.getcwd())
    specs = []
    for p in args.pathspec:
        full = (
            (
                os.path.realpath(p)
                if os.path.isabs(p)
                else os.path.normpath(os.path.join(cwd, p))
            )
            if p
            else top
        )
        rel = os.path.relpath(full, top)
        if rel in ("", "."):
            specs = []
            break
        specs.append(rel.replace(os.sep, "/"))

    def wanted(f):
        return not specs or any(
            f == p or f.startswith(p + "/") or fnmatch.fnmatch(f, p) for p in specs
        )

    focus = (
        set(git("diff", "--name-only", f"{args.branch}...HEAD").splitlines())
        if args.branch
        else None
    )
    tracked = set(git("ls-files", "--full-name", ":/").splitlines())
    ranked = sorted(
        (
            f
            for f in tag
            if tag[f] > 1
            and f in tracked
            and wanted(f)
            and (focus is None or f in focus)
        ),
        key=lambda f: (tag[f], len(partners[f])),
        reverse=True,
    )
    if sizes:
        print(
            f"# {len(sizes)} commits, mean {sum(sizes) / len(sizes):.1f} files/commit, "
            f"{bulk} skipped over {args.max_files} files"
        )
    print("tag_along\tcommits\tspread\tkind\tpath\twith")
    for f in ranked[: args.top]:
        top = ", ".join(f"{d}×{n}" for d, n in partners[f].most_common(3))
        print(f"{tag[f]}\t{total[f]}\t{len(partners[f])}\t{kind(f)}\t{f}\t{top}")


if __name__ == "__main__":
    main()
