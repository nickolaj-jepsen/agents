{self, ...}: {
  perSystem = {
    pkgs,
    lib,
    ...
  }: let
    built = pkgs.callPackage ./pkgs/plugin-apps.nix {root = ./.;};
    agentsUpdates = pkgs.callPackage ./pkgs/agents-updates.nix {};
    # Claude Code's native status line, as the program a `statusLine` setting names.
    claudeFooter = pkgs.callPackage ./pkgs/claude-footer.nix {app = built.apps.claude-footer;};
  in {
    packages =
      # One per plugin, unreleased ones included: the app's `dist/`, the folder Claude Code and pi
      # load. `pnpm drive live <name>` and `claude --plugin-dir plugins/<name>/dist` run it.
      built.apps
      // {
        # The dependencies alone (what `pkgs/pnpm-deps.hash` pins), so a stale hash fails without
        # building an app.
        inherit (built) pnpmDeps;

        # Herdr's UI, which is no plugin: `mods/` and `layouts/` at the root, the folder Herdr loads.
        herdr-ui = pkgs.callPackage ./pkgs/herdr-ui.nix {};

        # Every released plugin, one folder each (`<name>/`): what the `dist` branch holds. An
        # unreleased app (`"private": true`) is built as `packages.<name>` alone, and no page, README
        # count or marketplace entry lists it either.
        plugins = pkgs.runCommand "agents-plugins" {} ''
          mkdir $out
          ${lib.concatStringsSep "\n" (lib.mapAttrsToList (name: app: "cp -r --no-preserve=mode ${app} $out/${name}") built.releasedApps)}
        '';

        # Claude Code's native status-line command: `bin/claude-footer`, the program a session's
        # `statusLine` setting names. Informational: it draws one row and reaches no action.
        claude-footer = claudeFooter;

        # The explicit publication tool: `bin/agents`, `bin/agents-refresh` and the pi package
        # at `share/agents-updates/pi`, with the environment left to the consumer's wrapper.
        # See apps/agents-updates/README.md.
        agents-updates = agentsUpdates;
      };

    # Each Claude half through `lib.mkClaudePlugin` too, against this flake's own claude-code, so
    # `nix flake check` builds, validates and tests everything the marketplace serves.
    checks =
      {
        inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) plugins herdr-ui;
        # The tool's own tests, from the scripts the package installs: no store and no network.
        agents-updates = agentsUpdates.passthru.tests;
        # The packaged command run as Claude runs it: a fixture on stdin, one row out.
        claude-footer = pkgs.runCommand "claude-footer-check" {nativeBuildInputs = [pkgs.git];} ''
          export HOME=$(mktemp -d)
          export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
          export GIT_AUTHOR_NAME=e2e GIT_AUTHOR_EMAIL=e2e@example.invalid
          export GIT_COMMITTER_NAME=e2e GIT_COMMITTER_EMAIL=e2e@example.invalid
          cwd=$HOME/checkout
          mkdir -p "$cwd"
          git -C "$cwd" init -q -b footer-fixture
          git -C "$cwd" commit -q --allow-empty -m init

          printf '{"cwd":"%s","model":{"id":"claude-sonnet-5-5","display_name":"Sonnet 5.5"},"effort":{"level":"medium"},"cost":{"total_cost_usd":0.25},"context_window":{"used_percentage":12.5,"context_window_size":200000}}' "$cwd" > input.json
          COLUMNS=160 ${claudeFooter}/bin/claude-footer < input.json > line.txt

          # One row, in the words both hosts use. The width is the package's own specs' and the
          # recorded screens' to prove: a builder's `wc` counts bytes, not cells.
          sed -e 's/\x1b\[[0-9;]*m//g' line.txt > plain.txt
          cat plain.txt
          test "$(wc -l < plain.txt)" -eq 1

          # The machine's own words: the packaged command reads a configuration and says what it
          # made of it, and a broken one is a problem rather than a lost row.
          printf '{"profile":"work","fast":true,"limits":{"warn":70}}' > config.json
          CLAUDE_FOOTER_CONFIG=$PWD/config.json ${claudeFooter}/bin/claude-footer --check-config > checked.json
          grep -q '"profile": "work"' checked.json
          printf '{"profile":7}' > broken.json
          if CLAUDE_FOOTER_CONFIG=$PWD/broken.json ${claudeFooter}/bin/claude-footer --check-config; then
            echo "a broken configuration was accepted" >&2
            exit 1
          fi
          grep -q 'Sonnet 5.5' plain.txt
          grep -q '12% / 200k' plain.txt
          grep -q '$0.25' plain.txt
          grep -q 'footer-fixture' plain.txt
          touch $out
        '';
      }
      // lib.mapAttrs' (name: _:
        lib.nameValuePair "claude-${name}" (self.lib.mkClaudePlugin {
            inherit pkgs;
            inherit (pkgs) claude-code;
          }
          name)) (lib.filterAttrs (_: p: p.claude) self.lib.plugins);

    # Recomputes `pkgs/pnpm-deps.hash` after a lockfile change: the hash of the fetch, which nix
    # reports when it differs from the one written there.
    apps.update-deps-hash = {
      type = "app";
      program = lib.getExe (pkgs.writeShellApplication {
        name = "update-deps-hash";
        runtimeInputs = [pkgs.nix pkgs.git pkgs.coreutils pkgs.gnused pkgs.gnugrep];
        text = ''
          root=$(git rev-parse --show-toplevel)
          file=$root/pkgs/pnpm-deps.hash
          old=$(cat "$file")
          log=$(mktemp)
          trap 'rm -f "$log"' EXIT

          if nix build "$root#pnpmDeps" --no-link 2>"$log"; then
            echo "pkgs/pnpm-deps.hash is current: $old"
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
          echo "pkgs/pnpm-deps.hash: $old -> $new"
        '';
      });
    };
  };
}
