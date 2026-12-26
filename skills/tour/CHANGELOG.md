# Changelog

## [Unreleased]

- `scripts/noise.sh` handles non-ASCII paths (`core.quotepath=false`), no longer crashes on blank-line added files, and computes `--numstat` once upfront instead of twice per file.
- Fetches the PR node ID once before marking skipped files viewed, documents requirements (`gh`; optional `gh stack`, `difft`), and loads `mermaid` across harnesses.

## [0.0.3] - 2026-12-15

- A large generated file marked only by a comment at its top is counted as generated, where it could be listed as an edit to read.

## [0.0.2] - 2026-12-01

- Writes to `.agents/store/` in the checkout the session started in, creating it when it is missing, without the `agent-notes` command; from another worktree it uses that folder's absolute path.
- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.0.1] - 2026-11-25

- First versioned release.
