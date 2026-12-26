# Changelog

## [Unreleased]

- Separates read-only concurrent area audits from `Covered` mutation proofs so subagents flag candidates and the parent runs each one-line break sequentially (or in isolated worktrees) before proposing deletions.
- Includes the proposed gate budget file and any new affected-only command in the owner review before applying them, and makes the `prune-churn` follow-up harness-neutral.

## [0.1.0] - 2026-11-30

- First release. Measures a slow test suite once, fixes how it runs, proposes the furthest cut of tests that protect nothing of their own, checks the rest under load and leaves a CPU-time and test-count budget for the gate.
