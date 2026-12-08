# Changelog

## [Unreleased]

- **Breaking:** a plugin is looked up in the checkout's `plugins/<name>/`, where the plugins now live, and no longer in `apps/<name>/`; Herdr's UI artifact is still `apps/<name>/`. An `agents` built before this looks in `apps/` and says a moved plugin is not in the checkout, so rebuild the installed wrapper from this flake before the next `agents update` against a checkout with the move.
- A name that is both a plugin under `plugins/` and the UI artifact under `apps/` is refused instead of published as one of them.
