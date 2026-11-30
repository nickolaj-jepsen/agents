---
tagline: "The line under the prompt in pi and Claude Code: the model and its effort, the checkout and its branch, each part a control that opens the canonical command."
featured: false
requires:
  - "`git`, for the branch and its status"
  - "`gh`, when a branch's pull request should be named (pi)"
order: 2
---

Both harnesses draw it, each where its own footer goes: pi's line under the editor, and Claude
Code's hint row under the prompt. The words, the colours and the order in which a narrow row gives
them away are [the shared status library](../../lib/shared/status/README.md), so the two say the
same thing at the same width.

- **The model** answering, and the effort it is answering at when the model reasons. A click opens
  the harness's own model picker; the effort chip opens its own effort control.
- **The checkout** as `~/…/worktree`, the last segment lit and the road dimmed, and **its branch**:
  the glyph, the name, an uncommitted change, an in-progress merge, untracked files, conflicts, how
  far it is from its upstream and, in pi, the branch's pull request. A click on the checkout opens
  `/open`, a click on the branch `/git`.
- **The readings**: the share of the model's window the session has used and the window itself, what
  the session was priced at, how fast the model answered, and a cache that stopped holding. In pi,
  another extension's footer statuses are drawn as one plain line each.

Nothing is faked and nothing is copied. A reading the host does not report is left out rather than
drawn as a zero, and each control runs the canonical command the plugin that owns the experience
registered: a click and a typed command open the same sheet, and a draft in the prompt is left as it
was.

## Which harness gives what

| pi's footer                                                     | Claude's hint row                 | from                                               |
| --------------------------------------------------------------- | --------------------------------- | -------------------------------------------------- |
| provider, dim                                                   | **absent**                        | a Claude mod is given no provider name             |
| the model, bold                                                 | the same                          | pi's model, or `$.session.model()`                 |
| effort chip `⚡ medium`                                         | the same                          | pi's thinking level, or `turn.step`'s `effort`     |
| extension statuses                                              | **absent**                        | a mod cannot read another's status line            |
| cache alarm                                                     | **absent**                        | no cache reading is exposed to a mod               |
| context `42% / 200k`                                            | the same                          | pi's context usage, or `$.session.usage().context` |
| cost                                                            | the same, once something is spent | pi's estimate, or `$.session.usage().cost`         |
| speed                                                           | **absent**                        | no reading is exposed to a mod                     |
| path, dimmed to its last segment                                | the same                          | pi's checkout, or `$.session.cwd()` and `$HOME`    |
| branch: glyph, name, dirty mark, operation, conflicts, upstream | glyph, name, dirty mark           | git itself, read by each half                      |
| pull-request glyph                                              | **absent**                        | no PR reading is exposed to a mod                  |

The row fills the width it is given. In Claude Code that is `viewport.columns - 4`, the cells the
engine keeps at each end of the prompt's own rows.

## The controls, and how far each reaches

| part     | pi                  | Claude Code                    |
| -------- | ------------------- | ------------------------------ |
| model    | pi's model picker   | `/model`, Claude's own picker  |
| effort   | pi's thinking cycle | `/effort`, Claude's own slider |
| checkout | `/open`             | `/open`                        |
| branch   | `/git`              | `/git`                         |

- **pi.** The model and the effort are pi's own actions, reached through the prompt editor that holds
  the keyboard — pi's own editor or a frame's. So the row needs no frame beside it, and its clicks
  are the keys ctrl+l and shift+tab. `/open` and `/git` are invoked through
  [`@agents/actions`](../../lib/shared/actions/README.md), so the plugin that owns each experience
  draws the sheet.
- **Claude Code.** Each control runs the engine's canonical command, not a copy of a menu, and the
  draft in the prompt survives both a picker and a pane (measured; the engine restores it itself). A
  picker closes on Escape; a pane opened from this row does not take the keyboard, so it is closed
  with its own `Close ×`.

## In pi it is the footer, and it needs no frame

`apps/chrome` draws pi's editor top border, and the readings are its natural place when it is
installed: the border renders before the footer, asks this plugin for them each time it draws
(`agents:footer:readings:request`, answered on `agents:footer:readings:offer`), and says which of
them it had room for. Those this row leaves out of that frame, and no others: the share of the
window is one reading in both places (`42% / 200k`, never a bare `ctx 42%`), and one the border
could not fit — a dialog has taken the editor, or the row has no room for a label — is the row's to
draw. A session with this plugin alone, over pi's stock editor, carries every reading itself.
Neither asks the other to be installed, and neither measures the session twice.

The share is a reading and gives way by the shared ladder: the model, the checkout and its branch
outrank it. With no frame and a deep run folder, 70 columns keeps the model and the checkout and
leaves the share out; from 112 it has room for both.

## Configuration

Nothing personal ships. The row borrows pi's own theme, names no preferred model and assumes nothing
about anyone's account, so it is installable with no configuration at all. What belongs to a machine
is read from the JSON file `$PI_FOOTER_CONFIG` names, and validated at that boundary: a field that
does not parse is reported in the transcript (`footer: <file> roles.effort: expected one of …`) and
the neutral value stands in for it, so a typo costs a notification rather than the row.

```json
{
  "roles": { "provider": "dim", "model": "dim", "effort": "thinking", "path": "dim" },
  "watched": ["anthropic"],
  "routed": ["auto/deepseek-v4.1-flash"],
  "names": { "deepseek-v4.1-flash": "DS Flash" }
}
```

| Key       | What it says                                                                                                                                                                                                                                                                                                                                    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `roles`   | Which of pi's colour roles each secondary word wears: `provider`, `model`, the `effort` chip, and the `path`'s road (the checkout's own name is always `text`). The effort chip defaults to `thinking`, pi's own colour for the level, which is what its editor border takes there; name a role to fix it instead. The others default to `dim`. |
| `watched` | Providers whose spend you watch. A model of theirs is drawn in `error`, so the one word that costs money is the one that reads as an alarm. Default: none.                                                                                                                                                                                      |
| `routed`  | Router models, as `provider/id`, whose physical provider is worth naming beside them. Default: none.                                                                                                                                                                                                                                            |
| `names`   | A short name for a model, by model id, used when the row is too narrow for the catalogue's name. Default: the catalogue name with lab names collapsed (`DeepSeek` → `DS`).                                                                                                                                                                      |

The palette itself, the models pi may use and what a session does with them stay pi's own settings;
this file only says how the row draws what pi reports.

**Moving from chrome.** The line was `apps/chrome`'s footer until it moved into this plugin, and the
file was named by `$PI_CHROME_CONFIG`. That variable is still read when `$PI_FOOTER_CONFIG` is not
set, so a machine that names one keeps the row it had; a machine that names both reads the one this
plugin calls its own. Nothing in chrome reads a configuration file any more.

## Claude Code's native status line instead

`apps/claude-footer` is a command Claude Code runs through its native `statusLine` setting: one row,
no controls, and no mod to load. It stays the way into this line for a session that installs no
plugin. **Do not run both at once**: the native `statusLine` draws its own row under the prompt and
this mod draws another, so a settings file that names the command would show the line twice. With
this plugin installed, leave the `statusLine` block out of the settings a machine or a fixture
writes; the driver's hermetic settings write none, which is what these scenarios run under.

## Missing is absent

A reading the host cannot give is left out: no context before one is measured, no cost for a model
that is free, no speed until a reply took long enough to measure, no cache rate from a provider that
does not report caching, and no `0` standing in for any of them. What the row shows as a cost is the
host's own estimate from the model's published prices, not a statement about an account.

## What it leaves out

No provider name, speed, cache rate or pull request in the Claude row, because a mod is told none of
those. No rate limits, no profile, no fast mode, no telemetry, no daemon and no desktop service. The
Agent Hub of the configuration this was extracted from is not part of this app.
