/**
 * What the row draws of the session's readings, once a frame's editor top border has said what it
 * drew. The readings are measured once (`./readings.ts`); a border takes what it has room for and
 * claims it, and everything it left out is the row's — so a session whose frame is too narrow for a
 * reading, that has no model to measure it against, or whose border a dialog took away still shows
 * the reading wherever the row's own ladder keeps room for it.
 *
 * Pure: the words, the ladder and the thresholds are `@agents/status`' own, so a spec can pin what
 * the row keeps at 70 columns without a terminal, and a reading the host did not measure stays
 * absent rather than drawn as a zero.
 */
import type { Part } from "@agents/status/line.ts";
import { contextPart } from "@agents/status/readings.ts";

/** The session's readings, as the host measured them: `undefined` for one it did not. */
export type Measured = {
  /** The share of the model's window in use, and the window itself: absent before a measurement. */
  percent?: number;
  window: number;
  /** What the session was priced at, as text. */
  cost?: string;
  /** How fast the model answered, while a reply runs. */
  speed?: string;
};

/** The ids the readings are claimed by, the same ones the layout carries. */
export const READING_IDS = ["context", "cost", "speed"] as const;

export type ReadingId = (typeof READING_IDS)[number];

/** What the row draws under its own rules: the context pill, and the two meters as parts. */
export type RowReadings = {
  /** The share of the window and the window itself, beside the meters. */
  context: Part | undefined;
  cost: Part | undefined;
  speed: Part | undefined;
};

/**
 * The readings the row draws: every one a frame's border did not claim. The window comes with the
 * share and gives way by the shared ladder, so a `42% / 200k` here and a `42% / 200k` on a border
 * are the same reading, and one the host did not measure is absent at either site.
 */
export const unclaimedReadings = (
  measured: Measured,
  /** What a frame's border drew since the row last rendered, by the readings' ids. */
  claimed: ReadonlySet<string>,
): RowReadings => ({
  context: claimed.has("context") ? undefined : contextPart(measured.percent, measured.window),
  cost:
    measured.cost !== undefined && !claimed.has("cost")
      ? { id: "cost", text: measured.cost }
      : undefined,
  speed:
    measured.speed !== undefined && !claimed.has("speed")
      ? { id: "speed", text: measured.speed }
      : undefined,
});
