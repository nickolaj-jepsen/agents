# Changelog

## [Unreleased]

- `sandbox.sh` tolerates a missing `~/.config/dms`, validates `--plugin <dir>=<id>`, bails early if `dms` crashes during startup, and warns if the plugin never reports loaded.
- Uses `<skill-dir>/scripts/sandbox.sh` instead of a hardcoded repo path so installed copies run cleanly.
- Drops the steps for `agent-hub`, a plugin that is no longer there to run.

## [0.1.2] - 2026-12-15

- Stopping the sandbox can no longer skip one of its processes.

## [0.1.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.1.0] - 2026-11-25

- First versioned release.
