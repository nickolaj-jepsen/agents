import { scenarios } from "@agents/drive/lib/scenario.ts";
import { WT } from "./wt.ts";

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
  },
});
