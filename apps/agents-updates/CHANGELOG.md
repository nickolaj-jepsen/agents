# Changelog

## [Unreleased]

- **Breaking:** a plugin is looked up in the checkout's `plugins/<name>/`, where the plugins now live, and no longer in `apps/<name>/`; Herdr's UI artifact is still `apps/<name>/`. An `agents` built before this looks in `apps/` and says a moved plugin is not in the checkout, so rebuild the installed wrapper from this flake before the next `agents update` against a checkout with the move.
- **Breaking:** a plugin is built through the checkout's `lib.pluginsFor { pkgs; claude-code; }`, whose entries hold the `pi` and `claude` halves; `lib.mkClaudePlugin` and `lib.pluginsFor pkgs` are gone from the flake. An `agents` built before this asks a checkout for the old two and `agents update <plugin>` fails against one with this change, so rebuild the installed wrapper from this flake first. Skill and UI updates, `reset` and the pinned baseline are unaffected.
- A name that is both a plugin under `plugins/` and the UI artifact under `apps/` is refused instead of published as one of them.
