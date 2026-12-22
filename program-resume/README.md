---
featured: false
requires:
  - "A terminal that resumes programs (OSC 7577): Herdr 0.1.23 or later, or Rex"
order: 13
---

When your terminal restarts after a reboot, an upgrade or a crash, it can start what was running in
each pane again. With this plugin Claude Code tells the terminal how: `claude --resume <session>`,
in the session's folder, with the flags you started it with. There is nothing to run.
`/program-resume` shows what the terminal was told, or why it was told nothing.

pi reports the same by itself; this is for Claude Code.

## Use

Start `claude` in a terminal that speaks the
[Program Resume Protocol](https://www.superlogical.com/rex/docs/build/program-resume). The terminal
decides which panes it brings back: Herdr the terminals you keep (`hc keep <terminal>`,
`hc run --keep`), Rex the commands a rule trusts.

| When                                                            | What the terminal is told                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| The session gets its first message                              | `claude --resume <id>` and your flags, to run in the session's folder     |
| `/clear`, `/resume`, `/branch`                                  | The session you are in now; nothing while a new one has no message        |
| You quit (`/exit`, `Ctrl+D`, `Ctrl+C` twice)                    | Nothing: the command is taken back                                        |
| The terminal closes or restarts, or Claude Code is told to stop | The command stays, which is what lets the terminal run it when it is back |

The flags are carried as you typed them, without the ones that chose a session (`--resume`,
`--continue`, `--session-id`, `--fork-session`, `--name`, `--from-pr`) and without the prompt.

`/program-resume` prints the command the terminal holds and the folder it runs in, or the reason
nothing is reported.

## Configure

There are no settings.

### A launcher

A wrapper that adds flags of its own, or sets `CLAUDE_CONFIG_DIR`, hides what you typed: Claude Code
sees the wrapper's flags too, and plain `claude` would not find the session. Have the wrapper state
the command to resume with in `CLAUDE_PROGRAM_RESUME_ARGV`, a JSON array of its own name and the
arguments it was given:

```sh
#!/bin/sh
# claude-work: another profile, with a settings file of its own.
CLAUDE_PROGRAM_RESUME_ARGV=$(jq -cn '$ARGS.positional' --args -- claude-work "$@")
export CLAUDE_PROGRAM_RESUME_ARGV
export CLAUDE_CONFIG_DIR="$HOME/.claude-work"
exec claude --settings "$HOME/.config/claude-work.json" "$@"
```

The terminal then runs `claude-work --resume <id>` with the flags you typed, and the wrapper adds
its own again. The name is one the terminal finds on its `PATH`, or an absolute path.

With `CLAUDE_CONFIG_DIR` set and no such statement, nothing is reported.

### Rex

Rex runs a reported command only when a rule in `init.lua` trusts it, one rule for each combination
of flags you use, in the order you type them. This follows the form pi's documentation gives and has
not been tried against Rex:

```lua
local id = rex.match.uuid
rex.set("resume.trust.claude", { command = { "claude", "--resume", id } })
rex.set("resume.trust.claude_plan", {
	command = { "claude", "--resume", id, "--permission-mode", "plan" },
})
```

## Limits

- Linux reads back the flags Claude Code was started with. macOS does so only for a `claude` started
  with no arguments, or through a launcher that states them; it has not been tried there. Windows
  reports nothing.
- Nothing is reported inside tmux or screen, which do not pass the report on, and nothing from a
  session that is not a person's terminal: `-p`, the desktop app, VS Code.
- A flag the plugin does not know stops the report, since what it takes cannot be guessed. So does
  one that starts the session somewhere a resume cannot go back to: `--worktree`, `--tmux`, `--bg`,
  `--cloud`, `--desktop`, `--teleport`. `/program-resume` names the flag.
- A session opened from another folder with `/resume` is reported only when Claude Code was started
  with no flags: a relative path in a flag would point somewhere else there.
- A command over 2048 bytes or 64 arguments is not reported; a terminal need not accept it.
- Herdr starts the command only once the Claude Code it held has ended, which takes a moment after
  the terminal is lost. A core stopped and started again at once opens a shell instead.
- The terminal's token leaves Claude Code's environment at the plugin's first hook, so a Bash
  command, a hook or an MCP server cannot register a command of its own. What Claude Code starts
  before that hook keeps it: another plugin's hook that runs ahead of this one, for one. Where an
  organization's settings hold the change, the token stays and `/program-resume` says so.

## How it works

A terminal that resumes programs puts a token in `OSC7577_TOKEN`. The plugin reads it once, removes
it from the environment, and keeps it in memory only. Each report is one escape sequence written to
`/dev/tty` by a short-lived `sh`:

```text
ESC ] 7577 ; pid=<pid>:time=<seconds>:argv=<base64>,<base64>,...:cwd=<base64>:mac=<hex> ESC \
```

`pid` is Claude Code's own, `mac` the SHA-256 of everything before `:mac=`, a colon and the token.
Taking the command back is the same sequence with `clear=1` in place of `argv` and `cwd`.

`CLAUDE_PROGRAM_RESUME_ARGV` is the one thing another program can build on: a JSON array of strings,
the command's name first, set by whatever starts Claude Code on your behalf. The plugin removes it
from the environment as it does the token, so a Claude Code started further down does not report it
as its own.

## In Antigravity

Lifecycle hooks (`SessionStart` and the first `PreInvocation` of a turn) write an OSC 7577 report
with `agy --resume <conversationId>` to `/dev/tty` once per conversation when `OSC7577_TOKEN` or
`AGY_OSC7577_TOKEN` is set. Set `AGY_PROGRAM_RESUME_ARGV` (JSON array) to override the base command
when launching through a wrapper. Because Antigravity does not strip `OSC7577_TOKEN` itself, a
launcher wrapper can isolate it from tool commands:

```sh
AGY_OSC7577_TOKEN="$OSC7577_TOKEN" env -u OSC7577_TOKEN agy "$@"
```
