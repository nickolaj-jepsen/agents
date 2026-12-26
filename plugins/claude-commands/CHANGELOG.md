# Changelog

## [Unreleased]

## [0.4.0] - 2026-12-26

- **Breaking:** renamed from `claude-compat` to `claude-commands`, which is what it brings: it never read Claude Code's settings, hooks or CLAUDE.md. Remove the old one (`pi remove ~/.nickolaj-agents/claude-compat`) and install this one in its place. Nothing else about it changes, and a stashed draft is kept.
- On npm: `pi install npm:@fireproofed/pi-claude-commands`. If you installed it from `~/.nickolaj-agents` before, run `pi remove ~/.nickolaj-agents/claude-commands` first, or pi loads both.
- Inline `/...` completion no longer pops up root filesystem paths while typing prose, reopens after accepting a skill before punctuation, or triggers on cursor movement alone.
- `ctrl+s` stash stays in sync across concurrent sessions and worktrees, keeps private (`0600`) file permissions, no longer drops drafts stashed before startup completes, and trims CRLF line endings cleanly in previews.
- Leading `/skill-name` followed by punctuation (such as `/grill-me, check this`) now preserves the punctuation.

## [0.3.0] - 2026-12-15

- Type `/` inside a prompt to find a skill by name and insert it with Tab.

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-25

- First versioned release.
