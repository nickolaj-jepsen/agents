# The recording environment of `nix run .#media -- <command>`, which the media tasks of turbo run
# in: the tools, fonts and VS Code the recorders call. The agents themselves come from node_modules.
{
  perSystem = {
    pkgs,
    lib,
    ...
  }: let
    inherit
      (pkgs)
      buildEnv
      cage
      dejavu_fonts
      fd
      ffmpeg-full
      ffmpeg-headless
      fontconfig
      git
      hunspell
      inter
      kitty
      mesa
      stdenv
      makeFontsConf
      nerd-fonts
      nodejs_24
      noto-fonts-cjk-sans
      oxipng
      pngquant
      ripgrep
      runCommand
      runtimeShell
      unifont
      util-linux
      vscode
      vscode-extensions
      vscode-utils
      which
      writeText
      writeTextDir
      xauth
      xvfb-run
      ;
    hunspellEn = hunspell.withDicts (dicts: [dicts.en_US]);
    # nixpkgs' `code`, as a build can run it. It ends in Microsoft's launcher, whose
    # `#!/usr/bin/env sh` finds no /usr/bin/env in a build, so the shell is handed it instead. And
    # Chromium's own sandbox is off: it needs user namespaces, which a build inside a build sandbox
    # may not get (Ubuntu's AppArmor refuses them), and the build sandbox already holds VS Code in.
    code = runCommand "vscode-launcher" {} ''
      mkdir -p $out/bin
      substitute ${lib.getExe vscode} $out/bin/code \
        --replace-fail '"${vscode}/bin/.code-wrapped"' '${runtimeShell} "${vscode}/bin/.code-wrapped" --no-sandbox'
      chmod +x $out/bin/code
    '';
    # An extensions folder as VS Code keeps one: each extension, and `extensions.json`, which lists
    # them and without which `code --list-extensions` fails.
    extensions = let
      installed = [vscode-extensions.anthropic.claude-code];
    in
      buildEnv {
        name = "vscode-extensions";
        paths = installed ++ [(writeTextDir "share/vscode/extensions/extensions.json" (vscode-utils.toExtensionJson installed))];
      };
    # VS Code's own fonts, apart from the terminal's. Its interface asks for `system-ui`, then
    # `sans-serif`, and its editor for `monospace`: a build has no /etc/fonts to say what those are,
    # and without one fontconfig picks any font, a mono one for the prose, and hints it hard. Inter
    # for the interface, drawn as a desktop draws it, and Hack for code, as in the terminal pictures.
    vscodeFonts = makeFontsConf {
      fontDirectories = [inter nerd-fonts.hack noto-fonts-cjk-sans];
      impureFontDirectories = [];
      includes = [
        (writeText "vscode-fonts.conf" ''
          <?xml version="1.0"?>
          <!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
          <fontconfig>
            <alias binding="same"><family>system-ui</family><prefer><family>Inter</family></prefer></alias>
            <alias binding="same"><family>sans-serif</family><prefer><family>Inter</family></prefer></alias>
            <alias binding="same"><family>sans</family><prefer><family>Inter</family></prefer></alias>
            <alias binding="same"><family>monospace</family><prefer><family>Hack Nerd Font Mono</family></prefer></alias>
            <!-- A desktop's rendering: slight hinting, greyscale antialiasing. -->
            <match target="font">
              <edit name="antialias" mode="assign"><bool>true</bool></edit>
              <edit name="hinting" mode="assign"><bool>true</bool></edit>
              <edit name="hintstyle" mode="assign"><const>hintslight</const></edit>
              <edit name="rgba" mode="assign"><const>none</const></edit>
            </match>
          </fontconfig>
        '')
      ];
    };
    media = {
      packages = [
        nodejs_24 # `.node-version`: it strips types, so the recorders run as .ts
        git
        which
        fontconfig # fc-list, which the captures read the fonts from
        ffmpeg-headless
        pngquant
        oxipng
        hunspellEn # spellfix
        # pi looks for both when it starts and, offline, warns in the transcript that it found neither:
        # two yellow lines at the top of every pi picture.
        fd
        ripgrep
      ];

      # Only the plugin media runner uses these; the component catalogue records through tui-test.
      graphicsPackages = lib.optionals stdenv.hostPlatform.isLinux [kitty xauth xvfb-run];
      graphicsEnv = lib.optionalAttrs stdenv.hostPlatform.isLinux {
        CAST_FFMPEG = lib.getExe ffmpeg-full;
        CAST_MESA = "${mesa}/lib";
      };

      # The VS Code pictures (`drive record --harness vscode`): VS Code and its Claude Code extension from this nixpkgs,
      # and cage for a display. The driver takes them from these variables instead of the machine's
      # `code`, `~/.vscode/extensions` and `nix run nixpkgs#cage` (tools/drive/lib/vscode.ts). The extension
      # runs the `claude` it bundles, of its own version, not the workspace's.
      vscodePackages =
        [
          nodejs_24
          git
          which
          pngquant
          oxipng
          hunspellEn
        ]
        ++ lib.optionals stdenv.hostPlatform.isLinux [
          util-linux # setsid, which detaches the window from the recorder
        ];
      vscodeEnv = lib.optionalAttrs stdenv.hostPlatform.isLinux {
        E2E_VSCODE_CODE = "${code}/bin/code";
        E2E_VSCODE_EXTENSIONS = "${extensions}/share/vscode/extensions";
        E2E_VSCODE_CAGE = lib.getExe cage;
        E2E_VSCODE_FONTCONFIG_FILE = vscodeFonts;
      };

      FONTCONFIG_FILE = makeFontsConf {
        fontDirectories = [
          nerd-fonts.hack
          dejavu_fonts
          noto-fonts-cjk-sans
          unifont
        ];
      };
    };
    mediaPackages = media.packages ++ media.graphicsPackages ++ media.vscodePackages ++ [pkgs.claude-code];
  in {
    # A file naming every tool and path the recorders use: its store path changes with any of them,
    # and building it fetches them all. `@agents/drive#media-env` builds it, so turbo's key for a recording
    # changes when the environment does.
    packages.mediaEnvironment = pkgs.writeText "agents-media-environment" (
      lib.concatMapStringsSep "\n" toString (
        mediaPackages
        ++ builtins.attrValues media.graphicsEnv
        ++ builtins.attrValues media.vscodeEnv
        ++ [media.FONTCONFIG_FILE]
      )
    );

    # Runs a command in the recording environment and nothing of the machine's: VS Code and its
    # Claude extension, the fonts, the tools the scenarios call (pi comes from node_modules).
    # The media tasks of turbo and the Pages workflow record in it; so can anyone,
    # signed out: `nix run .#media -- <command>`.
    apps.media = {
      type = "app";
      program = lib.getExe (pkgs.writeShellApplication {
        name = "agents-media";
        runtimeInputs = mediaPackages ++ [pkgs.nodejs_24 pkgs.pnpm_12];
        text = ''
          export CLAUDE_BIN=${lib.getExe pkgs.claude-code}
          ${lib.concatStringsSep "\n" (lib.mapAttrsToList (name: value: "export ${name}=${lib.escapeShellArg value}") (media.graphicsEnv
            // media.vscodeEnv
            // {inherit (media) FONTCONFIG_FILE;}))}
          # `nix run .#media -- <drive verb>` is the driver in this environment (`record docfix`);
          # any other command runs as it is.
          case "''${1:-}" in
            ls|live|goto|reload|cap|snap|keys|type|paste|click|hover|wait|resize|shot|sweep|stop|eval|test|record|cast|types)
              exec node "''${AGENTS_ROOT:-$PWD}/tools/drive/drive.ts" "$@" ;;
          esac
          exec "$@"
        '';
      });
    };
  };
}
