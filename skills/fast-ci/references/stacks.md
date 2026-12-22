# Stacks

What is particular to each stack when pulling the levers of [fast-ci](../SKILL.md). Read the sections for the stack in front of you. Use the versions the repository pins and check a flag with `--help` or the tool's current docs before relying on it: these move. Tool names are what a repository may already have, not a shopping list; a new tool, action or service is the owner's call.

[prune-tests' runner reference](../../prune-tests/references/runners.md) has each test runner's commands for timing, workers and affected-only runs; they are not repeated here.

## GitHub Actions

- **Double runs.** `on: [push, pull_request]` starts two runs for a push to a branch of the same repository with an open pull request. Limit `push` to the default branch (and tags).
- **Superseded runs.** A `concurrency` group of the workflow and `github.ref`, with `cancel-in-progress` true for pull requests and false for the default branch.
- **Timeouts.** A job's `timeout-minutes` defaults to 360.
- **A job is a new machine.** Each pays checkout and setup again. The step table of `ci_history.py` shows what that is here; split a job when its work is many times that.
- **Caches.** A repository gets about 10 GB by default, and an entry unused for a week is evicted. A run reads caches of its own branch and of the base and default branches, never a sibling's: a cache the default branch never wrote helps no new pull request. `actions/cache/restore` and `actions/cache/save` split the two halves, so a pull request can restore without saving.
- **Setup actions cache for you.** `actions/setup-node` (`cache:`), `actions/setup-python` (`cache:`), `astral-sh/setup-uv` (`enable-cache`), `actions/setup-go` take a lockfile-keyed dependency cache as an input. Look before adding `actions/cache` beside one.
- **Path filters and required checks.** A workflow skipped by `paths` never reports, so a check a merge requires stays pending. A job skipped by `if` reports as skipped and passes. End the workflow with one job that `needs` the rest, runs under `if: always()` and fails unless each was a success or skipped; require that job.
- **Merge queue.** The required workflow also triggers on `merge_group`, or the queue waits forever. It is where a full run can live when pull requests run a lighter one.
- **History for affected-only runs.** The default checkout has depth 1. `fetch-depth: 0` with `filter: blob:none` gives the history without the file contents.
- **Matrix.** `strategy.fail-fast` is true by default: one failing cell cancels the others. Set it false where every cell's verdict is wanted in one run.
- **The machine.** Hosted runners differ in cores between plans and between public and private repositories. Print `nproc` in one run and size the workers to it.
- **Reading runs.** `gh run view <id> --log-failed`, `gh run rerun <id> --failed`, `gh run watch <id>`. `$GITHUB_STEP_SUMMARY` takes Markdown for the run's summary page.
- **Third-party actions** run with the job's token and secrets. Pin them the way the repository already does.

Other providers have the same parts under other names: GitLab `interruptible`, `rules:changes`, `needs` and `cache:key:files`; CircleCI `circleci tests split --split-by=timings`; Buildkite `parallelism`.

## Task runners (turbo, nx)

- **Ask it why.** `turbo run <task> --dry=json` gives each task's cache status and inputs without running it; `--summarize` writes each task's time and whether it hit. A CI log folds a task's output into a group printed when the task ends, so the log gives when tasks finished and not how long each took.
- **Inputs.** A file a task reads by path from another package, an environment variable, a tool installed outside the lockfile: undeclared, each is a pass replayed for a change. A `globalDependencies` entry, or the root config itself, that changes often re-runs everything. A package's own `turbo.json` is in the key of each of its tasks, whatever their `inputs` say: an edit to one task there re-runs the others and what depends on them. Count that one cold run in the price of a cache-key fix.
- **Outputs.** A task whose `outputs` leave out a file passes on a miss and fails on a hit.
- **Workers.** turbo runs 10 tasks at once by default, each a runner that may take every core. Cap one layer.
- **Affected only.** `turbo run <task> --affected`, `nx affected -t <task>`. Both need the base commit in the clone.
- **Remote cache.** Signed, written by CI on the default branch, read by pull requests and laptops. A fork's pull request has no token and runs everything; that is the cold wait a contributor sees.

## Node

- `pnpm install --frozen-lockfile` with the store cached; `pnpm install --filter <package>...` for a job that needs one package. The same idea in npm (`npm ci`) and yarn.
- Type checks: `tsc -b` with project references reuses `.tsbuildinfo`; it helps only where that file survives, locally or in a cache.
- Sharding: `vitest --shard=i/n` and `jest --shard=i/n` split by file; Playwright's `--shard` splits by test with `fullyParallel`. Each has a blob or JSON reporter to merge shards into one report.
- Browsers: cache Playwright's download directory on the Playwright version, or use an image that holds it.
- A linter or formatter swap (eslint or prettier to a faster one) changes the rule set: the owner's call.

## Python

- `uv sync --locked` with `setup-uv`'s cache, and `uv cache prune --ci` before the cache is saved.
- Startup: `python -X importtime -c 'import <package>'` ranks imports; `pytest --collect-only -q` times collection. `-p no:<plugin>` turns a plugin off for a run.
- Parallel: pytest-xdist `-n <count>`; pytest-split (`--splits`, `--group`, `--store-durations`) splits across machines by recorded time. With a fork-based runner, `gc.freeze()` after initialising keeps forked workers from copying the parent's heap.
- Databases: one schema per session from a snapshot or a template database, a transaction rolled back per test, a flush where the test needs no commit, and durability off for the test server.

## Rust

- **The build is the wait.** `cargo test --no-run` apart from `cargo test`; `cargo build --timings` for which crates and links take it.
- **Two compiles.** `cargo clippy` type-checks and `cargo test` builds: together they walk the dependency graph twice, with separate artifacts. Run them as two jobs side by side, each with its own cache key. `cargo fmt --check` builds nothing and can run before anything is restored. `cargo clippy --all-targets` already checks the tests, so a `cargo check` beside it is the same work.
- **Cache.** A dependency cache such as `Swatinem/rust-cache` keeps the registry and the dependencies' artifacts, not the workspace's own crates; save it from the default branch only (`save-if`). `sccache` cannot cache what invokes the linker and needs incremental builds off.
- **CI settings.** `CARGO_INCREMENTAL=0`, and debug info off or `line-tables-only` for the dev and test profiles: smaller artifacts, faster links, smaller caches.
- **Tests.** Each file directly under `tests/` is its own binary and its own link. cargo-nextest runs tests in parallel processes with per-test times, splits them with `--partition`, and with `cargo nextest archive` builds once for several shards; it does not run doctests, so `cargo test --doc` stays.
- **Links.** A faster linker (mold, lld) where the toolchain's default is not one already.
- **Native dependencies** come from the image or the environment when they can, not from a vendored build on every miss.

## Nix

- **Entering the shell.** Each `nix develop -c <command>` pays for the flake's evaluation and the shell's start again: seconds a step on a warm store, and one more thing to time. Enter once: one step that runs a script inside the shell, or `nix print-dev-env` written to a file the later steps source.
- **A binary cache.** Without one, whatever `cache.nixos.org` does not hold is built from source on every run. Cachix or another store the default branch pushes to and everyone reads. GitHub-cache-backed Nix caches have broken and returned more than once: check the current state before proposing one.
- **The shell's size.** A shell with browsers and editors is downloaded by a lint job too. A smaller shell per job, or per loop.
- **`nix flake check`** evaluates every output and builds every check. `nix-fast-build` evaluates in parallel and can skip what the cache already holds; several installables in one `nix build` share an evaluation.
- **What the lock gives.** The same `flake.lock` locally and in CI is the same toolchain, so a local pass predicts CI further than on most stacks. Say so when a proposal would move a check out of the shell.

## Containers

- Order image layers by how often they change: the lockfile and the install before the source.
- BuildKit's layer cache has to be exported and imported on a fresh runner (`cache-to` and `cache-from`, to the registry or the CI's cache). A `RUN --mount=type=cache` survives only where the builder's disk does.
- A CI image that already holds the toolchain replaces the setup steps; it needs its own rebuild job and a pin.
- Service containers: a health check and `docker compose up --wait` in place of a sleep. A large image's pull is setup time on every run.
