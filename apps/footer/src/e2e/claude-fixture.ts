/**
 * The checkout Claude's scenarios run in: a branch and, for the states that need one, an
 * uncommitted change, so the row has the words pi's footer reads from git. No store, no notes: the
 * scenario's fixture is the run's own folder. With it, the click that finds the row on a screen whose
 * header says the same words.
 */
import { rowText } from "@agents/drive/lib/screen.ts";
import type { Step } from "@agents/drive/lib/scenario.ts";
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

/**
 * Clicks the lowest row of the screen that holds `needle`, which is the footer's row even when the
 * header shows the same path: a cell is read from the row's own cells, so a wide character counts
 * for the two it takes.
 */
export const clickRow = (needle: string): Step => ({
  run: async (session) => {
    // The branch arrives after the checkout and shifts its right-aligned click target.
    if (needle === "cwd" || needle === "footer-row") await session.wait("footer-row");
    const grid = await session.term.grid();
    for (let y = grid.length - 1; y >= 0; y--) {
      const row = rowText(grid[y] ?? []);
      const at = row.text.indexOf(needle);
      if (at < 0) continue;
      const x = row.at[at + Math.floor(needle.length / 2)] ?? 0;
      await session.term.click(x, y);
      await session.settle(300, 4000);
      return;
    }
    throw new Error(`no row holds "${needle}"`);
  },
});
