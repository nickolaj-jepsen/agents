---
featured: true
requires:
  - "A Linear MCP server, connected and signed in"
order: 1
---

Run `/linear [what to file]` and you get a draft issue to review: a title, a description and the
team, status, priority, labels and project it would be filed with. Leave the note out to draft from
the recent conversation. Nothing reaches Linear until you press `Enter` on the draft.

In Claude Code `ctrl+x l` at the prompt drafts from the recent conversation, as `/linear` with no note does. You can also draft from a **You should know** card: open **Learn more**, then choose
**Linear issue** (usually `3` in the terminal).

## Use

The draft opens in a pane in Claude Code. In pi it opens in a sheet that stands on the prompt, so the
prompt stays in sight in front of it. Both terminals take the same keys.

| Key                 | What it does                                                                                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Enter`             | Create the issue. When an open issue may already cover the problem, the button reads **Create…** and `Enter` first shows that issue with two answers: comment on it instead, or create the new one anyway. `Enter` there sends the one you chose. |
| `o`                 | Tick **Then open in Linear** to open the issue in the browser once it is filed. The choice is remembered.                                                                                                                                         |
| `e`                 | Edit the title. `Enter` saves it.                                                                                                                                                                                                                 |
| `x`                 | Edit the description as the Markdown it is filed as. `Enter` saves it and `Shift+Enter` starts a new line, as in the prompt.                                                                                                                      |
| `t` `s` `p` `l` `j` | Open the team, status, priority, labels or project under its row. Pick with a choice's letter, or move with the arrows and press `Enter`. Labels stay open while you tick them; `Enter` closes them.                                              |
| `↑` `↓`             | Scroll the description.                                                                                                                                                                                                                           |
| `d`                 | Discard the draft. It asks first, in the top-right corner.                                                                                                                                                                                        |
| `Esc`               | Put the draft aside. It stays as a line above the prompt.                                                                                                                                                                                         |

Every row and button also takes a click. An `Enter` pressed in the first moment after the draft
appears is ignored, so one meant for the prompt files nothing.

To bring back a draft you put aside, run `/linear` again or click **Open** on its line above the
prompt.

### Claude Code

The pane takes no `Esc` or `Space` of its own. There `0` goes back from a list of choices, `1` ticks
the label under the pointer, and `Esc` leaves the title's field without saving. In the description's
field `Esc` keeps what you typed: `Enter` then saves it, an arrow goes back into the field, and a
second `Esc` closes the pane without saving. **Cancel** takes a click.

In the terminal, `8` also reopens a draft put aside and `9` twice discards it.

### pi

**Discard** on the line above the prompt takes two clicks.

### Claude Desktop and VS Code

The draft reads as the issue it will file. Press the title's **Edit**, or a property (team, status,
priority, labels, project), to change it in place. A property with nothing set reads _None_ beside
**Set**, and **Done** closes the one that is open. Open the suggested issue and choose **Comment
instead** to comment on it. The **Open** and **Discard** buttons on the line above the prompt bring
back or drop a draft put aside.

## Configure

pi drafts with the session's model and reaches Linear through the servers named like `linear` in
`mcp.json`. Sign in once with `/mcp`.

## In Antigravity

The plugin ships a `linear-issue` skill that guides the agent to draft an issue from the
conversation or a note, search the connected Linear MCP server for duplicates, confirm via
`ask_question`, and file only after approval.
