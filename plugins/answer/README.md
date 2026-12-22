---
featured: true
order: 4
---

When a turn ends with questions, each one becomes a card in the transcript. Click a choice, write
your own answer or add a note, and leave any question unanswered. **Fill prompt** then puts the
reply above your draft, so you answer five questions without typing "Q1: yes, Q2: B…" yourself.

In pi, filling again replaces that reply without touching the draft, its whitespace included.
**Send reply**, where available, sends it without disturbing the draft.

## Use

If you send a different message, run `/answer` to reopen the round. Submitted rounds stay visible in
the current transcript with a **Sent** marker.

### Terminal

Every round, a numbered pick list included, appears as cards in the transcript. Click an answer to
pick it; click the chosen one again to take it back. A question whose recommendation names several
options takes several: its marks are squares, each click or letter adds an option or takes it out,
and **Take A, C** takes the recommended ones. A pick list's rows are lettered by place, with
**Something else** last.

To use the keys below, give the cards the keyboard first: in Claude Code press `Ctrl+x Tab` or `Ctrl+x q` (what `/answer` does), or bind
`Alt+a`; in pi press `Alt+a` or run `/answer`.

| Key                        | Action                                                           |
| -------------------------- | ---------------------------------------------------------------- |
| Option letter              | Pick a row, including write-in (pi allows row numbers)           |
| `j`, `k`                   | Move between the questions and the closing row after them        |
| `n`                        | Add or edit a note; on the closing row, the round's note         |
| `r`                        | Go to the closing row or back to the question                    |
| `Enter` on the closing row | Fill the prompt; with nothing answered, go to the first question |
| `f`                        | Fill the prompt without sending                                  |
| `x`                        | Clear the answer and keep its note                               |
| `y`                        | Take the recommended options, where several are recommended      |
| `s` on the closing row     | Send the answers you have                                        |

The row after the last card counts the answered questions. Click the count to go back to the first
question, or **Fill prompt** to put the reply in the prompt. A card with an answer has a green rail.

You type a write-in or a note in the prompt itself, with the keys you always use there. Click its row
or press its key and start typing: the card shows the words as you type them, and the row above the
prompt says which question they are for. `Enter` saves and `Esc` cancels; either way your draft comes
back to the prompt and nothing is sent. A press on another control of the cards saves first. An
answer may start with `/` or `!`: it is not run. In Claude Code, saving leaves the keyboard with the
prompt, so press `Alt+a` again to go on with the keys; `Tab` takes a file from the `@` list, as
`Enter` saves; and in vim mode `Esc` stays the prompt's, so click **Cancel**. In Claude Code,
`/answer` brings the current card into view.

In pi, a write-in or note you have typed but not saved stays with its round: after `/reload`,
**Resume editing** opens it again, and it is kept when a new round takes the cards' place. An answer
pi refuses to send, for a missing model or an expired sign-in, leaves the round open with its
answers.

### VS Code and Desktop

Each answer is a button of its letter, and a write-in or note opens in place. Where a question takes
several, each button adds its option or takes it out. `/answer` opens the round as a form above the
prompt, with a tab for each question and **Review**, and **Close** to fold
it. In VS Code, use **Add line** to add a line to a note or write-in, then **Save** or **Cancel**.
The footer offers **Fill prompt** and **Send reply**. In Desktop, click **Review answers** and pick a
question number to go back to its card.

## Configure

To add the optional Claude Code binding, merge this entry into `~/.claude/keybindings.json`:

```json
{
  "bindings": [{ "context": "Chat", "bindings": { "alt+a": "abovePrompt:focus" } }]
}
```

## Limits

- The cards are made for each client's fullscreen renderer, which is the default. Claude Code's
  classic renderer is not supported.
- pi's regular terminal mode takes keys only: the terminal owns the scrollback there, so the mouse
  does nothing on a card and you scroll to it yourself.
- A numbered list of steps or findings is not a round, and neither is a lone "Want me to…?" or a
  closing "Have we reached a shared understanding?". Answer those in the prompt.
- Missing a card costs less than a wrong one, so a message that only half fits gets none.

## How it works

Nothing tells the plugin that a message asks something: it reads the message. If you write a skill
or a prompt and want its questions to become cards, these are the shapes it recognises.

- **Numbered questions:** `**Q1. …?**`, `Question 2:`, `## Q3 — …`, or a numbered list where at
  least half the items ask (a question mark anywhere in the item, options or a recommendation), or
  that sits under a line such as "Decisions for you:".
- **One question with lettered options** and a closing question, or a recommendation, or a question
  followed by "Recommended:" or "My recommended answer:". The reply is the answer alone, such as `B`
  or `yes`. With a plain sentence above the options, the closing question is the card's title and
  the sentence stays above the card.
- **A list of alternatives** followed by "Which do you want?" or "Which should I take?", by "Want me
  to go ahead?" over the items as work, or under "Want me to:". It is one card whose rows keep the
  list's numbers; to pick several, write them in the write-in. Only the closing question decides: a
  question that names its own alternatives ("…, or both?", "Which one: this, or that?") gets no
  card, because the list is not what it asks about.
- **A pick list** whose rows end in `build`, `/grill-me` or `/brainstorm`.

Whatever the message says after its last question stays visible after the cards.
