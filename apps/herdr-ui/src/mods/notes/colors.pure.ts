// The theme as the Notes tab draws with it. Pure, so a spec can compute what a row's text sits on.
//
// Herdr's theme names a `hover` and a `selected` fill, and some themes make them useless: fireproof's
// `hover` is its `canvas`, so a row under the pointer is not told apart; graphite's text colours
// (`dim`, `accent`) are under 4.5:1 on its own canvas. `readable(theme)` repairs only those: a
// hover that doesn't show is the middle of canvas and selected, and a text colour that is under
// 4.5:1 on any of the fills a row has is lifted toward the page's ink until it is not.
import type { Color } from "gpui-kit";

export type { Color };

/** An opaque `[r, g, b]` triple, channels 0 to 255. */
export type Rgb = [number, number, number];
/** `[r, g, b, a]`, channels 0 to 255 and alpha 0 to 1. */
export type Rgba = [number, number, number, number];

/** The least contrast text gets, and the least a hovered row shows against the canvas it lies on. */
export const TEXT_CONTRAST = 4.5;
export const HOVER_CONTRAST = 1.05;

/** The text colours a row draws with, which are held to `TEXT_CONTRAST`. */
export const INKS = ["foreground", "muted", "dim", "accent", "blocked"] as const;
export type InkName = (typeof INKS)[number];

/** Theme palette indexed by semantic token, with hex `Color` values for GPUI callers. */
export interface ReadableTheme {
  background: Color;
  surface: Color;
  canvas: Color;
  chrome: Color;
  popover: Color;
  raised: Color;
  hover: Color;
  selected: Color;
  border: Color;
  input: Color;
  foreground: Color;
  muted: Color;
  dim: Color;
  accent: Color;
  accent_foreground: Color;
  solid: Color;
  solid_foreground: Color;
  selection: Color;
  working: Color;
  blocked: Color;
  done: Color;
  idle: Color;
  unknown: Color;
  [token: string]: Color;
}

/** `#rgb`, `#rrggbb` or `#rrggbbaa` as [r, g, b, a], channels 0 to 255 and alpha 0 to 1. */
export function parse(hex: string): Rgba {
  let s = String(hex).trim().replace(/^#/, "");
  if (s.length === 3) s = [...s].map((c) => c + c).join("");
  const n = (i: number): number => Number.parseInt(s.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), s.length >= 8 ? n(6) / 255 : 1];
}

const rgbOf = (hex: string): Rgb => {
  const [r, g, b] = parse(hex);
  return [r, g, b];
};

/** `[r, g, b]` as `#rrggbb`. */
export const hexOf = (rgb: readonly [number, number, number]): Color =>
  `#${rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/**
 * The colour a fill shows laid over `under`: a translucent one is mixed with what is below.
 * @param fill
 * @param under an opaque colour
 */
export function over(fill: string, under: string): Rgb {
  const [r, g, b, a] = parse(fill);
  const [ur, ug, ub] = parse(under);
  return [r * a + ur * (1 - a), g * a + ug * (1 - a), b * a + ub * (1 - a)];
}

const channel = (c: number): number => {
  const x = c / 255;
  return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};

/** The relative luminance of an opaque [r, g, b]. */
const lum = ([r, g, b]: readonly [number, number, number] | Rgba): number =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** The contrast ratio of two opaque colours, 1 to 21. */
export function contrast(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): number {
  const la = lum(a);
  const lb = lum(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: Rgb, b: Rgb, k: number): Rgb => [
  a[0] * (1 - k) + b[0] * k,
  a[1] * (1 - k) + b[1] * k,
  a[2] * (1 - k) + b[2] * k,
];

/**
 * The fills a row's text sits on, as opaque colours: the panel's canvas and the reader's
 * background, each plain, under the pointer and selected.
 */
export function fills(t: Record<string, string>): Rgb[] {
  const out: Rgb[] = [];
  for (const base of [t.canvas, t.background]) {
    const under = hexOf(rgbOf(base ?? ""));
    out.push(rgbOf(under), over(t.hover ?? "", under), over(t.selected ?? "", under));
  }
  return out;
}

/** Whether `colour` is dark ink on light paper: the theme's text is darker than its canvas. */
const lightTheme = (t: Record<string, string>): boolean =>
  lum(parse(t.foreground ?? "")) < lum(parse(t.canvas ?? ""));

/** `t` with a hover that shows against the canvas and text that reads on every fill a row has. */
export function readable(t: Record<string, string>): ReadableTheme {
  const canvas = rgbOf(t.canvas ?? "");
  const hovered = over(t.hover ?? "", hexOf(canvas));
  const selected = over(t.selected ?? "", hexOf(canvas));
  const hover: Color =
    contrast(hovered, canvas) >= HOVER_CONTRAST
      ? ((t.hover ?? "") as Color)
      : hexOf(mix(canvas, selected, 0.5));
  const base: Record<string, string> = { ...t, hover };
  const on = fills(base);
  const pole: Rgb = lightTheme(t) ? [0, 0, 0] : [255, 255, 255];
  const lifted: Record<string, Color> = {};
  for (const name of INKS) {
    const raw = t[name];
    if (!raw) continue;
    const original = rgbOf(raw);
    let ink: Rgb = original;
    // Eighteen steps of 6% reach the pole's own contrast; stop at the first that reads everywhere.
    for (let step = 0; step < 18 && on.some((fill) => contrast(ink, fill) < TEXT_CONTRAST); step++)
      ink = mix(ink, pole, 0.06);
    lifted[name] = on.every((fill) => contrast(original, fill) >= TEXT_CONTRAST)
      ? (raw as Color)
      : hexOf(ink);
  }
  return { ...base, ...lifted } as ReadableTheme;
}

let last: string | null = null;
let kept: ReadableTheme | null = null;

/** `readable(t)`, kept while the theme's colours are the same: a draw asks for it every time. */
export function readableOf(t: Record<string, string>): ReadableTheme {
  const key = [t.canvas, t.background, t.hover, t.selected, ...INKS.map((name) => t[name])].join();
  if (key !== last || kept === null) {
    last = key;
    kept = readable(t);
  }
  return kept;
}
