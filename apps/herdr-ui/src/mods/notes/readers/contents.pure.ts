// What the reader's contents panel and its window are worked out from, without Herdr: a note's
// headings and the sections they cut it into, the notes that belong with it, where the contents
// panel sits, the window's size for the terminal area it floats over, and when it has to be put
// back on screen. Specs drive it directly (`notes-contents.spec.ts`).

// ---- headings ----

import { clean } from "@agents/notes/clean.ts";
import { LOOSE } from "@agents/notes/shelf.ts";
import { planOfPath } from "../lists/plans.pure.ts";

export interface ProseLine {
  offset: number;
  line: string;
}

export interface Heading {
  id: string;
  level: number;
  text: string;
  offset: number;
}

export interface Section {
  id: string | null;
  offset: number;
  text: string;
}

export interface NamedNote {
  name: string;
  title?: string;
}

export interface ContentsNote extends NamedNote {
  id: string;
}

export interface ContentsGroup<N extends ContentsNote = ContentsNote> {
  label: string;
  notes: readonly N[];
  isMemory?: boolean;
  isArtifact?: boolean;
}

export interface Bundle {
  key: string;
  prefix: string;
}

export interface Sibling<N extends ContentsNote = ContentsNote> {
  note: N;
  label: string;
  current: boolean;
}

export type ContentsPlace = "none" | "beside" | "over";

export interface Frame {
  readonly edge: number;
  readonly top: number;
  readonly bottom: number;
  readonly gap: number;
  readonly sidebar: number;
  readonly panel: number;
}

export interface WindowSize {
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const isBlank = (c: string | undefined): boolean => c === " " || c === "\t";

/**
 * The ATX heading a line is, as `[level, words]`, or null: up to three spaces, one to six `#`,
 * a blank or the end, the words without a closing run of `#`. By scanning: a regex for this is
 * quadratic on a line of many blanks.
 */
function atxOf(line: string): [number, string] | null {
  let at = 0;
  while (at < 3 && line[at] === " ") at++;
  const from = at;
  while (line[at] === "#") at++;
  const level = at - from;
  if (level < 1 || level > 6 || (at < line.length && !isBlank(line[at]))) return null;
  let start = at;
  let end = line.length;
  while (start < end && isBlank(line[start])) start++;
  while (end > start && isBlank(line[end - 1])) end--;
  let hashes = end;
  while (hashes > start && line[hashes - 1] === "#") hashes--;
  if (hashes < end && hashes > start && isBlank(line[hashes - 1])) {
    end = hashes - 1;
    while (end > start && isBlank(line[end - 1])) end--;
  }
  return [level, line.slice(start, end)];
}

/** A heading's words are cut here before anything is worked out of them: the regexes below are quadratic. */
const HEADING_CHARS = 200;
/** A note's headings are taken up to this many. */
export const MAX_HEADINGS = 5000;
/** The contents panel lists this many of them. */
export const LISTED_HEADINGS = 300;

/** A heading's words as they read: the Markdown inside it shown as plain text. */
export function plainOf(source: string): string {
  const cut = source.slice(0, HEADING_CHARS);
  // Plain words are most headings: only the blanks need tidying.
  if (!/[[<`*_\\!~]/.test(cut)) return cut.replace(/\s+/g, " ").trim();
  return cut
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/(`+)(.+?)\1/g, "$2")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/(^|[\s(])_(.+?)_(?=$|[\s).,;:!?])/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!~|<>])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const slug = (text: string): string =>
  /^[a-z0-9_ -]*$/i.test(text)
    ? text.toLowerCase().trim().replace(/\s+/g, "-")
    : text
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, "")
        .trim()
        .replace(/\s+/g, "-");

/** Where a leading `---` block ends (its closing line's end), or 0 when the text has none. */
function frontMatterEnd(text: string): number {
  if (!/^---[ \t]*\r?\n/.test(text)) return 0;
  const close = /^(---|\.\.\.)[ \t]*$/m;
  const rest = text.slice(text.indexOf("\n") + 1);
  const found = close.exec(rest);
  return found ? text.indexOf("\n") + 1 + found.index + found[0].length : 0;
}

/**
 * The lines of a section that is only a front-matter block (a note's leading `---` lines, as Claude
 * Code's memory notes have), without the `---` lines; null for any other text.
 */
export function frontLines(text: string): string[] | null {
  const end = frontMatterEnd(text);
  if (!end || text.slice(end).trim()) return null;
  return text
    .slice(0, end)
    .split(/\r?\n/)
    .slice(1, -1)
    .filter((line) => line.trim());
}

/**
 * The lines of `text` that are prose: not inside a code fence (backticks or tildes, as long as the
 * fence that opened it), not a fence line itself, and not in a leading front-matter block.
 * `{ offset, line }`, `offset` where the line starts in the text, `line` without its line end.
 */
export function proseLines(text: string): ProseLine[] {
  const out: ProseLine[] = [];
  let fence: { char: string; size: number } | null = null;
  let at = frontMatterEnd(text);
  while (at < text.length) {
    let end = text.indexOf("\n", at);
    if (end < 0) end = text.length;
    const line = text.charCodeAt(end - 1) === 13 ? text.slice(at, end - 1) : text.slice(at, end);
    // Most lines have no fence character: skip the pattern for them.
    const open = line.includes("`") || line.includes("~") ? FENCE.exec(line) : null;
    const mark = open?.[1];
    const info = open?.[2] ?? "";
    if (fence) {
      // A fence closes on the same character, at least as long, with nothing after it.
      if (mark && mark[0] === fence.char && mark.length >= fence.size && !info.trim()) fence = null;
    } else if (mark && !(mark[0] === "`" && info.includes("`"))) {
      // A backtick fence's info string has no backtick; a line that has one is inline code.
      fence = { char: mark[0] ?? "", size: mark.length };
    } else {
      out.push({ offset: at, line });
    }
    at = end + 1;
  }
  return out;
}

/**
 * A note's headings, in order: `{ id, level, text, offset }`. `offset` is where its line starts in
 * the text. Lines inside a code fence and inside a leading front-matter block are not headings. Two
 * headings with the same words get ids that differ (`setup`, `setup-1`), so each can be told apart
 * and found again.
 */
export function headingsOf(text: string): Heading[] {
  const out: Heading[] = [];
  const used = new Map<string, number>();
  for (const { offset, line } of proseLines(text)) {
    // Past this a note is not a document with sections: the rest is the last section's words.
    if (out.length >= MAX_HEADINGS) break;
    const heading = atxOf(line);
    if (!heading) continue;
    const words = plainOf(heading[1]);
    const base = slug(words) || "section";
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    out.push({
      id: seen ? `${base}-${seen}` : base,
      level: heading[0],
      text: words,
      offset,
    });
  }
  return out;
}

/**
 * The note cut into sections at its headings, for the reader to draw one view of Markdown each:
 * `{ id, offset, text }`, `id` the heading's (null for the words before the first heading, which
 * are left out when blank). Joined, the sections are the note.
 */
export function sectionsOf(
  text: string,
  headings: readonly Heading[] = headingsOf(text),
): Section[] {
  const starts = headings.map((heading) => heading.offset);
  // Front matter is a section of its own: it is data, not the words that follow.
  const front = frontMatterEnd(text);
  const cuts = [
    ...new Set([...(starts[0] === 0 ? [] : [0]), ...(front ? [front] : []), ...starts]),
  ].sort((a, b) => a - b);
  const byOffset = new Map(headings.map((heading) => [heading.offset, heading]));
  const out: Section[] = [];
  cuts.forEach((from, i) => {
    const to = cuts[i + 1] ?? text.length;
    const heading = byOffset.get(from);
    const body = text.slice(from, to);
    if (heading || body.trim()) out.push({ id: heading?.id ?? null, offset: from, text: body });
  });
  return out;
}

/** The index in `sectionsOf`'s result of the section for heading `id`, or -1. */
export const sectionIndex = (sections: readonly Pick<Section, "id">[], id: string | null): number =>
  sections.findIndex((section) => section.id === id);

// ---- the notes that belong together ----

const stem = (name: string): string => (name.split("/").pop() ?? name).replace(/\.md$/i, "");

/** What the panel calls a note: its title when the catalogue gave one, else its name. */
export const nameOf = (note: NamedNote): string => clean(note.title ?? stem(note.name));

/** Folders whose notes each stand alone: a note directly in one belongs with no others. */
const SEPARATE = ["reports", "findings", "ideas", "docfix", "research_notes", LOOSE];

/**
 * The set a note belongs to, as `{ key, prefix }` (the key names the set, the prefix is cut off
 * its members' names), or null for a note on its own. A plan is its folder under `plans/`, `archive/`
 * and `history/` included; in a folder that holds notes directly, every note under it is one set;
 * else the first folder below the group's folder. Pass `direct` when asking for many notes of one group.
 */
export function bundleOf(
  group: ContentsGroup,
  note: NamedNote,
  direct: boolean = hasDirect(group),
): Bundle | null {
  if (group.isMemory || group.isArtifact) return null;
  if (group.label === "plans") {
    const info = planOfPath(`plans/${note.name}`);
    return info && !info.single
      ? { key: info.id, prefix: `${info.id.slice("plans/".length)}/` }
      : null;
  }
  const first = note.name.split("/").filter(Boolean);
  const head = first[0];
  const nested =
    head && first.length >= 2 ? { key: `${group.label}/${head}`, prefix: `${head}/` } : null;
  if (SEPARATE.includes(group.label)) return nested;
  return direct ? { key: group.label, prefix: "" } : nested;
}

/** Whether any note lies directly in the group's folder. */
export const hasDirect = (group: Pick<ContentsGroup, "notes">): boolean =>
  group.notes.some((note) => !note.name.includes("/"));

const FIRST = ["handoff", "status", "progress"];
const depth = (note: NamedNote): number => note.name.split("/").length;
const rank = (note: NamedNote): number => {
  const at = FIRST.indexOf(stem(note.name).toLowerCase());
  return at < 0 ? FIRST.length : at;
};

interface SiblingsCache {
  sets: Map<ContentsGroup, Map<string, ContentsNote[]>>;
  notes: Map<string, Sibling[]>;
}

const siblingsKept = new WeakMap<readonly ContentsGroup[], SiblingsCache>();

/**
 * The notes that belong with `note`, itself included, for the panel to list: a plan's other
 * notes (everything in its folder, `notes/` too), and for any note in a folder of its own
 * (`<folder>/…` below its group) the files of that folder. A note directly in a group's folder, like
 * a report, belongs with no others. Each is `{ note, label, current }`, the handoff and progress
 * first, then by name; `label` is the title or the name, with a `notes/` prefix kept.
 */
export function siblingsOf<N extends ContentsNote>(
  groups: readonly ContentsGroup<N>[],
  note: N,
): Sibling<N>[] {
  // Asked at every draw of the reader: each group's sets are worked out once per snapshot, and a
  // note's list once per snapshot and note.
  let known = siblingsKept.get(groups);
  if (!known) {
    known = { sets: new Map(), notes: new Map() };
    siblingsKept.set(groups, known);
  }
  let found = known.notes.get(note.id) as Sibling<N>[] | undefined;
  if (!found) {
    const group = groups.find((candidate) => candidate.notes.some((other) => other.id === note.id));
    const bundle = group ? bundleOf(group, note) : null;
    const set =
      group && bundle ? (setsOf(known.sets, group).get(bundle.key) as N[] | undefined) : null;
    found =
      set && bundle
        ? set.map((other) => {
            const inner = other.name.slice(bundle.prefix.length).replace(/\.md$/i, "");
            return {
              note: other,
              label: other.title ?? (inner.includes("/") ? inner : stem(other.name)),
              current: other.id === note.id,
            };
          })
        : [];
    known.notes.set(note.id, found);
  }
  return found;
}

/** The most notes the panel lists of a folder; a folder of one more is listed whole. */
export const MOST = 40;

/**
 * At most `MOST` of `siblings` for the panel, those around the open one (the open note at the top
 * when it is among the first, at the end when among the last), in the order given. `more` is how
 * many are left out. One note past `MOST` is listed too: its "1 more" row would take the same space.
 */
export function nearby<T extends { current: boolean }>(
  siblings: T[],
  most: number = MOST,
): { rows: T[]; more: number } {
  if (siblings.length <= most + 1) return { rows: siblings, more: 0 };
  const at = Math.max(
    0,
    siblings.findIndex((s) => s.current),
  );
  const start = Math.min(siblings.length - most, Math.max(0, at - Math.floor(most / 2)));
  return { rows: siblings.slice(start, start + most), more: siblings.length - most };
}

/** The notes of one set in the panel's order: the handoff and progress first, then by depth and name. */
export const inOrder = <N extends NamedNote>(notes: readonly N[]): N[] =>
  notes
    // Ranked once each, not per comparison: a folder of 700 notes got the reader's draw stopped.
    .map((note) => ({ note, rank: rank(note), depth: depth(note) }))
    .sort((a, b) => a.rank - b.rank || a.depth - b.depth || a.note.name.localeCompare(b.note.name))
    .map((ranked) => ranked.note);

/** A group's sets, by key, each in the panel's order: worked out once per group of a snapshot. */
function setsOf(
  kept: Map<ContentsGroup, Map<string, ContentsNote[]>>,
  group: ContentsGroup,
): Map<string, ContentsNote[]> {
  let sets = kept.get(group);
  if (sets) return sets;
  sets = new Map();
  const direct = hasDirect(group);
  for (const other of group.notes) {
    const key = bundleOf(group, other, direct)?.key;
    if (key === undefined) continue;
    let list = sets.get(key);
    if (!list) {
      list = [];
      sets.set(key, list);
    }
    list.push(other);
  }
  for (const [key, notes] of sets) sets.set(key, inOrder(notes));
  kept.set(group, sets);
  return sets;
}

// ---- the contents panel's place ----

/** The panel's width, and the least the text keeps beside it. */
export const PANEL_WIDTH = 220;
export const TEXT_MIN = 420;

/**
 * Where the contents panel sits in a reader `width` px wide: `none` while closed; `beside` the text
 * when both fit; else `over` it, lying on the text and closing when a heading is picked.
 */
export const contentsPlace = (width: number, open: boolean): ContentsPlace =>
  !open ? "none" : width >= PANEL_WIDTH + TEXT_MIN ? "beside" : "over";

// ---- the window ----

/** The layout's own sizes (`layouts/nested.json`): the root's padding, the bars, the gaps. */
export const FRAME: Frame = { edge: 8, top: 58, bottom: 46, gap: 8, sidebar: 268, panel: 368 };
/** The reader's inset in the terminal area, its share of its height, and its widest. */
const INSET = 12;
const SHARE = 0.8;
const WIDEST = 1100;
const NARROWEST = 320;

/**
 * Where the floating reader goes and how big it is, from the app's window `{ width, height }`: the
 * terminal area is what is left of it beside the sidebar and the panel and between the bars, and
 * the reader floats over that. `sidebar` and `panel` are the widths they have now.
 */
export function readerBox(
  { width, height }: WindowSize,
  { sidebar = FRAME.sidebar, panel = FRAME.panel }: { sidebar?: number; panel?: number } = {},
): Box {
  const left = FRAME.edge + sidebar + FRAME.gap;
  const area = Math.max(0, width - FRAME.edge * 2 - sidebar - panel - FRAME.gap * 2);
  const tall = Math.max(0, height - FRAME.top - FRAME.bottom);
  const wide = Math.min(WIDEST, Math.max(NARROWEST, area - INSET * 2), Math.max(0, width - 16));
  const high = Math.min(Math.max(240, Math.round(tall * SHARE)), Math.max(0, height - 16));
  const x = Math.max(8, Math.min(left + Math.round((area - wide) / 2), width - wide - 8));
  return { x, y: FRAME.top + 8, width: Math.round(wide), height: high };
}

/**
 * The window's name for an app window of this size. Herdr reopens a keyed window where it was last
 * dragged, whatever size the app's window has now, which can be off screen after a shrink: a name
 * per size means a spot is only ever reused at the size it was made for.
 */
export const windowKey = (base: string, { width, height }: WindowSize): string =>
  `${base}-${Math.round(width)}x${Math.round(height)}`;

/**
 * Whether the open window must be opened again for the app's window: its size has differed from
 * the one it was placed for for `settle` ms (a drag of the app's edge passes through many sizes).
 */
export const mustRefit = (
  placed: WindowSize,
  now: WindowSize | null | undefined,
  sinceMs: number,
  settle: number = 500,
): boolean =>
  now != null &&
  (Math.round(now.width) !== Math.round(placed.width) ||
    Math.round(now.height) !== Math.round(placed.height)) &&
  sinceMs >= settle;
