---
name: prune-tests
description: Cut what a slow test suite costs and leave a gate budget that keeps it cut.
disable-model-invocation: true
argument-hint: "[audit] [path] [instruction]"
metadata:
  version: 0.1.0
  uses: [prune-churn]
  summary: "Cuts what a slow test suite costs and leaves a budget that keeps it cut."
  category: clean-up
  credit: "Keep bar adapted from [riffingonsoftware’s prune-tests](https://github.com/riffingonsoftware/agent-skills/tree/main/skills/prune-tests)."
---

# Prune tests

A suite is paid for on every run, by every agent that works in the repository, so the burden of proof is on keeping: a test stays when it protects something no other test does. This skill answers "the suite costs too much". A test that has to be edited whenever something else changes is [prune-churn](../prune-churn/SKILL.md)'s question.

- `audit` stops after step 4, at the proposal.
- A path limits the run to that package or directory. The whole default suite is the scope when none is given.
- Anything else in the arguments is the owner's instruction for this run (`no commit`, `only structure`, `halve it`), and it overrides the defaults in this file.

## Keep the run itself cheap

The suite is slow, so a pass that reruns it is slower. Run the whole suite twice: once for the baseline, once at the end. In between, run one file or one test at a time: to price a finding, to prove a cover, to check an edit. Run every long command in the foreground under `timeout`, and say first how long it should take. With subagents, give each area to one on a cheaper model and say how many you start; without them, work the areas in cost order yourself.

## 1. Measure once

[The runner reference](references/runners.md) has each runner's commands.

- Find what is run and by whom: the gate or CI command, and the command the instruction files tell an agent to run while it works. Read what that command does first; one that installs or builds before testing is timed in parts.
- Run the default suite once, uncached, under `time`, recording each test's time as it finishes. Wall seconds are `real`; CPU seconds are `user` plus `sys`. Note the load average beside them.
- Give that run a deadline: three times what the gate usually takes, or ten minutes when nobody knows, and less where your tools allow less. When it runs out, keep the times recorded so far, mark the rest unmeasured and go on. A suite that cannot finish on this machine is the first finding.
- Time the build or startup apart from the tests. A compile, a bundle, a container or a browser start is a row of its own.
- Roll the test seconds up by area: the package, crate or directory that owns the production code under test. Parallel tests add up to more than the wall time, so areas are ranked by test seconds, beside the run's totals.
- A test that fails at baseline is recorded and left alone for the whole run.

Done when one table lists every area with its test seconds, tests and test lines, build and startup as rows, the run's wall and CPU seconds, and what is unmeasured. When the suite cannot run at all, say so and stop at the proposal: every verdict then rests on reading.

## 2. Structure first

How a suite runs often costs more than any test in it, and fixing that loses no protection. Check each of these, in the most expensive areas first. Price a finding with one before-and-after run of a single file, made the same way both times.

- **Processes and binaries.** A runner process per package, a binary per test file, a fresh interpreter, VM, browser or terminal per test.
- **Workers.** Every runner taking every core, or a task runner starting several such runners at once.
- **The same case several times.** One screen at four sizes, one rule asserted at the unit, integration and end-to-end layers, one flow per input where a table would do.
- **Sweeps.** Every pair, size or failure point in the default suite, where a sample would do and the whole sweep belongs in a deeper suite.
- **State rebuilt per test.** A repository, server, database, bundle or compiled fixture that tests only read, built again for each.
- **Size.** A test that starts a process, a browser or a terminal for a rule a function call reaches.
- **Selection.** A gate that reruns what did not change, and no command that runs only what a change affects.

Done when each check has a finding with its saving and how sure it is, or "none" with what you looked at.

## 3. Find the tests that protect nothing of their own

Before the first area, read [prune-churn's test reference](../prune-churn/references/tests.md). It names the kinds of test that cannot fail and the brittle ones, and how each is rewritten; those rules are not repeated here.

A test stays when it is the only test protecting one of these:

- a **contract** someone outside the module relies on: an API, a CLI, a wire or file format, a schema, a migration, documented behaviour;
- a **shipped bug** that could recur, one that reached the default branch or users;
- a **critical invariant**: security, permissions, data loss, concurrency, compatibility. One test per invariant, not one per branch that enforces it;
- anything the repository's instructions require.

Every proposed deletion carries its evidence, one of two kinds:

- **Cannot fail.** No change to the production code would fail it: it asserts its own mock, a constant, a declaration or a library.
- **Covered.** A named surviving test fails for the same defect. Prove it: run both tests unchanged and see them pass, break the behaviour with a one-line change, run both again, revert. Each must fail on an assertion about the break; a timeout or a crash elsewhere proves nothing. Use the repository's mutation tool instead when it has one. A similar name, the same executed lines or the same happy path is not evidence.

Rules that bind the evidence:

- A test also proposed for deletion covers nothing.
- A failing test is reported as a possible defect. A flaky test is fixed in step 6. Neither is a candidate.
- A slow test that is the only guard of something is shrunk, moved to a smaller size or moved to a deeper suite.
- Tests that differ only in their input become one table test.
- Production code that exists only for a deleted test goes with it.

Work down the cost table and stop where the remaining areas together cost under a twentieth of the total; name them as unread. An area's verdicts are one line per test file, and one more for each test in it that does not simply stay: `path:line  seconds  merge|shrink|move|delete  what it protects, or the test that covers it`.

With concurrent subagents, keep each area subagent read-only: it reads and runs tests without editing the tree, flagging `Cannot fail` deletions and _candidate_ `Covered` pairs (naming the covering test and the one-line break to try). After the area audits return, the parent agent runs the one-line mutation proofs for every candidate `Covered` pair sequentially in the working tree (or in isolated worktrees) and reverts each break before step 4. Only proven pairs enter the proposal as `Covered`.

Done when every test file in the areas above the cut-off has its line and every candidate `Covered` deletion has been proven with a mutation check.

## 4. Owner review

- Lead with the furthest cut the evidence supports: per area, the cost and test count now and after, and what goes. Then say what a gentler cut would restore and what it costs in seconds. When the cut is offered as choices, the furthest is one of them.
- List the structure changes apart, with their savings.
- Propose the gate ceiling (the tracked budget file, headroom, and how the gate enforces it) and any new affected-only test command, so step 7 applies only approved gate changes.
- Show one real deletion with its evidence, the one where the owner's judgment would most change the rest of the cut.
- A promise that only one test protects is the owner's to drop. List those as questions, outside the numbers.

Ask once. An `audit` ends here. Once the owner approves, follow [after approval](references/apply.md): apply the agreed groups without asking per test, check the result under load, leave the approved budget in the gate, verify and report.
