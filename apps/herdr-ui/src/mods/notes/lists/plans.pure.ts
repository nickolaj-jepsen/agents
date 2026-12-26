// What the Plans list holds and how its keys walk it, without drawing: a spec imports it as is.
// A plan is a folder under `plans/` (or one file directly in it), not a note; `plans/history/` and
// `plans/archive/` hold the ones put away. Its steps are the rows of the Items table in its
// `PROGRESS.md` and nothing is read out of prose (D4). Its owner questions are the bullets under
// `## For the owner` that carry an ID (D6). A note's text is untrusted: every string a row or the
// reader draws is cleaned. The list reads nothing: `textOf` is the catalogue's cache.
import { clean } from "@agents/notes/clean.ts";

export type PlanGroupId =
  | "waiting"
  | "unfinished"
  | "handoff"
  | "requirements"
  | "draft"
  | "research"
  | "done"
  | "archive";

export interface PlanGroupMeta {
  id: PlanGroupId;
  label: string;
  big?: boolean;
}

export interface Step {
  id: string;
  status: string;
  word: string;
  done: boolean;
  waiting: boolean;
  title: string;
}

export type QuestionState = "open" | "answered" | "unknown";

export interface Question {
  id: string;
  text: string;
  label: string;
  state: QuestionState;
  file?: string;
  path?: string;
}

export interface Owner {
  questions: Question[];
  open: number;
  notes: number;
  older: string[];
}

export interface PlanPathInfo {
  id: string;
  slug: string;
  archived: boolean;
  single: boolean;
  rel: string[];
}

export interface PlanNote {
  id: string;
  name: string;
  path: string;
  file?: string;
  at: number;
  type?: string;
  kind?: string;
}

export interface PlanSnapshotGroup<N extends PlanNote = PlanNote> {
  label?: string;
  isMemory?: boolean;
  isArtifact?: boolean;
  notes: readonly N[];
}

export interface PlanSnapshot<N extends PlanNote = PlanNote> {
  key?: string;
  groups?: readonly PlanSnapshotGroup<N>[];
}

export interface PlanEntry {
  title?: string | null;
  pending?: boolean;
}

/**
 * `fn` of a note's text: the catalogue's `derive(note, name, fn)`, which works it out once per file
 * and time; without one, `fn(textOf(note))` each time. Undefined while the text is not there.
 */
export type Derive<N = unknown> = <T>(
  note: N,
  name: string,
  fn: (text: string) => T,
) => T | undefined;

export type TextOf<N = unknown> = (note: N) => string | undefined;

export type Memo = <T>(name: string, deps: unknown[], fn: () => T) => T | undefined;

export interface Plan<N extends PlanNote = PlanNote> {
  id: string;
  slug: string;
  title: string;
  group: PlanGroupId;
  loading: boolean;
  done: number;
  total: number;
  steps: Step[];
  next: Step | null;
  owner: Owner;
  notes: N[];
  lead: N;
  at: number;
  progress: N | null;
}

export interface PlanGroup<N extends PlanNote = PlanNote> extends PlanGroupMeta {
  plans: Plan<N>[];
}

export interface PlansResult<N extends PlanNote = PlanNote> {
  plans: Plan<N>[];
  groups: PlanGroup<N>[];
  waiting: number;
}

export interface PlansKeptOptions<N extends PlanNote = PlanNote> {
  shown: PlanSnapshot<N> | null | undefined;
  textOf: TextOf<N>;
  derive?: Derive<N>;
  memo?: Memo;
  entry?: (note: N) => PlanEntry;
}

export interface PlanStepResult<P = Plan> {
  cursor?: string;
  open?: P;
  fold?: string;
}

/** Step statuses that mean finished (D5), and those that mean the plan waits on the owner. */
export const FINISHED: readonly string[] = ["done", "integrated", "green", "passed"];
export const WAITING: readonly string[] = ["parked", "blocked"];

/** The groups, in the order they are drawn; `big` rows carry the next step and a bar. */
export const GROUPS: readonly PlanGroupMeta[] = [
  { id: "waiting", label: "Waiting on you", big: true },
  { id: "unfinished", label: "Unfinished", big: true },
  { id: "handoff", label: "Handoff written" },
  { id: "requirements", label: "Requirements only" },
  { id: "draft", label: "Draft" },
  { id: "research", label: "Research notes only" },
  { id: "done", label: "Done" },
  { id: "archive", label: "Archive" },
];

/** The groups a list starts with closed. */
export const FOLDED: readonly string[] = ["done", "archive"];

const PUT_AWAY: readonly string[] = ["history", "archive"];

/** The status word a cell starts with, or the phrase `in flight`, lower case without Markdown marks. */
export function wordOf(cell: string): string {
  const s = cell
    .replace(/[*_`~]/g, "")
    .trim()
    .toLowerCase();
  if (/^in[ -]flight\b/.test(s)) return "in flight";
  return /^[a-z][a-z-]*/.exec(s)?.[0] ?? "";
}

/** The cells of a table row; a pipe inside backticks or escaped belongs to its cell. */
function cellsOf(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const out: string[] = [];
  let cur = "";
  let tick = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (c === "\\" && s[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (c === "|" && !tick) {
      out.push(cur.trim());
      cur = "";
    } else {
      if (c === "`") tick = !tick;
      cur += c;
    }
  }
  out.push(cur.trim());
  return out;
}

interface MarkdownSection {
  title: string;
  lines: string[];
}

/** The lines of each `## ` section of `text`, by heading; fenced lines are not headings. */
function sectionsOf(text: string): MarkdownSection[] {
  const out: MarkdownSection[] = [];
  let fence = false;
  let cur: MarkdownSection | null = null;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s{0,3}(```|~~~)/.test(line)) fence = !fence;
    const head = !fence ? /^##\s+(.*?)\s*#*\s*$/.exec(line) : null;
    if (head) {
      cur = { title: head[1] ?? "", lines: [] };
      out.push(cur);
    } else if (!fence && /^#\s/.test(line)) cur = null;
    else cur?.lines.push(line);
  }
  return out;
}

const TITLE_HEADS: readonly string[] = ["title", "name", "step", "slice", "item"];

const plainCell = (cell: string | undefined): string =>
  clean(cell ?? "")
    .replace(/[*_`]/g, "")
    .trim();

/**
 * An ID a title cell starts with: a letter or two and a number ("A3 "), or a number with a dot or a
 * bracket ("3. ") or alone in its cell; "3 retries" is a title.
 */
const LEADING_ID = /^(?:([A-Za-z]{1,2}\d+[A-Za-z]?)[.):]?(?:\s+|$)|(\d+)(?:[.):]\s+|[.):]?$))/;

/**
 * The steps of the Items table in a PROGRESS.md: the status column is the one headed `Status`,
 * else the second; the first is the ID. `title` is the column headed Title (or the like) where
 * there is one, else empty.
 */
export function stepsOf(text: string): Step[] {
  const section = sectionsOf(text).find((s) => /^(items|slices)\b/i.test(s.title));
  if (!section) return [];
  const at = section.lines.findIndex(
    (l, i) => l.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(section.lines[i + 1] ?? ""),
  );
  if (at < 0) return [];
  const headerLine = section.lines[at];
  if (headerLine === undefined) return [];
  const head = cellsOf(headerLine).map((c) => c.replace(/[*_`]/g, "").trim().toLowerCase());
  const hasId = head.includes("id");
  const named = head.findIndex((c, i) => TITLE_HEADS.includes(c) && (i > 0 || !hasId));
  // A first column headed Item, Step or Slice, with no title column of its own, is the title.
  const lone = !hasId && named === 0 && !head.some((c, i) => i > 0 && TITLE_HEADS.includes(c));
  const idAt = lone ? -1 : hasId ? head.indexOf("id") : 0;
  const titleAt = lone ? 0 : head.findIndex((c, i) => i !== idAt && TITLE_HEADS.includes(c));
  const heads = head.findIndex((c) => c === "status" || c === "state");
  // Else the first column that is neither the ID nor the title.
  const statusAt =
    heads >= 0
      ? heads
      : Math.max(
          0,
          head.findIndex((_, i) => i !== idAt && i !== titleAt),
        );
  const steps: Step[] = [];
  for (const line of section.lines.slice(at + 2)) {
    if (!line.trim().startsWith("|")) break;
    const cells = cellsOf(line);
    const status = clean(cells[statusAt] ?? "")
      .replace(/[*_`~]/g, "")
      .trim();
    const word = wordOf(status);
    const own = idAt >= 0 ? plainCell(cells[idAt]) : "";
    // The title's cell may start with the ID ("A3 Fix leak", "3. Fix leak").
    const lead = lone ? LEADING_ID.exec(plainCell(cells[0])) : null;
    steps.push({
      id: lone ? (lead?.[1] ?? lead?.[2] ?? "") : own,
      status: status || "no status",
      word,
      done: FINISHED.includes(word),
      waiting: WAITING.includes(word),
      title: lone
        ? plainCell(cells[0]).slice(lead?.[0].length ?? 0)
        : titleAt >= 0
          ? plainCell(cells[titleAt])
          : "",
    });
  }
  // "blocked by A12" waits for a step of this table, which is not the owner's to unblock.
  const ids = new Set(steps.map((s) => s.id));
  for (const s of steps) {
    const on = /^(?:blocked|parked)\s+(?:by|on)\s+([^\s,;.:()]+)/i.exec(s.status)?.[1];
    if (on && on !== s.id && ids.has(on)) s.waiting = false;
  }
  return steps;
}

/** The titles a HANDOFF.md gives its items, `### <ID> <title>`, without a trailing `(hard, review)`. */
export function titlesOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = /^###\s+(?:Item\s+)?(\S+?)[:.]?\s+(?:[-–—]\s+)?(.+?)\s*$/.exec(line);
    if (m && m[1] !== undefined && m[2] !== undefined)
      out.set(m[1], clean(m[2].replace(/\s*\([^)]*\)\s*$/, "").replace(/[*_`]/g, "")).trim());
  }
  return out;
}

/**
 * An answer was recorded: `Answer:` (with a date) followed by words, or "answered" said of the
 * question itself, which is where a clause starts: after the ID, after punctuation, or at the start
 * of a line in bold or with a capital. "Not answered yet" and "how should answered tickets be
 * closed?" say nothing of the kind, however the line is wrapped.
 */
const ANSWER_WORDS = /\banswer(?:\s+\d{4}-\d{2}-\d{2})?\s*:\s*(?!none\b|pending\b|not yet\b)\S/i;
const ANSWERED_AT =
  /(?:^|[.!?:;,()[\]–—]|\s-\s)["'”)*_\] \t]*(?:\d{4}-\d{2}-\d{2}[\s:,.)\]*_-]*)?answered\b/i;
const ANSWERED_LINE = /\n\s*(?:[*_]*Answered|[*_]+answered)\b/;
const ID = /^(?:\*\*)?(?:\d{4}-\d{2}-\d{2}\s+)?(?:\*\*)?(Q\d+)\b/;
const answeredIn = (raw: string): boolean =>
  ANSWER_WORDS.test(raw) || ANSWERED_AT.test(raw.replace(ID, "")) || ANSWERED_LINE.test(raw);

const BULLET = /^(?:[-*+]|\d+[.)])\s+(.*)$/;

/**
 * `lines` without the bullets `ownerOf` reads: of `## For the owner` those with an ID, of
 * `## Blocked on you` all. What is left is drawn nowhere else.
 */
export function withoutBullets(lines: readonly string[], every = false): string[] {
  let within = false;
  return lines.filter((line) => {
    const bullet = BULLET.exec(line);
    if (bullet) within = every || ID.test(bullet[1] ?? "");
    else if (line.trim() && !/^\s/.test(line)) within = false;
    return !within;
  });
}

/** A section's bullets, each with the lines indented beneath it. */
function bulletsOf(lines: readonly string[]): string[] {
  const out: string[][] = [];
  for (const line of lines) {
    const bullet = BULLET.exec(line);
    const last = out.at(-1);
    if (bullet) out.push([bullet[1] ?? ""]);
    else if (last && /^\s+\S/.test(line)) last.push(line.trim());
    else if (last && !line.trim()) last.push("");
  }
  return out.map((parts) => parts.join("\n").trim()).filter(Boolean);
}

/**
 * What a PROGRESS.md asks of the owner. `## For the owner` bullets with an ID are questions, open
 * while no answer is recorded; one that mentions an answer in words that don't record it is
 * `unknown`, and claimed neither way. `## Blocked on you` (the older format) is only counted.
 */
export function ownerOf(text: string): Owner {
  const sections = sectionsOf(text);
  const questions: Question[] = [];
  for (const section of sections.filter((s) => /^for the owner\b/i.test(s.title))) {
    for (const raw of bulletsOf(section.lines)) {
      const id = ID.exec(raw)?.[1];
      if (!id) continue;
      const state: QuestionState = answeredIn(raw)
        ? "answered"
        : /answer/i.test(raw)
          ? "unknown"
          : "open";
      const label = clean(raw.replace(ID, "").replace(/\s+/g, " ").trim()).replace(/\*\*/g, "");
      questions.push({ id, text: raw, label, state });
    }
  }
  const older = sections
    .filter((s) => /^blocked on you\b/i.test(s.title))
    .flatMap((s) => bulletsOf(s.lines))
    .map((raw) => clean(raw.replace(/\s+/g, " ")));
  return {
    questions,
    open: questions.filter((q) => q.state === "open").length,
    notes: older.length,
    older,
  };
}

/** Each question with the file that holds it, which an answer is written beside. */
const withFile = (owner: Owner, note: Pick<PlanNote, "file" | "path">): Owner => ({
  ...owner,
  questions: owner.questions.map((q) => ({ ...q, file: note.file, path: note.path })),
});

/** A note's file name: `note.name` is relative to its group's folder, not the file's own name. */
const baseName = (note: { path?: string; name?: string }): string =>
  (note.path ?? note.name ?? "").split("/").pop() ?? "";

/** A folder's name as words: `homelab-security_2026` is "Homelab security 2026". */
export function readable(name: string): string {
  const words = clean(name).replace(/[-_]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : name;
}

// The words a plan's heading uses only to say which file it is. One sets itself apart from the
// title (a colon, a dash, a parenthesis); the same word inside a sentence is part of the title.
const FILE_WORD =
  "(?:(?:\\w+ )?(?:handoff|plan)|progress|status|requirements|readme|notes|overview)";
const SAYS_FILE = [
  new RegExp(`^${FILE_WORD}\\s*[:\\u2013\\u2014-]\\s+`, "i"),
  new RegExp(`\\s*[:\\u2013\\u2014-]\\s+${FILE_WORD}\\s*$`, "i"),
  new RegExp(`\\s+\\(${FILE_WORD}\\)\\s*$`, "i"),
];
const FILE_WORD_ONLY = new RegExp(`^${FILE_WORD}$`, "i");

/**
 * A plan's title from its main note's heading: the heading without the words that only say which
 * file it is ("Harbour works: handoff" is "Harbour works"); else, when nothing is left, no heading
 * is read yet, or what is left is only the folder's name, the folder's name as words.
 * @param heading
 * @param slug the plan's folder, or its file without `.md`
 */
export function planTitle(heading: string | null | undefined, slug: string): string {
  let title = clean(heading ?? "")
    .replace(/\s*[:\u2013\u2014-]+\s*$/, "")
    .trim();
  for (const says of SAYS_FILE) title = title.replace(says, "").trim();
  // What is left may be only the folder's name, which `readable` says better.
  const bare = !title || (/^[\w.-]+$/.test(title) && /[-_]/.test(title));
  return bare || FILE_WORD_ONLY.test(title) || title.toLowerCase() === slug.toLowerCase()
    ? readable(slug)
    : title;
}

/** The folder a plan note sits in: `{ id, slug, archived, rel }`, or null when it is not in a plan. */
export function planOfPath(path: string | null | undefined): PlanPathInfo | null {
  const parts = (path ?? "").split("/");
  if (parts[0] !== "plans" || parts.length < 2) return null;
  const second = parts[1] ?? "";
  const archived = PUT_AWAY.includes(second) && parts.length > 2;
  const at = archived ? 2 : 1;
  const single = parts.length === at + 1;
  const part = parts[at] ?? "";
  const slug = single ? part.replace(/\.md$/i, "") : part;
  return {
    id: parts.slice(0, at + 1).join("/"),
    slug,
    archived,
    single,
    rel: parts.slice(at + 1),
  };
}

/** The stage of a plan with no steps, from the files at its root: only what is there is said. */
function stageOf(
  { single }: Pick<PlanPathInfo, "single">,
  root: readonly Pick<PlanNote, "path">[],
): PlanGroupId {
  const names = root.map((n) => baseName(n).toLowerCase());
  if (names.some((n) => n.startsWith("handoff"))) return "handoff";
  if (names.includes("requirements.md")) return "requirements";
  if (single || names.some((n) => n === "plan.md" || n === "progress.md")) return "draft";
  return "research";
}

/**
 * `fn` of a note's text: the catalogue's `derive(note, name, fn)`, which works it out once per file
 * and time; without one, `fn(textOf(note))` each time. Undefined while the text is not there.
 */
export const deriving = <N>(textOf: TextOf<N>, derive?: Derive<N>): Derive<N> =>
  derive ??
  ((note, _name, fn) => {
    const text = textOf(note);
    return text === undefined ? undefined : fn(text);
  });

/** The note a plan is named by: its handoff, else its plan, requirements, readme, progress or first. */
export function mainOf<N extends { path?: string; name?: string }>(
  root: readonly N[],
  notes: readonly N[] = root,
): N | undefined {
  const named = (re: RegExp) => root.find((n) => re.test(baseName(n)));
  return (
    named(/^handoff\.md$/i) ??
    named(/^plan\.md$/i) ??
    named(/^requirements\.md$/i) ??
    named(/^readme\.md$/i) ??
    named(/^progress\.md$/i) ??
    [...root].sort((a, b) => (a.path ?? a.name ?? "").localeCompare(b.path ?? b.name ?? ""))[0] ??
    notes[0]
  );
}

/** One plan, from its notes. `derive` works out what it needs of a text, undefined until read. */
function build<N extends PlanNote>(
  info: PlanPathInfo,
  notes: readonly [N, ...N[]],
  derive: Derive<N>,
  entryOf?: (note: N) => PlanEntry,
): Plan<N> {
  const root = notes.filter((n) => (planOfPath(n.path)?.rel.length ?? 0) <= 1);
  const rootNamed = (re: RegExp) => root.find((n) => re.test(baseName(n)));
  const progress = rootNamed(/^progress\.md$/i);
  const handoff = rootNamed(/^handoff\.md$/i);
  // The kept steps are shared by every draw: the titles below go on copies.
  const kept = progress ? derive(progress, "plans.steps", stepsOf) : undefined;
  const text = kept === undefined ? undefined : true;
  const steps = (kept ?? []).map((s) => ({ ...s }));
  if (steps.some((s) => !s.done && !s.title) && handoff) {
    const titles = derive(handoff, "plans.titles", titlesOf) ?? titlesOf("");
    for (const s of steps) if (!s.title) s.title = titles.get(s.id) ?? "";
  }
  for (const s of steps) s.title ||= `Item ${s.id}`;
  const open = steps.filter((s) => !s.done);
  const waits = open.some((s) => s.waiting);
  const next = open.find((s) => s.waiting === waits) ?? null;
  const group: PlanGroupId = info.archived
    ? "archive"
    : !steps.length
      ? stageOf(info, root)
      : waits
        ? "waiting"
        : open.length
          ? "unfinished"
          : "done";
  const lead: N =
    progress ??
    handoff ??
    rootNamed(/^(plan|requirements)\.md$/i) ??
    [...root].sort((a, b) => a.path.localeCompare(b.path))[0] ??
    notes[0];
  const main = mainOf(root, notes);
  const said = entryOf && main ? entryOf(main) : undefined;
  return {
    id: info.id,
    slug: info.slug,
    title: planTitle(said && !said.pending ? said.title : null, info.slug),
    group,
    loading: Boolean(progress) && text === undefined,
    done: steps.length - open.length,
    total: steps.length,
    steps,
    next,
    owner:
      text === undefined || !progress
        ? { questions: [], open: 0, notes: 0, older: [] }
        : withFile(derive(progress, "plans.owner", ownerOf) ?? ownerOf(""), progress),
    notes: [...notes].sort((a, b) => a.path.localeCompare(b.path)),
    lead,
    progress: progress ?? null,
    at: Math.max(...notes.map((n) => n.at)),
  };
}

/** Every plan of a snapshot, in groups; `waiting` is the number the tab shows. */
export function plansOf<N extends PlanNote>(
  snapshot: PlanSnapshot<N> | null | undefined,
  textOf: TextOf<N>,
  derive?: Derive<N>,
  entryOf?: (note: N) => PlanEntry,
): PlansResult<N> {
  const of = deriving(textOf, derive);
  const byPlan = new Map<string, { info: PlanPathInfo; notes: [N, ...N[]] }>();
  for (const group of snapshot?.groups ?? []) {
    if (group.isMemory || group.isArtifact) continue;
    for (const note of group.notes) {
      const info = planOfPath(note.path);
      if (!info || note.type !== "plan") continue;
      const entry = byPlan.get(info.id);
      if (entry) entry.notes.push(note);
      else byPlan.set(info.id, { info, notes: [note] });
    }
  }
  const plans = [...byPlan.values()]
    .map(({ info, notes }) => build(info, notes, of, entryOf))
    .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
  const groups = GROUPS.map((g) => ({ ...g, plans: plans.filter((p) => p.group === g.id) })).filter(
    (g) => g.plans.length,
  );
  return { plans, groups, waiting: plans.filter((p) => p.group === "waiting").length };
}

/**
 * `plansOf` once per store and what the catalogue knows, shared by the list and its tab's number:
 * `memo` and `derive` are the catalogue's; without them, worked out each time.
 */
export function plansKept<N extends PlanNote>(
  options: PlansKeptOptions<N> & { memo?: undefined },
): PlansResult<N>;
export function plansKept<N extends PlanNote>(
  options: PlansKeptOptions<N>,
): PlansResult<N> | undefined;
export function plansKept<N extends PlanNote>({
  shown,
  textOf,
  derive = undefined,
  memo = undefined,
  entry = undefined,
}: PlansKeptOptions<N>): PlansResult<N> | undefined {
  return memo
    ? memo("plans", [shown?.key, shown], () => plansOf(shown, textOf, derive, entry))
    : plansOf(shown, textOf, derive, entry);
}

/** The number the tab shows: plans waiting on the owner, nothing at zero. */
export function waitingBadge<N extends PlanNote>(
  snapshot: PlanSnapshot<N> | null | undefined,
  textOf: TextOf<N>,
  derive?: Derive<N>,
): number | null {
  const { waiting } = plansOf(snapshot, textOf, derive);
  return waiting > 0 ? waiting : null;
}

/** The plan a note belongs to, for the reader's status page; `groups` are the store's groups. */
export function planFor<N extends PlanNote>(
  groups: readonly PlanSnapshotGroup<N>[] | null | undefined,
  note: Pick<PlanNote, "path"> | null | undefined,
  textOf: TextOf<N>,
  derive?: Derive<N>,
  entryOf?: (note: N) => PlanEntry,
): Plan<N> | null {
  const info = planOfPath(note?.path);
  if (!info) return null;
  const notes = (groups ?? [])
    .flatMap((g) => g.notes)
    .filter((n) => n.type === "plan" && planOfPath(n.path)?.id === info.id);
  const [first, ...rest] = notes;
  return first ? build(info, [first, ...rest], deriving(textOf, derive), entryOf) : null;
}

/** Whether `note` is the file a plan's steps are read from (the status page replaces it). */
export const isProgress = (note: { path?: string } | null | undefined): boolean =>
  /^progress\.md$/i.test(note?.path?.split("/").pop() ?? "") &&
  (planOfPath(note?.path)?.rel.length ?? 0) === 1;

/**
 * A key in the list. The items are each group's heading and, unless it is folded, its plans.
 * Returns null when the key is not the list's.
 */
export function stepPlans<P extends { id: string }>(
  groups: readonly { id: string; plans: readonly P[] }[],
  folded: readonly string[],
  cursor: string | null | undefined,
  key: string,
): PlanStepResult<P> | null {
  type ListItem =
    | { id: string; group: string; plan?: undefined }
    | { id: string; plan: P; group?: undefined };
  const items: ListItem[] = groups.flatMap((g) => [
    { id: `group:${g.id}`, group: g.id },
    ...(folded.includes(g.id) ? [] : g.plans.map((plan) => ({ id: plan.id, plan }))),
  ]);
  const at = items.findIndex((i) => i.id === cursor);
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    if (!items.length) return {};
    const target = items[Math.min(items.length - 1, Math.max(0, at < 0 ? 0 : at + step))];
    return target ? { cursor: target.id } : {};
  }
  if (key === "enter" && at >= 0) {
    const current = items[at];
    if (!current) return null;
    return current.plan !== undefined ? { open: current.plan } : { fold: current.group };
  }
  return null;
}
