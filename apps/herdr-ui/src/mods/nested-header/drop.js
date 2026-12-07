// Where a dragged item lands among a row (or column) of items. Plain inputs, no Herdr, so a
// drag of tabs, agent rows or anything else can reuse it:
//   sizes      each item's extent along the row, in order, as laid out before the drag began
//   gap        the space between two items
//   from       the index of the dragged item
//   fromStart  where the dragged item began, on the same axis as `pointer`
//   pointer    where the pointer is now
// Returns the index of the item under the pointer, the first or last one past either end.
export function dropIndex({ sizes, gap, from, fromStart, pointer }) {
  if (sizes.length === 0) return 0;
  // Item starts, measured from the dragged item's own start.
  const starts = [];
  let at = fromStart;
  for (let i = from - 1; i >= 0; i--) {
    at -= sizes[i] + gap;
    starts[i] = at;
  }
  starts[from] = fromStart;
  at = fromStart + sizes[from] + gap;
  for (let i = from + 1; i < sizes.length; i++) {
    starts[i] = at;
    at += sizes[i] + gap;
  }
  let found = 0;
  for (let i = 0; i < sizes.length; i++) if (pointer >= starts[i]) found = i;
  return found;
}

// The order shown while `from` is held over `to`: the others make room.
export function moved(items, from, to) {
  const out = items.slice();
  const [one] = out.splice(from, 1);
  out.splice(to, 0, one);
  return out;
}

// A press becomes a drag only after the pointer has travelled this far.
export const SLOP = 5;
