# Changelog

## [Unreleased]

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-30

- **Breaking:** it runs only when you type it; the agent no longer starts it on its own.
- With no mode it runs a refresh: the proposal, then the cut once you approve. `audit` still stops at the proposal.
- When nobody but you and your agents reads the docs, it asks which pages you open before auditing, and the proposal leads with the furthest cut that leaves those readers served.
- The comment pass after the cut now runs in Claude Code, where it used to stop and ask you to type `/prune-comments`.
- A page the code contradicts is put to you as a question, and the report names the commit to restore the cut from.

## [0.1.0] - 2026-11-25

- First versioned release.
