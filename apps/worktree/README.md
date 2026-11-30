---
tagline: "Move a pi session into a git worktree and back to the primary checkout, keeping the conversation."
featured: true
requires:
  - "`git`"
  - "`wt`, the worktree manager (a home-manager module, not this flake)"
order: 6
---

Ask pi to work in a worktree, and the session you are in moves there when the turn ends, with its
conversation. You don't start a second session and explain the task again.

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
your own (`--session-dir`, or the `sessionDir` setting), a moved session's file goes there.

## Limits

- pi only.
- A session started with `--no-session` can't move: it is saved to no file, so there is no
  conversation to carry over. The tools say so before a worktree is made.
- A move that doesn't happen, because another extension cancelled it or the host can't switch
  sessions, is reported to the agent and leaves no session file behind.
