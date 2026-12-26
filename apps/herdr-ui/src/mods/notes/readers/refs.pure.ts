// Reference links across the sections a note is drawn in. `TextView` resolves `[text][1]` only against
// definitions in its own text, and the reader draws one view per section, so each section's text gets
// the definitions it uses and does not hold. Without Herdr: a spec imports it as is.
import { proseLines } from "./contents.pure.ts";

// `[label]: destination`, up to three spaces in. `[^x]:` is a footnote, which is drawn where it is.
const DEFINITION = /^ {0,3}\[([^\]^][^\]]*)\]:[ \t]*\S/;
const BRACKETS = /\[([^[\]]*)\]/g;

/** A label as Markdown compares it: case and runs of spaces do not matter. */
const keyOf = (label: string): string => label.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The link definitions in `text` outside code, `label key -> its line`. The first definition of a
 * label wins, as in CommonMark.
 */
export function definitionsOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const { line } of proseLines(text)) {
    const found = DEFINITION.exec(line);
    const label = found?.[1];
    if (label !== undefined) {
      const key = keyOf(label);
      if (!out.has(key)) out.set(key, line.trimStart());
    }
  }
  return out;
}

/**
 * `sections` (from `sectionsOf`) with each one's text followed by the definitions it uses (as
 * `[text][label]`, `[label][]` or `[label]`) and does not itself hold. A definition stays in the
 * section it is written in, and is added to no other that doesn't use it, so no line is drawn twice
 * (a definition draws nothing).
 */
export function withDefinitions<S extends { text: string }>(
  sections: S[],
  definitions?: ReadonlyMap<string, string>,
): S[] {
  const all: ReadonlyMap<string, string> =
    definitions ?? definitionsOf(sections.map((section) => section.text).join(""));
  if (!all.size) return sections;
  return sections.map((section) => {
    const lines = proseLines(section.text).map((entry) => entry.line);
    const own = new Set<string>();
    const used = new Set<string>();
    for (const line of lines) {
      const found = DEFINITION.exec(line);
      if (found?.[1] !== undefined) {
        own.add(keyOf(found[1]));
        continue;
      }
      for (const match of line.matchAll(BRACKETS)) used.add(keyOf(match[1] ?? ""));
    }
    const missing = [...used].filter((key) => all.has(key) && !own.has(key));
    if (!missing.length) return section;
    const added = missing.map((key) => all.get(key) ?? "").join("\n");
    return { ...section, text: `${section.text.trimEnd()}\n\n${added}\n` };
  });
}
