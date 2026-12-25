# Changelog

## [Unreleased]

- **Breaking:** needs Claude Code 2.1.358 or later.
- **Breaking:** Claude Code: `ctrl+x v` opens the suggestions pane, in place of `ctrl+x d`, which Claude Code 2.1.353 took to deny a blocked command.

## [0.0.6] - 2026-12-22

- **Breaking:** needs Claude Code 2.1.352 or later.
- Claude Code: the count of open suggestions moves from the line above the prompt to the footer plugin's row when that plugin is installed; a click on it opens the pane.
- Antigravity: exposes the `docfix` MCP tool and reminds the agent once per read git-tracked Markdown doc.

## [0.0.5] - 2026-12-15

- pi: a suggestion another session changed since you read it is no longer overwritten or removed by an older copy; the write is refused and the agent is told to look again.
- The tool refuses a `file` with a control character in its name, or one that ends in `/`, and a target that is a link leading out of the repository.
- Nothing is filed or read when the store's `docfix` folder is itself a link elsewhere, and a stored suggestion whose id is not a plain file name is left out of the queue.

## [0.0.4] - 2026-12-08

- Claude Code: `ctrl+x d` opens the suggestions pane on a slow or busy machine too, where it could stay hidden in a terminal narrower than 144 columns.

## [0.0.3] - 2026-12-08

- **Breaking:** needs Claude Code 2.1.337 or later.
- Claude Code: `ctrl+x d` at the prompt opens the suggestions pane, as `/docfix` does.
- Claude Code: in the suggestions pane Left and Right step through the rows as Up and Down do, instead of Left leaving the pane for the agents view.
- Claude Code: a suggestion another session changed since you read it is no longer overwritten or removed by an older copy; the write is refused and says so.
- Claude Code: evidence taller than the pane scrolls under the claim's head row, with the wheel and the arrow and page keys, and the buttons stay in place.
- Claude Code: each row of the suggestions queue is one card, the row the keyboard is on an inverse bar in place of the `❯`; the mark is no longer clicked on its own, so click a row, then Apply or Dismiss (or press `a` or `d`) to set it.
- Claude Code: the tool shows as "Doc suggestion" in the transcript, with a search hint and a when-to-use line for ToolSearch.
- Claude Code: the suggestions pane no longer shows "Keys here" after it opens with the keyboard on a busy machine, where its focus is recorded a moment late.

## [0.0.2] - 2026-12-01

- Files suggestions in `.agents/store/docfix`, made with the first one, without the `agent-notes` command. With the notes plugin every checkout of the repository shares them.
- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.0.1] - 2026-11-25

- First versioned release.
