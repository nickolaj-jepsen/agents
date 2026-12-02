# Levers

The signs and the change for each lever of [fast-ci](../SKILL.md) step 3, in its order. A sign is something the map or the measurements show; look for it before proposing the change beside it. [The stack reference](stacks.md) has the flags.

## Eliminate

Work whose result nobody reads, or that is done twice. It loses no protection, so it comes first.

| Sign                                                                                         | Change                                                                            |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Two runs for one push: a branch with an open pull request fires both triggers                | Run on pushes to the default branch and on pull requests, not on every push       |
| Runs of a commit that a newer push replaced keep going                                       | Cancel superseded runs per branch; let the default branch finish each one         |
| The same build or suite in two jobs or two workflows                                         | Build once and hand the result on, or merge the jobs when setup is most of each   |
| One source compiled twice under two settings (a lint build, then a test build)               | Run the two side by side, or drop the one the other already covers                |
| A toolchain, a full install or a full history set up for a job that uses none of it          | Set up what the job calls: one package, one tool, depth 1                         |
| An environment entered once per step (a shell, a container, a wrapper)                       | Enter it once and run the steps inside                                            |
| Uploads, cache saves and cleanup before the verdict                                          | Report first; upload on failure only; save a cache only when its key missed       |
| Settings that pay only on a developer's machine: incremental builds, debug info, source maps | Turn them off in CI                                                               |
| Coverage, telemetry, update checks or plugins loaded on every run                            | Run coverage in one job or a later loop; disable the rest for the run             |
| A slow tool where the repository's rules run unchanged on a fast one                         | Swap it. When the rule set would change, it is the owner's call                   |
| Startup paid per process: the whole application imported, migrations replayed from zero      | Import lazily, initialise once and fork, squash the migrations or load a snapshot |
| A download on every run with no pin: a package index, an installer script, an image pull     | Bake it into the image or cache it                                                |
| A fixed sleep waiting for a service                                                          | Wait on its health check                                                          |
| A step nobody can name the reader of: a report, a badge, a second format of one artifact     | Ask the owner, then delete it                                                     |

## Cache

Work whose inputs did not change. A cache key holds everything the result depends on and nothing else. A key that leaves an input out replays a pass for code that changed, which is worse than slow; a key that holds too much never hits.

- **Dependencies**, keyed on the lockfile. Cache the package manager's store, not the installed tree, where linking from the store is fast.
- **Build outputs**: a compiler cache or a task runner's cache, with declared inputs and outputs, shared remotely so CI, laptops and worktrees all read it.
- **Task results**: a test task that passed on the same inputs is skipped. This is where an undeclared input (a file read by path, an environment variable, a tool's version) becomes a silent pass.
- **The machine**: toolchains baked into the runner image, or a disk that outlives the run and holds the git mirror, the package stores and the image layers.
- **Test data**: a schema snapshot or a template database in place of replaying migrations; fixtures built once.

Check each cache the pipeline already has, from the history:

- **Hit rate.** How many of the last runs took the fast time. A cache that misses half the time is half a cache.
- **What pins the toolchain.** When the compiler or interpreter comes from an environment manager (Nix, a version file, an image), its lock is part of the key. A cache action that reads the runner's own toolchain does not see it.
- **What breaks the key.** Ask the tool to explain a miss. The usual culprit is an input shared by every task that changes often: a root config, a lockfile, a generated file, a timestamp.
- **Who writes it.** A cache written by pull requests is usually unreadable by other pull requests, and it pushes out the default branch's. Write from the default branch and read everywhere.
- **Whether it pays.** Restore plus save against the rebuild. A large cache over a slow store can cost more than the work it holds. Size limits evict quietly.
- **The miss.** The p90 is the miss, and a miss takes the whole pipeline. Make it rarer with the key, and cheaper with the levers below.

## Parallelise

Work that waits behind work it does not depend on. Only the critical path counts, and every new job pays its setup again.

- **Checks in series in one job** become jobs side by side when each job's setup is small beside its work. When setup dominates, keep one job and run the checks at once inside it.
- **A chain of jobs that is only an order of preference** (lint, then test, then build) is flattened. Keep a `needs` where the later job reads the earlier one's output, or where a cheap check deliberately gates an expensive one.
- **One long suite** is split across machines by recorded time, longest first, with tests that have no time yet spread by a hash of their name. Splitting by count or by file name leaves one slow shard, and the slowest shard is the wait. Build once and give every shard the build.
- **Cores.** Compare the runner's core count with the worker settings. A task runner starting several test runners that each take every core starves all of them; a single-threaded step on a large machine wastes it. Work that waits (I/O, a browser, a session) can run more at once than there are cores; work that computes cannot.
- **Startup per worker.** Initialise once and fork, or keep one process with a worker pool, where each worker now imports the world.
- **A shared resource** (a fixed port, one database, a machine-wide lock) turns parallel work into a queue. Give each worker its own.
- **A matrix.** Each cell is a job; ask which cells a pull request needs. Fewer cells on a pull request is a move, below.

## Move

Work this loop does not need for this change. It is the lever that can lose protection, so each move later is the owner's call and names where the full run still happens.

- **By declared inputs.** A task graph runs what a change reaches. It is as sound as the declarations, and in CI it needs enough git history to find the base; a shallow clone makes everything affected, or nothing.
- **By path.** A change to docs alone skips the code checks. A skipped workflow can leave a required check pending forever: end with one job that always runs and reports for the rest.
- **By tier.** A slow suite that rarely fails alone moves to a later loop: a merge queue, the default branch, a nightly. Bring the evidence from the history: in how many runs did this job fail when nothing earlier did? A later loop needs an owner who is told when it goes red.
- **By sample.** A sweep (every size, every pair, every seed) runs a sample early and whole later.
- **By prediction.** Choosing tests by a model of what a change affects is contested: Moab kept every unit test in every run because a missed failure cost its customers more than the seconds. Treat it as the owner's risk, with a full run behind it.
- **Earlier.** A check that often fails in CI and never runs before it gets a fast part in the hook or the gate. The step where the default branch goes red says which check.

## Buy

A faster or closer machine. It costs money every run, so the earlier levers go first: they change which machine is needed.

- **Waiting is part of the wait.** The queue and the machine's start are in the history. Two mid-sized machines can start sooner than one large one.
- **What the work needs.** Cores for compiling and for parallel tests, a fast disk and network for caches and installs, memory before workers start getting killed.
- **A persistent machine** (self-hosted, or a vendor's with a disk that survives) is the strongest cache and the most upkeep: state leaks between runs, and it holds whatever the jobs can reach.
- **Vendor numbers are the vendor's.** Try a runner on this pipeline for a day and read it with the same script.

## Feedback

With speed unchanged, a verdict can still arrive sooner, say more, or be believed more.

- **Time to red.** Inside a job, the cheap checks that fail most go first. Across jobs, run side by side so the first failure shows while the rest run.
- **One failure or all of them.** Stopping at the first failure saves machine time; showing every failure in one run saves a round trip per failure, which matters most to an agent that fixes and pushes again. Choose per loop and say which.
- **A failure names its fix.** The log or the summary gives the one command that reruns this check locally, and the artifacts that explain it (a diff, a screenshot, a log) are uploaded when it fails.
- **The same command locally and in CI.** A local pass then predicts CI. List the differences that remain: versions, environment, secrets, caches.
- **Hangs.** A timeout per job and per test turns a hang into a failure in minutes.
- **Flaky checks.** A red that is not the change's fault teaches everyone to rerun and stop reading. The history counts runs rerun by hand. Fix the cause ([prune-tests' load check](../../prune-tests/references/apply.md) names the usual ones). A retry is the owner's call, and only as one that is counted and listed in the run's summary.
- **Quiet on a pass.** Print what failed and how long each part took. Replayed logs of cached tasks and pages of passing tests are read by nobody and paid for by every agent.
- **A fast loop people use.** A hook holds what takes seconds, because a slow hook is skipped. The instruction files name one command for "what my change affects" and one for "everything".
- **Who hears about red.** A default branch that is red for an hour is a loop nobody is in.

## Where these come from

- [Subminute CI](https://engineering.moab.com/posts/subminute-ci/), Moab: parallelism, caching, hardware and elimination on a large Python and TypeScript monorepo, with every unit test kept in every run.
- [Fast Rust Builds](https://matklad.github.io/2021/09/04/fast-rust-builds.html) and [How to Test](https://matklad.github.io/2021/05/31/how-to-test.html), Alex Kladov: build time apart from test time, CI settings, slow tests behind a switch.
- [Software Engineering at Google, chapter 11](https://abseil.io/resources/swe-book/html/ch11.html): test sizes, and what flakiness costs.
- GitHub's docs on [required checks that never report](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/defining-the-mergeability-of-pull-requests/troubleshooting-required-status-checks) and on [dependency caching](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching).
