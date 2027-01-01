# Changelog

## [Unreleased]

- Reads Antigravity CLI (`agy`) and desktop app (`agy-app`) transcripts from `~/.gemini/antigravity*/brain/`, including skill loads and `~/.gemini/config/skills`, and triggers automatically for Antigravity session questions too.
- Fixes `condense` crashing with `KeyError: 'call_id'` on Antigravity runs, ignores repo-source `SKILL.md` reads when counting Antigravity skill invocations, and strips `read_file` line-number wrappers so Antigravity skill runs match their git commit version.
- Speeds up `--since` (file mtime pre-filter), `session <id>` (path pre-filter before full scan), and multi-skill version matching (indexed per skill).

## [0.0.3] - 2026-12-17

- **Breaking:** `/mine` answers the question and stops. The list of changes to pick from, building the picks and the findings note moved to `/retro <target>`.
- Loads by itself when you ask how your agents have been working across sessions, or before improving a skill or tool from session logs. Typing `/mine` still works.
- A session that loaded `mine` counts up to that point. It was left out whole before, so ordinary work disappeared from later counts once `mine` loaded by itself.
- `runs --skill mine` and `runs --skill retro` read those skills' own runs.
- `work` includes the sessions that ran `mine`, whose typed turns are decisions too.
- New `skills` command: every skill's runs, typed and model-loaded, its last use, and the installed skills that never ran.

## [0.0.2] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.0.1] - 2026-11-25

- First versioned release.
