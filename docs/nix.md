# Nix

Build, publish and use the plugins with Nix: the build, the binary cache and the flake's outputs. For what CI publishes to `dist`, see [releases](releases.md#what-ci-publishes).

## Build, publish and use the plugins with nix

Nix builds each plugin with the same bundler as `pnpm turbo run build` (`nix/plugins.nix`), so `nix build .#<name>` is its `dist/`, an unreleased plugin's too. The dependencies come from one fixed-output fetch whose hash is in `nix/pnpm-deps.hash`. It covers the plugins, Herdr's UI, the kit and runtime packages they import, the build tool and the root's own dependencies (turbo); a lockfile bump that touches only the site, the drive tool or the linters leaves it alone.

When `pnpm-lock.yaml` changes the hash, `nix run .#update-deps-hash` rewrites it, and `check:nix` fails with that advice while it is stale. On Dependabot's npm PR, [`update-deps-hash.yml`](../.github/workflows/update-deps-hash.yml) pushes the new hash to the branch and starts `ci.yml` on it, because a push made with the workflow's own token starts no workflow. A `DEPS_HASH_TOKEN` secret (a personal access token or App token) makes the push start CI itself. Dependabot opens one PR per ecosystem (nix, npm, uv) on the 1st and 15th.

### Flake outputs

| Entry                                                           | What you get                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages.<system>.<name>`                                      | A plugin's build, an unreleased one's too: its `dist/`, the folder Claude Code and pi load.                                                                                                                                                                                                                       |
| `packages.<system>.herdr-ui`                                    | Herdr's UI: `mods/` and `layouts/` at the root of the artifact, the folder Herdr loads, and `herdr-ui.json` for the deployer. Bundled by the app's own script (`apps/herdr-ui/scripts/build.ts`), from the plugins' dependency fetch.                                                                             |
| `packages.<system>.agents-updates`                              | The explicit publication tool: `bin/agents`, `bin/agents-refresh`, and the pi package at `share/agents-updates/pi`. Nothing npm-built; the consumer wraps it.                                                                                                                                                     |
| `lib.plugins`                                                   | Map by plugin name, read from `products.json`: the facts `claude`, `pi`, `agy` and `subagents`, each true or false. No build: that belongs to a system.                                                                                                                                                           |
| `lib.pluginsFor { pkgs; claude-code; }`                         | Map by plugin name of what a harness loads: `pi` is the plugin's build for `pkgs`' system (the folder pi loads as a package), `agy` its Antigravity folder, `claude` its Claude half, validated (`--strict`) and tested with the supplied Claude Code, and `subagents` the fact. A half the plugin lacks is null. |
| `lib.skills`                                                    | Map from name to skill directory, `<store tree>/<name>`: one store tree holds every skill, so a link into a sibling skill resolves.                                                                                                                                                                               |
| `lib.roam`, `lib.roamFor { pkgs; pi-roam; plugins; }`           | The [Roam plugins](roam.md#use-them-from-nix)' folder names, and the named ones as one repository folder, checked and tested with the supplied Pi Roam.                                                                                                                                                           |
| `lib.piRoamFor { pkgs; manifest; }`                             | Pi Roam at the build a parsed stable-channel manifest names. `packages.<system>.pi-roam` is the one this repo pins; Linux only.                                                                                                                                                                                   |
| `packages.<system>.roam`, `packages.<system>.update-pi-roam`    | Programs, Linux only: the tool behind `pnpm roam`, and the update of the pinned Pi Roam.                                                                                                                                                                                                                          |
| `packages.<system>.media`, `packages.<system>.update-deps-hash` | Programs: `nix run .#media -- <command>` runs a command in the recording environment; `nix run .#update-deps-hash` refreshes the hash that pins `packages.<system>.pnpm-deps`, the dependency fetch.                                                                                                              |

The repo's own checks run in turbo: Claude Code is pinned by nixpkgs in `flake.lock`, and pi by `pnpm-lock.yaml`. CI runs the gate in `nix develop .#full`; recordings get the same Claude from `nix run .#media`. Turbo keys every task on `AGENTS_TOOLCHAIN` (and Claude-using tasks on `CLAUDE_BIN`), the store paths of node, pnpm, uv, Python and Claude Code that the dev shells export, so changing one of them invalidates cached checks and a bump of a flake input that changes none (treefmt-nix) does not. `flake.lock` itself is an input of the recording environment and of `check:nix` alone. `nix flake check` (`check:nix`) builds every plugin, runs the packaged updates tool as a black box (`checks.agents-updates`: the CLI, the UI deployer, the refresh helper, the kernel lock and the pi package, against a fake store), and builds each Claude half as `lib.pluginsFor` hands it out, with nixpkgs' `claude-code`. A consumer's flake that sets `inputs.agents.inputs.nixpkgs.follows` builds with its own nixpkgs: if its `pnpm_12` fetches differently, `agents-pnpm-deps` fails with a hash mismatch, and the answer is to drop the `follows` for `agents`. Marketplace installs aren't checked against your local Claude version.

### Binary cache for Nix consumers

On every push to `main`, whether or not it releases anything, the `cache` job of [`ci.yml`](../.github/workflows/ci.yml) builds each plugin and publishes its output to `https://agents.cachix.org`, including outputs reused from another cache. It uses repository variable `CACHIX_CACHE=agents` and secret `CACHIX_AUTH_TOKEN` (write access), and is skipped without the variable. It pushes each output by path, because the Cachix action uploads only what a run built itself. This is separate from a release: the cache holds every commit's builds for a flake consumer, and `dist` holds each plugin at its released version.

Configure consumers declaratively:

```nix
nix.settings = {
  extra-substituters = [ "https://agents.cachix.org" ];
  extra-trusted-public-keys = [
    "agents.cachix.org-1:k9+CaEjlEzDvRfdzFNIBtDxvBjgq0tmNYTrH/CHMlvU="
  ];
};
```

Keep agents' own nixpkgs pin: do not set `agents.inputs.nixpkgs.follows`. The consumer must use the same agents revision and build inputs as CI for the store paths to match. CI currently publishes `x86_64-linux` builds; other systems still build locally. A cache miss builds only the missing derivations. Configuring this cache does not bypass the check `lib.pluginsFor` runs on a Claude half against the consumer's own Claude.

Stage new files before running nix commands; otherwise Nix won't see them.
