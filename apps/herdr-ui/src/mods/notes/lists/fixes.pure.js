// What the Fixes list holds and how its keys walk it, without drawing: a spec imports it as is.
// Docfix's own `parse` and `openQueue` decide what a fix is and which are open; nothing here parses
// a second time. A note's text is untrusted, so every string a row or the reader draws is cleaned.
import { clean } from "@agents/notes/clean.ts";
import { deriving } from "./plans.pure.js";
import {
  applyPrompt,
  dismiss,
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
 *   kind?: string, status?: string, claim?: string, full?: string, by?: string, repeats?: string }} FixRow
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
    .filter((group) => !group.isMemory && !group.isArtifact)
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
      full: clean(fix.claim),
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

/**
 * `fixesOf` once per store and what the catalogue knows, shared by the list and its tab's number.
 * @returns {ReturnType<typeof fixesOf>}
 */
export const fixesKept = ({ shown, textOf, derive = undefined, memo = undefined }) =>
  memo
    ? memo("fixes", [shown?.key, shown], () => fixesOf(shown, textOf, derive))
    : fixesOf(shown, textOf, derive);

/**
 * The rows the list draws: those dismissed from here already (`hidden`, this store's) are gone
 * before the store says so.
 * @template {{ id: string }} R
 * @param {R[]} rows
 * @param {ReadonlySet<string>} hidden
 * @returns {R[]}
 */
export const visibleRows = (rows, hidden) =>
  hidden.size ? rows.filter((row) => !hidden.has(row.id)) : rows;

/**
 * The number the tab shows: the open rows the list draws, and nothing at zero.
 * @param {{ rows: { id: string, state: string }[] }} kept
 * @param {ReadonlySet<string>} hidden
 */
export const openCount = (kept, hidden) =>
  visibleRows(kept.rows, hidden).filter((row) => row.state === "open").length || null;

export const openBadge = (snapshot, textOf, derive = undefined) => {
  const { open } = fixesOf(snapshot, textOf, derive);
  return open > 0 ? open : null;
};

/** The marks after one was pressed or the space key was. */
export const toggled = (chosen, id) => {
  const next = { ...chosen };
  if (next[id]) delete next[id];
  else next[id] = true;
  return next;
};

/** The marks without those of `ids`: what was written is done, the rest is still chosen. */
export const without = (chosen, ids) => {
  const next = { ...chosen };
  for (const id of ids) delete next[id];
  return next;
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
 * A key in the list: the row the cursor moves to, the note Enter opens, a mark toggled (space), or
 * what a, d and u ask for (docfix's own keys for Apply and Dismiss; u is Undo).
 * @returns {{ cursor?: string, open?: object, toggle?: string, act?: "apply" | "dismiss" | "undo" } | null}
 *   null when the key is not the list's.
 */
export function stepFixes(rows, cursor, key) {
  const at = rows.findIndex((row) => row.id === cursor);
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    if (!rows.length) return {};
    return { cursor: rows[Math.min(rows.length - 1, Math.max(0, at < 0 ? 0 : at + step))].id };
  }
  if (key === "enter" && at >= 0) return { open: rows[at].note };
  if ((key === "space" || key === " ") && at >= 0) return { toggle: rows[at].id };
  if (key === "a") return { act: "apply" };
  if (key === "d") return { act: "dismiss" };
  if (key === "u") return { act: "undo" };
  return null;
}

/**
 * The open rows among `rows` that have a mark, in the list's order: a fix that left is not chosen.
 * @template {{ id: string, state: string }} R
 * @param {R[]} rows
 * @param {Record<string, boolean>} chosen
 * @returns {R[]}
 */
export const chosenOf = (rows, chosen) =>
  rows.filter((row) => row.state === "open" && chosen[row.id]);

/**
 * The rows Apply and Dismiss act on: the chosen ones, or the open row under the cursor when none is.
 * @template {{ id: string, state: string }} R
 * @param {R[]} rows
 * @param {Record<string, boolean>} chosen
 * @param {string | null} cursor
 * @returns {R[]}
 */
export function targetsOfFixes(rows, chosen, cursor) {
  const marked = chosenOf(rows, chosen);
  if (marked.length) return marked;
  const under = rows.find((row) => row.id === cursor);
  return under?.state === "open" ? [under] : [];
}

/** The names docfix gives its files (`suggestionId` and `.md`); anything else is not applied. */
const FILE_NAME = /^[A-Za-z0-9._-]+\.md$/;

/**
 * The prompt docfix drafts for these rows' fixes, read from `textOf`, or why there is none. The id
 * is the file's own name, never what the text says, so a fix can't name another file; a name that
 * docfix would not have given, which the panel doesn't show as it is, is refused.
 * @returns {{ text: string } | { why: string }}
 */
export function applyOf(rows, textOf) {
  const picked = [];
  for (const row of rows) {
    const text = textOf(row.note);
    const fix = text === undefined ? null : parse(text);
    if (fix?.status !== "open") continue;
    const name = String(row.note.name ?? "");
    if (!FILE_NAME.test(name))
      return {
        why: `The file name ${JSON.stringify(clean(name))} is not one docfix gives: nothing was pasted.`,
      };
    picked.push({ ...fix, id: name.replace(/\.md$/, "") });
  }
  if (picked.length) return { text: applyPrompt(picked) };
  return {
    why:
      rows.length > 1
        ? "None of the chosen fixes is open any more: nothing was pasted."
        : "This fix is not open any more: nothing was pasted.",
  };
}

/** `applyOf`'s text, or null. */
export function applyTextOf(rows, textOf) {
  const r = applyOf(rows, textOf);
  return "text" in r ? r.text : null;
}

/**
 * `text` as docfix's own Dismiss records it (`dismiss(parse(text), now)`: `status`, `dismissed`,
 * `updated`) and every other byte as it was: line ends, field order and spacing stay, and a missing
 * `dismissed:` goes where `serialize` puts it, after `updated:`. `now` is the time as ISO text.
 * Null for anything that is not an open fix docfix reads, or when the result would not be that.
 */
export function dismissedText(text, now) {
  const fix = parse(text);
  if (fix?.status !== "open") return null;
  const front = /^(---\r?\n)([\s\S]*?)(\r?\n---)/.exec(text);
  if (!front) return null;
  const eol = front[1].endsWith("\r\n") ? "\r" : "";
  const lines = (front[2] ?? "").split("\n");
  // The last field's `\r` is in the closing line's match: give it back to the line, so a line put
  // after it ends as the others do.
  let tail = front[3];
  if (eol && tail.startsWith("\r")) {
    lines[lines.length - 1] += "\r";
    tail = tail.slice(1);
  }
  const keyOf = (line) => line.slice(0, Math.max(0, line.indexOf(":"))).trim();
  const set = (key, value, after) => {
    let found = false;
    for (let i = 0; i < lines.length; i++) {
      if (keyOf(lines[i]) !== key) continue;
      found = true;
      lines[i] = lines[i].replace(/^([^:]*:[ \t]*)(.*?)([ \t]*\r?)$/, `$1${value}$3`);
    }
    if (found) return;
    const at = after.map((k) => lines.findLastIndex((l) => keyOf(l) === k)).find((i) => i >= 0);
    lines.splice(at === undefined ? lines.length : at + 1, 0, `${key}: ${value}${eol}`);
  };
  const word = dismiss(fix, now);
  set("status", word.status, ["status"]);
  set("updated", word.updated, ["created", "status"]);
  set("dismissed", word.dismissed, ["updated"]);
  const out = `${front[1]}${lines.join("\n")}${tail}${text.slice(front[0].length)}`;
  const back = parse(out);
  return back && JSON.stringify(back) === JSON.stringify(word) ? out : null;
}
