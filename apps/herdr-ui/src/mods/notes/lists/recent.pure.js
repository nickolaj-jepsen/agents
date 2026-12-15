// What the Recent list holds and how its keys walk it, without drawing: every note of the store and
// the harness's memory by date, grouped Since yesterday, Earlier in <month>, then by month, and a
// type filter, which is how a note that fits no other tab is found. A spec imports it as is.
import { TYPES } from "@agents/notes/catalog.ts";

/** The filter's choices: every type, in the catalogue's order, after All. */
export const FILTERS = [{ type: null, label: "All" }, ...TYPES];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The heading a note written at `at` is under, seen at `now`, in local time. */
export function periodOf(at, now) {
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).getTime();
  if (at >= yesterday) return "Since yesterday";
  const when = new Date(at);
  if (when.getFullYear() === today.getFullYear() && when.getMonth() === today.getMonth())
    return `Earlier in ${MONTHS[when.getMonth()]}`;
  return when.getFullYear() === today.getFullYear()
    ? MONTHS[when.getMonth()]
    : `${MONTHS[when.getMonth()]} ${when.getFullYear()}`;
}

/** @typedef {{ note: any, entry: { type: string, title: string, lead?: string, pending?: boolean } }} Row */
/** @typedef {{ label: string, rows: Row[] }} Period */

/**
 * The list: groups `{ label, rows }` newest first, each row `{ note, entry }`.
 * @param entryOf What the catalogue says of a note now (`notes.entry`): its title, or its file
 *   name while it is unread, so no row waits for a read.
 * @param {{ type?: string | null, now?: number }} [o] The filter: one type, or null for every
 *   note; and the time the list is seen at.
 * @returns {Period[]}
 */
export function recentOf(snapshot, entryOf, o = {}) {
  const { type = null, now = Date.now() } = o;
  const notes = (snapshot?.groups ?? [])
    .flatMap((group) => group.notes)
    .filter((note) => !type || note.type === type)
    .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
  /** @type {Period[]} */
  const groups = [];
  for (const note of notes) {
    const label = periodOf(note.at, now);
    let group = groups.at(-1);
    if (group?.label !== label) {
      group = { label, rows: [] };
      groups.push(group);
    }
    group.rows.push({ note, entry: entryOf(note) });
  }
  return groups;
}

/** The notes in the order the list draws them. */
export const notesOf = (groups) => groups.flatMap((group) => group.rows.map((row) => row.note));

/** A filter chip's width: its label at 12 px, and its padding. */
export const chipWidth = (label) => 14 + label.length * 7;
/** The gap between chips, across and down. */
export const CHIP_GAP = 4;

/** The filter's chips in lines that fit `width`: every type stays reachable in a narrow panel. */
export function chipLines(width) {
  /** @type {(typeof FILTERS)[number][][]} */
  const lines = [[]];
  let used = 0;
  for (const filter of FILTERS) {
    const w = chipWidth(filter.label);
    const line = lines.at(-1);
    if (line.length && used + CHIP_GAP + w > width) {
      lines.push([filter]);
      used = w;
    } else {
      used += (line.length ? CHIP_GAP : 0) + w;
      line.push(filter);
    }
  }
  return lines;
}
