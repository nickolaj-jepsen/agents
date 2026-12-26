// What the Fixes list holds and how its keys walk it, without drawing: a spec imports it as is.
// Docfix's own `parse` and `openQueue` decide what a fix is and which are open; nothing here parses
// a second time. A note's text is untrusted, so every string a row or the reader draws is cleaned.
import { clean } from "@agents/notes/clean.ts";
import { deriving, type Derive, type Memo, type TextOf } from "./plans.pure.ts";
import {
  applyPrompt,
  dismiss,
  evidenceBlocks,
  evidenceLabel,
  openQueue,
  parse,
  readEvidence,
  repeats,
  type Suggestion,
} from "@agents/docfix/docfix.ts";

export interface FixNote {
  id: string;
  name?: string;
  path?: string;
  file?: string;
  at: number;
  type?: string;
  kind?: string;
}

export interface FixSnapshotGroup<N extends FixNote = FixNote> {
  label?: string;
  isMemory?: boolean;
  isArtifact?: boolean;
  notes: readonly N[];
}

export interface FixSnapshot<N extends FixNote = FixNote> {
  key?: string;
  groups?: readonly FixSnapshotGroup<N>[];
}

export type FixRowState = "open" | "unread" | "unknown";

export interface FixRow<N extends FixNote = FixNote> {
  id: string;
  note: N;
  state: FixRowState;
  title: string;
  kind?: string;
  status?: string;
  claim?: string;
  full?: string;
  by?: string;
  repeats?: string;
}

export interface FixesResult<N extends FixNote = FixNote> {
  rows: FixRow<N>[];
  open: number;
}

export interface FixesKeptOptions<N extends FixNote = FixNote> {
  shown: FixSnapshot<N> | null | undefined;
  textOf: TextOf<N>;
  derive?: Derive<N>;
  memo?: Memo;
}

export interface FixViewCitation {
  kind: string;
  value: string;
}

export interface FixViewBlock {
  heading: string;
  lines: string[];
  items: FixViewCitation[];
}

export interface FixViewEvidence {
  label: string;
  blocks: FixViewBlock[];
}

export interface FixView {
  target: string;
  kind: string;
  status: string;
  claim: string;
  repeats: string;
  evidence: FixViewEvidence[];
}

export type FixAction = "apply" | "dismiss" | "undo";

export interface FixStepResult<N = unknown> {
  cursor?: string;
  open?: N;
  toggle?: string;
  act?: FixAction;
}

export type ApplyResult = { text: string } | { why: string };

interface WrittenFields {
  kind: string | undefined;
  status: string | undefined;
}

/** Characters of a claim a row shows: about the three lines it has. */
export const CLAIM = 240;

const cut = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/**
 * `kind` and `status` as a file that docfix could not read writes them. Docfix refuses a kind or a
 * status it doesn't know; the list shows such a fix as written, without its meaning.
 */
function writtenFields(text: string): WrittenFields {
  const head = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, "\n"))?.[1] ?? "";
  const field = (name: string): string | undefined => {
    const line = head.split("\n").find((l) => l.startsWith(`${name}:`));
    const value = line ? clean(line.slice(name.length + 1).trim()) : "";
    return value || undefined;
  };
  return { kind: field("kind"), status: field("status") };
}

const nameOf = (note: FixNote): string =>
  clean((note.path ?? note.name ?? "").split("/").pop() ?? note.name ?? "");

/**
 * Every doc fix of a snapshot that is to be shown, open ones first in docfix's own order (by doc,
 * the most seen first), then those not known to be open: a fix whose text has not arrived, or does
 * not parse, drawn under its file name, and one with a status docfix doesn't know, with it as
 * written. A dismissed fix is left out. `textOf(note)` is the catalogue's cached text.
 * `open` counts only the fixes known to be open.
 */
export function fixesOf<N extends FixNote>(
  snapshot: FixSnapshot<N> | null | undefined,
  textOf: TextOf<N>,
  derive?: Derive<N>,
): FixesResult<N> {
  const of = deriving(textOf, derive);
  const notes = (snapshot?.groups ?? [])
    .filter((group) => !group.isMemory && !group.isArtifact)
    .flatMap((group) => group.notes)
    .filter((note) => note.type === "fix" && note.kind === "markdown")
    .sort((a, b) => b.at - a.at);
  const parsed: { fix: Suggestion; note: N }[] = [];
  const rest: { note: N; written: WrittenFields | undefined }[] = [];
  for (const note of notes) {
    const fix = of(note, "fixes.parse", parse);
    if (fix) parsed.push({ fix, note });
    else
      rest.push({
        note,
        written: fix === undefined ? undefined : of(note, "fixes.written", writtenFields),
      });
  }
  const noteOf = new Map<Suggestion, N>(parsed.map((p) => [p.fix, p.note]));
  const rows: FixRow<N>[] = [];
  for (const fix of openQueue(parsed.map((p) => p.fix))) {
    const note = noteOf.get(fix);
    if (!note) continue;
    const first = fix.evidence[0] ? readEvidence(fix.evidence[0]).by : "";
    rows.push({
      id: note.id,
      note,
      state: "open",
      title: clean(fix.target),
      kind: clean(fix.kind),
      claim: cut(clean(fix.claim), CLAIM),
      full: clean(fix.claim),
      by: clean(first),
      repeats: repeats(fix),
    });
  }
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
 */
export function fixesKept<N extends FixNote>(
  options: FixesKeptOptions<N> & { memo?: undefined },
): FixesResult<N>;
export function fixesKept<N extends FixNote>(
  options: FixesKeptOptions<N>,
): FixesResult<N> | undefined;
export function fixesKept<N extends FixNote>({
  shown,
  textOf,
  derive = undefined,
  memo = undefined,
}: FixesKeptOptions<N>): FixesResult<N> | undefined {
  return memo
    ? memo("fixes", [shown?.key, shown], () => fixesOf(shown, textOf, derive))
    : fixesOf(shown, textOf, derive);
}

/**
 * The rows the list draws: those dismissed from here already (`hidden`, this store's) are gone
 * before the store says so.
 */
export const visibleRows = <R extends { id: string }>(
  rows: R[],
  hidden: ReadonlySet<string>,
): R[] => (hidden.size ? rows.filter((row) => !hidden.has(row.id)) : rows);

/** The number the tab shows: the open rows the list draws, and nothing at zero. */
export const openCount = (
  kept: { rows: readonly { id: string; state: string }[] },
  hidden: ReadonlySet<string>,
): number | null =>
  kept.rows.filter((row) => (!hidden.size || !hidden.has(row.id)) && row.state === "open").length ||
  null;

export const openBadge = <N extends FixNote>(
  snapshot: FixSnapshot<N> | null | undefined,
  textOf: TextOf<N>,
  derive?: Derive<N>,
): number | null => {
  const { open } = fixesOf(snapshot, textOf, derive);
  return open > 0 ? open : null;
};

/** The marks after one was pressed or the space key was. */
export const toggled = (
  chosen: Readonly<Record<string, boolean>>,
  id: string,
): Record<string, boolean> => {
  const next: Record<string, boolean> = { ...chosen };
  if (next[id]) delete next[id];
  else next[id] = true;
  return next;
};

/** The marks without those of `ids`: what was written is done, the rest is still chosen. */
export const without = <T>(
  chosen: Readonly<Record<string, T>>,
  ids: Iterable<string>,
): Record<string, T> => {
  const next: Record<string, T> = { ...chosen };
  for (const id of ids) delete next[id];
  return next;
};

/**
 * A fix's text as the reader draws it: the file, what it should say, and each piece of evidence in
 * blocks. Null when docfix cannot read it (the reader then shows the Markdown as it is).
 */
export function fixView(text: string): FixView | null {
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
 * Returns null when the key is not the list's.
 */
export function stepFixes<R extends { id: string; note?: unknown }>(
  rows: readonly R[],
  cursor: string | null | undefined,
  key: string,
): FixStepResult<R["note"]> | null {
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
    return row ? { toggle: row.id } : null;
  }
  if (key === "a") return { act: "apply" };
  if (key === "d") return { act: "dismiss" };
  if (key === "u") return { act: "undo" };
  return null;
}

/** The open rows among `rows` that have a mark, in the list's order: a fix that left is not chosen. */
export const chosenOf = <R extends { id: string; state: string }>(
  rows: readonly R[],
  chosen: Readonly<Record<string, boolean>>,
): R[] => rows.filter((row) => row.state === "open" && Boolean(chosen[row.id]));

/** The rows Apply and Dismiss act on: the chosen ones, or the open row under the cursor when none is. */
export function targetsOfFixes<R extends { id: string; state: string }>(
  rows: readonly R[],
  chosen: Readonly<Record<string, boolean>>,
  cursor: string | null | undefined,
): R[] {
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
 */
export function applyOf<N extends { name?: string }>(
  rows: readonly { note: N }[],
  textOf: TextOf<N>,
): ApplyResult {
  const picked: Suggestion[] = [];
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
export function applyTextOf<N extends { name?: string }>(
  rows: readonly { note: N }[],
  textOf: TextOf<N>,
): string | null {
  const r = applyOf(rows, textOf);
  return "text" in r ? r.text : null;
}

/**
 * `text` as docfix's own Dismiss records it (`dismiss(parse(text), now)`: `status`, `dismissed`,
 * `updated`) and every other byte as it was: line ends, field order and spacing stay, and a missing
 * `dismissed:` goes where `serialize` puts it, after `updated:`. `now` is the time as ISO text.
 * Null for anything that is not an open fix docfix reads, or when the result would not be that.
 */
export function dismissedText(text: string, now: string): string | null {
  const fix = parse(text);
  if (fix?.status !== "open") return null;
  const front = /^(---\r?\n)([\s\S]*?)(\r?\n---)/.exec(text);
  if (!front) return null;
  const open = front[1] ?? "";
  const body = front[2] ?? "";
  let tail = front[3] ?? "";
  const eol = open.endsWith("\r\n") ? "\r" : "";
  const lines = body.split("\n");
  // The last field's `\r` is in the closing line's match: give it back to the line, so a line put
  // after it ends as the others do.
  if (eol && tail.startsWith("\r")) {
    const lastIdx = lines.length - 1;
    if (lastIdx >= 0) lines[lastIdx] = `${lines[lastIdx] ?? ""}\r`;
    tail = tail.slice(1);
  }
  const keyOf = (line: string): string => line.slice(0, Math.max(0, line.indexOf(":"))).trim();
  const lastIndexOfKey = (key: string): number => {
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (line !== undefined && keyOf(line) === key) return i;
    }
    return -1;
  };
  const set = (key: string, value: string, after: readonly string[]): void => {
    let found = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line === undefined || keyOf(line) !== key) continue;
      found = true;
      lines[i] = line.replace(/^([^:]*:[ \t]*)(.*?)([ \t]*\r?)$/, `$1${value}$3`);
    }
    if (found) return;
    const at = after.map(lastIndexOfKey).find((i) => i >= 0);
    lines.splice(at === undefined ? lines.length : at + 1, 0, `${key}: ${value}${eol}`);
  };
  const word = dismiss(fix, now);
  set("status", word.status, ["status"]);
  set("updated", word.updated, ["created", "status"]);
  set("dismissed", word.dismissed, ["updated"]);
  const out = `${open}${lines.join("\n")}${tail}${text.slice(front[0].length)}`;
  const back = parse(out);
  return back && JSON.stringify(back) === JSON.stringify(word) ? out : null;
}
