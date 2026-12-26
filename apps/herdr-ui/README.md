# herdr-ui

The window Herdr itself draws: the nested layout, and the mods that fill it. This is not a Claude Code or pi plugin — it is Herdr's own UI, and NixOS installs it, so nothing here is loaded by an agent. The sources are bundled into `dist/`, the folder Herdr loads.

```
src/layouts/nested.json   the layout: the tab strip on top, the spaces sidebar, the panel
src/mods/nested-answer    the popup that answers an agent's question (Claude Code's or pi's) from the sidebar: the header, the question and its lettered options as the `agents.ask` label of [herdr-bridge](../../plugins/herdr-bridge/README.md) holds them, drawn as plain text; a letter (`a`–`d`) or a click sends the one key the agent's app picks that option with (`1`–`4` for Claude Code, the letter for pi) with `hc keys`, but only if the terminal is still blocked on the same question (else it closes and says the question is gone); Esc closes it, "Open agent" jumps there (`@agents/herdr/ask.ts` reads the label, and `src/shared/answer.ts` decides)
src/mods/nested-header    the tab strip, with the open tabs and their controls, and beside the search button the one that opens the command palette, labelled with its key as Herdr writes shortcuts; a tab Herdr named reads its agent's live title (`tab-label.ts`), a tab you named keeps its name, a wheel notch over the strip moves one tab (`wheel.ts`), and a tab dragged along the strip drops where it is released, anywhere in the window, the others making room while it is held (`drop.ts` works out where it lands; a press that hardly moves is still a click). It also sets the window's title, `<space> · <branch> — N need you` ("1 needs you", "2 need you"), and on macOS the Dock badge, how many need you (`status.ts`)
src/mods/nested-pane      the pane header: upstream's `sheet-pane`, plus a button that jumps back to the end while the pane is scrolled up into history (`jump.ts` decides when; none at the end or on the alternate screen)
src/mods/nested-spaces    the sidebar: every repository on every machine, in one list, each a tab with its machine and name over a card of its checkouts; a checkout is a bar in the machine's color, with a cyan tree when it is a worktree and a `landed` chip once its branch is in the local default branch, or `2/4 landed` while only some of its commits are (`landing.ts` compares by change, so rebased, cherry-picked and same-files regrouped commits count; the chip is dim while commits or uncommitted changes are left; work that was edited on its way in shows no chip), over its agents and shells, each with its state or what it says on a second line; a count on an agent's row opens a row per subagent (what it is doing or was asked, its state, and its model and folder on hover; a click goes to the agent it belongs to), read off the `agents.children` label of the agent's own terminal (`child-row.ts`); the + on a tab or a bar opens `repo-agent-menu`; a machine that needs something from you is a line above the list; the row below it has New space, Add machine, Settings and, when `wt` finds landed worktrees that are clean, idle for an hour and not in the list, their number, which opens `wt clean --all` in a tab on each machine that has some; a folded repository (folded by a click on its tab, or because it has no agents or shells) goes below the open ones, and back to its place when it opens; repositories and checkouts can be dragged into another order, a repository among the open ones or among the folded ones; an agent's row dragged up or down its repo card drops where it is released, anywhere in the window, the others making room while it is held, and the order is kept (stored, and handed to Herdr with `setAgentOrder` so the agent keys follow it; `src/shared/drop.ts` is the file the tab strip uses too; a press that hardly moves, or on a row's Answer or Peek control, is still a click); it scrolls the active space into view, and marks a remote machine that stops agents at logout with a warning that opens Add machine; it lists four entries in the command palette (`mod.json` `palette`): New space (the picker), Open from… (for the shown space's repository, and nothing when the space is no repository), Work queue (the panel's queue) and Next agent that needs you. A blocked agent's row offers an Answer control: with a question label it opens `nested-answer` (or, for several questions or a multi-select one, jumps to the agent); any other ask, such as a permission prompt, shows the message the agent reported and a Peek control, and is never answered from here; pi with no label shows none, and a label is read only for an app whose answer keys are known. The command `nested-spaces.answer` does the same for the agent that has waited longest, and jumps to a pi with no label (`src/shared/answer.ts`, which the popup imports too). "New space" is also the name of Herdr's own palette entry, which starts a shell in a new space at once
src/mods/new-space        the overlay that starts a space
src/mods/open-from        the overlay that opens a checkout
src/mods/open-in          the overlay that opens a path in an editor
                         (`link.ts`: a Ctrl-click on a file link opens it at its line in the app
                         table's editor, a remote file in Zed over ssh; images, PDFs and folders
                         are left to Herdr, except that on another machine only a link ending in
                         `/` is known to be a folder: without the slash the mod cannot tell one
                         from a file, and it opens in Zed over ssh. A `localhost` link with a port, printed on another
                         machine, gets `ssh -N -L` in a background tab of this computer's
                         `tunnels` space, then the table's browser opens it at this end's port:
                         the same port when free here, so the page arrives from `localhost` on
                         this computer and shares its cookies and stored data with other
                         `localhost` pages (inherent to a tunnel). A live tunnel is reused;
                         closing its tab ends it. If ssh fails, a toast says so and Herdr opens the link here.
                         `tunnel-plan.ts` decides; a local terminal's link is Herdr's)
src/mods/repo-agent-menu  the overlay that starts an agent in a checkout, or goes on to
                         `open-from` when opened for a whole repository
src/mods/notes           the panel's notes: the shown repository's store, searched and read
                         (`controller.ts` is what it does; `main.ts` is what it draws)
src/mods/workqueue        the panel's work queue: GitHub reviews and your PRs, and Linear issues
                         (`queue.ts` builds cards, `feeds.ts` fetches, `views.ts` draws, `main.ts` wires the view)
src/shared/               typed helpers shared by mods: `bus.ts` (typed cross-mod `shared()`/`setShared()` channels),
                         `storage.ts` (`localStorage` read/write with fallback validation), `env.ts` (`$XDG_CONFIG_HOME` and remote `$HOME`),
                         `ui.ts` (theme colors, chrome/mod icons, icon button, spinner), `drop.ts` (drag-and-drop landing index),
                         `answer.ts` (blocked-row controls and popup keys), `ago.ts`, `score.ts`, `picker.ts`,
                         `layout.ts`, `machine.ts`/`machine-load.ts`, and `platform.ts`/`windows.ts`
src/types/herdr.d.ts      committed TypeScript declarations generated from `herdr-app check` (`scripts/sync-types.ts`)
scripts/build.ts          bundles the mods and copies the layouts into `dist/` (see The build)
scripts/sync-types.ts     regenerates `src/types/herdr.d.ts` from the installed `herdr-app`
scripts/instance.sh       a Herdr of its own on the build, to drive and photograph (see below)
src/lib/                  fast pure unit specs (`*.spec.ts`) and the artifact's manifest (`manifest.ts`)
src/e2e/                  live Herdr GUI and `herdr-app check` specs (`*.e2e.ts`), run via `test:herdr`
```

## The build

Herdr loads a mod as plain JavaScript and only the files beside it. Every source file in `src/` is strict TypeScript (`tsconfig.json`, `allowJs` disabled), and `scripts/build.ts` bundles each mod into `dist/mods/<name>/main.js` (and `link.js` for `open-in`). A mod may import three kinds of thing:

- its own files (`./queue.ts`);
- the shared folder (`../../shared/drop.ts`), for code two mods need;
- a runtime package: `@agents/launch` (the table of apps), `@agents/notes` (the notes store's steps, which the notes plugin runs too), `@agents/docfix` (a doc suggestion's file, which the Fixes tab reads) and `@agents/herdr` (the labels an agent's bridge writes, and their readers).

What Herdr supplies (`herdr`, `gpui-kit`, `gpui-base`) is never bundled; their TypeScript declarations live in `src/types/herdr.d.ts` (refreshed with `node scripts/sync-types.ts` when upgrading Herdr). Nothing is minified: a bundle keeps its sources' names and doc comments, under a line naming the file each part came from. The mod's `mod.json` and icons are copied beside it, and the layouts as they are.

```bash
pnpm turbo run build --filter=@nickolaj-jepsen/herdr-ui   # write dist/
node scripts/build.ts --watch                             # and again on every save
node scripts/sync-types.ts                                # refresh src/types/herdr.d.ts from herdr-app
```

`dist/` is gitignored. No copy of shared code is committed: there is one `drop.ts`, one `answer.ts`, one `ago.ts` and one `score.ts`, and the notes tab imports the plugin's steps instead of carrying them.

A `mod.json` is Herdr's own manifest (its title, where it sits, what it was cloned from) with one key more, `requires` (see What a mod requires), which the build takes out again and writes into `herdr-ui.json`. Running `herdr-app check` on a mod writes `gpui-kit.d.ts` and `jsconfig.json` beside it for an editor's sake; they are gitignored, and the build leaves them out.

The work queue splits its logic across `queue.ts` (pure cards), `feeds.ts` (GitHub/Linear/clones fetching and `shared("workqueue")` publishing), `views.ts` (panel and menu rendering), `pause.ts` (hidden-window throttling), and `main.ts`, with its two marks `inbox.svg` and `message.svg` beside them. The layout places it twice: in the panel (`panel-body`), and as a `workqueue-feed` block of `0px` whose `feed` props make it the copy that fetches, so the tab strip's count is there before the panel first opens. Both copies read one module-level store, and the feed publishes it via `writeShared("workqueue", ...)`. Its Linear half reads a personal API key from the file the machine's file names (`~/.config/workqueue/linear-api-key` unless it says otherwise), and without one it simply has no Linear section. The feeds (GitHub every 2 minutes, Linear every 5, the clones every 10) do nothing while `window()?.visible` is false: a tick that lands then is remembered, and a 2-second poll refreshes that feed once when the window is seen again (`pause.ts`).

## What a mod requires

The mods are one artifact, deployed together, but they are three kinds of thing, and what each needs from the machine differs:

| Kind             | Mods                                                             | Needs                                                                               |
| ---------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| The layout's own | `nested-header`, `nested-pane`, `nested-spaces`, `nested-answer` | Each other, the layout, and the overlays the sidebar opens.                         |
| The panel's tabs | `notes`, `workqueue`                                             | Nothing of the other mods: either works in any layout that places it.               |
| Overlays to open | `new-space`, `open-from`, `open-in`, `repo-agent-menu`           | Nothing of the layout: any mod or key can open one, and they open Herdr's own mods. |

A mod says what it needs that the artifact does not bring, in `requires` of its `mod.json`:

```json
{
  "place": "none",
  "overlay": { "width": 300, "height": 380 },
  "requires": { "programs": ["gh", "git", "wt"], "mods": ["machine-add"] }
}
```

- `programs` are the commands the mod runs with `exec`, by the name looked up on `PATH`. Name one the mod cannot do its work without; a command it only tries (an editor from the app table, say) is not one.
- `mods` are the mods it opens or reads by name (`openOverlay`, a palette entry, `shared`). One the artifact does not hold is taken to be Herdr's own and listed under `shipped`; `artifact.spec.ts` names those six, so a misspelt name fails there.

The build collects these into `herdr-ui.json` at the root of the artifact, with the mods each layout places and, as `herdr`, the lowest Herdr the mods are tested on (`herdr.minVersion` in this `package.json`: raise it when a mod starts using an API a newer Herdr brought). A deployer (such as [the updates tool](../agents-updates/README.md#what-an-artifact-requires)) can read that file to warn about a missing command, a missing shipped mod, or an older Herdr.

## The machine's file

What differs from one person's machine to the next is not in the mods. They read it from `$XDG_CONFIG_HOME/agents/herdr-ui.json` (`~/.config/agents/herdr-ui.json`), beside the app table's `open.json`:

```json
{
  "checkouts": ["nixos", "dev/*", "dev/mono/projects/*"],
  "workqueue": {
    "workOrg": "acme",
    "agents": { "work": "claude-work", "personal": "claude" },
    "linearKeyFile": "~/.config/workqueue/linear-api-key"
  },
  "tunnels": { "space": "tunnels" },
  "machines": { "home": "wsl", "colors": { "": "#CF6A4C", "dev": "purple" } }
}
```

| Key                       | What it is                                                                                                                                                                                               | Without it                                                                                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkouts`               | Folders that may hold checkouts, as globs under home. New space offers them on every machine, and the work queue matches a PR to a clone in them.                                                        | `["dev/*"]`                                                                                                                                               |
| `workqueue.workOrg`       | The GitHub organisation whose pull requests are the Work tab; the rest are Personal. A Linear issue is offered that organisation's clones.                                                               | Every pull request is Work.                                                                                                                               |
| `workqueue.agents`        | The agent a card starts, per tab, by its key in Herdr's programs.                                                                                                                                        | `claude` for both                                                                                                                                         |
| `workqueue.linearKeyFile` | The file holding a Linear personal API key: an absolute path, or one under `~/`.                                                                                                                         | `~/.config/workqueue/linear-api-key`                                                                                                                      |
| `tunnels.space`           | The named space this computer's ssh tunnels are tabs of.                                                                                                                                                 | `tunnels`                                                                                                                                                 |
| `machines.colors`         | Each machine's color in the sidebar, by its name in `hc machine ls` and `""` for this computer: a Flexoki accent (`red`, `orange`, `yellow`, `green`, `cyan`, `blue`, `purple`, `magenta`) or `#rrggbb`. | This computer purple, the others yellow, magenta and blue in the order of their names, skipping any the file gave a machine. Cyan is the worktree's tree. |
| `machines.home`           | The machine the work is on, by its name in `hc machine ls`: the work queue's `gh`, its clones and Linear key, and the notes are read there. For a window on Windows with the checkouts in WSL.           | This computer.                                                                                                                                            |

The file is optional and so is each key. It is read again before each use (a queue refresh, an opened New space, a clicked link, and every 15 seconds for the sidebar's colors), so an edit needs no restart. A key that is wrong takes its default, and the work queue says which in a dim line at its top. A checkout glob is plain names and `*` only, since it is put in a shell script that also runs on other machines: `~/dev/*` and `dev/*` are the same, and anything with `..`, a space or a shell character is refused.

`src/shared/machine.ts` holds the defaults and the reading, and is pure; `machine-load.ts` asks Herdr for the file. Home-manager, or the person, writes the file: nothing in this repository does.

## On Windows

"This computer" is Windows itself unless Herdr's `wsl` setting puts it in a distribution. The mods work either way, and best with a distribution as a machine beside Windows: New space offers each one that is no machine yet (`NixOS (WSL)`), and a click adds it with `hc machine add --via 'wsl.exe -d NixOS -e sh -c'`. With `machines.home` naming it, the work queue and the notes are the distribution's.

- The machine's file is the one under the Windows home folder, `%USERPROFILE%\.config\agents\herdr-ui.json`.
- Deploying the built artifact from WSL into Windows' Herdr config folder works the same way as on Linux (copying `mods/` then `layouts/`; see [the updates tool](../agents-updates/README.md#herdr-on-windows-deployed-from-wsl)).
- `wt` on Windows is Windows Terminal, so no mod starts it there: worktrees are made on a machine that has the real one.
- "Open in" offers VS Code and Explorer. A Ctrl-click on a file of another machine opens it in VS Code, over WSL or ssh; a file of Windows' own is left to Herdr. A `localhost` link from a distribution opens as it is, since WSL forwards its ports.
- The header draws the minimize, maximize and close buttons, which Windows leaves to the layout.
- Notes need a shell, so Windows' own folders have none. Those of a machine are written with `hc file edit`, which replaces one piece of text: a change of more than 24,000 characters is refused.

`src/shared/platform.ts` holds the rules and is pure; `windows.ts` asks Herdr where it runs.

## The Notes tab

The queue's neighbour in the panel is the shown repository's store: the folder of Markdown that agents write plans, reports, ideas, findings and doc fixes into (`.agents/store`), the same folders and ages `/notes` lists, and beside them, read-only, Claude Code's memory for the repository and the artifacts of the Antigravity conversation in use. The heading names the repository (its main checkout's folder, so a worktree shows the repository, not the branch) and says how many notes there are; the store's path is its tooltip. Under it are one search field over every tab and six tabs, each a list of one kind of note, showing what matters for that kind.

- **Recent** lists every note by when it was written (Since yesterday, Earlier in the month, then a month each), with a mark for its type and the type in words. A plan, a report or a folder of notes is one row, not one for each file in it; a doc fix is titled "Fix" and its file, with the claim under it. A row of chips filters by type, which is how a note that fits no other tab is found. A dot after the tab's name is for notes written since the repository was first seen this session; opening the tab clears it.
- **Plans** groups plans as Waiting on you (a step is `parked` or `blocked`, unless it is blocked by another step of the same table), Unfinished, one group for each stage of a plan that has no steps yet (Handoff written, Requirements only, Draft, Research notes only), Done and Archive. The first two show the plan's title, its next step and how many steps are done; the rest are a line. A group's heading folds, and Done and Archive start folded. The number on the tab is the plans waiting on you.
- **Reports** shows a title, two lines of summary for a research report that has sources, then its topic, reading time and age.
- **Ideas** has a heading for each file of ideas or findings, a row for each item with its size at the right, and a switch between No decision and Decided; a decided item shows the status word the file records. There is no number on the tab: a count of what the files don't decide would be a guess.
- **Fixes** shows doc fixes that are still open: the file and line in monospace, its kind (Wrong, Missing, Stale), up to three lines of the claim, and who found it and when. The number on the tab is the open ones.
- **Files** is the tree: Folders, Loose files, and, marked Read-only, Claude Code's memory and the Antigravity artifacts. A folder's count is the notes below it, a folder sorts before a file, no folder opens itself, and what was opened is remembered for the repository. Collapse all and Expand all are in the heading.

Only what a note records is shown: no status is guessed from prose, and a value the tab doesn't know is shown as written. Rows are told apart by the pointer's fill and the keyboard's. The colours are the theme's, with two repairs for a theme that needs them: a hover that is the canvas itself (fireproof's) is made the middle of canvas and selected, and any text colour under 4.5:1 on a plain, hovered or selected row is lightened until it is not (graphite's `dim`, fireproof's `dim`, `accent` and `blocked`).

**The keys.** A press on a list, or Enter on a row, gives the panel the keyboard; the tab is not `focusable`, so `pane.go` never lands on the layout's 0px feed copy. `↑` and `↓` (or `k`, `j`) walk rows and headings; `Enter` reads a note, or folds a heading, or opens a folder; `Esc`, `←` and `Backspace` go back, and `Esc` then clears the search, then closes the reader that is open. `/` puts the cursor in the search field, where every key is the field's. The tabs: `1` to `6` choose one, `]` and `[` step to the next and the previous; while a search's results are drawn they do nothing. In the reader's list: `c` shows or hides its contents. Beside those, a list has its own: Plans `Enter` folds, Ideas and Fixes `space` chooses a row, Ideas `p` picks, `r` rejects, `y` confirms replacing a status the item already has, `u` undoes; Fixes `a` applies, `d` dismisses, `u` undoes; Files `→` (or `l`) opens a folder and then steps into it, `←` (or `h`) closes it and then steps out. A key held with ctrl, alt or the platform key is never the panel's: those are Herdr's (`ctrl-shift-1` selects a space, `ctrl-tab` the next one), and the digits and brackets are not used by any list.

**Reading.** A note opens in a large reader that floats over the terminal or docks beside it (a block of the layout, so it stays when the tab is changed, and drawn as a rounded card). The first time it floats; after that it opens in the mode used last, and that is remembered across a restart. Only the floating window's title bar drags it. A docked reader's text can be selected and copied with the mouse; a floating one's cannot (Herdr 0.1.21). The header has a contents button at the left, the kind of note, then the actions and Close; the contents panel lists the plan's or report's other notes (status, handoff, sources) and the open note's headings, is open when floating and closed when docked (each mode keeps its own), and where the reader is too narrow for it beside the text it lies over the text and closes when something is picked. A plan opens on a status page (progress, the owner's questions with an Answer button, open steps, its notes) with the rest of its PROGRESS.md (rulings, surprises, log) under it as Markdown, an idea or finding list as numbered items with their fields, a doc fix as the file, what it should say and the evidence, a source of a report as question, takeaway and gaps, and anything else as Markdown with the search's words painted in it; a note's front matter (Claude Code's memory notes have it) is drawn as dim `key: value` lines apart from its words, raw HTML shows as text, and a click follows only web and mail links. A note over 256 KB says so and is not read; Edit hands it to your editor, and an HTML note's Open in browser to the browser, through `~/.config/agents/open.json`, the notes plugin's own table. A row of a list can also be dragged onto a terminal pane, which receives the absolute path quoted and without Enter (`drag_paths`).

**At the least width.** The panel can be as narrow as 280 px: the tab bar is set smaller, with no boxes round its numbers, whenever the boxed set would not fit its tabs and badges, so that all six always do; in a docked reader too narrow for its title and its labels, Edit, Float and Close are icons with their names as tooltips and the paste button names its terminal by program only; the type chips wrap onto a second line; and a row's title is cut to its row.

**What it says when there is nothing.** Each tab has its own empty state (No plans yet, No reports yet, and so on), says "Reading this repository's store…" while the first read goes, and for a folder in no git repository, no folder at all, or a folder on another machine ("Notes is local only", never read as a folder of the same name here) says that in every tab. A store that failed to set up, is a file or is held by another session says so in every tab, in the place a list's own empty state would be, and the link's notice for a store that works (tracked, foreign, in the way) shows above the list in each tab. A read that fails is a warning above the list, for the folder it was about, and says so in the tabs that have nothing to draw, not "No notes yet"; a listing that fails or runs out is a failed read, which leaves the last list as it was. Only what was read for the folder followed is drawn: while the next store is being read, and whenever the folder cannot be read at all, the tab shows that rather than the repository it was showing before.

**Pasting.** The reader's Paste button puts the note's path (relative to the terminal's folder when that is inside the repository, else absolute; quoted) on the clipboard and pastes it into the terminal named on the button, without Enter; its menu picks another terminal. The text stays on the clipboard, because Herdr has no other way to insert text and restoring the old contents was unreliable. Where no agent runs in the terminal the text is pasted as one line. Answer, beside an owner question, pastes the path of the progress file, the question's ID and its text with room for the reply; Apply on a doc fix pastes docfix's own prompt. Without a terminal to paste into the buttons are drawn disabled and say why in their tooltip. A note is never pasted unasked, and a name with a control character or one that can't be seen is not pasted at all.

**What it writes.** Nothing is moved or deleted. The two things it writes to a note are a decision on an idea or finding (Pick or Reject, on a row, on the chosen rows or at an item in the reader, puts one `Status: picked <date>` or `Status: rejected <date>` line in that item; a status the item already has is replaced only after the tab says what it says) and the dismissal of a doc fix (`status`, `dismissed` and `updated`, as docfix's own tool writes them). Both are written when the button or key is pressed, never on a draw, each as one guarded write that leaves every other byte alone, and Undo puts them back until the tab is left. A write is refused when the file changed since it was read, lies in Claude Code's memory, or leaves the store (a link anywhere on the way is refused), and the tab says so. Apply writes nothing.

It follows the shown space (the focused pane's folder, else the space's). The store is linked with the notes plugin's own script, so a `.agents/store` that is already a real folder is adopted, a tracked one is left alone with its notice, and a link somewhere else stays; that code is `@agents/notes`, the runtime package the plugin imports too, and the build bundles it into the mod's `main.js`. The layout places the mod three times: the panel's `notes` block, a `notes-dock` block for the docked reader, and, like the queue, a feed: a `notes-feed` block of `0px` that does the following and fetching. The feed counts the notes written since this session first saw the shown repository and publishes the count as `shared("notes")` for the tab strip; the count is per repository, not per folder, is session state kept in memory, and opening the tab settles it. A search and a note being read are answers about one revision of the store: when the store moves they are dropped and asked again, a note that was written again is read again without being reopened, one that is gone closes the reader, and a note is opened in a repository, not at a path.

## The test instance

`scripts/instance.sh` runs the installed `herdr-app` on this checkout's build (`dist/mods` and `dist/layouts`), apart from the Herdr you work in: a headless sway with its own home, runtime folder and herdr-core, started from a short list of environment variables, so no token, agent socket or session bus comes along. Your Herdr settings, keys and themes are copied in. One instance per checkout, in `/tmp/herdr-instance/<hash of the checkout's path>`, or wherever `HERDR_INSTANCE` names.

```bash
scripts/instance.sh up [--size 1600x1000]   # start it, from scratch (a few seconds); size is <digits>x<digits>
scripts/instance.sh sync [--build]          # copy the build in again; Herdr reloads it; what the build lost goes; --build bundles first
scripts/instance.sh app status              # herdr-app against the instance: status, commands, do …
scripts/instance.sh app do space.new --folder /tmp --argv '["sh"]'
scripts/instance.sh run hc ls               # any command in its environment: hc, swaymsg -t get_tree
scripts/instance.sh key -M ctrl -k Tab -m ctrl   # keys, as wtype takes them
scripts/instance.sh click 500 116 ctrl      # the pointer, in the output's pixels: move X Y,
scripts/instance.sh press 310 134           #   click|press|release [X Y [ctrl|shift|alt|logo…]], wheel X Y N
scripts/instance.sh shot [name]             # a PNG of the screen (name has no /); prints its path
scripts/instance.sh down                    # end everything it started; the instance is unusable until the next up
```

A drag is `press`, `move`, `release`; a ctrl-click is `click X Y ctrl` (X Y count only as two whole numbers, so `click ctrl alt` is two modifiers; the modifier is down 0.5 s before the button and held 1 s in all, so `press X Y ctrl` holds it only that long, not until `release`). Herdr reloads a mod when its file changes, but the instance runs a copy of the build: `sync --build` after an edit. `up` and a bare `sync` copy what `dist/` holds and fail without one; they never build, because a spec that reads the build runs beside one that starts an instance.

In this shell, a bare `hc` or `herdr-app do` reaches the Herdr you work in; through `run` and `app` they reach the instance. `down` finds the instance's processes by their `XDG_RUNTIME_DIR`, never by name, and fails if any survive; a failing `up` stops what it started. `up` wipes its folder only when it is absent, empty or marked by an earlier `up`, and `HERDR_INSTANCE` must be absolute. `src/e2e/instance.e2e.ts` holds the script to that: the nested layout loads without errors, two blocked agents give the whole window title `<space> — 2 need you`, `gh` is logged out and no token is in the environment of the script or of a terminal in the instance, and nothing is left after `down`. It skips, and says so, without a `herdr-app`.

## The artifact

`nix build .#herdr-ui` (or `packages.<system>.herdr-ui` from another flake) is the build, the folder Herdr loads:

```
$out/layouts/nested.json
$out/mods/<name>/mod.json
$out/mods/<name>/main.js
$out/herdr-ui.json
```

`mods/` and `layouts/` are at the root of the artifact, so a consumer points Herdr at that one folder rather than merging the files itself. `herdr-ui.json` beside them is the deployer's: Herdr never reads it, and it is not copied into Herdr's folder.

Nix runs the same `scripts/build.ts`, with the dependencies of the plugins' fetch (`nix/plugins.nix`), so the artifact is what `pnpm turbo run build` writes. Herdr watches its `mods/` and `layouts/` folders and reloads a change on its own, so the artifact is a plain tree. Whoever installs it does it a file at a time (write, then rename into place, mods before layouts), which is why nothing here packs the folders into an archive.

This app declares `"herdr": {"ui": true}` in its `package.json`, and NixOS deploys `packages.<system>.herdr-ui` into `$XDG_CONFIG_HOME/herdr-app` via `sync-herdr-ui` during `home.activation` on switch. Because the files there are writable copies, Herdr's layout editor and any metadata it writes beside a mod belong to the app, while the source of truth remains this tree.

## Checks

```bash
pnpm turbo run test --filter=@nickolaj-jepsen/herdr-ui        # build + fast pure unit specs (src/lib/)
pnpm turbo run test:herdr --filter=@nickolaj-jepsen/herdr-ui  # live Herdr GUI & herdr-app check specs (src/e2e/, uncached)
pnpm turbo run check-types --filter=@nickolaj-jepsen/herdr-ui # strict TypeScript check (tsc -b)
nix build .#herdr-ui                                          # the artifact, and what is in it
```

The fast unit specs in `src/lib/` run in a few seconds with no `herdr-app` required and zero skipped tests. They cover the helpers the mods share with nothing else: `label`, `wheelStep` and `dropIndex` (the tab strip's names, wheel steps and where a dragged tab lands, in `nested-header.spec.ts`), `agentName` (an agent's session name out of a terminal title), `childRow` (an agent's subagents read off its label, for the app it reports, and how each row and the count read), the work queue's `queue.ts` (what a card says, which tab it lands in, when it folds as dormant, and the calls that start an agent for a card, with or without taking focus) and `repoNames` (which spaces the sidebar renames to their repo, so a worktree's space is called by its repo on every client, and which names it leaves alone); the sidebar's `sidebar-logic.ts` and `model.pure.ts` (an agent's waiting time from Herdr's `since` with the mod's own clock only as a stand-in, stored values that fall back to their default when corrupt, a `.bare` checkout named after its parent folder, git checks six at a time with a failed one keeping the last facts, the dropping of facts and folder watches of places no longer shown, which child of the list shows the active space, and where a dropped agent row is kept in the stored order); `landing.spec.ts` which branches the sidebar calls landed, in real scratch repositories, and when it compares them again; `answer.spec.ts` the answer popup's `answer.ts` (a question label rejected unless it is version 1 within the bridge's caps with one to four questions of two to four options, hostile text handed back as plain text, what a blocked row offers, and the key sent with the check just before it); and `shared-storage.spec.ts` for typed `localStorage` fallback validation. `open-in-link.spec.ts` holds which file link opens in which editor (and which are left to Herdr), `open-in-tunnel.spec.ts` which `localhost` links get a tunnel and the tunnel's command, `palette.spec.ts` the four palette entries, `nested-pane.spec.ts` when the pane header's jump to the bottom shows, and `header-status.spec.ts` the header's shortcut label, the title's count and the Dock badge. `shared-ago-score.spec.ts` holds the words each caller of `ago.ts` and the order each caller of `score.ts` keeps.

The notes tab's own specs in `src/lib/` hold what it adds: `notes-work.spec.ts` the followed folder and the spaces, blocks and peeks that are never read here, the store script run with the plugin's safeguards and its back-off, the shelf with Claude's memory last, the count from a repository's first sighting through opening the tab to another worktree or repository, and both hand-offs; `notes-controller.spec.ts` what the view asks of it — a count published in the look that cleared it, a folder that cannot be read having none, a reopened tab asking about the store again, a search dropped and asked again when the store moves, a note read again when it is written and closed when it is deleted, the folders folded away and the keyboard walking what is left (across repositories, which start with their own list open), and what an action says about itself; `notes-tree.spec.ts` the store as a tree — a deep path as a chain of folders each counting what is under it, folders before files, the same file name in two folders, a store folder named `memory` against the memory itself, the default folds and the ones made by hand, a search's kept rows and the fold it does not write, and the keyboard's step; `notes-present.spec.ts` a repository's name and size, and what the search area says (and refuses to say about another list's answer); `notes-search.spec.ts` a name match that needs no read, a text match with its snippet (its indent taken off) and the highlight ranges of a query in a text, and the bounds on what is read; `notes-listing.spec.ts` the listing a walk is fed; `notes-host.spec.ts` that `host.ts` is the `Host` contract of `@agents/host` over a fake of Herdr's `exec` and `readTextFile` that runs for real in a scratch folder — what a missing path, a file, a folder and a link look like, a look that is refused, the environment, the platform and `open.json` — and `@agents/notes`' own steps over it, linking a real repository and listing and reading its note. The store's script, the walk and the shelf are `@agents/notes`, with their specs beside them.

`artifact.spec.ts` holds the build to its contract: exactly the mods, the layouts and the manifest; every source mod built; every mod a `mod.json` that places nothing and carries no `requires`, plus a `main.js` that imports only what Herdr supplies and the chunks beside it; and nothing an editor or a spec leaves behind. `manifest.spec.ts` holds what `herdr-ui.json` says: each mod's `requires`, the mods a layout places, and which named mods are Herdr's own.

Live Herdr tests live in `src/e2e/*.e2e.ts` and run via `pnpm turbo run test:herdr --filter=@nickolaj-jepsen/herdr-ui` (uncached, using `vitest.herdr.config.ts`). `herdr-check.e2e.ts` compiles every built mod with `herdr-app check <mod>`, fails if the check reports a mod "runs for real" or leaves "stranded script tasks" (an `init()` that starts something while Herdr only checks), and verifies that committed `src/types/herdr.d.ts` has not drifted from the installed `herdr-app`. The remaining `src/e2e/*.e2e.ts` suites drive real headless sway Herdr instances via `scripts/instance.sh`.
