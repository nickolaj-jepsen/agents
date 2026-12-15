// A note's outline as the reader draws it: cleaned, cut into sections, each section with the link
// definitions it uses. Without Herdr: a spec imports it as is.
import { clean } from "@agents/notes/clean.ts";
import { headingsOf, sectionsOf } from "./contents.pure.js";
import { withDefinitions } from "./refs.pure.js";

/** name → the last few { text, value }: the window, the dock and the contents panel each draw one. */
const kept = new Map();
const KEPT = 4;

/**
 * `fn(text)`, kept for the last few texts each `name` (any value) was asked about: a reader's
 * redraw of the same note works nothing out again.
 * @template T
 * @param {string} text
 * @param {unknown} name
 * @param {(text: string) => T} fn
 * @returns {T}
 */
export function perText(text, name, fn) {
  const slots = kept.get(name) ?? [];
  const found = slots.find((slot) => slot.text === text);
  if (found) return found.value;
  const value = fn(text);
  kept.set(name, [{ text, value }, ...slots].slice(0, KEPT));
  return value;
}

/**
 * The note's headings and the sections it is drawn in, worked out once per text. `text` is made
 * safe to draw (`clean`) first. `arrange(sections, headings)` may put the sections in another order
 * (a source's takeaway first); `headings` follows the drawn order, so the panel lists what is on the page.
 * @param {string} text
 * @returns {{ text: string | null, arrange: unknown, headings: any[], sections: { id: string | null, offset: number, text: string }[] }}
 * @param {((sections: any[], headings: any[]) => any[]) | undefined} [arrange]
 */
export function outlineOf(text, arrange) {
  return perText(text, arrange ?? outlineOf, () => {
    const safe = clean(text);
    const all = headingsOf(safe);
    const cut = sectionsOf(safe, all);
    const placed = arrange ? arrange(cut, all) : cut;
    const sections = withDefinitions(placed, undefined);
    const byId = new Map(all.map((heading) => [heading.id, heading]));
    const headings = sections.flatMap((section) => (section.id ? [byId.get(section.id)] : []));
    return { text, arrange: arrange ?? null, headings, sections };
  });
}
