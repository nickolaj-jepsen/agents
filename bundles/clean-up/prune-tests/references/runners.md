# Runners

What each runner gives the steps in [prune-tests](../SKILL.md). Use the version the repository pins and check a flag with `--help` before relying on it. Tool names are what a repository may already have, not a shopping list.

## Any runner

- `time <command>` prints `real` (wall), `user` and `sys`. CPU seconds are `user + sys`, and they stay close to the same on a busy machine where wall time does not. After a `timeout` they are a minimum.
- A test's own time is wall time inside one worker. Across parallel workers these add up to more than the run's wall time, and they stretch under load: rank with them, and take totals from `time`.
- Compare two runs only when they were made the same way. A profiler, a tracer or a different reporter changes the CPU time.
- A package script may install or build before it tests (`pnpm <script>` can run an install first). Time those parts apart, or call the runner directly.
- `uptime` before a baseline. A load average above the core count means the wall numbers are inflated; say so beside them.
- Defeat the cache for the baseline (`--force`, `--no-cache`, a touched input), or the run measures the cache.
- Two runs at once: start the same command twice from two checkouts or worktrees, or twice in one when the runner writes nothing shared. A lock that makes the second wait is itself a finding for step 2: it turns load into queueing.
- The budget check is a script after the run: read the runner's report for the test count, take CPU seconds from `time` or the report, compare both with the tracked file, exit non-zero with the message.

## Task runners (turbo, nx, just, make)

- A task runner multiplies workers: turbo runs 10 tasks at once by default, each a test runner that takes every core. Cap one layer: `turbo run test --concurrency=2`, or one runner process for the whole workspace.
- `turbo run test --summarize` writes per-task timings and cache hits under `.turbo/runs/`. `--dry` shows each task's inputs and why it would rerun.
- `turbo run test --affected` runs the packages a change reaches. A package that reads another's files by path without declaring the input is skipped silently; check before trusting a cache hit.

## vitest

- **Measure.** `vitest run --reporter=json --outputFile=<file>`; sort `testResults[].assertionResults[].duration`, and sum per file. `--reporter=verbose` prints the same per test. Count: `vitest list`.
- **Build apart from tests.** The summary's `Duration` line splits the run into phases: `transform`, `import`, `tests` and others, named by version. A large share outside `tests` is startup cost: heavy imports per file, `jsdom` where `node` would do, isolation per file (`--no-isolate` and `--pool` are the levers).
- **Structure.** One `vitest` per package under a task runner; root `projects` runs them in one process with one worker pool. A `beforeEach` that builds what `beforeAll` could. `test.each` over a full matrix.
- **Workers.** `maxWorkers` in config (a number or a percentage), or `VITEST_MAX_WORKERS`. The default is every core but one.
- **Affected only.** `vitest related <source files> --run`, or `vitest run --changed [ref]`.
- **Repeat and shuffle.** `vitest run <files> --sequence.shuffle --sequence.seed=<n>` in a loop of ten.
- **Waits.** `vi.useFakeTimers()`, `await expect.poll(() => read()).toBe(x)`, `await vi.waitFor(...)` in place of a sleep.
- **Budget.** Test count and summed durations from the JSON report. `slowTestThreshold` only colours the output; it fails nothing.

## pytest

- **Measure.** `pytest --durations=0 --durations-min=0.05 -p no:cacheprovider`: setup, call and teardown are listed apart, so a slow fixture shows as setup. Count: `pytest --collect-only -q`.
- **Build apart from tests.** Collection time is the gap between start and the first test; `--collect-only` alone times it. Slow collection is import cost at module level.
- **Structure.** Function-scoped fixtures that build what a `session` or `module` fixture could. A full `parametrize` matrix; stacked `parametrize` multiplies. A database or container started per test.
- **Workers.** With pytest-xdist, `-n <count>` or `PYTEST_XDIST_AUTO_NUM_WORKERS`. `-n auto` with psutil installed counts physical cores and ignores CPU limits.
- **Affected only.** `pytest <path>::<test>`, `-k <expression>`, `--lf`. With pytest-testmon installed, `pytest --testmon`.
- **Repeat and shuffle.** With pytest-randomly installed every run is shuffled and prints its seed, so loop `pytest <files>` ten times and replay an order with `--randomly-seed=<n>`. Without it, loop and reverse the file order. Under xdist, `tmp_path` is already per test and per worker.
- **Waits.** Inject the clock or use the repository's time-freezing library; poll a condition with a deadline in place of `time.sleep`.
- **Budget.** `--junitxml=<file>` carries the count and per-test time. With pytest-timeout installed, `timeout` in the ini is a ceiling per test; it does not bound the suite.

## cargo test

- **Measure.** Each test binary prints `finished in <n>s`, so cost per binary is free. Per-test time needs cargo-nextest (`cargo nextest run`, when the repository has it) or nightly: `--report-time` and `--shuffle` are refused on stable. Count: `cargo test -- --list`.
- **Build apart from tests.** `time cargo test --no-run`, then `time cargo test`. `cargo build --timings` shows which crates and link steps take the build. In an agent's loop the build often costs more than the tests.
- **Structure.** Every file directly under `tests/` is its own crate, compiled and linked apart: thirty files are thirty link steps on each change to the library. One `tests/it/main.rs` with the files as modules is one. Doctests compile one binary each on older editions. A debug build of a heavy dependency run by every test; `[profile.dev.package.<name>] opt-level` fixes that one crate.
- **Workers.** `cargo test -j <n>` or `CARGO_BUILD_JOBS` for the build; `-- --test-threads=<n>` or `RUST_TEST_THREADS` for the run. Both default to every core.
- **Affected only.** `cargo test -p <crate>`, `--test <target>`, `--lib`, or a name filter after `--`.
- **Repeat and shuffle.** Loop the command ten times. Tests in one binary share a process and run on threads, so shared statics, the working directory and environment variables are the usual order dependence.
- **Budget.** The count from `-- --list`, CPU seconds from `time` over the run step only, so a cold build does not fail it.

## node --test

- **Measure.** `node --test --test-reporter=spec` prints each test's duration; `--test-reporter=junit --test-reporter-destination=<file>` writes it. The summary gives `tests` and `duration_ms`. There is no list mode: the count comes from a finished run.
- **A run that may be cut short.** The built-in reporters print in declaration order, so one slow file holds back the files that finished after it. A custom reporter of a few lines that appends each `test:complete` event (`data.name`, `data.file`, `data.details.duration_ms`) to a file keeps every finished time.
- **Build apart from tests.** Each test file runs in its own process by default, so a file's cost includes starting Node and importing everything the file imports. Many small files with heavy imports are mostly startup; `--test-isolation=none` runs them in one process when the tests share no global state.
- **Structure.** A bundle or build step run per file where `--test-global-setup` could run it once. Child processes started per test.
- **Workers.** `--test-concurrency=<n>`. The default is every core but one.
- **Affected only.** Name the files, or `--test-name-pattern=<regex>`.
- **Repeat and shuffle.** `node --test --test-randomize <files>` in a loop of ten; `--test-random-seed=<n>` replays an order.
- **Waits.** `mock.timers.enable()` from `node:test` in place of a sleep. `--test-timeout` is a ceiling, not a fix.
- **Budget.** The count and `duration_ms` from the reporter, CPU seconds from `time`.

## Browser and terminal suites

- Playwright: `--workers=<n>` (half the cores by default), `--only-changed[=ref]`, `--repeat-each=10 --fail-on-flaky-tests`. Web-first assertions and `expect.poll` already wait on a condition; `waitForTimeout` is a sleep. `webServer.reuseExistingServer` lets one checkout test another's server: derive the port per checkout.
- A terminal driven through a pty: poll the screen for the expected text with a deadline in seconds, then compare. A sleep followed by a snapshot is the load-flaky form. One size per screen unless the layout rule under test is the size.
