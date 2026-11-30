/** What a detail page shows of a unit's changelog: the sections of `CHANGELOG.md`, sorted for reading. */
import type { Section } from "./content.ts";

const UNRELEASED = "Unreleased";

export interface Changes {
  /** What is on main and in no release yet, when there is any. */
  unreleased?: Section;
  /** The newest releases, shown open. */
  shown: Section[];
  /** The rest, behind a disclosure. */
  older: Section[];
  /** The one release of a unit that has only been published once: a line in the facts, no section. */
  first?: Section;
}

const notes = (s: Section): string[] => s.body.split("\n").filter((line) => /^- \S/.test(line));

export function changesOf(sections: Section[]): Changes {
  const pending = sections.find((s) => s.name === UNRELEASED && notes(s).length > 0);
  const dated = sections.filter((s) => s.name !== UNRELEASED);
  const [only] = dated;
  if (
    !pending &&
    dated.length === 1 &&
    only &&
    /^- First versioned release\.?$/.test(only.body.trim())
  )
    return { shown: [], older: [], first: only };
  return {
    ...(pending ? { unreleased: pending } : {}),
    shown: dated.slice(0, 2),
    older: dated.slice(2),
  };
}

/** Whether the page has a changelog section to link to. */
export const hasSection = (c: Changes): boolean => c.unreleased !== undefined || c.shown.length > 0;

/** The date of the newest release, `YYYY-MM-DD`, when there is one. */
export const releasedOn = (sections: Section[]): string | undefined =>
  sections.find((s) => s.name !== UNRELEASED)?.date;
