import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { scenarios, type Step } from "@agents/drive/lib/scenario.ts";
import { WT } from "./wt.ts";

/**
 * Waits until the stand-in `wt` has made a subagent's worktree and closed that same folder, and
 * the folder is gone: the copy read clean (`vcs.status`) and was let go (`vcs.release`). A copy
 * the engine could not read is kept, and never reaches `wt close`.
 */
const agentCopyClosed: Step = {
  run: async (s) => {
    const log = join(s.runDir, "wt.log");
    const deadline = Date.now() + 30_000;
    for (;;) {
      const calls = existsSync(log) ? readFileSync(log, "utf8").split("\n") : [];
      const name = calls.map((call) => /^new (agent-\S+)/.exec(call)?.[1]).find(Boolean);
      const folder = name && join(s.runDir, "worktrees", "cwd", name);
      const isClosed = folder && calls.some((call) => call === `close -- ${folder}`);
      if (folder && isClosed && !existsSync(folder)) return;
      if (Date.now() > deadline) {
        const root = join(s.runDir, "worktrees", "cwd");
        const left = existsSync(root) ? readdirSync(root).join(", ") : "none";
        throw new Error(
          `no subagent worktree was made and closed by wt; left: ${left}; wt was called with:\n${calls.join("\n")}`,
        );
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  },
};

/** A repository with one commit, so `wt` has a branch to start from. */
const repo = (ctx: { write(rel: string, content: string): void; initRepo(): void }) => {
  ctx.initRepo();
  ctx.write("src/sync.ts", "export const retry = (n: number) => n * 2;\n");
};

export default scenarios({
  plugin: "worktree",
  harness: "claude",
  // Hermetic: its own config with this plugin alone, so nothing of the person's setup shows.
  start: { hermetic: true, plugins: ["worktree"], turns: [], bin: { wt: WT } },
  scenarios: {
    isolate: {
      about: "`claude --worktree feat` starts in the folder `wt new feat` made",
      // The folder is the run's own, so the flow ends on its path and commits no screen.
      test: "steps",
      setup: repo,
      start: {
        // `--worktree` refuses a folder not yet trusted rather than asking.
        trusted: true,
        args: ["--worktree", "feat", "--model", "haiku"],
      },
      // The banner names the folder the session runs in: `wt`'s layout, `$WT_WORKTREE_ROOT/<repo>/<name>`,
      // not Claude's own `.claude/worktrees/<name>`.
      steps: [{ wait: /\s\/\S*\/worktrees\/[^\s/]+\/feat\s*$/m, timeout: 30_000 }],
    },
    agent: {
      about:
        "a subagent isolated in a worktree that changes nothing: `wt new` makes its copy, and `wt close` takes it away when the agent ends",
      test: "steps",
      setup: repo,
      start: {
        trusted: true,
        args: ["--model", "haiku"],
        turns: [
          {
            toolCall: {
              name: "Agent",
              arguments: {
                description: "Look around",
                prompt: "Reply with the one word done.",
                subagent_type: "general-purpose",
                isolation: "worktree",
              },
            },
          },
          // The agent runs in the background, so its request and the session's next ones come in
          // no fixed order: each is answered alike, and the agent changes nothing.
          { text: "done" },
          { text: "done" },
          { text: "done" },
        ],
      },
      steps: [
        { type: "Look around in a worktree." },
        { press: "Enter" },
        { wait: /Agent "Look around" finished/, timeout: 60_000 },
        agentCopyClosed,
      ],
    },
  },
});
