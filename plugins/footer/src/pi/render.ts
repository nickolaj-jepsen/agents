/**
 * Pure footer part assembly, hit-region carving and line painting for pi's footer.
 */
import { homedir } from "node:os";
import type {
  ExtensionContext,
  ReadonlyFooterDataProvider,
  Theme,
} from "@earendil-works/pi-coding-agent";
import { cellWidth, type Role, type Span } from "@agents/kit-core/lines.ts";
import { paintSpan } from "@agents/kit-core/paint/pi.ts";
import { sanitizeLabel, splitPath } from "@agents/status/format.ts";
import { layoutFooter, type FooterInput, type Part, type Region } from "@agents/status/footer.ts";
import { modelAlias, providerShortName } from "@agents/status/model-names.ts";
import { effortPart } from "@agents/status/readings.ts";
import { cacheWord } from "@agents/status/words.ts";
import { nameFor, roleFor, routedModel, type FooterConfig } from "../lib/config.ts";
import { unclaimedReadings } from "../lib/readings.ts";
import { HIT_CHECKS, type Git } from "./git.ts";
import type { Readings } from "./readings.ts";
import type { StatsReader } from "./stats.ts";

type ActiveModel = NonNullable<ExtensionContext["model"]>;
export type ThinkingLevel = Parameters<Theme["getThinkingBorderColor"]>[0];

/**
 * The checks' mark is a control of its own at the end of the branch block: its cells leave the
 * block's region and become one that opens the address, so a click on the mark and a click on the
 * branch each do what they say.
 */
export const withChecksRegion = (regions: Region[], spans: readonly Span[]): Region[] => {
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
const thinkingBorderColour = (theme: Theme, level: ThinkingLevel) => {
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

/** The provider a router model reached, when the host named the model as a router. */
const routedName = (
  ctx: ExtensionContext,
  model: ActiveModel,
  config: FooterConfig,
): string | undefined => {
  const router = config.routed.some((entry) => {
    const name = routedModel(entry);
    return name?.provider === model.provider && name.id === model.id;
  });
  if (!router) return undefined;
  const provider = answeringProvider(ctx);
  if (!provider || provider === model.provider) return undefined;
  return providerName(ctx, provider);
};

export type FooterPartsSource = {
  ctx: ExtensionContext;
  thinking: ThinkingLevel;
  footerData: ReadonlyFooterDataProvider;
  git: Pick<Git, "view">;
  stats: StatsReader;
  config: FooterConfig;
  readings: Pick<Readings, "claimed" | "measure">;
  home?: string;
};

/** The parts the footer asks the layout for. */
export const buildFooterParts = ({
  ctx,
  thinking,
  footerData,
  git,
  stats,
  config,
  readings,
  home = homedir(),
}: FooterPartsSource): FooterInput => {
  const model = ctx.model;
  const providerRaw = model ? providerName(ctx, model.provider) : undefined;
  const providerText = providerRaw === undefined ? "" : sanitizeLabel(providerRaw);
  const path = splitPath(ctx.cwd, home);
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
  const reached = model ? routedName(ctx, model, config) : undefined;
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
    provider: providerText
      ? {
          id: "model",
          text: providerText,
          short: providerShortName(providerText),
          role: roleFor(config, "provider"),
          action: "model",
        }
      : undefined,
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

/** Lays out, carves hit regions for, and paints one line of pi's footer. */
export const renderFooterLine = (
  width: number,
  theme: Theme,
  source: FooterPartsSource,
  hovered?: string,
): { line: string; regions: Region[] } => {
  const layout = layoutFooter(width, buildFooterParts(source), hovered);
  const regions = withChecksRegion(layout.regions, layout.spans);
  // The effort chip wears pi's own colour for the level, which is the colour its editor border
  // takes there, so the two read as one setting. A host that named a role for it gets that.
  const levelColour =
    source.config.roles.effort === "thinking"
      ? thinkingBorderColour(theme, source.thinking)
      : undefined;
  const paint = (span: Span): string => {
    if (span.hit !== "effort") return paintSpan(theme, span);
    // Hover is the line's own rule — the words brighten — so it wins over the level's colour,
    // while a configured non-dim role keeps its colour with bold.
    if (hovered === "effort")
      return paintSpan(theme, { ...span, role: span.role ?? "text", bold: true });
    return levelColour ? levelColour(span.text) : paintSpan(theme, span);
  };
  return { line: layout.spans.map(paint).join(""), regions };
};
