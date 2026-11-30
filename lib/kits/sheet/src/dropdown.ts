/** The footer's dropdown: a title in the top rule, single-line choices and a hint in the foot. */
import {
  cellWidth,
  hitSpans,
  line,
  padding,
  span,
  spansWidth,
  truncate,
  truncateSpans,
  type Line,
  type Span,
} from "@agents/kit-core/lines.ts";
import { popoverSize } from "./popover.ts";

export type DropdownRow = { label: string; note?: string; disabled?: boolean; hit?: string };
const oneLine = (s: string) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");
const widths = (rows: readonly DropdownRow[]) => ({
  label: Math.min(26, Math.max(0, ...rows.map((r) => cellWidth(oneLine(r.label))))),
  note: Math.min(22, Math.max(0, ...rows.map((r) => cellWidth(oneLine(r.note ?? ""))))),
});
const caption = (title: string, context?: string) => [
  span(` ${oneLine(title)} `, { role: "accent", bold: true }),
  ...(context ? [span(` ${oneLine(context)} `, { role: "dim" })] : []),
];
const edge = (s: string) => span(s, { role: "border" });

/** Measure the whole menu once, including choices outside the visible window. */
export function dropdownWidth(
  columns: number,
  title: string,
  rows: readonly DropdownRow[],
  context?: string,
): number {
  const { label, note } = widths(rows);
  return popoverSize(
    columns,
    Math.max(spansWidth(caption(title, context)) + 3, 5 + label + (note ? note + 2 : 0)),
  );
}

type Dropdown = {
  title: string;
  context?: string;
  width: number;
  rows: readonly DropdownRow[];
  start?: number;
  count?: number;
  selected?: string;
  hovered?: string;
  hint: string;
  hintHit?: string;
};

/** Paint the original Pi dropdown as kit lines. Only the interior of a choice is clickable. */
export function dropdownLines(d: Dropdown): Line[] {
  const { width, rows } = d;
  if (width < 4) return [];
  const { label, note } = widths(rows);
  const room = width - 2;
  const head = truncateSpans(caption(d.title, d.context), room - 1);
  const start = Math.max(0, d.start ?? 0);
  const body = rows.slice(start, start + Math.max(0, d.count ?? rows.length)).map((r) => {
    const selected = r.hit !== undefined && r.hit === d.selected;
    const lit = selected || (r.hit !== undefined && r.hit === d.hovered);
    const name = truncate(oneLine(r.label), label);
    const parts: Span[] = [
      span(selected ? "▸ " : "  ", { role: "accent" }),
      span(name, { role: r.disabled ? "dim" : lit ? "accent" : "text", bold: lit }),
    ];
    if (r.note)
      parts.push(
        span(" ".repeat(label - cellWidth(name) + 2)),
        span(truncate(oneLine(r.note), note), { role: r.disabled ? "warning" : "dim" }),
      );
    const inside = truncateSpans(parts, room);
    inside.push(...padding(inside, room));
    return line([edge("│"), ...(r.hit ? hitSpans(inside, r.hit) : inside), edge("│")]);
  });
  const foot = truncateSpans(
    [span(` ${oneLine(d.hint)} `, { role: "dim", hit: d.hintHit })],
    room - 1,
  );
  return [
    line([edge("╭─"), ...head, edge("─".repeat(room - 1 - spansWidth(head)) + "╮")]),
    ...body,
    line([edge("╰" + "─".repeat(room - 1 - spansWidth(foot))), ...foot, edge("─╯")]),
  ];
}
