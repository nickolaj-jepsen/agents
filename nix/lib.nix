# `flake.lib`: the plugins and skills as a consumer's flake reads them, from the discovery index.
{
  inputs,
  self,
  ...
}: let
  inherit (inputs.nixpkgs) lib;
  # The discovery index, written from the manifests by tools/build/products.ts (`pnpm turbo
  # run products`) and checked against them by its spec. Nix reads it as it is, so an id is
  # checked here too before it names an attribute.
  products = lib.importJSON ../products.json;
  id = kind: name:
    if builtins.match "[a-z0-9]+(-[a-z0-9]+)*" name != null
    then name
    else throw "products.json: ${builtins.toJSON name} is no ${kind} id";
  flag = name: key: value:
    if builtins.isBool value
    then value
    else throw "products.json: the plugin ${name} has ${key} ${builtins.toJSON value}, not true or false";
  # All skills in one store tree, so a link into a sibling skill (`../to-spec/…`) resolves: a path
  # value per skill would be copied to a store path of its own. Only `skills/`, so the paths
  # change when a skill does, not on every commit.
  skillsTree = builtins.path {
    path = ../skills;
    name = "agents-skills";
  };
in {
  flake.lib = {
    # Every plugin in the index, unreleased ones too: its halves (a `claude` field, a `pi`
    # manifest in its package.json), and `subagents`, which loads the pi half in subagents too.
    # What a plugin is built to depends on the system, which `lib` does not know: `path` throws
    # here, and `lib.pluginsFor pkgs` has it.
    plugins = lib.mapAttrs' (key: p: let
      name = id "plugin" key;
    in
      lib.nameValuePair name {
        claude = flag name "claude" p.claude;
        pi = flag name "pi" p.pi;
        subagents = flag name "subagents" p.subagents;
        path = throw "lib.plugins.${name}.path needs a system: use (inputs.agents.lib.pluginsFor pkgs).${name}.path";
      })
    products.plugins;

    # `lib.plugins` for one system: each `path` is the app built for `pkgs` (its `dist/`, a store
    # path), the folder pi loads as a package.
    pluginsFor = pkgs:
      lib.mapAttrs (name: plugin:
        plugin
        // {
          path = "${self.packages.${pkgs.stdenv.hostPlatform.system}.${name}}";
        })
      self.lib.plugins;

    # One folder per skill, each with a SKILL.md: a string, `<skillsTree>/<name>`, that sits
    # beside its siblings.
    skills = lib.mapAttrs' (key: s: let
      name = id "skill" key;
    in
      lib.nameValuePair name (
        if s.dir == "skills/${name}"
        then "${skillsTree}/${name}"
        else throw "products.json: the skill ${name} is in ${builtins.toJSON s.dir}, not skills/${name}"
      ))
    products.skills;

    # One plugin's Claude half, validated and tested against the claude-code that runs it, so a
    # bump that breaks its API (or drops a keybinding action a plugin borrows) fails the build.
    mkClaudePlugin = {
      pkgs,
      claude-code,
    }: name: let
      # The plugin's build: the folder `tools/build/build.ts` wrote.
      dist = self.packages.${pkgs.stdenv.hostPlatform.system}.${name};
    in
      pkgs.stdenvNoCC.mkDerivation {
        name = "claude-code-${name}";
        dontUnpack = true;
        dontFixup = true;
        nativeBuildInputs = [claude-code];
        buildPhase = ''
          runHook preBuild
          export HOME="$TMPDIR"
          cp -r ${dist} plugin
          chmod -R u+w plugin
          cd plugin
          claude plugin validate --strict .
          claude plugin test .
          cd ..
          runHook postBuild
        '';
        # What a mod loads, with the API types the engine laid while it was tested (a store path is
        # not writable at load time). The pi half, its manifest and the tests are the repo's own.
        installPhase = ''
          runHook preInstall
          mv plugin $out
          rm -rf $out/pi $out/package.json $out/*.test.ts
          runHook postInstall
        '';
      };
  };
}
