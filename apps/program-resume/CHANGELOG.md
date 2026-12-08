# Changelog

## [Unreleased]

- Claude Code: tells a terminal that resumes programs (OSC 7577: Herdr, Rex) how to bring the session back, as `claude --resume <id>` with the flags it was started with, and takes that back when you quit.
- Claude Code: `/program-resume` shows the command the terminal holds, or why nothing is reported.
- A launcher can state the command to resume with in `CLAUDE_PROGRAM_RESUME_ARGV`.
