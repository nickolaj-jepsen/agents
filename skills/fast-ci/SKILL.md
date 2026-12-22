---
name: fast-ci
description: Shorten the wait between a change and its verdict, in CI and locally. It reads where the seconds go from runs already paid for, removes work nobody needed, caches what did not change, runs the rest side by side, proves the gate still fails when it should and leaves a ceiling. `audit` stops at the proposal.
disable-model-invocation: true
argument-hint: "[audit] [workflow, job or command] [instruction]"
metadata:
  version: 0.0.1
  uses: [prune-tests]
  summary: "Shortens the wait from a change to its verdict, in CI and locally, and keeps it short."
  category: clean-up
  credit: "Themes from [Moab’s Subminute CI](https://engineering.moab.com/posts/subminute-ci/)."
---

# Fast CI

What a check costs is the wait: the time from a change to a verdict someone can act on, paid on every push and before every hand-back, by every person and agent in the repository. A check too slow to run before a push gets run after it, so a slow gate is also why the default branch goes red. This skill shortens the wait and keeps what the checks protect. "Subminute" is a direction, not a target: every second is asked what it bought.

It covers how checks run: where, in what order, on what machine, from which cache. When the measurement puts the time inside the test suite itself, that part is [prune-tests](../prune-tests/SKILL.md)'s question.

- `audit` stops after step 4, at the proposal.
- A workflow, job or command limits the run to it. Every loop is the scope when none is given.
- Anything else in the arguments is the owner's instruction for this run (`no commit`, `ci only`, `local only`, `no new services`), and it overrides the defaults in this file.

## The loops

A repository has several loops, each with a wait people will accept before they stop running it.

| Loop           | What starts it                                      | A wait people accept                      |
| -------------- | --------------------------------------------------- | ----------------------------------------- |
| Edit           | a save, or one test while working                   | seconds                                   |
| Commit         | a hook                                              | about ten seconds                         |
| Gate           | the command run before a hand-back or a push        | a minute or two when little changed       |
| Pull request   | the checks required to merge                        | short enough to wait for, not switch away |
| Default branch | a merge queue, a push to main, a nightly, a release | what the deepest suite needs              |

- **A check runs in the earliest loop that can afford it.** A failure found in a later loop than one that could have run its check is a finding, however fast both loops are.
- **A loop's wait follows the size of the change.** A rerun with nothing changed costs seconds, and a one-line change costs what that line reaches.

Use the owner's targets when they have them. Without any, take the table, and for a loop far from it, half its wait now.

## Keep this run cheap

- **Read before you run.** Finished CI runs already hold the wait of a cold run, a warm one, a green one and a red one. Start a run of your own only for a number the history cannot give.
- Run every long local command in the foreground under `timeout`, and say first how long it should take. Note `uptime` beside a timing: a load average above the core count inflates wall time.
- **A CI change is proven only by a CI run**, which takes a push, which is the owner's to allow. Gather the CI changes so that few runs prove them.

## 1. Map what runs

Read each pipeline file: its triggers, its jobs and what each waits on, the runner, the timeout, the rule for superseded runs, each cache and its key, and which checks a merge requires. Read the local side the same way: the gate command and what it expands to, the hooks, the task runner's config, and the commands the instruction files tell an agent to run and when.

Write one table: a row per check (format, lint, types, build, each test suite, packaging, anything a deploy runs), a column per loop, a mark where it runs. Before any timing it shows:

- a check that runs **twice** for one change: two triggers firing on one push, one source compiled under two profiles, two jobs running the same suite;
- a check with **no early loop**: only CI runs it, so CI is where it fails;
- a check in a loop that **cannot afford it**, which is how a loop comes to be skipped.

Done when every check has a row, every loop names its command, and what you could not read (branch protection, a private runner's setup) is listed as unknown.

## 2. Measure

- **CI, from history.** `python3 <skill-dir>/scripts/ci_history.py` reads a GitHub repository's last runs through `gh` and prints, per workflow: how often it is red, the wait of a green run and of a red one, the queue for a runner, each job with when it ends, and each step's min, median, p90 and max. The median is the usual wait and the p90 the bad day. A step whose min and max are far apart is a cache; report its hit and its miss apart, and how many of the runs missed. On another provider, pull the same numbers from its API or CLI.
- **Inside the slowest step.** `ci_history.py --run <id>` on a slow recent run lists the longest silences in each slow step's log, with the lines around them. When the step is a task runner or a compiler, its own report is better (see [the stack reference](references/stacks.md)).
- **Locally, three numbers** for each command in the gate and commit loops: **cold** (caches defeated), **no-op** (run again with nothing changed) and **one-line** (after an edit to one leaf source file). Take cold from CI when CI runs the same command. Time what comes before the checks apart from them: entering an environment, an install, a build.
- **No history** (a new repository, no remote, expired logs): say so, measure locally what runs locally, estimate the rest from the config and mark each estimate as one. The first run after your change is then the baseline; name what to read from it.

Sort the seconds of each slow loop into kinds: **waiting** (the queue, the machine's start), **setup** (checkout, toolchains, installs, restoring caches), **build**, **checks** and **teardown** (saving caches, uploads, post steps). Name the **critical path**, the chain of jobs that ends last: a second saved on it shortens the wait, and a second saved off it only shortens the bill.

Read the **red rate** too: how often the default branch is red, at which step, and how long into the run. Then open the failing logs and sort the red runs by **cause**, because each cause has its own fix: the push's own change; a break inherited from an earlier push, which shows as a streak; a flaky check; the machinery (a download, a rate limit, a runner). A branch that is red in a third of its runs has a feedback problem in an earlier loop, whatever its speed.

Done when each loop in scope has its usual wait, its cold wait, its time to red and its red rate by cause, the slow ones are split by kind with the critical path named, and what is unmeasured is listed.

## 3. Pull the levers in order

Work down the measured seconds, largest first, and ask the levers in this order. Each earlier one is cheaper, risks less and shrinks what the later ones have left to do. [The lever reference](references/levers.md) gives the signs and the change for each; [the stack reference](references/stacks.md) has what is particular to GitHub Actions, task runners, Node, Python, Rust, Nix and containers. Read the sections for the stack in front of you before proposing a change to it.

1. **Eliminate**: work whose result nobody reads, or that is done twice.
2. **Cache**: work whose inputs did not change. A cache earns its place when restoring and saving it costs less than the rebuild it saves, counted over misses too, and when it cannot replay a pass for inputs that changed.
3. **Parallelise**: work that waits behind work it does not depend on. Only the critical path counts.
4. **Move**: work this loop does not need for this change, sent to a later loop or selected by what the change reaches. Also the other way: a check that keeps failing late gets a fast part in an earlier loop. Moving work later is the lever that can lose protection.
5. **Shrink the tests**: hand a suite that is itself the cost to prune-tests, with the area and the seconds.
6. **Buy**: a faster or closer machine. Last, because the levers before it change which machine is needed.

Then ask about **feedback**, with speed left as it is: could the verdict arrive sooner, say more, or be trusted more? Order by likelihood of failing, every failure in one run, superseded runs cancelled, a failure that names the command to rerun, the same command locally and in CI, flaky checks.

Price each finding: the seconds it saves on a usual run and on a cold one, times the runs per week; how that was priced (measured before and after on one unit, read from the history, or estimated); and what it risks. A lever with nothing to pull says "none" and what you looked at.

Done when each lever and the feedback question have findings or a "none" for every loop in scope.

## 4. Owner review

- Lead with each loop's wait now and after everything proposed: usual, cold, time to red.
- List the findings by seconds saved per week. Mark each **safe** (the same checks, on the same changes, with the same verdicts) or **the owner's call**. The owner's call is anything that spends money, gives a new service or third-party action the code or a secret, changes what a merge requires, takes a check out of a loop (moved later, selected, sampled), or retries a failure.
- Show the one finding where the owner's judgment would most change the rest.
- Say what is estimated, and what only a CI run can settle.

Ask once. An `audit` ends here.

When the owner cannot be asked, apply the safe findings and leave each of the owner's calls in the report as the exact change to make. Leave it out of the change too: a weaker stand-in built to stay on the safe side of the line (a hand-rolled cache where a maintained action is the right tool) is a worse pipeline than one that waits for a yes.

## 5. Apply and prove

- One lever per commit, safest first. After each local change, take the same three numbers again.
- For CI changes, ask before the push that proves them, and use a branch. A cache change takes two runs: the first fills it and the second shows the hit. Read both with `ci_history.py --branch <branch> --workflow <name>`: without `--workflow` it leaves out a workflow with fewer than three runs.
- **Prove the gate still goes red.** After a change to a cache, a selection, the job layout or the required checks, break one thing on the branch for each check that moved (a failing test, a lint error, a type error), watch that check fail, and revert. A faster green from a check that never ran is the worst outcome this skill can produce.
- A check that newly fails means the change was wrong or uncovered a real failure: report it. `continue-on-error`, `|| true`, a blanket retry or a dropped check is the owner's decision, never a fix.

Done when every applied change has its before and after measured the same way, or is named as waiting on a CI run.

## 6. Leave a ceiling

A fast pipeline with no ceiling slows again a few seconds at a time.

- Give every CI job a timeout near twice its cold time, so a hang or a creep becomes a failure in minutes. The default on most providers is hours.
- Where the suite is the cost and has no budget, prune-tests leaves one; say so in the report.
- Offer one or two lines for the agent instruction file that name the command for each loop (what to run while working, what before a hand-back). Write them only on a yes. A doc that describes a command this run changed is part of that change and is updated with it.
- Put the numbers and the exact command that produced them in the report and the commit message, so the next slowdown is compared with them and not argued about.

## 7. Report

Commit by the repository's conventions, one lever per commit, staging only the files this run edited. Never push without the owner's say. `no commit` leaves the edits in the working tree.

The report opens with the scope and how it was measured, then gives:

- before and after per loop: usual wait, cold wait, time to red;
- each change with its saving and how it was priced;
- what is unproven until CI runs, and what to read from the first two runs;
- the proof that each moved check still fails;
- what was not done: the owner's calls still open, loops unmeasured, anything estimated.
