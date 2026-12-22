---
featured: true
requires:
  - "`git`"
order: 2
---

Agents write plans, findings, reports and screenshots that belong to a repository but not to its
history. With `notes` they go in a **store**: one folder per repository, outside the repository,
that every checkout of it sees as `.agents/store`. A plan written in one worktree is there in the
next, and nothing of it shows in `git status`. Run `/notes` to list and read what is in it.

There is nothing to set up. The plugin links the store when a session starts, and tells the agent
once a conversation to write there.

## Use

### `/notes`

In Claude Code `ctrl+x n` opens the same pane from the prompt or from any pane, where you have not bound that chord yourself.

`/notes` lists the store's notes, its Markdown and HTML files, under the folder each is in: the
folder written to last comes first, and each note has its age beside it. Any other file is an
**artefact**: counted beside its folder, never listed.

| Key                | What it does                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| `↑` `↓` or `j` `k` | Move between notes. A click on a row does the same.                                                   |
| `Enter`            | Read a Markdown note in the pane, or open an HTML note in the browser. A click on a row reads it too. |
| `o`                | Hand the note to your editor, as **Open** does.                                                       |
| `Esc`              | Go back from a note to the list, at the same row, as **Back** does.                                   |

While you read a note, the arrows, Page Up, Page Down and the wheel scroll it.

In pi `/notes` is a sidebar on the right; drag its left edge to resize it. In Claude Code the pane
has the keyboard after `/notes`, a click in it or `ctrl+x tab`. In Claude Code's fullscreen layout a
note you read fills the terminal, and `Esc` or **Back** puts the list back beside the transcript. Claude Desktop and VS Code show the
same list as a pane, each row with **Read**, or **Open** for an HTML note, and the reader with
**Back** and **Open**.

In Claude Code the last group is `memory`: what Claude Code itself saved about the project. That is
its `autoMemoryDirectory` when that is an absolute path or starts with `~/`, else the project's
folder under `~/.claude/projects`. The plugin reads it and never moves it.

### After a turn

When a turn writes notes, a line above the prompt names the newest, or says how many there are:
`✓ Note written: plans/retry-after.md`. Click it to read the newest, or **Dismiss** it. Opening
`/notes` clears it too. In pi the line is a widget for the mouse that names `/notes` for the
keyboard. In Claude Code with the [footer](../footer/README.md) plugin its row says `1 new note`
instead, and a click there reads the newest.

## Configure

Opening a note uses the apps of the [open](../open/README.md) plugin and your
`~/.config/agents/open.json`: a note goes to the first installed app that takes a file (VS Code, then
Zed, by default), an HTML note to the first that takes a link.

## Limits

- There is no editing, deleting or searching in `/notes`. Hand the note to your editor for that.
- A note over 256 KiB is not read in the pane.
- A folder in no git repository has no store, and nothing is created there.
- In a checkout whose `.agents/store` is the repository's own tracked folder, or one a notice says
  is left alone, the agent is not told that the folder is shared.

## How it works

### Where the store is

The stores live in `$XDG_DATA_HOME/agents/store/<name>`, or `~/.local/share/agents/store/<name>`
when `XDG_DATA_HOME` is not set. A repository's name is its main checkout's folder and a short hash
of its path, such as `shop-api-1a2b3c4d`. It is written once to `agents-store-id` in the
repository's common git directory, so every worktree finds the same store and a repository that
moves keeps it.

The plugin links the checkout when a session starts, and again when the session moves to another
checkout or a subagent starts in a worktree of its own. The link is kept out of `git status` by a
line in the repository's `info/exclude`.

If another session holds the store for more than a few seconds, or the link fails, the plugin does
not try that folder again for 30 seconds, so a stuck store cannot slow every prompt. Opening `/notes`
tries again at once, and says when another session is still setting the store up.

### A folder that was there first

When `.agents/store` is already a real folder, because something wrote there before the plugin
linked it:

- **Untracked:** its files move into the store and the link takes its place. If the store already
  has a file of the same name, nothing moves and a notice says which folder to sort out by hand.
- **Tracked by git:** it is the repository's own folder and is left alone, with a notice; `/notes`
  lists it.
- **A link to somewhere else**, or a file: left alone, with a notice.

### Which notes count as new

The line after a turn is about the newest note written this session. The store is shared by every
worktree of the repository, so a note counts only when its modified time falls inside one of this
session's turns, from the turn's start to its end with 2 seconds of slack for the file system's
clock. Notes another session writes between this session's turns are not news here. A note another
session writes while one of this session's turns runs still counts, as the store cannot say whose it
is. Opening `/notes` or dismissing the line starts the count again.

### For another plugin

In pi, `/notes` is the only owner of the notes experience. A plugin that draws a control for it in
pi's frame invokes `/notes` instead of registering its own, so a click and a typed command open the
same sidebar.

## In Antigravity

A `SessionStart` hook links `.agents/store` for the checkout and injects the store instructions when
the folder is shared; a bundled `AGENTS.md` rule reinforces the convention.
