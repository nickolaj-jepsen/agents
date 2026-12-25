# Development

Setup and navigation for working on this repo. Task-specific guides are linked below.

## Guides

- [Workspace map](workspace.md): where things live and who owns what.
- [Authoring](authoring.md): change or add a plugin, a skill or a bundle; one-liners, READMEs and import boundaries.
- [Roam plugins](roam.md): add, check and release a plugin for Pi Roam.
- [Testing and CI](testing.md): the turbo tasks, the gate, what each task's cache is keyed on, and previewing the site.
- [Releases](releases.md): version bumps, changelogs and what CI publishes.
- [Nix](nix.md): build, publish and use the plugins with nix; the binary cache and the flake's outputs.
- The kit has [its guide](../packages/ui/README.md) and the driver [its own](../tools/drive/README.md).

## Set up and check a change

You need Node 24 (`.node-version`), pnpm (`corepack enable` gives you the version `packageManager` pins) and uv, which fetches the Python in `.python-version`. `nix develop` gives the same tools: it is the shell for the install, the specs, `nix fmt` and the site, and it holds no Claude Code. Claude Code comes from this flake's pinned nixpkgs (currently 2.1.358, which every mod's manifest asks for as its lowest: `tools/build/engine.ts`) and is unfree, so no binary cache builds or serves it: only a machine that can reach `downloads.claude.ai` realises it, and `nix develop .#full` is that shell, the default one plus Claude Code, which it names in `CLAUDE_BIN` and leaves off `PATH`, so `claude` stays your own. `direnv allow` loads it (`.envrc`). Use it for Claude tests and `drive`, or `nix develop .#full -c pnpm gate` for the full gate. It exports `CLAUDE_BIN` to the exact store binary; outside it, hermetic drive and plugin tests require an explicit `CLAUDE_BIN` (use an immutable, version-specific path so Turbo can hash the pin). They fail rather than silently using a different Claude on PATH. Pi still comes from pnpm. Nix also records site media, checks nix files and builds the plugins the way CI publishes them. A docs VM has no Claude to start and no network but the registries and `cache.nixos.org`: it realises the flake's default shell, which is why that one holds nothing unfree.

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

Turbo caches a task by its inputs, so a repeat run replays the output. CI writes a remote cache that local runs only read: `.envrc` sets `TURBO_CACHE=local:rw,remote:r`, and without direnv you export it yourself. To read the remote cache, run `turbo login` and `turbo link`, and set `TURBO_REMOTE_CACHE_SIGNATURE_KEY` to the key CI signs with, or `TURBO_REMOTE_CACHE_SIGNATURE_KEY_FILE` to a file holding it, which `.envrc` reads. Without them every task runs on your machine. A missing key fails silently: `--dry` still reports remote hits, but the run cannot verify them and executes each task, so `.envrc` warns when a linked checkout lacks it. The signature covers the team's ID too: CI sets `TURBO_TEAMID` to the team `turbo link` writes into `.turbo/config.json`, and a checkout linked to another team, or CI without the ID, fails the same silent way. Every task's key also holds `AGENTS_TOOLCHAIN` (and Claude-using tasks hold `CLAUDE_BIN`), so a run outside the shell CI uses computes other keys and reads nothing CI cached.

A local run never writes the remote cache, so CI re-runs what you ran; what CI has run comes back to you. That makes the remote cache CI's record of an environment it built, which is why a task that passed on a machine with a tool the runner lacks cannot make CI skip it. `pnpm hooks` sets `core.hooksPath` to `.githooks`, so a commit runs the fast half of the gate (the format check, lint, shellcheck, ruff and pytest) in about half a minute; `git commit --no-verify` skips it. That half cannot catch what only the screen tests or the recordings see, so a change to a scenario, a plugin's UI or the site wants `pnpm gate` and `pnpm gate:pages` before the push, not the commit.
