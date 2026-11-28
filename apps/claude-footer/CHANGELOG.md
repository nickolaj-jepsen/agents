# Changelog

## [Unreleased]

- First version: Claude Code's native status line, configured through a `statusLine` setting. It draws the model and its effort, the share used of the model's window, the cost so far, and the checkout with its branch, git state and pull request — the words, layout and narrow-width priority of pi's `chrome`, from one shared status library.
- A reading Claude does not report is left out instead of drawn as a zero; a cost of `0` is drawn, a missing cost is not.
- Labels the host supplied lose their control characters and terminal sequences, and the row is sized in cells, so it never outgrows the terminal.
