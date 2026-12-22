---
featured: false
order: 8
---

Install it and pi's transcript reads differently. There is nothing to run or press.

- Each assistant reply that has text starts with a `▌` rule, so a one-sentence answer reads as an
  answer and not as one more row among the tool calls around it.
- A collapsed tool result is one line: its status, how long it took, its size and, for a shell
  command, the line it ended on. pi's own collapsed form shows five to twenty lines per result.
  Expand a result to see it whole, as pi draws it.

## Limits

- pi only, and only in the session you started. Subagents keep pi's rendering.
- `edit`, `write`, `ask_user_question` and `docfix` results, results with an image, failures and output
  that is still streaming keep pi's rendering.
- The rule is drawn, not written: `/copy`, `/export` and the model see the reply without it.
