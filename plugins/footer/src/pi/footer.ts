/**
 * pi's footer: the line under the editor, with the model answering and where the session is
 * working. The parts are the row's (`@agents/status/footer.ts`); this mounts the line, follows the
 * pointer, sends a click to the action the part names, and keeps it refreshed off the render path.
 *
 * The meters live on a frame's editor top border while one draws them, and come here when it does
 * not: a dialog over the editor takes the border with it, and the context pressure does not stop
 * being true because a picker is open. A session with no frame has no border at all, and the row
 * carries every reading.
 */
import {
  createLocalBashOperations,
  type ExtensionAPI,
  type ExtensionContext,
  type ReadonlyFooterDataProvider,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import type { Region } from "@agents/status/footer.ts";
import { regionAt } from "@agents/status/line.ts";
import type { FooterConfig } from "../lib/config.ts";
import type { FooterAction } from "./actions.ts";
import { PR_COMMAND, type Git } from "./git.ts";
import type { Readings } from "./readings.ts";
import { renderFooterLine } from "./render.ts";
import type { FooterState } from "./state.ts";
import type { StatsReader } from "./stats.ts";

export { answeringProvider } from "./render.ts";

export const createFooter = (
  pi: ExtensionAPI,
  state: FooterState,
  git: Git,
  stats: StatsReader,
  config: FooterConfig,
  /** What a control named on the line does, by the name the layout carries. */
  controls: Record<string, FooterAction>,
  /** The readings the frame's border draws when there is one, and whether it drew them. */
  readings: Readings,
) => {
  let regions: Region[] = [];

  const renderLine = (
    width: number,
    theme: Theme,
    footerData: ReadonlyFooterDataProvider,
  ): string => {
    const ctx = state.ctx;
    if (!ctx) {
      regions = [];
      return "";
    }
    const rendered = renderFooterLine(
      width,
      theme,
      {
        ctx,
        thinking: ctx.thinkingLevel ?? pi.getThinkingLevel(),
        footerData,
        git,
        stats,
        config,
        readings,
      },
      state.hover,
    );
    regions = rendered.regions;
    return rendered.line;
  };

  const mount = (ctx: ExtensionContext) => {
    ctx.ui.setFooter((tui, theme, footerData: ReadonlyFooterDataProvider) => {
      state.tui = tui;
      const unsubscribe = footerData.onBranchChange(() => {
        git.schedule(0);
        tui.requestRender();
      });
      git.schedule(0);
      git.startPolling();
      // The row's own width on the last frame: the width a click on it is measured against.
      let columns = 0;
      return {
        render: (width: number) => {
          columns = width;
          return [renderLine(width, theme, footerData)];
        },
        invalidate: () => {},
        handleMouse: (event: TuiMouseEvent) => {
          if (event.type === "move") {
            state.setHover(regionAt(regions, event.x)?.id);
            return undefined;
          }
          const plain =
            event.type === "click" &&
            event.button === "left" &&
            !event.alt &&
            !event.shift &&
            !event.ctrl;
          const region = plain ? regionAt(regions, event.x) : undefined;
          const action = region ? controls[region.action] : undefined;
          if (!action) return undefined;
          // Where the click landed on the row, in the terminal's own columns: a part that opens a
          // menu stands it above the click, and keeps it inside the screen.
          const clicked = { column: event.x, columns: columns || event.width };
          void Promise.resolve()
            .then(() => action(ctx, clicked))
            .catch((error: unknown) => ctx.ui.notify(`footer: ${String(error)}`, "error"));
          return { handled: true };
        },
        dispose: () => {
          unsubscribe();
          if (state.tui === tui) state.tui = undefined;
          state.setHover(undefined);
          regions = [];
          git.dispose();
        },
      };
    });
  };

  pi.on("session_start", (_event, ctx) => {
    if (!state.live) return;
    git.start(ctx.cwd);
    mount(ctx);
  });

  const repaint = () => {
    if (!state.live) return;
    state.tui?.requestRender();
  };
  const repaintAndGit = () => {
    if (!state.live) return;
    repaint();
    git.schedule();
  };
  const rescan = () => {
    stats.reset();
    repaint();
  };

  pi.on("model_select", repaint);
  pi.on("thinking_level_select", repaint);
  pi.on("message_start", repaint);
  pi.on("message_end", repaint);
  pi.on("agent_start", repaint);
  pi.on("session_info_changed", repaint);
  pi.on("turn_end", repaintAndGit);
  pi.on("agent_end", repaintAndGit);
  pi.on("session_compact", rescan);
  pi.on("session_tree", rescan);

  // Once the command is done: a lookup while `gh pr create` still runs finds nothing.
  pi.on("tool_result", (event) => {
    if (!state.live) return;
    const input = event.input as { command?: unknown } | undefined;
    if (event.toolName === "bash" && typeof input?.command === "string")
      if (PR_COMMAND.test(input.command)) git.markPrDirty();
  });
  pi.on("tool_execution_end", repaintAndGit);

  // `user_bash` fires before a `!command` runs and nothing fires after it, so the refresh rides on
  // the operations that run it: git status and a pull-request lookup a keystroke later would
  // otherwise describe the checkout as it was.
  const bash = createLocalBashOperations();
  pi.on("user_bash", (event) => {
    if (!state.live) return;
    const prCommand = PR_COMMAND.test(event.command);
    return {
      operations: {
        exec: async (command, cwd, options) => {
          try {
            return await bash.exec(command, cwd, options);
          } finally {
            if (prCommand) git.markPrDirty();
            repaint();
            git.schedule(0);
          }
        },
      },
    };
  });

  pi.on("session_shutdown", () => {
    state.setHover(undefined);
    git.dispose();
    regions = [];
  });
};
