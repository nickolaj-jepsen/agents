/**
 * pi's footer: the line under the editor, with the model answering and where the session is
 * working. The parts are the row's (`@agents/status/footer.ts`); this finds the words and paints
 * them, follows the pointer and sends a click to the action the part names.
 *
 * The meters live on a frame's editor top border while one draws them, and come here when it does
 * not: a dialog over the editor takes the border with it, and the context pressure does not stop
 * being true because a picker is open. A session with no frame has no border at all, and the row
 * carries every reading.
 */
import { homedir } from "node:os";
import {
  createLocalBashOperations,
  type ExtensionAPI,
  type ExtensionContext,
  type ReadonlyFooterDataProvider,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { cellWidth, type Role, type Span } from "@agents/kit-core/lines.ts";
import { paintSpan } from "@agents/kit-core/paint/pi.ts";
import { nameFor, roleFor, routedModel } from "../lib/config.ts";
import type { FooterConfig } from "../lib/config.ts";
import { sanitizeLabel, splitPath } from "@agents/status/format.ts";
import { layoutFooter, type FooterInput, type Part, type Region } from "@agents/status/footer.ts";
import { regionAt } from "@agents/status/line.ts";
import { effortPart } from "@agents/status/readings.ts";
import { unclaimedReadings } from "../lib/readings.ts";
import { modelAlias, providerShortName } from "@agents/status/model-names.ts";
import { cacheWord } from "@agents/status/words.ts";
import type { FooterAction } from "./actions.ts";
import { HIT_CHECKS, PR_COMMAND, type Git } from "./git.ts";
import type { Readings } from "./readings.ts";
import type { StatsReader } from "./stats.ts";
import type { FooterState } from "./state.ts";

type ActiveModel = NonNullable<ExtensionContext["model"]>;

/**
 * The checks' mark is a control of its own at the end of the branch block: its cells leave the
 * block's region and become one that opens the address, so a click on the mark and a click on the
 * branch each do what they say.
 */
const withChecksRegion = (regions: Region[], spans: readonly Span[]): Region[] => {
  let x = 0;
  let start = -1;
  let end = -1;
  for (const span of spans) {
    const width = cellWidth(span.text);
    // The mark may be several spans side by side: one control from its first cell to its last.
    if (span.hit === HIT_CHECKS) {
      if (start < 0) start = x;
      end = x + width;
    }
    x += width;
  }
  if (start < 0) return regions;
  const block = regions.find((r) => r.action === "git" && r.x0 <= start && r.x1 > start);
  if (!block) return regions;
  return [
    ...regions.map((r) => (r === block ? { ...r, x1: start } : r)),
    { x0: start, x1: Math.min(block.x1, end), id: HIT_CHECKS, action: HIT_CHECKS },
  ].sort((a, b) => a.x0 - b.x0);
};

/** pi's colour for a thinking level, as its editor border paints it; the text is left uncoloured on error. */
const thinkingBorderColour = (
  theme: Theme,
  level: Parameters<Theme["getThinkingBorderColor"]>[0],
) => {
  try {
    return theme.getThinkingBorderColor(level);
  } catch {
    return undefined;
  }
};

const providerName = (ctx: ExtensionContext, provider: string) => {
  try {
    return ctx.modelRegistry.getProviderDisplayName(provider);
  } catch {
    return undefined;
  }
};

/** The physical provider behind the session's last reply, which a router's own name hides. */
export const answeringProvider = (ctx: ExtensionContext): string | undefined => {
  const branch = ctx.sessionManager.getBranch();
  for (let i = branch.length - 1; i >= 0; i--) {
    const entry = branch[i];
    if (entry?.type !== "message" || entry.message.role !== "assistant") continue;
    if (entry.message.stopReason === "error" || entry.message.stopReason === "aborted") continue;
    return entry.message.provider;
  }
  return undefined;
};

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

  /** The provider a router model reached, when the host named the model as a router. */
  const routedName = (ctx: ExtensionContext, model: ActiveModel): string | undefined => {
    const router = config.routed.some((entry) => {
      const name = routedModel(entry);
      return name?.provider === model.provider && name.id === model.id;
    });
    if (!router) return undefined;
    const provider = answeringProvider(ctx);
    if (!provider || provider === model.provider) return undefined;
    return providerName(ctx, provider);
  };

  /** The parts the footer asks the layout for. */
  const partsFor = (ctx: ExtensionContext, footerData: ReadonlyFooterDataProvider): FooterInput => {
    const model = ctx.model;
    const thinking = ctx.thinkingLevel ?? pi.getThinkingLevel();
    const provider = model ? providerName(ctx, model.provider) : undefined;
    const path = splitPath(ctx.cwd, homedir());
    const s = stats.statsFor(ctx, model);

    // A cache that is no longer holding is worth a word; a rate that is fine is not.
    const cache = cacheWord({ hitPercent: s.cacheHit });
    const alarms: Part[] = cache ? [cache] : [];
    // A frame's border draws what it has room for and says which readings it drew; the rest are the
    // row's, drawn by the shared ladder, so a reading is never lost because a border could not fit
    // it and never drawn twice.
    const claimed = readings.claimed();
    const measured = readings.measure();
    const { context, cost, speed } = unclaimedReadings(measured, claimed);
    // A catalogue's model name and a provider's display name are somebody else's text: sanitised
    // here, since the row is where they land.
    const reached = model ? routedName(ctx, model) : undefined;
    const modelText = model
      ? sanitizeLabel(`${model.name || model.id}${reached ? ` (${reached})` : ""}`)
      : "no model";

    const statuses = [...footerData.getExtensionStatuses()]
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([, text], index) => {
        const plain = sanitizeLabel(text);
        return plain ? [{ id: `status-${index}`, text: plain, role: "dim" as const }] : [];
      });

    return {
      // One phrase, one target: the provider and the model open the picker and light together.
      provider:
        provider === undefined
          ? undefined
          : {
              id: "model",
              text: sanitizeLabel(provider),
              short: providerShortName(sanitizeLabel(provider)),
              role: roleFor(config, "provider"),
              action: "model",
            },
      model: {
        id: "model",
        text: modelText,
        // The squeezed form is sized to the row, so it is measured in cells: a catalogue name or a
        // host's own alias carries no control character into it either.
        ...(model
          ? { short: sanitizeLabel(nameFor(config, { id: model.id }, modelAlias(model))) }
          : {}),
        // A provider whose spend the person watches is the one word on the line in alarm colour.
        role: model && config.watched.includes(model.provider) ? "error" : roleFor(config, "model"),
        bold: true,
        action: "model",
      },
      // The effort is the editor border's own level, named. Its colour is the border's too, unless
      // the host named a role for it, and then the painter below resolves it.
      effort:
        model?.reasoning && thinking
          ? effortPart(thinking, {
              ...(roleFor(config, "effort") === "thinking"
                ? {}
                : { role: roleFor(config, "effort") as Role }),
              action: "effort",
            })
          : undefined,
      statuses,
      alarms,
      // The share of the window sits where the shared ladder puts it, with the window itself: a row
      // with no border above it and a row whose border a dialog took away both carry the reading.
      ...(context ? { readings: [context] } : {}),
      cost,
      speed,
      path: {
        id: "path",
        text: path.parent + path.name,
        // The last segment names the worktree or checkout, so it is the part that reads, and the
        // one a narrow line keeps.
        short: path.name,
        // The checkout's own name reads in any palette, so the squeezed form is never the road's
        // dim colour.
        role: "text",
        spans: [
          { text: path.parent, role: roleFor(config, "path") },
          { text: path.name, role: "text" },
        ],
        action: "open",
      },
      git: (mode) => {
        const part = git.view(mode);
        // One target for the whole block: a click anywhere on the branch, its status or the pull
        // request glyph invokes /git.
        return part ? { ...part, action: "git" } : null;
      },
    };
  };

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
    const layout = layoutFooter(width, partsFor(ctx, footerData), state.hover);
    regions = withChecksRegion(layout.regions, layout.spans);
    // The effort chip wears pi's own colour for the level, which is the colour its editor border
    // takes there, so the two read as one setting. A host that named a role for it gets that.
    const thinking = ctx.thinkingLevel ?? pi.getThinkingLevel();
    const levelColour =
      config.roles.effort === "thinking" ? thinkingBorderColour(theme, thinking) : undefined;
    const paint = (span: Span): string => {
      if (span.hit !== "effort") return paintSpan(theme, span);
      // Hover is the line's own rule — the words brighten — so it wins over the level's colour.
      if (state.hover === "effort")
        return paintSpan(theme, { text: span.text, role: "text", bold: true });
      return levelColour ? levelColour(span.text) : paintSpan(theme, span);
    };
    return layout.spans.map(paint).join("");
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
          // menu stands it under the click, and keeps it inside the screen.
          const clicked = { column: event.x, columns: columns || event.width };
          void Promise.resolve()
            .then(() => action(ctx, clicked))
            .catch((error: unknown) => ctx.ui.notify(`chrome: ${String(error)}`, "error"));
          return { handled: true };
        },
        dispose: () => {
          unsubscribe();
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
    git.dispose();
    regions = [];
  });
};
