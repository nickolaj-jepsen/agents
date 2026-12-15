// A note's outline as the reader draws it: cleaned, cut into sections, each section with the link
// definitions it uses. Without Herdr: a spec imports it as is.
import { clean } from "@agents/notes/clean.ts";
import { headingsOf, sectionsOf } from "./contents.pure.js";
import { withDefinitions } from "./refs.pure.js";

/** The last outline: a redraw runs this often, and the text rarely changes. */
let last = { text: null, arrange: null, headings: [], sections: [] };

/**
 * The note's headings and the sections it is drawn in, worked out once per text. `text` is made
 * safe to draw (`clean`) first. `arrange(sections, headings)` may put the sections in another order
 * (a source's takeaway first); `headings` follows the drawn order, so the panel lists what is on the page.
 * @param {string} text
 * @returns {{ text: string | null, arrange: unknown, headings: any[], sections: { id: string | null, offset: number, text: string }[] }}
 * @param {((sections: any[], headings: any[]) => any[]) | undefined} [arrange]
 */
export function outlineOf(text, arrange) {
  if (last.text !== text || last.arrange !== (arrange ?? null)) {
    const safe = clean(text);
    const all = headingsOf(safe);
    const cut = sectionsOf(safe, all);
    const placed = arrange ? arrange(cut, all) : cut;
    const sections = withDefinitions(placed, undefined);
    const byId = new Map(all.map((heading) => [heading.id, heading]));
    const headings = sections.flatMap((section) => (section.id ? [byId.get(section.id)] : []));
    last = { text, arrange: arrange ?? null, headings, sections };
  }
  return last;
}
