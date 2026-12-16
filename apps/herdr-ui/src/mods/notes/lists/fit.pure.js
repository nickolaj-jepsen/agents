// How many lines a text takes in a width, worked out without measuring it: a virtual list's rows
// have a size before they are drawn. The estimate is a character count, so it errs the same way
// each time: a title near the edge of a line gets the second line it may not need (a gap under it)
// and never fewer than it takes (an overlap).

/** What a character takes, in ems, on average in the UI font: measured at 0.48 to 0.5, 0.52 kept. */
export const EM = 0.52;
/** Characters a wrapped line loses at its end to the word that did not fit. */
const WRAP = 3;

/** Characters one line holds. */
const capacity = (width, size) => Math.max(8, Math.floor(width / (size * EM)));

/**
 * The lines `text` takes in `width` pixels at `size` px: one at least, `max` at most (what is
 * more is cut off, see `cutOf`).
 */
export function linesOf(text, width, size, max) {
  const cap = capacity(width, size);
  if (text.length <= cap) return 1;
  return Math.min(max, Math.ceil(text.length / (cap - WRAP)));
}

/** `text` cut with an ellipsis where `max` lines end, or whole when it fits. */
export function cutOf(text, width, size, max) {
  const room = max * (capacity(width, size) - WRAP) - 1;
  return text.length <= room ? text : `${text.slice(0, room).trimEnd()}…`;
}
