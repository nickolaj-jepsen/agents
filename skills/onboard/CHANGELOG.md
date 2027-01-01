# Changelog

## [Unreleased]

- Images go to `onboard/assets/` and a generated flake to `onboard/devshell/`, the same folders in every step.
- `capture.mjs` finds Chrome/Chromium on macOS, Windows and Linux (and honors `CHROME_BIN`).
- `capture.mjs` creates the output directory if missing, uses the `1280x800` viewport, cleans up its temp profile on startup errors, and fails promptly on Chromium crashes or CDP timeouts.
- Checks whether `.agents/store` is gitignored before writing reports so they aren't committed by accident.

## [0.2.0] - 2026-12-01

- Writes to `.agents/store/` in the checkout the session started in, creating it when it is missing, without the `agent-notes` command; from another worktree it uses that folder's absolute path.
- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.1.0] - 2026-11-25

- First versioned release.
