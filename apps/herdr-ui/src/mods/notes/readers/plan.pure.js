// What a PROGRESS.md's reader draws besides its status page: the rest of the file, as Markdown. Without
// Herdr: a spec imports it as is.
import { stepsOf, withoutBullets } from "../lists/plans.pure.js";

/** The lines of a section's body that the status page doesn't draw itself. */
function restOf(title, text, body) {
  if (/^(?:items|slices)\b/i.test(title)) {
    if (!stepsOf(text).length) return body;
    const from = body.findIndex((line) => line.trim().startsWith("|"));
    const after = body.findIndex((line, i) => i > from && !line.trim().startsWith("|"));
    return [...body.slice(0, from), ...(after < 0 ? [] : body.slice(after))];
  }
  if (/^for the owner\b/i.test(title)) return withoutBullets(body);
  if (/^blocked on you\b/i.test(title)) return withoutBullets(body, true);
  return body;
}

/**
 * `outlineOf`'s `arrange` for a PROGRESS.md: the status page first (a section with `page: true` and
 * no words, drawn as the page), then the file's own sections, less what the page draws (the items'
 * table, the owner's questions) and less a heading that has nothing left under it.
 * @param {{ id: string | null, offset: number, text: string }[]} sections
 * @param {{ id: string, level: number, text: string }[]} headings
 */
export function progressArrange(sections, headings) {
  const byId = new Map(headings.map((heading) => [heading.id, heading]));
  const kept = [];
  for (const section of sections) {
    const head = section.id ? byId.get(section.id) : undefined;
    if (!head) {
      kept.push(section);
      continue;
    }
    const [first, ...body] = section.text.split("\n");
    const rest = head.level === 2 ? restOf(head.text, section.text, body) : body;
    if (!rest.some((line) => line.trim())) continue;
    kept.push(rest === body ? section : { ...section, text: [first, ...rest].join("\n") });
  }
  return [{ id: null, offset: 0, text: "", page: true }, ...kept];
}
