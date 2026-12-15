import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { scenarios, type Step } from "@agents/testkit/scenario.ts";
import type { Session } from "@agents/testkit/session.ts";

const LOG = "hc.log";

/**
 * A stand-in for Herdr's client: it notes each call, one a line, and takes it without a word. The
 * real `hc` never runs, so no session here reaches a Herdr.
 */
const HC = `#!/bin/sh
printf '%s\\n' "$*" >> "$HERDR_BRIDGE_E2E_LOG"
[ "$1" = "--version" ] && echo 'hc 1.0.0'
exit 0
`;

/** The terminal's labels, as the calls so far left them. */
function labels(s: Session): Record<string, string> {
  const path = join(s.runDir, LOG);
  const held: Record<string, string> = {};
  if (!existsSync(path)) return held;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.startsWith("label e2e-terminal ")) continue;
    // A value is JSON and may hold spaces: a label starts where one of the bridge's keys does.
    for (const kv of line
      .slice("label e2e-terminal ".length)
      .split(/ (?=(?:agents|fireproof)\.[a-z-]+=)/)) {
      const at = kv.indexOf("=");
      held[kv.slice(0, at)] = kv.slice(at + 1);
    }
  }
  return held;
}

/** Waits until the terminal's labels pass `check`. */
const labelled = (what: string, check: (held: Record<string, string>) => boolean): Step => ({
  run: async (s) => {
    const deadline = Date.now() + 15_000;
    while (!check(labels(s))) {
      if (Date.now() > deadline)
        throw new Error(`${what}: never so; the labels are ${JSON.stringify(labels(s), null, 1)}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  },
});

const say = (text: string): Step[] => [{ type: text }, { press: "Enter" }];

const start = {
  hermetic: true,
  plugins: ["herdr-bridge"],
  turns: [],
  env: { HC_TERMINAL_ID: "e2e-terminal", HERDR_BRIDGE_E2E_LOG: `{run}/${LOG}` },
  bin: { hc: HC },
};

export default scenarios({
  plugin: "herdr-bridge",
  harness: "claude",
  start,
  scenarios: {
    question: {
      about:
        "a question is on the terminal's label while its dialog is open, and the number the sidebar sends picks the option",
      test: "steps",
      start: {
        turns: [
          {
            toolCall: {
              name: "AskUserQuestion",
              arguments: {
                questions: [
                  {
                    header: "Database",
                    question: "Which database?",
                    multiSelect: false,
                    options: [
                      { label: "Postgres", description: "A server" },
                      { label: "SQLite", description: "A file" },
                    ],
                  },
                ],
              },
            },
          },
          { text: "Noted." },
        ],
      },
      steps: [
        ...say("ask me"),
        { wait: "Which database?" },
        labelled("the question is on the label", (l) =>
          Boolean(l["agents.ask"]?.includes("Which database?")),
        ),
        // What Herdr's popup sends for the second option: nothing else is pressed.
        { press: "2" },
        { wait: "Noted." },
        {
          run: async (s) => {
            const screen = await s.term.text();
            assert.match(screen, /Which database\?.*SQLite/s, "the second option was the answer");
          },
        },
        labelled("the label is empty again", (l) => l["agents.ask"] === ""),
      ],
    },
    subagent: {
      about: "a subagent is in the children label, finished once it has reported",
      test: "steps",
      start: {
        turns: [
          {
            toolCall: {
              name: "Agent",
              arguments: {
                description: "Map the sidebar",
                subagent_type: "general-purpose",
                prompt: "SUBAGENT-TASK: say what is there.",
              },
            },
          },
          { match: "SUBAGENT-TASK", text: "Nothing is there." },
          { text: "Noted." },
          { text: "Noted." },
        ],
      },
      steps: [
        ...say("delegate it"),
        { wait: "Noted." },
        labelled("the child is listed, finished", (l) => {
          const value = l["agents.children"];
          if (!value) return false;
          const { app, children } = JSON.parse(value);
          return (
            app === "claude-code" &&
            children.length === 1 &&
            children[0].name === "Map the sidebar" &&
            children[0].state === "idle"
          );
        }),
      ],
    },
    session: {
      about: "the session is on the label, the next one after /clear, and none after /exit",
      test: "steps",
      steps: [
        labelled("the session is on the label", (l) => Boolean(l["agents.session"])),
        {
          run: async (s) => {
            const first = JSON.parse(labels(s)["agents.session"] ?? "{}");
            assert.equal(first.app, "claude-code");
            await s.term.type("/clear");
            await s.term.press("Enter");
            // The old session's label goes first, then the next one's is written.
            const deadline = Date.now() + 15_000;
            for (;;) {
              const value = labels(s)["agents.session"];
              if (value && JSON.parse(value).id !== first.id) return;
              if (Date.now() > deadline) throw new Error(`still ${value}`);
              await new Promise((r) => setTimeout(r, 100));
            }
          },
        },
        ...say("/exit"),
        labelled("nothing is left", (l) => Object.values(l).every((v) => v === "")),
      ],
    },
  },
});
