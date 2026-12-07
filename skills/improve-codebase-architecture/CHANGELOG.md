# Changelog

## [Unreleased]

## [0.3.0] - 2026-12-07

- **Breaking:** writes the report to `reports/architecture-<area>-<date>.html` in the project's store, not into a workflow folder.
- **Breaking:** no longer adds glossary terms or offers an ADR while you design. It still reads a glossary and ADRs when the repo has them.
- Interviews with `grill-me`, which now holds what the `grilling` skill did.

## [0.2.0] - 2026-12-01

- Finds workflow notes in `.agents/store/workflows/<slug>/`, the same folder as before, without the `agent-notes` command.

## [0.1.0] - 2026-11-25

- First versioned release.
