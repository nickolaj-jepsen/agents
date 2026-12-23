/**
 * The checkout Claude's scenarios run in: a branch and, for the states that need one, an
 * uncommitted change, so the row has the words pi's footer reads from git. No store, no notes: the
 * scenario's fixture is the run's own folder. With it, the click that finds the row on a screen whose
 * header says the same words.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileName, serialize, STORE_DIR, type Suggestion } from "@agents/docfix/docfix.ts";
import { rowText } from "@agents/testkit/screen.ts";
import type { Step } from "@agents/testkit/scenario.ts";
import type { SetupContext } from "@agents/testkit/session.ts";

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

const DAY = "2026-11-15T10:00:00.000Z";
const SUGGESTION: Suggestion = {
  id: "readme-names-a-removed-script",
  target: "README.md",
  kind: "stale",
  claim: "The script it names was removed.",
  status: "open",
  created: DAY,
  updated: DAY,
  dismissed: "",
  sessions: ["session-1"],
  evidence: [{ at: DAY, session: "session-1", text: "README.md: no such script." }],
};

/** `checkout` with one doc suggestion waiting, in a store of its own. */
export const withSuggestion = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.write(`.agents/store/${STORE_DIR}/${fileName(SUGGESTION.id)}`, serialize(SUGGESTION));
};

/** `checkout` named to a notes store that is there and empty, as notes' own fixture makes it. */
export const withNotesStore = (ctx: SetupContext) => {
  checkout(ctx);
  ctx.write(".git/agents-store-id", "orders-api-1a2b3c4d\n");
  mkdirSync(join(ctx.runDir, "data/agents/store/orders-api-1a2b3c4d"), { recursive: true });
};

/** What a pet beside the prompt draws: six rows, eleven cells wide, as `/buddy`'s are. */
const PET = [
  "  q[###]p  ",
  "  .-----.  ",
  " ((x)v(x)) ",
  " (\\ ' ' /) ",
  "  `-m-m-'  ",
  "    Pet    ",
];

/**
 * `base` with a mod in the run's own folder that draws a pet in the
 * `BesidePrompt` cell, for `CLAUDE_CODE_PLUGIN_DIRS`: the engine gives the cell its columns out of
 * the prompt's and the footer's, and tells `PromptHint` nothing of it. `/pet` hides and shows it.
 */
export const withPet = (base: (ctx: SetupContext) => void) => (ctx: SetupContext) => {
  base(ctx);
  const write = (rel: string, text: string) => {
    const file = join(ctx.runDir, "pet", rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  write(
    ".claude-plugin/plugin.json",
    JSON.stringify({ name: "pet", version: "0.0.1", description: "A pet beside the prompt." }),
  );
  write("hooks/hooks.json", JSON.stringify({ modules: ["./register.js"] }));
  write(
    "hooks/register.js",
    `const ROWS = ${JSON.stringify(PET)};
let isShown = true;
export const register = (on) => {
  on("session.start", async ($, e, next) => {
    await $.command.register({ name: "pet", description: "Hide or show the pet" });
    return next(e);
  });
  on("command.run", { command: "pet" }, async ($) => {
    isShown = !isShown;
    await $.ui.invalidate("ui.render");
    return { text: isShown ? "The pet is back." : "The pet is gone." };
  });
  on("ui.render", { component: "BesidePrompt" }, ($, e, next) => {
    if (!isShown) return next(e);
    const { Box, Text } = $.ui.resolve(e);
    return h(Box, { flexDirection: "column", width: 11, flexShrink: 0 }, ...ROWS.map((row, i) => h(Text, { key: String(i) }, row)));
  });
};
`,
  );
};

/** A stand-in for `hunspell` that rejects `teh` and nothing else. */
export const HUNSPELL = `#!/bin/sh
for a in "$@"; do [ "$a" = -l ] && { grep -x teh || true; exit 0; }; done
while read -r word; do echo "& teh 1 0: the"; done
`;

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
