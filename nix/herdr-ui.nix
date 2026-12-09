# Herdr's own window: the layout that places it, and the mods that draw its tabs, spaces and status.
# The artifact is the folder Herdr loads, `mods/` and `layouts/` at its root, with the manifest the
# deployer reads beside them (`herdr-ui.json`). Each mod is bundled by the app's own script
# (`apps/herdr-ui/scripts/build.ts`), since a mod loads only files beside it: the shared folder and
# the runtime packages it imports are in its `main.js`. It is not a Claude or pi plugin, so it is
# no `products.json` entry; `plugins.nix` supplies the bundling and the dependency fetch, and
# NixOS's herdr module takes this as its `uiSource`.
{
  perSystem = {
    config,
    bundleWorkspace,
    ...
  }: {
    packages.herdr-ui = bundleWorkspace {
      name = "@nickolaj-jepsen/herdr-ui";
      pname = "herdr-ui";
      command = "node apps/herdr-ui/scripts/build.ts";
    };
    checks.herdr-ui = config.packages.herdr-ui;
  };
}
