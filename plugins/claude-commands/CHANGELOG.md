# Changelog

## [Unreleased]

- **Breaking:** renamed from `claude-compat` to `claude-commands`, which is what it brings: it never read Claude Code's settings, hooks or CLAUDE.md. Remove the old one (`pi remove ~/.nickolaj-agents/claude-compat`) and install this one in its place. Nothing else about it changes, and a stashed draft is kept.
- On npm: `pi install npm:@fireproofed/pi-claude-commands`. If you installed it from `~/.nickolaj-agents` before, run `pi remove ~/.nickolaj-agents/claude-commands` first, or pi loads both.

## [0.3.0] - 2026-12-15

- Type `/` inside a prompt to find a skill by name and insert it with Tab.

## [0.2.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-25

- First versioned release.
