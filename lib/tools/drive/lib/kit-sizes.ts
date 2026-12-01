/**
 * The catalogue's snapshot sizes, the same in both harnesses so a story's renders pair up. The
 * narrow one is tall: Claude Code gives an inline pane about a third of the rows. A story is
 * committed at both, since a component is what the narrow size is hardest on; one with the most
 * text takes the widest in place of the usual.
 */
import type { Size } from "./session.ts";

const NARROW: Size = [70, 60];

export const catalogueSizes = (extreme: boolean): Size[] =>
  extreme ? [NARROW, [240, 60]] : [NARROW, [160, 45]];
