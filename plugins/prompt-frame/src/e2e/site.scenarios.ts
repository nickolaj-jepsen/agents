import { fileURLToPath } from "node:url";
import type { Turn } from "@agents/testkit/harness.ts";
import type { Step } from "@agents/testkit/scenario.ts";
import type { Size } from "@agents/testkit/session.ts";
import { poster, site, slow } from "@agents/testkit/site.ts";
import { checkout } from "./fixture.ts";

/** The tool that asks the person a question while it runs: the frame's `waiting` state. */
const STAND_IN = fileURLToPath(new URL("./stand-in.ts", import.meta.url));

const ASK = "How does the worker retry a failed upload?";
const THOUGHT = "The retry lives in the upload worker; what does it honour, and when does it stop?";
const REPLY =
  "The worker honours Retry-After, doubles the delay from one second and gives up after five tries.";

/** One reply that fills 42% of the model's window, with the reasoning that led to it. */
const turns: Turn[] = [
  { thinking: THOUGHT, text: REPLY, usage: { input: 84_000, output: 320, cost: 0.4213 } },
];

/** pi's nerd-font glyph on the chip that condenses thinking. */
const THINKING_CHIP = "\uf0eb";

const NAME = "/name Release cleanup";
const named: Step[] = [{ type: NAME }, { press: "Enter" }, { wait: "── Release cleanup" }];
/** The reply wraps in a narrow terminal, so its last two words are what is waited for. */
const asked: Step[] = [{ type: ASK }, { press: "Enter" }, { wait: "five tries" }];

const base = { hermetic: true, plugins: ["prompt-frame"], turns };

/** A narrow terminal: its border is short enough for a home-page tile to hold whole. */
const NARROW: Size = [64, 18];

export default site({
  plugin: "prompt-frame",
  demo: {
    caption:
      "The border over the prompt takes the session's name and, after a reply, how full the model's window is. A click on the thinking chip folds the reasoning away, and one on the reading opens pi's session tree.",
    harness: "pi",
    project: "orders-api",
    setup: checkout,
    start: base,
    prepare: [
      { type: ASK },
      { press: "Enter" },
      { wait: "gives up after five tries", timeout: 20_000 },
      { wait: /\d+% \/ 200k/ },
    ],
    steps: [
      { sleep: 1500 },
      slow(NAME),
      { press: "Enter" },
      { wait: "── Release cleanup" },
      { sleep: 3000 },
      poster,
      { click: THINKING_CHIP },
      { wait: THOUGHT, gone: true },
      { sleep: 2600 },
      { click: /\d+% \/ 200k/ },
      { wait: /Session Tree/i },
      { sleep: 3200 },
      { press: "Escape" },
      { wait: /Session Tree/i, gone: true },
      { sleep: 2200 },
    ],
  },
  stills: {
    border: {
      caption:
        "The border names the session on the left; on the right are the share of the model's window it has used, the window, and the chips that condense tool output and thinking.",
      harness: "pi",
      project: "orders-api",
      setup: checkout,
      start: base,
      steps: [...named, ...asked, { wait: /\d+% \/ 200k/ }],
    },
    narrow: {
      caption:
        "A narrow terminal keeps the border whole for as long as it can: at 64 columns the name, the two chips and the share of the window all still fit.",
      harness: "pi",
      project: "orders-api",
      size: NARROW,
      setup: checkout,
      start: base,
      steps: [...named, ...asked, { wait: /\d+%/ }],
    },
    waiting: {
      caption:
        "While a tool waits on your answer the border says waiting, and the terminal's title says it to the other windows.",
      harness: "pi",
      project: "orders-api",
      setup: checkout,
      start: {
        ...base,
        args: ["-e", STAND_IN],
        turns: [
          {
            text: "The changelog is written and the tag is ready.",
            toolCall: { name: "ask_user", arguments: { question: "Send the release?" } },
          },
          { text: "The release is sent." },
        ],
      },
      steps: [
        ...named,
        { type: "Ship the release" },
        { press: "Enter" },
        { wait: "Send the release?" },
        { wait: "waiting" },
      ],
    },
    failed: {
      caption:
        "A turn that ended on an error leaves failed beside the name until the next one starts.",
      harness: "pi",
      project: "orders-api",
      setup: checkout,
      start: { ...base, turns: [{ error: "upstream refused the request" }] },
      steps: [...named, { type: ASK }, { press: "Enter" }, { wait: /failed/ }],
    },
    footer: {
      caption:
        "With the footer plugin beside it, the border also carries what the session was priced at, and the footer's line under the editor names the model, the checkout and its branch.",
      harness: "pi",
      project: "orders-api",
      setup: checkout,
      start: { ...base, plugins: ["prompt-frame", "footer"], ready: /Replay \(fixture\)/ },
      steps: [...named, ...asked, { wait: /\d+% \/ 200k/ }, { wait: "$0.42" }],
    },
  },
});
