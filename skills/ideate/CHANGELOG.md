# Changelog

## [Unreleased]

- Follows a picked `/brainstorm` route by reading its skill file when installed (or asks you to run `/brainstorm`), and handles missing routed skills cleanly.

## [0.0.3] - 2026-12-17

- Leaves agent transcripts alone. For friction in your own agent tooling it names `/retro <target>`, which reads the sessions.

## [0.0.2] - 2026-12-01

- Writes to `.agents/store/` in the checkout the session started in, creating it when it is missing, without the `agent-notes` command; from another worktree it uses that folder's absolute path.
- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.0.1] - 2026-11-25

- First versioned release.
