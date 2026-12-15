// Reference links across the sections a note is drawn in. `TextView` resolves `[text][1]` only against
// definitions in its own text, and the reader draws one view per section, so each section's text gets
// the definitions it uses and does not hold. Without Herdr: a spec imports it as is.
import { proseLines } from "./contents.pure.js";

// `[label]: destination`, up to three spaces in. `[^x]:` is a footnote, which is drawn where it is.
const DEFINITION = /^ {0,3}\[([^\]^][^\]]*)\]:[ \t]*\S/;
const BRACKETS = /\[([^[\]]*)\]/g;

/** A label as Markdown compares it: case and runs of spaces do not matter. */
const keyOf = (label) => label.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The link definitions in `text` outside code, `label key -> its line`. The first definition of a
 * label wins, as in CommonMark.
 * @returns {Map<string, string>}
 */
export function definitionsOf(text) {
  const out = new Map();
  for (const { line } of proseLines(text)) {
    const found = DEFINITION.exec(line);
    if (found && !out.has(keyOf(found[1]))) out.set(keyOf(found[1]), line.trimStart());
  }
  return out;
}

/**
 * `sections` (from `sectionsOf`) with each one's text followed by the definitions it uses (as
 * `[text][label]`, `[label][]` or `[label]`) and does not itself hold. A definition stays in the
 * section it is written in, and is added to no other that doesn't use it, so no line is drawn twice
 * (a definition draws nothing).
 * @template {{ text: string }} S
 * @param {S[]} sections
 * @param {Map<string, string>} [definitions] Of the whole note; from the sections when left out.
 * @returns {S[]}
 */
export function withDefinitions(sections, definitions) {
  const all = definitions ?? definitionsOf(sections.map((section) => section.text).join(""));
  if (!all.size) return sections;
  return sections.map((section) => {
    const lines = proseLines(section.text).map((entry) => entry.line);
    const own = new Set();
    const used = new Set();
    for (const line of lines) {
      const found = DEFINITION.exec(line);
      if (found) {
        own.add(keyOf(found[1]));
        continue;
      }
      for (const match of line.matchAll(BRACKETS)) used.add(keyOf(match[1] ?? ""));
    }
    const missing = [...used].filter((key) => all.has(key) && !own.has(key));
    if (!missing.length) return section;
    const added = missing.map((key) => all.get(key)).join("\n");
    return { ...section, text: `${section.text.replace(/\s*$/, "")}\n\n${added}\n` };
  });
}
