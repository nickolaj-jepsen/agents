---
requires:
  - "`hunspell` and its dictionaries"
  - "in pi, a sign-in to Anthropic, or another model named in `PI_SPELLFIX_MODEL`"
order: 3
---

Checks the prompt you are writing before you send it. hunspell flags the words, and one Haiku call
prefetches fixes in the background after typing pauses: typos, real-word mistakes hunspell can't
catch (`form` for `from`), and words to add to your personal word list once you apply. Open the
review, glance over the pre-checked diff list, toggle off any exception, and press `Enter` to apply.

## Use

### Claude Code

In the terminal, `ctrl+q` (or clicking the band) opens a compact batch review above the prompt.
Each row shows a pre-checked diff (`old → new`). Pure casing slips (`claude` → `Claude`) and unsure
words start unchecked so `Enter` applies clear typos only. Pressing `Enter` while Haiku is still
checking queues the apply and writes it as soon as the reply arrives. After applying, the band shows
**Undo** and **Dismiss** without capturing prompt digits, and `/spellfix undo` reverts the last
applied fix and any words it learned even after dismissing the report. With the
[footer](../footer/README.md) plugin the count of misspellings or ready fixes is in its row, to click
there; the review and the report still open above the prompt.

| Key     | What it does                                                   |
| ------- | -------------------------------------------------------------- |
| `enter` | Apply all checked fixes (and learn staged words), then close.  |
| `space` | Toggle the focused row.                                        |
| `↑` `↓` | Move between rows.                                             |
| `d`     | Keep the focused word by adding it to the personal dictionary. |
| `esc`   | Close without changing the draft or the personal dictionary.   |

In Desktop or VS Code, when prefetch finishes the band shows **N fixes ready** with a one-click
**Apply N** button and **Review** to open the native checklist. Click **Skip** or **Include** on any
row, or **Apply N** to apply the checked fixes and commit any staged words.

### pi

`ctrl+q`, `/spellfix` or `/spellcheck` opens the draft as a review: one row per decision, each the
word as written and its replacement in green. The sheet stands on the rule over your prompt, so the
draft it is reviewing stays in sight. Clear typos and real-word fixes start checked; pure casing
slips and unsure words start unchecked. Words Haiku calls correct wait until you apply before they
are written to the personal dictionary.

| Key                | What it does                                                        |
| ------------------ | ------------------------------------------------------------------- |
| `enter`            | Apply all checked fixes (and learn staged words), then close.       |
| `space`            | Toggle a row.                                                       |
| `esc`              | Close without changing the draft or the personal dictionary.        |
| `↑` `↓` or `j` `k` | Move. `PageUp` and `PageDown` move a window; `Home` and `End` jump. |
| `d`                | Keep a word by adding it to the personal dictionary.                |

Click a row to focus it, its mark to toggle it, or a button to act. **Close ×** in the top rule
leaves the draft as it was. The window says how many findings are hidden. `/spellfix undo` reverts
the last applied draft fix and removes the words it learned.

## Configure

### Claude Code

To open the review from any draft, bind `app:toggleDiffNoiseFilter` in the `Global` context of
`~/.claude/keybindings.json`, for example to `ctrl+q`.

```bash
claude plugin list                                # find the installed plugin ID
claude plugin configure spellfix@nickolaj-jepsen    # inspect defaults and change settings
```

Options include `hunspell`, `dictionaries`, `personalDictionary`, and `prefetch` (on by default).

### pi

Configuration is in the environment, so a pi install sets it once:

- `PI_SPELLFIX_HUNSPELL` (`hunspell`): the executable.
- `PI_SPELLFIX_DICTS` (`en_US`): hunspell's `-d`, comma-separated.
- `PI_SPELLFIX_PERSONAL` (none): the personal word list, shared with the Claude Code mod, so a word
  learned in one is known to the other.
- `PI_SPELLFIX_MODEL` (`anthropic/claude-haiku-5-5`): the model the review asks, as
  `provider/model`.
- `PI_SPELLFIX_PREFETCH` (`1`): set to `0` or `false` to turn off background prefetch after typing
  pauses.

## Limits

- In VS Code the band doesn't follow typing: it updates when a turn starts or ends, or when the
  prompt box changes width. The picker there is mouse-only.
- In pi it runs in the session you started, not in subagents.
- In pi a large paste stays its `[paste #n]` marker, and a draft that starts with `!` (a shell
  command) is not checked.
- With pi's stock editor, use the commands or the shortcut to open the review, which then asks for the
  fixes. Inline underlines, automatic rechecks and fixes prepared in the background need an editor that publishes itself on pi's event bus, as the
  [prompt-frame](../prompt-frame/README.md) plugin's does.
