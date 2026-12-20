// What the Ideas list and the reader of an idea or finding file hold, without drawing: a file's
// numbered items (`### N. Title`) with size, fields and the status they record, which of them is
// decided, and where a decision would be written. A spec imports it as is. A note's text is
// untrusted, so every string a row or the reader draws is cleaned here.
import { clean } from "@agents/notes/clean.ts";
import { headingsOf } from "../readers/contents.pure.js";
import { deriving } from "./plans.pure.js";
import { layoutOf } from "./fit.pure.js";
import { IDEA_APART, IDEA_LINE, IDEA_PAD, IDEA_SIZE, IDEA_WORD, TITLE_SIZE } from "../ui.js";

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
/**
 * @typedef {{ from: number, to: number, own: boolean }} StatusSpan A `Status:` piece of the text; `own`: it is a whole line of its own (bullet included), else a piece of a line of fields.
 * @typedef {{ status: StatusSpan | null, insertAt: number, lead: string, bullet: string, blank: boolean, prefix: string, eol: string }} Place
 * @typedef {{ number: number, title: string, size: string | null, status: string | null,
 *   fields: { name: string, value: string }[], from: number, to: number,
 *   unclosed: boolean, lines: { from: number, to: number }[], edit: Place }} Item
 */

/** The file's line end: the first one it has, else `\n`. */
const eolOf = (text) => (/\r\n/.test(text.slice(0, text.search(/\n|$/) + 1)) ? "\r\n" : "\n");

/**
 * The numbered items of a note, in order, each with the text range it covers (`from` to `to`, in
 * characters of `text`): from its heading to the next heading of level three
 * or higher, or the end. Headings in code fences and front matter are not items (`headingsOf`).
 * `edit` is where a decision would go: the item's `Status:` piece if it has one, else where a new
 * line is inserted (`insertAt`, after the last line of text of the item, with `lead` written first
 * when that line has no end), whether the item's fields are bullets (`bullet`), and `eol`.
 * `lines` are the item's field lines, which the reader draws as fields.
 * @param {string} text
 * @returns {{ items: Item[], eol: string }}
 */
export function itemsOf(text) {
  const eol = eolOf(text);
  const headings = headingsOf(text);
  /** @type {Item[]} */
  const items = [];
  // From the end, so the next heading of level three or higher is the one last seen: one pass.
  let to = text.length;
  for (let i = headings.length - 1; i >= 0; i--) {
    const heading = headings[i];
    const numbered = heading.level === 3 ? NUMBERED.exec(heading.text) : null;
    if (numbered)
      items.push(readItem(text, heading.offset, to, Number(numbered[1]), numbered[2], eol));
    if (heading.level <= 3) to = heading.offset;
  }
  items.reverse();
  return { items, eol };
}

const BLANK = (c) => c === " " || c === "\t";
const NAME_AHEAD = new RegExp(`(?:\\*\\*)?(?:${NAME})(?::\\*\\*|\\*\\*:|:)`, "y");

/**
 * The pieces of a line of fields, each with where it starts in the line. Found from each dot, so a
 * long run of spaces or tabs is walked once (a pattern with `[ \t]+` before the dot is quadratic).
 */
function piecesOf(rest) {
  const out = [];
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

function readItem(text, from, to, number, title, eol) {
  const fields = [];
  const lines = [];
  let size = null;
  let status = null;
  let span = null;
  let bullet = null;
  let prefix = null;
  let fence = null;
  let kind = "heading";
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
    if (line.trim()) kind = fence || open ? "fence" : "prose";
    if (fence) {
      if (open && open[1][0] === fence.char && open[1].length >= fence.size && !open[2].trim())
        fence = null;
    } else if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
      fence = { char: open[1][0], size: open[1].length };
    } else {
      const field = FIELD.exec(line);
      if (field) {
        kind = "field";
        lines.push({ from: at, to: full });
        if (bullet === null) bullet = /[-*]\s+$/.test(field[1]) ? "- " : "";
        prefix ??= field[1];
        const pieces = piecesOf(line.slice(field[1].length));
        for (const piece of pieces) {
          const m = PIECE.exec(piece.text);
          if (!m) continue;
          const value = m[2].trim();
          if (m[1] === "Size") size ??= value || null;
          else if (m[1] === "Status") {
            if (span !== null) continue;
            // A status line with no words records nothing, but it is the line a decision replaces.
            status = value || null;
            const own = pieces.length === 1;
            const place = at + field[1].length + piece.from;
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
 * @param {string} text
 * @param {Item} item
 */
export function remainderOf(text, from, to, item) {
  const nl = text.indexOf("\n", from);
  const cuts = [{ from, to: nl < 0 || nl >= to ? to : nl + 1 }, ...item.lines];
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
 * @param {{ offset: number, text: string }[]} sections
 */
export function restOf(text, sections, i, item) {
  const { offset, text: drawn } = sections[i];
  const end = sections[i + 1]?.offset ?? text.length;
  const left = remainderOf(text, offset, end, item);
  return left && (left + drawn.slice(text.slice(offset, end).trimEnd().length)).trimEnd();
}

/**
 * The `i`th of the outline's `sections` when it lies inside `item` but doesn't start it (a `####`
 * heading under the item): its own words without the item's field lines, which the reader draws
 * once, at the item's head.
 * @param {string} text
 * @param {{ offset: number, text: string }[]} sections
 * @param {number} i
 * @param {Item} item
 */
export function keepOf(text, sections, i, item) {
  const { offset, text: drawn } = sections[i];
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

/** The sizes a file writes, as the row names them; any other value is shown as written. */
export const sizeOf = (size) =>
  ({ S: "Small", M: "Medium", L: "Large" })[String(size).toUpperCase()] ??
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
 * @param {string | null | undefined} status
 */
export function decisionOf(status) {
  const word = status?.trim() ? status.trim() : null;
  return { decided: word !== null && DECIDED.test(word), word };
}

const stem = (note) =>
  (note.path ?? note.name).split("/").pop()?.replace(/\.md$/i, "") ?? note.name;

/** A file's name as its group heading: its title without the label before it ("Findings:") and the parenthesis at the end. */
export const headOf = (title) => {
  const bare = clean(title).replace(/^(?:findings?|ideas?):\s+(?=\S)/i, "");
  return clean(bare.replace(/\s*\([^()]*\)\s*$/, "")) || bare;
};

/**
 * What a row of the list takes in a panel `width` wide, before it is drawn: its title (cut at the
 * second line), the lines it takes, and the height of the row with the gap above a plain file. A
 * status word or a read still to come takes a line of its own.
 * @param {{ state: string, title: string, word?: string | null }} row
 * @returns {{ title: string, lines: number, size: number }}
 */
export function ideaLayout(row, width) {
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
 * @typedef {{ id: string, note: any, index?: number, number?: number, title: string, size?: string, word?: string | null, decided: boolean, state: "item" | "plain" | "unread" }} IdeaRow
 */

/**
 * The files of the Ideas list, newest first, each as a group: a file with numbered items has
 * `items`, one with none (or not read yet) has `items` null and is a plain row. `rows` are what
 * the shown `view` draws and the keys walk: `"open"` is No decision (items without a decision,
 * and every plain row), `"decided"` the items with one. `undecided` and `decided` count both views.
 * @param {{ groups?: { isMemory?: boolean, notes: any[] }[] } | null | undefined} snapshot
 * @param {(note: any) => string | undefined} textOf the catalogue's cached text
 * @param {(note: any) => { title: string }} entryOf the catalogue's entry
 * @param {"open" | "decided"} [view]
 * @param {<T>(note: any, name: string, fn: (text: string) => T) => T | undefined} [derive] the catalogue's `derive`: what is worked out of a text, kept
 * @param {(note: any, cached: string | undefined) => { items: Item[], text: string } | undefined} [over] what a write made, until the catalogue has read it: the file's items now, and the text they are of
 */
export function ideasOf(
  snapshot,
  textOf,
  entryOf,
  view = "open",
  derive = undefined,
  over = undefined,
) {
  const of = deriving(textOf, derive);
  const notes = (snapshot?.groups ?? [])
    .filter((group) => !group.isMemory && !group.isArtifact)
    .flatMap((group) => group.notes)
    .filter((note) => (note.type === "idea" || note.type === "finding") && note.kind === "markdown")
    .sort((a, b) => b.at - a.at);
  let undecided = 0;
  let decided = 0;
  const groups = [];
  const rows = [];
  for (const note of notes) {
    const written = over?.(note, textOf(note));
    const found =
      written ?? of(note, "ideas.read", (text) => ({ items: itemsOf(text).items, text }));
    const text = found === undefined ? undefined : found.text;
    const items = found?.items ?? [];
    const title = headOf(entryOf(note).title ?? stem(note));
    if (!items.length) {
      const row = {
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
    const mine = items.map((item, index) => {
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
 * @returns {{ cursor?: string, open?: object, toggle?: string, act?: "pick" | "reject" | "undo" | "yes" } | null} null when the key is not the list's.
 */
export function stepIdeas(rows, cursor, key) {
  const at = rows.findIndex((row) => row.id === cursor);
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    if (!rows.length) return {};
    return { cursor: rows[Math.min(rows.length - 1, Math.max(0, at < 0 ? 0 : at + step))].id };
  }
  if (key === "enter" && at >= 0) return { open: rows[at].note };
  if ((key === "space" || key === " ") && at >= 0 && rows[at].state === "item")
    return { toggle: rows[at].id };
  if (key === "p") return { act: "pick" };
  if (key === "r") return { act: "reject" };
  if (key === "u") return { act: "undo" };
  if (key === "y") return { act: "yes" };
  return null;
}

/**
 * The marks: a row's id to `{ title }`, the title it had when it was marked. The id is a place in
 * the file, so another program adding an item above would leave a mark on the item that took the
 * place; a mark holds only while its row has the same title.
 * @typedef {Record<string, { title: string }>} Marks
 */

/** Whether `row` is marked. */
export const isMarked = (chosen, row) =>
  Boolean(chosen[row.id]) && chosen[row.id].title === row.title;

/** The marks after `row` was pressed or the space key was on it. */
export function toggledIdea(chosen, row) {
  const next = { ...chosen };
  if (isMarked(chosen, row)) delete next[row.id];
  else next[row.id] = { title: row.title };
  return next;
}

/**
 * The marks that still hold in `list`: a row gone from a file that was read, or with another
 * title, loses its mark, and is not only left out of what is drawn. `chosen` itself when nothing
 * changed.
 * @param {{ rows: { id: string, title: string }[], groups: { note: { id: string }, items: unknown }[] }} list
 * @param {Marks} chosen
 */
export function heldMarks(list, chosen) {
  const byId = new Map(list.rows.map((row) => [row.id, row]));
  const unread = new Set(list.groups.filter((g) => g.items === null).map((g) => g.note.id));
  const next = {};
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

/** The item rows among `rows` that have a mark. */
export const chosenIdeas = (rows, chosen) =>
  rows.filter((row) => row.state === "item" && isMarked(chosen, row));

/** What Pick and Reject act on: the chosen item rows, or the item row under the cursor. */
export function targetsOfIdeas(rows, chosen, cursor) {
  const marked = chosenIdeas(rows, chosen);
  if (marked.length) return marked;
  const under = rows.find((row) => row.id === cursor);
  return under?.state === "item" ? [under] : [];
}

/** `2026-12-16`, in the clock's local time. */
export function dateOf(ms) {
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The words a decision records: `picked 2026-12-16`. */
export const wordsOfDecision = (verb, ms) =>
  `${verb === "pick" ? "picked" : "rejected"} ${dateOf(ms)}`;

/**
 * The change that gives `item` of `text` the status `words`, in the form the file uses: the
 * status line replaced where it is (its bullet, bold and indent kept), else a new line after the
 * item's last line of text, with the item's own indent and bullet and the file's line end. A file
 * without a last line end stays without one. Offsets are string offsets, as `itemsOf` gives them.
 * @returns {{ from: number, to: number, text: string } | null}
 */
export function statusEdit(text, item, words) {
  const e = item.edit;
  if (e.status) {
    const old = text.slice(e.status.from, e.status.to);
    const m = /^(\s*(?:[-*]\s+)?(?:\*\*)?Status(?::\*\*|\*\*:|:))/.exec(old);
    if (!m) return null;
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
export function applyEdits(text, edits) {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.from - a.from))
    out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}

/**
 * Why `after` (the text with the edits applied) is not the file it should be, or null when it is:
 * the item at each edited place must have the new status and every other item must be as it was.
 * @param {Item[]} before the items of the text the edits were made against
 * @param {string} after
 * @param {Map<number, string>} edited place in the file -> the status it must have now
 * @returns {null | { index: number, why: "unclosed" | "status" | "others" }}
 */
export function unreadable(before, after, edited) {
  const now = itemsOf(after).items;
  if (now.length !== before.length) return { index: [...edited.keys()][0], why: "others" };
  for (const [index, words] of edited) {
    if (now[index].status !== words) {
      return { index, why: before[index].unclosed ? "unclosed" : "status" };
    }
  }
  const same = (a, b) =>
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
 * @param {{ id: string }[]} before
 * @param {{ id: string }[]} after
 * @param {string | null} cursor
 */
export function cursorAfter(before, after, cursor) {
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
export const sameItem = (raw, drawn) =>
  Boolean(raw) && raw.number === drawn.number && raw.title === drawn.title;
