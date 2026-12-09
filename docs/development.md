# Development

Setup and navigation for working on this repo. This page holds the setup; the rest is split by task into the guides below, and each section further down keeps its old place with a short summary and a link to where it now lives.

## Guides

- [Workspace map](workspace.md): where things live and who owns what.
- [Authoring](authoring.md): change or add a plugin, a command app, a skill or a bundle; one-liners, READMEs and import boundaries.
- [Testing and CI](testing.md): the turbo tasks, the gate, what each task's cache is keyed on, and previewing the site.
- [Releases](releases.md): version bumps, changelogs and what CI publishes.
- [Nix](nix.md): build, publish and use the plugins with nix; the binary cache and the flake's outputs.
- The kit has [its guide](../packages/ui/README.md) and the driver [its own](../tools/drive/README.md).

## Set up and check a change

You need Node 24 (`.node-version`), pnpm (`corepack enable` gives you the version `packageManager` pins) and uv, which fetches the Python in `.python-version`. `nix develop` gives the same tools: it is the shell for the install, the specs, `nix fmt` and the site, and it holds no Claude Code. Claude Code comes from this flake's pinned nixpkgs (currently 2.1.337, which every mod's manifest asks for as its lowest: `tools/build/engine.ts`) and is unfree, so no binary cache builds or serves it: only a machine that can reach `downloads.claude.ai` realises it, and `nix develop .#full` is that shell, the default one plus Claude Code. `direnv allow` loads it (`.envrc`). Use it for Claude tests and `drive`, or `nix develop .#full -c pnpm gate` for the full gate. It exports `CLAUDE_BIN` to the exact store binary; outside it, hermetic drive and plugin tests require an explicit `CLAUDE_BIN` (use an immutable, version-specific path so Turbo can hash the pin). They fail rather than silently using a different Claude on PATH. Pi still comes from pnpm. Nix also records site media, checks nix files and builds the plugins the way CI publishes them. A docs VM has no Claude to start and no network but the registries and `cache.nixos.org`: it realises the flake's default shell, which is why that one holds nothing unfree.

```bash
pnpm install                  # every package's dependencies, from pnpm-lock.yaml
pnpm hooks                    # run the fast checks before each commit; once per checkout
pnpm turbo run test           # specs for the libs, kits and tools, and the pytest suites; runs no agent
pnpm turbo run check-types    # tsc -b in each package
pnpm turbo run lint           # oxlint over the TypeScript sources
pnpm turbo run fmt            # format the checkout: oxfmt, and ruff for Python
pnpm gate                     # the gate CI runs
pnpm gate:pages               # the other half of CI: the recordings and the site, which only a push to main checks
```

Run turbo through pnpm: it puts turbo on `PATH`. `fmt` leaves nix files alone; `nix fmt` formats them.

The dependency tree carries a few patches, stated in `patchedDependencies` in `pnpm-workspace.yaml`: `patches/<name>@<version>.patch` for `rolldown`, `satteri` and `@astrojs/compiler-binding`. Each ships a native binding per libc, and the loader napi-rs generates for it decides from `/usr/bin/ldd`, which describes the system's rootfs, while `pnpm install` asks the running Node's own report. In an Alpine guest with Nix's glibc Node the two disagreed — the install took the gnu builds and the build asked for the musl ones — so the patches make the report answer first. `tools/build/libc.spec.ts` fails when a bump brings in a version without its patch; regenerate one with `pnpm patch <name>@<version>`, give its `isMusl` block the same order, and `pnpm patch-commit <dir>`. Nix reads `patches/` as part of the dependency fetch (`pkgs/plugin-apps.nix`); `pkgs/pnpm-deps.hash` does not move, because the fetch stores the unpatched tarballs and pnpm applies the patch as it links them. A glibc machine can be made to ask the question, with a musl `/usr/bin/ldd` in an `unshare -r -m` mount namespace: the install then still takes the gnu builds, and the site build must still succeed.

Turbo caches a task by its inputs, so a repeat run replays the output. CI writes a remote cache that local runs only read: `.envrc` sets `TURBO_CACHE=local:rw,remote:r`, and without direnv you export it yourself. To read the remote cache, run `turbo login` and `turbo link`, and set `TURBO_REMOTE_CACHE_SIGNATURE_KEY` to the key CI signs with, or `TURBO_REMOTE_CACHE_SIGNATURE_KEY_FILE` to a file holding it, which `.envrc` reads. Without them every task runs on your machine. A missing key fails silently: `--dry` still reports remote hits, but the run cannot verify them and executes each task, so `.envrc` warns when a linked checkout lacks it. The signature covers the team's ID too: CI sets `TURBO_TEAMID` to the team `turbo link` writes into `.turbo/config.json`, and a checkout linked to another team, or CI without the ID, fails the same silent way. Every task's key also holds the dev shell's tools (`AGENTS_TOOLCHAIN` and, in `.#full`, `CLAUDE_BIN`), so a run outside the shell CI uses computes other keys and reads nothing CI cached.

A local run never writes the remote cache, so CI re-runs what you ran; what CI has run comes back to you. That makes the remote cache CI's record of an environment it built, which is why a task that passed on a machine with a tool the runner lacks cannot make CI skip it. `pnpm hooks` sets `core.hooksPath` to `.githooks`, so a commit runs the fast half of the gate (the format check, lint, shellcheck, ruff and pytest) in about half a minute; `git commit --no-verify` skips it. That half cannot catch what only the screen tests or the recordings see, so a change to a scenario, a plugin's UI or the site wants `pnpm gate` and `pnpm gate:pages` before the push, not the commit.

## Layout

The map of the workspace: `plugins/` (Claude Code mods and pi extensions), `apps/` (the site and what is no plugin), `packages/` (the UI kit, the runtime libraries, the testkit), `tools/` (build, drive, lint), `skills/`, `bundles/`, `docs/` and `pkgs/`. Every package but `packages/testkit` has its own `turbo.json`. See [the table of paths in the workspace map](workspace.md#layout).

## Tasks

`pnpm gate` is the gate CI runs (two turbo tasks at a time; `DRIVE_JOBS=1 pnpm gate` on a loaded machine), `pnpm gate:all` adds the Nix checks and the Pages half, and `pnpm turbo run <task> --filter=<package>` runs one task. The table of tasks and their cache keys is in [Testing and CI](testing.md#tasks).

## Try the answer form

```bash
pnpm install                                        # prepare a new checkout
pnpm drive ls answer                                # list saved screens
pnpm drive live answer open --harness claude        # try a Claude card; Ctrl+] stops the replay
pnpm drive live answer cards-open --harness pi      # try the pi version; Ctrl+] stops the replay
pnpm drive live answer form --harness vscode --watch --in-place  # visible window, reload plugin edits without restarting
```

The replay stops on a question card and hands you the controls. Pick an option or resize the window. See [the driver's guide](../tools/drive/README.md) to write scenarios, take pictures or update snapshots.

## Change or add a plugin

Each directory under `plugins/` is a Claude Code mod, a pi package, or both. To add one, copy a small plugin such as `plugins/docfix`, rename it, then run `pnpm install`, `pnpm turbo run products` and `pnpm turbo run build --filter=<package>`. The files a plugin holds, and the rules for its code, are in [Authoring](authoring.md#change-or-add-a-plugin).

### Import boundaries

`pnpm turbo run lint` holds the import rules with `no-restricted-imports` in `.oxlintrc.json`, and `tools/lint/boundaries.spec.ts` checks them: shipped code takes no test tooling, portable code takes no host API, and one plugin takes no other's source. See [the rules](authoring.md#import-boundaries).

### One-liners

Each plugin, skill and bundle has one line, a capitalised verb phrase of at most 100 characters that ends in a period; the gate checks the shape. See [one-liners](authoring.md#one-liners) for where each is written.

### Write the plugin's README

A plugin's README is its page on the site: a lead, then `## Use`, `## Configure`, `## Limits` and `## How it works`, in that order and all optional. See [the README's shape](authoring.md#write-the-plugins-readme).

### An app that is a command and no plugin

`apps/claude-footer` is built like a plugin but has a `bin`, no `claude` or `pi`, and `"private": true`; nix wraps it as `packages.<system>.<name>`. See [the details](authoring.md#an-app-that-is-a-command-and-no-plugin).

## Publish a skill

A skill is `skills/<name>/SKILL.md` with a `CHANGELOG.md` beside it; run `pnpm turbo run products` to list it. An unreleased skill sits under `unreleased/skills/<name>/`. See [Publish a skill](authoring.md#publish-a-skill).

## Bundle skills

A bundle is `bundles/<name>/README.md` naming skills or a category; its version is made from theirs. A skill that loads another names it in `metadata.uses`. See [Bundle skills](authoring.md#bundle-skills).

## Release a plugin or skill

A release is a version bump merged to `main`; `pnpm release <name> <patch|minor|major>` makes it, and `pnpm release --status` lists what is waiting. A user-visible change adds a line under `## [Unreleased]` in the unit's `CHANGELOG.md`. See [Release a plugin or skill](releases.md#release-a-plugin-or-skill).

## Build, publish and use the plugins with nix

`nix build .#<name>` is a plugin's `dist/`, and `nix build .#plugins` holds every released one; `nix run .#update-deps-hash` refreshes `pkgs/pnpm-deps.hash` after a lockfile change. Stage new files before running nix commands. See [Nix](nix.md#build-publish-and-use-the-plugins-with-nix).

### What CI publishes

CI publishes to the `dist` branch only the units whose version differs from the one `dist` holds, tags each `<name>--v<version>` and makes its GitHub Release. See [What CI publishes](releases.md#what-ci-publishes), and [the flake's outputs](nix.md#flake-outputs).

### Binary cache for Nix consumers

Consumers add `https://agents.cachix.org` as a substituter and keep agents' own nixpkgs pin. See [the binary cache](nix.md#binary-cache-for-nix-consumers).

## Preview the published site

`pnpm turbo run dev --filter=@agents/site` serves http://localhost:4321/agents/, and `pnpm turbo run build --filter=@agents/site --only` builds the site alone. Edit plugin READMEs, skill files and `docs/*.md`, not the generated pages. See [Preview the published site](testing.md#preview-the-published-site).
