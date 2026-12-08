# Changelog

## [Unreleased]

- Claude Code: a worktree Claude makes (`claude --worktree <name>`, EnterWorktree, a subagent's `isolation: "worktree"`) is made by `wt new`, so it sits with your other worktrees on a branch of the same name. Without `wt`, or outside a git repository, Claude makes its own as before.

## [0.3.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.3.0] - 2026-11-30

- **Breaking:** pi: a session started with `--no-session` no longer moves. It used to be written to a session file on the way; the tools now say it can't move, before a worktree is made.
- pi: the worktree tools work without a UI, so a `pi -p` or JSON-mode run can move into a worktree and back.
- pi: with a session directory of your own (`--session-dir`, the `sessionDir` setting), a moved session's file goes there instead of pi's default directory.
- pi: a move that doesn't happen, because another extension cancelled it or the host can't switch sessions, is reported to the agent and leaves no session file behind.
- pi: `enter_worktree` on the worktree the session is already in answers that there is nothing to move, instead of failing. An agent used to retry that error.

## [0.2.0] - 2026-11-25

- First versioned release.
