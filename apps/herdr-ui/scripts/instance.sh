#!/usr/bin/env bash
# A Herdr of its own, apart from the one you work in: the installed `herdr-app` on this
# checkout's build (`dist/mods` and `dist/layouts`), in a headless sway with its own home, runtime folder
# and herdr-core, driven from outside. One instance per checkout, in
# /tmp/herdr-instance/<hash of the checkout's path>, or in $HERDR_INSTANCE.
#
#   instance.sh up [--size WxH]       start it (again, from scratch); WxH is digits x digits. If it
#                                     fails it stops whatever it had started
#   instance.sh down                  end every process it started and leave the instance unusable
#                                     until the next `up` (shot PNGs and logs stay); non-zero if
#                                     any process survives
#   instance.sh sync [--build]        copy the build's mods and layouts in again (Herdr reloads
#                                     them); what an earlier copy put there and the build lost is
#                                     removed. --build bundles the sources first: without it, an
#                                     edit under src/ is not in what is copied
#   instance.sh app <args>            herdr-app <args> against the instance: status, do …, commands
#   instance.sh run <command>         a command in the instance's environment (hc, swaymsg, …)
#   instance.sh key <wtype args>      keys, e.g. `key -M ctrl -k Tab -m ctrl` or `key hello`
#   instance.sh move X Y              the pointer, in the output's pixels (whole numbers)
#   instance.sh click|press|release [X Y] [mod…]  the left button, with modifiers held (ctrl,
#                                     shift, alt, logo); X Y count only when both are whole
#                                     numbers, so `click ctrl alt` is two modifiers. A drag is
#                                     press, move, release. A modifier goes down 0.5 s before the
#                                     button and is held 1 s from its start: `press X Y ctrl` holds
#                                     it only that long, not until `release`
#   instance.sh wheel X Y N           N notches down, negative for up
#   instance.sh shot [name]           a PNG of the whole output; prints its path (a name has no /;
#                                     without one, a fresh unique name)
#
# `up` wipes its folder only when it is absent, empty, or carries the `.herdr-instance` marker an
# earlier `up` wrote (or is the default /tmp/herdr-instance/<hash> one); HERDR_INSTANCE must be an
# absolute path. Anything else is refused and left alone. A write to the pointer that gets no
# reader fails after 2 s and names pointer.log, instead of hanging.
#
# Everything in it starts from the short environment in `$base/env`, never yours: no token,
# agent socket or session bus comes along, and a bare `hc` in it reaches its own herdr-core. A
# process belongs to the instance by its XDG_RUNTIME_DIR, which is how `down` finds it: never by
# name, because your own Herdr runs the same store paths.
set -euo pipefail

scripts="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dist="$scripts/../dist"
checkout="$(cd "$scripts/../../.." && pwd)"
root=/tmp/herdr-instance
base="${HERDR_INSTANCE:-$root/$(printf '%s' "$checkout" | sha1sum | cut -c1-8)}"
run_dir="$base/run"

die() {
  printf '%s\n' "$*" >&2
  exit 1
}

# `down` finds the instance's processes by a line of their environment, and `env` holds a variable
# a line: a newline in the folder's name would make that line match your own session's processes.
case "$base" in
*[[:cntrl:]]*) die "HERDR_INSTANCE must not hold a newline or another control character" ;;
esac

# /tmp is everyone's, and what is under $root is run (the tools) and imported (the bindings).
ours() {
  # Lost to another first `up`: theirs is checked below like any folder found there.
  [ -e "$root" ] || [ -L "$root" ] || mkdir -m 700 "$root" 2>/dev/null || true
  [ -O "$root" ] && [ ! -L "$root" ] && [ -z "$(find "$root" -maxdepth 0 -perm /022)" ] ||
    die "$root is not yours alone: remove it, then run up again"
}
[ ! -e "$root" ] && [ ! -L "$root" ] || ours

# sway, grim, wtype and a Python with pywayland, from one evaluation, kept between runs.
tools() {
  local out
  if [ -f "$root/tools" ] && [ -e "$(cat "$root/tools")/sway" ]; then
    out="$(cat "$root/tools")"
    # A GC root, for a store path that was built before there was one.
    [ -e "$root/tools-root" ] || nix build --out-link "$root/tools-root" "$out" >/dev/null 2>&1 || true
    printf '%s\n' "$out"
    return
  fi
  ours
  # shellcheck disable=SC2016
  out="$(nix build --out-link "$root/tools-root" --print-out-paths --impure --expr '
    let p = (builtins.getFlake "nixpkgs").legacyPackages.${builtins.currentSystem}; in
    p.linkFarm "herdr-instance-tools" {
      sway = p.sway; grim = p.grim; wtype = p.wtype; wlr-protocols = p.wlr-protocols;
      wayland-scanner = p.wayland-scanner;
      python = p.python3.withPackages (ps: [ ps.pywayland ]);
    }' 2>>"$root/nix.log" | head -1)"
  [ -n "$out" ] || die "nix could not build the instance's tools, see $root/nix.log"
  printf '%s\n' "$out" >"$root/tools.$$"
  mv -f "$root/tools.$$" "$root/tools"
  printf '%s\n' "$out"
}

# pywayland ships no bindings for the wlr protocols: generate them once.
bindings() {
  local tools=$1
  local ready="$root/proto/protocols/wlr_virtual_pointer_unstable_v1.py" tmp
  [ -e "$ready" ] && return
  # Built beside it and renamed into place, so two first `up`s never see half of it.
  ours
  tmp="$(mktemp -d "$root/proto.XXXXXX")"
  mkdir "$tmp/protocols"
  "$tools/python/bin/python3" -I "$checkout/skills/dms-plugin-dev/scripts/wayland_bindings.py" \
    "$tmp/protocols" "$tools/wayland-scanner/share/wayland/wayland.xml" \
    "$tools/wlr-protocols/share/wlr-protocols/unstable/wlr-virtual-pointer-unstable-v1.xml" ||
    { rm -rf "$tmp"; die "could not generate the wayland bindings"; }
  if [ -e "$root/proto" ]; then
    rm -rf "$tmp"
  else
    mv -T "$tmp" "$root/proto" 2>/dev/null || rm -rf "$tmp"
  fi
  [ -e "$ready" ] || die "$root/proto is incomplete, remove it and run up again"
}

# The instance's whole environment, one NAME=value a line, and the tools it was started with.
enter() {
  [ -f "$base/env" ] || die "no instance in $base, run: instance.sh up"
  mapfile -t environment <"$base/env"
  # shellcheck disable=SC1091
  . "$base/tools"
}

inside() {
  env -i "${environment[@]}" "$@"
}

background() {
  local log=$1
  shift
  env -i "${environment[@]}" setsid "$@" >"$log" 2>&1 </dev/null &
}

instance_pids() {
  local file
  # One grep over every environ, not a pipeline a process: a scan is then quick enough to repeat.
  grep -lszxF "XDG_RUNTIME_DIR=$run_dir" /proc/[0-9]*/environ 2>/dev/null | while IFS= read -r file; do
    file=${file#/proc/}
    printf '%s\n' "${file%/environ}"
  done
}

stop_all() {
  local pids until
  pids="$(instance_pids)"
  [ -n "$pids" ] || return 0
  # Five seconds by the clock, asking again each round: a process started during the first round
  # was never asked, and a count of rounds lasted minutes on a machine with many processes.
  until=$((SECONDS + 5))
  while [ "$SECONDS" -lt "$until" ]; do
    # shellcheck disable=SC2086
    kill $pids 2>/dev/null || true
    sleep 0.2
    pids="$(instance_pids)"
    [ -n "$pids" ] || return 0
  done
  # shellcheck disable=SC2086
  kill -KILL $pids 2>/dev/null || true
  sleep 0.5
  pids="$(instance_pids)"
  [ -z "$pids" ] || {
    printf 'still running after down: %s\n' "${pids//$'\n'/ }" >&2
    return 1
  }
}

# What makes `run`, `app`, `key` … work: gone, so a dead instance's environment is never reused.
retire() {
  rm -f "$base/env" "$base/tools" "$base/pointer.fifo"
}

whole() {
  [[ "$1" =~ ^[0-9]+$ ]]
}

# The folder `up` may wipe: absent, empty, marked by an earlier `up`, or the default one.
claim() {
  case "$base" in
  /?*) ;;
  *) die "HERDR_INSTANCE must be an absolute path, not '$base'" ;;
  esac
  [ -e "$base" ] || [ -L "$base" ] || return 0
  [ -d "$base" ] && [ ! -L "$base" ] || die "$base is not a folder, refusing to replace it"
  [ -z "$(ls -A "$base")" ] && return 0
  [ -f "$base/.herdr-instance" ] && return 0
  [ -z "${HERDR_INSTANCE:-}" ] && return 0
  die "$base is not empty and was not made by instance.sh up, refusing to wipe it"
}

# The mods are bundled before Herdr can load them (scripts/build.ts). Nothing here builds on its
# own: a spec that reads the build runs beside one that starts an instance.
built() {
  [ -d "$dist/mods" ] && [ -d "$dist/layouts" ] ||
    die "no build in $dist: run \`node $scripts/build.ts\` (or \`instance.sh sync --build\`)"
}

# Touch only what comes from the checkout: Herdr keeps folders of its own under mods/ (a shipped
# mod's `pane` holds just what it wrote there), and a touched file in one makes it reload that mod
# from disk, and fail. What an earlier copy put there is listed in $base/synced; a file on that
# list that the build no longer has is removed, and nothing else ever is.
copy_ui() {
  local home=$1 list="$base/synced" now="$base/synced.now" file dir
  mkdir -p "$home/mods" "$home/layouts"
  built
  (cd "$dist" && find -L mods layouts -type f | LC_ALL=C sort) >"$now"
  if [ -s "$now" ]; then
    (cd "$dist" && xargs -d '\n' cp --parents -L --remove-destination -t "$home" <"$now")
    (cd "$home" && xargs -d '\n' chmod u+w <"$now")
  fi
  find "$home/mods" "$home/layouts" -type d -exec chmod u+w {} +
  if [ -f "$list" ]; then
    while IFS= read -r file; do
      grep -qxF -- "$file" "$now" && continue
      rm -f -- "$home/$file"
      dir="$home/$(dirname "$file")"
      while [ "$dir" != "$home/mods" ] && [ "$dir" != "$home/layouts" ] && [ "$dir" != "$home" ] &&
        rmdir "$dir" 2>/dev/null; do
        dir="$(dirname "$dir")"
      done
    done < <(LC_ALL=C sort "$list")
  fi
  mv -f "$now" "$list"
}

up() {
  local size=1600x1000 real_home=$HOME app tools var socket
  built
  while [ $# -gt 0 ]; do
    case "$1" in
    --size)
      [[ "${2:-}" =~ ^[0-9]+x[0-9]+$ ]] || die "--size takes <digits>x<digits>, e.g. 1600x1000"
      size=$2
      shift 2
      ;;
    *) die "up takes --size <w>x<h>" ;;
    esac
  done
  app="${HERDR_APP:-$(command -v herdr-app)}" || die "no herdr-app on PATH, set HERDR_APP"
  app="$(readlink -f "$app")"
  claim
  tools="$(tools)"
  bindings "$tools"

  stop_all || true
  rm -rf "$base"
  mkdir -p "$base/home/.config/herdr-app" "$run_dir"
  : >"$base/.herdr-instance"
  # Anything that goes wrong from here stops what has been started and leaves nothing to enter.
  trap 'stop_all || true; retire' EXIT
  trap 'exit 130' INT TERM
  chmod 700 "$run_dir"
  local home="$base/home/.config/herdr-app"
  # Your look and what you have dismissed, so no welcome screen covers the window.
  for f in settings.json seen.json programs.json keys.json; do
    cp -L "$real_home/.config/herdr-app/$f" "$home/" 2>/dev/null || true
  done
  cp -RL "$real_home/.config/herdr-app/themes" "$home/" 2>/dev/null || true
  printf '{"layout":"nested","frame.welcomed":"finished"}\n' >"$home/shared.json"
  copy_ui "$home"

  printf 'output HEADLESS-1 resolution %s\nseat seat0 hide_cursor 0\ndefault_border none\n' "$size" >"$base/sway.conf"
  {
    printf 'PATH=%s\n' "$tools/sway/bin:$PATH"
    printf 'HOME=%s\nXDG_RUNTIME_DIR=%s\n' "$base/home" "$run_dir"
    printf 'XDG_CONFIG_HOME=%s\nXDG_STATE_HOME=%s\nXDG_CACHE_HOME=%s\nXDG_DATA_HOME=%s\n' \
      "$base/home/.config" "$base/home/.local/state" "$base/home/.cache" "$base/home/.local/share"
    printf 'DBUS_SESSION_BUS_ADDRESS=unix:path=%s\n' "$base/no-bus"
    printf 'SHELL=%s\nTERM=xterm-256color\nUSER=%s\nLOGNAME=%s\n' "$(command -v bash)" "${USER:-}" "${LOGNAME:-}"
    # What finds locales, fonts, terminfo, cursors and the GPU's drivers on this machine.
    for var in LANG LOCALE_ARCHIVE TZDIR TERMINFO_DIRS XDG_DATA_DIRS XDG_CONFIG_DIRS XCURSOR_PATH XCURSOR_THEME XCURSOR_SIZE; do
      [ -n "${!var:-}" ] && printf '%s=%s\n' "$var" "${!var}"
    done
  } >"$base/env"
  printf 'APP=%q\nTOOLS=%q\nSIZE=%q\n' "$app" "$tools" "$size" >"$base/tools"
  enter

  environment+=(WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1)
  background "$base/sway.log" "$tools/sway/bin/sway" -c "$base/sway.conf"
  enter
  socket="" ipc=""
  for _ in $(seq 1 100); do
    socket=$(find "$run_dir" -maxdepth 1 -name 'wayland-*' ! -name '*.lock' -printf '%f\n' | head -1)
    ipc=$(find "$run_dir" -maxdepth 1 -name 'sway-ipc.*' | head -1)
    [ -n "$socket" ] && [ -n "$ipc" ] && break
    sleep 0.1
  done
  [ -n "$socket" ] && [ -n "$ipc" ] || die "sway did not start, see $base/sway.log"
  printf 'WAYLAND_DISPLAY=%s\nXDG_SESSION_TYPE=wayland\nSWAYSOCK=%s\n' "$socket" "$ipc" >>"$base/env"
  enter

  mkfifo "$base/pointer.fifo"
  background "$base/pointer.log" "$tools/python/bin/python3" -I "$scripts/pointer.py" \
    "$root/proto" "$base/pointer.fifo" "${size%x*}" "${size#*x}"
  # Stays connected, so the seat keeps a keyboard between the short-lived `key` runs.
  background "$base/keyboard.log" "$tools/wtype/bin/wtype" -s 86400000

  background "$base/app.log" "$app"
  for _ in $(seq 1 60); do
    if inside "$app" status >/dev/null 2>&1; then
      trap - EXIT INT TERM
      return
    fi
    sleep 0.5
  done
  die "herdr-app did not answer, see $base/app.log"
}

pointer() {
  # With nobody reading, opening the FIFO would block for good.
  timeout 2 sh -c 'printf "%s\n" "$1" >"$2"' sh "$*" "$base/pointer.fifo" ||
    die "the pointer did not take '$*', is pointer.py running? see $base/pointer.log"
  sleep 0.15
}

verb="${1:-}"
shift || true
case "$verb" in
up) up "$@" ;;
down)
  status=0
  stop_all || status=1
  retire
  exit "$status"
  ;;
sync)
  enter
  case "${1:-}" in
  --build) node "$scripts/build.ts" >&2 ;;
  "") ;;
  *) die "usage: instance.sh sync [--build]" ;;
  esac
  copy_ui "$base/home/.config/herdr-app"
  ;;
app)
  enter
  inside "$APP" "$@"
  ;;
run)
  enter
  inside "$@"
  ;;
key)
  enter
  inside "$TOOLS/wtype/bin/wtype" "$@"
  ;;
move)
  enter
  [ $# -eq 2 ] && whole "$1" && whole "$2" || die "usage: instance.sh move X Y (whole numbers)"
  pointer move "$1" "$2"
  ;;
click | press | release)
  enter
  # X Y only when both are whole numbers: `click ctrl alt` is two modifiers.
  if [ $# -ge 2 ] && whole "$1" && whole "$2"; then
    pointer move "$1" "$2"
    shift 2
  fi
  for mod in "$@"; do
    case "$mod" in
    ctrl | shift | alt | logo) ;;
    *) die "usage: instance.sh $verb [X Y] [ctrl|shift|alt|logo…], not '$mod'" ;;
    esac
  done
  if [ $# -gt 0 ]; then
    # Modifiers held around the button by a keyboard of their own, e.g. `click X Y ctrl`: down
    # 0.5 s before the button, up 1 s after they went down.
    hold=() free=()
    for mod in "$@"; do
      hold+=(-M "$mod")
      free=(-m "$mod" "${free[@]}")
    done
    inside "$TOOLS/wtype/bin/wtype" "${hold[@]}" -s 1000 "${free[@]}" &
    sleep 0.5
    pointer "$verb"
    wait
  else
    pointer "$verb"
  fi
  ;;
wheel)
  enter
  [ $# -eq 3 ] && whole "$1" && whole "$2" && [[ "$3" =~ ^-?[0-9]+$ ]] ||
    die "usage: instance.sh wheel X Y N (whole numbers)"
  pointer move "$1" "$2"
  pointer wheel "$3"
  ;;
shot)
  enter
  case "${1:-}" in
  */*) die "a shot's name has no /: '$1'" ;;
  esac
  if [ -n "${1:-}" ]; then
    file="$base/shot-$1.png"
  else
    file="$(mktemp "$base/shot-XXXXXXXX.png")"
  fi
  inside "$TOOLS/grim/bin/grim" "$file"
  printf '%s\n' "$file"
  ;;
*) die "usage: instance.sh up [--size WxH]|down|sync|app|run|key|move|click|press|release|wheel|shot" ;;
esac
