# Changelog

## [Unreleased]

## [0.0.7] - 2026-12-26

- **Breaking:** needs Claude Code 2.1.358 or later.
- Claude Code: moving to another checkout on the same branch name now clears the old checkout's checks mark and restarts `gh pr checks --watch` in the new checkout; late git, pull-request and usage readings no longer overwrite the row after a checkout switch or `/clear`, and an absent cost clears the previous cost.
- pi: headless sessions (`pi -p`, RPC) no longer spawn `git` or `gh` on tool or turn end, and unmounting the footer clears pending git and hover timers.
- pi: hovering the checks mark now lights only the checks mark (and hovering the branch no longer lights it), a configured non-dim effort role keeps its colour on hover, an empty provider label after sanitisation no longer leaves a gap, and models without cost metadata no longer fail while measuring readings.

## [0.0.6] - 2026-12-23

- Claude Code: the row no longer repeats the permission mode, which Claude's own line right above already shows.
- Claude Code: the row stays on one line beside a `/buddy` pet, or anything else a plugin draws to the right of the prompt: it is laid out in the columns left to it, where it used to wrap.

## [0.0.5] - 2026-12-22

- **Breaking:** needs Claude Code 2.1.352 or later.
- Claude Code: the row shows what docfix, spellfix and notes have waiting (`docs 3`, `2 fixes ready`, `1 new note`), each a control that opens it, in place of their lines above the prompt. Where the row is too narrow, and in VS Code, those lines stay.

## [0.0.4] - 2026-12-15

- Claude Code: the branch block shows a rebase, merge, am or cherry-pick in progress, with its step (`rebase 2/5`), as pi's footer does.
- Claude Code: the pull request's glyph stays when `gh` fails (offline, not signed in, too slow) and is looked up again when the branch's upstream changes, such as a first push from another terminal. A branch with no upstream is not looked up.
- Claude Code: git is asked without taking its optional locks, so the row's polling no longer competes with a commit for the index.
- Claude Code: the checkout and its branch follow the session into a worktree and back (EnterWorktree, ExitWorktree, `/cd`), instead of showing the folder the session started in until the next `/clear` or restart.
- pi: a `gh` that was missing is asked for again when the branch or its upstream changes, instead of never again in the session.

## [0.0.3] - 2026-12-08

- **Breaking:** needs Claude Code 2.1.337 or later.
- Claude Code: the row leads with a configured profile badge, then the permission mode in the glyph and colour of Claude's own line (`⏸ plan`, `⏵⏵ accept edits`, `⏵⏵ auto`, `⏵⏵ don't ask`, `⏵⏵ bypass`), and says nothing in the default mode. It is not a control: no mods API sets the mode, so shift+tab still changes it; and it warns `cache cold` once the prompt cache has expired, so the next message is known to cost a full prompt.
- Claude Code: with `gh` installed and a pull request on the branch, the branch block ends with the pull request's checks: done over total while they run, `✓` once all passed, `✗` and the count once any failed. Without `gh` or a pull request nothing is drawn.
- Claude Code: the branch shows its pull request's glyph, as pi's footer does. The checks are read again after a push, a branch switch or a `gh pr` command, and a click on them opens the first failing check, else the pull request's checks page; only an `https://` address is ever opened.
- pi: the branch block ends with the same checks mark, from one `gh pr checks --watch` a session that is restarted as in Claude Code and ended with the session; a click on it opens the first failing check, else the pull request's checks page. Without `gh` or a pull request nothing is drawn.
- The checks' mark shows a failure while others still run: `✗1 2/3` (the failed count, then done over total) instead of `2/3` alone, in Claude Code and in pi; a click on either part opens the first failing check.

## [0.0.2] - 2026-12-01

- Click the folder or branch for a dropdown of its actions without losing the draft. In pi it sits directly above the control; in fullscreen Claude it uses the prompt float when available.

- In pi the share of the model's window is named with the window itself (`42% / 200k`) wherever the row draws it, as pi's border does, instead of a bare `ctx 42%`: the same reading, on the shared ladder, so it gives way where the checkout or the model needs the room.
- A reading a frame's border had no room for stays the row's to draw, and one the row has no room for is absent from both rather than drawn twice.
- Claude Code: with the open plugin installed, a click on the checkout or the branch opens its menu without running `/open` or `/git`, so nothing is queued behind a turn or written to the transcript.
- Claude Code: a subagent's request no longer takes over the row, so the model and effort stay the main conversation's while a worker runs on another model.
- Claude Code: a `/clear`, a resume or a branch ends the conversation's effort with it, so a new conversation's row no longer shows the level the old one asked for until its first request.
- Licensed under GPL-3.0-or-later. It stated no licence before.
- Claude Code: the row is drawn from the session's first frame, so the model and the checkout are there when the prompt appears instead of arriving a turn late — and a host that has not named a model yet leaves that word out rather than drawing `no model`.
- Claude Code: a machine can add two words of its own through `$CLAUDE_FOOTER_CONFIG`, the document `apps/claude-footer` (Claude's native status line) already reads — the **profile** badge that leads the row, and a plan's **rate-limit windows** once their share reaches a configurable fill, with the five-hour one carrying the clock it resets at. Nothing is drawn without a document. Fast mode is not among them: the mods API reports no such reading.
- Claude Code: the plan's windows are read as the host measures them (`five_hour`, `seven_day`), so a gateway's spend limit is not drawn as one, and a window the plan never reported is absent rather than a zero.

## [0.0.1] - 2026-11-30

- First version: the line under the prompt in both harnesses. In pi it is the footer, with the model and its effort, another extension's statuses, a cache that stopped holding, the checkout and its git, and the readings; in Claude Code it is the row under the prompt's hint, with the model, the effort, the context, the cost, the checkout and its branch.
- Each part is a control that opens the canonical command rather than a copy of a menu: the model its picker, the effort its effort control, the checkout `/open`, the branch `/git`. In pi it needs no frame plugin, and a click is the key the editor already binds.
- In pi the readings sit on the editor's top border when a frame (`chrome`) draws one, and in the row when it does not, so nothing is measured or drawn twice.
- The host's own colours, watched providers, router models and short model names are read from `$PI_FOOTER_CONFIG`, or from `$PI_CHROME_CONFIG` when that is the one a machine sets.
- A reading the host cannot give is left out rather than drawn as a zero.
