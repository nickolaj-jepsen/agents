# Nix

Build, publish and use the plugins with Nix: the build, the binary cache and the flake's outputs. For what CI publishes to `dist`, see [releases](releases.md#what-ci-publishes).

## Build, publish and use the plugins with nix

Nix builds each plugin and command with the same bundler as `pnpm turbo run build` (`pkgs/plugin-apps.nix`), so `nix build .#<name>` is its `dist/`, and `nix build .#plugins` holds every released plugin, one `<name>/` folder each (an unreleased plugin builds as `.#<name>` alone). The dependencies come from one fixed-output fetch whose hash is in `pkgs/pnpm-deps.hash`. It covers the plugins and commands, the kit packages they import, the build tool and the root's own dependencies (turbo); a lockfile bump that touches only the site, the drive tool or the linters leaves it alone.

When `pnpm-lock.yaml` changes the hash, `nix run .#update-deps-hash` rewrites it, and `check:nix` fails with that advice while it is stale. On Dependabot's npm PR, [`update-deps-hash.yml`](../.github/workflows/update-deps-hash.yml) pushes the new hash to the branch and starts `ci.yml` on it, because a push made with the workflow's own token starts no workflow. A `DEPS_HASH_TOKEN` secret (a personal access token or App token) makes the push start CI itself. Dependabot opens one PR per ecosystem (nix, npm, uv) on the 1st and 15th.

### Flake outputs

| Entry                                                   | What you get                                                                                                                                                                                                                 |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages.<system>.<name>`, `packages.<system>.plugins` | A plugin's build (an unreleased one's too), and `.#plugins`: every released plugin, one `<name>/` folder each.                                                                                                               |
| `packages.<system>.herdr-ui`                            | Herdr's UI: `mods/` and `layouts/` at the root of the artifact, the folder Herdr loads. Nothing here builds it, since it is no plugin.                                                                                       |
| `packages.<system>.claude-footer`                       | Claude Code's native status-line command, `bin/claude-footer`, as a session's `statusLine` setting names it; the app is no plugin, so this output is how it is installed. See [its README](../apps/claude-footer/README.md). |
| `packages.<system>.agents-updates`                      | The explicit publication tool: `bin/agents`, `bin/agents-refresh`, and the pi package at `share/agents-updates/pi`. Nothing npm-built; the consumer wraps it.                                                                |
| `lib.plugins`                                           | Map by plugin name, read from `products.json`; entries have `claude`, `pi` and `subagents`. Their `path` throws: a build belongs to a system, which `lib` does not know.                                                     |
| `lib.pluginsFor pkgs`                                   | `lib.plugins` with `path` set to the app built for `pkgs.stdenv.hostPlatform.system`: a store path, the folder pi loads as a package.                                                                                        |
| `lib.skills`                                            | Map from name to skill directory, `<store tree>/<name>`: one store tree holds every skill, so a link into a sibling skill resolves.                                                                                          |
| `lib.mkClaudePlugin { pkgs; claude-code; } <name>`      | One Claude half, validated (`--strict`) and tested with the supplied Claude Code.                                                                                                                                            |
| `apps.media`, `apps.update-deps-hash`                   | `nix run .#media -- <command>` runs a command in the recording environment; `nix run .#update-deps-hash` refreshes the pinned hash.                                                                                          |

The repo's own checks run in turbo: Claude Code is pinned by nixpkgs in `flake.lock`, and pi by `pnpm-lock.yaml`. CI runs the gate in `nix develop .#full`; recordings get the same Claude from `nix run .#media`. Turbo keys every task on `CLAUDE_BIN` and `AGENTS_TOOLCHAIN`, the store paths of Claude Code and of node, pnpm, uv and Python that the dev shells export, so changing one of them invalidates cached checks and a bump of a flake input that changes none (treefmt-nix) does not. `flake.lock` itself is an input of the recording environment and of `check:nix` alone. `nix flake check` (`check:nix`) builds every plugin, runs the packaged updates tool as a black box (`checks.agents-updates`: the CLI, the UI deployer, the refresh helper, the kernel lock and the pi package, against a fake store), and runs each Claude half through `lib.mkClaudePlugin` with nixpkgs' `claude-code`. A consumer's flake that sets `inputs.agents.inputs.nixpkgs.follows` builds with its own nixpkgs: if its `pnpm_12` fetches differently, `agents-pnpm-deps` fails with a hash mismatch, and the answer is to drop the `follows` for `agents`. Marketplace installs aren't checked against your local Claude version.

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

Keep agents' own nixpkgs pin: do not set `agents.inputs.nixpkgs.follows`. The consumer must use the same agents revision and build inputs as CI for the store paths to match. CI currently publishes `x86_64-linux` builds; other systems still build locally. A cache miss builds only the missing derivations. Configuring this cache does not bypass `lib.mkClaudePlugin` checks against the consumer's own Claude.

Stage new files before running nix commands; otherwise Nix won't see them.
