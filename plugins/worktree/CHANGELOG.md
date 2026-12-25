# Changelog

## [Unreleased]

- **Breaking:** needs Claude Code 2.1.358 or later.
- pi: with a session directory of your own (`--session-dir`, the `sessionDir` setting), a moved session's file goes there again. Since pi 1.8 it went to pi's default directory.

## [0.5.0] - 2026-12-25

- **Breaking:** needs Claude Code 2.1.352 or later.
- Antigravity: exposes `wt_list`, `wt_new`, `wt_close`, and `wt_land` as MCP tools with a bundled usage rule.

## [0.4.1] - 2026-12-15

- pi: `enter_worktree` no longer moves into a worktree folder that holds another branch (or a detached HEAD) than the name asked for, as Claude Code already did not; it says which branch the folder holds and to switch it back or pick another name.

## [0.4.0] - 2026-12-08

- Claude Code: a worktree Claude makes (`claude --worktree <name>`, EnterWorktree, a subagent's `isolation: "worktree"`) is made by `wt new`, so it sits with your other worktrees on a branch of the same name. Without `wt`, or outside a git repository, Claude makes its own as before.
- Claude Code: the worktrees Claude lists include the open ones of `wt list`, and a worktree Claude lets go is released through `wt`: one with nothing to lose is closed and its branch goes with it, one you chose to discard is closed with its changes saved as a wip commit on the branch (`wt new <name>` brings them back), and one with changes you did not discard is kept.
- Claude Code: a worktree Claude made from the commit you were on (a subagent's, from a feature branch) that holds nothing since is closed and its branch deleted, where it used to be kept because `wt` counts your feature branch's commits as its own. Its branch goes only while it still points at that commit, and your feature branch is left alone.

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
