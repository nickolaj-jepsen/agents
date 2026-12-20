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
    # Every plugin in the index, unreleased ones too: which halves it has (a `claude` field, a `pi`
    # manifest in its package.json), and `subagents`, which loads the pi half in subagents too.
    # Facts alone: what a plugin is built to depends on a system, and is `pluginsFor`'s to say.
    plugins =
      lib.mapAttrs' (key: p: let
        name = id "plugin" key;
      in
        lib.nameValuePair name {
          claude = flag name "claude" p.claude;
          pi = flag name "pi" p.pi;
          agy = flag name "agy" p.agy;
          subagents = flag name "subagents" p.subagents;
        })
      products.plugins;

    # The plugins as a harness loads them, for `pkgs`' system and one Claude Code: `pi` is the
    # plugin's build (its `dist/`, the folder pi loads as a package) and `claude` its Claude half,
    # validated and tested against the `claude-code` that will run it, so a bump that breaks its
    # API (or drops a keybinding action a plugin borrows) fails the build. A half the plugin does
    # not have is null. Nix is lazy, so a consumer that reads `pi` alone never builds `claude-code`.
    pluginsFor = {
      pkgs,
      claude-code,
    }:
      lib.mapAttrs (name: facts: let
        # The folder `tools/build/build.ts` wrote, built with this flake's own nixpkgs.
        dist = self.packages.${pkgs.stdenv.hostPlatform.system}.${name};
      in {
        inherit (facts) subagents;
        pi =
          if facts.pi
          then dist
          else null;
        agy =
          if facts.agy
          then
            pkgs.runCommandLocal "agy-${name}" {} ''
              cp -r ${dist}/agy $out
            ''
          else null;
        claude =
          if facts.claude
          then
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
              # What a mod loads, with the API types the engine laid while it was tested (a store
              # path is not writable at load time). The pi half, its manifest and the tests are
              # the repo's own.
              installPhase = ''
                runHook preInstall
                mv plugin $out
                rm -rf $out/pi $out/agy $out/package.json $out/*.test.ts
                runHook postInstall
              '';
            }
          else null;
      })
      self.lib.plugins;

    # One folder per skill, each with a SKILL.md: a string, `<skillsTree>/<name>`, that sits
    # beside its siblings.
    skills =
      lib.mapAttrs' (key: s: let
        name = id "skill" key;
      in
        lib.nameValuePair name (
          if s.dir == "skills/${name}"
          then "${skillsTree}/${name}"
          else throw "products.json: the skill ${name} is in ${builtins.toJSON s.dir}, not skills/${name}"
        ))
      products.skills;
  };
}
