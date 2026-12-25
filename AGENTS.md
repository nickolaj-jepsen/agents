# Agent notes

Plugins for Claude Code and pi, and installable skills, distributed as a flake. Start with the [developer guide](docs/development.md) for setup and the index of the guides by task: [workspace map](docs/workspace.md), [authoring](docs/authoring.md), [testing and CI](docs/testing.md), [releases](docs/releases.md) and [Nix](docs/nix.md). Home-manager loads this flake; that configuration lives outside this repo.

- Run `pnpm gate` for the same gate CI runs, or `pnpm gate:all` to run the Nix checks and the Pages half afterward too. Run `pnpm hooks` once per checkout: each commit then runs the fast half of the gate (format, lint, shellcheck, ruff, pytest) in well under a minute. `pnpm gate:pages` is what `pages.yml` runs and nothing checks before a push. See [the task guide](docs/testing.md#tasks).
- Drive real agents with `pnpm drive <verb>` (`pnpm drive --help`, [the driver's guide](tools/drive/README.md)), not through turbo: `live` and `goto` with `terminal` (a claude or pi session, through the tui-test CLI), drive's own verbs (VS Code) and `stop`, `test` for snapshots, `record` for site media (in `nix run .#media`).
- When the owner wants to see or test a plugin themselves, give them a visible session they can drive with their own keyboard and mouse. Use `pnpm drive live <package> <scenario> --harness vscode` for VS Code. A watched `live` session stays yours: `--watch` replays on each save and `--watch --in-place` hot-reloads in Claude, pi or VS Code. A parked `goto` session is not watched; `reload` replaces it after an edit.
- Don't edit the root README directly. Run `pnpm turbo run readme` after editing a plugin README, skill frontmatter, `docs/_intro.md` or `docs/_install.md`. It fails if any `plugins/<name>` plugin lacks a `README.md`.
- Stage new files before running nix commands; otherwise Nix won't see them. `nix fmt` formats the nix files, which `fmt` leaves alone, and `pnpm gate:nix` checks them; `pnpm gate` doesn't run it.
- A mod and a pi extension are bundled from `plugins/<name>/src` into the gitignored `plugins/<name>/dist` by `pnpm turbo run build`, and the kit is imported as the packages `@agents/kit-*`: there are no copies to sync. See [the kit guide](packages/ui/README.md). `pnpm turbo run catalog:docs` rewrites the kit index below.
- One version per plugin and per skill: `version` in `plugins/<name>/package.json` (the build writes it into both the Claude and the pi manifest, so the `claude` object carries none) and `metadata.version` in `skills/<name>/SKILL.md`. The version alone says how finished the unit is: `0.0.x` is unfinished (the notice, listed last), below `1.0.0` a pre-release, `1.0.0` and up a release. There is no `status` flag, and no suffixed version.
- One line per plugin, skill and bundle says what it is: `description` in `plugins/<name>/package.json` (the build writes it into both manifests, so the `claude` object carries none and the README no `tagline`), `metadata.summary` in a `SKILL.md`, `tagline` in a bundle's README. A verb phrase with the unit as its subject, one capitalised sentence of at most 100 characters; see [one-liners](docs/authoring.md#one-liners).
- A release is a version bump merged to `main`: CI publishes to the `dist` branch only the units whose version differs from the one `dist` holds, tags each `<name>--v<version>` and makes its GitHub Release. Don't bump a version unless the owner asks for a release. When they do, follow [the release steps](docs/releases.md#do-a-release) to the end: a release is done when it can be installed, not when it is pushed.
- A pi half with `"npm": true` is on npm too, as `@fireproofed/pi-<name>`, and CI publishes its releases. The two steps that need the owner's second factor, `pnpm npm-first` and `pnpm npm-trust`, are theirs to run: check them with `--dry-run`, then hand over the command.
- When a change to a plugin or skill is one its users will notice, add a line under `## [Unreleased]` in that unit's `CHANGELOG.md`, in the same commit: what changed for them, not what the commit did, with a breaking change first as `- **Breaking:** ...`. Leave the dated sections alone. A change no user sees (a refactor, a test, a scenario) adds no line.
- A bundle is `bundles/<name>/README.md`: a set of skills, by name or by category, installed together, with its version made from theirs. A skill that reads or loads another names it in `metadata.uses`, so a bundle installs it too; the gate fails a `../<skill>/` link or a "the `<skill>` skill" that `uses` leaves out. See [bundles](docs/authoring.md#bundle-skills).
- An unreleased plugin sets `"private": true` in `plugins/<name>/package.json`; an unreleased skill's folder sits under `unreleased/skills/<name>/`. Neither is listed or published: no site page or home-page row, no root README count, no `.claude-plugin/marketplace.json` entry, nothing on `dist`. `packages.<name>`, `nix flake check` and `pnpm drive` still build and run it. Unreleased is not unfinished: a `0.0.x` unit is listed and installable, with its notice.
- For changes to what a plugin draws, or to its keys, mouse or focus, use the [agent-plugin-dev skill](skills/agent-plugin-dev/SKILL.md) and look at a real session before handing back.
- Plugin UI follows the house rules in [the layout reference](skills/agent-plugin-dev/references/style.md). They hold for every plugin: a design that breaks one needs the owner's approval first, and each reviewer gets the page with the design.
- Keep test sessions isolated. Fixture git must ignore the user's config and hooks; keep the agent's notes and worktrees under the run folder. Use `setupContext` and `runEnv` in `packages/testkit/src/setup.ts`.
- A driver that might kill Claude before startup sets `CLAUDE_CODE_NO_FLICKER=1`. Otherwise two early exits with fullscreen enabled can leave the user's own session in the classic renderer. `/tui fullscreen` clears it.
- `PHILOSOPHY.md` records lasting project choices. Ask the owner for explicit permission before editing it.

<!-- kit:index:start -->

## Kit components

Draw plugin UI with these; add one with `pnpm turbo run kit-new -- <name>`.

- `packages/ui/components/band/`: The one line above the prompt that says there is something to open: a status mark and the text, then a way in and further actions.
- `packages/ui/components/buttons/`: A row of actions with their keys, the suggested one in the accent, and keyboard-only hints.
- `packages/ui/components/card/`: A question with lettered answers and a note, and the steps and summary of a form of several.
- `packages/ui/components/detail/`: One item read whole: a meta line, a wrapped title, sections under dim headings or a rule, keyed rows, cut to a height.
- `packages/ui/components/fields/`: What a record holds, one named value each: a row per field, or side by side.
- `packages/ui/components/frame/`: A form between two rules: a caption and Close in the top one, buttons above the bottom one.
- `packages/ui/components/image/`: Draws PNG images at their aspect ratios, with optional file links and a caption.
- `packages/ui/components/list/`: Rows with a mark and a line or two each, under group rows, behind rails or bare; taller than its room, a window.
- `packages/ui/components/notice/`: One line telling the person what happened, in a role, and the dim words that stand in for a list's rows.
- `packages/ui/components/prose/`: A text of several blocks set as lines whose rows can be counted, and the window a short room shows of it.
- `packages/ui/components/sheet/`: A panel laid over the screen, closed on every side: the title and Close in its top edge, buttons at its foot.

<!-- kit:index:end -->
