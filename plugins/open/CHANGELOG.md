# Changelog

## [Unreleased]

- **Breaking:** needs Claude Code 2.1.358 or later.
- macOS: VS Code, Zed and Sublime Merge run their CLIs (falling back to the app bundle binary) so file links jump to the right line.
- Windows: adds built-in VS Code, Sublime Merge, Explorer, Windows Terminal and browser entries.

## [0.0.2] - 2026-12-23

- **Breaking:** needs Claude Code 2.1.352 or later.
- **Breaking:** Claude Code: `ctrl+x f` opens the `/open` menu, where `ctrl+x o` did. Claude Code 2.1.352 takes `ctrl+x o` for allowing a blocked action once.
- Antigravity: exposes `open_checkout` and `git_links` as MCP tools with a bundled `open` skill.
- Claude Code: the menu a click in the footer opens is whole beside a `/buddy` pet, or anything else a plugin draws to the right of the prompt, where its left side was cut off.

## [0.0.1] - 2026-12-15

- Claude Code: the menu pane's "keys here" hint is right after it opens on a busy machine, instead of staying wrong until you press a key.
- The Git menu says `Git did not answer.` when git is too slow, cannot be started or fails in a repository it cannot read, where it said `Not a git repository.`; that line stays for a folder git itself says is no repository.
- **Breaking:** needs Claude Code 2.1.337 or later.
- Claude Code: `ctrl+x g` and `ctrl+x o` at the prompt open the `/git` and `/open` menus.
- Claude Code: what `/open` says on the notification line now replaces the last message instead of stacking, and a failure takes precedence over a notice.
- Claude Code: in the menu pane Left and Right step through the rows as Up and Down do, instead of Left leaving the pane for the agents view.
- Claude Code: a click on the footer's checkout or branch opens its menu at once, even while Claude is working, and no longer leaves an `/open` or `/git` line in the transcript.
- **Breaking:** replaces `git-menu`. `/open` and `/git` keep their names, and `/open plan` still opens the checkout's notes, now through the `notes` plugin that draws them.
- The folder menu has a **Notes** row again, before Copy path: it runs `/notes` rather than holding a list of its own, and where that plugin is not installed the row keeps the menu open and says so, instead of closing it and failing behind it.
- **Breaking:** the apps come from a built-in table with `~/.config/agents/open.json` laid over it, which also names self-hosted forges. `GIT_MENU_TERMINAL` and `FIREPROOF_EDITOR` are no longer read.
- Works in pi as well as Claude Code.
- Licensed under GPL-3.0-or-later. It stated no licence before.
- Clicking the footer's folder or branch opens a compact dropdown in pi and supported fullscreen Claude terminals. Typing `/open` or `/git` still opens the usual sheet or pane.
- Claude Code: each row of the `/open` and `/git` menus is one card, and the row the keyboard is on is a bar in place of the `❯` pointer.
