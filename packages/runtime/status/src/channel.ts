/**
 * The channel the footer (`plugins/footer`) offers its readings on and the frame's editor border
 * (`plugins/prompt-frame`) asks for them over. The two plugins meet only here, so neither imports the
 * other: the event names and the shape of the offer are their one contract.
 */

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
   * leaves those out of the same frame and keeps whatever the border could not fit. Called once for
   * each draw, with no ids when nothing fitted. The footer always supplies it; a border reads it as
   * optional, so a reading source with no row to keep the claim for may leave it out.
   */
  drew?(ids: readonly string[]): void;
};

/** What a frame may use of the footer's readings. */
export type ReadingsOffer = { border(): BorderReadings };
