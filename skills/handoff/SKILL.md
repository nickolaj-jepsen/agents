---
name: handoff
description: Write a finished plan up as a short, self-contained handoff that another agent builds unattended.
disable-model-invocation: true
argument-hint: "[scope] [--quick]"
metadata:
  version: 0.3.0
  uses: [grill-me, run-handoff]
  summary: "Writes a finished plan up as a short handoff another agent can build from."
  category: plan-build-ship
---

# handoff

The reader is a builder agent that never saw this conversation. It runs `/run-handoff <dir>`, which owns the build loop. Write what the builder can't work out alone: the owner's decisions, the order that proves the change early, and a check for each item. Routine implementation choices are the builder's.

- `scope` is free text naming what to hand off (`1-4`, `all but the migration`). Empty means what the conversation just settled.
- `--quick` drafts from what is already settled in a few minutes: skip the subagents in step 3, the grill (step 4), the approval wait (step 6) and the cold read (step 8). Find the tracer and run its check (mark every check you didn't run as unverified); ask only a product decision that blocks stating what to build (a technical unknown becomes a spike item); reread `HANDOFF.md` yourself with the cold-read questions, then report as in step 9 with the cut one line per item.
- A task one agent finishes in one sitting still gets a handoff: one or two items is a whole plan. Scale the steps to it, and skip the subagents and the grill when there is nothing for them to settle.

## Steps

1. **Pin the scope** in one message: each selected item restated in full, what is out of scope, a kebab-case slug, and the directory `plans/<slug>/` in the project's store. The store is `.agents/store/` in the checkout the session started in (create the folder if it is missing; from another worktree use its absolute path). When `scope` is empty after a list of proposals, include every item the conversation settled on rather than silently dropping items that weren't the last one discussed; if it is unclear whether the user meant one item or the whole list, stop and ask. Otherwise keep going—wait only when the scope itself holds an open decision, or the directory already holds a `HANDOFF.md` and overwriting needs a yes.

2. **Harvest decisions.** Keep each choice the builder needs, with its reason and where it applies, and each rejected alternative a builder would reach for again.
   - **Owner decisions:** the user stated it, typed their own answer, or picked an option you didn't recommend. These lock. Keep the owner's exact words for a constraint when a paraphrase could change its meaning.
   - **Defaults:** a bare "yes" to your recommendation, or an implementation call. The builder may change one on evidence. An unclear tier is a default.

3. **Find the tracer and verify what it leans on.** The tracer is item 1 (see Items). Reuse the conversation and existing notes first, then read source and run things until each line below has an answer or is written down as unverified:
   - the entry point, modules and interfaces the tracer touches, from source or type definitions;
   - what a fresh worktree needs before its tests run: installs, builds, submodules, and the gitignored fixtures or credentials whose absence makes tests skip and report green;
   - the build, test and run commands, their measured durations and any known-red baseline;
   - what can't run side by side on this machine (full suites, ports, devices) and what each extra worktree costs in disk and build cache;
   - everything the plan needs that the repo can't supply: a device, another OS, a privilege, an outside service, an unreleased dependency. Probe each one now. One that can't be probed from here becomes an `owner` item;
   - the repo's conventions and the skills it expects agents to use.

   Give independent areas to cheap read-only subagents in the background, each with an objective, an output format and its boundaries, and join once.

4. **Grill what the cut depends on.** Load the `grill-me` skill (Claude Code: the Skill tool; other harnesses: read [../grill-me/SKILL.md](../grill-me/SKILL.md)). The open decisions are the ones research couldn't settle, that are the owner's, and that would change the items, including where tests attach: the highest seam that proves the outcome. With none, skip this step.

5. **Cut the items** by the rules under Items.

6. **Show the cut and ask.** The owner reviews the plan here, in chat, and seldom opens the file. In one round:
   - every item on one line: ID, title, blocked by, marks, outcome;
   - the tracer's check and what it does now;
   - what you did not verify;
   - whether the cut is right: an item to split or merge, an edge that doesn't really block, a review to add;
   - each remaining open question the owner can answer now, with your recommended answer.

   Iterate until the owner approves. Tier each answer as in step 2.

7. **Write `HANDOFF.md`.** Read [references/template.md](references/template.md) and write `HANDOFF.md`.

8. **Cold read.** Give a fresh, cheap, read-only subagent only the directory path. Ask it:
   - what it couldn't act on without asking: undefined terms, references to the discussion, missing commands;
   - which item first runs the real product on the new code, and what that item's check proves;
   - which items have no `Now`, or one that says the check already passes;
   - which in-scope lines, owner decisions and risks map to no item, and which user actions the decisions imply that no item builds (a decision that discards work implies a control to discard).

   Fix what it finds. Where nothing proves a behaviour end to end, move that proof into the tracer: added to a late item, it turns the last item into the whole project.

9. **Report** the `HANDOFF.md` path, anything the cold read changed in the cut, what is unverified, what stayed open, and the kickoff line `/run-handoff <dir>`.

## Items

An **item** is one reviewable change that leaves the product working and its checks green: a narrow, complete path through every layer it needs. Items form a graph, and the builder works its frontier.

- **Item 1 is the tracer:** the thinnest change that runs the real product through the new code, from its real entry point to a result you can observe.
  - For a feature, the main path end to end with everything else stubbed.
  - For a migration or refactor, one real caller switched to the new code while the old path serves the rest. The cutover is where the plan starts.
  - A plan with no new path (a cleanup, unrelated fixes) has no tracer. Item 1 is then the change most likely to fail, alone.
- **Later items widen the tracer:** each moves more behaviour or more callers onto the new path and ends with the product running on it. Every item is called by something real. Deleting the old path comes last.
- **Each item has a check you ran:** a command, its working directory and the expected result, plus what it does now. It fails for the reason the item fixes, or it doesn't exist and the item writes it first. A check that already passes proves nothing, and neither does one that can't fail (a permission test run as admin). For an item that should change no behaviour, the check shows the change happened (the old caller, import or file is gone) beside the suite that stays green. Where the product has a real end-to-end run, the tracer's check includes the cheapest one.
- **Size for one worker in one fresh context, and lean small.** An outcome that needs "and", or whose modules you can't name, is two items.
- **`Blocked by` holds the order.** Two items that change the same code get an edge, because worktrees only postpone a collision to merge time. Items with no path between them run side by side. A mostly linear graph is a fine answer.
- **A change that touches everything** (a rename, a folder move) runs alone, blocked by every item before it. A wide mechanical change goes expand–contract: add the new form beside the old, migrate callers in batches that each stay green, delete the old form last.
- **Marks.** `hard`: needs diagnosis or judgement (the tracer, a cutover, concurrency, an unknown mechanism), so the builder gives it its strongest model. `review`: a mistake here is expensive to build on, so it is reviewed before its dependents start. `owner`: it needs a person, a device or a decision. Say which, and what can be built and checked without it.
- **Plan in detail only as far as you can see.** Work that depends on what earlier items discover goes in `Later`, one line each, and the builder cuts it when it gets there.
- **An unknown that could change the cut** gets a probe now, against the product's real entry point in a scratch checkout. One too big for that is a spike item: the question, a timebox, and which result changes which items.
- **Interfaces are recorded, not frozen.** State one only where code already proves it, and mark the rest `proposed`.
- **Risks:** the three to five failure classes most likely to slip past the checks (bad input, partial failure, concurrency, upgrade paths), each assigned to the item whose check covers it. Every input an outsider or a model can shape gets its own line and an item whose check attacks it.

## Models

Research and the cold read run on a fast, cheap read-only model, named on every spawn because a subagent otherwise inherits yours — for example Claude Code `sonnet`, or in pi the `researcher` and `reviewer` profiles (and `verifier` for a build, test or probe that takes minutes). When a named profile or model is unavailable in the current harness, fall back to the harness's standard cheaper tier, or its default subagent model if it has no tier switch. Each brief stands alone, since a fresh agent can't see this conversation. The owner's word on models overrides this.
