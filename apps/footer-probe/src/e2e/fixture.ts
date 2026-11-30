/**
 * A checkout with a branch and one changed file, so the label has both words to say. No store, no
 * notes: the scenario's fixture is the run's own folder.
 */
import type { SetupContext } from "@agents/drive/lib/session.ts";

export const checkout = (ctx: SetupContext) => {
  ctx.initRepo();
  ctx.write("README.md", "# footer-probe\n");
  ctx.git("add", "README.md");
  ctx.git(
    "-c",
    "user.name=e2e",
    "-c",
    "user.email=e2e@example.invalid",
    "commit",
    "-q",
    "-m",
    "add the readme",
  );
  ctx.git("checkout", "-q", "-b", "probe-footer");
  // One changed file, so the branch shows its dirty mark.
  ctx.write("README.md", "# footer-probe\n\nchanged\n");
};
