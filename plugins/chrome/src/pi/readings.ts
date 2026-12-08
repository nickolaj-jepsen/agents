/**
 * The readings the editor's top border draws on its right: the share of the model's window the
 * session has used and the window itself, then what it was priced at and how fast the model
 * answered.
 *
 * They are measured once, by the footer (`plugins/footer`), and asked for here each time the border
 * draws. The border then says what of them it had room for — its row is all-or-nothing per level,
 * and a level that does not fit leaves the reading to the footer's own row, which is narrower. The
 * channels and the shape are that app's contract, restated here the way a reader of the editor's
 * hooks restates those, so neither app imports the other.
 *
 * A session with no footer has no one to ask, and the border takes the one reading an editor can
 * read itself — the share of the window — rather than leaving its right-hand side blank. There is
 * no second poller either way: git, the cost and the speed are the footer's alone.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ChromeState } from "./state.ts";

/** Emitted by the footer for a frame that draws its readings, carrying its offer. */
export const READINGS_OFFER = "agents:footer:readings:offer";
/** Emitted at session start by a frame that may have missed the offer: answered with another. */
export const READINGS_REQUEST = "agents:footer:readings:request";

/** One reading beside the context, as the footer measured it. */
export type Meter = { id: string; text: string };

/** What the border draws on its right. `percent` is absent until the host has measured one. */
export type BorderReadings = {
  percent?: number;
  window: number;
  meters: Meter[];
  /**
   * What of it the border drew, by the readings' ids (`context`'s and the meters'): the footer
   * leaves those out of the same frame and keeps whatever this border could not fit. Called once
   * for each draw, with no ids when nothing fitted.
   */
  drew?(ids: readonly string[]): void;
};

/** What a frame may use of the footer's readings. */
export type ReadingsOffer = { border(): BorderReadings };

export type Readings = ReturnType<typeof createReadings>;

export const createReadings = (pi: ExtensionAPI, state: ChromeState) => {
  let offer: ReadingsOffer | undefined;

  // The footer offers at its own session start and again whenever a frame asks, so load order and
  // a `/reload` of either alone leave the border with the row's readings.
  pi.events.on(READINGS_OFFER, (event) => {
    const candidate = event as ReadingsOffer | undefined;
    if (typeof candidate?.border !== "function") return;
    offer = candidate;
    state.tui?.requestRender();
  });
  pi.on("session_start", () => pi.events.emit(READINGS_REQUEST, undefined));
  pi.on("session_shutdown", () => {
    // The offer belongs to the session that made it; the next one offers its own.
    offer = undefined;
  });

  return {
    /** What the border draws, and the ask that tells the footer it is drawing it. */
    forBorder: (): BorderReadings => {
      if (offer) {
        try {
          return offer.border();
        } catch {
          // A footer that cannot answer leaves the border its own reading rather than a blank one.
        }
      }
      const ctx = state.ctx;
      const usage = ctx?.getContextUsage();
      return {
        percent: usage?.percent ?? undefined,
        window: usage?.contextWindow || ctx?.model?.contextWindow || 0,
        meters: [],
      };
    },
  };
};
