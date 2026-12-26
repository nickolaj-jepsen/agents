# Changelog

## [Unreleased]

- pi: a worker that hangs is caught at its deadline. The alarm it relied on never woke the lead, which now waits with `agent_wait` instead.
- Gives each review one reviewer. Only a security review adds a second on the same diff.
- pi: the final review runs on `expert`, and a run gets four experts instead of two.
- pi: an item whose repair fails goes to a worker on GPT-6.2 Sol before an expert.
- Cleans up stray worker processes on macOS (`lsof`) as well as Linux (`/proc`), and folds `fixup!` commits non-interactively with `--autosquash`.
- Offers landing and archiving to `plans/history/<slug>/` once the finished branch is reported, while still never landing or pushing unasked.
- Adds a generic harness fallback (including native timers like `schedule`) and missing-profile/model fallbacks in pi.

## [0.3.0] - 2026-12-07

- Tells each worker which tests to add: only those that fail without the change, at the smallest size that can catch the bug. A change the existing tests already cover ships with none.
- Asks its reviewers for added tests that cannot fail or that repeat another.
- Reviews a plan of one item once, at the end.

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-30

- **Breaking:** runs unattended from start to finish. `--auto` and the stop at every gate are gone: an item that needs the owner is parked with its question, and the run goes on with everything that isn't downstream of it.
- **Breaking:** builds a `HANDOFF.md` in the new shape only (a tracer first, `Blocked by` edges, no `Owns` or gates).
- **Breaking:** the watchdog script, the worker report files and `references/runtime.md` are gone. A worker commits each green step and reports `PARTIAL` when the work outgrows its item, and the lead sets one deadline alarm per item.
- **Breaking:** `--review-model` is gone. Words after the directory are read as your word on models or pace.
- Dispatches the whole frontier without asking, up to the plan's concurrency. An item in flight alone builds in the integration worktree.
- Revises the plan's items as the build teaches it, logs each decision it takes as a ruling, and lists the rulings in the final report.
- Reviews the tracer, each item marked `review` and the whole branch, one round each, ended by a check of the fix.
- Harness specifics (models, starting and stopping a worker) moved to `references/claude-code.md` and `references/pi.md`.
- Writes to `.agents/store/` in the checkout the session started in, creating it when it is missing, without the `agent-notes` command; from another worktree it uses that folder's absolute path.

## [0.1.0] - 2026-11-25

- First versioned release.
