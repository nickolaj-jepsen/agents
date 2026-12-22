---
featured: true
requires:
  - "A git repository"
order: 7
---

While an agent works it reads docs, and some turn out to be wrong: a command that fails, a line the
code contradicts. With docfix the agent files a suggestion instead of editing a doc that is outside
its change. Run `/docfix` to review what has been filed and hand the ones you want back to the agent
as a prompt.

The number of suggestions waiting shows in the footer in pi. In Claude Code it shows above the prompt,
or in the [footer](../footer/README.md) plugin's row when that is installed.

## Use

### In the terminal

`/docfix`, or `ctrl+x d` at the prompt in Claude Code, opens a sidebar on the right: the queue grouped by doc, and at the bottom the suggestion
the keyboard is on, with its newest evidence. Drag the sidebar's left edge to resize it.

| Key                | What it does                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `↑` `↓` or `j` `k` | Move between suggestions. A click on a row's text does the same.                                                          |
| `a`                | Set the suggestion to **Apply**. The same key again leaves it alone.                                                      |
| `d`                | Set it to **Dismiss**. The same key again leaves it alone.                                                                |
| `A` `D` in pi      | Set every suggestion of the doc, as **Apply all** and **Dismiss all** on the doc's row do.                                |
| `e`                | Read all the evidence, as **Read** does. There `a` and `d` set the suggestion, `n` shows the next piece, `Esc` goes back. |
| `Enter`            | The main action: **Draft prompt** when something is set to apply, **Dismiss** when only dismissals are, else **Close**.   |
| `Esc`              | Close, as **Close ×** does. It asks before it throws your choices away.                                                   |

After `a` or `d` the keyboard moves on to the next suggestion you have left alone. In pi a click on a
row's mark steps it through apply, dismiss and left alone; in Claude Code a click on a row moves the keyboard there, and
the **Apply** and **Dismiss** buttons set it.

In Claude Code the pane has the keyboard after `/docfix`, a click in it or `ctrl+x tab`; a line under
it says so when it doesn't.

### In Claude Desktop and VS Code

The queue is a pane of its own. Each row opens in place to its evidence and its **Apply**,
**Dismiss** and **Skip** buttons. **Submit**, at the top, and closing the pane both carry out your
choices.

### What Apply and Dismiss do

**Apply** puts a prompt in your draft without sending it. Review and send it to have the agent
verify the claim, edit the docs and resolve the suggestion. **Dismiss** keeps the report and
suppresses repeats of it. If the draft can't be inserted, the sidebar stays open with your choices
intact.

## Limits

- Suggestions are for Markdown files that git tracks.
- An agent files one only when it found the evidence in the current session. Reading a doc can show
  it a reminder, which files nothing.
- A doc that covers code the agent is already changing is still updated with that change, not filed.
- A report of the same thing from another session raises the suggestion's seen count instead of adding
  a row. A repeat from the same session adds only its evidence.

## How it works

Suggestions live in `.agents/store/docfix/` in the repository. With the
[notes](../notes/README.md) plugin that store is shared by all the repository's checkouts, so every
worktree sees the same queue.

## In Antigravity

A stdio MCP server exposes the `docfix` tool. Lifecycle hooks record unread git-tracked Markdown
paths from `read_file` and `run_command` and inject the one-time reminder before the next model
call.
