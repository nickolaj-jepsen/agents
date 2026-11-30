---
tagline: "Claude Code habits in pi."
featured: false
order: 9
---

If your hands know Claude Code, pi answers some of the same commands and keys once this is
installed. pi matches its built-in slash commands by exact name, so without it `/clear` is sent to
the model as a prompt.

## Use

| You type or press | What happens                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| `/clear`          | Starts a fresh session, as `/new` does.                                                               |
| `/new`            | Starts a fresh session that keeps the model and thinking level you were on, not the startup defaults. |
| `/effort <level>` | Sets the thinking level.                                                                              |
| `/skill-name`     | Runs that skill from anywhere in a prompt. pi's own form is `/skill:name` at the start.               |
| `ctrl+s`          | Stashes the draft and clears the editor. On an empty editor it brings the draft back.                 |

A stashed draft also comes back when you send a prompt. It is kept in one file per repository, which
its worktrees share, so it is still there after `/new`, `/resume` and a restart.

## Limits

pi only, and only in the session you started. Subagents don't load it.
