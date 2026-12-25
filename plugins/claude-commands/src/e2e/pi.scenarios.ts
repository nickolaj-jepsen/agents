import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scenarios } from "@agents/testkit/scenario.ts";

export default scenarios({
  plugin: "claude-commands",
  harness: "pi",
  start: {
    hermetic: true,
    turns: [{ text: "Reviewed." }],
    plugins: ["claude-commands"],
    args: ["--skill", "./skills"],
  },
  scenarios: {
    inline: {
      about: "pi's skill menu inside a draft, with more matches than fit",
      extreme: true,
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
  },
});
