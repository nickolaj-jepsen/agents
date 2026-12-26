# Changelog

## [Unreleased]

- Fixes `cochange.py` returning zero results when passed `.` or cwd-relative paths at the repo root.
- Runs `amend` rebases non-interactively with `GIT_SEQUENCE_EDITOR=:`, adds a single-agent fallback for step 3, and makes the `prune-comments` follow-up harness-neutral.

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-30

- **Breaking:** in `branch`, `repo` and path scopes it now commits its edits once the checks pass, tests apart from docs, never pushing. Say `no commit` to keep them in the working tree, or `amend` to fold them into the unpushed commits that introduced the lines.
- Anything in the arguments beyond a scope is your instruction for the run (`only the docs`) and overrides the defaults.
- The co-change ranking no longer hides files that share a flat `tests/` or `docs/` folder, no longer ranks the source file that drove a change or files since deleted, and names the directories each file followed.
- Recognises three more kinds of change-amplifying test: change certificates, absence tests, and tests that grep source or pin prose. Hard-coded lists of exports, files and manifest entries count as registry mirrors.
- The report opens with the scope it covered and ends by naming the `/prune-comments` run for the comments it left alone.
- After a `repo` run it names the habit behind most findings and offers a line for your agent instruction file, written only if you say yes.

## [0.1.0] - 2026-11-25

- First versioned release.
