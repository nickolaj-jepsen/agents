# Changelog

## [Unreleased]

## [0.0.3] - 2026-12-26

- **Breaking:** needs Claude Code 2.1.358 or later.
- Claude Code: overlapping startup hooks no longer drop `OSC7577_TOKEN`, disabling and reloading the plugin re-reports the session cleanly, downstream `SessionEnd` hooks no longer see the restored token, `/clear` no longer carries stale write-failure text into the next empty session, and running `/program-resume` in an empty session no longer reports it as resumable.
- Claude Code: sessions started with `--file` are explicitly refused as non-resumable, and `.`/`..` are rejected as bare program names.
- Antigravity on macOS: walks parent processes via `ps` so resume reporting finds `agy` when launched through a wrapper or subshell without splitting multi-word `ps` output into bogus flags.
- Antigravity: strips `-c`/`--continue`, `-r=<id>`, and `-i`/`--prompt-interactive` from resumed commands, refuses non-interactive `-p`/`--print`/`--prompt` runs and malformed `AGY_PROGRAM_RESUME_ARGV`, and preserves empty-string arguments from Linux `/proc`.

## [0.0.2] - 2026-12-22

- **Breaking:** needs Claude Code 2.1.352 or later.
- Claude Code: a session is no longer now and then left unreported when two of its startup events overlapped.
- A session started with `--allow-account-switch`, new in Claude Code 2.1.352, gets its resume command too.
- Antigravity: reports `agy --resume <id>` via OSC 7577 once per conversation when a resume token is available.

## [0.0.1] - 2026-12-15

- Claude Code: tells a terminal that resumes programs (OSC 7577: Herdr, Rex) how to bring the session back, as `claude --resume <id>` with the flags it was started with, and takes that back when you quit.
- Claude Code: `/program-resume` shows the command the terminal holds, or why nothing is reported.
- A launcher can state the command to resume with in `CLAUDE_PROGRAM_RESUME_ARGV`.
