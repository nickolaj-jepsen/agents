/**
 * What kind of note a file is and what it is called: its type from its place in the store, and
 * its title, and for some a lead line, from its text. Pure: a harness reads the file, within
 * `MAX_READ_BYTES`, and this decides what the words mean. `Note.kind` stays the file's format
 * (Markdown or HTML); this is `type`.
 */
import { UNSEEN } from "./clean.ts";
import { MAX_READ_BYTES } from "./hand.ts";

export type NoteType =
  | "plan"
  | "report"
  | "idea"
  | "finding"
  | "fix"
  | "source"
  | "note"
  | "memory"
  | "artifact";

/** Every type, in the order a filter offers them, with its name in words. */
export const TYPES: readonly { type: NoteType; label: string }[] = [
  { type: "plan", label: "Plan" },
  { type: "report", label: "Report" },
  { type: "source", label: "Source" },
  { type: "idea", label: "Idea" },
  { type: "finding", label: "Finding" },
  { type: "fix", label: "Doc fix" },
  { type: "note", label: "Note" },
  { type: "memory", label: "Memory" },
  { type: "artifact", label: "Artifact" },
];

/** A type's name in words. */
export const typeLabel = (type: NoteType): string =>
  TYPES.find((entry) => entry.type === type)?.label ?? "Note";

/** What the catalogue says of one note. */
export type Entry = {
  type: NoteType;
  /** Its heading, else its file name. Never empty, and with no control character. */
  title: string;
  /**
   * A line under the title: a research report's first paragraph when it has sources, a doc fix's
   * claim. Nothing for the rest.
   */
  lead?: string;
  /** A doc fix's file, as its front matter names it. */
  target?: string;
};

/** The longest title and lead kept: more is never drawn in a row. */
const TITLE_MAX = 200;
const LEAD_MAX = 400;
/** How much of one line is looked at: a line of a note can be as long as its first 16 KB. */
const LINE_CAP = 1000;
/** How much of a note's text the catalogue looks at: a heading is near its top. */
export const HEAD_CHARS = 16 * 1024;

const SOURCES = "research_notes";

/**
 * A note's type from its path below the store (`reports/x.md`, or `x.md` for a loose one).
 * Memory is the harness's own folder, which no path says.
 */
export function typeOf(path: string, { memory = false, artifact = false } = {}): NoteType {
  if (memory) return "memory";
  if (artifact) return "artifact";
  const parts = path.split("/").filter(Boolean);
  if (parts.length < 2) return "note";
  switch (parts[0]) {
    case "plans":
      return "plan";
    case "reports":
      return "report";
    // A research report's sources are in a folder named after it; a note on its own there is a
    // short report of its own.
    case SOURCES:
      return parts.length > 2 ? "source" : "report";
    case "ideas":
      return "idea";
    case "findings":
      return "finding";
    case "docfix":
      return "fix";
    default:
      return "note";
  }
}

/** The topic a report's sources are filed under: `research_notes/<topic>/…`, or nothing. */
export const sourceTopicOf = (path: string): string | undefined => {
  const parts = path.split("/").filter(Boolean);
  return parts[0] === SOURCES && parts.length > 2 ? parts[1] : undefined;
};

/** A report's topic, the folder its sources would be in: its file name without `.md`. */
export const topicOf = (path: string): string => fileTitle(path);

/** The topics that have sources, from every path in the store. */
export const sourceTopics = (paths: Iterable<string>): Set<string> => {
  const topics = new Set<string>();
  for (const path of paths) {
    const topic = sourceTopicOf(path);
    if (topic) topics.add(topic);
  }
  return topics;
};

/** One line of text: no control character, no Markdown emphasis marks around it, spaces single. */
const line = (text: string, max: number): string => {
  // The patterns below run over every character of what they are given: cut it first.
  const flat = text
    .slice(0, LINE_CAP)
    .replace(UNSEEN, "")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/** What a file is called without its text: its name, without folder or extension. */
export const fileTitle = (path: string): string => {
  const base = path.split("/").filter(Boolean).pop() ?? path;
  return line(base.replace(/\.(md|html?)$/i, ""), TITLE_MAX) || "Untitled";
};

/** `---` front matter at the top, as its keys, and the text after it. */
function frontMatter(text: string): { fields: Record<string, string>; rest: string } {
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!match) return { fields: {}, rest: text };
  const fields: Record<string, string> = {};
  for (const row of (match[1] as string).split("\n")) {
    const at = row.indexOf(":");
    if (at > 0) fields[row.slice(0, at).trim()] = row.slice(at + 1).trim();
  }
  return { fields, rest: text.slice(match[0].length) };
}

/** Text with no inline Markdown marks a title would show as characters. */
const plain = (text: string) =>
  text
    .slice(0, LINE_CAP)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]+/g, "")
    .replace(/\s+#+\s*$/, "");

/**
 * The note's lines outside code fences, as `{ text, heading }`: a heading's level, or 0.
 */
function* linesOf(text: string): Generator<{ text: string; level: number }> {
  let fence: string | null = null;
  for (const raw of text.split("\n")) {
    const fenced = /^\s{0,3}(`{3,}|~{3,})/.exec(raw);
    if (fenced) {
      const mark = (fenced[1] as string)[0] as string;
      if (fence === null) fence = mark;
      else if (fence === mark) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(raw);
    yield heading
      ? { text: heading[2] as string, level: (heading[1] as string).length }
      : { text: raw, level: 0 };
  }
}

/** The first `# ` heading, else the first heading of any level. */
function headingOf(text: string): string | undefined {
  let first: string | undefined;
  for (const row of linesOf(text)) {
    if (!row.level) continue;
    const title = line(plain(row.text), TITLE_MAX);
    if (!title) continue;
    if (row.level === 1) return title;
    first ??= title;
  }
  return first;
}

/** The first paragraph that is prose: after the first heading, not a heading, list, quote or table. */
function firstParagraph(text: string, { afterHeading = true } = {}): string | undefined {
  let seen = !afterHeading;
  const words: string[] = [];
  for (const row of linesOf(text)) {
    if (row.level) {
      if (words.length) break;
      seen = true;
      continue;
    }
    if (!seen) continue;
    const trimmed = row.text.trim();
    if (!trimmed) {
      if (words.length) break;
      continue;
    }
    if (/^([-*+>|]|\d+[.)]\s|<)/.test(trimmed)) {
      if (words.length) break;
      continue;
    }
    words.push(trimmed.slice(0, LINE_CAP));
    if (words.reduce((n, w) => n + w.length, 0) > LEAD_MAX * 2) break;
  }
  const lead = line(plain(words.join(" ")), LEAD_MAX);
  return lead || undefined;
}

export type DescribeOptions = {
  /** The harness's memory: no path says it. */
  memory?: boolean;
  /** Antigravity conversation artifact: no store path says it. */
  artifact?: boolean;
  /** The topics that have sources (`sourceTopics`): a report among them gets its lead. */
  sources?: ReadonlySet<string>;
};

/**
 * What the catalogue says of a note, from its path below the store and its text. A note that could
 * not be read (`text` undefined: gone, a broken link, over `MAX_READ_BYTES`) or has no heading is
 * called by its file name.
 */
export function describe(path: string, text: string | undefined, o: DescribeOptions = {}): Entry {
  const type = typeOf(path, { memory: o.memory, artifact: o.artifact });
  const readable = text !== undefined && text.length <= MAX_READ_BYTES;
  const head = readable ? (text as string).replace(/\r\n?/g, "\n").slice(0, HEAD_CHARS) : "";
  const { fields, rest } = frontMatter(head);
  const named = fields.title
    ? line(plain(fields.title.replace(/^["']|["']$/g, "")), TITLE_MAX)
    : "";
  if (type === "fix") {
    const target = fields.target ? line(fields.target, TITLE_MAX) : undefined;
    const claim = firstParagraph(rest, { afterHeading: false });
    return {
      type,
      title: target ? `Fix ${target}` : named || headingOf(rest) || fileTitle(path),
      ...(claim ? { lead: claim } : {}),
      ...(target ? { target } : {}),
    };
  }
  const title = named || headingOf(rest) || fileTitle(path);
  const lead =
    type === "report" && o.sources?.has(topicOf(path)) ? firstParagraph(rest) : undefined;
  return { type, title, ...(lead ? { lead } : {}) };
}
