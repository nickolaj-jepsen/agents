// A note's outline as the reader draws it: cleaned, cut into sections, each section with the link
// definitions it uses. Without Herdr: a spec imports it as is.
import { clean } from "@agents/notes/clean.ts";
import { type Heading, type Section, headingsOf, sectionsOf } from "./contents.pure.ts";
import { withDefinitions } from "./refs.pure.ts";

export type Arrange<S extends Section = Section> = (
  sections: Section[],
  headings: Heading[],
) => S[];

export interface Outline<S extends Section = Section> {
  text: string;
  arrange: Arrange<S> | null;
  headings: Heading[];
  sections: S[];
}

interface TextSlot {
  text: string;
  value: unknown;
}

/** name → the last few { text, value }: the window, the dock and the contents panel each draw one. */
const kept = new Map<unknown, TextSlot[]>();
const KEPT = 4;

/**
 * `fn(text)`, kept for the last few texts each `name` (any value) was asked about: a reader's
 * redraw of the same note works nothing out again.
 */
export function perText<T>(text: string, name: unknown, fn: (text: string) => T): T {
  const slots = kept.get(name) ?? [];
  const found = slots.find((slot) => slot.text === text);
  if (found) return found.value as T;
  const value = fn(text);
  kept.set(name, [{ text, value }, ...slots].slice(0, KEPT));
  return value;
}

/**
 * The note's headings and the sections it is drawn in, worked out once per text. `text` is made
 * safe to draw (`clean`) first. `arrange(sections, headings)` may put the sections in another order
 * (a source's takeaway first); `headings` follows the drawn order, so the panel lists what is on the page.
 */
export function outlineOf<S extends Section = Section>(
  text: string,
  arrange?: Arrange<S>,
): Outline<S> {
  return perText(text, arrange ?? outlineOf, (): Outline<S> => {
    const safe = clean(text);
    const all = headingsOf(safe);
    const cut = sectionsOf(safe, all);
    const placed = (arrange ? arrange(cut, all) : cut) as S[];
    const sections = withDefinitions(placed, undefined);
    const byId = new Map(all.map((heading) => [heading.id, heading]));
    const headings = sections.flatMap((section) => {
      const heading = section.id ? byId.get(section.id) : undefined;
      return heading ? [heading] : [];
    });
    return { text, arrange: arrange ?? null, headings, sections };
  });
}
