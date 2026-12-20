// What the Plans list holds and how its keys walk it, without drawing: a spec imports it as is.
// A plan is a folder under `plans/` (or one file directly in it), not a note; `plans/history/` and
// `plans/archive/` hold the ones put away. Its steps are the rows of the Items table in its
// `PROGRESS.md` and nothing is read out of prose (D4). Its owner questions are the bullets under
// `## For the owner` that carry an ID (D6). A note's text is untrusted: every string a row or the
// reader draws is cleaned. The list reads nothing: `textOf` is the catalogue's cache.
import { clean } from "@agents/notes/clean.ts";

/** Step statuses that mean finished (D5), and those that mean the plan waits on the owner. */
export const FINISHED = ["done", "integrated", "green", "passed"];
export const WAITING = ["parked", "blocked"];

/** The groups, in the order they are drawn; `big` rows carry the next step and a bar. */
export const GROUPS = [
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
export const FOLDED = ["done", "archive"];

const PUT_AWAY = ["history", "archive"];

/** The status word a cell starts with, or the phrase `in flight`, lower case without Markdown marks. */
export function wordOf(cell) {
  const s = cell
    .replace(/[*_`~]/g, "")
    .trim()
    .toLowerCase();
  if (/^in[ -]flight\b/.test(s)) return "in flight";
  return /^[a-z][a-z-]*/.exec(s)?.[0] ?? "";
}

/** The cells of a table row; a pipe inside backticks or escaped belongs to its cell. */
function cellsOf(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const out = [];
  let cur = "";
  let tick = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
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

/** The lines of each `## ` section of `text`, by heading; fenced lines are not headings. */
function sectionsOf(text) {
  const out = [];
  let fence = false;
  let cur = null;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s{0,3}(```|~~~)/.test(line)) fence = !fence;
    const head = !fence && /^##\s+(.*?)\s*#*\s*$/.exec(line);
    if (head) {
      cur = { title: head[1], lines: [] };
      out.push(cur);
    } else if (!fence && /^#\s/.test(line)) cur = null;
    else cur?.lines.push(line);
  }
  return out;
}

const TITLE_HEADS = ["title", "name", "step", "slice", "item"];

/**
 * @typedef {{ id: string, status: string, word: string, done: boolean, waiting: boolean,
 *   title: string }} Step
 */

const plainCell = (cell) =>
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
 * @returns {Step[]}
 */
export function stepsOf(text) {
  const section = sectionsOf(text).find((s) => /^(items|slices)\b/i.test(s.title));
  if (!section) return [];
  const at = section.lines.findIndex(
    (l, i) => l.trim().startsWith("|") && /^\s*\|?\s*:?-{2,}/.test(section.lines[i + 1] ?? ""),
  );
  if (at < 0) return [];
  const head = cellsOf(section.lines[at]).map((c) => c.replace(/[*_`]/g, "").trim().toLowerCase());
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
  const steps = [];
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
export function titlesOf(text) {
  const out = new Map();
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = /^###\s+(?:Item\s+)?(\S+?)[:.]?\s+(?:[-–—]\s+)?(.+?)\s*$/.exec(line);
    if (m) out.set(m[1], clean(m[2].replace(/\s*\([^)]*\)\s*$/, "").replace(/[*_`]/g, "")).trim());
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
const answeredIn = (raw) =>
  ANSWER_WORDS.test(raw) || ANSWERED_AT.test(raw.replace(ID, "")) || ANSWERED_LINE.test(raw);
const ID = /^(?:\*\*)?(?:\d{4}-\d{2}-\d{2}\s+)?(?:\*\*)?(Q\d+)\b/;

/**
 * @typedef {{ id: string, text: string, label: string, state: "open" | "answered" | "unknown", file?: string, path?: string }} Question
 * @typedef {{ questions: Question[], open: number, notes: number, older: string[] }} Owner
 */

const BULLET = /^(?:[-*+]|\d+[.)])\s+(.*)$/;

/**
 * `lines` without the bullets `ownerOf` reads: of `## For the owner` those with an ID, of
 * `## Blocked on you` all. What is left is drawn nowhere else.
 */
export function withoutBullets(lines, every = false) {
  let within = false;
  return lines.filter((line) => {
    const bullet = BULLET.exec(line);
    if (bullet) within = every || ID.test(bullet[1]);
    else if (line.trim() && !/^\s/.test(line)) within = false;
    return !within;
  });
}

/** A section's bullets, each with the lines indented beneath it. */
function bulletsOf(lines) {
  const out = [];
  for (const line of lines) {
    const bullet = BULLET.exec(line);
    if (bullet) out.push([bullet[1]]);
    else if (out.length && /^\s+\S/.test(line)) out.at(-1).push(line.trim());
    else if (out.length && !line.trim()) out.at(-1).push("");
  }
  return out.map((parts) => parts.join("\n").trim()).filter(Boolean);
}

/**
 * What a PROGRESS.md asks of the owner. `## For the owner` bullets with an ID are questions, open
 * while no answer is recorded; one that mentions an answer in words that don't record it is
 * `unknown`, and claimed neither way. `## Blocked on you` (the older format) is only counted.
 * @returns {Owner}
 */
export function ownerOf(text) {
  const sections = sectionsOf(text);
  const questions = [];
  for (const section of sections.filter((s) => /^for the owner\b/i.test(s.title))) {
    for (const raw of bulletsOf(section.lines)) {
      const id = ID.exec(raw)?.[1];
      if (!id) continue;
      const state = answeredIn(raw) ? "answered" : /answer/i.test(raw) ? "unknown" : "open";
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
const withFile = (owner, note) => ({
  ...owner,
  questions: owner.questions.map((q) => ({ ...q, file: note.file, path: note.path })),
});

/** A note's file name: `note.name` is relative to its group's folder, not the file's own name. */
const baseName = (note) => note.path.split("/").pop();

/** A folder's name as words: `homelab-security_2026` is "Homelab security 2026". */
export function readable(name) {
  const words = clean(name).replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : name;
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

/**
 * A plan's title from its main note's heading: the heading without the words that only say which
 * file it is ("Harbour works: handoff" is "Harbour works"); else, when nothing is left, no heading
 * is read yet, or what is left is only the folder's name, the folder's name as words.
 * @param {string | null | undefined} heading
 * @param {string} slug the plan's folder, or its file without `.md`
 */
export function planTitle(heading, slug) {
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
const FILE_WORD_ONLY = new RegExp(`^${FILE_WORD}$`, "i");

/** The folder a plan note sits in: `{ id, slug, archived, rel }`, or null when it is not in a plan. */
export function planOfPath(path) {
  const parts = (path ?? "").split("/");
  if (parts[0] !== "plans" || parts.length < 2) return null;
  const archived = PUT_AWAY.includes(parts[1]) && parts.length > 2;
  const at = archived ? 2 : 1;
  const single = parts.length === at + 1;
  const slug = single ? parts[at].replace(/\.md$/i, "") : parts[at];
  return {
    id: parts.slice(0, at + 1).join("/"),
    slug,
    archived,
    single,
    rel: parts.slice(at + 1),
  };
}

/** The stage of a plan with no steps, from the files at its root: only what is there is said. */
function stageOf({ single }, root) {
  const names = root.map((n) => baseName(n).toLowerCase());
  if (names.some((n) => n.startsWith("handoff"))) return "handoff";
  if (names.includes("requirements.md")) return "requirements";
  if (single || names.some((n) => n === "plan.md" || n === "progress.md")) return "draft";
  return "research";
}

/**
 * @typedef {{ id: string, slug: string, title: string, group: string, loading: boolean,
 *   done: number, total: number, steps: Step[], next: Step | null, owner: Owner, notes: any[],
 *   lead: any, at: number, progress: any }} Plan
 */

/**
 * `fn` of a note's text: the catalogue's `derive(note, name, fn)`, which works it out once per file
 * and time; without one, `fn(textOf(note))` each time. Undefined while the text is not there.
 * @typedef {<T>(note: any, name: string, fn: (text: string) => T) => T | undefined} Derive
 */
/** @returns {Derive} */
export const deriving = (textOf, derive) =>
  derive ??
  ((note, _name, fn) => {
    const text = textOf(note);
    return text === undefined ? undefined : fn(text);
  });

/** The note a plan is named by: its handoff, else its plan, requirements, readme, progress or first. */
export function mainOf(root, notes = root) {
  const named = (re) => root.find((n) => re.test(baseName(n)));
  return (
    named(/^handoff\.md$/i) ??
    named(/^plan\.md$/i) ??
    named(/^requirements\.md$/i) ??
    named(/^readme\.md$/i) ??
    named(/^progress\.md$/i) ??
    [...root].sort((a, b) => a.path.localeCompare(b.path))[0] ??
    notes[0]
  );
}

/** One plan, from its notes. `derive` works out what it needs of a text, undefined until read. */
function build(info, notes, derive, entryOf) {
  const root = notes.filter((n) => planOfPath(n.path).rel.length <= 1);
  const rootNamed = (re) => root.find((n) => re.test(baseName(n)));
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
  const group = info.archived
    ? "archive"
    : !steps.length
      ? stageOf(info, root)
      : waits
        ? "waiting"
        : open.length
          ? "unfinished"
          : "done";
  const lead =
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
      text === undefined
        ? { questions: [], open: 0, notes: 0, older: [] }
        : withFile(derive(progress, "plans.owner", ownerOf) ?? ownerOf(""), progress),
    notes: [...notes].sort((a, b) => a.path.localeCompare(b.path)),
    lead,
    progress: progress ?? null,
    at: Math.max(...notes.map((n) => n.at)),
  };
}

/**
 * Every plan of a snapshot, in groups; `waiting` is the number the tab shows.
 * @returns {{ plans: Plan[], groups: { id: string, label: string, big?: boolean, plans: Plan[] }[], waiting: number }}
 */
export function plansOf(snapshot, textOf, derive = undefined, entryOf = undefined) {
  const of = deriving(textOf, derive);
  const byPlan = new Map();
  for (const group of snapshot?.groups ?? []) {
    if (group.isMemory || group.isArtifact) continue;
    for (const note of group.notes) {
      const info = planOfPath(note.path);
      if (!info || note.type !== "plan") continue;
      const entry = byPlan.get(info.id) ?? { info, notes: [] };
      entry.notes.push(note);
      byPlan.set(info.id, entry);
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
 * @returns {ReturnType<typeof plansOf>}
 */
export const plansKept = ({
  shown,
  textOf,
  derive = undefined,
  memo = undefined,
  entry = undefined,
}) =>
  memo
    ? memo("plans", [shown?.key, shown], () => plansOf(shown, textOf, derive, entry))
    : plansOf(shown, textOf, derive, entry);

/** The number the tab shows: plans waiting on the owner, nothing at zero. */
export function waitingBadge(snapshot, textOf, derive = undefined) {
  const { waiting } = plansOf(snapshot, textOf, derive);
  return waiting > 0 ? waiting : null;
}

/**
 * The plan a note belongs to, for the reader's status page; `groups` are the store's groups.
 * @returns {Plan | null}
 */
export function planFor(groups, note, textOf, derive = undefined, entryOf = undefined) {
  const info = planOfPath(note?.path);
  if (!info) return null;
  const notes = (groups ?? [])
    .flatMap((g) => g.notes)
    .filter((n) => n.type === "plan" && planOfPath(n.path)?.id === info.id);
  return notes.length ? build(info, notes, deriving(textOf, derive), entryOf) : null;
}

/** Whether `note` is the file a plan's steps are read from (the status page replaces it). */
export const isProgress = (note) =>
  /^progress\.md$/i.test(note?.path?.split("/").pop() ?? "") &&
  (planOfPath(note.path)?.rel.length ?? 0) === 1;

/**
 * A key in the list. The items are each group's heading and, unless it is folded, its plans.
 * @returns {{ cursor?: string, open?: Plan, fold?: string } | null} null when the key is not the list's.
 */
export function stepPlans(groups, folded, cursor, key) {
  const items = groups.flatMap((g) => [
    { id: `group:${g.id}`, group: g.id },
    ...(folded.includes(g.id) ? [] : g.plans.map((plan) => ({ id: plan.id, plan }))),
  ]);
  const at = items.findIndex((i) => i.id === cursor);
  const step = key === "down" || key === "j" ? 1 : key === "up" || key === "k" ? -1 : 0;
  if (step) {
    if (!items.length) return {};
    return { cursor: items[Math.min(items.length - 1, Math.max(0, at < 0 ? 0 : at + step))].id };
  }
  if (key === "enter" && at >= 0)
    return items[at].plan ? { open: items[at].plan } : { fold: items[at].group };
  return null;
}
