/**
 * pi's footer: the line under the prompt with the model and the effort it answers at, the checkout
 * and its branch, and the readings the session has measured — each part a control that opens the
 * canonical command, so a click and a typed one reach the same sheet.
 *
 * It is the row's own extension and needs no other: pi's stock editor above it is enough. Beside
 * `plugins/prompt-frame` the frame draws the readings on the editor's top border instead (`./pi/readings.ts`
 * offers them), and the row leaves them out, so nothing is measured or drawn twice.
 *
 * Only the session a person started draws it: a headless one (`pi -p`, RPC) shows no footer, so it
 * runs no git call and mounts nothing.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createActions, type FooterAction } from "./pi/actions.ts";
import { loadConfig, reportConfig } from "./pi/config.ts";
import { createFooter } from "./pi/footer.ts";
import { createGit } from "./pi/git.ts";
import { createReadings, publishReadings } from "./pi/readings.ts";
import { createState } from "./pi/state.ts";
import { createStats } from "./pi/stats.ts";

export default function footer(pi: ExtensionAPI) {
  // The host's own palette, watched providers, routers and short model names: read once, and a
  // typo is a notification rather than a row that breaks.
  const loaded = loadConfig();
  const state = createState();

  // Registered before the pieces, so their handlers already see the session. pi builds a fresh
  // runtime, and so a fresh instance of this, for every session.
  pi.on("session_start", (_event, ctx) => {
    state.ctx = ctx;
    state.live = ctx.mode === "tui" && ctx.hasUI;
  });

  let reported = false;
  pi.on("session_start", (_event, ctx) => {
    if (!state.live || reported) return;
    reported = true;
    reportConfig(ctx, loaded);
  });

  const git = createGit(state);
  const stats = createStats();
  const readings = createReadings(state, stats);
  // Offered before the row mounts, so a frame that loads after this one already has them.
  publishReadings(pi, readings);

  const actions = createActions(pi, state);

  /** What a control named on the row does, by the name the layout carries. */
  const controls: Record<string, FooterAction> = {
    model: actions.model,
    effort: actions.effort,
    open: actions.folder,
    git: actions.git,
    checks: () => void git.openChecks(),
  };

  createFooter(pi, state, git, stats, loaded.config, controls, readings);

  pi.on("session_shutdown", () => {
    // Until pi swaps it out, nothing asks a row whose session is gone to paint again.
    state.live = false;
    state.tui = undefined;
  });
}
