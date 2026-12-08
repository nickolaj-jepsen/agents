import type { Turn } from "@agents/drive/lib/harness.ts";
import type { Step } from "@agents/drive/lib/scenario.ts";
import type { Size } from "@agents/drive/lib/session.ts";
import { poster, site, slow, type SiteScenario } from "@agents/drive/lib/site.ts";
import { clickRow } from "./claude-fixture.ts";
import { checkout, dirty, GH_CHECKS_FAILING, GH_NONE, merging } from "./fixture.ts";

const ASK = "How does the worker retry a failed upload?";
const REPLY =
  "The worker honours Retry-After, doubles the delay from one second and gives up after five tries.";

/** One reply; in pi, where a canned turn says what it used, it fills 42% of the model's window. */
const turns: Turn[] = [{ text: REPLY, usage: { input: 84_000, output: 320, cost: 0.4213 } }];

/** The model's id, as Claude's row says it; the header above the transcript gives its name. */
const CLAUDE_MODEL = "claude-sonnet-5-5";
/** The replay model's name in pi's row, which is also what says the prompt is ready. */
const PI_MODEL = "Replay (fixture)";
/** pi's effort chip: the nerd-font bolt and the level. */
const PI_EFFORT = "\uf0e7 medium";

/** A checkout with an uncommitted change, so the branch carries its marks. */
const scene = { project: "orders-api", setup: dirty } satisfies Partial<SiteScenario>;

/**
 * `gh` finds no pull request unless a still stands one in: no recording reaches GitHub. Claude's
 * reply reports a cache write, so the host sees a cache that holds and the row has no `cache cold`.
 */
const claude = {
  hermetic: true,
  plugins: ["footer"],
  turns: [{ text: REPLY, usage: { cacheWrite: 2000 } }],
  bin: { gh: GH_NONE },
};
/** The row alone, over pi's own editor; a model that reasons, so the effort chip is drawn. */
const pi = {
  hermetic: true,
  plugins: ["footer"],
  turns,
  bin: { gh: GH_NONE },
  ready: /Replay \(fixture\)/,
  env: { FIXTURE_MODEL: JSON.stringify({ reasoning: true }) },
};

/** The row with its model, which a slow runner takes a while to read from the engine. */
const UP: Step = { wait: CLAUDE_MODEL, timeout: 40_000 };
/** The reply wraps in a narrow terminal, so its last two words are what is waited for. */
const asked: Step[] = [{ type: ASK }, { press: "Enter" }, { wait: "five tries" }];

/** A terminal narrow enough that the line has to choose, and that a home-page tile holds whole. */
const NARROW: Size = [64, 18];

export default site({
  plugin: "footer",
  demo: [
    {
      caption:
        "The line under the prompt names the model, the checkout and its branch, and after a reply the effort, the share of the window used and the cost. A click on the effort or the model opens Claude Code's own picker.",
      ...scene,
      start: claude,
      steps: [
        UP,
        { sleep: 1500 },
        slow(ASK),
        { press: "Enter" },
        { wait: "gives up after five tries", timeout: 20_000 },
        { wait: "medium" },
        { sleep: 3000 },
        poster,
        clickRow("medium"),
        { wait: "Effort" },
        { sleep: 3000 },
        { press: "Escape" },
        { sleep: 1500 },
        clickRow(CLAUDE_MODEL),
        { wait: "Select model" },
        { sleep: 3200 },
        { press: "Escape" },
        { sleep: 2200 },
      ],
    },
    {
      harness: "pi",
      caption:
        "pi's footer becomes the same line, with the provider in front. A click on the model opens pi's picker, and one on the effort chip moves pi's thinking level.",
      ...scene,
      start: pi,
      steps: [
        { sleep: 1500 },
        slow(ASK),
        { press: "Enter" },
        { wait: "gives up after five tries", timeout: 20_000 },
        { wait: "$0.42" },
        { sleep: 3000 },
        poster,
        { click: PI_MODEL },
        { wait: "Model Name:" },
        { sleep: 3000 },
        { press: "Escape" },
        { wait: "Model Name:", gone: true },
        { sleep: 1500 },
        { click: PI_EFFORT },
        { wait: "Thinking level: high" },
        { sleep: 2800 },
      ],
    },
  ],
  stills: {
    row: {
      caption:
        "After a reply: the model and its effort on the left with the share of the window and the cost, the checkout and its branch on the right, the branch marked for an uncommitted change.",
      ...scene,
      start: claude,
      steps: [UP, ...asked, { wait: "medium" }],
    },
    model: {
      caption:
        "A click on the model runs /model, Claude Code's own picker, over the session it was clicked in.",
      ...scene,
      start: claude,
      steps: [UP, ...asked, { wait: "medium" }, clickRow(CLAUDE_MODEL), { wait: "Select model" }],
    },
    checks: {
      caption:
        "A branch with a pull request carries its glyph and its checks: one failed here, and two of the three are done.",
      project: "orders-api",
      setup: (ctx) => checkout(ctx),
      start: { ...claude, bin: { gh: GH_CHECKS_FAILING } },
      steps: [UP, ...asked, { wait: /✗1 2\/3/, timeout: 20_000 }],
    },
    narrow: {
      caption:
        "A narrow line gives its parts away in order: the effort and the readings go, and the model, the checkout and its branch stay.",
      ...scene,
      size: NARROW,
      start: claude,
      steps: [UP, ...asked, { sleep: 1500 }],
    },
    pi: {
      caption:
        "The same line in pi, which reports more: the provider in front of the model, and untracked files beside the branch's uncommitted change.",
      harness: "pi",
      ...scene,
      start: pi,
      steps: [...asked, { wait: "$0.42" }],
    },
    "pi-narrow": {
      caption:
        "pi's line at the same width: the provider and the readings have gone, the model and the branch have not.",
      harness: "pi",
      ...scene,
      // pi's transcript starts at the top, so the rows a reply leaves empty are left out.
      size: [NARROW[0], 12],
      start: pi,
      steps: [...asked, { sleep: 1000 }],
    },
    merging: {
      caption:
        "A merge stopped on a conflict: the branch names the operation it is in the middle of and counts the conflicts.",
      harness: "pi",
      project: "orders-api",
      setup: merging,
      start: {
        ...pi,
        turns: [
          {
            text: "On README.md: both branches rewrote the retry line. Keep one of them, then `git merge --continue`.",
          },
        ],
      },
      steps: [
        { wait: "merge ~1" },
        { type: "Where did the merge stop?" },
        { press: "Enter" },
        { wait: "merge --continue" },
      ],
    },
  },
});
