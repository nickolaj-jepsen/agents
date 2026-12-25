/**
 * The readings the editor's top border draws on its right: the share of the model's window the
 * session has used and the window itself, then what it was priced at and how fast the model
 * answered.
 *
 * They are measured once, by the footer (`plugins/footer`), and asked for here each time the border
 * draws. The border then says what of them it had room for — its row is all-or-nothing per level,
 * and a level that does not fit leaves the reading to the footer's own row, which is narrower. The
 * channels and the shape are that app's contract, shared in `@agents/status/channel.ts` so
 * neither app imports the other.
 *
 * A session with no footer has no one to ask, and the border takes the one reading an editor can
 * read itself — the share of the window — rather than leaving its right-hand side blank. There is
 * no second poller either way: git, the cost and the speed are the footer's alone.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  READINGS_OFFER,
  READINGS_REQUEST,
  type BorderReadings,
  type ReadingsOffer,
} from "@agents/status/channel.ts";
import type { ChromeState } from "./state.ts";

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
