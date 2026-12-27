/** What a skill page derives from a SKILL.md: facts for people, its headings, links between them. */

export interface Heading {
  id: string;
  level: number;
  /** The heading's HTML, as it stands in a link: without links of its own. */
  html: string;
  text: string;
}

/** The sentences of a description that say when the agent uses the skill; nothing when none does. */
export function whenToUse(description: string): string | undefined {
  const sentences = description.split(/(?<=[.?!])\s+(?=[A-Z])/);
  return sentences.filter((s) => /^Use\b/.test(s)).join(" ") || undefined;
}

/** The bullets of a `## Requirements` section (outside code fences), each as one line of markdown. */
export function requirements(body: string): string[] {
  const out: string[] = [];
  let fence = false;
  let inside = false;
  for (const line of body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    if (/^#{1,6}\s/.test(line)) {
      inside = /^##\s+Requirements\s*$/.test(line);
      continue;
    }
    if (!inside) continue;
    if (/^[-*]\s+/.test(line)) out.push(line.replace(/^[-*]\s+/, ""));
    else if (/^\s+\S/.test(line) && out.length) out[out.length - 1] += ` ${line.trim()}`;
  }
  return out;
}

/** A tag or a comment. An attribute can hold a `<` or a `>`, such as the command of a copy button. */
const TAG = /(<!--[^]*?-->|<\/?[a-z](?:"[^"]*"|'[^']*'|[^'">])*>)/i;
/** The words after a link to another site, for a screen reader. */
const HIDDEN = /<span class="fp-visually-hidden">[^<]*<\/span>/g;

/** The headings of rendered HTML, which carry ids already: those a `##` became, at `level`, and the ones under them. */
export function headings(html: string, level: 2 | 3 = 2): Heading[] {
  const re = new RegExp(`<h([${level}${level + 1}]) id="([^"]+)"[^>]*>([^]*?)</h\\1>`, "g");
  return [...html.matchAll(re)].map(([, depth, id = "", inside = ""]) => {
    const words = inside.replace(HIDDEN, "").replace(/<\/?a\b[^>]*>/g, "");
    return { level: Number(depth), id, html: words, text: words.replace(/<[^>]*>/g, "") };
  });
}

/** From how many characters a text is long, and how many of them are about a screen. */
const LONG = 1800;
const SCREEN = 1400;
const VOID = /^<(?:br|hr|img|input|source|wbr)\b/i;

/**
 * A long text in 2 parts, so that a page can show the first and fold the rest. The cut is before the heading that comes
 * closest to a screen down, and that stands in no list or quote. A text without one, or a short one, is a single part.
 */
export function folded(html: string): [first: string, rest?: string] {
  const cuts: { at: number; read: number }[] = [];
  let depth = 0;
  let at = 0;
  let read = 0;
  for (const part of html.split(TAG)) {
    if (!part.startsWith("<")) read += part.trim().length;
    else if (part.startsWith("</")) depth -= 1;
    else if (!part.startsWith("<!") && !VOID.test(part)) {
      if (depth === 0 && read > 0 && /^<h\d/i.test(part)) cuts.push({ at, read });
      depth += 1;
    }
    at += part.length;
  }
  const off = (cut: { read: number }) => Math.abs(cut.read - SCREEN);
  const [cut] = cuts.sort((a, b) => off(a) - off(b));
  return cut && read > LONG ? [html.slice(0, cut.at), html.slice(cut.at)] : [html];
}

const SKIP = new Set(["pre", "code", "a", "h1", "h2", "h3", "h4", "h5"]);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Turns "see X" into a link where X is exactly a heading of the same file (plain-text headings only),
 * outside code and links. Anything else is left alone.
 */
export function linkReferences(html: string, found: Heading[]): string {
  const plain = found
    .filter((h) => h.text === h.html)
    .sort((a, b) => b.text.length - a.text.length);
  if (!plain.length) return html;
  const byText = new Map(plain.map((h) => [h.text, h.id]));
  const re = new RegExp(`\\b(see )(${plain.map((h) => escape(h.text)).join("|")})(?![\\w-])`, "g");
  let skip = 0;
  return html
    .split(TAG)
    .map((part) => {
      const tag = /^<(\/?)([a-z0-9]+)/i.exec(part);
      if (tag) {
        if (SKIP.has(tag[2]!.toLowerCase()) && !part.endsWith("/>")) skip += tag[1] ? -1 : 1;
        return part;
      }
      if (skip > 0) return part;
      return part.replace(
        re,
        (_, see: string, name: string) => `${see}<a href="#${byText.get(name)}">${name}</a>`,
      );
    })
    .join("");
}
