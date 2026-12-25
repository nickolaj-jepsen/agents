# Changelog

## [Unreleased]

## [0.5.0] - 2026-12-25

- **Breaking:** needs Claude Code 2.1.358 or later.
- pi: on npm: `pi install npm:@fireproofed/pi-linear-issue`. If you installed it from `~/.nickolaj-agents` before, run `pi remove ~/.nickolaj-agents/linear-issue` first, or pi loads both.

## [0.4.0] - 2026-12-25

- **Breaking:** needs Claude Code 2.1.352 or later.
- pi 1.8 and later: the model call that writes the draft counts in the footer's cost and in `/session`.
- Antigravity: ships a `linear-issue` skill that drafts issues, checks Linear MCP for duplicates, and confirms via `ask_question` before filing.
- Opens filed issue URLs with `open` first on macOS and `rundll32.exe` on Windows.

## [0.3.1] - 2026-12-15

- Claude Code: the draft pane's "keys here" hint is right after it opens on a busy machine, instead of staying wrong until you press a key.

## [0.3.0] - 2026-12-08

- **Breaking:** needs Claude Code 2.1.337 or later.
- Claude Code: a Linear server's own error is shown as it is and never sent on to another server, so a write cannot be filed twice.
- Claude Code: `ctrl+x l` at the prompt starts a draft and opens the draft pane, as `/linear` does.
- Claude Code: a long description scrolls with the wheel and PageUp and PageDown while the title and the buttons stay, with one count row under it, instead of marker rows to press.
- Claude Code: in the draft pane Left and Right step through the rows as Up and Down do, instead of Left leaving the pane for the agents view, and Up on the description's first line stays in it. Escape in the title's or the description's field leaves it as Cancel does, as on pi, instead of keeping what was typed for the next Enter.
- Claude Code: a Linear server that is signed out, or listed as connected before it takes calls, no longer fails the draft at once with the engine's `no connected MCP tool` error. The draft waits up to ten seconds for a server that can file, then says to re-authenticate with `/mcp`.
- Discard cuts the model calls still running for the draft, the draft itself and the duplicate check, and a reply that arrives later brings nothing back.
- The step being waited for in the draft pane moves: a spinner beside its words on Claude Code (and pi), until the draft is written, fails or is discarded.

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-25

- First versioned release.
