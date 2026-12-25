---
requires:
  - "`git`"
  - "`wt`, the worktree manager (a home-manager module, not this flake)"
order: 6
---

Ask pi to work in a worktree, and the session you are in moves there when the turn ends, with its
conversation. You don't start a second session and explain the task again.

In Claude Code, the worktrees Claude makes (`claude --worktree <name>`, EnterWorktree, a subagent's
`isolation: "worktree"`) are made and released through `wt`, so they sit with your other worktrees.
Without `wt`, or outside a git repository, Claude makes its own as before.

## Use

You ask in your own words; pi has two tools for it.

| You ask pi to                        | It calls         | What happens                                                                                                                        |
| ------------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| work in a worktree, named or not     | `enter_worktree` | The session moves to the worktree when the turn ends. A new one starts from the default branch unless you give it a base.           |
| go back to the primary checkout      | `exit_worktree`  | The session moves back. The worktree stays open, so you can return to it.                                                           |
| close the worktree, in so many words | `exit_worktree`  | The session moves back and `wt close` removes the worktree from disk, saving uncommitted work on its branch instead of dropping it. |

Uncommitted changes stay in the checkout you left. pi stays in the worktree after it finishes a task,
so you can test the change and ask for follow-ups there.

To land the work, ask pi to return without closing the worktree, then run this from the primary
checkout:

```bash
wt land my-worktree  # land the named worktree and close it on success
```

The tools work without a UI, so a `pi -p` or JSON-mode run can move too. With a session directory of
your own (`--session-dir`, or the `sessionDir` setting), a moved session's file goes there; a relative
one is taken from the checkout the session moves to.

## In Claude Code

Every working copy Claude makes is made by `wt`, so it sits with your other worktrees and `wt list`,
`wt land` and `wt close` know it: `claude --worktree <name>`, the EnterWorktree tool, and a subagent
with `isolation: "worktree"`. Its branch has the name it was asked for.

When Claude lets a worktree go, the plugin follows `wt`'s own rule that closing never loses work:

| The worktree                                                                                                                        | What happens                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| holds nothing: no changes, and every commit is in the default branch                                                                | `wt close` removes it, and its branch with it.                                                                                                 |
| was made from the commit you were on (a feature branch's, say) and holds nothing since: no changes, its branch still at that commit | `wt close` removes it; its branch is deleted only while it points at that commit, else kept and Claude says so. Your own branch is left alone. |
| otherwise holds changes or commits not landed, and you chose to discard                                                             | `wt close` saves them as a wip commit on the branch; `wt new <name>` brings them back.                                                         |
| otherwise holds changes or commits not landed, and you did not discard                                                              | It is kept as it is.                                                                                                                           |

Without `wt`, or outside a git repository, Claude makes and removes its own worktree as it does
without this plugin.

## Limits

- Claude Code and pi; the Claude half has no pane, command or setting.
- A session started with `--no-session` can't move: it is saved to no file, so there is no
  conversation to carry over. The tools say so before a worktree is made.
- A move that doesn't happen, because another extension cancelled it or the host can't switch
  sessions, is reported to the agent and leaves no session file behind.

## In Antigravity

A stdio MCP server exposes `wt_list`, `wt_new`, `wt_close`, and `wt_land` over `wt`, alongside an
`AGENTS.md` rule reminding the agent to use them instead of raw `git worktree add`.
