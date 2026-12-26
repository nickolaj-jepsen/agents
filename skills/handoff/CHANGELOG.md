# Changelog

## [Unreleased]

- Keeps every settled item in scope when `/handoff` runs without arguments after a list of proposals, and stops to ask if the list is ambiguous.
- Loads `grill-me` and picks subagent models cleanly across harnesses, with a fallback when custom profiles or models are unavailable.

## [0.3.0] - 2026-12-07

- Writes a small task up as a short plan of one or two items. It used to point to `/dispatch`, which is retired.
- Keeps your exact words for a constraint when a paraphrase could change its meaning.
- Interviews with `grill-me`, which now holds what the `grilling` skill did.

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-30

- **Breaking:** `HANDOFF.md` has a new shape. Its items form a graph that starts with a tracer, the thinnest change that runs the real product on the new code, and each item carries a check that was run while planning. `Owns`, contracts frozen at `G0`, gates, per-item budgets and Amendments are gone: two items that change the same code get a blocking edge, and the owner's later word is recorded where it applies.
- **Breaking:** `--review-model` is gone. The cold read runs on the cheap model unless you say otherwise.
- Shows the plan in chat, one line per item, and asks the open questions in the same round, before the file is written.
- Probes what the plan needs that the repo can't supply (a device, another OS, a privilege, a service), and records what a fresh worktree needs before its tests run.
- Details only the work that can be seen from here; the rest goes in `Later` for the builder to cut. An item that needs a person or a device is marked `owner`.
- Writes to `.agents/store/` in the checkout the session started in, creating it when it is missing, without the `agent-notes` command; from another worktree it uses that folder's absolute path.

## [0.1.0] - 2026-11-25

- First versioned release.
