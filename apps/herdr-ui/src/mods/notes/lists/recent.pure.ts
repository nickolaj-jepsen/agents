// What the Recent list holds and how its keys walk it, without drawing: every note of the store and
// the harness's memory by date, grouped Since yesterday, Earlier in <month>, then by month, and a
// type filter, which is how a note that fits no other tab is found. A spec imports it as is.
import { TYPES, topicOf, typeLabel, type NoteType } from "@agents/notes/catalog.ts";
import {
  bundleOf,
  hasDirect,
  inOrder,
  type ContentsGroup,
  type ContentsNote,
} from "../readers/contents.pure.ts";
import { sourcesByTopic, type SourceGroup, type SourceNote } from "../readers/source.pure.ts";
import { decisionOf, itemsOf, type Item } from "./ideas.pure.ts";
import { isProgress, mainOf, planOfPath, planTitle, readable, type Derive } from "./plans.pure.ts";

export interface FilterChoice {
  type: NoteType | null;
  label: string;
}

export interface RecentNote {
  id: string;
  name?: string;
  path?: string;
  file?: string;
  at: number;
  type?: string;
  kind?: string;
}

export interface RecentSnapshotGroup<N extends RecentNote = RecentNote> {
  label: string;
  notes: readonly N[];
  artefacts?: number;
  isMemory?: boolean;
  isArtifact?: boolean;
}

export interface RecentSnapshot<N extends RecentNote = RecentNote> {
  groups?: readonly RecentSnapshotGroup<N>[];
}

export interface RecentEntry {
  type: string;
  title: string;
  lead?: string;
  pending?: boolean;
}

export interface RecentPlanInfo {
  group: string;
  done: number;
  total: number;
  title?: string;
}

export interface RecentOptions<N extends RecentNote = RecentNote> {
  type?: string | null;
  now?: number;
  plans?: ReadonlyMap<string, RecentPlanInfo> | null;
  itemsOf?: (note: N) => readonly { status: string | null | undefined }[] | undefined;
}

export type BundleKind = "note" | "plan" | "report" | "folder";

export interface RecentBundle<N extends RecentNote = RecentNote> {
  id: string;
  kind: BundleKind;
  notes: N[];
  titled: N | null;
  open: N;
  at: number;
  name: string;
  artefacts: number;
  sources: number;
}

export interface RecentRow<N extends RecentNote = RecentNote> {
  id: string;
  note: N;
  notes: N[];
  kind: BundleKind;
  detail: string;
  entry: RecentEntry;
}

export interface Period<N extends RecentNote = RecentNote> {
  label: string;
  rows: RecentRow<N>[];
}

/** The filter's choices: every type, in the catalogue's order, after All. */
export const FILTERS: readonly FilterChoice[] = [{ type: null, label: "All" }, ...TYPES];

/** The filter's choices the store has a note of: a chip for a type with no note is no choice. */
export function filtersOf(snapshot: RecentSnapshot | null | undefined): FilterChoice[] {
  const has = new Set<string>();
  for (const group of snapshot?.groups ?? [])
    for (const note of group.notes) if (note.type !== undefined) has.add(note.type);
  return FILTERS.filter((filter) => filter.type === null || has.has(filter.type));
}

const MONTHS: readonly string[] = [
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
export const periodOf = (at: number, now: number): string => periodsAt(now)(at);

/**
 * `periodOf` for the notes of one list, seen at `now`: the day's bounds are worked out once, and a
 * month's while the notes stay in it (a `Date` costs a draw in Herdr's engine).
 */
export function periodsAt(now: number): (at: number) => string {
  const today = new Date(now);
  const year = today.getFullYear();
  const month = today.getMonth();
  const yesterday = new Date(year, month, today.getDate() - 1).getTime();
  const thisMonth = new Date(year, month, 1).getTime();
  let from = Infinity;
  let to = -Infinity;
  let label = "";
  return (at: number): string => {
    if (at >= yesterday) return "Since yesterday";
    if (at >= thisMonth) return `Earlier in ${MONTHS[month] ?? ""}`;
    if (at >= from && at < to) return label;
    const when = new Date(at);
    const y = when.getFullYear();
    const m = when.getMonth();
    from = new Date(y, m, 1).getTime();
    to = new Date(y, m + 1, 1).getTime();
    const monthName = MONTHS[m] ?? "";
    label = y === year ? monthName : `${monthName} ${y}`;
    return label;
  };
}

const baseName = (note: Pick<RecentNote, "name" | "path">): string => {
  const name = note.name ?? note.path ?? "";
  return name.split("/").pop() ?? name;
};
const lastPart = (key: string): string => key.split("/").pop() ?? key;
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * One group's notes as things. A plan is its folder under `plans/`; a folder of notes, or the first
 * folder in one that holds only folders, is one thing; the rest stand alone. What belongs together
 * is `bundleOf`'s answer, the one the contents panel lists by.
 */
function groupBundles<N extends RecentNote>(group: RecentSnapshotGroup<N>): RecentBundle<N>[] {
  const contentsGroup = group as ContentsGroup<N & ContentsNote>;
  const direct = hasDirect(contentsGroup);
  const sets = new Map<string, { key: string; notes: N[] }>();
  const out: RecentBundle<N>[] = [];
  for (const note of group.notes) {
    const found = bundleOf(contentsGroup, note as N & ContentsNote, direct);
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
    const ordered = inOrder(notes as (N & ContentsNote)[]) as N[];
    const first = ordered[0] ?? notes[0];
    if (!first) continue;
    const plan = group.label === "plans";
    const titled = plan
      ? (mainOf(ordered.length ? ordered : notes) ?? null)
      : (ordered.find((n) => /^(index|readme)\.md$/i.test(baseName(n))) ?? null);
    const progress = plan ? ordered.find((n) => isProgress(n)) : undefined;
    const newest =
      [...notes].sort((a, b) => b.at - a.at || (a.name ?? "").localeCompare(b.name ?? ""))[0] ??
      first;
    out.push({
      id: first.id,
      kind: plan ? "plan" : "folder",
      notes: ordered.length ? ordered : notes,
      titled,
      open: plan ? (progress ?? titled ?? first) : newest,
      at: newest.at,
      name: lastPart(key),
      artefacts: key === group.label ? (group.artefacts ?? 0) : 0,
      sources: 0,
    });
  }
  return out;
}

const single = <N extends RecentNote>(note: N): RecentBundle<N> => ({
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
const kept = new WeakMap<RecentSnapshot<RecentNote>, RecentBundle<RecentNote>[]>();
function bundlesOf<N extends RecentNote>(
  snapshot: RecentSnapshot<N> | null | undefined,
): RecentBundle<N>[] {
  if (!snapshot) return [];
  const known = kept.get(snapshot);
  if (known) return known as RecentBundle<N>[];
  const groups = snapshot.groups ?? [];
  let out: RecentBundle<N>[] = groups.flatMap((group) => groupBundles(group));
  // A report takes the sources filed under its topic, which are no row of their own.
  const taken = new Set<string>();
  const byTopic = sourcesByTopic(groups as readonly SourceGroup<N & SourceNote>[]) as Map<
    string | undefined,
    N[]
  >;
  out = out.map((row) => {
    const note = row.notes[0];
    if (!note || row.kind !== "note" || note.type !== "report") return row;
    const sources = (byTopic.get(topicOf(note.path ?? note.name ?? "")) ?? []).filter(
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
const STAGES: Readonly<Record<string, string>> = {
  waiting: "waiting on you",
  done: "done",
  archive: "archived",
  handoff: "handoff written",
  requirements: "requirements only",
  draft: "draft",
  research: "research notes only",
};

/** A file of findings or ideas by its name alone: "Findings: harbour" is "harbour". */
export const unlabelled = (title: string): string =>
  title.replace(/^(?:findings?|ideas?):\s+(?=\S)/i, "");

/** An entry with a file of findings or ideas titled by its name alone. */
const named = (entry: RecentEntry): RecentEntry =>
  entry.type === "idea" || entry.type === "finding"
    ? { ...entry, title: unlabelled(entry.title) }
    : entry;

/** A file's numbered items, worked out once by the catalogue (Ideas' own name and shape, so the work is done once). */
export const itemsKept = <N>(derive: Derive<N>, note: N): Item[] | undefined =>
  derive(note, "ideas.items", (text) => itemsOf(text).items);

/** "6 findings, 4 undecided": what a file of findings or ideas holds, from its items. */
export function holding(
  type: string,
  items: readonly { status: string | null | undefined }[],
): string | null {
  if (!items.length) return null;
  const undecided = items.filter((item) => !decisionOf(item.status).decided).length;
  return `${plural(items.length, type === "idea" ? "idea" : "finding")}, ${
    undecided ? `${undecided} undecided` : "all decided"
  }`;
}

/** The detail line: the type, and what the row holds: a plan's stage, a file's items. */
function detailOf<N extends RecentNote>(
  row: RecentBundle<N>,
  entry: RecentEntry,
  plan: RecentPlanInfo | undefined,
  items: readonly { status: string | null | undefined }[] | undefined,
): string {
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
            : null) || typeLabel(entry.type as NoteType);
  }
}

/**
 * The list: groups `{ label, rows }` newest first. A row is a thing: a plan, a report with its
 * sources, a folder of notes, or one note. `note` is what pressing it opens, `id` the cursor's.
 * @param entryOf What the catalogue says of a note now (`notes.entry`): its title, or its file
 *   name while it is unread, so no row waits for a read.
 * @param o The filter: rows that hold a note of this type, or null for every row; the time the
 *   list is seen at; the plans by folder (`plansOf`) for a plan's stage; and a note's numbered
 *   items, for what a file of findings or ideas holds. Both are absent until the catalogue has
 *   worked them out, and a row then says what it can.
 */
export function recentOf<N extends RecentNote>(
  snapshot: RecentSnapshot<N> | null | undefined,
  entryOf: (note: N) => RecentEntry,
  o: RecentOptions<N> = {},
): Period<N>[] {
  const { type = null, now = Date.now(), plans = null, itemsOf = undefined } = o;
  const groups: Period<N>[] = [];
  const period = periodsAt(now);
  for (const row of bundlesOf(snapshot)) {
    if (type && !row.notes.some((note) => note.type === type)) continue;
    const first = row.notes[0];
    if (!first) continue;
    const label = period(row.at);
    let group = groups.at(-1);
    if (group?.label !== label) {
      group = { label, rows: [] };
      groups.push(group);
    }
    const said = row.titled ? entryOf(row.titled) : undefined;
    const plan = row.kind === "plan" ? plans?.get(planOfPath(first.path)?.id ?? "") : undefined;
    const uniform = row.notes.every((note) => note.type === first.type);
    const entry: RecentEntry =
      row.kind === "note" && said
        ? named(said)
        : {
            type: row.kind === "folder" ? (uniform ? (first.type ?? "note") : "note") : row.kind,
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
          ? itemsOf?.(first)
          : undefined,
      ),
      entry,
    });
  }
  return groups;
}

/** The rows in the order the list draws them, as `{ id, note }` for the keys to walk. */
export const notesOf = <R>(groups: readonly { rows: readonly R[] }[]): R[] =>
  groups.flatMap((group) => group.rows.map((row) => row));

/** A filter chip's width: its label at 12 px, and its padding. */
export const chipWidth = (label: string): number => 8 + Math.ceil(label.length * 6.2);
/** The gap between chips, across and down. */
export const CHIP_GAP = 3;

/** The filter's chips in lines that fit `width`: every type stays reachable in a narrow panel. */
export function chipLines(
  width: number,
  filters: readonly FilterChoice[] = FILTERS,
): FilterChoice[][] {
  const lines: FilterChoice[][] = [[]];
  let used = 0;
  for (const filter of filters) {
    const w = chipWidth(filter.label);
    const line = lines[lines.length - 1];
    if (!line) continue;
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
