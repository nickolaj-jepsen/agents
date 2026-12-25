/**
 * The checkouts the frame's scenarios run in. A fixture of its own, with git deaf to the person's
 * configuration (`FIXTURE_GIT_ENV` in the driver), so no scenario touches a real repository, hook
 * or notes store.
 */
import type { SetupContext } from "@agents/testkit/session.ts";

/** A branch whose name says what the session is doing, in a repository that is not pushed. */
export const BRANCH = "feature/frame-extract";

/** A clean repository on its own branch: the branch, and no dirty mark beside it. */
export const checkout = (ctx: SetupContext, branch = BRANCH) => {
  ctx.write("README.md", "# orders-api\n");
  ctx.initRepo();
  ctx.git("checkout", "-q", "-b", branch);
  ctx.git("add", "README.md");
  ctx.git(
    "-c",
    "user.name=Alex Example",
    "-c",
    "user.email=alex@example.invalid",
    "commit",
    "-q",
    "-m",
    "Extract the frame",
  );
};

/** One file written but not staged, and one the repository does not know: the dirty mark. */
export const dirty = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.write("README.md", "# orders-api\n\nThe retry honours Retry-After.\n");
  ctx.write("notes.txt", "call the forge about the release\n");
};

/**
 * A hermetic session with a canned reply (`turns` is what a hermetic run needs). The frame draws no
 * line of its own under the editor, so pi's own footer is there and its context meter is what says
 * the session is ready — the driver's own default.
 */
export const start = {
  hermetic: true,
  turns: [{ text: "The frame is drawn by the prompt-frame plugin." }],
};
