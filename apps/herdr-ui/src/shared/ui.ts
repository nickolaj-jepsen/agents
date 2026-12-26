// Shared UI atoms reused across Herdr mods: theme colors, icon paths, icon buttons, and spinners.
import { div, svg, type Color, type Element } from "gpui-kit";
import { theme } from "herdr";

export type { Color };

/** Theme palette indexed by semantic color token (all values are hex colors at runtime). */
export type Theme = Record<string, Color>;

/** Reads Herdr's live theme typed as hex `Color` values for `gpui-kit` style methods. */
export const colors = (): Theme => theme() as Theme;

/** Path to one of Herdr's shipped workspace-chrome SVGs. */
export const chromeIcon = (name: string): string => `mods/workspace-chrome/${name}.svg`;

/** Path to an SVG shipped beside a specific mod. */
export const modIcon = (mod: string, name: string): string => `mods/${mod}/${name}.svg`;

/** A small clickable icon button with hover background and tooltip. */
export function iconButton({
  id,
  icon,
  tip,
  color,
  hover,
  size = 12,
  box = 20,
  onClick,
}: {
  id: string;
  icon: string;
  tip?: string;
  color: Color;
  hover: Color;
  size?: number;
  box?: number;
  onClick: () => void;
}): Element {
  let el = div()
    .id(id)
    .size(box)
    .flex()
    .items_center()
    .justify_center()
    .rounded(4)
    .cursor_pointer()
    .hover((s) => s.bg(hover))
    .on_click(onClick)
    .child(svg(icon).size(size).text_color(color));
  if (tip) el = el.tooltip(tip);
  return el;
}

/** A small muted spinner for loading states. */
export const spinner = (t: Theme, size = 12): Element =>
  svg(chromeIcon("spinner")).size(size).flex_none().text_color(t.muted!).spin(900);
