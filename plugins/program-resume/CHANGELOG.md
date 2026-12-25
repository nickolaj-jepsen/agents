# Changelog

## [Unreleased]

- **Breaking:** needs Claude Code 2.1.358 or later.
- Antigravity on macOS: walks parent processes via `ps` so resume reporting finds `agy` when launched through a wrapper or subshell.

## [0.0.2] - 2026-12-22

- **Breaking:** needs Claude Code 2.1.352 or later.
- Claude Code: a session is no longer now and then left unreported when two of its startup events overlapped.
- A session started with `--allow-account-switch`, new in Claude Code 2.1.352, gets its resume command too.
- Antigravity: reports `agy --resume <id>` via OSC 7577 once per conversation when a resume token is available.

## [0.0.1] - 2026-12-15

- Claude Code: tells a terminal that resumes programs (OSC 7577: Herdr, Rex) how to bring the session back, as `claude --resume <id>` with the flags it was started with, and takes that back when you quit.
- Claude Code: `/program-resume` shows the command the terminal holds, or why nothing is reported.
- A launcher can state the command to resume with in `CLAUDE_PROGRAM_RESUME_ARGV`.
