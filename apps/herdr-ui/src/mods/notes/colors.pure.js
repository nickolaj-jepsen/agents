// The theme as the Notes tab draws with it. Pure, so a spec can compute what a row's text sits on.
//
// Herdr's theme names a `hover` and a `selected` fill, and some themes make them useless: fireproof's
// `hover` is its `canvas`, so a row under the pointer is not told apart; graphite's text colours
// (`dim`, `accent`) are under 4.5:1 on its own canvas. `readable(theme)` repairs only those: a
// hover that doesn't show is the middle of canvas and selected, and a text colour that is under
// 4.5:1 on any of the fills a row has is lifted toward the page's ink until it is not.

/** The least contrast text gets, and the least a hovered row shows against the canvas it lies on. */
export const TEXT_CONTRAST = 4.5;
export const HOVER_CONTRAST = 1.05;

/** The text colours a row draws with, which are held to `TEXT_CONTRAST`. */
export const INKS = ["foreground", "muted", "dim", "accent", "blocked"];

/**
 * `#rgb`, `#rrggbb` or `#rrggbbaa` as [r, g, b, a], channels 0 to 255 and alpha 0 to 1.
 * @param {string} hex
 * @returns {[number, number, number, number]}
 */
export function parse(hex) {
  let s = String(hex).trim().replace(/^#/, "");
  if (s.length === 3) s = [...s].map((c) => c + c).join("");
  const n = (i) => Number.parseInt(s.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), s.length >= 8 ? n(6) / 255 : 1];
}

/** `[r, g, b]` as `#rrggbb`. */
export const hexOf = (rgb) =>
  `#${rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/**
 * The colour a fill shows laid over `under`: a translucent one is mixed with what is below.
 * @param {string} fill
 * @param {string} under an opaque colour
 * @returns {[number, number, number]}
 */
export function over(fill, under) {
  const [r, g, b, a] = parse(fill);
  const [ur, ug, ub] = parse(under);
  return [r * a + ur * (1 - a), g * a + ug * (1 - a), b * a + ub * (1 - a)];
}

const channel = (c) => {
  const x = c / 255;
  return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
/** The relative luminance of an opaque [r, g, b]. */
const lum = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** The contrast ratio of two opaque colours, 1 to 21. */
export function contrast(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a, b, k) => a.map((c, i) => c * (1 - k) + b[i] * k);

/**
 * The fills a row's text sits on, as opaque colours: the panel's canvas and the reader's
 * background, each plain, under the pointer and selected.
 * @param {Record<string, string>} t
 */
export function fills(t) {
  const out = [];
  for (const base of [t.canvas, t.background]) {
    const under = hexOf(parse(base).slice(0, 3));
    out.push(parse(under).slice(0, 3), over(t.hover, under), over(t.selected, under));
  }
  return out;
}

/** Whether `colour` is dark ink on light paper: the theme's text is darker than its canvas. */
const lightTheme = (t) => lum(parse(t.foreground)) < lum(parse(t.canvas));

/**
 * `t` with a hover that shows against the canvas and text that reads on every fill a row has.
 * @param {Record<string, string>} t
 * @returns {Record<string, string>}
 */
export function readable(t) {
  const canvas = parse(t.canvas).slice(0, 3);
  const hovered = over(t.hover, hexOf(canvas));
  const selected = over(t.selected, hexOf(canvas));
  const hover =
    contrast(hovered, canvas) >= HOVER_CONTRAST ? t.hover : hexOf(mix(canvas, selected, 0.5));
  const base = { ...t, hover };
  const on = fills(base);
  const pole = lightTheme(t) ? [0, 0, 0] : [255, 255, 255];
  const lifted = {};
  for (const name of INKS) {
    if (!t[name]) continue;
    let ink = parse(t[name]).slice(0, 3);
    // Eighteen steps of 6% reach the pole's own contrast; stop at the first that reads everywhere.
    for (let step = 0; step < 18 && on.some((fill) => contrast(ink, fill) < TEXT_CONTRAST); step++)
      ink = mix(ink, pole, 0.06);
    lifted[name] = on.every((fill) => contrast(parse(t[name]).slice(0, 3), fill) >= TEXT_CONTRAST)
      ? t[name]
      : hexOf(ink);
  }
  return { ...base, ...lifted };
}

let last = null;
let kept = null;
/**
 * `readable(t)`, kept while the theme's colours are the same: a draw asks for it every time. */
export function readableOf(t) {
  const key = [t.canvas, t.background, t.hover, t.selected, ...INKS.map((name) => t[name])].join();
  if (key !== last) {
    last = key;
    kept = readable(t);
  }
  return kept;
}
