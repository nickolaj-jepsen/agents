#!/usr/bin/env bash
# The Roam plugins' own tool, run as `pnpm roam <command>` (`nix run .#roam`), which supplies the
# packaged Pi Roam as PI_ROAM, TypeScript and jq. `nix/roam.nix` builds with the same commands.
set -euo pipefail

usage() {
  cat <<'EOF'
usage: pnpm roam <command>

  check [<plugin>...]   type-check, `pi-roam plugin check` and test the plugins (default: all)
  dev [<port>]          a throwaway Pi with every plugin of roam/ in it (port 8798)
  link                  link Roam's node_modules into roam/, for the editor's types
EOF
}

: "${PI_ROAM:?run this as \`pnpm roam <command>\`}"
modules=$PI_ROAM/libexec/pi-roam/node_modules

# assemble <roam folder> <out> <plugin>...: a plugin repository of the named plugins alone.
# `pi-roam plugin check` wants a repository of one plugin to carry that plugin's version.
assemble() {
  local from=$1 out=$2 name
  shift 2
  mkdir -p "$out"
  for name in "$@"; do
    [ -f "$from/$name/plugin.json" ] || { echo "roam: no plugin $name in $from" >&2; exit 1; }
    cp -R --no-preserve=mode "$from/$name" "$out/$name"
  done
  cp --no-preserve=mode "$from/tsconfig.json" "$out/tsconfig.json"
  jq --slurpfile first "$from/$1/plugin.json" \
    '.chord.plugins = $ARGS.positional
      | if ($ARGS.positional | length) == 1 then .version = $first[0].version else . end' \
    "$from/package.json" --args "$@" >"$out/package.json"
}

# verify <repository>: what an assembled repository has to pass.
verify() {
  local tests
  cd "$1"
  ln -sfn "$modules" node_modules
  tsc -p .
  "$PI_ROAM/bin/pi-roam" plugin check .
  shopt -s nullglob
  tests=(*/test/*.test.ts)
  if [ ${#tests[@]} -gt 0 ]; then
    "$PI_ROAM/libexec/pi-roam/node/bin/node" --disable-warning=ExperimentalWarning \
      --import @earendil-works/pi-roam/v1/testing/register \
      --test --test-timeout=120000 "${tests[@]}"
  fi
}

temporary() {
  scratch=$(mktemp -d)
  trap 'rm -rf "$scratch"' EXIT
}

command=${1:-}
[ $# -gt 0 ] && shift
case "$command" in
  assemble) assemble "$@" ;;
  verify) verify "$@" ;;
  check)
    root=$(git rev-parse --show-toplevel)
    if [ $# -eq 0 ]; then
      for manifest in "$root"/roam/*/plugin.json; do set -- "$@" "$(basename "$(dirname "$manifest")")"; done
    fi
    # Roam's browser tests run only where there is a Chromium, which this tool doesn't bring.
    if chromium=$(command -v chromium); then
      export PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=${CHROMIUM_BIN:-$chromium}
    fi
    temporary
    assemble "$root/roam" "$scratch/roam" "$@"
    verify "$scratch/roam"
    ;;
  dev)
    root=$(git rev-parse --show-toplevel)
    temporary
    mkdir -p "$scratch/plugins"
    ln -s "$root/roam" "$scratch/plugins/agents"
    echo "roam: a Pi in $scratch, gone when this stops; config files go in that folder" >&2
    "$PI_ROAM/bin/pi-roam" server --dir "$scratch" --port "${1:-8798}"
    ;;
  link)
    root=$(git rev-parse --show-toplevel)
    ln -sfn "$modules" "$root/roam/node_modules"
    ;;
  -h | --help | help) usage ;;
  *)
    usage >&2
    exit 1
    ;;
esac
