/**
 * The session's readings, measured once for both halves of the line: the share of the model's
 * window the session has used and the window itself, then what it was priced at and how fast the
 * model answered.
 *
 * The row draws them itself, and so does a frame's editor top border (`plugins/chrome`) when one is
 * installed: the border renders before the footer, so it asks here each time it draws and says
 * which of them it had room for — a border that fits only the share claims only the share, and one
 * that fits none claims none, so the row keeps whatever the border could not draw. Nothing is
 * measured twice and no reading is drawn twice: a session with no frame has no asker and the row
 * carries them all.
 *
 * The channels are the contract a frame restates in its own `pi/readings.ts` (as a reader of the
 * editor's hooks restates those), so neither app imports the other:
 *
 * ```ts
 * type ReadingsOffer = {
 *   border(): {
 *     percent?: number;
 *     window: number;
 *     meters: Meter[];
 *     /** The ids it actually drew: `context`, `cost`, `speed`. *\/
 *     drew(ids: readonly string[]): void;
 *   };
 * };
 * ```
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { formatCost } from "@agents/status/format.ts";
import type { StatsReader } from "./stats.ts";
import type { FooterState } from "./state.ts";

type ActiveModel = NonNullable<ExtensionContext["model"]>;

/** Emitted by a frame that draws the readings on its editor's top border, carrying its offer. */
export const READINGS_OFFER = "agents:footer:readings:offer";
/** Emitted at session start by a frame that may have missed the offer: answered with another. */
export const READINGS_REQUEST = "agents:footer:readings:request";

/** One reading beside the context, as the session measured it. */
export type Meter = { id: string; text: string };

/** What an editor's top border draws on its right, as the row measured it. */
export type BorderReadings = {
  percent?: number;
  window: number;
  meters: Meter[];
  /**
   * What of it the border actually drew, by the readings' ids (`context`'s and the meters'): one
   * frame's worth, and the only claim the row reads. A border that drew nothing calls it with no
   * ids, so the row is left every reading it has room for.
   */
  drew(ids: readonly string[]): void;
};

/** What a frame may use of the row's readings. */
export type ReadingsOffer = { border(): BorderReadings };

export type Readings = ReturnType<typeof createReadings>;

/** No readings drawn: a frame that drew none, and the row's first frame. */
const NONE: ReadonlySet<string> = new Set();

export const createReadings = (state: FooterState, stats: StatsReader) => {
  // What a border said it drew, and cleared by the row's render: one frame's worth of the claim.
  let claimed: ReadonlySet<string> | undefined;

  /** Cost and speed as text; `undefined` when there is nothing worth showing. */
  const meterTexts = (ctx: ExtensionContext, model: ActiveModel | undefined) => {
    const s = stats.statsFor(ctx, model);
    const paid = (model?.cost.input ?? 0) > 0 || (model?.cost.output ?? 0) > 0;
    return {
      cost: s.cost > 0 || paid ? formatCost(s.cost) : undefined,
      // The speed belongs to one reply, so off-turn it is the last number that happened rather
      // than the current one — the busiest part of the border saying nothing.
      speed:
        !ctx.isIdle() && s.speed !== undefined && Number.isFinite(s.speed) && s.speed > 0
          ? `${Math.round(s.speed)} t/s`
          : undefined,
    };
  };

  /**
   * The readings as this session has them. Nothing the host did not measure is invented: a
   * session before its first reply has no context share, and a model that charges nothing no cost.
   */
  const measure = () => {
    const ctx = state.ctx;
    const model = ctx?.model;
    const usage = ctx ? stats.contextFor(ctx, model) : undefined;
    const { cost, speed } = ctx ? meterTexts(ctx, model) : { cost: undefined, speed: undefined };
    return {
      percent: usage?.percent ?? undefined,
      window: usage?.contextWindow || model?.contextWindow || 0,
      cost,
      speed,
    };
  };

  return {
    measure,
    /** What a frame's border drew since the row last rendered, by the readings' ids. */
    claimed: (): ReadonlySet<string> => {
      const drawn = claimed ?? NONE;
      claimed = undefined;
      return drawn;
    },
    /** What a frame's border draws, and the way it says what of it landed on the screen. */
    border: (): BorderReadings => {
      const { percent, window, cost, speed } = measure();
      const meters: Meter[] = [];
      if (cost !== undefined) meters.push({ id: "cost", text: cost });
      if (speed !== undefined) meters.push({ id: "speed", text: speed });
      return {
        percent,
        window,
        meters,
        drew: (ids) => {
          claimed = new Set(ids);
        },
      };
    },
    /** A new session measures its own, and no border of the old one still speaks for it. */
    reset: () => {
      claimed = undefined;
    },
  };
};

/**
 * Offers the readings to a frame, and again whenever one asks: the two plugins load in an order
 * neither controls, and an offer a listener was not yet there for would otherwise leave the border
 * empty while the row gave its own readings away.
 */
export const publishReadings = (pi: ExtensionAPI, readings: Readings): void => {
  const offer: ReadingsOffer = { border: readings.border };
  pi.events.on(READINGS_REQUEST, () => pi.events.emit(READINGS_OFFER, offer));
  pi.on("session_start", () => {
    readings.reset();
    pi.events.emit(READINGS_OFFER, offer);
  });
  pi.on("session_shutdown", () => readings.reset());
};
