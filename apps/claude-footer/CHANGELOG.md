# Changelog

## [Unreleased]

- First version: Claude Code's native status line, configured through a `statusLine` setting. It draws the model and its effort, the share used of the model's window, the cost so far, and the checkout with its branch, git state and pull request — the words, layout and narrow-width priority of pi's `chrome`, from one shared status library.
- A reading Claude does not report is left out instead of drawn as a zero; a cost of `0` is drawn, a missing cost is not.
- Labels the host supplied lose their control characters and terminal sequences — the model's name, a branch's name (git accepts a C1 control in one), a checkout's folders — and the row is sized in cells, so it never outgrows the terminal and a folder name cannot clear the screen or break the row in two.
- A machine can add three words of its own through `$CLAUDE_FOOTER_CONFIG`: a profile badge, fast mode, and a plan's rate-limit windows from a configurable fill. None is drawn without one, and `--check-config` says what a configuration was understood as.
- Licensed under GPL-3.0-or-later. It stated no licence before.
