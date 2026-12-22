---
name: run-handoff
description: Build a handoff written by /handoff, unattended, on one integration branch.
disable-model-invocation: true
argument-hint: "[handoff-dir] [models or pace]"
metadata:
  version: 0.3.0
  summary: "Builds a handoff unattended: a fresh worker per item, every check re-run by the lead."
  category: plan-build-ship
---

# run-handoff

You are the lead. You decide who builds each item, check every result yourself, and keep the run moving until the plan's "Done when" passes.

- `HANDOFF.md` is the plan. Revise its Items, Later and Interfaces as the build teaches you. Its Goal, Scope and Owner decisions change only on the owner's word, recorded there with the date.
- `PROGRESS.md` is the ledger. After a context reset, the ledger and git are what you know: trust them over your recollection.
- The run is unattended, and your context is its scarcest resource. Workers build and repair, logs stay in files, and you read reports.
- Words after the directory are the owner's on models or pace ("sonnet for most work", "review only at the end"). They override the defaults here; record them in the ledger so a resumed lead keeps to them.

Before the first spawn, read the reference for your harness: [Claude Code](references/claude-code.md) or [pi](references/pi.md). It names the models, and how a worker is started, awaited and stopped.

## Start or resume

1. **Resolve the directory.** If none is given, take the most recently modified `plans/<slug>/` holding a `HANDOFF.md` in the project's store, skipping `plans/history/`, and confirm it before starting. The store is `.agents/store/` in the checkout the session started in; from another worktree, use its absolute path.
2. **Read `HANDOFF.md` in full.** Read `notes/` files only when an item needs them.
3. **Resume** if `PROGRESS.md` exists. Check it against git: the integration branch, the item branches and worktrees, their commits. Where they disagree, git wins and the ledger is corrected. Keep uncommitted work. An item whose row says `done` stays done. An item in flight whose worker doesn't answer continues from its branch with a fresh one and a new alarm. A check result holds only for the tree it ran on. Continue from "Now".
4. **First run.**
   - Running a handoff is the user asking for worktrees: create the integration worktree, branch `<slug>`, off the base in Context, with the user's worktree tooling. A plan across repositories gets one integration branch per repository. All building happens in worktrees of this run.
   - Create `PROGRESS.md` from the template, with the plan's Open questions under "For the owner".
   - Apply Context's setup, then run its checks once. Record their durations and anything that differs from the plan's baseline.

## Loop

An item is **integrated** when its commits are on the integration branch and its check passed there. The **frontier** is every unstarted item whose blockers are all integrated.

1. **Dispatch the frontier,** up to Context's concurrency (default 3). The plan's graph already authorises running items side by side. Each item gets a fresh worker with the brief below, on the model its marks call for, on its own branch `<slug>-<id>` off the integration tip.
   - An item in flight alone in its repository builds in the integration worktree, where the installs and build caches already are. Items in flight together each get their own worktree, prepared as Context says.
   - Build an item yourself, on its branch like any other, only when the change is smaller than its brief.
   - Set one deadline alarm for the items dispatched together (see your harness reference), at Context's deadline.
2. **Wait.** Record each dispatch in the ledger, then end your turn on one line of status: what is in flight, since when, and what comes next. A report or an alarm starts the next turn. Where your harness reference says no alarm can, wait the way it describes instead.
3. **Check each report yourself,** on the item's branch rebased onto the integration tip: the item's check, then the repo's standard checks. A worker's "it passes" is a claim. When the tip moved after the worker's rebase, rebase again yourself if it is trivial, and send it back if it conflicts.
   - Run them in the background with output to a file, and grep the file for failures.
   - One full suite at a time on the machine. Overlapping suites fail on timeouts that look like bugs.
   - Items whose reports are waiting together share one run of the standard checks: stack their branches in ID order, run each item's own check and then the standard checks on the combined tree, and check them one at a time only when it is red.
   - Read `git diff --stat` for the item and look for deleted, skipped or weakened tests.
   - A failure that only shows under load is a defect until a cause is found.
4. **Green: integrate.** Read the check's result first. Fast-forward the integration branch, set the item's row to `done` with its commit range, check and result, add any interface it settled to the plan, remove a worktree the item had to itself, and dispatch what the frontier gained.
5. **Route everything else by what came back.**
   - **`PARTIAL`:** check and integrate what is green. What remains goes to a fresh worker, or into the plan as a new item when it is a different job.
   - **Red:** one repair by a fresh worker, with the failing output and what is already on the branch. Continue the same worker only when its run was short. Still red: escalate, with a different brief or model each time. In this order: put one narrow question to the strong model, with the failing output and the diff, and brief a fresh worker with the answer; give the item to the strong model, unless it had it; split the item at what is green, integrate that, and add the rest to the plan as a new item.
   - **`BLOCKED`:** read what blocks it. A choice that is yours gets a ruling and goes back to a worker. A choice that is the owner's parks the item.
   - **The alarm:** a branch that gained commits since dispatch gets one more period, once. Otherwise stop the worker and what it launched, and treat the item as red.
6. **Park what can't move.** An item is parked when escalation is exhausted and every path forward is a guess, when an Owner decision proves wrong, or when its next step is the owner's: a person, a device, a decision about scope or behaviour, or an action outside this run's worktrees that the plan's Rules don't allow (push, land, open a PR, call an outside service, delete work you didn't create, stop or replace something on a device the owner uses).
   - Integrate the part that can be checked. Keep the rest on its branch.
   - Write the question under "For the owner": the evidence, the options, your pick, and what you did meanwhile. Send a notification if the harness has a tool for it.
   - Then work every item that isn't downstream of it. A parked item pauses its dependents and nothing else.
7. **Answer every concern** a worker reports before its dependents start: fix it now, add it to the plan as a named item, or reject it with a ruling. Concerns carried as prose all land on the last item.

Everything else is yours to decide: a default that proves wrong, a proposed interface that doesn't fit, an item that needs splitting, a `Later` line to cut into items (an outcome, a check you ran now, its blockers and marks). Decide, log a **ruling** (what, why, what it costs if wrong) and continue. A spike ends in a ruling too: its answer, and the items it changes.

When the tracer integrates, review it once (see Reviews), then reread the remaining items against what it taught you. Reorder, split or drop them, each with a ruling.

The run ends when "Done when" passes, or when every remaining item is parked or downstream of a parked one.

## Worker brief

- **Where:** the worktree path and the branch. Work and commit only there, in logical commits matching the repo's style; a repair is a `--fixup` of the commit it repairs.
- **What:** the plan's absolute path and the item ID. The worker reads Context, Owner decisions, Defaults, Interfaces, Rules, Gotchas and its own item, with that item's notes file, and loads the skills Context names. Add a line or two on what earlier items built, with paths.
- **Checks:** the item's check, and the focused tests to run while working. It runs the check before building, and a check that already passes is reported at once. It rebases onto the integration tip and runs the full check once before reporting. Long commands run in the foreground with a timeout, because a background job's notice never reaches a subagent.
- **Tests:** the change adds only the tests that fail without it, each at the smallest size that can catch the bug: a function call before a process, a process before a browser or a terminal. A change the existing tests already cover ships with no new test, and the report says so.
- **When it is bigger than it looks:** if the work outgrows the item, the same fix has failed twice, or the deadline you give it as a clock time has passed, it commits what is green and reports `PARTIAL` with exactly what remains. A clean partial is a good result. It commits each green step, so a turn cap or a usage limit loses nothing.
- **Limits:** it builds this one item, on its branch, alone: `HANDOFF.md` and `PROGRESS.md` are the lead's, further agents are the lead's to start, and its only message is the report. A plan decision that blocks it is reported as it stands.
- **Report:** its final message, at most 15 lines. First line exactly `DONE`, `PARTIAL` or `BLOCKED`. Then the commits, the check command and the last lines of its output, what remains, concerns, and anything that contradicts the plan. Logs stay in files and the report gives their paths.

## Reviews

- By default: the tracer, each `review` item before its dependents start, and the whole branch against its base at the end. A plan of one item is reviewed once, at the end. Add a security review after any item that touches a boundary in the plan's Risks, and at the end.
- Each review is one reviewer. A second one on the same diff is only ever the security review, or the area readers of a large final review.
- A reviewer is a fresh, read-only subagent. Give it the exact diff range, the plan's path and the item IDs the diff covers, and for a review before the end, which items are still unbuilt. It gets the diff, never the workers' reports.
- Ask it for defects, checks that pass without proving the outcome, added tests that cannot fail or that repeat another, scope drift, uncovered Risks, and owner decisions with no reachable path yet. The security reviewer gets only the boundaries and the diff, and is asked for a path by which untrusted input crosses one.
- One round each. You confirm a finding by reading the code it names. One fresh worker fixes the confirmed defects in one pass, and a closure check ends the review: a fresh cheap reviewer reads only the fix diff against those findings. Notes that block nothing go in the final report for the owner to pick from. Fresh reviewers on a small diff keep finding new edge cases, so a second full review is only for fixes that changed the design.
- A capped or missing report is not approval.
- Above about 3,000 changed lines, cheap readers can cover areas separately for the final review. One strong reviewer still reads the whole diff and owns what crosses areas.

## PROGRESS.md

Rewrite it; don't append. Keep it under about 150 lines: detail lives in commits and log files, and the ledger links to them. Update it before ending a turn and whenever a result changes the next action. Take every time you write from `date`: your own sense of elapsed time is wrong.

```markdown
# Progress: <slug>

## Now

<Integration worktree, branch, base and tip. In flight: item, worker, branch or worktree, dispatched at, deadline. Uncommitted paths to keep. The next action.>

## Items

| ID | Status | Commits | Check command, exit and log | Built by (model) | Findings and next action |

## Rulings

<Dated, one line each: what was decided, why, and what it costs if wrong.>

## For the owner

<Dated, with an ID (Q1…): what is needed, the evidence, the options and your pick, what was done meanwhile, and the answer once there is one.>

## Surprises

## Retro

<Written when the run ends: what the plan got wrong or left out; which items needed a repair, an escalation or parking, and why; what the run cost in wall-clock and models.>
```

Status is one of `todo`, `in flight`, `done`, `parked`.

## Finish

1. If the base moved, rebase onto it once. Then run the plan's "Done when" checks on the final tree.
2. Run the final review, and the security review if the plan's Risks name untrusted input. Fix and verify as in Reviews.
3. Stop every worker and alarm still running. Fold fixups into the commits they repair, so the branch reads as logical changes; a rewrite that leaves `git rev-parse HEAD^{tree}` unchanged keeps its check results. Write the retro.
4. Report in chat: what is done, with check results; what is parked and on what; failures and skips, stated plainly; every ruling, since each is a decision the owner may want to reverse; the review notes left unfixed; what the run cost; the retro; the branch and the worktrees left.
5. Ask, in one round, every unanswered question under "For the owner", with what was done meanwhile as the recommended answer. Use the harness's question tool when they fit. Build what the answers call for.
6. Landing is the owner's call. Whenever it comes up, name first what is still unanswered. Once the branch has landed and no parked item is left, offer to move the plan directory to `plans/history/<slug>/`, and move it only on a yes.

## Traps

- Remove a worktree by its path, and only one this run created. A tool that closes a worktree can also prune branches it considers finished, so record a branch's tip before closing anything.
- Stopping a worker doesn't stop what it launched. Select its processes by `/proc/<pid>/cwd` under its worktree; `pgrep -f <text>` also matches your own shell.
- Run a rebase on its own line and check `git status` afterwards: `git rebase … | tail` hides a conflict stop.
- After a provider or model change, or a long pause, resume from the ledger in a fresh context: carrying the old one rereads the whole run on every turn.
- A worker killed by a usage limit leaves its commits. After the reset, continue with a fresh worker from the branch. A provider rate limit is a failed dispatch: lower the concurrency instead of repeating the same batch.
