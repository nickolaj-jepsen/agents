/** The shorthand this package needs; the registry and the peer list are its only readers. */

/** `text` cut to `max` characters, the last one an ellipsis. */
export const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;
