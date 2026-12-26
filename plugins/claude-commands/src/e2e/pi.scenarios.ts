import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { region } from "@agents/testkit/screen.ts";
import { scenarios } from "@agents/testkit/scenario.ts";

const STASH_DRAFT =
  "Refactor the sync worker so a failed upload retries with backoff, and add a test for the fifth failure";

const REASONING_ENV = { FIXTURE_MODEL: JSON.stringify({ reasoning: true }) };

export default scenarios({
  plugin: "claude-commands",
  harness: "pi",
  start: {
    hermetic: true,
    turns: [{ text: "Reviewed." }],
    plugins: ["claude-commands"],
  },
  scenarios: {
    inline: {
      about: "pi's skill menu inside a draft, with more matches than fit",
      start: { args: ["--skill", "./skills"] },
      test: "steps",
      setup(ctx) {
        for (const suffix of ["api", "cache", "client", "docs", "logs", "tests", "worker"]) {
          const name = "review-" + suffix;
          const dir = join(ctx.cwd, "skills", name);
          mkdirSync(dir, { recursive: true });
          writeFileSync(
            join(dir, "SKILL.md"),
            `---\nname: ${name}\ndescription: Check the ${suffix} for regressions in the 東京 deployment before releasing the next version.\n---\nReview it.\n`,
          );
        }
      },
      steps: [{ type: "Please /rev" }, { wait: "/review-api" }],
    },
    dismiss: {
      from: "inline",
      about: "No matches close the menu, and a leading slash still offers pi commands",
      test: "steps",
      steps: [
        { type: "zzz" },
        { wait: "/review-api", gone: true },
        { press: "Ctrl+u" },
        { type: "/mod" },
        { wait: "model" },
      ],
    },
    "prompt-frame": {
      from: "inline",
      about: "prompt-frame's editor opens the same skill menu and Escape dismisses it",
      start: { plugins: ["prompt-frame", "claude-commands"] },
      test: "steps",
      steps: [{ press: "Escape" }, { wait: "/review-api", gone: true }, { wait: "Please /rev" }],
    },
    accept: {
      from: "inline",
      about: "Tab inserts a short skill name without submitting the draft",
      test: "steps",
      steps: [
        { type: "iew-wo" },
        { wait: "/review-worker" },
        { press: "Tab" },
        { type: "now" },
        { wait: "Please /review-worker now" },
      ],
    },
    inlineSubmit: {
      from: "accept",
      about: "Submitting a draft with an inline /skill-name expands the skill and sends it",
      test: "steps",
      steps: [{ press: "Enter" }, { wait: "Reviewed.", timeout: 20_000 }],
    },
    stashed: {
      about: "ctrl+s parks a long draft in the dim widget line above the editor",
      region: region.rows("stashed (ctrl+s restores):", "stashed (ctrl+s restores):"),
      steps: [
        { type: STASH_DRAFT },
        { press: "Ctrl+s" },
        { wait: "stashed (ctrl+s restores): Refactor the sync worker" },
      ],
    },
    stashFlow: {
      from: "stashed",
      about: "ctrl+s swaps drafts and submitting a prompt restores the stashed draft",
      test: "steps",
      steps: [
        { type: "Second draft" },
        { press: "Ctrl+s" },
        { wait: "stashed (ctrl+s restores): Second draft" },
        { wait: "Refactor the sync worker" },
        { press: "Ctrl+u" },
        { type: "Quick question" },
        { press: "Enter" },
        { wait: "Reviewed.", timeout: 20_000 },
        { wait: "stashed (ctrl+s restores):", gone: true },
        { wait: "Second draft" },
      ],
    },
    effort: {
      about: "/effort reports levels, sets a supported level, and refuses an unsupported one",
      fresh: true,
      start: { env: REASONING_ENV },
      test: "steps",
      steps: [
        { type: "/effort" },
        { press: "Enter" },
        { wait: /Effort: \w+ \(allowed: / },
        { type: "/effort high" },
        { press: "Enter" },
        { wait: "Effort: high" },
        { type: "/effort turbo" },
        { press: "Enter" },
        { wait: 'No "turbo" effort on this model.' },
      ],
    },
    clearPreserves: {
      about: "/clear starts a fresh session while keeping thinking effort and the stashed draft",
      fresh: true,
      start: { env: REASONING_ENV },
      test: "steps",
      steps: [
        { type: "/effort high" },
        { press: "Enter" },
        { wait: "Effort: high" },
        { type: "Survives clear" },
        { press: "Ctrl+s" },
        { wait: "stashed (ctrl+s restores): Survives clear" },
        { type: "/clear" },
        { press: "Enter" },
        { wait: "Effort: high", gone: true },
        { wait: "stashed (ctrl+s restores): Survives clear" },
        { type: "/effort" },
        { press: "Enter" },
        { wait: "Effort: high (allowed:" },
        { press: "Ctrl+s" },
        { wait: "stashed (ctrl+s restores):", gone: true },
        { wait: "Survives clear" },
      ],
    },
  },
});
