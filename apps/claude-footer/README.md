# claude-footer

Claude Code's own status line, in the words and the priority [pi's footer](../../plugins/footer/) uses. It is
not a plugin: it is one command, which Claude runs through its native `statusLine` setting and draws
under the prompt, so the session keeps Claude's own footer and this command adds no band, no key and
no click.

It is the way into that line for a session that installs no plugin. With the
[`footer`](../../plugins/footer/) mod installed, a `statusLine` naming this command draws a second row under
the prompt, so leave one of the two out.

```
src/bin.ts        the command: the JSON on stdin in, one row on stdout
src/lib/input.ts  Claude's native status-line document, as the fields this line reads
src/lib/parts.ts  those fields as the footer's parts, and the checkout's git
src/lib/render.ts the row: the shared layout over the parts, painted for a terminal
src/lib/paint.ts  the kit's colour roles as the SGR sequences every terminal has
src/e2e/          a real Claude session in which the settings name this command
```

What it shares with [pi's footer](../../plugins/footer/) is [the status library](../../packages/runtime/status/README.md),
not a copy of it: the same words, the same cell-accurate layout, the same order of giving way as the
row narrows, and the same rule that a reading the host did not give is left out rather than drawn as
a zero.

## Install it

Nix gives the command as a program, and a settings file names it:

```nix
# home-manager, or any settings.json this writes
programs.claude-code.settings.statusLine = {
  type = "command";
  command = "${inputs.agents.packages.${pkgs.system}.claude-footer}/bin/claude-footer";
};
```

Or from a checkout, without Nix: `pnpm turbo run build --filter=@nickolaj-jepsen/claude-footer`, then
the same block with `command = "node /path/to/agents/apps/claude-footer/dist/bin.js"`. A project's
`.claude/settings.json` takes the same object, which is how this package's own screen scenarios
configure it.

**Public, and installed from the flake.** It is not on the plugin lists and not a unit with a
release: it is no Claude Code mod and no pi extension, so it has no plugin page, no marketplace
entry, no tag and nothing on the `dist` branch, which holds plugins. `packages.<system>.claude-footer`
is where it lives, `nix flake check` builds and runs it, and anyone consuming this flake installs it
from there. `"private": true` in its `package.json` says exactly that — "no page of its own" — the
same marker Herdr's window carries, and not the unreleased state of a plugin.

It runs wherever Claude runs a command: the JSON comes on stdin, and the terminal's width from
`COLUMNS`. It needs `git` on `PATH` for the branch and its marks, and nothing else.

## What it says

From the left: a configured **profile**, **the model**, the **effort** it is reasoning at, fast mode
when a machine names it, the share used of the model's window, what the session was priced at, a
plan's windows when a machine asks for them, and, at the right edge, **the checkout** and **its git** —
the branch, a dirty mark, an in-progress merge or rebase, untracked files, conflicts, how far it is
from its upstream, and the pull request Claude's own badge reports.

Below, the row gives way in the order pi's footer does — [the shared ladder](../../packages/runtime/status/README.md)
is where that order is written down, step by step, for both hosts — so at 70 columns the model, the
checkout's own name and the branch are still there. What goes before them are the secondary words
(the cost, the window, the effort, a profile badge and fast mode), then the model's long name, then
the checkout's road; then the branch's name keeps only its glyph, a plan's warning gives way, the
model is truncated, and at the very edge the glyph and the checkout go too. Two hosts, one order:
nothing here is a second, subtly different priority.

What it does **not** say, because Claude's native input does not carry it: a provider's name (there
is one provider), another extension's statuses, an agent count, or a response speed. Speed is left
out on purpose: its measurement is not the one pi's footer reports, and the two would not mean the
same thing.

## A machine's own words

Three of the readings below belong to a machine rather than to the line: which **profile** a session
is on, whether **fast mode** is named, and when a **rate-limit window** is worth a warning. The public
command draws none of them for anyone who has configured none. A machine opts in with a JSON file,
which `$CLAUDE_FOOTER_CONFIG` names:

```json
{ "profile": "work", "fast": true, "limits": { "warn": 70 } }
```

| Key       | What it does                                                                                                                                                                                               | Neutral             |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `profile` | The badge drawn first, in the warning colour: the account a session is on.                                                                                                                                 | absent — no badge   |
| `fast`    | Whether the host's fast mode is named `fast`, plain, after the effort.                                                                                                                                     | `false`             |
| `limits`  | Whether a plan's windows warn once a share of them is used, and from which share (`warn`, 0–100; 70 when the object is given without one). The five-hour window carries the local wall clock it resets at. | absent — no windows |

The words come from the host's own document — `fast_mode`, and `rate_limits.five_hour` /
`rate_limits.seven_day` with their `used_percentage` and `resets_at` — so a session with no plan
reporting them draws nothing, and nothing is invented.

The [`footer`](../../plugins/footer/README.md) mod reads this same file, for the same reason: the `profile`
badge and a plan's `limits` windows, from the readings a mod is given (`$.session.usage()`'s
`rateLimits`). It draws no `fast` word, because the mods API reports no fast-mode reading. So one
file configures both rows — and both draw a window at the same fill, since the document and its
policy are [the status library's](../../packages/runtime/status/src/plan.ts), not a copy here.

Which file a session reads is the machine's to decide: `CLAUDE_FOOTER_CONFIG` is read from the
environment the session runs in, so a checkout that is on a different account can point at a
different file (a per-profile variable, or a wrapper that only `export`s and `exec`s the command —
anything a wrapper prints becomes part of the status line, which Claude pads itself). A field that
does not parse costs the word it configures and never the row:

```bash
claude-footer --check-config   # {"config": …, "problems": […]}, exit 1 on a problem
```

Nothing else about a machine is in the row: no palette, no preferred model, no spending policy.

## Missing is absent

`context_window.used_percentage` is null until a reply has landed, and then nothing is drawn for it;
a model with no effort level has no chip. A cost of `0` is a reading and is drawn (`$0.00`), while a
document with no cost field draws no cost at all. What is drawn as a cost is
`cost.total_cost_usd` — what the session's tokens would be priced at, which is not a bill and not a
statement about a subscription.

Every label the host supplied — the model's display name, a branch, a folder — loses its terminal
sequences and every C0, DEL and C1 control before it reaches the row, and the row is measured in
cells, so a wide character cannot push it past the terminal.

## Graphical sessions

This is a terminal status line: Claude Code's terminal UI runs the command and draws its output.
Claude Desktop and VS Code draw their own footer, and no setting here puts this row in them — the
command is not a mod and has no graphical half. Nothing about those surfaces is tested here.

## What it leaves out

It registers no command, hook, key or click. Actions stay with the commands and plugins that own
them: `/open`, `/git` and `/notes` are where they were, and this line reaches none of them. The
personal words a machine may want on its own row — a profile, a rate limit, a preferred model — are
its configuration's to add, not this package's to assume.
