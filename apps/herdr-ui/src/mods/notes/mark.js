// Where a search's words sit in the note being read, for the reader to paint behind them. Pure:
// `main.js` draws what this answers, and `notes-search.spec.ts` holds it.

/**
 * The `[start, end)` UTF-16 ranges of `query` in `text`, in order, without overlap. The query is
 * trimmed and matched without regard to case, as the search that found the note matched it; an
 * empty query has none.
 */
export function matchRanges(text, query) {
  const needle = (query ?? "").trim().toLowerCase();
  if (!needle || !text) return [];
  // `toLowerCase` can change a string's length (`İ`); a text that does would put every later range
  // off, so it is searched as it is, and a letter that folds differently simply does not match.
  const hay = text.toLowerCase().length === text.length ? text.toLowerCase() : text;
  const ranges = [];
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length))
    ranges.push({ start: at, end: at + needle.length });
  return ranges;
}
