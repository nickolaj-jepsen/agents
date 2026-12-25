#!/usr/bin/env bash
# Writes public/social.png, the picture a shared link shows (Base.astro), from social.html. Run from
# anywhere, after `pnpm install`; needs nix.
set -euo pipefail
cd "$(dirname "$0")/.."
profile=$(mktemp -d)
trap 'rm -rf "$profile"' EXIT
nix run nixpkgs#chromium -- --headless --user-data-dir="$profile" --hide-scrollbars \
  --allow-file-access-from-files --window-size=1200,630 --virtual-time-budget=2000 \
  --screenshot="$PWD/public/social.png" "file://$PWD/scripts/social.html"
nix run nixpkgs#oxipng -- --quiet --opt 4 --strip safe public/social.png
