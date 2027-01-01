# Changelog

## [Unreleased]

- Loads by itself when you ask to add, configure, repair, update or reload part of your agent setup. Typing `/agent-setup` still works.
- Covers Antigravity customization paths (`~/.gemini/config/`, `~/.gemini/antigravity-cli/settings.json`), `agents update <name> --harness agy`, and `agents-refresh` with `AGENTS_HARNESS=agy`.
- Loads automatically for Antigravity setup requests as well as Claude Code, pi and Herdr.

## [0.3.0] - 2026-12-15

- Reloads the pi session in a Herdr terminal by that terminal's address, where the installed `agents` takes one.

## [0.2.0] - 2026-12-15

- A reload request gets its answer first: Claude Code loads at launch and needs a restart, a pi session takes a refresh and `/reload`, and Herdr reloads a deployed UI itself.
- Finds the checkout in the `agents` wrapper in one step, and names `apps/herdr-ui` as the owner of the nested layout and its mods.
- A question, a review or a design about the setup ends in the answer, with nothing applied.
- Every route names its documents by path: Herdr's `AGENTS.md` and type files, the offline harness manuals, the repo's guides.
- Reloads the pi session it runs in with `agents update --session self`, and publishes a worktree's change with `--checkout`.
- Names the driver guide at `tools/drive/README.md` and expects `tools/` in a checkout, where `lib/tools/` was.
- Points publication work at the updater's guide where it now is, `apps/agents-updates/README.md`.

## [0.1.1] - 2026-12-01

- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.1.0] - 2026-11-26

- Route agent-setup changes through authoritative instructions, specialist skills, isolated validation, and targeted publication with non-disruptive reloads.
