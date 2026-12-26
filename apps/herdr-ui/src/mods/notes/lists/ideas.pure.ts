// What the Ideas list and the reader of an idea or finding file hold, without drawing: a file's
// numbered items (`### N. Title`) with size, fields and the status they record, which of them is
// decided, and where a decision would be written. A spec imports it as is. A note's text is
// untrusted, so every string a row or the reader draws is cleaned here.
import { clean } from "@agents/notes/clean.ts";
import { headingsOf } from "../readers/contents.pure.ts";
import { deriving, type Derive, type TextOf } from "./plans.pure.ts";
import { layoutOf } from "./fit.pure.ts";
import { IDEA_APART, IDEA_LINE, IDEA_PAD, IDEA_SIZE, IDEA_WORD, TITLE_SIZE } from "../ui.ts";

/** A `Status:` piece of the text; `own`: it is a whole line of its own (bullet included), else a piece of a line of fields. */
export interface StatusSpan {
  from: number;
  to: number;
  own: boolean;
}

export interface Place {
  status: StatusSpan | null;
  insertAt: number;
  lead: string;
  bullet: string;
  blank: boolean;
  prefix: string;
  eol: string;
}

export interface ItemField {
  name: string;
  value: string;
}

export interface LineSpan {
  from: number;
  to: number;
}

export interface Item {
  number: number;
  title: string;
  size: string | null;
  status: string | null;
  fields: ItemField[];
  from: number;
  to: number;
  unclosed: boolean;
  lines: LineSpan[];
  edit: Place;
}

export interface ItemsResult {
  items: Item[];
  eol: string;
}

export interface OutlineSection {
  offset: number;
  text: string;
}

export interface Decision {
  decided: boolean;
  word: string | null;
}

export interface IdeaLayoutRow {
  state: string;
  title: string;
  word?: string | null;
}

export interface IdeaLayout {
  title: string;
  lines: number;
  size: number;
}

export interface IdeaNote {
  id: string;
  name: string;
  path: string;
  file?: string;
  at: number;
  type?: string;
  kind?: string;
}

export interface IdeaSnapshotGroup<N extends IdeaNote = IdeaNote> {
  label?: string;
  isMemory?: boolean;
  isArtifact?: boolean;
  notes: readonly N[];
}

export interface IdeaSnapshot<N extends IdeaNote = IdeaNote> {
  key?: string;
  groups?: readonly IdeaSnapshotGroup<N>[];
}

export interface IdeaEntry {
  title?: string;
}

export type IdeaView = "open" | "decided";

export interface IdeaItemRow<N extends IdeaNote = IdeaNote> {
  id: string;
  note: N;
  index: number;
  number: number;
  title: string;
  size: string | undefined;
  word: string | null;
  decided: boolean;
  state: "item";
  item: Item;
  text: string | undefined;
}

export interface IdeaPlainRow<N extends IdeaNote = IdeaNote> {
  id: string;
  note: N;
  title: string;
  decided: false;
  state: "plain" | "unread";
  index?: undefined;
  number?: undefined;
  size?: undefined;
  word?: undefined;
  item?: undefined;
  text?: undefined;
}

export type IdeaRow<N extends IdeaNote = IdeaNote> = IdeaItemRow<N> | IdeaPlainRow<N>;

export interface IdeaGroup<N extends IdeaNote = IdeaNote> {
  note: N;
  title: string;
  items: Item[] | null;
  rows: IdeaRow<N>[];
}

export interface IdeasResult<N extends IdeaNote = IdeaNote> {
  groups: IdeaGroup<N>[];
  rows: IdeaRow<N>[];
  undecided: number;
  decided: number;
}

export type IdeaOver<N extends IdeaNote = IdeaNote> = (
  note: N,
  cached: string | undefined,
) => { items: Item[]; text: string } | undefined;

export type IdeaAction = "pick" | "reject" | "undo" | "yes";

export interface IdeaStepResult<N = unknown> {
  cursor?: string;
  open?: N;
  toggle?: string;
  act?: IdeaAction;
}

/**
 * The marks: a row's id to `{ title }`, the title it had when it was marked. The id is a place in
 * the file, so another program adding an item above would leave a mark on the item that took the
 * place; a mark holds only while its row has the same title.
 */
export type Marks = Record<string, { title: string }>;

export type IdeaDecisionVerb = "pick" | "reject";

export interface TextEdit {
  from: number;
  to: number;
  text: string;
}

export type UnreadableReason = "unclosed" | "status" | "others";

export interface UnreadableResult {
  index: number;
  why: UnreadableReason;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const NUMBERED = /^(\d+)\.\s+(\S.*)$/;
/** The names a field line may start with, as the real files write them. */
const NAMES = [
  "Evidence",
  "Layer",
  "Fix",
  "Basis",
  "Why",
  "Size",
  "Next",
  "Needs",
  "Reverses",
  "Status",
];
const NAME = NAMES.join("|");
const FIELD = new RegExp(
  `^(\\s*(?:[-*]\\s+)?)(?:\\*\\*)?(${NAME})(?::\\*\\*|\\*\\*:|:)[ \\t]*(.*)$`,
);

/** The file's line end: the first one it has, else `\n`. */
const eolOf = (text: string): string =>
  /\r\n/.test(text.slice(0, text.search(/\n|$/) + 1)) ? "\r\n" : "\n";

/**
 * The numbered items of a note, in order, each with the text range it covers (`from` to `to`, in
 * characters of `text`): from its heading to the next heading of level three
 * or higher, or the end. Headings in code fences and front matter are not items (`headingsOf`).
 * `edit` is where a decision would go: the item's `Status:` piece if it has one, else where a new
 * line is inserted (`insertAt`, after the last line of text of the item, with `lead` written first
 * when that line has no end), whether the item's fields are bullets (`bullet`), and `eol`.
 * `lines` are the item's field lines, which the reader draws as fields.
 */
export function itemsOf(text: string): ItemsResult {
  const eol = eolOf(text);
  const headings = headingsOf(text);
  const items: Item[] = [];
  // From the end, so the next heading of level three or higher is the one last seen: one pass.
  let to = text.length;
  for (let i = headings.length - 1; i >= 0; i--) {
    const heading = headings[i];
    if (!heading) continue;
    const numbered = heading.level === 3 ? NUMBERED.exec(heading.text) : null;
    if (numbered && numbered[1] !== undefined && numbered[2] !== undefined)
      items.push(readItem(text, heading.offset, to, Number(numbered[1]), numbered[2], eol));
    if (heading.level <= 3) to = heading.offset;
  }
  items.reverse();
  return { items, eol };
}

const BLANK = (c: string | undefined): boolean => c === " " || c === "\t";
const NAME_AHEAD = new RegExp(`(?:\\*\\*)?(?:${NAME})(?::\\*\\*|\\*\\*:|:)`, "y");

interface FieldPiece {
  from: number;
  text: string;
}

/**
 * The pieces of a line of fields, each with where it starts in the line. Found from each dot, so a
 * long run of spaces or tabs is walked once (a pattern with `[ \t]+` before the dot is quadratic).
 */
function piecesOf(rest: string): FieldPiece[] {
  const out: FieldPiece[] = [];
  let from = 0;
  let search = 0;
  for (let dot = rest.indexOf("·", search); dot >= 0; dot = rest.indexOf("·", search)) {
    search = dot + 1;
    let before = dot;
    while (before > from && BLANK(rest[before - 1])) before--;
    let after = dot + 1;
    while (after < rest.length && BLANK(rest[after])) after++;
    if (before === dot || after === dot + 1) continue;
    NAME_AHEAD.lastIndex = after;
    if (!NAME_AHEAD.test(rest)) continue;
    out.push({ from, text: rest.slice(from, before) });
    from = after;
    search = after;
  }
  out.push({ from, text: rest.slice(from) });
  return out;
}

const PIECE = new RegExp(`^(?:\\*\\*)?(${NAME})(?::\\*\\*|\\*\\*:|:)[ \\t]*(.*)$`);

function readItem(
  text: string,
  from: number,
  to: number,
  number: number,
  title: string,
  eol: string,
): Item {
  const fields: ItemField[] = [];
  const lines: LineSpan[] = [];
  let size: string | null = null;
  let status: string | null = null;
  let span: StatusSpan | null = null;
  let bullet: string | null = null;
  let prefix: string | null = null;
  let fence: { char: string; size: number } | null = null;
  let kind: "heading" | "fence" | "prose" | "field" = "heading";
  const head = text.indexOf("\n", from);
  let at = head < 0 || head >= to ? to : head + 1;
  let lastEnd = at;
  while (at < to) {
    let end = text.indexOf("\n", at);
    end = end < 0 || end >= to ? to : end;
    const full = Math.min(end + 1, to);
    const line = text.slice(at, end).replace(/\r$/, "");
    if (line.trim()) lastEnd = full;
    const open = FENCE.exec(line);
    const openMark = open?.[1];
    const openRest = open?.[2] ?? "";
    if (line.trim()) kind = fence || open ? "fence" : "prose";
    if (fence) {
      if (
        openMark &&
        openMark[0] === fence.char &&
        openMark.length >= fence.size &&
        !openRest.trim()
      )
        fence = null;
    } else if (openMark && !(openMark[0] === "`" && openRest.includes("`"))) {
      fence = { char: openMark.charAt(0), size: openMark.length };
    } else {
      const field = FIELD.exec(line);
      if (field) {
        const lead = field[1] ?? "";
        kind = "field";
        lines.push({ from: at, to: full });
        if (bullet === null) bullet = /[-*]\s+$/.test(lead) ? "- " : "";
        prefix ??= lead;
        const pieces = piecesOf(line.slice(lead.length));
        for (const piece of pieces) {
          const m = PIECE.exec(piece.text);
          if (!m || m[1] === undefined || m[2] === undefined) continue;
          const value = m[2].trim();
          if (m[1] === "Size") size ??= value || null;
          else if (m[1] === "Status") {
            if (span !== null) continue;
            // A status line with no words records nothing, but it is the line a decision replaces.
            status = value || null;
            const own = pieces.length === 1;
            const place = at + lead.length + piece.from;
            span = { from: own ? at : place, to: place + piece.text.trimEnd().length, own };
          } else if (value) fields.push({ name: m[1], value });
        }
      }
    }
    at = full;
  }
  return {
    number,
    title: clean(title),
    size: size === null ? null : clean(size),
    status: status === null ? null : clean(status),
    fields: fields.map((f) => ({ name: f.name, value: clean(f.value) })),
    from,
    to,
    unclosed: fence !== null,
    lines,
    edit: {
      status: span,
      insertAt: lastEnd,
      lead: text[lastEnd - 1] === "\n" ? "" : eol,
      bullet: bullet ?? "",
      // A new line without a bullet after a quote or prose would join that paragraph.
      blank: !bullet && kind === "prose",
      prefix: prefix ?? "",
      eol,
    },
  };
}

/**
 * What a section of an item says besides its heading and its field lines, which the reader draws
 * itself: the words around them, cleaned, from `from` to `to` of `text` (the section's range).
 */
export function remainderOf(text: string, from: number, to: number, item: Item): string {
  const nl = text.indexOf("\n", from);
  const cuts: LineSpan[] = [{ from, to: nl < 0 || nl >= to ? to : nl + 1 }, ...item.lines];
  let out = "";
  let at = from;
  for (const cut of cuts.sort((a, b) => a.from - b.from)) {
    if (cut.from >= to || cut.to <= at) continue;
    out += text.slice(at, Math.max(at, cut.from));
    at = Math.min(to, cut.to);
  }
  return clean(out + text.slice(at, to)).trim();
}

/**
 * The words of `item` in the `i`th of the outline's `sections` beside its fields, with the link
 * definitions the outline added after the section's own words. `text` is the cleaned note.
 */
export function restOf(
  text: string,
  sections: readonly OutlineSection[],
  i: number,
  item: Item,
): string {
  const section = sections[i];
  if (!section) return "";
  const { offset, text: drawn } = section;
  const end = sections[i + 1]?.offset ?? text.length;
  const left = remainderOf(text, offset, end, item);
  return left && (left + drawn.slice(text.slice(offset, end).trimEnd().length)).trimEnd();
}

/**
 * The `i`th of the outline's `sections` when it lies inside `item` but doesn't start it (a `####`
 * heading under the item): its own words without the item's field lines, which the reader draws
 * once, at the item's head.
 */
export function keepOf(
  text: string,
  sections: readonly OutlineSection[],
  i: number,
  item: Item,
): string {
  const section = sections[i];
  if (!section) return "";
  const { offset, text: drawn } = section;
  const end = sections[i + 1]?.offset ?? text.length;
  let out = "";
  let at = offset;
  for (const cut of item.lines) {
    if (cut.to <= offset || cut.from >= end) continue;
    out += text.slice(at, Math.max(at, cut.from));
    at = Math.min(end, cut.to);
  }
  out += text.slice(at, end);
  return (out.trimEnd() + drawn.slice(text.slice(offset, end).trimEnd().length)).trimEnd();
}

const SIZE_NAMES: Readonly<Record<string, string>> = {
  S: "Small",
  M: "Medium",
  L: "Large",
};

/** The sizes a file writes, as the row names them; any other value is shown as written. */
export const sizeOf = (size: string): string | undefined =>
  SIZE_NAMES[String(size).toUpperCase()] ??
  // "?" and "-" record nothing: the column stays blank.
  (/[\p{L}\p{N}]/u.test(String(size)) ? size : undefined);

// A status that records a decision starts with one of these words, in the file's own words. What
// does not (open, a to-do, an investigation, "not built") is not claimed to be one.
const DECIDED =
  /^(?:mostly |partly |partially )?(?:picked|rejected|declined|built|implemented|done|decided|deferred|fixed|landed|dropped|accepted|shipped|merged|superseded|obsolete)\b/i;

/**
 * What an item's recorded status says: `decided` only when it starts with a word of a decision
 * (picked, rejected, declined, built, done, deferred ...), and `word`, the status as written, to
 * draw either way. An empty status is none; a value that can't be placed ("investigated ...",
 * "open ...", "not built") is No decision, with its words kept to be shown.
 */
export function decisionOf(status: string | null | undefined): Decision {
  const word = status?.trim() ? status.trim() : null;
  return { decided: word !== null && DECIDED.test(word), word };
}

const stem = (note: Pick<IdeaNote, "path" | "name">): string =>
  (note.path ?? note.name).split("/").pop()?.replace(/\.md$/i, "") ?? note.name;

/** A file's name as its group heading: its title without the label before it ("Findings:") and the parenthesis at the end. */
export const headOf = (title: string): string => {
  const bare = clean(title).replace(/^(?:findings?|ideas?):\s+(?=\S)/i, "");
  return clean(bare.replace(/\s*\([^()]*\)\s*$/, "")) || bare;
};

/**
 * What a row of the list takes in a panel `width` wide, before it is drawn: its title (cut at the
 * second line), the lines it takes, and the height of the row with the gap above a plain file. A
 * status word or a read still to come takes a line of its own.
 */
export function ideaLayout(row: IdeaLayoutRow, width: number): IdeaLayout {
  const item = row.state === "item";
  // The list's inset, the row's padding, the mark and its gap, the size column and its gap.
  const inside = item ? width - 20 - 20 - 26 - IDEA_SIZE - 10 : width - 20 - 20 - 40;
  const laid = item ? layoutOf(row.title, inside, TITLE_SIZE, 2, true) : null;
  const title = laid ? laid.text : row.title;
  const lines = laid ? laid.lines : 1;
  const extra = (item && row.word) || row.state === "unread" ? IDEA_WORD + 1 : 0;
  return {
    title,
    lines,
    size: 2 * IDEA_PAD + lines * IDEA_LINE + extra + (item ? 0 : IDEA_APART),
  };
}

/**
 * The files of the Ideas list, newest first, each as a group: a file with numbered items has
 * `items`, one with none (or not read yet) has `items` null and is a plain row. `rows` are what
 * the shown `view` draws and the keys walk: `"open"` is No decision (items without a decision,
 * and every plain row), `"decided"` the items with one. `undecided` and `decided` count both views.
 */
export function ideasOf<N extends IdeaNote>(
  snapshot: IdeaSnapshot<N> | null | undefined,
  textOf: TextOf<N>,
  entryOf: (note: N) => IdeaEntry,
  view: IdeaView = "open",
  derive?: Derive<N>,
  over?: IdeaOver<N>,
): IdeasResult<N> {
  const of = deriving(textOf, derive);
  const notes = (snapshot?.groups ?? [])
    .filter((group) => !group.isMemory && !group.isArtifact)
    .flatMap((group) => group.notes)
    .filter((note) => (note.type === "idea" || note.type === "finding") && note.kind === "markdown")
    .sort((a, b) => b.at - a.at);
  let undecided = 0;
  let decided = 0;
  const groups: IdeaGroup<N>[] = [];
  const rows: IdeaRow<N>[] = [];
  for (const note of notes) {
    const written = over?.(note, textOf(note));
    const found =
      written ?? of(note, "ideas.read", (text) => ({ items: itemsOf(text).items, text }));
    const text = found === undefined ? undefined : found.text;
    const items = found?.items ?? [];
    const title = headOf(entryOf(note).title ?? stem(note));
    if (!items.length) {
      const row: IdeaPlainRow<N> = {
        id: note.id,
        note,
        title,
        decided: false,
        state: text === undefined ? "unread" : "plain",
      };
      groups.push({ note, title, items: null, rows: [row] });
      undecided++;
      if (view === "open") rows.push(row);
      continue;
    }
    const mine: IdeaItemRow<N>[] = items.map((item, index) => {
      const { decided: isDecided, word } = decisionOf(item.status);
      return {
        id: `${note.id}#${index}`,
        note,
        index,
        number: item.number,
        title: item.title,
        size: item.size === null ? undefined : sizeOf(item.size),
        word,
        decided: isDecided,
        state: "item",
        item,
        text,
      };
    });
    for (const row of mine) {
      if (row.decided) decided++;
      else undecided++;
    }
    const shown = mine.filter((row) => row.decided === (view === "decided"));
    if (shown.length) {
      groups.push({ note, title, items, rows: shown });
      rows.push(...shown);
    }
  }
  return { groups, rows, undecided, decided };
}

/**
 * A key in the list: the row the cursor moves to, the file Enter opens, a mark toggled (space), or
 * what p, r, u and y ask for (Pick, Reject, Undo, and yes to a replacement).
 * Returns null when the key is not the list's.
 */
export function stepIdeas<R extends { id: string; note?: unknown; state?: string }>(
  rows: readonly R[],
  cursor: string | null | undefined,
  key: string,
): IdeaStepResult<R["note"]> | null {
  const at = rows.findIndex((row) => row.id === cursor);
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    if (!rows.length) return {};
    const target = rows[Math.min(rows.length - 1, Math.max(0, at < 0 ? 0 : at + step))];
    return target ? { cursor: target.id } : {};
  }
  if (key === "enter" && at >= 0) {
    const row = rows[at];
    return row ? { open: row.note } : null;
  }
  if ((key === "space" || key === " ") && at >= 0) {
    const row = rows[at];
    if (row?.state === "item") return { toggle: row.id };
  }
  if (key === "p") return { act: "pick" };
  if (key === "r") return { act: "reject" };
  if (key === "u") return { act: "undo" };
  if (key === "y") return { act: "yes" };
  return null;
}

/** Whether `row` is marked. */
export const isMarked = (chosen: Readonly<Marks>, row: { id: string; title?: string }): boolean => {
  const mark = chosen[row.id];
  return mark !== undefined && mark.title === row.title;
};

/** The marks after `row` was pressed or the space key was on it. */
export function toggledIdea(chosen: Readonly<Marks>, row: { id: string; title: string }): Marks {
  const next: Marks = { ...chosen };
  if (isMarked(chosen, row)) delete next[row.id];
  else next[row.id] = { title: row.title };
  return next;
}

/**
 * The marks that still hold in `list`: a row gone from a file that was read, or with another
 * title, loses its mark, and is not only left out of what is drawn. `chosen` itself when nothing
 * changed.
 */
export function heldMarks(
  list: {
    rows: readonly { id: string; title: string }[];
    groups: readonly { note: { id: string }; items: unknown }[];
  },
  chosen: Marks,
): Marks {
  const byId = new Map(list.rows.map((row) => [row.id, row]));
  const unread = new Set(list.groups.filter((g) => g.items === null).map((g) => g.note.id));
  const next: Marks = {};
  let changed = false;
  for (const [id, mark] of Object.entries(chosen)) {
    const row = byId.get(id);
    // A file not read at the moment says nothing of its rows: the mark waits.
    const holds = row ? row.title === mark.title : unread.has(id.slice(0, id.lastIndexOf("#")));
    if (holds) next[id] = mark;
    else changed = true;
  }
  return changed ? next : chosen;
}

type ItemRowOf<R> = Extract<R, { state: "item" }> extends never ? R : Extract<R, { state: "item" }>;

/** The item rows among `rows` that have a mark. */
export const chosenIdeas = <R extends { id: string; title?: string; state: string }>(
  rows: readonly R[],
  chosen: Readonly<Marks>,
): ItemRowOf<R>[] =>
  rows.filter((row) => row.state === "item" && isMarked(chosen, row)) as ItemRowOf<R>[];

/** What Pick and Reject act on: the chosen item rows, or the item row under the cursor. */
export function targetsOfIdeas<R extends { id: string; title?: string; state: string }>(
  rows: readonly R[],
  chosen: Readonly<Marks>,
  cursor: string | null | undefined,
): ItemRowOf<R>[] {
  const marked = chosenIdeas(rows, chosen);
  if (marked.length) return marked;
  const under = rows.find((row) => row.id === cursor);
  return under?.state === "item" ? ([under] as ItemRowOf<R>[]) : [];
}

/** `2026-12-16`, in the clock's local time. */
export function dateOf(ms: number): string {
  const d = new Date(ms);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The words a decision records: `picked 2026-12-16`. */
export const wordsOfDecision = (verb: IdeaDecisionVerb, ms: number): string =>
  `${verb === "pick" ? "picked" : "rejected"} ${dateOf(ms)}`;

/**
 * The change that gives `item` of `text` the status `words`, in the form the file uses: the
 * status line replaced where it is (its bullet, bold and indent kept), else a new line after the
 * item's last line of text, with the item's own indent and bullet and the file's line end. A file
 * without a last line end stays without one. Offsets are string offsets, as `itemsOf` gives them.
 */
export function statusEdit(text: string, item: Pick<Item, "edit">, words: string): TextEdit | null {
  const e = item.edit;
  if (e.status) {
    const old = text.slice(e.status.from, e.status.to);
    const m = /^(\s*(?:[-*]\s+)?(?:\*\*)?Status(?::\*\*|\*\*:|:))/.exec(old);
    if (!m || m[1] === undefined) return null;
    return { from: e.status.from, to: e.status.to, text: `${m[1]} ${words}` };
  }
  const line = `${e.prefix}Status: ${words}`;
  const gap = e.blank ? e.eol : "";
  return {
    from: e.insertAt,
    to: e.insertAt,
    text: e.lead ? e.lead + gap + line : gap + line + e.eol,
  };
}

/** `text` with `edits` (from the same text, not overlapping) applied. */
export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.from - a.from))
    out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}

/**
 * Why `after` (the text with the edits applied) is not the file it should be, or null when it is:
 * the item at each edited place must have the new status and every other item must be as it was.
 * @param before the items of the text the edits were made against
 * @param after
 * @param edited place in the file -> the status it must have now
 */
export function unreadable(
  before: readonly Item[],
  after: string,
  edited: ReadonlyMap<number, string>,
): UnreadableResult | null {
  const now = itemsOf(after).items;
  if (now.length !== before.length) return { index: [...edited.keys()][0] ?? 0, why: "others" };
  for (const [index, words] of edited) {
    const cur = now[index];
    if (!cur || cur.status !== words) {
      return { index, why: before[index]?.unclosed ? "unclosed" : "status" };
    }
  }
  const same = (a: Item, b: Item | undefined): boolean =>
    b !== undefined &&
    a.number === b.number &&
    a.title === b.title &&
    a.size === b.size &&
    a.status === b.status &&
    JSON.stringify(a.fields) === JSON.stringify(b.fields);
  const other = before.findIndex((item, i) => !edited.has(i) && !same(item, now[i]));
  return other < 0 ? null : { index: other, why: "others" };
}

/**
 * Where the cursor goes after a decision: where it was if its row is still drawn, else the next
 * row of `before` that is still in `after`, else the last one.
 */
export function cursorAfter(
  before: readonly { id: string }[],
  after: readonly { id: string }[],
  cursor: string | null,
): string | null {
  if (cursor === null || after.some((row) => row.id === cursor)) return cursor;
  const at = Math.max(
    0,
    before.findIndex((row) => row.id === cursor),
  );
  const left = new Set(after.map((row) => row.id));
  // The next row that is still there, several rows may have left at once; else the last.
  const next = before.slice(at).find((row) => left.has(row.id));
  return next?.id ?? after[after.length - 1]?.id ?? null;
}

/**
 * Whether `raw`, an item of the file's own text, is the item `drawn` of the cleaned text: the
 * number and the words, so that a bar never acts on another item when the two lists differ.
 */
export const sameItem = (
  raw: Pick<Item, "number" | "title"> | null | undefined,
  drawn: Pick<Item, "number" | "title"> | null | undefined,
): boolean => Boolean(raw && drawn && raw.number === drawn.number && raw.title === drawn.title);
