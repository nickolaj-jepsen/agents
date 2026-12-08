/**
 * What a session name is made from, what it may say, and when one is wanted: the first exchange
 * read out of a session's entries, the one request's words, and the title as it comes back.
 *
 * Nothing here touches pi: the extension (`src/pi.ts`) decides when to ask and carries the answer
 * into the session, so the rules below are plain functions with specs beside them.
 */

/** As much of a session entry as naming reads: message entries, and the attempt's own custom one. */
export type Entry = {
  type: string;
  customType?: string;
  message?: { role?: string; content?: unknown; stopReason?: string };
};

/** The custom entry that records the attempt, so a reload, a crash or a failure asks no second time. */
export const ATTEMPT = "auto-name/attempt";

/** How much of either side of the exchange the request carries, in characters. */
export const EXCERPT = 1200;

/** Keep generated titles short enough to scan in pi's session picker. */
export const MAX_TITLE = 40;

/** The most words a title keeps. */
export const MAX_WORDS = 6;

/** The request's instructions, beside the exchange and nothing else. */
export const SYSTEM = [
  "You name coding sessions. Read the opening exchange and reply with a title of two to five words",
  "that says what the person is working on. Use title case. No quotes, no trailing punctuation,",
  "and reply with the title alone.",
].join(" ");

/** Replies the model gives instead of a title, which are no name at all. */
const REFUSED =
  /^(?:i (?:can't|cannot|won't|am unable)\b|here(?:'s| is)\b|no (?:title|name)\b|untitled$|none$)/i;

export type Exchange = { user: string; assistant: string };

/** The text blocks of a message, joined and trimmed. Images, thinking and tool calls are left out. */
export function textOf(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    if ((block as { type?: unknown }).type !== "text") continue;
    const text = (block as { text?: unknown }).text;
    if (typeof text === "string") parts.push(text);
  }
  return parts.join("\n").trim();
}

/** A user message's words, with a bare slash command left out: a session named after `/clear` says nothing. */
function userWords(text: string): string {
  return /^\/\S+\s*$/.test(text) ? "" : text;
}

/**
 * The first exchange: the first prompt with words in it and the first assistant reply with text,
 * which is the run's first successful answer when an earlier one only called tools.
 */
export function exchangeOf(entries: readonly Entry[]): Exchange | undefined {
  let user = "";
  for (const entry of entries) {
    if (entry.type !== "message") continue;
    const text = textOf(entry.message?.content);
    if (!text) continue;
    if (entry.message?.role === "user") {
      user ||= userWords(text);
      continue;
    }
    if (entry.message?.role === "assistant") {
      // A reply that errored is no answer: the first one that arrived is the exchange's other side.
      const stop = entry.message.stopReason;
      if (stop === "error" || stop === "aborted") continue;
      if (user) return { user, assistant: text };
    }
  }
  return undefined;
}

/** Whether the branch's latest assistant reply arrived: text, and no error or abort. */
export function replied(entries: readonly Entry[]): boolean {
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    if (!entry || entry.type !== "message" || entry.message?.role !== "assistant") continue;
    const stop = entry.message.stopReason;
    return stop !== "error" && stop !== "aborted" && textOf(entry.message.content) !== "";
  }
  return false;
}

/** How many replies the branch already has: a resumed or forked history is not this exchange. */
export function repliesOf(entries: readonly Entry[]): number {
  return entries.filter((entry) => entry.type === "message" && entry.message?.role === "assistant")
    .length;
}

/** Whether this session already had a name asked for, whatever came of it. */
export function attemptedIn(entries: readonly Entry[]): boolean {
  return entries.some((entry) => entry.type === "custom" && entry.customType === ATTEMPT);
}

/** Whether the session wants a name: no name, or one of spaces, which pi keeps no room for. */
export function unnamed(name: string | undefined): boolean {
  return !name?.trim();
}

/** The request's words: the exchange, cut, and no instructions of ours beyond the system prompt. */
export function promptFor({ user, assistant }: Exchange): string {
  return ["Person:", excerpt(user), "", "Assistant:", excerpt(assistant)].join("\n");
}

/** `text` cut to `limit` at a word's end, so an excerpt does not stop mid-word. */
function excerpt(text: string, limit = EXCERPT): string {
  const squeezed = text.replace(/\s+/g, " ").trim();
  if (squeezed.length <= limit) return squeezed;
  const cut = squeezed.slice(0, limit);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut).trimEnd();
}

/** The title as a session name, or nothing when the reply is no title: one line, few words, short. */
export function cleanTitle(raw: string): string | undefined {
  const line = raw.split(/\r?\n/).find((part) => part.trim() !== "") ?? "";
  let title = line.trim();
  // A label, the quotes and markdown a model wraps a title in, and the punctuation it ends on, can
  // nest in either order (`Title: "Fix login."`), so each edge is taken twice.
  for (let pass = 0; pass < 2; pass += 1) {
    title = title
      .replace(/^[#>*_"'`“”‘’\s]+/, "")
      .replace(/[#>*_"'`“”‘’\s]+$/, "")
      .replace(/^(?:session\s+)?(?:title|name)\s*[:–—-]\s*/i, "")
      .replace(/[.,;:!?–—-]+$/, "")
      .trim();
  }
  title = title.replace(/\s+/g, " ").trim();
  if (!title || REFUSED.test(title)) return undefined;
  title = words(title, MAX_WORDS);
  title = width(title, MAX_TITLE);
  return title || undefined;
}

/** The first `count` words of a title. */
function words(text: string, count: number): string {
  const parts = text.split(" ");
  return parts.length <= count ? text : parts.slice(0, count).join(" ");
}

/** `text` cut to `limit` characters, without the half word at the cut. */
function width(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut).replace(/[.,;:!?–—-]+$/, "").trimEnd();
}
