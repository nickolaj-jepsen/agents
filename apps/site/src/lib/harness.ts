/** The harnesses a plugin runs in, and what a page's harness switch shows. */

/** By the name that is remembered, stands in `?h=` and in `data-h`, and is the value of every switch. */
export const HARNESS = { claude: "Claude Code", pi: "pi", agy: "Antigravity" } as const;
export type Harness = keyof typeof HARNESS;

/** What installs a thing in one harness, or in any when it names none. */
export interface Way {
  h?: Harness;
  /** Says which way it is, where there are more than one. The name of the harness unless set. */
  label?: string;
  command: string;
  /** What it needs to work this way, in `GetIt`. */
  needs?: Need[];
  /** A sentence under the command, as HTML. */
  note?: string;
}

export const labelOf = (way: Way): string => way.label ?? (way.h ? HARNESS[way.h] : "");

/** Something a plugin needs, as HTML that reads after "Needs", without a period. With `h`, only that harness needs it. */
export interface Need {
  h?: Harness;
  html: string;
}

/**
 * The value of `data-h` on what belongs to these harnesses: the choices of the switch that it shows under. The rule in
 * styles/site.css hides it under the others. What belongs to all of them has no `data-h`.
 */
export const shownFor = (harnesses: readonly Harness[]): string => ["both", ...harnesses].join(" ");
