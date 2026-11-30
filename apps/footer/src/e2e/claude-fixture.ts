/**
 * The checkout Claude's scenarios run in: a branch and, for the states that need one, an
 * uncommitted change, so the row has the words pi's footer reads from git. No store, no notes: the
 * scenario's fixture is the run's own folder.
 */
import type { SetupContext } from "@agents/drive/lib/session.ts";

const commit = (ctx: SetupContext, message: string) =>
  ctx.git(
    "-c",
    "user.name=e2e",
    "-c",
    "user.email=e2e@example.invalid",
    "commit",
    "-q",
    "-m",
    message,
  );

/** A clean repository on `footer-row`, one commit deep. */
export const checkout = (ctx: SetupContext) => {
  ctx.initRepo();
  ctx.write("README.md", "# footer-row\n");
  ctx.git("add", "README.md");
  commit(ctx, "add the readme");
  ctx.git("checkout", "-q", "-b", "footer-row");
};

/** The same, with one changed file, so the branch shows its dirty mark. */
export const dirty = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.write("README.md", "# footer-row\n\nchanged\n");
};

/**
 * A branch whose name is long and wide: the row has to give its words away at every size without
 * running past the edge or cutting a wide character in half.
 */
export const longBranch = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.git("checkout", "-q", "-b", "feature/会话-长分支-名字-with-a-long-latin-tail");
};
