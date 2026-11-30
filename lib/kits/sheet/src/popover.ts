/** A compact action sheet. Its host supplies the rows and handles focus and dismissal. */
import type { Line } from "@agents/kit-core/lines.ts";
import { sheet } from "./terminal.ts";

/** Leave two cells on each side where possible, never drawing beyond the viewport. */
export function popoverSize(columns: number, preferred = 56): number {
  return Math.min(Math.max(0, columns - 4), Math.max(24, Math.min(56, preferred)));
}

/** Left column of the sheet, with the click four cells inside unless a screen edge intervenes. */
export function popoverLeft(columns: number, width: number, anchor: number): number {
  const end = Math.max(0, columns - width);
  return Math.max(Math.min(1, end), Math.min(end - 1, anchor - 4));
}

/** Rows of the card including its two edges. `width` is the outer width in terminal cells. */
export function popoverLines({
  title,
  width,
  body,
}: {
  title: string;
  width: number;
  body: readonly Line[];
}): Line[] {
  if (width < 4) return [];
  return sheet({ title, width, body: [...body], isDense: true });
}
