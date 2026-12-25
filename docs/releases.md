# Releases

How a plugin, a skill or a Pi Roam plugin is released, how its changelog is kept, and what CI publishes to the `dist` branch.

## Release a plugin or skill

A release is a version bump merged to `main`. Nothing else publishes: a change with no bump waits on `main`, and the people who installed the unit keep what they have.

| Version        | What it says                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| `0.0.x`        | Unfinished: listed last, under the notice that it is not ready for anyone else. Still installable.    |
| `0.1.0` and up | A pre-release: usable, and free to change. The site shows a `pre-release` tag beside the version.     |
| `1.0.0` and up | A release.                                                                                            |
| `1.3.0-rc.1`   | Refused. There is one channel, and Claude Code hands every user any version that differs from theirs. |

The version is `version` in `plugins/<name>/package.json` (the build writes it into both the Claude and the pi manifest, so the `claude` object carries none), `metadata.version` in `skills/<name>/SKILL.md`, or `version` in `roam/<name>/plugin.json`, whose unit is named `roam-<name>`. There is no flag beside it: the loader refuses `status`.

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

`pnpm release --status` lists what is waiting on a bump: a unit with lines under `[Unreleased]`, one whose version differs from `dist`'s (it publishes on merge), and one whose content differs from what `dist` holds at the same version. For a skill that is its folder; for a plugin it is the build in `plugins/<name>/dist`, so run `pnpm turbo run build` first, and a change to a kit or a dependency that reached the plugin shows up too. The plugin's README and changelog are read from its folder, not from the build: a build is keyed on neither, so its copies can be older. CI's `What is waiting on a version bump` job prints the same list on the run's summary page. It is a report and never a failure.

A version is published once. To undo a release, revert the change and release a new version; there is no command that republishes an old one.

## What CI publishes

The `dist` branch is what an install reads, and the record of what is released: `<name>/` per plugin (its nix build), `skills/<name>/` per skill (what git tracks in its folder, less its changelog), `roam/<name>/` per [Roam plugin](roam.md#release-it) (its source, less its tests) with a `package.json` at the root that makes the branch their repository, `skills/.claude-plugin/plugin.json` (the `skills` plugin) and `releases.json`, which names each unit's version, the commit of `main` it was built from and the day.

The bundles are written after the skills, from `dist`'s own `skills/`; see [bundles](authoring.md#bundle-skills).

A pi half can be [on npm](#publish-a-pi-half-to-npm) too, as a copy of what `dist` holds.

The repo is under GPL-3.0-or-later: one `LICENSE` at the root, and `license` in each `package.json`. A unit is installed alone from `dist`, so the publish step copies that `LICENSE` into each plugin's and skill's folder there. A folder that carries a `LICENSE` of its own keeps it and gets no copy: a skill adapted from someone else's stays under the licence it came with, and its page says so. `pnpm release --status` counts the copy as part of what a unit holds.

On every run of [`ci.yml`](../.github/workflows/ci.yml), the `plan` job ([`plan.ts`](../tools/build/plan.ts)) compares each released unit's version with the one in `releases.json`. A unit new to `dist`, or at a higher version, is published; one at the same version is left alone, whatever changed in its folder; one that `dist` holds and that is no longer released here is removed. The plan fails on a version that goes down or carries a suffix, a tag that already exists, a name that is both a plugin and a skill, and a version with no changelog section. It compares against `dist` and not against the push, so a publish that failed is planned again by the next run.

On a push to `main`, after `CI gate` passes, the `publish` job ([`publish.ts`](../tools/build/publish.ts)) builds the planned plugins (`nix build .#<name>`) and appends one commit to `dist` that changes only the planned folders. It creates the branch when it is missing, never force-pushes, and pushes the commit together with one annotated tag per unit, `<name>--v<version>`, the form `claude plugin tag` makes. A plugin and a skill share one set of names for that reason. It then makes a GitHub Release per unit from its changelog section, flagged a pre-release below `1.0.0` and never "latest". To retry a failed publish, run the workflow on `main`.

The marketplace entries are `git-subdir` sources on `dist`, so a Claude install gets a built plugin at its released version. The `skills` plugin there carries a version made from the released skills' versions: Claude Code offers an update when a skill was released, and not when a plugin was. The skills CLI reads the same branch (`npx skills add 'nickolaj-jepsen/agents#dist' --skill <name>`) and updates a skill when its folder there changes; `'nickolaj-jepsen/agents#<name>--v<version>'` pins one. Without the `#dist` the CLI reads `main`, which holds every skill as it was last edited: that command cannot be gated, so nothing here advertises it. A pi install clones `dist` into `~/.nickolaj-agents`, or pulls it there, and installs `<name>` from that folder. pi runs the package in place, so a pull updates every plugin installed from it. A plugin that is on npm is installed from there instead.

A `dist` with no `releases.json` is from before releases were gated. The first run against it is the cutover: it replaces the whole tree with every released unit, tags each, and makes no GitHub Release.

## Publish a pi half to npm

pi cannot install one folder of a git repository, so a pi half is easiest to install from npm. It is there as `@fireproofed/pi-<name>`; Claude Code, Antigravity and the skills CLI keep installing from `dist`.

### Names

The `@fireproofed` org holds more than this repo, and npm renames neither a package nor an org, so every name says first what it is for:

| What it is                             | Name                          | Example                       |
| -------------------------------------- | ----------------------------- | ----------------------------- |
| An extension of somebody else's tool   | `@fireproofed/<tool>-<thing>` | `@fireproofed/pi-bg`          |
| A product of its own, or a part of one | `@fireproofed/<product>`      | `@fireproofed/<product>-core` |

- No bare general word: `@fireproofed/notes` would be taken from every later project.
- `pi-` is the one tool prefix in use; `roam-` and `claude-` are kept for Roam plugins and Claude Code mods. A new prefix is a decision, not a side effect.
- The rest of the name is the plugin's folder, always (`npmName` in [`content.ts`](../tools/build/content.ts)). When that reads wrong behind `pi-`, rename the plugin before its first publish.
- Don't publish a placeholder to hold a name. Nobody outside the org can take one, and npm's policy forbids it.

The workspace names (`@nickolaj-jepsen/<name>`, `@agents/*`) are not npm names. Everything but a pi half stays unpublished, and a plugin's `prepublishOnly` script refuses its source folder.

### What is ready

A plugin at `0.1.0` or higher, when somebody else can install everything its README's `requires` names. `worktree` waits on a public `wt`, and `herdr-bridge` on Herdr's UI mods.

The version on `dist` must also declare the packages it imports. The build has checked that only since npm was added, so a plugin last released before then may have to be released again first: `pnpm npm-package <name>` says so.

### Once, before the first `npm trust`

npm trusts the repository, the workflow file and an environment, and checks no branch. So the `npm` environment is what stops a workflow edited on another branch from publishing. Make it before anything uses it, because GitHub makes a missing one by itself, open to every branch:

```bash
gh api -X PUT repos/nickolaj-jepsen/agents/environments/npm \
  -F 'deployment_branch_policy[protected_branches]=false' \
  -F 'deployment_branch_policy[custom_branch_policies]=true'
gh api -X POST repos/nickolaj-jepsen/agents/environments/npm/deployment-branch-policies -f name=main
```

### The first version

npm lets CI publish only to a package that exists, so a person publishes the first version, from what `dist` holds:

```bash
npm login
pnpm npm-package <name>       # writes the released package and prints the next command
npm publish <the folder>      # asks for your second factor
```

Then set `"npm": true` in the plugin's `package.json` and push it: the site shows the npm install, and CI takes over the versions after this one. Tell the people who have the plugin from the `dist` clone, in its changelog, to run `pi remove ~/.nickolaj-agents/<name>` first. pi tells packages apart by where they came from, so it would load both.

To try a package before a release, `pnpm npm-package <name> --build plugins/<name>/dist` makes it from a build. Don't publish that one.

### Every version after it

A release publishes to npm by itself: after `dist` has it, `npm-stage` in [`ci.yml`](../.github/workflows/ci.yml) makes the packages npm lacks from what `dist` holds ([`npm.ts`](../tools/build/npm.ts)), and `npm` publishes them, with provenance. No token is stored: npm trusts the workflow. Say so once per package, **just before you merge its second release**, because npm drops a trust that has published nothing within two days:

```bash
npm login
npm trust github @fireproofed/pi-<name> --repo nickolaj-jepsen/agents --file ci.yml --env npm --allow-publish
```

After that release, set the package's publishing access on npmjs.com to "Require two-factor authentication and disallow tokens".

When `Make the npm packages` or `Publish to npm` fails, fix what it names and rerun it, or run the workflow on `main`: it asks npm what is missing each time. A plugin that fails holds back none of the others.

### Rename one

To npm it is a new package. Take `"npm": true` out with the rename, publish the first version under the new name by hand, and deprecate the old name. Redirect the old page in [`astro.config.mjs`](../apps/site/astro.config.mjs): the READMEs already on npm link to it.

### Retire one

Removing a plugin from the repo takes it off `dist` and leaves its npm package installable. Run `npm deprecate @fireproofed/pi-<name> "<what to use instead>"` as well. A published version is never replaced: release a new one.
