# Every plugin and command the discovery index (products.json) lists, built with the repo's own
# bundler (`tools/build/build.ts`): one derivation each, `packages.<name>`, whose output is its
# `dist/` (the folder Claude Code and pi load, or the executable file a command is).
#
# The dependencies are one fixed-output fetch for every app. It installs only the apps, the kit
# packages they import and the build tool (`pnpmWorkspaces`), so a lockfile bump of a package outside
# that set (the site, the e2e driver, the linters) leaves `pnpm-deps.hash` as it is. pnpm installs the
# root's own dependencies (turbo) whatever the filter says, so a turbo bump changes it. Each app then
# installs from that store offline, filtered to its own closure, so an edit to one app rebuilds
# that app alone.
{self, ...}: {
  perSystem = {
    pkgs,
    lib,
    ...
  }: let
    inherit (lib) fileset;
    inherit (pkgs) stdenvNoCC nodejs_24 pnpm_12 fetchPnpmDeps pnpmConfigHook;
    # The repo root.
    root = ../.;

    # What the apps themselves never need: the e2e driver, the scenario API their scenarios import,
    # and the catalogue the driver records.
    devOnly = ["@agents/drive" "@agents/testkit" "@agents/kit-catalog"];

    # The discovery index, written by tools/build/products.ts: which apps are plugins (and what
    # halves they have, and whether they are unreleased) and which are commands. A package.json that
    # says otherwise fails the evaluation, so a stale index does not build the wrong set.
    products = lib.importJSON (root + "/products.json");

    # Every workspace package, by name: the globs of pnpm-workspace.yaml.
    workspaceDirs = lib.concatMap (parent:
      map (name: "${parent}/${name}") (
        lib.attrNames (lib.filterAttrs (_: type: type == "directory") (builtins.readDir (root + "/${parent}")))
      )) ["apps" "plugins" "packages" "packages/ui" "packages/ui/components" "packages/runtime" "tools"];
    manifest = dir: lib.importJSON (root + "/${dir}/package.json");
    workspace = lib.listToAttrs (map (dir: {
      inherit (manifest dir) name;
      value = {
        inherit dir;
        pkg = manifest dir;
      };
    }) (lib.filter (dir: builtins.pathExists (root + "/${dir}/package.json")) workspaceDirs));

    byDir = lib.mapAttrs' (_: w: lib.nameValuePair w.dir w) workspace;
    # A plugin is in `plugins/<id>`, a command in `apps/<id>`.
    fromIndex = kind: parent: id: facts: let
      w =
        byDir.${facts.dir}
        or (throw "products.json: the ${kind} ${id} is in ${facts.dir}, which holds no workspace package; run `pnpm turbo run products`");
    in
      if facts.dir != "${parent}/${id}"
      then throw "products.json: the ${kind} ${id} is in ${facts.dir}, not ${parent}/${id}"
      else w;

    # A plugin: a `claude` or a `pi` field in its package.json, which must be the halves the index
    # lists.
    # Keyed by package name, as `workspace` is.
    byName = lib.mapAttrs' (_: w: lib.nameValuePair w.pkg.name w);
    plugins = byName (lib.mapAttrs (
        id: facts: let
          w = fromIndex "plugin" "plugins" id facts;
        in
          if (w.pkg ? claude) != facts.claude || (w.pkg ? pi) != facts.pi || (w.pkg.private or false) != facts.private
          then throw "products.json: the plugin ${id} differs from ${facts.dir}/package.json; run `pnpm turbo run products`"
          else w
      )
      products.plugins);

    # An app that is a command and no plugin: under `apps/`, with a `bin`. It is built like a
    # plugin but published no further than `packages.<name>`: the `dist` branch holds plugins.
    commands = byName (lib.mapAttrs (
        id: facts: let
          w = fromIndex "command" "apps" id facts;
        in
          if (w.pkg ? claude) || (w.pkg ? pi) || !(w.pkg ? bin)
          then throw "products.json: the command ${id} differs from ${facts.dir}/package.json; run `pnpm turbo run products`"
          else w
      )
      products.commands);

    # The workspace packages a package imports, and what those import in turn, itself included.
    workspaceDeps = pkg:
      lib.filter (n: workspace ? ${n} && !lib.elem n devOnly) (
        lib.attrNames (lib.filterAttrs (_: lib.hasPrefix "workspace:") ((pkg.dependencies or {}) // (pkg.devDependencies or {})))
      );
    closure = name:
      map (x: x.key) (builtins.genericClosure {
        startSet = [{key = name;}];
        operator = {key}: map (key: {inherit key;}) (workspaceDeps workspace.${key}.pkg);
      });

    # A package's files without what only its e2e scenarios and snapshots read.
    sources = name: let
      inherit (workspace.${name}) dir;
    in
      fileset.difference (root + "/${dir}") (fileset.unions (
        lib.filter builtins.pathExists [
          (root + "/${dir}/e2e")
          (root + "/${dir}/src/e2e")
        ]
      ));
    rootFiles = fileset.unions [
      (root + "/package.json")
      (root + "/pnpm-lock.yaml")
      (root + "/pnpm-workspace.yaml")
    ];
    sourceOf = names:
      fileset.toSource {
        inherit root;
        fileset = fileset.unions ([rootFiles] ++ map sources names);
      };

    allNames = lib.unique (lib.concatMap closure (lib.attrNames (plugins // commands)));

    pnpmDeps = fetchPnpmDeps {
      # A fixed-output fetch whose name and hash stay the same is taken from the store as it is,
      # however the lockfile changed, so a stale hash would pass. The lockfile's digest in the name
      # (the fetch is named after `pname` alone) makes every lockfile change a fetch nix must verify.
      pname = "agents-${builtins.substring 0 12 (builtins.hashFile "sha256" (root + "/pnpm-lock.yaml"))}";
      src = sourceOf allNames;
      pnpm = pnpm_12;
      fetcherVersion = 5;
      hash = lib.fileContents ./pnpm-deps.hash;
      pnpmWorkspaces = allNames;
    };

    mkApp = name: w: let
      names = closure name;
    in
      stdenvNoCC.mkDerivation {
        pname = "agents-${baseNameOf w.dir}";
        version = w.pkg.version or "0";
        src = sourceOf names;
        nativeBuildInputs = [nodejs_24 pnpm_12 pnpmConfigHook];
        inherit pnpmDeps;
        pnpmWorkspaces = names;
        # The output is published as it is: nothing in it is to be patched to a store path.
        dontFixup = true;
        buildPhase = ''
          runHook preBuild
          node tools/build/build.ts ${w.dir}
          runHook postBuild
        '';
        installPhase = ''
          runHook preInstall
          cp -r ${w.dir}/dist $out
          runHook postInstall
        '';
      };

    # Every plugin and command, unreleased ones (`"private": true`) included, by folder name. Which
    # of them the `dist` branch holds is the release's to say (tools/build/plan.ts), not nix's.
    builds = lib.mapAttrs' (name: w: lib.nameValuePair (baseNameOf w.dir) (mkApp name w)) (plugins // commands);
  in {
    packages =
      # One per plugin: the app's `dist/`, the folder Claude Code and pi load. `pnpm drive live
      # <name>` and `claude --plugin-dir plugins/<name>/dist` run it.
      builds
      // {
        # The dependencies alone (what `nix/pnpm-deps.hash` pins), so a stale hash fails without
        # building an app.
        pnpm-deps = pnpmDeps;

        # `nix run .#update-deps-hash` recomputes `nix/pnpm-deps.hash` after a lockfile change: the
        # hash of the fetch, which nix reports when it differs from the one written there.
        update-deps-hash = pkgs.writeShellApplication {
          name = "update-deps-hash";
          runtimeInputs = [pkgs.nix pkgs.git pkgs.coreutils pkgs.gnused pkgs.gnugrep];
          text = ''
            root=$(git rev-parse --show-toplevel)
            file=$root/nix/pnpm-deps.hash
            old=$(cat "$file")
            log=$(mktemp)
            trap 'rm -f "$log"' EXIT

            if nix build "$root#pnpm-deps" --no-link 2>"$log"; then
              echo "nix/pnpm-deps.hash is current: $old"
              exit 0
            fi
            if ! grep -q 'hash mismatch' "$log"; then
              cat "$log" >&2
              echo "update-deps-hash: the fetch failed, but not on its hash" >&2
              exit 1
            fi

            # A fetch whose hash differs fails with the hash it got.
            new=$(sed -n 's/^ *got: *//p' "$log" | head -n 1)
            if [ -z "$new" ]; then
              cat "$log" >&2
              echo "update-deps-hash: nix reported no hash" >&2
              exit 1
            fi
            printf '%s\n' "$new" >"$file"
            echo "nix/pnpm-deps.hash: $old -> $new"
          '';
        };
      };

    # Every build as `checks.<name>`, and each Claude half through `lib.mkClaudePlugin` too
    # (`checks.claude-<name>`), against this flake's own claude-code: `nix flake check` builds,
    # validates and tests everything the marketplace serves, and what is not released yet.
    checks =
      builds
      // lib.mapAttrs' (name: _:
        lib.nameValuePair "claude-${name}" (self.lib.mkClaudePlugin {
            inherit pkgs;
            inherit (pkgs) claude-code;
          }
          name)) (lib.filterAttrs (_: p: p.claude) self.lib.plugins);
  };
}
