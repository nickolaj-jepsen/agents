# Authoring

Change or add a plugin, a skill or a bundle, and the rules their text and imports follow. For setup, see [the development guide](development.md); for what a release publishes, [releases](releases.md).

## Change or add a plugin

Each directory under `plugins/` is a Claude Code mod, a pi package, an Antigravity plugin, or a combination of those. To add one, copy a small plugin such as `plugins/docfix`, rename it, then:

```bash
pnpm install                                  # link the new package and update pnpm-lock.yaml
pnpm turbo run products                       # list it in products.json, where nix finds it
pnpm turbo run build --filter=<package>       # bundle it into plugins/<name>/dist/
pnpm turbo run types --filter=<package>       # a Claude half: write the mod API types the editor and tsc read
pnpm drive live <name> <scenario> --watch     # look at it in a real session
```

`dist/` is gitignored and holds what Claude Code and pi load ([`tools/build/build.ts`](../tools/build/build.ts) says what goes where). The tests and the screen scenarios run on it.

`products.json` at the root is the discovery index, the one list of which units exist: each plugin's folder, its halves (`claude`, `pi`, `agy`), `subagents` and `private`, each skill's folder under `skills/`, each bundle's folder and each Roam plugin's. A unit's version, description, changelog and a bundle's members stay in its own files. Nix (`lib.plugins`, `lib.skills`, `packages`) and the build tool (the release plan, the README and the site) read it, so a unit missing from it is on none of them. Run `pnpm turbo run products` after adding, removing or renaming a plugin, skill or bundle, or after changing `claude`, `pi`, `agy`, `agentTools.subagents` or `private` in a `package.json`; it writes `products.json` and `.claude-plugin/marketplace.json`, and you commit both (stage them before a nix command). The build tool's specs, part of `pnpm gate`, fail when either is stale and name each fact that differs; `node tools/build/products.ts --check` and `node tools/build/marketplace.ts --check` are the same checks alone. A tool that reads a stale index for a folder that is gone stops with the same advice.

| Location                                    | What goes there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                              | The pi manifest (`pi`), the Claude manifest (`claude`: the build writes `.claude-plugin/plugin.json` and `hooks/hooks.json` from it) and the dependencies. `version` is the plugin's one version: the build copies it into both manifests, so the `claude` object carries none.                                                                                                                                                                                                                                 |
| `src/claude.ts`, `src/claude.tsx`           | The mod: the file with the `on(...)` calls. The build bundles it with the kit and `src/lib` into `dist/register.js`. Its other files are in `src/claude/`, with the state contract `types.d.ts` that `claude.types` names (see below).                                                                                                                                                                                                                                                                          |
| `src/claude.test.ts`, `src/claude.test.tsx` | The mod's tests, for `claude plugin test`; bundled into `dist/claude.test.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `src/lib/`                                  | Shared logic with no Node or DOM APIs: oxlint bans `node:` imports and Node globals here and in the mod. Put Vitest specs next to it. It may import the kit packages, the pure shared libraries (`@agents/launch`, `@agents/status`, `@agents/notes`, `@agents/docfix`, `@agents/herdr`, `@agents/agy/{mcp-core,hooks-core,conversation}.ts`), and the host contract `@agents/host/contract.ts` (a half hands it the host), and no other package — `@agents/actions` is a pi half's to call.                    |
| `src/pi.ts`, `src/pi/`                      | The pi extension entry, which `pi.extensions` names, and its files. Set `"agentTools": { "subagents": true }` in `package.json` to say it is fit for subagents: `products.json` and `lib.plugins` carry the fact, and nothing here acts on it. pi-agents loads it in them only when the pi config lists it in `piAgents.twinExtensions`. A `src/pi/<name>.program.ts` (or `.mjs`) is a script the extension starts with node: the build bundles it alone to `dist/pi/<name>.program.mjs`, beside the extension. |
| `src/e2e/`                                  | The scenarios (`claude.scenarios.ts`, `pi.scenarios.ts`, `vscode.scenarios.ts`, `site.scenarios.ts`), fixtures and `__snapshots__`. See [writing a scenario](../tools/drive/README.md#write-a-scenario).                                                                                                                                                                                                                                                                                                        |
| `tsconfig.json`, `tsconfig.claude.json`     | `tsconfig.json` extends `tsconfig.base.node.json`, or `tsconfig.base.plugin.json` in a plugin with a Claude half, which leaves that half out. `tsconfig.claude.json` covers that half and extends the `.claude-types/` snapshot from `drive types`.                                                                                                                                                                                                                                                             |
| `turbo.json`                                | The commands of the tasks the package takes part in: `build`, `test`, `test:claude`, `e2e`, `e2e:update`, `types`, `check-types`, `media`, `media:vscode`. Copy them from an existing app: no command names the package, which the driver names from the folder.                                                                                                                                                                                                                                                |
| `README.md`                                 | The public plugin page; see [its shape](#write-the-plugins-readme). Include `order` frontmatter. The plugin's one line is not here: it is `description` in `package.json`; see [one-liners](#one-liners). `requires` lists prerequisites when there are any, each a phrase that reads after "Needs" beside the install command (the lowest Claude Code is added for you). How finished it is comes from the `version`, not from here.                                                                           |
| `CHANGELOG.md`                              | What changed for the plugin's users, per version: lines under `## [Unreleased]` as changes land, dated by a release. A new plugin starts one with `## [Unreleased]` over its first version. See [releases](releases.md#release-a-plugin-or-skill).                                                                                                                                                                                                                                                              |

A released plugin with a Claude half is listed in [the marketplace](../.claude-plugin/marketplace.json) as a `git-subdir` source on the `dist` branch; `pnpm turbo run products` writes that entry too, so there is nothing to add by hand. Beside the plugins it has an entry `skills`, the `skills/` folder of the same branch, which lists no skill by name, and one for each bundle. The build tool's specs, part of `pnpm gate`, fail when the file is stale, a released plugin missing or an unreleased one listed included (`node tools/build/marketplace.ts --check` is that check alone).

To keep a plugin unreleased, set `"private": true` in its `package.json`. It is then on no list: no site page, no home-page row, no root README count, no marketplace entry and nothing on `dist`. It still builds and runs, as `packages.<name>`, `nix flake check` and `pnpm drive live <name> <scenario>`. Removing the key releases it with the next push to `main`, and setting it on a released plugin removes that plugin from `dist`.

`"npm": true` says the plugin's pi half is on npm, where the site then installs it from and CI publishes its releases. `pnpm npm-first` sets it once [the first version](releases.md#the-first-version) is there. `false` says that it waits for [something else](releases.md#what-is-ready) and keeps `npm-first` from publishing it.

- The state contract, `src/claude/types.d.ts`, ships as `dist/types.d.ts`, which `claude plugin validate --strict` wants self-contained: types only, each top-level one exported, no import and no `declare` but `declare module "claude-code"`. A contract that restates a lib type can import it instead (`import type { Suggestion } from "../../../../packages/runtime/docfix/src/docfix.ts"`), as docfix's does. `tsc` reads the import in source, and the build writes the imported types, and what they reach, into `dist/types.d.ts` ahead of the file less its imports ([`tools/build/contract.ts`](../tools/build/contract.ts)). A type that reaches the contract is a plain alias: `type Kind = "wrong" | "missing" | "stale"`, with the constant `satisfies readonly Kind[]`, not `(typeof KINDS)[number]`, which carries the constant along. The build fails, naming each line, on anything validate would refuse.
- A `claude.hooks` object in `package.json` is written to `hooks/hooks.json` beside the module; the manifest's own `hooks` field is for settings-style hooks, not modules. The mod engine accepts no symlinks.
- Declare dependencies in `package.json`. `"catalog:"` takes the versions `pnpm-workspace.yaml` states once: `typescript`, `@types/node`, `vitest` for specs. `tsdown` is resolved from `@agents/build`. Claude halves use the flake-provided binary, not an npm dependency. The kit packages an app imports (`@agents/kit-card`, ...), `@agents/build` and `@agents/testkit` (what its scenarios import; see [the driver's guide](../tools/drive/README.md)) are `workspace:*` devDependencies. Every plugin with a Claude half lists `@agents/kit-core`, even one that draws nothing: the build bundles its `lines.client.tsx` into each mod, and nix copies only the workspace packages a `package.json` reaches, so without it `pnpm gate` passes and `pnpm gate:nix` fails with `UNRESOLVED_ENTRY`. No package depends on `@agents/drive`: the tasks that run it name it. The kits are bundled, so a kit change rebuilds and retests the apps that use it.
- A top-level function that takes `$` (`open($)`) collides with any `let open = ...` in the bundle, the kit's included: the engine's check that a function handed `$` is not assigned to elsewhere does not understand scopes, and a bundle is one scope. `claude plugin validate` fails the `test:claude` task on it. Name such a function for what it does (`openForm`).
- To run a plugin's specs, add a `vitest.config.ts` that includes `src/lib/**/*.spec.ts` and give `test` its command in `turbo.json`, `["./node_modules/.bin/vitest", "run"]`, as the other plugins do. Name the tool by path: turbo's `PATH` holds only the root's `node_modules/.bin`, which has turbo alone.
- In pi, import the [shared UI kit](../packages/ui/README.md) as packages (`@agents/kit-core/paint/pi.ts`); the build bundles them into the extension. List the packages pi ships as `peerDependencies` with `"*"` and as catalog `devDependencies` for the type-check and specs, never as `dependencies`: pi supplies them (and TypeBox) at runtime, and the build leaves them out. Import `Type` from `typebox`, not from pi-ai. Read settings inside an event or tool, not the extension factory.
- Try new slash commands in a real session. Claude can refuse a name that conflicts with a built-in or skill even when validation and tests pass. See the [Claude guide](../skills/agent-plugin-dev/references/claude.md) if a wrapper prevents `claude plugin test` from running.

### Import boundaries

`pnpm turbo run lint` holds these with `no-restricted-imports` in `oxlint.config.ts`, by package name and by relative path; `tools/lint/boundaries.spec.ts` (the lint package's `test` task, in `pnpm gate`) runs the real linter on rejecting and accepting fixtures for each rule, at paths the rule's `files` glob matches, and fails a glob that matches no tracked file.

- **Shipped code takes no test tooling.** What a plugin, an app, the kit or the runtime bundles (`src/**` outside specs, `*.test.*`, `e2e/`, `test/` and `*.scenarios.ts`) does not import `@agents/testkit`, `@agents/drive`, `tools/drive` or a test helper. Test files (`*.spec.*`, `*.test.*`, `*.scenarios.*`, and `e2e/` and `test/` folders in a plugin or app) import the testkit and the driver, and keep the bans of the host half they sit in: a pi spec still takes no pi-tui drawing helpers, and a mod's spec no `node:` module or pi-tui. The site's loaders (`apps/site/src/loaders`, `content.config.ts`) read the model's code, so only the pages' types-only rule is lifted for them.
- **Portable code takes no host API.** A lib (`plugins/*/src/lib`, `apps/*/src/lib`) and the runtime packages import no `node:` module, no Node or DOM global and no pi or Claude half; a mod imports no `node:` module or pi-tui; pi-tui's drawing helpers and `theme.fg` stay out of every host entry.
- **A host adapter is its half's.** `@agents/host` holds one contract for a harness's processes, files, environment and platform (`contract.ts`, which a lib and the runtime packages may import) and its adapters: `node.ts` and `pi.ts` (the one-shot model call) are imported only from a pi half, `engine.ts` (over Claude Code's `$`) only from a mod, and the contract and the engine adapter import none of the others by `./`, so Node reaches no lib or mod through them. The package's own `node.ts` and `pi.ts`, and `packages/runtime/agy/src/stdio.ts` for the Antigravity halves, are the only runtime sources that take `node:` modules and Node globals.
- **One plugin takes no other's source.** A plugin or app, test files and loaders included, does not import `@nickolaj-jepsen/*`, `@agents/updates` or `@agents/site` (bare or by a path inside it) or `../../other/src/…`; shared code goes through a shared package (`@agents/kit-*`, or a library under `packages/runtime`).
- **The testkit imports no driver.** `packages/testkit/src` does not import `@agents/drive` or `tools/drive`: the testkit is the author API, and the driver consumes it.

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

## Publish a skill

Put the instructions in `skills/<name>/SKILL.md`, with `name: <name>` in its frontmatter, and start a `CHANGELOG.md` beside it; run `pnpm turbo run products` to list it in [the discovery index](#change-or-add-a-plugin). Set `metadata.version` (three numbers; see [releases](releases.md#release-a-plugin-or-skill) for what the number says), `metadata.summary`, `metadata.uses` when it reads or loads other skills (see [bundles](#bundle-skills)) and pick a `metadata.category` from [the content loader](../tools/build/content.ts). The site uses `argument-hint` for invocation help and takes the "Needs" list from bullets under `## Requirements` if present.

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

A bundle has no version of its own. Its version is made from the versions of the skills it installs, so CI writes it again on `dist` when one of them is released or its set changes, and at no other time; it gets no tag and no GitHub Release. On `dist` it is `bundles/<name>/`: copies of its skills as `dist` holds them, a Claude plugin manifest and a pi package manifest. Run `pnpm turbo run products` after adding or renaming one: it lists the folder in [the discovery index](#change-or-add-a-plugin) and the bundle in [the marketplace](../.claude-plugin/marketplace.json) as a `git-subdir` source on `bundles/<name>`, and the gate fails until both are committed. It installs with `claude plugin install <name> --marketplace nickolaj-jepsen/agents`, or for pi and other agents with `npx skills add 'nickolaj-jepsen/agents/bundles/<name>#dist'`. The pi manifest is for the people who installed one from a clone of `dist`: a pull still updates it.

The `skills` plugin is the bundle of every skill, and stays `dist`'s `skills/` folder. Claude Code names a plugin's skills after the plugin, so installing `skills` and a bundle gives the bundle's skills twice.
