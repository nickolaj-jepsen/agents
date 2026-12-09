import { scenarios } from "@agents/testkit/scenario.ts";

/**
 * A stand-in for Herdr's client: it answers the version probe, lists no terminals and takes a
 * label without a word. The real `hc` never runs, so no session here reaches a Herdr.
 */
const HC = [
  "#!/bin/sh",
  'case "$1" in',
  "ls) echo '{\"terminals\":[]}' ;;",
  "--version) echo 'hc 1.0.0' ;;",
  "esac",
  "",
].join("\n");

const ask = [{ type: "/herdr" }, { press: "Enter" }];

export default scenarios({
  plugin: "herdr-bridge",
  harness: "pi",
  // Hermetic: its own config with this plugin alone, so nothing of the person's setup shows.
  start: { hermetic: true, plugins: ["herdr-bridge"], turns: [] },
  scenarios: {
    outside: {
      about: "outside a Herdr terminal the bridge starts nothing, and /herdr says what it needs",
      test: "steps",
      start: { hermetic: true, plugins: ["herdr-bridge"], turns: [], hide: ["hc"] },
      steps: [...ask, { wait: "inside Herdr" }],
    },
    inside: {
      about:
        "in a Herdr terminal whose client answers, the built extension loads and /herdr reports its monitors",
      test: "steps",
      start: {
        hermetic: true,
        plugins: ["herdr-bridge"],
        turns: [],
        env: { HC_TERMINAL_ID: "e2e-terminal" },
        bin: { hc: HC },
      },
      steps: [...ask, { wait: "0/0 read-only child monitors" }, { wait: "Connected" }],
    },
    "no-client": {
      about:
        "in a Herdr terminal with no client to run, the bridge says so once and stays out of the way",
      test: "steps",
      start: {
        hermetic: true,
        plugins: ["herdr-bridge"],
        turns: [],
        env: { HC_TERMINAL_ID: "e2e-terminal" },
        bin: { hc: "#!/bin/sh\nexit 127\n" },
      },
      steps: [{ wait: "hc is unavailable" }],
    },
  },
});
