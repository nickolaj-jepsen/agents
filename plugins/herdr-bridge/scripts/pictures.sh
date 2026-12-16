#!/usr/bin/env bash
# Retakes the site's pictures of the bridge in Herdr's sidebar, `media/answer.png` and
# `media/subagents.png`. They are committed, unlike every other plugin's: the recorders run where
# there is no Herdr. Needs the installed `herdr-app` and `pnpm turbo run build`; look at both
# pictures before committing them.
#
# The window is a test instance (apps/herdr-ui/scripts/instance.sh), never the Herdr you work in. Its
# two agents are stand-ins that report a state and hold the labels the bridge would write, made by
# the code it writes them with (@agents/herdr).
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
media="$root/plugins/herdr-bridge/media"
instance="$root/apps/herdr-ui/scripts/instance.sh"
tmp="$(mktemp -d)"
export HERDR_INSTANCE="$tmp/herdr"
trap '"$instance" down >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT

"$instance" up --size 1500x900 >/dev/null
# shellcheck disable=SC2016
repo="$("$instance" run sh -c 'echo "$HOME"')/dev/orders-api"
mkdir -p "$repo"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
git -c init.defaultBranch=main init -q "$repo"
git -C "$repo" -c user.name=Alex -c user.email=alex@example.invalid commit -q --allow-empty -m init

# A terminal that reports itself as an agent: app, state, title.
agent() {
  node -e '
    const [app, state, title] = process.argv.slice(1);
    const osc = `\\033]2;${title}\\007\\033]7501;state=${state}:app=${app}\\033\\\\`;
    console.log(JSON.stringify(["sh", "-c", `printf "${osc}"; read x`]));
  ' "$@"
}
terminal() { node -pe 'JSON.parse(require("fs").readFileSync(0, "utf8")).terminal'; }
claude="$("$instance" app "do" space.new --folder "$repo" \
  --argv "$(agent claude-code blocked:kind=question 'Retry queue')" | terminal)"
pi="$("$instance" app "do" tab.new --argv "$(agent pi working 'Retry-After fix')" | terminal)"

label() {
  ROOT="$root" REPO="$repo" node --input-type=module -e '
    const { ROOT, REPO } = process.env;
    const { askValue } = await import(`${ROOT}/packages/runtime/herdr/src/ask.ts`);
    const { childrenValue } = await import(`${ROOT}/packages/runtime/herdr/src/children.ts`);
    const child = { model: "claude-sonnet-5-5", cwd: REPO, since: Date.now() - 95_000 };
    const values = {
      "agents.ask": askValue("question", {
        questions: [
          {
            header: "Storage",
            question: "Where should the retry queue live?",
            multiSelect: false,
            options: [
              { label: "SQLite in the checkout", description: "Survives a restart, no server to run" },
              { label: "Redis", description: "Shared by every worker" },
              { label: "In memory", description: "Lost on restart" },
            ],
          },
        ],
      }),
      "agents.children": childrenValue("pi", [
        { ...child, id: "a", name: "scout", state: "working", doing: "Reading src/sync.ts" },
        { ...child, id: "b", name: "tests", state: "working", doing: "Running the sync specs" },
        { ...child, id: "c", name: "docs", state: "idle", task: "Update the retry guide" },
      ]),
    };
    process.stdout.write(`${process.argv[1]}=${values[process.argv[1]]}`);
  ' "$1"
}
"$instance" run hc label "$claude" "$(label agents.ask)" >/dev/null
"$instance" run hc label "$pi" "$(label agents.children)" >/dev/null
sleep 3

# The part of the window the bridge fills: the sidebar, and the popup its Answer opens.
picture() {
  nix shell nixpkgs#imagemagick -c magick "$("$instance" shot "$1")" \
    -crop 690x470+0+0 +repage -strip "$media/$1.png"
}
mkdir -p "$media"
# The count on pi's row, which opens its subagents; then Claude Code's Answer.
"$instance" click 218 173
sleep 1
picture subagents
"$instance" click 215 133
sleep 1.5
picture answer
printf '%s\n' "$media/answer.png" "$media/subagents.png"
