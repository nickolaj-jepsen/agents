# Roam plugins

Add, check and release a plugin for [Pi Roam](https://docs.earendil.com/pi/latest/roam). For the plugins of Claude Code and pi, see [authoring](authoring.md).

Each directory under `roam/` with a `plugin.json` is a Roam plugin. They stand apart from `plugins/`: Roam builds a plugin from its source, against its own API and React, so there is no `dist/`, no bundler, no kit and no pnpm package. `roam/` as a whole is one Roam plugin repository, and so is the `dist` branch, which holds the released ones.

## Add a plugin

| File             | What it is                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `plugin.json`    | `name` (`fireproof.<folder>`), `version`, `title`, and `description`, the plugin's [one-liner](authoring.md#one-liners).                                           |
| `plugin.ts`      | The plugin's object, which `server.ts` and any other facet share.                                                                                                  |
| `server.ts`, ... | The facets, as Roam's own guide describes them.                                                                                                                    |
| `README.md`      | `# <title>`, then a paragraph: Roam shows both, and the site shows the rest. The bullets under `## Requirements` are also the page's facts. It has no frontmatter. |
| `CHANGELOG.md`   | As for [any unit](releases.md#release-a-plugin-or-skill). Roam shows it when it offers an update.                                                                  |
| `test/*.test.ts` | Tests for Node's runner, with Roam's `testServer`. They are not published.                                                                                         |

Then list it with `pnpm turbo run products` and stage it, because nix sees only what git does.

## Try and check it

The tool runs in the Pi Roam this repo pins, and is Linux only:

```bash
pnpm roam link            # once per checkout: Roam's types, for the editor
pnpm roam dev             # a throwaway Pi with every plugin of roam/ in it; prints its sign-in link
pnpm roam check [name]    # tsc, `pi-roam plugin check` and the tests
```

A test that needs a browser runs in `pnpm roam check` when `chromium` is on the PATH, and is skipped otherwise. Skip it with `BROWSER_SKIP` of Roam's `v1/testing`.

`check:nix` runs the same check on every plugin (`checks.roam`); `pnpm gate` does not. `roam/package.json` has no `version`, so run `pi-roam plugin check` through `pnpm roam check`: Roam wants a repository of one plugin to carry that plugin's version, and the tool writes it.

`nix run .#update-pi-roam` moves the pinned Roam (`nix/pi-roam/manifest.json`) to the stable channel's build. Nothing else moves it.

## Release it

The unit's name is `roam-<folder>`: `pnpm release roam-oidc minor` bumps `roam/oidc/plugin.json`, and the tag is `roam-oidc--v<version>`. The rest is as for [any release](releases.md). `dist` gets the source under `roam/<folder>/`, less its tests.

`pi-roam plugin install git:github.com/nickolaj-jepsen/agents@dist` installs every released Roam plugin at once: Roam takes a git source whole, and offers an update after any new commit on `dist`, also one that released something else. So a plugin must do nothing until it is configured.

## Use them from Nix

`lib.roamFor { pkgs; pi-roam; plugins; }` is a folder to link into a Pi's `plugins/`. It builds only when the named plugins pass the check above against the `pi-roam` it is given, so a Roam that breaks one fails the build and not the Pi. `lib.piRoamFor { pkgs; manifest; }` packages the build a consumer pins:

```nix
let
  pi-roam = agents.lib.piRoamFor { inherit pkgs; manifest = lib.importJSON ./manifest.json; };
in
agents.lib.roamFor { inherit pkgs pi-roam; plugins = [ "oidc" ]; }
```
