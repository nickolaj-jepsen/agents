// What the Ideas list and the reader of an idea or finding file hold, without drawing: a file's
// numbered items (`### N. Title`) with size, fields and the status they record, which of them is
// decided, and where a decision would be written. A spec imports it as is. A note's text is
// untrusted, so every string a row or the reader draws is cleaned here.
import { clean } from "@agents/notes/clean.ts";
import { headingsOf } from "../readers/contents.pure.js";
import { deriving } from "./plans.pure.js";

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
/** Fields share a line, set apart by ` · `: only before a name does that split. */
const JOIN = new RegExp(`[ \\t]+·[ \\t]+(?=(?:\\*\\*)?(?:${NAME})(?::\\*\\*|\\*\\*:|:))`);

/**
 * @typedef {{ from: number, to: number, own: boolean }} StatusSpan A `Status:` piece of the text; `own`: it is a whole line of its own (bullet included), else a piece of a line of fields.
 * @typedef {{ status: StatusSpan | null, insertAt: number, lead: string, bullet: string, prefix: string, eol: string }} Place
 * @typedef {{ number: number, title: string, size: string | null, status: string | null,
 *   fields: { name: string, value: string }[], from: number, to: number,
 *   bytes: { from: number, to: number }, lines: { from: number, to: number }[], edit: Place }} Item
 */

// Herdr's runtime has no TextEncoder: the UTF-8 length is counted by hand.
function bytesBefore(text, at) {
  let bytes = 0;
  for (let i = 0; i < at; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c < 0xdc00) {
      // A surrogate pair is four bytes: counted on the high half, the low half adds none.
      bytes += 4;
    } else if (c >= 0xdc00 && c < 0xe000) bytes += 0;
    else bytes += 3;
  }
  return bytes;
}

/** The file's line end: the first one it has, else `\n`. */
const eolOf = (text) => (/\r\n/.test(text.slice(0, text.search(/\n|$/) + 1)) ? "\r\n" : "\n");

/**
 * The numbered items of a note, in order, each with the text range it covers (`from` to `to`, in
 * characters of `text`, and `bytes` in UTF-8): from its heading to the next heading of level three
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
  headings.forEach((heading, i) => {
    const numbered = heading.level === 3 ? NUMBERED.exec(heading.text) : null;
    if (!numbered) return;
    const next = headings.slice(i + 1).find((h) => h.level <= 3);
    const to = next ? next.offset : text.length;
    items.push(readItem(text, heading.offset, to, Number(numbered[1]), numbered[2], eol));
  });
  return { items, eol };
}

/** The pieces of a line of fields, each with where it starts in the line. */
function piecesOf(rest) {
  const out = [];
  const join = new RegExp(JOIN.source, "g");
  let from = 0;
  for (let m = join.exec(rest); m; m = join.exec(rest)) {
    out.push({ from, text: rest.slice(from, m.index) });
    from = m.index + m[0].length;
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
    if (fence) {
      if (open && open[1][0] === fence.char && open[1].length >= fence.size && !open[2].trim())
        fence = null;
    } else if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
      fence = { char: open[1][0], size: open[1].length };
    } else {
      const field = FIELD.exec(line);
      if (field) {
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
    bytes: { from: bytesBefore(text, from), to: bytesBefore(text, to) },
    lines,
    edit: {
      status: span,
      insertAt: lastEnd,
      lead: text[lastEnd - 1] === "\n" ? "" : eol,
      bullet: bullet ?? "",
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

/** The sizes a file writes, as the row names them; any other value is shown as written. */
export const sizeOf = (size) =>
  ({ S: "Small", M: "Medium", L: "Large" })[String(size).toUpperCase()] ?? size;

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

/** A file's name as its group heading: its title without the parenthesis at the end. */
export const headOf = (title) => clean(title.replace(/\s*\([^()]*\)\s*$/, "")) || clean(title);

/**
 * @typedef {{ id: string, note: any, number?: number, title: string, size?: string, word?: string | null, decided: boolean, state: "item" | "plain" | "unread" }} IdeaRow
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
    .filter((group) => !group.isMemory)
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
    const mine = items.map((item) => {
      const { decided: isDecided, word } = decisionOf(item.status);
      return {
        id: `${note.id}#${item.number}`,
        note,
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

/** The item rows among `rows` that have a mark. */
export const chosenIdeas = (rows, chosen) =>
  rows.filter((row) => row.state === "item" && chosen[row.id]);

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
  return { from: e.insertAt, to: e.insertAt, text: e.lead ? e.lead + line : line + e.eol };
}

/** `text` with `edits` (from the same text, not overlapping) applied. */
export function applyEdits(text, edits) {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.from - a.from))
    out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}
