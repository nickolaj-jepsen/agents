# Changelog

## [Unreleased]

- `agents` and `agents-refresh` start in about half the time (~0.05s): the wrappers keep Node's compile cache in `$XDG_CACHE_HOME/agents-updates/node`, or in a `NODE_COMPILE_CACHE` you set.
- **Breaking:** Herdr's UI artifact now holds `herdr-ui.json` at its root, which this tool reads and does not deploy. An `agents` built before this refuses the artifact as holding a file outside `mods/` and `layouts/`, so rebuild the installed wrapper from this flake before the next `agents update herdr-ui` against a checkout with the change.
- `agents update`, `agents reset` and `agents status` say what a UI artifact requires and the machine lacks: a command a mod runs that is not on `PATH`, one of Herdr's own mods that is not on disk, a Herdr older than the artifact is tested on. They warn and deploy anyway.
- **Breaking:** a plugin is looked up in the checkout's `plugins/<name>/`, where the plugins now live, and no longer in `apps/<name>/`; Herdr's UI artifact is still `apps/<name>/`. An `agents` built before this looks in `apps/` and says a moved plugin is not in the checkout, so rebuild the installed wrapper from this flake before the next `agents update` against a checkout with the move.
- **Breaking:** a plugin is built through the checkout's `lib.pluginsFor { pkgs; claude-code; }`, whose entries hold the `pi` and `claude` halves; `lib.mkClaudePlugin` and `lib.pluginsFor pkgs` are gone from the flake. An `agents` built before this asks a checkout for the old two and `agents update <plugin>` fails against one with this change, so rebuild the installed wrapper from this flake first. Skill and UI updates, `reset` and the pinned baseline are unaffected.
- A name that is both a plugin under `plugins/` and the UI artifact under `apps/` is refused instead of published as one of them.
- `agents update --session ID` asks one pi session to reload, not all of them: an id from `agents status`, the start of one, or `self` for the session the command runs inside.
- Inside Herdr, `agents status` says which terminal each running session is in, Claude Code's sessions included, and `--session` takes a terminal's address (`t1mr`) in place of an id. It needs the herdr-bridge plugin in the session.
- `agents update --checkout DIR` publishes from another tree, such as a worktree, without a new wrapper.
