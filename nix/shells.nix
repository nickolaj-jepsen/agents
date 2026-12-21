{
  perSystem = {
    config,
    pkgs,
    ...
  }: let
    # What both shells hold: the toolchain the repo pins (`.node-version`, `packageManager`,
    # `.python-version`), and treefmt with every formatter `nix fmt` runs, at the same versions. All
    # of it is free software a binary cache carries, so a machine whose store is empty and whose only
    # network is the package registries and `cache.nixos.org` can realise the shell: that is what a
    # docs agent in a VM needs, and `default` is what it gets.
    tools = [
      pkgs.nodejs_24
      pkgs.pnpm_12
      pkgs.uv
      pkgs.python313
    ];
    base = {
      inputsFrom = [config.treefmt.build.devShell];
      packages = tools;
      # The store paths of the tools a turbo task runs with. Turbo keys every task on this
      # (`globalEnv` in turbo.json) and not on `flake.lock`, so a bump of an input that changes none
      # of them (treefmt-nix, flake-parts) runs nothing again. Claude Code is `CLAUDE_BIN`, and the
      # recording environment is `packages.media` (media.nix).
      AGENTS_TOOLCHAIN = pkgs.lib.concatMapStringsSep " " toString tools;
      # uv's own Pythons are generic Linux builds, which NixOS cannot run.
      UV_PYTHON_DOWNLOADS = "never";
      # The `pi` in node_modules is a bare one; the system's wrapper is what exports the
      # key's location to plugins, so the exa tools would otherwise throw.
      shellHook = ''
        export PI_EXA_KEY_FILE="''${PI_EXA_KEY_FILE:-''${HOME:-}/.pi/agent/exa-api-key}"
      '';
    };
  in {
    # The default shell: install, the specs, the site and `nix fmt`, and no Claude Code. A VM realises
    # this one (nothing else is asked for by name), and `claude-code` is unfree, which no binary cache
    # builds or serves: a shell that held it could only be realised where Anthropic's own download is
    # reachable. Claude Code, and so the gate, `drive` and the recordings, are `.#full`.
    devShells.default = pkgs.mkShell (base
      // {
        name = "agents";
      });

    # The same shell plus `CLAUDE_BIN`, the Claude Code the repo pins, for the gate's `test:claude`
    # and `e2e` tasks, `pnpm drive`, and anything else that starts a session. It is not on `PATH`,
    # so `claude` stays the developer's own. `nix develop .#full`.
    devShells.full = pkgs.mkShell (base
      // {
        name = "agents-full";
        CLAUDE_BIN = pkgs.lib.getExe pkgs.claude-code;
      });
  };
}
