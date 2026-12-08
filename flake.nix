{
  description = "Plugins for Claude Code and pi, and agent skills";

  outputs = {
    flake-parts,
    nixpkgs,
    self,
    ...
  } @ inputs:
    flake-parts.lib.mkFlake {inherit inputs;} {
      imports = [
        ./formatter.nix
        ./devshell.nix
        ./packages.nix
      ];
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];

      flake = let
        inherit (nixpkgs) lib;
        skillsDir = ./skills;
        # The discovery index, written from the manifests by lib/tools/build/products.ts (`pnpm turbo
        # run products`) and checked against them by its spec. Nix reads it as it is, so an id is
        # checked here too before it names an attribute.
        products = lib.importJSON ./products.json;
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
          path = skillsDir;
          name = "agents-skills";
        };
      in {
        lib = {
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

          # One plugin's Claude half, validated and tested against the claude-code that runs it.
          mkClaudePlugin = {
            pkgs,
            claude-code,
          }: name:
            pkgs.callPackage ./pkgs/claude-plugin.nix {
              inherit claude-code name;
              dist = self.packages.${pkgs.stdenv.hostPlatform.system}.${name};
            };
        };
      };

      perSystem = {system, ...}: {
        _module.args.pkgs = import nixpkgs {
          inherit system;
          config.allowUnfree = true;
        };
      };
    };

  inputs = {
    # master: the newest VS Code and Claude extension for the media shell; a consumer's own nixpkgs
    # supplies the claude-code that `lib.mkClaudePlugin` checks against.
    nixpkgs.url = "github:nixos/nixpkgs/master";

    flake-parts.url = "github:hercules-ci/flake-parts";
    flake-parts.inputs.nixpkgs-lib.follows = "nixpkgs";

    treefmt-nix.url = "github:numtide/treefmt-nix";
    treefmt-nix.inputs.nixpkgs.follows = "nixpkgs";
  };
}
