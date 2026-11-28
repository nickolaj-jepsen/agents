# claude-footer

Claude Code's own status line, in the words and the priority [pi's chrome](../chrome/) uses. It is
not a plugin: it is one command, which Claude runs through its native `statusLine` setting and draws
under the prompt, so the session keeps Claude's own footer and this command adds no band, no key and
no click.

```
src/bin.ts        the command: the JSON on stdin in, one row on stdout
src/lib/input.ts  Claude's native status-line document, as the fields this line reads
src/lib/parts.ts  those fields as the footer's parts, and the checkout's git
src/lib/render.ts the row: the shared layout over the parts, painted for a terminal
src/lib/paint.ts  the kit's colour roles as the SGR sequences every terminal has
src/e2e/          a real Claude session in which the settings name this command
```

What it shares with [chrome](../chrome/) is [the status library](../../lib/shared/status/README.md),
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

It runs wherever Claude runs a command: the JSON comes on stdin, and the terminal's width from
`COLUMNS`. It needs `git` on `PATH` for the branch and its marks, and nothing else.

## What it says

From the left: **the model**, the **effort** it is reasoning at, the share used of the model's
window, what the session was priced at, and, at the right edge, **the checkout** and **its git** —
the branch, a dirty mark, an in-progress merge or rebase, untracked files, conflicts, how far it is
from its upstream, and the pull request Claude's own badge reports.

Below, the row gives way in the order chrome's footer does, so at 70 columns the model, the
checkout's own name and the branch are still there: the cost, the window, the effort and the road to
the checkout go first, then the branch's name keeps its glyph, and only at the very edge do the
glyph and the checkout go too.

What it does **not** say, because Claude's native input does not carry it: a provider's name (there
is one provider), another extension's statuses, an agent count, or a response speed. Speed is left
out on purpose: its measurement is not the one pi's footer reports, and the two would not mean the
same thing.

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
