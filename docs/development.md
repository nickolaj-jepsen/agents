# Development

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

Turbo caches a task by its inputs, so a repeat run replays the output. CI writes a remote cache that local runs only read: `.envrc` sets `TURBO_CACHE=local:rw,remote:r`, and without direnv you export it yourself. To read the remote cache, run `turbo login` and `turbo link`, and set `TURBO_REMOTE_CACHE_SIGNATURE_KEY` to the key CI signs with, or `TURBO_REMOTE_CACHE_SIGNATURE_KEY_FILE` to a file holding it, which `.envrc` reads. Without them every task runs on your machine. A missing key fails silently: `--dry` still reports remote hits, but the run cannot verify them and executes each task, so `.envrc` warns when a linked checkout lacks it. The signature covers the team's ID too: CI sets `TURBO_TEAMID` to the team `turbo link` writes into `.turbo/config.json`, and a checkout linked to another team, or CI without the ID, fails the same silent way.

A local run never writes the remote cache, so CI re-runs what you ran; what CI has run comes back to you. That makes the remote cache CI's record of an environment it built, which is why a task that passed on a machine with a tool the runner lacks cannot make CI skip it. `pnpm hooks` sets `core.hooksPath` to `.githooks`, so a commit runs the fast half of the gate (the format check, lint, shellcheck, ruff and pytest) in about half a minute; `git commit --no-verify` skips it. That half cannot catch what only the screen tests or the recordings see, so a change to a scenario, a plugin's UI or the site wants `pnpm gate` and `pnpm gate:pages` before the push, not the commit.

## Layout

| Path                | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plugins/<name>`    | A plugin: a Claude Code mod, a pi extension, or both, released or not (`"private": true`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `apps/<name>`       | What is no plugin. `apps/site` is the Astro site; `apps/herdr-ui` is Herdr's own window, `apps/claude-footer` is Claude Code's native status-line command, and `apps/agents-updates` is the `agents` publication CLI, its refresh helper, the Herdr UI deployer and pi's reload bridge (see [its guide](../apps/agents-updates/README.md)); each of the last three ships as `packages.<system>.<name>`.                                                                                                                                                                                                                                                                                                                         |
| `packages/ui/`      | The UI kit: `components/<component>` is one package each (`@agents/kit-<component>`), beside `core` (lines, tokens, painters) and `catalog`. See [the kit guide](../packages/ui/README.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `packages/runtime/` | Pure libraries more than one app uses, one package each. `@agents/launch` is the table of apps a checkout, file or link opens in, and `open.json` over it; see [its README](../packages/runtime/launch/README.md). `@agents/actions` is how a plugin offers an action another plugin owns (`/open`, `/git`, `/notes`) without registering a second copy of its command; see [its README](../packages/runtime/actions/README.md). `@agents/status` is the status line both harnesses draw — a label's cleaning, a checkout's git state, the readings, and the order a narrow row gives its words away — for `plugins/footer`, `plugins/chrome` and `apps/claude-footer`; see [its README](../packages/runtime/status/README.md). |
| `packages/testkit/` | `@agents/testkit`, what a scenario file imports to define its scenarios, steps, fixture and expectations; the driver plays them. See [its README](../packages/testkit/README.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `tools/`            | `build` (the bundler, manifests, README generator), `drive` (`pnpm drive`: real agents, screen tests, recordings), and `lint` (oxlint, oxfmt, shellcheck).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `skills/`           | Installable skills, one folder each with a `SKILL.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `docs/`             | These pages. They feed the site's developer section; `_intro.md` and `_install.md` feed the root README.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `pkgs/`             | Nix: how the plugins and apps are built, the recording environment, and the hash that pins the dependency fetch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Everything under `plugins/`, `apps/`, `packages/ui/`, `packages/runtime/` and `tools/`, and `packages/testkit/`, is a pnpm workspace package with its own `turbo.json`, which holds the commands of the tasks it takes part in. A skill's script folder with Python in it also holds a `pyproject.toml` that is a member of the root's uv workspace; turbo runs that member as a package of its own.

## Tasks

Use `pnpm gate` for the full local/CI gate; it runs only two Turbo tasks at a time because the E2E tasks each start their own session pools. Each pool is sized from the cores, to at most 2 Claude and 4 pi sessions; on a machine that is already loaded, `DRIVE_JOBS=1 pnpm gate` (or `claude=1,pi=2`) keeps the gate out of the memory pressure that gets build and test workers killed. Use `pnpm gate:all` on a Nix machine to run the gate, the Nix checks and the Pages half, not in parallel. `pnpm gate:pages` is the Pages half alone.

Run focused tasks as `pnpm turbo run <task> --filter=<package>`. A per-package task runs in each package that defines it.

| Task                | What it covers                                                                                                                                                                                                                                                       | Cache key                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `build`             | Per app: bundle it into its gitignored `dist/`, in the shape Claude Code and pi load. At the root it also writes the generated files (README, `products.json`, `COMPONENTS.md`, the kit index in `AGENTS.md`), records the media and builds the site.                | The package's sources and the kits, build tool and testkit it imports, less its tests, scenarios and README; not the driver.                                       |
| `dev`               | `astro dev` for the site at http://localhost:4321/agents/. Reloads when a plugin README, skill, doc or kit manifest changes.                                                                                                                                         | Not cached.                                                                                                                                                        |
| `test`              | Each package's vitest specs, and the pytest suite of every uv workspace member (`pricerunner`). Runs no agent.                                                                                                                                                       | The package's sources and what it imports.                                                                                                                         |
| `check-types`       | `tsc -b` per package. An app with a Claude half checks it too, against its `.claude-types/` snapshot (`tsconfig.claude.json`).                                                                                                                                       | The package, the root tsconfigs and its `types`.                                                                                                                   |
| `types`             | Claude writes the mod API types only when it loads a mod. `drive types <app>` loads the build in a hermetic Claude and waits for them. Run it after a Claude Code upgrade.                                                                                           | The app's build, the driver (`@agents/drive#topo`) and the `claude` version.                                                                                       |
| `test:claude`       | `claude plugin validate --strict` and `claude plugin test` on an app's built mod, with the flake's Claude Code (`CLAUDE_BIN`) and a scratch `HOME`.                                                                                                                  | The app's build.                                                                                                                                                   |
| `e2e`, `e2e:update` | One package's screen snapshots in real Claude Code and pi, compared or accepted (`drive test <package>`). See [snapshots](../tools/drive/README.md#snapshots).                                                                                                       | `e2e`: the package's scenarios and snapshots, its build, the kits and testkit it imports, and the driver (`@agents/drive#topo`). `e2e:update`: none.               |
| `check`             | `pnpm gate` is the shared local/CI gate: the format check, `lint`, shellcheck and ruff, and per package `check-types`, `test`, `test:claude` and `e2e`.                                                                                                              | Its parts.                                                                                                                                                         |
| `check:nix`         | `nix flake check`: the nix files, treefmt, and a nix build of every plugin. Run `pnpm gate:nix` separately; CI runs it only when its key misses.                                                                                                                     | The nix files, the lockfile, `pkgs/pnpm-deps.hash`, and the plugins', apps', kits' and build tool's sources.                                                       |
| `check:pages`       | `pnpm gate:pages`: every recording (each package's `media` and `media:vscode`) and the site built from them, which is what `pages.yml` does on a push to main and nothing checks before it. Run it before pushing a change to a scenario, a plugin's UI or the site. | The recordings' own keys, and the site's.                                                                                                                          |
| `fmt`, `lint`       | `oxfmt` and `ruff format`; `oxlint --deny-warnings`. `lint:py`, `lint:sh` and `fmt:check` are the parts `check` runs.                                                                                                                                                | `lint` and the checks: the sources they read. `fmt`: none.                                                                                                         |
| `media`             | The pictures and demos the site shows, recorded in `nix run .#media`; `media:vscode` is a package's VS Code pictures. See [site media](../tools/drive/README.md#site-media).                                                                                         | The package's scenarios, its build, what it imports, the driver and its recorder (`@agents/drive#topo`) and the recording environment (`@agents/drive#media-env`). |
| `readme`            | Write the root `README.md` from the plugin READMEs, skill frontmatter, `docs/_intro.md` and `docs/_install.md`.                                                                                                                                                      | Not cached.                                                                                                                                                        |
| `products`          | Write `products.json`, the discovery index nix reads, from the plugins' and apps' `package.json`, the skills' `SKILL.md` and the bundles' folders, and `.claude-plugin/marketplace.json` from it.                                                                    | Not cached.                                                                                                                                                        |
| `catalog:docs`      | Write `packages/ui/catalog/COMPONENTS.md` and the kit index in `AGENTS.md` from the kit manifests.                                                                                                                                                                   | The kits' sources and `AGENTS.md`.                                                                                                                                 |
| `skills:refresh`    | Refresh the upstream manuals in the agent-plugin-dev skill. `-- vMAJOR.MINOR.PATCH` picks the pi docs' release.                                                                                                                                                      | Not cached.                                                                                                                                                        |
| `kit-new`           | `-- <name>` scaffolds a kit component; see [the kit guide](../packages/ui/README.md#add-or-change-a-component).                                                                                                                                                      | Not cached.                                                                                                                                                        |

A session of an agent is not a turbo task: turbo stops what a task leaves running, and `goto` would park nothing. `pnpm drive live` replays a scenario in your terminal, and `pnpm drive goto` parks one that `pnpm drive terminal` (a claude or pi session, through the tui-test CLI the repo pins) and drive's own verbs (a VS Code session) drive from separate commands; see [the driver's guide](../tools/drive/README.md#drive-a-parked-session).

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

Each directory under `plugins/` is a Claude Code mod, a pi package, or both. To add one, copy a small plugin such as `plugins/docfix`, rename it, then:

```bash
pnpm install                                  # link the new package and update pnpm-lock.yaml
pnpm turbo run products                       # list it in products.json, where nix finds it
pnpm turbo run build --filter=<package>       # bundle it into plugins/<name>/dist/
pnpm turbo run types --filter=<package>       # a Claude half: write the mod API types the editor and tsc read
pnpm drive live <name> <scenario> --watch     # look at it in a real session
```

`dist/` is gitignored and holds what Claude Code and pi load ([`tools/build/build.ts`](../tools/build/build.ts) says what goes where). The tests and the screen scenarios run on it.

`products.json` at the root is the discovery index, the one list of which units exist: each plugin's folder, its halves, `subagents` and `private`, each command's folder (an app with a `bin` and no half), each skill's folder under `skills/` and each bundle's folder. A unit's version, description, changelog and a bundle's members stay in its own files. Nix (`lib.plugins`, `lib.skills`, `packages`) and the build tool (the release plan, the README and the site) read it, so a unit missing from it is on none of them. Run `pnpm turbo run products` after adding, removing or renaming a plugin, command, skill or bundle, or after changing `claude`, `pi`, `agentTools.subagents` or `private` in a `package.json`; it writes `products.json` and `.claude-plugin/marketplace.json`, and you commit both (stage them before a nix command). The build tool's specs, part of `pnpm gate`, fail when either is stale and name each fact that differs; `node tools/build/products.ts --check` and `node tools/build/marketplace.ts --check` are the same checks alone. A tool that reads a stale index for a folder that is gone stops with the same advice.

| Location                                    | What goes there                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                              | The pi manifest (`pi`), the Claude manifest (`claude`: the build writes `.claude-plugin/plugin.json` and `hooks/hooks.json` from it) and the dependencies. `version` is the plugin's one version: the build copies it into both manifests, so the `claude` object carries none.                                                         |
| `src/claude.ts`, `src/claude.tsx`           | The mod: the file with the `on(...)` calls. The build bundles it with the kit and `src/lib` into `dist/register.js`. Its other files are in `src/claude/`, with the self-contained `types.d.ts` that `claude.types` names.                                                                                                              |
| `src/claude.test.ts`, `src/claude.test.tsx` | The mod's tests, for `claude plugin test`; bundled into `dist/claude.test.ts`.                                                                                                                                                                                                                                                          |
| `src/lib/`                                  | Shared logic with no Node or DOM APIs: oxlint bans `node:` imports and Node globals here and in the mod. Put Vitest specs next to it. It may import the kit packages and the pure shared libraries `@agents/launch` and `@agents/status`, and no other package — `@agents/actions` is a pi half's to call.                              |
| `src/pi.ts`, `src/pi/`                      | The pi extension entry, which `pi.extensions` names, and its files. Set `"agentTools": { "subagents": true }` in `package.json` if subagents should load it.                                                                                                                                                                            |
| `src/e2e/`                                  | The scenarios (`claude.scenarios.ts`, `pi.scenarios.ts`, `vscode.scenarios.ts`, `site.scenarios.ts`), fixtures and `__snapshots__`. See [writing a scenario](../tools/drive/README.md#write-a-scenario).                                                                                                                                |
| `tsconfig.json`, `tsconfig.claude.json`     | `tsconfig.json` extends `tsconfig.base.node.json` and leaves the Claude half out. `tsconfig.claude.json` covers that half and extends the `.claude-types/` snapshot from `drive types`.                                                                                                                                                 |
| `turbo.json`                                | The commands of the tasks the package takes part in: `build`, `test`, `test:claude`, `e2e`, `e2e:update`, `types`, `check-types`, `media`, `media:vscode`. Copy them from an existing app and change the name.                                                                                                                          |
| `README.md`                                 | The public plugin page; see [its shape](#write-the-plugins-readme). Include `featured` and `order` frontmatter. The plugin's one line is not here: it is `description` in `package.json`; see [one-liners](#one-liners). `requires` lists prerequisites when there are any; How finished it is comes from the `version`, not from here. |
| `CHANGELOG.md`                              | What changed for the plugin's users, per version: lines under `## [Unreleased]` as changes land, dated by a release. A new plugin starts one with `## [Unreleased]` over its first version. See [releases](#release-a-plugin-or-skill).                                                                                                 |

A released plugin with a Claude half is listed in [the marketplace](../.claude-plugin/marketplace.json) as a `git-subdir` source on the `dist` branch; `pnpm turbo run products` writes that entry too, so there is nothing to add by hand. Its other entry, `skills`, is the `skills/` folder of the same branch, which lists no skill by name. The build tool's specs, part of `pnpm gate`, fail when the file is stale (`node tools/build/marketplace.ts --check` is that check alone), and the invariants spec fails when the list and the plugins disagree: a released plugin missing, or an unreleased one listed.

To keep a plugin unreleased, set `"private": true` in its `package.json`. It is then on no list: no site page, no home-page row, no root README count, no marketplace entry, no folder in `nix build .#plugins` and nothing on `dist`. It still builds and runs, as `packages.<name>`, `nix flake check` and `pnpm drive live <name> <scenario>`. Removing the key releases it with the next push to `main`, and setting it on a released plugin removes that plugin from `dist`.

- A `claude.hooks` object in `package.json` is written to `hooks/hooks.json` beside the module; the manifest's own `hooks` field is for settings-style hooks, not modules. The mod engine accepts no symlinks.
- Declare dependencies in `package.json`. `"catalog:"` takes the versions `pnpm-workspace.yaml` states once: `typescript`, `@types/node`, `tsdown`, `vitest` for specs. Claude halves use the flake-provided binary, not an npm dependency. The kit packages an app imports (`@agents/kit-card`, ...), `@agents/build` and `@agents/testkit` (what its scenarios import; see [the driver's guide](../tools/drive/README.md)) are `workspace:*` devDependencies. No package depends on `@agents/drive`: the tasks that run it name it. The kits are bundled, so a kit change rebuilds and retests the apps that use it.
- A top-level function that takes `$` (`open($)`) collides with any `let open = ...` in the bundle, the kit's included: the engine's check that a function handed `$` is not assigned to elsewhere does not understand scopes, and a bundle is one scope. `claude plugin validate` fails the `test:claude` task on it. Name such a function for what it does (`openForm`).
- To run a plugin's specs, add a `vitest.config.ts` that includes `src/lib/**/*.spec.ts` and give `test` its command in `turbo.json`, `["./node_modules/.bin/vitest", "run"]`, as the other plugins do. Name the tool by path: turbo's `PATH` holds only the root's `node_modules/.bin`, which has turbo alone.
- In pi, import the [shared UI kit](../packages/ui/README.md) as packages (`@agents/kit-core/paint/pi.ts`); the build bundles them into the extension. List the packages pi ships as `peerDependencies` with `"*"` and as catalog `devDependencies` for the type-check and specs, never as `dependencies`: pi supplies them (and TypeBox) at runtime, and the build leaves them out. Import `Type` from `typebox`, not from pi-ai. Read settings inside an event or tool, not the extension factory.
- Try new slash commands in a real session. Claude can refuse a name that conflicts with a built-in or skill even when validation and tests pass. See the [Claude guide](../skills/agent-plugin-dev/references/claude.md) if a wrapper prevents `claude plugin test` from running.

### Import boundaries

`pnpm turbo run lint` holds these with `no-restricted-imports` in `.oxlintrc.json`, by package name and by relative path; `tools/lint/boundaries.spec.ts` (the lint package's `test` task, in `pnpm gate`) runs the real linter on rejecting and accepting fixtures for each rule, at paths the rule's `files` glob matches, and fails a glob that matches no tracked file.

- **Shipped code takes no test tooling.** What a plugin, an app, the kit or the runtime bundles (`src/**` outside specs, `*.test.*`, `e2e/`, `test/` and `*.scenarios.ts`) does not import `@agents/testkit`, `@agents/drive`, `tools/drive` or a test helper. Test files (`*.spec.*`, `*.test.*`, `*.scenarios.*`, and `e2e/` and `test/` folders in a plugin or app) import the testkit and the driver, and keep the bans of the host half they sit in: a pi spec still takes no pi-tui drawing helpers, and a mod's spec no `node:` module or pi-tui. The site's loaders (`apps/site/src/loaders`, `content.config.ts`) read the model's code, so only the pages' types-only rule is lifted for them.
- **Portable code takes no host API.** A lib (`plugins/*/src/lib`, `apps/*/src/lib`) and the runtime packages import no `node:` module, no Node or DOM global and no pi or Claude half; a mod imports no `node:` module or pi-tui; pi-tui's drawing helpers and `theme.fg` stay out of every host entry.
- **One plugin takes no other's source.** A plugin or app, test files and loaders included, does not import `@nickolaj-jepsen/*`, `@agents/updates` or `@agents/site` (bare or by a path inside it) or `../../other/src/…`; shared code goes through a shared package (`@agents/kit-*`, `@agents/launch`, `@agents/status`).

An override replaces a rule's options whole, so a rule you add for a folder restates the patterns it keeps. In a list with a negated group (the lib's), put the other patterns first: a negated match ends the check of the ones after it.

### One-liners

Every plugin, skill and bundle has one line that says what it is, and the home page shows them side by side. A plugin's is `description` in its `package.json`, which the build also writes into the Claude and the pi manifest, so the `claude` object carries none. A skill's is `metadata.summary` in its `SKILL.md`, and a bundle's is `tagline` in its `README.md`.

Write it as a verb phrase with the unit as its subject: "Moves a pi session into a git worktree and back, keeping the conversation." That is one sentence, opening with a capital and ending with a period, of 100 characters at most. The gate checks the capital, the period and the length; the verb is yours to keep.

A skill's `description` is a different thing: it is what the agent reads to decide when to use the skill, and it has no shape to follow here.

### Write the plugin's README

The README is the plugin's page on the site. Write it for someone who has never seen the plugin and is deciding whether to install it: say "you", in the present tense, and say what they do before how it is built.

Every part is optional and a short README needs no headings. Keep the parts in this order, under these headings and no other second-level ones, so every plugin page reads alike:

1. A lead with no heading: what you get, and the first thing you type or press. It does not repeat the one-liner over it.
2. `## Use`: the commands, tools and keys, as a table when there are more than three. Give the harnesses a `### Claude Code` and a `### pi` where they differ.
3. `## Configure`: settings, environment variables and key bindings.
4. `## Limits`: what it leaves out, cannot do, or leaves alone.
5. `## How it works`: what another plugin author could build on, such as a protocol, an event or a file format. What only explains our own history or setup belongs in the commit, not here.

This is a guide and no check enforces it.

### An app that is a command and no plugin

`apps/claude-footer` is the other shape that is built: under `apps/`, no `claude`, no `pi`, and a `bin` naming the
program it installs. Its `package.json` is the manifest, `src/bin.ts` is bundled into `dist/bin.js`
(one file, its shebang, node runs it) and everything else is the usual `src/lib` with its specs. It
is on no list — no site page, no README count, no marketplace entry, nothing on `dist`, since `dist`
holds plugins. It says so the way Herdr's window does, `"private": true`, which the content spec
reads as "not a plugin's page" — not the unreleased state of a plugin: the source is public and the
flake is how it is installed. `pkgs/<name>.nix` wraps the build with a pinned `node`,
`packages.<system>.<name>` is that wrapper, and `checks.<system>.<name>` runs it as its host does,
so `nix flake check` covers it and a consumer adds no build of its own. A command's `test` task
depends on its `build`, because its specs run the bundle.

## Publish a skill

Put the instructions in `skills/<name>/SKILL.md`, with `name: <name>` in its frontmatter, and start a `CHANGELOG.md` beside it; run `pnpm turbo run products` to list it in [the discovery index](#change-or-add-a-plugin). Set `metadata.version` (three numbers; see [releases](#release-a-plugin-or-skill) for what the number says), `metadata.summary`, `metadata.uses` when it reads or loads other skills (see [bundles](#bundle-skills)) and pick a `metadata.category` from [the content loader](../tools/build/content.ts). The site uses `argument-hint` for invocation help and takes the "Needs" list from bullets under `## Requirements` if present.

A skill's other files each get a page on the site, at `/skills/<name>/<path>/`, and a link from one of the skill's files to another stays there. The exceptions stay links to GitHub: a file under an `upstream/` or `vendor/` folder (another project's manual or library, carried for the agent and not ours to republish), a dotfile, a binary, and a file over 200 KB.

An unreleased skill's folder sits under `unreleased/skills/<name>/`, which nothing reads: the site and the root README never list it, CI publishes nothing from it, and `npx skills add ./unreleased/skills/<name> --skill <name>` installs it from a checkout. Move the folder into `skills/` to release it.

To validate frontmatter, copy `skills/` into a temporary plugin directory and run `claude plugin validate --strict --json <dir>`. Don't symlink the skills.

`check` lints a skill's scripts too: ruff for Python and shellcheck, at warning level, for shell. `fmt` formats the Python. A script folder with a `pyproject.toml` and tests joins the uv workspace (`skills/pricerunner/scripts` does); add its path to `members` in the root `pyproject.toml`, run `uv lock`, and add its `<name>#test` to `agents-python#check` in `turbo.json`. Its `test` task is inferred as pytest, so a member whose tests are not pytest overrides `test` in its own `turbo.json`.

## Bundle skills

A bundle is a named set of skills that install together: `bundles/<name>/README.md`, whose frontmatter names the skills and whose body is the bundle's page on the site.

```markdown
---
title: Docs
tagline: "One line for the lists."
skills: [mermaid, onboard, prune-docs] # or `category: clean-up`: every skill of it but the 0.0.x ones
credit: "Optional, as a skill's credit."
---

What the bundle is for, and where to start.
```

A skill that reads or loads another names it in `metadata.uses` (`uses: [grill-me]`), and a bundle installs what its skills use, and what those use, as well; the site lists them under "Also installs". The gate fails a link to `../<skill>/` or a "the `<skill>` skill" in a SKILL.md whose skill `uses` does not name, a `uses` that names no skill, and a bundle it cannot resolve: an unknown skill or category, both or neither of `skills` and `category`, no skills, or a name that a skill or plugin has too.

A bundle has no version of its own. Its version is made from the versions of the skills it installs, so CI writes it again on `dist` when one of them is released or its set changes, and at no other time; it gets no tag and no GitHub Release. On `dist` it is `bundles/<name>/`: copies of its skills as `dist` holds them, a Claude plugin manifest and a pi package manifest. Run `pnpm turbo run products` after adding or renaming one: it lists the folder in [the discovery index](#change-or-add-a-plugin) and the bundle in [the marketplace](../.claude-plugin/marketplace.json) as a `git-subdir` source on `bundles/<name>`, and the gate fails until both are committed. It installs with `claude plugin install <name>@nickolaj-jepsen`, `npx skills add https://github.com/nickolaj-jepsen/agents/tree/dist/bundles/<name>` or `pi install ./agents/bundles/<name>` from a clone of `dist`.

The `skills` plugin is the bundle of every skill, and stays `dist`'s `skills/` folder. Claude Code names a plugin's skills after the plugin, so installing `skills` and a bundle gives the bundle's skills twice.

## Release a plugin or skill

A release is a version bump merged to `main`. Nothing else publishes: a change with no bump waits on `main`, and the people who installed the unit keep what they have.

| Version        | What it says                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| `0.0.x`        | Unfinished: listed last, under the notice that it is not ready for anyone else. Still installable.    |
| `0.1.0` and up | A pre-release: usable, and free to change. The site shows a `pre-release` tag beside the version.     |
| `1.0.0` and up | A release.                                                                                            |
| `1.3.0-rc.1`   | Refused. There is one channel, and Claude Code hands every user any version that differs from theirs. |

The version is `version` in `plugins/<name>/package.json` (the build writes it into both the Claude and the pi manifest, so the `claude` object carries none) or `metadata.version` in `skills/<name>/SKILL.md`. There is no flag beside it: the loader refuses `status`.

**Write the changelog as you go.** Each unit keeps a `CHANGELOG.md` in [Keep a Changelog](https://keepachangelog.com) form with flat bullets. A change someone using the unit will notice adds a line under `## [Unreleased]`, in the same commit, saying what changed for them and not what the commit did. A breaking change goes first, as `- **Breaking:** ...`. Two branches that each add a line both keep theirs (`.gitattributes` merges these files as a union).

```markdown
# Changelog

## [Unreleased]

- Opens the picker with Ctrl+O.

## [0.2.0] - 2026-11-25

- **Breaking:** `/answer` is now `/ask`.
- Wraps a long option instead of cutting it.
```

**Bump it.** `pnpm release <name> <patch|minor|major>` (or a version, `pnpm release <name> 1.0.0`) writes the new version, turns `[Unreleased]` into `## [<version>] - <date>` under a new empty one, and commits both as `release(<name>): <version>`. It refuses an unknown name, a dirty tree, a version that does not go up, and an `[Unreleased]` with no line in it. `--dry-run` prints the version and the section and writes nothing. Both edits can be made by hand too: the gate checks the result, which is that a unit's newest dated section is its version and has a line. It tags nothing and pushes nothing.

**Merge it.** On `main`, CI publishes what the bump released; see [what CI does](#what-ci-publishes). A pull request's `Release plan` job shows what merging it would publish, on the run's summary page.

`pnpm release --status` lists what is waiting on a bump: a unit with lines under `[Unreleased]`, one whose version differs from `dist`'s (it publishes on merge), and one whose content differs from what `dist` holds at the same version. For a skill that is its folder; for a plugin it is the build in `plugins/<name>/dist`, so run `pnpm turbo run build` first, and a change to a kit or a dependency that reached the plugin shows up too. The gate job prints the same list on its summary. It is a report and never a failure.

A version is published once. To undo a release, revert the change and release a new version; there is no command that republishes an old one.

## Build, publish and use the plugins with nix

Nix builds each plugin and command with the same bundler as `pnpm turbo run build` (`pkgs/plugin-apps.nix`), so `nix build .#<name>` is its `dist/`, and `nix build .#plugins` holds every released plugin, one `<name>/` folder each (an unreleased plugin builds as `.#<name>` alone). The dependencies come from one fixed-output fetch whose hash is in `pkgs/pnpm-deps.hash`. It covers the plugins and commands, the kit packages they import, the build tool and the root's own dependencies (turbo); a lockfile bump that touches only the site, the drive tool or the linters leaves it alone.

When `pnpm-lock.yaml` changes the hash, `nix run .#update-deps-hash` rewrites it, and `check:nix` fails with that advice while it is stale. On Dependabot's npm PR, [`update-deps-hash.yml`](../.github/workflows/update-deps-hash.yml) pushes the new hash to the branch and starts `ci.yml` on it, because a push made with the workflow's own token starts no workflow. A `DEPS_HASH_TOKEN` secret (a personal access token or App token) makes the push start CI itself. Dependabot opens one PR per ecosystem (nix, npm, uv) on the 1st and 15th.

### What CI publishes

The `dist` branch is what an install reads, and the record of what is released: `<name>/` per plugin (its nix build), `skills/<name>/` per skill (what git tracks in its folder, less its changelog), `skills/.claude-plugin/plugin.json` (the `skills` plugin) and `releases.json`, which names each unit's version, the commit of `main` it was built from and the day.

The bundles are written after the skills, from `dist`'s own `skills/`; see [bundles](#bundle-skills).

The repo is under GPL-3.0-or-later: one `LICENSE` at the root, and `license` in each `package.json`. A unit is installed alone from `dist`, so the publish step copies that `LICENSE` into each plugin's and skill's folder there. A folder that carries a `LICENSE` of its own keeps it and gets no copy: a skill adapted from someone else's stays under the licence it came with, and its page says so. `pnpm release --status` counts the copy as part of what a unit holds.

On every run of [`ci.yml`](../.github/workflows/ci.yml), the `plan` job ([`plan.ts`](../tools/build/plan.ts)) compares each released unit's version with the one in `releases.json`. A unit new to `dist`, or at a higher version, is published; one at the same version is left alone, whatever changed in its folder; one that `dist` holds and that is no longer released here is removed. The plan fails on a version that goes down or carries a suffix, a tag that already exists, a name that is both a plugin and a skill, and a version with no changelog section. It compares against `dist` and not against the push, so a publish that failed is planned again by the next run.

On a push to `main`, after `CI gate` passes, the `publish` job ([`publish.ts`](../tools/build/publish.ts)) builds the planned plugins (`nix build .#<name>`) and appends one commit to `dist` that changes only the planned folders. It creates the branch when it is missing, never force-pushes, and pushes the commit together with one annotated tag per unit, `<name>--v<version>`, the form `claude plugin tag` makes. A plugin and a skill share one set of names for that reason. It then makes a GitHub Release per unit from its changelog section, flagged a pre-release below `1.0.0` and never "latest". To retry a failed publish, run the workflow on `main`.

The marketplace entries are `git-subdir` sources on `dist`, so a Claude install gets a built plugin at its released version. The `skills` plugin there carries a version made from the released skills' versions: Claude Code offers an update when a skill was released, and not when a plugin was. The skills CLI reads the same branch (`npx skills add 'nickolaj-jepsen/agents#dist' --skill <name>`) and updates a skill when its folder there changes; `'nickolaj-jepsen/agents#<name>--v<version>'` pins one. Without the `#dist` the CLI reads `main`, which holds every skill as it was last edited: that command cannot be gated, so nothing here advertises it. A pi install clones `dist` and installs `./agents/<name>`.

A `dist` with no `releases.json` is from before releases were gated. The first run against it is the cutover: it replaces the whole tree with every released unit, tags each, and makes no GitHub Release.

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

The repo's own checks run in turbo: Claude Code is pinned by nixpkgs in `flake.lock`, and pi by `pnpm-lock.yaml`. CI runs the gate in `nix develop .#full`; recordings get the same Claude from `nix run .#media`. Turbo hashes `flake.lock` and `CLAUDE_BIN` so changing Claude invalidates cached checks. `nix flake check` (`check:nix`) builds every plugin, runs the packaged updates tool as a black box (`checks.agents-updates`: the CLI, the UI deployer, the refresh helper, the kernel lock and the pi package, against a fake store), and runs each Claude half through `lib.mkClaudePlugin` with nixpkgs' `claude-code`. A consumer's flake that sets `inputs.agents.inputs.nixpkgs.follows` builds with its own nixpkgs: if its `pnpm_12` fetches differently, `agents-pnpm-deps` fails with a hash mismatch, and the answer is to drop the `follows` for `agents`. Marketplace installs aren't checked against your local Claude version.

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

## Preview the published site

```bash
pnpm turbo run dev --filter=@agents/site     # serve http://localhost:4321/agents/
pnpm turbo run build --filter=@agents/site   # build the static site in apps/site/dist
pnpm turbo run build --filter=@agents/site --only  # the site alone: no plugin build, no recording
pnpm turbo run readme                        # regenerate the GitHub README after changing its inputs
```

`build` waits on every recording, which needs Claude and VS Code; `--only` runs the site's own `astro build` and nothing it depends on, so a machine with the default shell and no Claude can still render the whole site. The media it has no picture for are left out, never failed on.

Edit plugin READMEs, skill files and `docs/*.md`, not the generated pages. Developer pages take their title from the first `#` heading and their URL from the filename. `docs/_intro.md` feeds the site and the GitHub README; `docs/_install.md` feeds only the README. If the images are missing, see [recording site media](../tools/drive/README.md#site-media): the site builds without them.

The site's styles follow four rules:

- **Tokens** are in `apps/site/src/styles/tokens.css`, in three layers: the palette, the roles a colour has (`--text`, `--rule`, `--focus`), and the scales (the rhythm unit `--u` and the type steps `--fs-*`). A rule names a role or a step, never a raw colour or a raw `font-size`; a space is a multiple of `--u`.
- **A component's styles are in the component**, in its `<style>` block, which Astro scopes to the elements written in that file. What stays in `src/styles/` is what no one component owns: the base and type rules, the patterns several pages write (facts, rows, section heads, tags), anything client script creates, and Markdown output, which a scoped rule does not reach. A scoped rule that has to reach into a child component or into `set:html` content wraps that part in `:global()`.
- **A control that can work without script does.** A switch is radio buttons (`Pick.astro`), a gallery's thumbnails are too, a fold is a checkbox and an install panel is a popover; the CSS reads them with `:has()`. Script is for what CSS cannot do: the clipboard, the filter, the contents' marker, a demo that plays only on screen, a swipe, and saving a switch's choice for the next page.
- **Nothing moves after the first paint.** A page is built in the state it opens in, and script never rearranges it on arrival. A control only script can work carries `data-js`: it is drawn from the start and hidden for a visitor without script. A remembered choice is put back by the line of script `Pick.astro` writes straight after its radios, before what they choose between is drawn. The fonts are `font-display: optional` and preloaded, so text is never set twice: a visitor whose connection brings a font late reads that page in the fallback.

A plugin's and a skill's page ends in its `CHANGELOG.md`: what is under `[Unreleased]`, the two newest releases, and the older ones folded away. A unit released once has no section, only its date beside the version.

The home page shows a plugin as a tile when it has a picture and as a row when it has none. A tile shows a crop of the capture, written by hand in `apps/site/src/lib/posters.ts` in the capture's own pixels; the build warns about a picture without one, and a rerecorded demo wants its crop looked at again. A plugin whose surface is as wide as the terminal (a border, a status line) gets a still from a narrow terminal for its tile, since a crop of the wide one shows half of it. A plugin with a `media` task is also a dependency in `apps/site/package.json`: that is what makes the site's build, and so the Pages workflow, record it.

Astro reads the repo itself: the content loaders in `apps/site/src/loaders/` build collections from the plugin READMEs, skills, docs, marketplace, the kits and whatever media is under `apps/site/media/`, and `astro dev` reloads them when a source file changes. They warn about media that is missing and never fail on it. Pages read the collections and import only types from `lib/` (oxlint enforces it; only `src/content.config.ts` and `src/loaders/` import code from there). The committed generated files (`README.md`, `packages/ui/catalog/COMPONENTS.md` and the kit index in `AGENTS.md`) are written by `pnpm turbo run build`, which the freshness specs name. The Pages workflow deploys from `main`; set the repository's Pages source to **GitHub Actions**.
