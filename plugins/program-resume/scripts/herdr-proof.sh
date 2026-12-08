#!/bin/sh
# The whole way round, against a real Herdr: Claude Code reports its command, the core is stopped
# and started, and the terminal comes back in the same conversation. No test runs this; it is what
# to run by hand after a change to what the mod reports, or for a new Herdr or Claude Code.
#
#   nix develop .#full -c sh plugins/program-resume/scripts/herdr-proof.sh [--keep]
#
# It needs Linux, the plugin built (`pnpm turbo run build --filter=@nickolaj-jepsen/program-resume`),
# and `hc` 0.1.23 or later, `jq`, `node` and `CLAUDE_BIN`. `--keep` leaves the folder for a look, as
# a failure does. `PROGRAM_RESUME_PROOF_DIR` is where the folder is made, `/tmp` when unset.
#
# The core is one of its own (`HC_SESSION`, and a runtime, state and config folder under the run's
# folder), started from a short environment and never yours: no `hc` here reaches the core you work
# in, and nothing of your shell reaches the terminals. Claude Code is the pinned one on a config
# folder of its own, answered by the driver's model stub: nothing leaves the machine.
#
# Two cases: Claude Code as the terminal's own program, and Claude Code started from a shell in
# the terminal, which is how a person starts it. A launcher stands in for `claude` in both, with a
# profile and flags of its own, so the command the terminal runs is the launcher's.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
app=$(cd "$here/.." && pwd)
repo=$(cd "$app/../.." && pwd)
keep=
[ "${1-}" = "--keep" ] && keep=1

fail() {
  printf 'FAILED: %s\n' "$*" >&2
  exit 1
}
for tool in hc jq node; do
  command -v "$tool" > /dev/null || fail "$tool is not on PATH"
done
[ -x "${CLAUDE_BIN-}" ] || fail "CLAUDE_BIN is not set: run inside nix develop .#full"
[ -f "$app/dist/register.js" ] || fail "the plugin is not built: $app/dist"
hc_bin=$(command -v hc)
jq_bin=$(command -v jq)

# A socket's path has little room, so the folder's is short.
P=$(mktemp -d "${PROGRAM_RESUME_PROOF_DIR:-/tmp}/prp.XXXXXX")
mkdir -p "$P/bin" "$P/run" "$P/state" "$P/config" "$P/data" "$P/cache" "$P/home" "$P/cfg" "$P/proj"
chmod 700 "$P/run"
stub_key=sk-ant-api03-stub-key-for-the-e2e-model-stub-0000000000000000

# hc for this core alone.
hcx() {
  env -i \
    PATH="$P/bin:/run/current-system/sw/bin:/usr/bin:/bin" \
    HOME="$P/home" USER="$(id -un)" LOGNAME="$(id -un)" SHELL=/bin/sh \
    TERM=xterm-256color COLORTERM=truecolor LANG=C.UTF-8 \
    XDG_RUNTIME_DIR="$P/run" XDG_STATE_HOME="$P/state" XDG_CONFIG_HOME="$P/config" \
    XDG_DATA_HOME="$P/data" XDG_CACHE_HOME="$P/cache" \
    HC_SESSION=prp \
    "$hc_bin" "$@"
}

stub_pid=
cleanup() {
  status=$?
  trap - EXIT INT TERM
  hcx server stop > /dev/null 2>&1 || true
  # Whatever the core left is its own by its runtime folder, never by its name.
  for proc in /proc/[0-9]*; do
    if grep -qzx "XDG_RUNTIME_DIR=$P/run" "$proc/environ" 2> /dev/null; then
      kill "${proc#/proc/}" 2> /dev/null || true
    fi
  done
  if [ -n "$stub_pid" ]; then kill "$stub_pid" 2> /dev/null || true; fi
  if [ -n "$keep" ] || [ "$status" -ne 0 ]; then
    printf 'left in %s\n' "$P" >&2
  else
    rm -rf "$P"
  fi
  exit "$status"
}
trap cleanup EXIT INT TERM

# Tries a check every tenth of a second, for as many seconds as given, and fails with the rest.
until_true() {
  check=$1
  left=$(($2 * 10))
  shift 2
  until "$check"; do
    left=$((left - 1))
    [ "$left" -gt 0 ] || fail "$@"
    sleep 0.1
  done
}

# The model: canned replies on a port of this machine.
printf '%s\n' '[{"text":"Noted."},{"text":"Noted again."}]' > "$P/turns.json"
node "$repo/lib/tools/drive/lib/stub.ts" "$P/turns.json" > "$P/stub.port" &
stub_pid=$!
stub_up() { [ -s "$P/stub.port" ]; }
until_true stub_up 10 "the model stub did not start"

# Claude Code's own folder: past the first-run screens, the project trusted.
jq -n --arg key "$(printf %s "$stub_key" | tail -c 20)" --arg proj "$P/proj" '{
  hasCompletedOnboarding: true, theme: "dark", numStartups: 20, hasSeenAutoDefaultNotice: true,
  hasResetAutoModeOptInForDefaultOffer: true, effortCalloutV2Dismissed: true,
  customApiKeyResponses: { approved: [$key], rejected: [] },
  projects: { ($proj): { hasTrustDialogAccepted: true } }
}' > "$P/cfg/.claude.json"
printf '%s\n' '{"tui":"fullscreen","model":"sonnet","skipAutoPermissionPrompt":true}' \
  > "$P/cfg/settings.json"

# The launcher. All the plugin asks of one is its first two lines; the `printf` is this script's
# own record of how the terminal started it.
cat > "$P/bin/claude-proof" << EOF
#!/bin/sh
CLAUDE_PROGRAM_RESUME_ARGV=\$($jq_bin -cn '\$ARGS.positional' --args -- claude-proof "\$@")
export CLAUDE_PROGRAM_RESUME_ARGV
export CLAUDE_CONFIG_DIR=$P/cfg ANTHROPIC_API_KEY=$stub_key
export ANTHROPIC_BASE_URL=http://127.0.0.1:\$(cat $P/stub.port)
export CLAUDE_CODE_NO_FLICKER=1 DISABLE_AUTOUPDATER=1 CLAUDE_CODE_PLUGIN_DIRS=
printf '%s\n' "claude-proof \$* [in \$PWD] [token \${OSC7577_TOKEN:+set}]" >> $P/launches.log
exec $CLAUDE_BIN --plugin-dir $app/dist --strict-mcp-config "\$@"
EOF
chmod +x "$P/bin/claude-proof"

last_launch() { tail -n 1 "$P/launches.log" 2> /dev/null || true; }
launches() { wc -l < "$P/launches.log" | tr -d ' '; }

# The terminal the checks below are about, and when its core was last started (in milliseconds):
# a status from before that is the Claude Code the stop ended.
t=
since=0
claude_idle() {
  hcx get "$t" | jq -e --argjson since "$since" \
    '.status.app == "claude-code" and .status.state != "working" and .status_ms > $since' > /dev/null
}
at_shell() { [ "$(hcx get "$t" | jq -r '.foreground.argv[0]')" = /bin/sh ]; }
claude_gone() { ! kill -0 "$claude_pid" 2> /dev/null; }
launched_again() { [ "$(launches)" -gt "$count" ]; }
says_session() { hcx read "$t" | grep -q "claude-proof --resume $session "; }

# Stops the core, waits for the terminal's Claude Code to end (Herdr starts no second one beside
# one that is still alive, and opens a shell instead), and starts the core again.
restart_core() {
  claude_pid=$(hcx get "$t" | jq -r '.foreground.pid')
  hcx server stop > /dev/null
  until_true claude_gone 15 "Claude Code ($claude_pid) outlived its terminal"
  since=$(date +%s%3N)
  hcx server start > /dev/null
}

# After a start: the terminal ran the launcher once more, as the resume of a session with the flags
# it was first started with, in its folder; and that Claude Code holds the session's messages.
resumed() {
  flags=$1
  until_true launched_again 15 "the terminal did not run the launcher again: $(last_launch)"
  uuid='[0-9a-f]\{8\}-[0-9a-f]\{4\}-[0-9a-f]\{4\}-[0-9a-f]\{4\}-[0-9a-f]\{12\}'
  last_launch | grep -q "^claude-proof --resume $uuid $flags \[in $P/proj\] \[token set\]\$" \
    || fail "not the resume of the session with its flags, in its folder: $(last_launch)"
  session=$(last_launch | cut -d' ' -f3)
  until_true claude_idle 30 "the resumed Claude Code did not start in $t"
  # A session it reports at once is one whose messages it found.
  hcx send "$t" "/program-resume" > /dev/null
  until_true says_session 15 "the resumed Claude Code does not report session $session"
  printf '   stopped, started: %s\n' "$(last_launch)"
}

# Asking for the status starts the core.
version=$(hcx server status | jq -r .version)
[ -d "$P/state/herdr-core/prp" ] || fail "the core is not this run's own"
printf 'herdr-core %s, a core of its own in %s\n' "$version" "$P"

printf "1. Claude Code as the terminal's own program\n"
t=own
hcx run --bg --keep --no-parent --cwd "$P/proj" --name "$t" claude-proof --permission-mode plan \
  > /dev/null
until_true claude_idle 30 "Claude Code did not start in $t"
hcx send "$t" "hello" --wait --timeout 30 > /dev/null
count=$(launches)
restart_core
resumed "--permission-mode plan"
# The person quits: the terminal ends, and there is nothing to bring back.
hcx send "$t" "/exit" > /dev/null
hcx wait "$t" --timeout 15 > /dev/null || true
[ "$(hcx get "$t" | jq -r .state)" = finished ] || fail "the terminal did not end on /exit"
hcx rm "$t" > /dev/null

printf '2. Claude Code started from a shell in the terminal\n'
t=shell
hcx run --bg --keep --no-parent --cwd "$P/proj" --name "$t" > /dev/null
hcx send "$t" "claude-proof --model sonnet" --force > /dev/null
until_true claude_idle 30 "Claude Code did not start in $t"
hcx send "$t" "hello again" --wait --timeout 30 > /dev/null
count=$(launches)
restart_core
resumed "--model sonnet"
# The person quits and the shell stays: the command was taken back, so a start opens a shell.
hcx send "$t" "/exit" > /dev/null
until_true at_shell 15 "Claude Code did not end on /exit"
count=$(launches)
sleep 1
hcx server stop > /dev/null
hcx server start > /dev/null
sleep 3
[ "$(launches)" -eq "$count" ] || fail "a session the person quit was started again: $(last_launch)"
at_shell || fail "the terminal is not a shell"
printf '   quit, stopped, started: a shell, and no Claude Code\n'

printf 'ok\n'
