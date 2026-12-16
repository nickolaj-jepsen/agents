// What the Recent list holds and how its keys walk it, without drawing: every note of the store and
// the harness's memory by date, grouped Since yesterday, Earlier in <month>, then by month, and a
// type filter, which is how a note that fits no other tab is found. A spec imports it as is.
import { TYPES, topicOf, typeLabel } from "@agents/notes/catalog.ts";
import { bundleOf, hasDirect, inOrder } from "../readers/contents.pure.js";
import { sourcesByTopic } from "../readers/source.pure.js";
import { decisionOf, itemsOf } from "./ideas.pure.js";
import { isProgress, mainOf, planOfPath, planTitle, readable } from "./plans.pure.js";

/** The filter's choices: every type, in the catalogue's order, after All. */
export const FILTERS = [{ type: null, label: "All" }, ...TYPES];

/** The filter's choices the store has a note of: a chip for a type with no note is no choice. */
export function filtersOf(snapshot) {
  const has = new Set();
  for (const group of snapshot?.groups ?? []) for (const note of group.notes) has.add(note.type);
  return FILTERS.filter((filter) => filter.type === null || has.has(filter.type));
}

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
export const periodOf = (at, now) => periodsAt(now)(at);

/**
 * `periodOf` for the notes of one list, seen at `now`: the day's bounds are worked out once, and a
 * month's while the notes stay in it (a `Date` costs a draw in Herdr's engine).
 * @returns {(at: number) => string}
 */
export function periodsAt(now) {
  const today = new Date(now);
  const year = today.getFullYear();
  const month = today.getMonth();
  const yesterday = new Date(year, month, today.getDate() - 1).getTime();
  const thisMonth = new Date(year, month, 1).getTime();
  let from = Infinity;
  let to = -Infinity;
  let label = "";
  return (at) => {
    if (at >= yesterday) return "Since yesterday";
    if (at >= thisMonth) return `Earlier in ${MONTHS[month]}`;
    if (at >= from && at < to) return label;
    const when = new Date(at);
    const y = when.getFullYear();
    const m = when.getMonth();
    from = new Date(y, m, 1).getTime();
    to = new Date(y, m + 1, 1).getTime();
    label = y === year ? MONTHS[m] : `${MONTHS[m]} ${y}`;
    return label;
  };
}

const baseName = (note) => note.name.split("/").pop() ?? note.name;
const lastPart = (key) => key.split("/").pop() ?? key;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * @typedef {{ id: string, kind: "note" | "plan" | "report" | "folder", notes: any[], titled: any,
 *   open: any, at: number, name: string, artefacts: number, sources: number }} Bundle
 */

/**
 * One group's notes as things. A plan is its folder under `plans/`; a folder of notes, or the first
 * folder in one that holds only folders, is one thing; the rest stand alone. What belongs together
 * is `bundleOf`'s answer, the one the contents panel lists by.
 * @returns {Bundle[]}
 */
function groupBundles(groups, group) {
  const direct = hasDirect(group);
  const sets = new Map();
  /** @type {Bundle[]} */
  const out = [];
  for (const note of group.notes) {
    const found = bundleOf(group, note, direct);
    if (!found) {
      out.push(single(note));
      continue;
    }
    const set = sets.get(found.key) ?? { key: found.key, notes: [] };
    sets.set(found.key, set);
    set.notes.push(note);
  }
  for (const { key, notes } of sets.values()) {
    // The set's notes in the panel's order (`siblingsOf`), without asking the group for each set.
    const ordered = inOrder(notes);
    const first = ordered[0] ?? notes[0];
    const plan = group.label === "plans";
    const titled = plan
      ? mainOf(ordered.length ? ordered : notes)
      : (ordered.find((n) => /^(index|readme)\.md$/i.test(baseName(n))) ?? null);
    const progress = plan ? ordered.find((n) => isProgress(n)) : undefined;
    const newest = [...notes].sort((a, b) => b.at - a.at || a.name.localeCompare(b.name))[0];
    out.push({
      id: first.id,
      kind: plan ? "plan" : "folder",
      notes: ordered.length ? ordered : notes,
      titled,
      open: plan ? (progress ?? titled) : newest,
      at: newest.at,
      name: lastPart(key),
      artefacts: key === group.label ? group.artefacts : 0,
      sources: 0,
    });
  }
  return out;
}

/** @returns {Bundle} */
const single = (note) => ({
  id: note.id,
  kind: "note",
  notes: [note],
  titled: note,
  open: note,
  at: note.at,
  name: baseName(note),
  artefacts: 0,
  sources: 0,
});

/** Every thing of the store, with no text read: worked out once for a snapshot. */
const kept = new WeakMap();
function bundlesOf(snapshot) {
  const known = kept.get(snapshot);
  if (known) return known;
  const groups = snapshot?.groups ?? [];
  /** @type {Bundle[]} */
  let out = groups.flatMap((group) => groupBundles(groups, group));
  // A report takes the sources filed under its topic, which are no row of their own.
  const taken = new Set();
  const byTopic = sourcesByTopic(groups);
  out = out.map((row) => {
    const note = row.notes[0];
    if (row.kind !== "note" || note.type !== "report") return row;
    const sources = (byTopic.get(topicOf(note.path ?? note.name)) ?? []).filter(
      (source) => !taken.has(source.id),
    );
    for (const source of sources) taken.add(source.id);
    return sources.length
      ? {
          ...row,
          kind: "report",
          notes: [note, ...sources],
          sources: sources.length,
          at: Math.max(...[note, ...sources].map((n) => n.at)),
        }
      : row;
  });
  out = out
    .filter((row) => row.kind !== "folder" || !row.notes.every((n) => taken.has(n.id)))
    .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
  kept.set(snapshot, out);
  return out;
}

/** What a plan's group says of how far it is, once its steps are read. */
const STAGES = {
  waiting: "waiting on you",
  done: "done",
  archive: "archived",
  handoff: "handoff written",
  requirements: "requirements only",
  draft: "draft",
  research: "research notes only",
};

/** A file of findings or ideas by its name alone: "Findings: harbour" is "harbour". */
export const unlabelled = (title) => title.replace(/^(?:findings?|ideas?):\s+(?=\S)/i, "");

/** An entry with a file of findings or ideas titled by its name alone. */
const named = (entry) =>
  entry.type === "idea" || entry.type === "finding"
    ? { ...entry, title: unlabelled(entry.title) }
    : entry;

/** A file's numbered items, worked out once by the catalogue (Ideas' own name and shape, so the work is done once). */
export const itemsKept = (derive, note) =>
  derive(note, "ideas.items", (text) => itemsOf(text).items);

/** "6 findings, 4 undecided": what a file of findings or ideas holds, from its items. */
export function holding(type, items) {
  if (!items.length) return null;
  const undecided = items.filter((item) => !decisionOf(item.status).decided).length;
  return `${plural(items.length, type === "idea" ? "idea" : "finding")}, ${
    undecided ? `${undecided} undecided` : "all decided"
  }`;
}

/** The detail line: the type, and what the row holds: a plan's stage, a file's items. */
function detailOf(row, entry, plan, items) {
  switch (row.kind) {
    case "plan":
      return plan
        ? `Plan, ${plan.group === "unfinished" ? `${plan.done} of ${plan.total}` : (STAGES[plan.group] ?? plural(row.notes.length, "note"))}`
        : `Plan, ${plural(row.notes.length, "note")}`;
    case "report":
      return `Report, ${plural(row.sources, "source")}`;
    case "folder":
      return row.notes.length === 1 && !row.artefacts
        ? "1 note"
        : [plural(row.notes.length, "note"), row.artefacts ? plural(row.artefacts, "file") : ""]
            .filter(Boolean)
            .join(", ");
    default:
      return entry.lead && entry.type === "fix"
        ? entry.lead
        : ((entry.type === "idea" || entry.type === "finding") && items
            ? holding(entry.type, items)
            : null) || typeLabel(entry.type);
  }
}

/** @typedef {{ id: string, note: any, notes: any[], kind: string, detail: string, entry: { type: string, title: string, lead?: string, pending?: boolean } }} Row */
/** @typedef {{ label: string, rows: Row[] }} Period */

/**
 * The list: groups `{ label, rows }` newest first. A row is a thing: a plan, a report with its
 * sources, a folder of notes, or one note. `note` is what pressing it opens, `id` the cursor's.
 * @param entryOf What the catalogue says of a note now (`notes.entry`): its title, or its file
 *   name while it is unread, so no row waits for a read.
 * @param {{ type?: string | null, now?: number, plans?: Map<string, any> | null,
 *   itemsOf?: (note: any) => any[] | undefined }} [o] The filter: rows that hold a note of this
 *   type, or null for every row; the time the list is seen at; the plans by folder (`plansOf`) for
 *   a plan's stage; and a note's numbered items, for what a file of findings or ideas holds. Both
 *   are absent until the catalogue has worked them out, and a row then says what it can.
 * @returns {Period[]}
 */
export function recentOf(snapshot, entryOf, o = {}) {
  const { type = null, now = Date.now(), plans = null, itemsOf = undefined } = o;
  /** @type {Period[]} */
  const groups = [];
  const period = periodsAt(now);
  for (const row of bundlesOf(snapshot)) {
    if (type && !row.notes.some((note) => note.type === type)) continue;
    const label = period(row.at);
    let group = groups.at(-1);
    if (group?.label !== label) {
      group = { label, rows: [] };
      groups.push(group);
    }
    const said = row.titled ? entryOf(row.titled) : undefined;
    const plan =
      row.kind === "plan" ? plans?.get(planOfPath(row.notes[0].path)?.id ?? "") : undefined;
    const uniform = row.notes.every((note) => note.type === row.notes[0].type);
    const entry =
      row.kind === "note"
        ? named(/** @type {NonNullable<typeof said>} */ (said))
        : {
            type: row.kind === "folder" ? (uniform ? row.notes[0].type : "note") : row.kind,
            title:
              row.kind === "plan"
                ? (plan?.title ?? planTitle(said && !said.pending ? said.title : null, row.name))
                : said && !said.pending
                  ? said.title
                  : readable(row.name),
            pending: said?.pending ?? false,
          };
    group.rows.push({
      id: row.id,
      note: row.open,
      notes: row.notes,
      kind: row.kind,
      detail: detailOf(
        row,
        entry,
        plan,
        row.kind === "note" && (entry.type === "idea" || entry.type === "finding")
          ? itemsOf?.(row.notes[0])
          : undefined,
      ),
      entry,
    });
  }
  return groups;
}

/** The rows in the order the list draws them, as `{ id, note }` for the keys to walk. */
export const notesOf = (groups) => groups.flatMap((group) => group.rows.map((row) => row));

/** A filter chip's width: its label at 12 px, and its padding. */
export const chipWidth = (label) => 8 + Math.ceil(label.length * 6.2);
/** The gap between chips, across and down. */
export const CHIP_GAP = 3;

/** The filter's chips in lines that fit `width`: every type stays reachable in a narrow panel. */
export function chipLines(width, filters = FILTERS) {
  /** @type {(typeof FILTERS)[number][][]} */
  const lines = [[]];
  let used = 0;
  for (const filter of filters) {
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
