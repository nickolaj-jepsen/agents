import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "@agents/drive/lib/packages.ts";
import { scenarios } from "@agents/drive/lib/scenario.ts";
import type { Region } from "@agents/drive/lib/screen.ts";
import type { SetupContext } from "@agents/drive/lib/session.ts";

/** The command this checkout builds, run by Claude from its `statusLine` setting. */
const COMMAND = join(repoRoot, "apps", "claude-footer", "dist", "bin.js");

/**
 * The project's own settings, which is where a checkout configures the status line: the session is
 * hermetic, so nothing of the person's `~/.claude` decides what is drawn, and the command is the
 * one this checkout built.
 */
const statusLine = (ctx: SetupContext, config?: string) => {
  // The configuration travels in the command's own environment, which is how a machine points a
  // profile at its file: nothing about the row is passed through the command's output.
  const env = config === undefined ? "" : `CLAUDE_FOOTER_CONFIG=${config} `;
  ctx.write(
    ".claude/settings.json",
    `${JSON.stringify({ statusLine: { type: "command", command: `${env}${process.execPath} ${COMMAND}` } }, null, 2)}\n`,
  );
};

/** A machine's own words, written where the session's command can read them. */
const machineConfig = (ctx: SetupContext, value: Record<string, unknown>) => {
  const file = join(ctx.runDir, "claude-footer.json");
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
};

/** A repository whose branch says where the session is, and a commit to sit on. */
const repo = (ctx: SetupContext) => {
  ctx.initRepo();
  ctx.git("checkout", "-q", "-b", "footer-fixture");
};

/** The row Claude draws the status line on: two rows above the bottom of the screen. */
const statusRow: Region = (grid) => ({
  x: 0,
  y: Math.max(0, grid.length - 2),
  w: grid[0]?.length ?? 0,
  h: 1,
});

export default scenarios({
  plugin: "claude-footer",
  harness: "claude",
  // No mods at all: this is Claude's own status line, and the command is the whole of the plugin.
  start: { hermetic: true, plugins: [], turns: [] },
  region: statusRow,
  // A run's folder is its own: the path says which run, not what the line is about.
  mask: [{ pattern: /default-[A-Za-z0-9]+/g, with: "default-<run>" }],
  scenarios: {
    installed: {
      about:
        "the native status line, configured in the project's settings: the model and its effort, the cost so far, and the checkout with its branch and its marks",
      setup: (ctx) => {
        statusLine(ctx);
        repo(ctx);
      },
      size: [160, 45],
      // The row is Claude's to place; this is a word only this command's git block draws, so it
      // says the line is up whatever width the session was started at.
      steps: [{ wait: "footer-fixture" }],
    },
    configured: {
      about:
        "the machine's own words: the profile badge it configured, leading the model — the neutral row is the one beside it",
      setup: (ctx) => {
        statusLine(ctx, machineConfig(ctx, { profile: "work", fast: true, limits: { warn: 70 } }));
        repo(ctx);
      },
      size: [160, 45],
      steps: [{ wait: "work  Sonnet 5.5" }, { wait: "footer-fixture" }],
    },
    "no-repository": {
      about: "a folder that is no repository: the model and the path, and no branch to draw",
      setup: (ctx) => {
        statusLine(ctx);
        // No `initRepo`: a plain folder, which is where a session can start without a checkout.
      },
      size: [160, 45],
      // A cost is the one thing Claude's own chrome never draws on that row.
      steps: [{ wait: "$0.00" }],
    },
  },
});
