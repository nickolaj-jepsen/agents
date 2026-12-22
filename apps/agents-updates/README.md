# `agents-updates`

Publish a checkout's plugins, skills and Herdr UI as immutable store snapshots, and let each harness load what this generation pins until you say otherwise. The package is `packages.<system>.agents-updates`: `bin/agents`, `bin/agents-refresh`, and the pi package at `share/agents-updates/pi`. It is TypeScript, run as it is by the Node the wrappers carry — no build step, no npm dependency and no Python runtime — plus one small C program that holds the kernel lock (see [the lock](#the-lock)). `share/agents-updates/src` holds the sources it runs, for reading.

The design is one sentence: **a launch loads store paths, an update publishes new ones, and nothing links the checkout.** An agent never builds at startup, so a launch costs nothing and a broken working tree cannot take a session down. `agents update <name>` is the explicit act that publishes:

```bash
agents status                          # what is published, and the pinned revision
agents update answer                   # both halves of one plugin, from the checkout's working tree
agents update answer --harness pi      # only pi's half
agents update grill-me --skill         # a skill
agents update answer --dry-run         # what would be built, and nothing else
agents update answer --live pi         # ...and ask running pi sessions to reload
agents update answer --session self    # ...and ask only the pi session this runs inside
agents update answer --session t1mr    # ...or the one in this Herdr terminal
agents update answer --checkout .      # from this tree, such as a worktree
agents update herdr-ui                 # Herdr's UI artifact, deployed where the app reads it
agents reset answer                    # drop the snapshot; the pinned baseline applies again
agents check                           # drift report; always exits 0
agents resolve                         # the effective paths as JSON, for a launcher
agents deploy-ui herdr-ui              # put the effective artifact in place, publish nothing
```

A build is the only backend: the snapshot is built with Nix against the nixpkgs the wrapper names, so a published half is the same derivation the pinned one would have been.

## What a snapshot is

`agents update` copies the checkout's working tree — tracked files plus untracked files git does not ignore, read with `git ls-files`, nothing written to it — into a temporary directory, evaluates that copy as a flake, and builds only the halves you asked for plus (for a skill) the skills tree, or (for a UI artifact) the flake's own `packages.<system>.<name>`. One linkFarm holds the results, so a single `nix build --out-link` both builds and roots them.

What a name is, is read from where its `package.json` is, with no flag to remember: `plugins/<name>/` with a `claude`, `pi` or `agy` field is a plugin, and `apps/<name>/` with `"herdr": {"ui": true}` is Herdr's UI artifact — a folder of `mods/` and `layouts/` that the app loads from a writable config directory, not from a store path. A manifest in the other folder is neither, and a name that is both is refused.

The published tree must be self-contained. A symlink in the checkout is refused when it resolves outside the checkout, or at a path the snapshot does not carry (ignored by git, or not committed), because a store copy that still pointed into the checkout could change under a session later. A kept link is rewritten to the snapshot's own copy of the end of its chain, so `a -> b` and `b -> skills/x` cannot make the result depend on the order git listed them in.

## The manifest

The wrapper (`agents`'s environment) names one JSON file, `AGENTS_BASELINE`. It is what this generation pins: the revision, and one path per plugin variant and per skill.

```json
{
  "revision": "<git revision this configuration was built from>",
  "plugins": {
    "answer": { "pi": "/nix/store/…-agents-answer", "claude": "/nix/store/…-claude-answer" },
    "docfix": { "pi": "/nix/store/…-agents-docfix", "claude": null }
  },
  "skills": { "grill-me": "/nix/store/…-agents-skills/grill-me" },
  "ui": { "herdr-ui": "/nix/store/…-herdr-ui" }
}
```

- `plugins.<name>.pi` is the folder pi loads as a package (an app's `dist/`), `.claude` is the folder Claude Code loads as a plugin, and `.agy` is the folder Antigravity loads as a plugin. A variant the plugin does not have is `null`; a missing key reads as `null`.
- `skills.<name>` is one skill directory, holding a `SKILL.md`.
- `ui.<name>` is one UI artifact: `mods/` and `layouts/` at its root, the folder the app loads. It is deployed, not linked (see [Deploying a UI artifact](#deploying-a-ui-artifact)); a baseline written before there were UI artifacts simply has no `ui` key, which reads as nothing to deploy.
- `revision` is only reported: `status` and `check` compare it with what each snapshot was published from.

`agents resolve` merges `current.json` over that baseline — an override wins, and a variant a snapshot does not override falls back to the pin — so a partial update is safe, and a name that only the state knows still resolves. When the pin moves, published snapshots keep being used and `agents check` says what is older than the pin.

State lives in `$XDG_STATE_HOME/agents-updates` (default `~/.local/state/agents-updates`):

| Path                                | What it holds                                                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `current.json`                      | the published overrides: per plugin variant, per skill, per UI artifact, and the revision each came from |
| `roots/<stamp>-<pid>-<token>/build` | a GC root per generation: a link to the linkFarm that keeps its outputs alive                            |
| `ui/<name>.json`                    | the deployer's ownership record: which files it wrote, from where, into which directory                  |
| `sessions/*.json`, `requests/`      | pi sessions that advertised an update bridge, and the reload requests for them                           |
| `lock`                              | serialises updates and resets; `AGENTS_UPDATE_LOCK_TIMEOUT` (default 600) caps the wait                  |

Roots are never removed. A running session may still be loading an older snapshot — pi holds the paths it started with, Claude Code resolved them at launch — so only a person knows when an old root is dead weight. `nix-collect-garbage` leaves those paths alone until the symlink is deleted by hand:

```bash
ls -l ~/.local/state/agents-updates/roots/          # one directory per generation
rm -r ~/.local/state/agents-updates/roots/<stamp>/  # only when no session uses it
```

`AGENTS_UPDATE_KEEP_SNAPSHOT=1` keeps the temporary snapshot of a successful update, for reading what was actually built; a failed build always keeps it.

### The lock

Updates, resets, deploys and a profile's refresh are serialised by the kernel, not by a lockfile whose existence could go stale: a wrapper-provided `agents-flock` takes an exclusive `flock(2)` on the state file `<state>/lock` (or, for a refresh, `<profile>/.agents-updates.lock`) and holds it until the pipe on its stdin closes. A Node process that dies — even `kill -9` — closes that pipe, so the lock is released without any cleanup, and the helper is still waiting (or polling) only as long as its parent lives: a waiter whose parent dies exits instead of spinning until its timeout. The lock is `flock(2)` on the file's inode, so an older Python `agents` running against the same state and this one exclude each other instead of each thinking it is alone. `AGENTS_FLOCK` names the helper; a wrapper puts it on `PATH`.

The helper ignores `SIGINT`, `SIGTERM`, `SIGHUP` and `SIGQUIT` on purpose: a terminal delivers Ctrl+C to the whole process group, and a helper that died with it would free the lock while the CLI was still removing its temporary snapshot. Only closing the pipe releases it, and the CLI closes it when the command is done with it. A Ctrl+C then behaves as it did under Python: the operation unwinds, the temporary snapshot is removed, the lock is released, `agents: interrupted` is printed and the process exits 130 — while another update keeps waiting until that cleanup has finished.

The wait is polled every 100 ms until `AGENTS_UPDATE_LOCK_TIMEOUT` (float seconds, default 600) runs out, which fails with `another agents update holds <path>`. A negative value has a deadline that already passed, so it fails at once with that line, exactly as before; an interrupted wait is cancelled at once instead. `agents-refresh` does not read that variable: it waits for its profile's lock indefinitely, as its own explicit choice.

## Install it

The flake exports the tool and the flake's own plugin and skill builds; a consumer supplies the environment and the wrapper. Env for `bin/agents`:

| Variable          | What it is                                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS_BASELINE` | the manifest above, as a file path                                                                                                                        |
| `AGENTS_CHECKOUT` | the agents checkout `update` publishes from                                                                                                               |
| `AGENTS_NIXPKGS`  | a nixpkgs source store path (`pkgs.path`): what a published snapshot is built against                                                                     |
| `AGENTS_CLAUDE`   | the `claude-code` package store path, **unwrapped**: `lib.pluginsFor` runs `claude plugin validate`, and a wrapper's injected `--plugin-dir` breaks it    |
| `AGENTS_SYSTEM`   | the system to build for, e.g. `x86_64-linux`                                                                                                              |
| `XDG_CONFIG_HOME` | where a UI artifact is deployed (default `~/.config`): `$XDG_CONFIG_HOME/herdr-app` is Herdr's config directory                                           |
| `AGENTS_UI_DIR`   | deploy a UI artifact here instead of `$XDG_CONFIG_HOME/<target>`: a test, or a second window whose config lives elsewhere. One directory, so one artifact |

A minimal consumer: `agents`'s flake exports the tool and the flake's own plugin and skill builds, and you write the wrapper that pins them. With `agents` an input and `system` and `pkgs` your own, nothing here assumes your paths:

```nix
let
  updates = agents.packages.${system}.agents-updates;
  # Each plugin as a harness loads it: `pi` is its build (the folder pi loads), `agy` its
  # Antigravity folder and `claude` its Claude half, validated and tested against the claude-code
  # that runs it. A half the plugin does not have is null.
  plugins = agents.lib.pluginsFor {
    inherit pkgs;
    inherit (pkgs) claude-code;
  };
  baseline = pkgs.writeText "agents-baseline.json" (builtins.toJSON {
    revision = agents.rev or "";
    # A build is written as its store path, a missing half as null.
    plugins = builtins.mapAttrs (_: plugin: {inherit (plugin) pi claude agy;}) plugins;
    skills = agents.lib.skills;
    # Herdr's UI is a folder the app loads from its writable config dir; the deployer puts it there.
    ui = {herdr-ui = "''${agents.packages.''${system}.herdr-ui}";};
  });
in
  # `home.packages` or `environment.systemPackages`: the same wrapper serves either.
  pkgs.writeShellScriptBin "agents" ''
    export AGENTS_BASELINE=${baseline}
    export AGENTS_CHECKOUT=$HOME/src/agents
    export AGENTS_NIXPKGS=${pkgs.path}
    export AGENTS_CLAUDE=${pkgs.claude-code}
    export AGENTS_SYSTEM=${system}
    exec ${updates}/bin/agents "$@"
  ''
```

That wrapper is the whole contract: the pinned paths in one file, the checkout to publish from, and what a build runs against. `AGENTS_CHECKOUT` is a checkout of this repository — the `plugins/`, `apps/` and `skills/` trees are what a name is looked up in. `pkgs.claude-code` is the unwrapped package for the reason in the table above, and `${pkgs.path}` is what makes `context.store` correct: a published snapshot's outputs are checked to be in the store that nixpkgs path came from.

The build runs the snapshot's own flake, so its inputs resolve the way the pinned flake's did; a consumer that already has this flake as an input usually finds them in the store. `nix` must be on `PATH`, and the CLI passes `--extra-experimental-features "nix-command flakes"` itself, so a `nix.conf` that leaves flakes off is not a problem. The package's `bin/agents` puts node, git, nix, coreutils and `agents-flock` on `PATH`, and points `AGENTS_FLOCK` at the last of them.

### Publish from another tree

The wrapper names one checkout, and a change often lives in a worktree of it. `agents update <name> --checkout DIR` publishes from `DIR` for that one run, in place of `AGENTS_CHECKOUT`, and prints `checkout: DIR` so the output says which tree the revision is from. The state, the baseline and the wrapper are untouched: the next `update` without the flag publishes from the wrapper's checkout again, over what the worktree published.

### Refresh it before updating a reorganized checkout

The plugins moved from `apps/<name>/` to `plugins/<name>/`, and this tool from `lib/tools/updates/` to `apps/agents-updates/`. An `agents` built before that move looks for a plugin in `apps/<name>/`, so against a checkout from after it, it says the plugin is not in the checkout. Rebuild your wrapper from this flake at a revision with the move (however your profile installs it) before the next `agents update` against such a checkout. There is no layer that reads both layouts.

## Give a harness the effective paths

`agents-refresh` (env below) turns the resolved state into what one profile actually loads, and owns nothing else in it:

| Harness  | What it writes                                                                                                                                                                                                                                                                                                                                                                                            |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pi`     | `<profile>/settings.json`: `skills` (the effective store paths, plus a `-<dir>` exclusion per registry name), the managed entries of `packages`, and `piAgents.twinExtensions`. Third-party packages, `parent/`, `${extensions}/core` and anything else someone added stay. Twins stay the pinned set: publishing a plugin does not promote it into a durable agent's tools.                              |
| `claude` | `<profile>/skills/`: one symlink per skill. Claude Code discovers skills in its config dir and also syncs its own there, so the directory stays a real directory and only the per-name entries are this tool's; an entry a previous generation wrote is replaced, anything else is reported and left alone. The launch settings file is content-addressed and printed on stdout, for `claude --settings`. |
| `agy`    | `<profile>/skills/` and `<profile>/plugins/`: one symlink per skill and per Antigravity plugin half. Both directories stay real directories and only the per-name entries recorded in `.agents-updates.json` are managed; anything else is left alone.                                                                                                                                                    |

A manifest file (`.agents-updates.json`) records which entries this tool wrote, so a `reset` still recognises one it must remove and a pattern added with `pi config` survives.

| Variable                       | What it is                                                            |
| ------------------------------ | --------------------------------------------------------------------- |
| `AGENTS_HARNESS`               | `pi`, `claude`, or `agy`                                              |
| `AGENTS_PROFILE`               | the profile root to manage (pi's agent dir, Claude Code's config dir) |
| `AGENTS_BASELINE`              | passed through to `agents resolve`                                    |
| `AGENTS_CLI`                   | the `agents` to resolve through; default: `agents` on `PATH`          |
| `AGENTS_PLUGIN_ORDER`          | space separated load order for Claude Code's plugin dirs              |
| `AGENTS_SKILL_EXTRAS`          | optional JSON file `{name: path}`: skills outside the registry        |
| `AGENTS_CLAUDE_ENV`            | optional JSON file `{"env": {…}}` the launch settings start from      |
| `AGENTS_CLAUDE_SETTINGS_DIR`   | where launch settings go; the chosen file is printed                  |
| `AGENTS_CLAUDE_EXTRA_SETTINGS` | optional JSON object merged into those settings                       |

Run it where a launch can reach it — a pi or Claude Code launcher, or home-manager's activation. It reloads nothing itself.

The Claude skill view is **per profile, not per session**: a publication reaches the next start, and a refresh rewrites the one view every session in that profile reads at its next start, so two sessions in one profile are not isolated from each other. Loaded instructions are not replaced, but a later file read in an older session can see another launch's view.

## Deploying a UI artifact

Herdr loads its own UI from a writable config directory, `$XDG_CONFIG_HOME/herdr-app`, not from a store path: the app writes editor metadata beside a mod, and its layout editor saves layouts. So a UI artifact is copied in rather than linked, and `agents deploy-ui <name>` is the command that does it. Home-manager's activation runs it on every switch, and `agents update <name>` and `agents reset <name>` run it too, so an explicit publication — and the reset that undoes one — leaves the app reading what was just chosen, with nothing to remember afterwards.

What a deploy guarantees:

- **Only what differs is written.** Every file is compared with the artifact's copy first; an unchanged artifact writes nothing at all, so a switch that changes nothing wakes no file watcher. A changed file is replaced by an atomic rename from a scratch directory inside the destination, so nothing reads a half-written file.
- **Helpers before entry points, mods before layouts.** A watcher never sees a `main.js` that imports a helper the tree does not have yet, and no mod is behind a layout that places it.
- **Only its own files are pruned.** `$XDG_STATE_HOME/agents-updates/ui/<name>.json` records what this tool wrote; a file the artifact drops is removed only if that record named it, and the directories it empties are removed unless someone else's files are in them. `shared.json`, `settings.json`, `keys.json`, the mods home-manager links and anything the person added are never touched. The record is written only after every write succeeds, and a record made for a different destination prunes nothing there.
- **A symlink is never written over, and never pruned.** This tool writes real files, so a link at a deployed path was put there by home-manager or by the person; it is reported and left alone, whether or not an earlier deploy recorded that path, and it stops being this tool's file. A symlinked _directory_ that resolves outside the destination aborts the deploy instead: writing through it would escape the tree, and a tree deployed half-way is worse than a switch that fails loudly and says which path to fix. The same goes for an artifact file outside `mods/` and `layouts/`, since the artifact is the runtime UI and nothing else; the one exception is `herdr-ui.json` at its root, which describes the artifact and is never deployed.
- **A failure rolls back, and the record is part of the transaction.** Whatever this run had already written, replaced or pruned is put back by a rename (never by a truncating write, which a watcher would see as a half-written file), and the ownership record is written only inside that transaction: a deploy that cannot record itself leaves neither the files nor a stale record. `update` and `reset` write `current.json` first and then deploy, and put the state file back if the deploy fails, so `resolve` never names an artifact the app is not reading.

It restarts nothing. Herdr watches the deployed files and reloads what it sees, so there is no request to send and no acknowledgement to read, and the output says exactly that: the writes prove the tree is in place, not that a running window applied a revision. An empty error log is not evidence of a reload either.

The one case that does not fail is a published snapshot whose store path is gone (someone deleted its GC root by hand): `deploy-ui` warns, deploys the pinned baseline instead, and exits 0, so a switch cannot be taken down by a hand-deleted root. `agents check` still reports the missing snapshot. `deploy-ui --dry-run` says what would be written and pruned, and touches nothing.

### Herdr on Windows, deployed from WSL

Herdr's app for Windows reads `%USERPROFILE%\.config\herdr-app`, which a WSL distribution reaches under `/mnt/c`. Set `AGENTS_UI_DIR` to it in the wrapper, and `update`, `reset`, `status` and `deploy-ui` in the distribution all mean the Windows copy:

```bash
export AGENTS_UI_DIR="${AGENTS_UI_DIR:-/mnt/c/Users/me/.config/herdr-app}"
```

The guarantees above hold there, and Herdr sees the writes. A link into the Nix store does not work on Windows, so whatever home-manager links beside the artifact on Linux (a theme, another mod, [the machine's file](../herdr-ui/README.md#the-machines-file)) has to be copied. Check that the Windows home is mounted before a deploy in an activation script, and don't let one that fails stop the switch. The commands `status` looks for are looked for in the distribution, which is right when `machines.home` says the work is there.

### What an artifact requires

An artifact may carry `herdr-ui.json` at its root (Herdr's UI writes one, see [its README](../herdr-ui/README.md#what-a-mod-requires)): the commands each mod runs, the mods of Herdr's own that a layout or a mod names, and the lowest Herdr the mods are tested on. `agents update <name>`, `agents reset <name>` and `agents status` read it and say what this machine lacks, one line each:

```
agents: herdr-ui: wt is not on PATH; open-from and workqueue run it
agents: herdr-ui: Herdr's own mod picker is not in ~/.config/herdr-app/mods; nested-header uses it
agents: herdr-ui: Herdr 0.1.19 is older than 0.1.20, the lowest version these mods are tested on
```

These are warnings: the tree is deployed either way, and the exit code is unchanged. `status` lists them under the artifact as `missing:` lines. `deploy-ui` says none of it, because home-manager's activation runs it with a `PATH` that is not the one Herdr's mods run their commands with, so a check there would report commands as missing that are not. An artifact with no manifest is deployed with nothing said; a Herdr that is not installed, or does not answer `--version` in two seconds, is not compared.

## Same-user live reload

There is no reload API in any of the harnesses that another process can call, so `--live` is a best-effort request, and it never claims more than it knows:

- **pi, installed bridge.** List the package in pi's `settings.packages` (`share/agents-updates/pi`), and set `AGENTS_UPDATES_ENABLED=1`, `AGENTS_REFRESH` (the package's `bin/agents-refresh`) and what the refresh reads from the session's environment: `AGENTS_HARNESS=pi`, `AGENTS_PROFILE` and `AGENTS_BASELINE`. Without one of those three every reload is acknowledged as `failed`. A session then advertises itself in `sessions/` with its pid and a request path; `agents update … --live pi` writes a request, and the bridge — when the session is idle — runs `AGENTS_REFRESH` and reloads its runtime, then acknowledges `applied` or `failed`. It runs only for its own user: the state directory is yours, and the bridge's command is a private name, so a peer message cannot trigger it. Without the bridge nothing happens; `--live` says so.
- **Claude Code and Antigravity, a restart.** They resolve plugin paths and skills at launch, so `--live claude` and `--live agy` report unsupported and the output names the restart. In Claude Code a `SessionStart` hook can run `agents check` and report drift as a message.

`--live pi` asks every running pi session of yours. `--session ID` asks one, and implies `--live pi`: `ID` is an id as `agents status` lists it, the start of one when only one running session begins that way, or the address of the Herdr terminal it runs in (see [below](#which-terminal-a-session-is-in)). `--session self` is the session the command runs inside, found by the `AGENTS_BRIDGE_TOKEN` its bridge exports to what it starts, so an agent can ask for its own session's reload; that session is busy while the agent's turn runs, so the request is `queued` and applied when the turn ends. A name that matches no running session, or several, requests nothing and says so; the publication has happened either way.

`update` prints `requested`/`queued`, and the ack is reported only for the request it belongs to; an unanswered request is not replaced until it is older than ten minutes, so a session cannot be told to reload twice for one update.

### Which terminal a session is in

A session with the [herdr-bridge](../../plugins/herdr-bridge/README.md) plugin labels its Herdr terminal with its id. Run inside Herdr, `agents status` reads those labels: a running pi session's line ends in its terminal's address (`pi 01a2… idle in t1mr`), and the Claude Code and Antigravity sessions, which advertise nothing in `sessions/`, are listed with theirs, under a heading for each harness. `--session` takes such an address in place of an id; one that holds Claude Code says that a restart is what updates it. A label is believed only while the terminal reports the app that wrote it, and only this machine's terminals are read. Outside a Herdr terminal (`HC_TERMINAL_ID` unset) `hc` is never run, since it could start a core.

## Environment of the tool itself

Optional, in addition to the manifest and harness variables above: `XDG_STATE_HOME` (where the state lives), `AGENTS_UPDATE_LOCK_TIMEOUT` (seconds to wait for a concurrent update, default 600), `AGENTS_UPDATE_KEEP_SNAPSHOT=1`, `HERDR_HC` (Herdr's client, when it is not `hc` on `PATH`), and `AGENTS_FLOCK` (the `agents-flock` helper; the wrappers set it, and a run from the sources needs it or the helper on `PATH`).

## Tests

```bash
pnpm turbo run test --filter=@agents/updates    # the CLI, the deployer, the refresh helper and the bridge, in vitest
nix build .#agents-updates                      # bin/agents, bin/agents-refresh, the pi package
nix flake check                                 # ...and `checks.agents-updates`: the package as a black box
```

The vitest specs need no nix, no store and no network: a fake `nix` on `PATH` turns the expression it receives into a fake store with the linkFarm shape the CLI reads back, the checkout is a real (small) git repository with a UI artifact in it, and the lock is the real `agents-flock` — the specs compile `agents-flock.c` once with the system compiler, so the cross-process, timeout, crash-release and signal cases run against the kernel. There is no fallback interpreter: a helper named by `AGENTS_FLOCK` that is not executable, or a compiler that fails, fails the suite with that reason instead of testing something else. The deployer's specs drive its transaction seams directly: a failed rename, a failed record write, a failed prune and a symlink that took a path over all have to leave the tree it found. Run one file directly with `pnpm --filter=@agents/updates exec vitest run src/ui.spec.ts` (or any other spec), and set `AGENTS_UPDATE_REAL_NIX=1` with a wrapper's `AGENTS_*` variables to evaluate the Claude half's expression with the real nix.

`checks.agents-updates` runs `agents-updates-test.sh` against the installed package in the Nix sandbox: `bin/agents` and `bin/agents-refresh`, the pi package's layout, a publication, a reset, a lock held by another process (and one killed mid-update, and a negative timeout that fails at once), a Ctrl+C during a build (previous publication kept, snapshot removed, exit 130), the UI artifact deployed by `deploy-ui` fresh without `AGENTS_CLAUDE` and deployed again with no writes, and the refresh for each of the three harnesses.
