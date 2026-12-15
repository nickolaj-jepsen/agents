// What the Fixes list holds and how its keys walk it, without drawing: a spec imports it as is.
// Docfix's own `parse` and `openQueue` decide what a fix is and which are open; nothing here parses
// a second time. A note's text is untrusted, so every string a row or the reader draws is cleaned.
import { clean } from "@agents/notes/clean.ts";
import { deriving } from "./plans.pure.js";
import {
  evidenceBlocks,
  evidenceLabel,
  openQueue,
  parse,
  readEvidence,
  repeats,
} from "@agents/docfix/docfix.ts";

/** Characters of a claim a row shows: about the three lines it has. */
export const CLAIM = 240;

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * `kind` and `status` as a file that docfix could not read writes them. Docfix refuses a kind or a
 * status it doesn't know; the list shows such a fix as written, without its meaning.
 */
function writtenFields(text) {
  const head = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, "\n"))?.[1] ?? "";
  const field = (name) => {
    const line = head.split("\n").find((l) => l.startsWith(`${name}:`));
    const value = line ? clean(line.slice(name.length + 1).trim()) : "";
    return value || undefined;
  };
  return { kind: field("kind"), status: field("status") };
}

const nameOf = (note) => clean((note.path ?? note.name).split("/").pop() ?? note.name);

/**
 * @typedef {{ id: string, note: any, state: "open" | "unread" | "unknown", title: string,
 *   kind?: string, status?: string, claim?: string, by?: string, repeats?: string }} FixRow
 */

/**
 * Every doc fix of a snapshot that is to be shown, open ones first in docfix's own order (by doc,
 * the most seen first), then those not known to be open: a fix whose text has not arrived, or does
 * not parse, drawn under its file name, and one with a status docfix doesn't know, with it as
 * written. A dismissed fix is left out. `textOf(note)` is the catalogue's cached text.
 * @returns {{ rows: FixRow[], open: number }} `open` counts only the fixes known to be open.
 */
export function fixesOf(snapshot, textOf, derive = undefined) {
  const of = deriving(textOf, derive);
  const notes = (snapshot?.groups ?? [])
    .filter((group) => !group.isMemory)
    .flatMap((group) => group.notes)
    .filter((note) => note.type === "fix" && note.kind === "markdown")
    .sort((a, b) => b.at - a.at);
  const parsed = [];
  const rest = [];
  for (const note of notes) {
    const fix = of(note, "fixes.parse", parse);
    if (fix) parsed.push({ fix, note });
    else
      rest.push({
        note,
        written: fix === undefined ? undefined : of(note, "fixes.written", writtenFields),
      });
  }
  const noteOf = new Map(parsed.map((p) => [p.fix, p.note]));
  /** @type {FixRow[]} */
  const rows = openQueue(parsed.map((p) => p.fix)).map((fix) => {
    const note = noteOf.get(fix);
    const first = fix.evidence[0] ? readEvidence(fix.evidence[0]).by : "";
    return {
      id: note.id,
      note,
      state: "open",
      title: clean(fix.target),
      kind: clean(fix.kind),
      claim: cut(clean(fix.claim), CLAIM),
      by: clean(first),
      repeats: repeats(fix),
    };
  });
  const open = rows.length;
  for (const { note, written } of rest) {
    rows.push({
      id: note.id,
      note,
      state: written === undefined ? "unread" : "unknown",
      title: nameOf(note),
      kind: written?.kind,
      status: written?.status,
    });
  }
  return { rows, open };
}

/** The number the tab shows: open fixes, and nothing at zero. */
/**
 * `fixesOf` once per store and what the catalogue knows, shared by the list and its tab's number.
 * @returns {ReturnType<typeof fixesOf>}
 */
export const fixesKept = ({ shown, textOf, derive = undefined, memo = undefined }) =>
  memo
    ? memo("fixes", [shown?.key, shown], () => fixesOf(shown, textOf, derive))
    : fixesOf(shown, textOf, derive);

export const openBadge = (snapshot, textOf, derive = undefined) => {
  const { open } = fixesOf(snapshot, textOf, derive);
  return open > 0 ? open : null;
};

/**
 * A fix's text as the reader draws it: the file, what it should say, and each piece of evidence in
 * blocks. Null when docfix cannot read it (the reader then shows the Markdown as it is).
 */
export function fixView(text) {
  const fix = parse(text);
  if (!fix) return null;
  return {
    target: clean(fix.target),
    kind: clean(fix.kind),
    status: clean(fix.status),
    claim: clean(fix.claim),
    repeats: clean(repeats(fix)),
    evidence: fix.evidence.map((e) => {
      const view = readEvidence(e);
      return {
        label: clean(evidenceLabel(view)),
        blocks: evidenceBlocks(view).map((block) => ({
          heading: clean(block.heading),
          lines: block.lines.map(clean),
          items: (block.items ?? []).map((item) => ({
            kind: clean(item.kind),
            value: clean(item.value),
          })),
        })),
      };
    }),
  };
}

/**
 * A key in the list: the row the cursor moves to, and the note Enter opens.
 * @returns {{ cursor?: string, open?: object } | null} null when the key is not the list's.
 */
export function stepFixes(rows, cursor, key) {
  const at = rows.findIndex((row) => row.id === cursor);
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    if (!rows.length) return {};
    return { cursor: rows[Math.min(rows.length - 1, Math.max(0, at < 0 ? 0 : at + step))].id };
  }
  if (key === "enter" && at >= 0) return { open: rows[at].note };
  return null;
}
