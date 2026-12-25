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

The repo is under GPL-3.0-or-later: one `LICENSE` at the root, and `license` in each `package.json`. A unit is installed alone from `dist`, so the publish step copies that `LICENSE` into each plugin's and skill's folder there. A folder that carries a `LICENSE` of its own keeps it and gets no copy: a skill adapted from someone else's stays under the licence it came with, and its page says so. `pnpm release --status` counts the copy as part of what a unit holds.

On every run of [`ci.yml`](../.github/workflows/ci.yml), the `plan` job ([`plan.ts`](../tools/build/plan.ts)) compares each released unit's version with the one in `releases.json`. A unit new to `dist`, or at a higher version, is published; one at the same version is left alone, whatever changed in its folder; one that `dist` holds and that is no longer released here is removed. The plan fails on a version that goes down or carries a suffix, a tag that already exists, a name that is both a plugin and a skill, and a version with no changelog section. It compares against `dist` and not against the push, so a publish that failed is planned again by the next run.

On a push to `main`, after `CI gate` passes, the `publish` job ([`publish.ts`](../tools/build/publish.ts)) builds the planned plugins (`nix build .#<name>`) and appends one commit to `dist` that changes only the planned folders. It creates the branch when it is missing, never force-pushes, and pushes the commit together with one annotated tag per unit, `<name>--v<version>`, the form `claude plugin tag` makes. A plugin and a skill share one set of names for that reason. It then makes a GitHub Release per unit from its changelog section, flagged a pre-release below `1.0.0` and never "latest". To retry a failed publish, run the workflow on `main`.

The marketplace entries are `git-subdir` sources on `dist`, so a Claude install gets a built plugin at its released version. The `skills` plugin there carries a version made from the released skills' versions: Claude Code offers an update when a skill was released, and not when a plugin was. The skills CLI reads the same branch (`npx skills add 'nickolaj-jepsen/agents#dist' --skill <name>`) and updates a skill when its folder there changes; `'nickolaj-jepsen/agents#<name>--v<version>'` pins one. Without the `#dist` the CLI reads `main`, which holds every skill as it was last edited: that command cannot be gated, so nothing here advertises it. A pi install clones `dist` into `~/.nickolaj-agents`, or pulls it there, and installs `<name>` from that folder. pi runs the package in place, so a pull updates every plugin installed from it.

A `dist` with no `releases.json` is from before releases were gated. The first run against it is the cutover: it replaces the whole tree with every released unit, tags each, and makes no GitHub Release.
