# herdr-ui

The window Herdr itself draws: the nested layout, and the mods that fill it. This is not a Claude Code or pi plugin — it is Herdr's own UI, and NixOS installs it, so nothing here is loaded by an agent. The sources are bundled into `dist/`, the folder Herdr loads.

```
src/layouts/nested.json   the layout: the tab strip on top, the spaces sidebar, the panel
src/mods/nested-answer    the popup that answers an agent's question (Claude Code's or pi's) from the sidebar: the header, the question and its lettered options as the `agents.ask` label of [herdr-bridge](../../plugins/herdr-bridge/README.md) holds them, drawn as plain text; a letter (`a`–`d`) or a click sends the one key the agent's app picks that option with (`1`–`4` for Claude Code, the letter for pi) with `hc keys`, but only if the terminal is still blocked on the same question (else it closes and says the question is gone); Esc closes it, "Open agent" jumps there (`@agents/herdr/ask.ts` reads the label, and `src/shared/answer.js` decides)
src/mods/nested-header    the tab strip, with the open tabs and their controls, and beside the search button the one that opens the command palette, labelled with its key as Herdr writes shortcuts; a tab Herdr named reads its agent's live title (`tab-label.js`), a tab you named keeps its name, a wheel notch over the strip moves one tab (`wheel.js`), and a tab dragged along the strip drops where it is released, anywhere in the window, the others making room while it is held (`drop.js` works out where it lands; a press that hardly moves is still a click). It also sets the window's title, `<space> · <branch> — N need you` ("1 needs you", "2 need you"), and on macOS the Dock badge, how many need you (`status.js`)
src/mods/nested-pane      the pane header: upstream's `sheet-pane`, plus a button that jumps back to the end while the pane is scrolled up into history (`jump.js` decides when; none at the end or on the alternate screen)
src/mods/nested-spaces    the sidebar: every repository on every machine, in one list, each a tab with its machine and name over a card of its checkouts; a checkout is a bar in the machine's color, with a cyan tree when it is a worktree, over its agents and shells, each with its state or what it says on a second line; a count on an agent's row opens a row per subagent (what it is doing or was asked, its state, and its model and folder on hover; a click goes to the agent it belongs to), read off the `agents.children` label of the agent's own terminal (`child-row.js`); the + on a tab or a bar opens `repo-agent-menu`; a machine that needs something from you is a line above the list; the row below it has New space, Add machine, Settings and, when `wt` finds landed worktrees that are clean, idle for an hour and not in the list, their number, which opens `wt clean --all` in a tab on each machine that has some; repositories and checkouts can be dragged into another order; an agent's row dragged up or down its repo card drops where it is released, anywhere in the window, the others making room while it is held, and the order is kept (stored, and handed to Herdr with `setAgentOrder` so the agent keys follow it; `src/shared/drop.js` is the file the tab strip uses too; a press that hardly moves, or on a row's Answer or Peek control, is still a click); it scrolls the active space into view, and marks a remote machine that stops agents at logout with a warning that opens Add machine; it lists four entries in the command palette (`mod.json` `palette`): New space (the picker), Open from… (for the shown space's repository, and nothing when the space is no repository), Work queue (the panel's queue) and Next agent that needs you. A blocked agent's row offers an Answer control: with a question label it opens `nested-answer` (or, for several questions or a multi-select one, jumps to the agent); any other ask, such as a permission prompt, shows the message the agent reported and a Peek control, and is never answered from here; pi with no label shows none, and a label is read only for an app whose answer keys are known. The command `nested-spaces.answer` does the same for the agent that has waited longest, and jumps to a pi with no label (`src/shared/answer.js`, which the popup imports too). "New space" is also the name of Herdr's own palette entry, which starts a shell in a new space at once
src/mods/new-space        the overlay that starts a space
src/mods/open-from        the overlay that opens a checkout
src/mods/open-in          the overlay that opens a path in an editor
                         (`link.js`: a Ctrl-click on a file link opens it at its line in the app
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
                         `tunnel-plan.js` decides; a local terminal's link is Herdr's)
src/mods/repo-agent-menu  the overlay that starts an agent in a checkout, or goes on to
                         `open-from` when opened for a whole repository
src/mods/notes           the panel's notes: the shown repository's store, searched and read
                         (`controller.js` is what it does; `main.js` is what it draws)
src/mods/workqueue        the panel's work queue: GitHub reviews and your PRs, and Linear issues
src/shared/               what two mods import: `drop.js` (where a dragged item lands, for the tab
                         strip and the sidebar), `answer.js` (what a blocked row offers and the
                         key a popup sends, for the sidebar and the answer popup), `ago.js`
                         and `score.js` (how long ago, and how well a row matches a filter, each
                         caller keeping its own words by an option) and `machine.js` (what the
                         machine's file says, see The machine's file)
scripts/build.ts          bundles the mods and copies the layouts into `dist/` (see The build)
scripts/instance.sh       a Herdr of its own on the build, to drive and photograph (see below)
src/lib/                  the specs of the mods' helpers, and the artifact's manifest
                         (`manifest.ts`); not part of what Herdr loads
```

## The build

Herdr loads a mod as plain JavaScript and only the files beside it. So each mod is bundled: `scripts/build.ts` writes `dist/mods/<name>/main.js` with everything the mod's `main.js` imports inside it, and `link.js` the same way for a mod that handles terminal links (`open-in`). A source file may be JavaScript or TypeScript, and may import three kinds of thing:

- its own files (`./queue.js`);
- the shared folder (`../../shared/drop.js`), for code two mods need;
- a runtime package: `@agents/launch` (the table of apps), `@agents/notes` (the notes store's steps, which the notes plugin runs too) and `@agents/herdr` (the labels an agent's bridge writes, and their readers).

What Herdr supplies (`herdr`, `gpui-kit`, `gpui-base`) is never bundled. Nothing is minified: a bundle keeps its sources' names and doc comments, under a line naming the file each part came from. The mod's `mod.json` and icons are copied beside it, and the layouts as they are.

```bash
pnpm turbo run build --filter=@nickolaj-jepsen/herdr-ui   # write dist/
node scripts/build.ts --watch                             # and again on every save
```

`dist/` is gitignored. No copy of shared code is committed: there is one `drop.js`, one `answer.js`, one `ago.js` and one `score.js`, and the notes tab imports the plugin's steps instead of carrying them.

A `mod.json` is Herdr's own manifest (its title, where it sits, what it was cloned from) with one key more, `requires` (see What a mod requires), which the build takes out again and writes into `herdr-ui.json`. Running `herdr-app check` on a mod writes `gpui-kit.d.ts` and `jsconfig.json` beside it for an editor's sake; they are gitignored, and the build leaves them out.

The work queue keeps its cards in `queue.js` beside its `main.js`, and its two marks, `inbox.svg` and `message.svg`, beside those. The layout places it twice: in the panel (`panel-body`), and as a `workqueue-feed` block of `0px` whose `feed` props make it the copy that fetches, so the tab strip's count is there before the panel first opens. Both copies read one module-level store, and the feed publishes it as `shared("workqueue")`. Its Linear half reads a personal API key from the file the machine's file names (`~/.config/workqueue/linear-api-key` unless it says otherwise), and without one it simply has no Linear section. The feeds (GitHub every 2 minutes, Linear every 5, the clones every 10) do nothing while `window()?.visible` is false: a tick that lands then is remembered, and a 2-second poll refreshes that feed once when the window is seen again (`pause.js`).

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

The build collects these into `herdr-ui.json` at the root of the artifact, with the mods each layout places and, as `herdr`, the lowest Herdr the mods are tested on (`herdr.minVersion` in this `package.json`: raise it when a mod starts using an API a newer Herdr brought). `agents update herdr-ui` and `agents status` read that file and name what the machine lacks: a command not on `PATH`, one of Herdr's own mods not on disk, a Herdr older than `herdr`. They warn and deploy anyway, since a missing command costs one mod's feature and not the window. See [the updates tool](../agents-updates/README.md#what-an-artifact-requires).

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
  "machines": { "colors": { "": "#CF6A4C", "dev": "purple" } }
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

The file is optional and so is each key. It is read again before each use (a queue refresh, an opened New space, a clicked link, and every 15 seconds for the sidebar's colors), so an edit needs no restart. A key that is wrong takes its default, and the work queue says which in a dim line at its top. A checkout glob is plain names and `*` only, since it is put in a shell script that also runs on other machines: `~/dev/*` and `dev/*` are the same, and anything with `..`, a space or a shell character is refused.

`src/shared/machine.js` holds the defaults and the reading, and is pure; `machine-load.js` asks Herdr for the file. Home-manager, or the person, writes the file: nothing in this repository does.

## The Notes tab

The queue's neighbour in the panel is the shown repository's store: the same folders and ages `/notes` lists, the same Claude Code memory read-only beside them, a search over names and text, and a note read in place as Markdown, with the search's words painted in it and the first of them scrolled into view (where it sits is guessed from how far into the text it is, so a long note lands near it rather than on it).

It is read as a heading over a tree. The heading names the repository — its main checkout's folder, so a worktree shows the repository rather than the branch it is cut into — and says how many notes there are; the store's path is its tooltip. Under it, the store's folders are the tree's roots, with the notes under each placed under the folders their own paths name: a note's row is its file, the tab's own mark says Markdown or HTML, and its age sits at the right, while the folders above it say where it is (the full path is its tooltip, and nothing repeats it on the row). A folder sorts before a file, both by name. Every folder's count is the notes below it, all the way down — a store's other files are a `+2` beside its root, spelled in the root's tooltip — so the tree is where a project's shape is read.

No folder opens itself: the first look at a repository is its roots and their counts — a hundred notes are a few lines of topics — and each topic is opened on purpose with its chevron, one folder at a time. What the person opens is remembered for the repository being shown, the roots included, and another repository starts shut again as it does for the first time. The heading carries the way back from a deep walk as one control named for what it will do: **Collapse all** while anything is open, **Expand all** when nothing is. Claude Code's memory is a root of its own, read-only, and is told apart from a store folder that happens to be called `memory` by its identity, not its name. Rows are told apart by the pointer's fill and the keyboard's, not by cards. A note is opened from there in your editor, and an HTML one in the browser, through `~/.config/agents/open.json` — the notes plugin's own table, so both pick the same app. Nothing is moved or deleted. The one thing this tab writes is a decision on an idea or finding: Pick or Reject (on a row, on the chosen rows, or at an item in the reader) puts one `Status: picked <date>` or `Status: rejected <date>` line in that item, and Undo takes it back until the tab is left; a status the item already has is replaced only after the tab says what it says. Doc fixes are dismissed the same way. A write is refused when the file changed since it was read, lies in Claude Code's memory or leaves the store.

It follows the shown space (the focused pane's folder, else the space's), and a space on another machine is said to be unsupported rather than read as a folder of the same name here. Only what was read for the folder it follows is drawn: while the next store is being read, and whenever the folder cannot be read at all, the tab shows that rather than the repository it was showing before. The store is linked with the notes plugin's own script, so a `.agents/store` that is already a real folder is adopted, a tracked one is left alone with its notice, and a link somewhere else stays: the safeguards are the plugin's, not a second version of them. That code is `@agents/notes`, the runtime package the plugin imports too, and the build bundles it into the mod's `main.js`. A note's row can be dragged onto a terminal pane, which receives its absolute path quoted and without Enter (`drag_paths`); a plain click still opens the note.

Like the queue, the layout places it twice: the panel's `notes` block, and a `notes-feed` block of `0px` that does the following and fetching. The feed counts the notes written since this session first saw the shown repository, publishes the count as `shared("notes")` for the tab strip, and starts again whenever another repository is followed — the count goes with it at once, and a folder that cannot be read has none. That count is per repository, not per folder: every worktree of one shares it, so a note written for a branch is news in whichever checkout is shown. Opening the tab settles the repository for all of them, and the count it clears is published in the same look, so the tab strip does not wait for the next read; only what is written afterwards counts, even for a read that had already begun. That is session state, in memory: a restart counts from what is there. A tab that reopens asks about the store again, so one another session was setting up when it was last read appears; a store another session holds says so in its own words, without `/notes`, which Herdr does not have.

The search fills the body with its own states: that it is looking (with the spinner), what it found, or that nothing holds the words, which says what the search looks at; a search that stopped reading at its bound says so under the results or the empty state. Its matches are drawn as the tree they sit in — every folder above a match open for the answer, the line that matched under a match found in a note's words — and opening the tree for an answer writes nothing: the folds someone made by hand are exactly as they were when the search is cleared.

A press on the tree or the reader gives the panel the keyboard — the tab is not `focusable`, so `pane.go` never lands on the layout's 0px feed copy — and it is a tree's keyboard: `↑`/`↓` (or `k`/`j`) walk folders and notes alike, `→` (or `l`) opens the folder the keys are on and then steps into it, `←` (or `h`) closes it and then steps out to the folder that holds the row, `Enter` opens or closes a folder and reads a note, and while a note is read `Esc`, `Backspace` or `←` go back to the tree (and clear the search when one is drawn); `/` puts the cursor in the field. Walking down from a note being read reads the next note in place, past the folders between. A press in the field keeps it there.

A search and a note being read are answers about one revision of the store. When the folder or the store moves — a note written, one deleted — the answer is dropped rather than drawn, the rows from before cannot be pressed, and the same words are searched again; a note that was written again is read again without being reopened, and one that is gone closes the reader. A note is opened in a repository, not at a path: `plans/x.md` in another repository is another note, while another worktree of the same one keeps it open (and reads it again if it was written), and a read that answers late for an older state of the note never replaces the newer words.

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

In this shell, a bare `hc` or `herdr-app do` reaches the Herdr you work in; through `run` and `app` they reach the instance. `down` finds the instance's processes by their `XDG_RUNTIME_DIR`, never by name, and fails if any survive; a failing `up` stops what it started. `up` wipes its folder only when it is absent, empty or marked by an earlier `up`, and `HERDR_INSTANCE` must be absolute. `instance.spec.ts` holds the script to that: the nested layout loads without errors, two blocked agents give the whole window title `<space> — 2 need you`, `gh` is logged out and no token is in the environment of the script or of a terminal in the instance, and nothing is left after `down`. It skips, and says so, without a `herdr-app`.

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

This app declares that in its `package.json` — `"herdr": {"ui": true}` — which is how the updates tool recognises it with no flag to remember: `agents update herdr-ui` builds `packages.<system>.herdr-ui` from the checkout and deploys it into `$XDG_CONFIG_HOME/herdr-app`, and `agents deploy-ui herdr-ui` deploys whatever is effective (the published artifact, or the pinned one). A switch runs that deploy, so the files there are writable copies: Herdr's layout editor and the metadata it writes beside a mod belong to the app, and the tree that lasts is this one.

## Checks

```bash
pnpm turbo run test --filter=@nickolaj-jepsen/herdr-ui  # the build, then the specs, in vitest
nix build .#herdr-ui                                    # the artifact, and what is in it
```

The specs cover the helpers the mods share with nothing else: `label`, `wheelStep` and `dropIndex` (the tab strip's names, wheel steps and where a dragged tab lands, in `nested-header.spec.ts`), `agentName` (an agent's session name out of a terminal title), `childRow` (an agent's subagents read off its label, for the app it reports, and how each row and the count read), the work queue's `queue.js` (what a card says, which tab it lands in, when it folds as dormant, and the calls that start an agent for a card, with or without taking focus) and `repoNames` (which spaces the sidebar renames to their repo, so a worktree's space is called by its repo on every client, and which names it leaves alone); the sidebar's `sidebar-logic.js` (an agent's waiting time from Herdr's `since` with the mod's own clock only as a stand-in, stored values that fall back to their default when corrupt, a `.bare` checkout named after its parent folder, git checks six at a time with a failed one keeping the last facts, the dropping of facts and folder watches of places no longer shown, and which child of the list shows the active space, and where a dropped agent row is kept in the stored order); and `answer.spec.ts` the answer popup's `answer.js` (a question label rejected unless it is version 1 within the bridge's caps with one to four questions of two to four options, hostile text handed back as plain text, what a blocked row offers, and the key sent with the check just before it). `open-in-link.spec.ts` holds which file link opens in which editor (and which are left to Herdr), `open-in-tunnel.spec.ts` which `localhost` links get a tunnel and the tunnel's command, `palette.spec.ts` the four palette entries, `nested-pane.spec.ts` when the pane header's jump to the bottom shows, and `header-status.spec.ts` the header's shortcut label, the title's count and the Dock badge. `shared-ago-score.spec.ts` holds the words each caller of `ago.js` and the order each caller of `score.js` keeps. The first three were `node:test` files in the NixOS configuration this UI came from; the same assertions run here under vitest.

The notes tab's own specs hold what it adds: `notes-work.spec.ts` the followed folder and the spaces, blocks and peeks that are never read here, the store script run with the plugin's safeguards and its back-off, the shelf with Claude's memory last, the count from a repository's first sighting through opening the tab to another worktree or repository, and both hand-offs; `notes-controller.spec.ts` what the view asks of it — a count published in the look that cleared it, a folder that cannot be read having none, a reopened tab asking about the store again, a search dropped and asked again when the store moves, a note read again when it is written and closed when it is deleted, the folders folded away and the keyboard walking what is left (across repositories, which start with their own list open), and what an action says about itself; `notes-tree.spec.ts` the store as a tree — a deep path as a chain of folders each counting what is under it, folders before files, the same file name in two folders, a store folder named `memory` against the memory itself, the default folds and the ones made by hand, a search's kept rows and the fold it does not write, and the keyboard's step; `notes-present.spec.ts` a repository's name and size, and what the search area says (and refuses to say about another list's answer); `notes-search.spec.ts` a name match that needs no read, a text match with its snippet (its indent taken off) and the highlight ranges of a query in a text, and the bounds on what is read; `notes-listing.spec.ts` the listing a walk is fed; `notes-host.spec.ts` that `host.js` is the `Host` contract of `@agents/host` over a fake of Herdr's `exec` and `readTextFile` that runs for real in a scratch folder — what a missing path, a file, a folder and a link look like, a look that is refused, the environment, the platform and `open.json` — and `@agents/notes`' own steps over it, linking a real repository and listing and reading its note. The store's script, the walk and the shelf are `@agents/notes`, with their specs beside them.

`artifact.spec.ts` holds the build to its contract: exactly the mods, the layouts and the manifest; every source mod built; every mod a `mod.json` that places nothing and carries no `requires`, plus a `main.js` that imports only what Herdr supplies and the chunks beside it; and nothing an editor or a spec leaves behind. `manifest.spec.ts` holds what `herdr-ui.json` says: each mod's `requires`, the mods a layout places, and which named mods are Herdr's own.

`herdr-check.spec.ts` compiles every mod with Herdr's own check, `herdr-app check <mod>`, which type-checks a mod against the kit the app hands it, and fails if the check's output says a mod "runs for real" or leaves "stranded script tasks" (an `init()` that starts something while Herdr only checks). It checks the bundles in `dist/`, as Herdr loads them, on a scratch copy, because that command writes `gpui-kit.d.ts` and `jsconfig.json` beside the mod it checks. Herdr is not a dependency of this repo: with no `herdr-app` on `PATH` (or no `HERDR_APP` naming one) the specs skip, and a cached `test` from a machine without the app replays without compiling anything — `pnpm turbo run test --filter=@nickolaj-jepsen/herdr-ui --force` when the mods have changed and that matters.
