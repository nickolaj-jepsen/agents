# Releases

How a plugin, a skill or a Pi Roam plugin is released, how its changelog is kept, and what CI publishes to the `dist` branch.

## Do a release

For the owner, or an agent the owner asked for a release. An agent does every step but the one marked **owner**, where npm asks for a second factor.

1. **See what waits.** `git fetch`, `pnpm turbo run build --filter='./plugins/*'`, then `pnpm release --status`. It names each unit with unreleased lines, and each whose content differs from what is published. Release the units the owner named and no others; if they named none, show them the list and ask.
2. **Check the changelog.** Every change a user will notice since the last release has [its line](#release-a-plugin-or-skill) under `## [Unreleased]`. The tags are on `dist`, so take the commit of `main` a unit was last released from out of `releases.json`; for a plugin, look at `packages` too, because a kit change reaches it without touching its folder:

   ```bash
   last=$(git show origin/dist:releases.json | jq -r '."<name>".source')
   git log --oneline "$last".. -- plugins/<name> packages    # a skill: skills/<name>
   ```

3. **Bump each unit.** `pnpm release <name> <level>`: `patch` for a fix, `minor` for something new or, below `1.0.0`, breaking. Taking a unit from `0.0.x` to `0.1.0` says it is finished, which is for the owner to say.
4. **Owner: let CI publish it to npm**, only when `pnpm release` printed that npm waits for it. An agent hands over the commands it printed and waits; the push has to follow within two days.
5. **Push.** Run [`pnpm gate`](testing.md#tasks), get the release commits onto `main` and push it.
6. **See it arrive.** The release is done when all of these hold for each unit:
   - In the `CI` run of that push, `Publish releases` succeeded, and `gh release view <name>--v<version>` finds the release.
   - For a plugin with `"npm": true`, `npm view @fireproofed/pi-<name> version` prints the new version. npm can take five minutes to serve it after CI is done. `Publish to npm` tries every plugin that is behind, so when it is red, read which one it names.

To put a plugin on npm for the first time, see [its first version](#the-first-version).

## Release a plugin or skill

A release is a version bump merged to `main`. Nothing else publishes: a change with no bump waits on `main`, and the people who installed the unit keep what they have.

| Version        | What it says                                                                                          |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| `0.0.x`        | Unfinished: listed last, under the notice that it is not ready for anyone else. Still installable.    |
| `0.1.0` and up | A pre-release: usable, and free to change. The site shows a `pre-release` tag beside the version.     |
| `1.0.0` and up | A release.                                                                                            |
| `1.3.0-rc.1`   | Refused. There is one channel, and Claude Code hands every user any version that differs from theirs. |

The version is `version` in `plugins/<name>/package.json` (the build writes it into both the Claude and the pi manifest, so the `claude` object carries none), `metadata.version` in `skills/<name>/SKILL.md`, or `version` in `roam/<name>/plugin.json`, whose unit is named `roam-<name>`. There is no flag beside it: the loader refuses `status`.

**Write the changelog as you go.** Each unit keeps a `CHANGELOG.md` in [Keep a Changelog](https://keepachangelog.com) form with flat bullets. A change someone using the unit will notice adds a line under `## [Unreleased]`, in the same commit, saying what changed for them and not what the commit did. A breaking change goes first, as `- **Breaking:** ...`. In a plugin with more than one half, a line about one of them starts with its host, `Claude Code: `, `pi: ` or `Antigravity: `: every host gets the whole file. Two branches that each add a line both keep theirs (`.gitattributes` merges these files as a union).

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

The marketplace entries are `git-subdir` sources on `dist`, so a Claude install gets a built plugin at its released version. The `skills` plugin there carries a version made from the released skills' versions: Claude Code offers an update when a skill was released, and not when a plugin was. The skills CLI reads the same branch (`npx skills add 'nickolaj-jepsen/agents#dist@<name>'`) and updates a skill when its folder there changes; `'nickolaj-jepsen/agents#<name>--v<version>@<name>'` pins one. Without the `#dist` the CLI reads `main`, which holds every skill as it was last edited: that command cannot be gated, so nothing here advertises it. Antigravity installs `<name>/agy` by its URL on `dist` and keeps a copy, which running the command again replaces. A pi install clones `dist` into `~/.nickolaj-agents`, or pulls it there, and installs `<name>` from that folder. pi runs the package in place, so a pull updates every plugin installed from it. A plugin that is on npm is installed from there instead.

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

A plugin at `0.1.0` or higher, when somebody else can install everything its README's `requires` names. One that is not there yet for that second reason has `"npm": false` in its `package.json`, and `pnpm npm-first` refuses it: `worktree` waits on a public `wt`, and `herdr-bridge` on Herdr's UI mods. Take the key out when the wait is over.

The version on `dist` must also declare the packages it imports. The build has checked that only since npm was added, so a plugin last released before then has to be released again first: `pnpm npm-first <name> --dry-run` says so.

### Once, before the first `npm trust`

npm trusts the repository, the workflow file and an environment, and checks no branch. So the `npm` environment is what stops a workflow edited on another branch from publishing. Make it before anything uses it, because GitHub makes a missing one by itself, open to every branch:

```bash
gh api -X PUT repos/nickolaj-jepsen/agents/environments/npm \
  -F 'deployment_branch_policy[protected_branches]=false' \
  -F 'deployment_branch_policy[custom_branch_policies]=true'
gh api -X POST repos/nickolaj-jepsen/agents/environments/npm/deployment-branch-policies -f name=main
```

### The first version

npm lets CI publish only to a package that exists, so the owner publishes the first version of each, as many at once as are ready.

1. **Check them.** `pnpm npm-first <name...> --dry-run` says what it would publish, or why it cannot. A plugin that needs a release for it gets [one](#do-a-release) first, a `patch` when nothing else changed, with this line in its changelog (`pi: on npm` when the plugin has other halves). Wait until CI has it on `dist`: the package is made from there.

   ```markdown
   - On npm: `pi install npm:@fireproofed/pi-<name>`. If you installed it from `~/.nickolaj-agents` before, run `pi remove ~/.nickolaj-agents/<name>` first, or pi loads both.
   ```

2. **Owner: publish them**, in a terminal. npm's page can skip the second factor for the next five minutes, which covers the whole list.

   ```bash
   npm login
   pnpm npm-first <name...>
   ```

   [`npm-owner.ts`](../tools/build/npm-owner.ts) publishes what npm lacks, has npm refuse every token for them, waits until npm serves them, and marks each plugin: `"npm": true` in its `package.json`, and the line above under `## [Unreleased]` where no release has said it yet. If it stops halfway, run the same command again.

3. **Commit the marks and push them.** The site then shows the npm install, and CI publishes the versions after this one. A mark that is pushed before npm has the package fails `Make the npm packages`.

`pnpm npm-package <name>` writes a package without publishing it, to look at. With `--build plugins/<name>/dist` it is made from a build, to try before a release.

### Every version after it

A release publishes to npm by itself: after `dist` has it, `npm-stage` in [`ci.yml`](../.github/workflows/ci.yml) makes the packages npm lacks from what `dist` holds ([`npm.ts`](../tools/build/npm.ts)), and `npm` publishes them, with provenance. No token is stored: npm trusts the workflow.

The owner sets that trust once per package, **just before the push of its second release**, because npm drops one that has published nothing within two days. `pnpm release` says when a unit needs it:

```bash
npm login
pnpm npm-trust <name...>    # without names, every release in this checkout that waits for it
```

When `Make the npm packages` or `Publish to npm` fails, fix what it names and rerun it, or run the workflow on `main`: it asks npm what is missing each time. A plugin that fails holds back none of the others.

### What the package holds

The pi half, the licence, and `dist`'s README and changelog. A README section whose heading is another host and nothing else (`In Claude Code`, `Claude Desktop and VS Code`, `In Antigravity`) is left out, so put what only that host does under such a heading. A README changes on npm with the next release, as it does on `dist`.

### Rename one

To npm it is a new package. Take `"npm": true` out with the rename, publish [the first version](#the-first-version) under the new name, and deprecate the old name. Redirect the old page in [`astro.config.mjs`](../apps/site/astro.config.mjs): the READMEs already on npm link to it.

### Retire one

Removing a plugin from the repo takes it off `dist` and leaves its npm package installable. Run `npm deprecate @fireproofed/pi-<name> "<what to use instead>"` as well. A published version is never replaced: release a new one.
