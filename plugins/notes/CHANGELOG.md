# Changelog

## [Unreleased]

- **Breaking:** needs Claude Code 2.1.358 or later.

## [0.0.2] - 2026-12-22

- **Breaking:** needs Claude Code 2.1.352 or later.
- Claude Code: with the footer plugin installed, new notes are counted in its row (`1 new note`) instead of on a line above the prompt; a click reads the newest, and opening `/notes` clears it.
- Antigravity: links `.agents/store` on `SessionStart` and tells the agent where to write repository notes.

## [0.0.1] - 2026-12-15

- **Breaking:** needs Claude Code 2.1.337 or later.
- Claude Code: each note in the terminal's list is one card, and the note the keyboard is on is drawn as a bar in inverse colours in place of the `❯` pointer.
- Claude Code: a long note scrolls in the reader with the wheel and the arrow and page keys while the path above it and the buttons below it stay; Claude counts the rows hidden (`↑ 3 more · ↓ 72 more`).
- Claude Code: `ctrl+x n` opens the notes pane, as `/notes` does.
- Claude Code: in the fullscreen layout a note you read fills the terminal; `Esc` or **Back** docks the list again at the same row. On the main screen the reader stays in the pane.
- Claude Code: in the notes pane Left and Right step through the rows as Up and Down do, instead of Left leaving the pane for the agents view.
- Claude Code: an Enter read together with a Tab or an arrow in the line above the prompt, as on a busy machine, is no longer lost.
- A store per repository, outside git and shared by every worktree, linked into each checkout as `.agents/store` when a session starts.
- `/notes` lists, reads and opens what is in it, in Claude Code and pi; Claude Code's own memory for the project is listed too.
- A note is only handed to an app that is set up: one whose `ready` check fails, such as a terminal with no terminal chosen, is passed over for the next app that takes the file.
- When none can take a note, the message names the app that is there but not set up, or that has no terminal to run in, instead of saying no app is installed.
- Licensed under GPL-3.0-or-later. It stated no licence before.
- Characters in a note or a folder's name that reorder or hide the text around them (the bidirectional marks and the zero-width space) are drawn as `�` instead of taking effect.
- Linking a checkout no longer shows it as dirty for a moment: the link is hidden from git before it is made, so pi's footer stops flashing an untracked `?` beside the branch when a session starts.
- Claude Code: the notes pane no longer shows "Keys here" after it opens with the keyboard on a busy machine, where its focus is recorded a moment late.
