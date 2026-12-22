---
featured: false
requires:
  - "`git`, for the branch and its status"
  - "`gh`, when a branch's pull request should be named, or its checks shown"
order: 2
---

One line under the prompt that says which model is answering, where the session is working and what
it has used, and reads the same in pi and in Claude Code. Each part is also a control: click the
model to change it, or the branch for what `/git` offers. There is nothing to run, and it installs
with no configuration.

## Use

- **The model** answering, and the effort it is answering at when the model reasons. A click opens
  the harness's own model picker; the effort chip opens its own effort control.
- **The checkout** as `~/…/worktree`, the last segment lit and the road dimmed, and **its branch**:
  the glyph, the name, an uncommitted change, an in-progress merge, untracked files, conflicts, how
  far it is from its upstream, and the branch's pull request. The pull request's
  checks end the block: `2/5` while they run (`✗1 2/5` once one has failed while others still run), `✓` once all passed, `✗1` once all finished and one failed. They are
  read again after a push, a branch switch or a `gh pr` command. In Claude Code the checkout follows
  the session when it moves into a worktree or back. A click on the checkout opens
  `/open`, a click on the branch `/git`, and a click on the checks opens the first failing check,
  else the pull request's checks page, in the browser (only an `https://` address).
- **The readings**: the share of the model's window the session has used and the window itself, what
  the session was priced at, how fast the model answered, and a cache that stopped holding. In pi,
  another extension's footer statuses are drawn as one plain line each.
- **What waits for you**, in Claude Code: the counts of [docfix](../docfix/README.md) (`docs 3`),
  [spellfix](../spellfix/README.md) (`2 fixes ready`) and [notes](../notes/README.md)
  (`1 new note`), where those are installed. A click opens what the plugin's own line above the
  prompt would, and that line is left out, so the prompt doesn't move when a count comes or goes.
  Where the row has no room for them, the lines above the prompt come back.

| Part     | Click it in pi                                       | Click it in Claude Code                              |
| -------- | ---------------------------------------------------- | ---------------------------------------------------- |
| model    | pi's model picker                                    | `/model`, Claude's own picker                        |
| effort   | pi's thinking cycle                                  | `/effort`, Claude's own slider                       |
| checkout | `/open`                                              | the `/open` menu                                     |
| branch   | `/git`                                               | the `/git` menu                                      |
| checks   | the failing check, or the pull request's checks page | the failing check, or the pull request's checks page |
| a count  | nothing                                              | docfix's pane, spellfix's review or the newest note  |

`/open` and `/git` come from the [open](../open/README.md) plugin. A click opens the folder or Git dropdown directly above the control in pi. Typing the command opens the same actions in a sheet. Neither loses the draft.

### pi

Both harnesses draw the line where their own footer goes; in pi that is the line under the editor.
The model and the effort are pi's own actions, reached through the prompt editor that holds the
keyboard, so the row needs no frame beside it, and its clicks are the keys ctrl+l and shift+tab.

### Claude Code

The line is the hint row under the prompt. Each control runs the engine's canonical command, not a
copy of a menu. The checkout and the branch are the exception: open answers their click itself and
opens its menu at once, so no `/open` or `/git` waits for a turn to end or lands in the
transcript. Without open, the click runs the command. The folder and Git dropdowns float beside the prompt in supported fullscreen terminals. Click a choice or the bottom-edge Close; the prompt keeps the keyboard. Where a float isn’t available, the usual pane opens instead.

## Configure

Nothing personal ships. The row borrows pi's own theme, names no preferred model and assumes nothing
about anyone's account. What belongs to a machine is read from the JSON file `$PI_FOOTER_CONFIG`
names, and validated at that boundary: a field that does not parse is reported in the transcript
(`footer: <file> roles.effort: expected one of …`) and the neutral value stands in for it, so a typo
costs a notification rather than the row.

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

`$PI_CHROME_CONFIG` is still read when `$PI_FOOTER_CONFIG` is not set: the line was the
[chrome](../chrome/README.md) plugin's footer before it moved here, under that name. A machine that
names both reads `$PI_FOOTER_CONFIG`.

### Claude profile and plan warnings

Set `CLAUDE_FOOTER_CONFIG` in Claude’s environment to the absolute path of a JSON file such as
`{ "profile": "work", "limits": { "warn": 70 } }`. The badge leads the row, and a five-hour or
seven-day window appears when Claude reports usage at or above the threshold. Neither requires a
native status-line command. Without a file, neither is drawn.

### Not beside Claude Code's native status line

Claude Code can draw a row under the prompt itself, from the command its `statusLine` setting names.
**Do not run both at once**: the native row and this plugin's would show the line twice. With this plugin installed, leave the
`statusLine` block out of your settings.

## Limits

A Claude Code mod is told less than a pi extension, so the Claude Code row is shorter.

| pi's footer                                                     | Claude's hint row                   | from                                                                            |
| --------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------- |
| provider, dim                                                   | **absent**                          | a Claude mod is given no provider name                                          |
| no permission mode                                              | `⏸ plan`, `⏵⏵ auto`, …, no control  | `$.state` (`engine`, `mode`), which a mod only reads                            |
| the model, bold                                                 | the same                            | pi's model, or `$.session.model()`                                              |
| effort chip `⚡ medium`                                         | the same                            | pi's thinking level, or `turn.step`'s `effort`                                  |
| extension statuses                                              | docfix's, spellfix's and notes'     | the notice each of them publishes in `$.state`                                  |
| cache alarm `cache 72%`, the share of hits when it is low       | `cache cold`, once it holds nothing | pi's cache hits, or `$.session.usage().promptCache`, which has no share         |
| context `42% / 200k`                                            | the same                            | pi's context usage, or `$.session.usage().context`                              |
| cost                                                            | the same, once something is spent   | pi's estimate, or `$.session.usage().cost`                                      |
| speed                                                           | **absent**                          | no reading is exposed to a mod                                                  |
| path, dimmed to its last segment                                | the same                            | pi's checkout, or `$.session.cwd()` and `$HOME`                                 |
| branch: glyph, name, dirty mark, operation, conflicts, upstream | the same                            | git itself, read by each half                                                   |
| pull-request glyph                                              | the same                            | `gh pr view`, once a branch, again when its upstream changes, and after `gh pr` |
| checks `2/5`, `✗1 2/5`, `✓`, `✗1`                               | the same                            | one `gh pr checks --watch` held at a time                                       |

- **A reading the host cannot give is left out**: no context before one is measured, no cost for a
  model that is free, no speed until a reply took long enough to measure, no cache rate from a
  provider that does not report caching, and no `0` standing in for any of them.
- **A cost is an estimate.** What the row shows is the host's own estimate from the model's
  published prices, not a statement about an account.
- **A narrow row gives parts away in order.** The share of the window is a reading, and the model,
  the checkout and its branch outrank it. With no frame and a deep run folder, 70 columns keeps the
  model and the checkout and leaves the share out; from 112 it has room for both.
- No fast mode indicator, telemetry, daemon or desktop service.

## How it works

The words, the colours and the order in which a narrow row gives them away are
[the shared status library](../../packages/runtime/status/README.md), so the two harnesses say the same
thing at the same width. The row fills the width it is given. In Claude Code that is
`viewport.columns - 4`, the cells the engine keeps at each end of the prompt's own rows.

Nothing is faked and nothing is copied. Each control runs the canonical command the plugin that owns
the experience registered. In pi, `/open` and `/git` are invoked through
[`@agents/actions`](../../packages/runtime/actions/README.md), so the plugin that owns each experience
draws the menu.

### Beside the chrome plugin, in pi

[chrome](../chrome/README.md) draws pi's editor top border, and the readings are its natural place
when it is installed: the border renders before the footer, asks this plugin for them each time it
draws (`agents:footer:readings:request`, answered on `agents:footer:readings:offer`), and says which
of them it had room for. Those this row leaves out of that frame, and no others: the share of the
window is one reading in both places (`42% / 200k`, never a bare `ctx 42%`), and one the border
could not fit, because a dialog has taken the editor or the row has no room for a label, is the
row's to draw.

A session with this plugin alone, over pi's stock editor, carries every reading itself. Neither
plugin asks the other to be installed, and neither measures the session twice.
