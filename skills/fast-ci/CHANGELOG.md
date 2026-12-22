# Changelog

## [Unreleased]

- The turbo notes warn that an edit to a package's `turbo.json` re-runs all of its tasks and what depends on them.
- Reads the two runs that prove a cache change with `--workflow`, without which the history script left them out.

## [0.0.1] - 2026-12-02

- First version. Maps which check runs in which loop, reads where CI's seconds go from finished runs, proposes what to eliminate, cache, parallelise, move and buy, proves the gate still fails when it should and leaves a timeout as a ceiling.
