---
featured: true
requires:
  - "`git`"
  - "`gh`, for the pull request"
  - "`xdg-terminal-exec`, for the Terminal row on Linux"
order: 2
---

Two commands take you from the session to the thing it is working on. `/open` opens the checkout in
your editor, your file manager or a terminal. `/git` opens its repository, branch, commit or pull
request in the browser. Each shows a short menu: press a row's number, or click it.

## Use

| Command      | What to use it for                                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/git`       | Open a repository, branch, commit or pull request on GitHub, GitLab or Codeberg, or copy the branch, SHA or PR URL. For a new PR, open the compare page. |
| `/open`      | Open the checkout in an editor, the file manager or a terminal, or copy its path.                                                                        |
| `/open plan` | In pi, the checkout's notes, which the [`notes`](../notes/) plugin draws.                                                                                |

In Claude Code `ctrl+x g` opens the `/git` menu and `ctrl+x f` the `/open` menu from the prompt.

Both commands work in Claude Code and in pi, with the same rows in the same order; pi's folder
menu has a **Notes** row as well. Press the row's
number in a terminal, or click its action in Desktop or VS Code.

- The keyboard starts on the first app that is installed.
- A row that can't run keeps its place and says why, for example `not installed` or `not set up`.
- Links open in the first installed app that takes a link, which is the browser unless you say
  otherwise.
- A press in the first 600 ms after the rows appear or change is ignored, so a second Enter meant
  for the command doesn't open the preselected row. A press while another is still being carried out
  is dropped.

### From the footer

Click the checkout for folder actions or the branch for Git actions. In pi, the dropdown sits directly above the clicked control; use the arrows and Enter, click a row, or press Escape. In a supported fullscreen Claude terminal, the dropdown floats beside the prompt instead; click a row or the bottom-edge Close. Without room or support for a float, Claude uses the pane. In Claude Code the click opens the menu without running `/open` or `/git`, so it opens at once mid-turn and leaves nothing in the transcript.

### pi

Typing `/open` or `/git` opens a sheet over the transcript that stands on the prompt's top rule. The keys are the same
as in Claude Code: the arrows move, Enter or a row's number presses it, and Esc closes the menu. You
can also click a row or Close, and the wheel scrolls a long list.

- The menu shows its own messages under the rows: why a row can't run, that no app takes a link, and
  what's wrong with `open.json`. After a press closes the menu, the transcript says what happened,
  such as `Copied the branch name` or `Couldn't start …`.
- Copy uses pi's clipboard, the same one `/copy` uses.
- Apps start detached from pi, so closing pi leaves them open.
- The folder menu's **Notes** row runs `/notes` with the menu closed, so the sidebar, the reader and
  the store are the ones `/notes` opens. Where the notes plugin is not installed the row says so and
  the menu stays. `/open plan` runs `/notes` too, and it is offered while you type.

## Configure

### The apps it offers

With no configuration, `/open` offers these, in this order. An app that isn't installed is listed
and can't be pressed.

| App           | Linux                           | macOS                                                                             | Windows                     |
| ------------- | ------------------------------- | --------------------------------------------------------------------------------- | --------------------------- |
| VS Code       | `code`                          | `code`, or `/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code` | `code.cmd`, `code`          |
| Zed           | `zed`, or `zeditor`             | `zed`, or `/Applications/Zed.app/Contents/MacOS/cli`                              | —                           |
| Sublime Merge | `smerge`                        | `smerge`, or `/Applications/Sublime Merge.app/Contents/SharedSupport/bin/smerge`  | `smerge.exe`, `smerge`      |
| Files, Finder | `nautilus`, or `xdg-open`       | Finder (`open`)                                                                   | Explorer                    |
| Terminal      | `xdg-terminal-exec --dir={dir}` | Terminal.app                                                                      | Windows Terminal (`wt.exe`) |
| Browser       | `xdg-open`                      | `open`                                                                            | `rundll32.exe`              |

On Linux the Terminal row needs `xdg-terminal-exec` on your `PATH`, and a terminal chosen for it: the
row runs `xdg-terminal-exec --print-id` (the `ready` check below) and says `not set up` when that
fails. Without the program the row says `not installed`; there is no other fallback. To use a
terminal you already have, give the `terminal` app your own command in `open.json`:

```json
{ "apps": [{ "id": "terminal", "command": "kitty", "dir": ["--directory", "{dir}"] }] }
```

### `open.json`

Your own apps and forges go in `$XDG_CONFIG_HOME/agents/open.json`, or `~/.config/agents/open.json`
when that is not set. The file is read each time a menu opens, so an edit applies at once. If it
can't be read, a toast starting `open.json:` says what was left out, and the rest still works.

It holds two lists, both optional.

**`apps`** is a list of apps. Each one has:

| Field      | What it is                                                                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | Its name. Required. The id of a built-in app (`code`, `zed`, `smerge`, `files`, `terminal`, `browser`) changes that app; any other id adds a new one.      |
| `label`    | The row's text. The id when you don't give one.                                                                                                            |
| `command`  | An executable name, or a list of names: the first one found on `PATH` runs. Required for a new app.                                                        |
| `dir`      | Arguments that open a folder. The app is offered for folders only if it has these.                                                                         |
| `file`     | Arguments that open a file, for plugins that open one. `/open` and `/git` don't use it.                                                                    |
| `url`      | Arguments that open a link. An app with `url` is a candidate for the links `/git` opens.                                                                   |
| `terminal` | `true` for a program that runs in a terminal. It starts inside a new window of the `terminal` app, after that app's `dir` arguments.                       |
| `requires` | A path that must exist for the app to count as installed.                                                                                                  |
| `ready`    | Arguments to run with the found command when a menu opens; an app that exits with anything but 0 is listed as `not set up`. Built in for Linux's terminal. |
| `hidden`   | `true` takes the app off the list, built-in or not.                                                                                                        |

The argument lists take `{dir}`, `{file}`, `{line}` and `{url}`. `{dir}` is the checkout, and for a
file the folder it is in when none is given. A file with no line loses `:{line}`.

- A new app needs `command` and at least one of `dir`, `file` or `url`. One that lacks them is left
  out and reported.
- Setting `command` on a built-in app drops its `requires`, because a macOS bundle says nothing about
  another program, and its `ready`.
- Setting `dir`, `file`, `url` or `ready` to `null` removes it from a built-in app: `"file": null`
  stops it from taking files, and `"ready": null` removes its check. `null` for `label`, `command`,
  `requires` or `terminal` is a mistake: it is reported, and the app is left off the menu.
- The ids `copy` and `more`, and any id starting `frame:` or `kit-`, belong to the menu's own rows
  and controls. An app with one is left out and reported.

**The order.** Your apps come first, in your order, each laid over the built-in app with the same
id. The built-in apps you don't mention follow, in their own order. The first installed app that
takes the kind of thing being opened is the default. Put an app first to make it the default.

**`forges`** maps the host of a self-hosted forge to the forge it runs: `github`, `gitlab` or
`codeberg`. A host that has a port is written with it, `git.example.com:8443`. An `http` or `https`
remote is looked up by its host with the port first, then without, and its links keep the remote's
scheme and port; an ssh remote is linked at `https://<host>` with no port. With it, a remote on that
host gets the repository, branch, commit and compare links of that forge.

A complete example:

```json
{
  "apps": [
    { "id": "nvim", "label": "Neovim", "command": "nvim", "dir": ["{dir}"], "terminal": true },
    { "id": "terminal", "command": "kitty", "dir": ["--directory", "{dir}"] },
    { "id": "browser", "command": ["firefox", "xdg-open"], "url": ["{url}"] },
    { "id": "smerge", "hidden": true }
  ],
  "forges": {
    "git.example.com": "gitlab",
    "code.example.org": "codeberg"
  }
}
```

Here Neovim opens the checkout in a new kitty window and is the default, then come Terminal, then
the built-in apps that are left (VS Code, Zed, Files), and Sublime Merge is gone. Links open in
Firefox, or `xdg-open` where there is none.

## Limits

- Without a `forges` entry, `/git` links only `github.com`, `gitlab.com` and `codeberg.org`, because
  a guessed link that 404s is worse than none.
- Creating a pull request is offered for GitHub only.
- A branch that tracks a branch of the same remote under another name (`wip` on
  `origin/feature/real-name`) links the remote's name. A branch pushed to a fork, or to a remote
  other than the one the links go to, links the name it has locally, which the forge's repository
  may not have.
- In pi's RPC mode, where pi draws no terminal UI, the command shows the menu as a numbered list of
  what each row would open or copy and doesn't run anything.

## How it works

In pi the commands are the only owners of these actions. A plugin that draws a control for them in
pi's frame invokes `/open` and `/git` instead of registering its own, so a click and a typed command
open the same menu, and a draft in the prompt is left as it was. See
[`@agents/actions`](../../packages/runtime/actions/README.md).

## In Antigravity

A stdio MCP server exposes `open_checkout` and `git_links` over `~/.config/agents/open.json`, and a
bundled `open` skill routes checkout and forge link requests to those tools.
