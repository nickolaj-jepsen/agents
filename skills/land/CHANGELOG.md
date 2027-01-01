# Changelog

## [Unreleased]

- Landing from inside a worktree tells you how to close it. It said the worktree would close when the session ends, which nothing does.
- Resumes a paused worktree rebase by the worktree's name.
- When the default branch has moved on, the checks run on the rebased commits, in a detached worktree, instead of on the branch as it was.
- Cleans up the detached candidate worktree and temp directory on rebase or check failure, and sanitizes `/` in branch names when writing `/tmp/land/` check logs.
- Makes check discovery, background waits, and moved-checkout notices portable across harnesses (with a report fallback when session messaging is unavailable).

## [0.1.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.1.0] - 2026-11-25

- First versioned release.
