{
  description = "Plugins for Claude Code and pi, and agent skills";

  outputs = {
    flake-parts,
    nixpkgs,
    ...
  } @ inputs:
    flake-parts.lib.mkFlake {inherit inputs;} {
      # One module per concern, each with its own packages, checks and apps.
      imports = [
        ./nix/lib.nix
        ./nix/plugins.nix
        ./nix/updates.nix
        ./nix/herdr-ui.nix
        ./nix/roam.nix
        ./nix/media.nix
        ./nix/shells.nix
        ./nix/formatter.nix
      ];
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];

      perSystem = {system, ...}: {
        _module.args.pkgs = import nixpkgs {
          inherit system;
          config.allowUnfree = true;
        };
      };
    };

  inputs = {
    # master: the newest VS Code and Claude extension for the media shell; a consumer's own nixpkgs
    # supplies the claude-code that `lib.pluginsFor` checks a Claude half against.
    nixpkgs.url = "github:nixos/nixpkgs/master";

    flake-parts.url = "github:hercules-ci/flake-parts";
    flake-parts.inputs.nixpkgs-lib.follows = "nixpkgs";

    treefmt-nix.url = "github:numtide/treefmt-nix";
    treefmt-nix.inputs.nixpkgs.follows = "nixpkgs";
  };
}
