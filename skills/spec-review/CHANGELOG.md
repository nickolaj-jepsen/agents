# Changelog

## [Unreleased]

## [0.3.0] - 2026-12-07

- **Breaking:** renamed from `code-review` to `spec-review`, so `/code-review` is Claude Code's own review again. The two do different jobs: that one hunts correctness bugs, this one checks the diff against what was agreed and against the repo's standards.
- **Breaking:** no longer reads a workflow's `spec.md` and tickets. It checks the diff against a path you give, else the `HANDOFF.md` of the plan named after the branch, else the plan agreed in the conversation.
- With nothing to check against, it runs the standards review alone and says so, where it used to ask for a spec.
- Listed under "Plan, build and ship", so the `plan-build-ship` bundle installs it.

## [0.2.0] - 2026-12-01

- The standards review now covers the tests a diff adds: it flags one that cannot fail, one that repeats another test's protection, and one larger than the bug needs.
- Finds workflow notes in `.agents/store/workflows/<slug>/`, the same folder as before, without the `agent-notes` command.

## [0.1.0] - 2026-11-25

- First versioned release.
