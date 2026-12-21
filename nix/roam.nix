# The Pi Roam this repo checks its Roam plugins (`roam/`) against, and the check: `lib.roamFor`
# (nix/lib.nix) over every one of them, as a consumer gets them. `nix run .#roam` is the tool.
{self, ...}: {
  perSystem = {
    pkgs,
    lib,
    ...
  }: let
    # Upstream's build is packaged for Linux alone.
    onLinux = lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux;
    pi-roam = pkgs.callPackage ./pi-roam/package.nix {};
  in {
    packages = onLinux {
      inherit pi-roam;
      roam = pkgs.callPackage ./pi-roam/tool.nix {inherit pi-roam;};
      # Moves this repo's own Roam to the stable channel's build. A consumer pins its own.
      update-pi-roam = pkgs.writeShellApplication {
        name = "update-pi-roam";
        runtimeInputs = [pkgs.curl pkgs.gitMinimal pkgs.jq];
        text = ''
          file=$(git rev-parse --show-toplevel)/nix/pi-roam/manifest.json
          new=$(curl -fsS https://dl.earendil.com/pi-roam/stable/manifest.json)
          # package.nix reads format 2's piece names.
          jq -e '.format == 2' <<<"$new" >/dev/null || {
            echo "update-pi-roam: the manifest is not format 2" >&2
            exit 1
          }
          echo "pi-roam: $(jq -r .build "$file") -> $(jq -r .build <<<"$new")"
          jq . <<<"$new" >"$file"
        '';
      };
    };
    checks = onLinux {
      roam = self.lib.roamFor {
        inherit pkgs pi-roam;
        plugins = self.lib.roam;
      };
    };
  };
}
