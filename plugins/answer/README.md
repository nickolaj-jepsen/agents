---
requires:
  - "pi 1.10 or later, when it runs in pi"
order: 1
---

When a turn ends with questions, each one becomes a card in the transcript. Click a choice, write
your own answer or add a note, and leave any question unanswered. **Fill prompt** then puts the
reply above your draft, so you answer five questions without typing "Q1: yes, Q2: B…" yourself.

In pi, filling again replaces that reply without touching the draft, its whitespace included.
**Send reply** in Claude Code, or `s` on the closing row, sends it without disturbing the draft.

## Use

If you send a different message, run `/answer` to reopen the round. Submitted rounds stay in the
transcript with a **Sent** marker, after a resume too: Claude Code keeps the last 40 of a
conversation. When new questions repeat one you had answered, its answer and note come along.

### Answer from the prompt

You can skip the cards and type your answers: `1a 2b 3 yes, but only on main`. In a terminal the
cards fill in as you type, and the row above the prompt says how many answers `Enter` sends. They go
out as the same tidy reply.

- Start with a question's number and an answer to it: `1a`, `1 a`, `Q1: a`, `3 yes`, or your own
  words after a colon, `4: keep both`. A question on its own needs no number.
- Words after a letter become its note: `1a but only on main`. Give several letters, `2a,c`, where
  the question takes several.
- After an answer in your own words, start the next one on a new line, after a comma, or with its
  letter: `4: keep both, 5b`.
- Text after a blank line is sent under the answers as you wrote it.
- Typed answers join the ones on the cards. A click on a card moves them there and takes them out of
  the prompt. In Claude Code the cards' keys leave them in the prompt, and `Enter` there sends what
  the cards say.

Anything else is an ordinary message: `1 more thing…`, a numbered list of things to do, or a bare
"yes" to several questions. In a terminal, if the cards don't change, nothing was read as an answer.

### Ask about a question

Not ready to answer? **Ask about it** on a card, or `?`, sends `About Q5: …` as your message. The
round stays open with the answers it has. A lone `Q5: how would that work?` typed in the prompt does
the same.

### Terminal

Every round, a numbered pick list included, appears as cards in the transcript. Click an answer to
pick it; click the chosen one again to take it back. A question whose recommendation names several
options, or whose title says to pick several, takes several: its marks are squares, each click or letter adds an option or takes it out,
and **Take A, C** takes the recommended ones. A pick list's rows are lettered by place, with
**Something else** last.

To use the keys below, give the cards the keyboard first: in Claude Code press `Ctrl+x Tab`, or bind
`Alt+a`; in pi press `Alt+a` or run `/answer`.

| Key                        | Action                                                           |
| -------------------------- | ---------------------------------------------------------------- |
| Option letter              | Pick a row, including write-in (pi allows row numbers)           |
| `j`, `k`                   | Move between the questions and the closing row after them        |
| `n`                        | Add or edit a note; on the closing row, the round's note         |
| `?`                        | Ask about the question; the round stays open                     |
| `r`                        | Go to the closing row or back to the question                    |
| `Enter`                    | Fill the prompt; open a write-in that is the only choice         |
| `Enter` on the closing row | Fill the prompt; with nothing answered, go to the first question |
| `f` on the closing row     | Fill the prompt without sending                                  |
| `x`                        | Clear the answer and keep its note                               |
| `y`                        | Take the recommended options, where several are recommended      |
| `s` on the closing row     | Send the answers you have                                        |
| `y` on the closing row     | Take the recommendation of every question left                   |

The row after the last card counts the answered questions. Click the count to go back to the first
question, **Fill prompt** to put the reply in the prompt, or **Take 5 recommended** to accept the
recommendation of every question you have not answered. A card with an answer has a green rail.

You type a write-in or a note in the prompt itself, with the keys you always use there. Click its row
or press its key and start typing: the card shows the words as you type them, and the row above the
prompt says which question they are for. `Enter` saves and `Esc` cancels; either way your draft comes
back to the prompt and nothing is sent. A press on another control of the cards saves first. An
answer may start with `/` or `!`: it is not run. If you opened the field with a key, the cards have
the keys again after it; `Esc` gives them to the prompt. In Claude Code's vim mode `Esc` stays the
prompt's, so click **Cancel**. In Claude Code, `/answer` or `Ctrl+x q` brings the current card into
view, and leaves the keyboard where it is.

An answer can name files. Type `@` and pick one from the list with `Tab` or `Enter`; in Claude Code
the first `Enter` highlights a file and the next takes it. Claude Code attaches the files of a message
only when you send it yourself, so **Send reply** and `s` put a reply that names a file in the prompt,
and `Enter` there sends it. An image you paste in a write-in or note in Claude Code is saved as a file
under your temporary folder (`claude-answer-…`), and the answer names that file. Save with `Enter`:
nothing else can keep a pasted image. The plugin does not delete these files.

In pi, a write-in or note you have typed but not saved stays with its round: after `/reload`,
**Resume editing** opens it again, and it is kept when a new round takes the cards' place. An answer
pi refuses to send, for a missing model or an expired sign-in, leaves the round open with its
answers.

### VS Code and Desktop

Each answer is a button of its letter, and a write-in or note opens in place. Where a question takes
several, each button adds its option or takes it out. `/answer` opens the round as a form above the
prompt, with a tab for each question and **Review**, and **Close** to fold
it. In VS Code, use **Add line** to add a line to a note or write-in, then **Save** or **Cancel**.
The footer offers **Fill prompt**, **Send reply** and **Take 5 recommended**. In Desktop, click **Review answers** and pick a
question number to go back to its card.

## Configure

To add the optional Claude Code binding, merge this entry into `~/.claude/keybindings.json`:

```json
{
  "bindings": [{ "context": "Chat", "bindings": { "alt+a": "abovePrompt:focus" } }]
}
```

## Limits

- Needs Claude Code 2.1.358 or later, or pi 1.10 or later. A release that needs a newer one says so
  first in its changelog.
- Claude Desktop is experimental: the cards are tested for it, but not in the app itself.
- An update keeps a round you have not sent, with its answers, when you resume the conversation.
- In VS Code and Desktop the cards show answers typed in the prompt once you send them, not as you
  type.
- The cards are made for each client's fullscreen renderer, which is the default. Claude Code's
  classic renderer is not supported.
- pi's regular terminal mode takes keys only: the terminal owns the scrollback there, so the mouse
  does nothing on a card and you scroll to it yourself.
- A numbered list of steps or findings is not a round, and neither is a lone "Want me to…?" or a
  closing "Have we reached a shared understanding?". Answer those in the prompt.
- Missing a card costs less than a wrong one, so a message that only half fits gets none.

## How it works

Nothing tells the plugin that a message asks something: it reads the message. If you write a skill
or a prompt and want its questions to become cards, write them like this. It always gets a card for
each question:

```markdown
**Q1. Which database should it use?**

- **A.** SQLite
- **B.** Postgres

> **Recommended:** A. It is one file.

---

**Q2. Which checks should run? (pick several)**

- **A.** lint
- **B.** types
```

Options and recommendation are optional. `(pick several)`, or "Select all that apply", makes a
question take more than one option. These are all the shapes it recognises:

- **Numbered questions:** `**Q1. …?**`, `Question 2:`, `## Q3 — …`, or a numbered list where
  more than half the items ask (a question mark anywhere in the item, options or a recommendation), or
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
