---
tagline: "An `ask_user_question` tool: one to four multiple-choice questions in a dialog, which come back to the model as answers."
featured: true
order: 5
---

Gives pi a way to stop and ask you. When a turn needs a decision it can't make alone, the agent calls
`ask_user_question` and a form opens with one to four questions. Pick an option,
write your own answer or add a note, and your answers go back to the agent as data. The form pauses
the turn and leaves your composer draft as it was.

## Use

| Key                           | Action                                                 |
| ----------------------------- | ------------------------------------------------------ |
| Letter, row number or `Enter` | Choose an option or open its write-in                  |
| `Space` or `Enter`            | Toggle a choice in a multi-select; press `s` when done |
| `↑`, `↓` or `j`, `k`          | Move between options                                   |
| `Tab`, `←` or `→`             | Switch steps                                           |
| `n`                           | Add a note                                             |
| `Shift+↑` / `Shift+↓`         | Scroll the preview or review                           |
| `Shift+←` / `Shift+→`         | Scroll a long question                                 |

Click a header step to jump to it. In **Review**, click an answer or press its step number to edit
it, then choose **Send**. **Close**, or `Esc` outside a text field, offers **Discard** and **Keep**
in the header.

An interruption or a reload saves your selections, write-in and notes, including text you had not
yet confirmed with `Enter`. They come back when the agent asks the same questions again in this
session. **Discard** deliberately forgets them.

In a terminal host such as Herdr, an open form reports that pi needs an answer. Answering,
discarding or interrupting it clears that state.

## Limits

- pi only, and not loaded in subagents.
- Outside the terminal it uses the host's own select and input prompts, not the form.
- It answers questions the agent asks through the tool. For questions the agent wrote in chat, use
  [answer](../answer/README.md).
