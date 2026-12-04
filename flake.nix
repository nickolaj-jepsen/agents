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
        pluginsDir = ./apps;
        skillsDir = ./skills;
        # All skills in one store tree, so a link into a sibling skill (`../to-spec/…`) resolves: a path
        # value per skill would be copied to a store path of its own. Only `skills/`, so the paths
        # change when a skill does, not on every commit.
        skillsTree = builtins.path {
          path = skillsDir;
          name = "agents-skills";
        };
        dirs = dir: lib.filterAttrs (_: type: type == "directory") (builtins.readDir dir);
      in {
        lib = {
          # An app's package.json decides its halves (a `claude` field, a `pi` manifest), and an app with
          # neither (the site) is no plugin; `agentTools.subagents` loads the pi half in subagents too.
          # What a plugin is built to depends on the system, which `lib` does not know: `path` throws
          # here, and `lib.pluginsFor pkgs` has it.
          plugins =
            lib.mapAttrs (name: pkg: {
              claude = pkg ? claude;
              pi = pkg ? pi;
              subagents = pkg.agentTools.subagents or false;
              path = throw "lib.plugins.${name}.path needs a system: use (inputs.agents.lib.pluginsFor pkgs).${name}.path";
            }) (lib.filterAttrs (_: pkg: pkg ? claude || pkg ? pi) (lib.mapAttrs (name: _: let
              file = pluginsDir + "/${name}/package.json";
            in
              lib.optionalAttrs (builtins.pathExists file) (lib.importJSON file)) (dirs pluginsDir)));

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
          skills = lib.mapAttrs (name: _: "${skillsTree}/${name}") (dirs skillsDir);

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
          overlays = [
            # Claude Code 2.1.335 ahead of nixpkgs master (2.1.334), the CLI and the VS Code extension
            # (which bundles its own binary), for the `.#full` shell, `.#media`, drive's VS Code harness
            # and the checks. The CLI is nixpkgs' own package fed the release's manifest
            # (`downloads.claude.ai/claude-code-releases/<version>/manifest.zst.json`); the extension is
            # nixpkgs' own with the 2.1.335 VSIX of each platform nixpkgs covers. A consumer's
            # `lib.mkClaudePlugin` keeps its own claude-code. Drop all of this, the manifest included,
            # once nixpkgs master has 2.1.335 or later.
            (final: prev: let
              version = "2.1.335";
              vsix = {
                "x86_64-linux" = {
                  arch = "linux-x64";
                  hash = "sha256-qakCLzSLSssvMofUJjxg7K18HEXIy/TiOK567pTfYYo=";
                };
                "aarch64-linux" = {
                  arch = "linux-arm64";
                  hash = "sha256-lCA0xm/0RhxDl4qBWD6l3Q2uJzVp2kM/tqGHIUnkf5Y=";
                };
                "aarch64-darwin" = {
                  arch = "darwin-arm64";
                  hash = "sha256-2TD+DYHd+6K46bFBaTDaEtauLZN7UbG/hItruYq0ZmI=";
                };
              };
            in {
              claude-code = prev.claude-code.override {
                manifest = final.lib.importJSON ./pkgs/claude-code-manifest.json;
              };
              vscode-extensions =
                prev.vscode-extensions
                // {
                  anthropic =
                    prev.vscode-extensions.anthropic
                    // {
                      claude-code = prev.vscode-extensions.anthropic.claude-code.overrideAttrs (_: {
                        inherit version;
                        src = final.fetchurl (import "${final.path}/pkgs/applications/editors/vscode/extensions/mktplcExtRefToFetchArgs.nix" ({
                            publisher = "anthropic";
                            name = "claude-code";
                            inherit version;
                          }
                          // vsix.${final.stdenv.hostPlatform.system} or (throw "Unsupported system ${final.stdenv.hostPlatform.system}")));
                      });
                    };
                };
            })
          ];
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
