# Changelog

## [Unreleased]

## [0.5.0] - 2026-12-25

- **Breaking:** needs Claude Code 2.1.358 or later.
- In Claude Code, a folded `Read` group no longer gets a thumbnail from the plugin, as Claude can now draw its own there and the picture showed twice. `Ctrl+O` and `/images` still show the pictures.
- In Claude Code, pictures you paste are left to Claude; the plugin's own preview of them never appeared.
- `/images` lists the newest 12 pictures of a longer folded `Read` group, not its first 12.
- pi: on npm: `pi install npm:@fireproofed/pi-image-preview`. If you installed it from `~/.nickolaj-agents` before, run `pi remove ~/.nickolaj-agents/image-preview` first, or pi loads both.

## [0.4.1] - 2026-12-15

- Rebuilt on the current shared code. Nothing about using it changes.

## [0.4.0] - 2026-12-08

- **Breaking:** needs Claude Code 2.1.337 or later.
- On Claude's terminal, click or press a preview to open its original in your system viewer.
- On Claude's terminal, `/images` opens a pane with a card for each picture the session drew (the newest 12), scrolling, one press from its original.
- On Claude's terminal, `ctrl+x i` at the prompt opens the same pane as `/images`.
- On Claude's terminal, Enter or a click on a card in `/images` shows that picture full, with **Open original**; Escape returns to the sheet.
- On Claude Desktop, a file Claude reads or sends you is drawn as a picture (up to 2 MiB together in one result); VS Code and the mobile apps are unchanged.
- On Claude Desktop, a result with more than 12 attachments draws the first 12 and says how many it left out.

## [0.3.0] - 2026-12-01

- Pi now previews local images linked in replies. Expand to compare more images, or follow **Open original** to the source file.

- Folded previews now grow with the terminal; expanded images have more room, and JPEGs retain more detail when the inline byte limit allows.
- Open a local image at its original resolution from the link under its preview, even when the terminal can’t draw the file.
- Pasted PNG/JPEG images and image blocks from tools such as MCP screenshots can now appear below their native transcript rows.
- Compare images linked in the same reply and reveal more without leaving the transcript. Earlier galleries no longer disappear after 32 image-bearing replies.
- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-25

- First versioned release.
