// The keys the panel takes beside each list's own (arrows or h j k l, Enter, Esc, `/`; Fixes a d u
// and space; Ideas p r u y and space; Files left and right): the tabs and the reader. None of
// them is a letter or sign a list uses, and none acts with ctrl, alt or the platform key, which
// are Herdr's (ctrl-shift-1 selects a space, ctrl-tab the next one). Pure: a spec presses them.

/** What a key is held with that makes it Herdr's or the terminal's, not the panel's. */
export const held = (modifiers) =>
  Boolean(modifiers?.control || modifiers?.alt || modifiers?.platform || modifiers?.function);

/**
 * The tab a key chooses: `1` to the number of tabs jumps to that one, `]` the next and `[` the
 * previous, stopping at the ends. Null for any other key, and for one held with a modifier.
 * @param {string} key
 * @param {Record<string, boolean> | undefined} modifiers
 * @param {string[]} ids the tabs, in the order the bar draws them
 * @param {string} current the tab shown
 * @returns {string | null}
 */
export function tabKey(key, modifiers, ids, current) {
  if (held(modifiers) || modifiers?.shift) return null;
  const at = ids.indexOf(current);
  if (/^[1-9]$/.test(key)) return ids[Number(key) - 1] ?? null;
  if (key === "]") return ids[Math.min(ids.length - 1, at + 1)] ?? null;
  if (key === "[") return ids[Math.max(0, at - 1)] ?? null;
  return null;
}

/** What a key does to the reader that is open: `c` shows or hides its contents. Null for any other. */
export function readerKey(key, modifiers) {
  if (held(modifiers) || modifiers?.shift) return null;
  return key === "c" ? "contents" : null;
}
