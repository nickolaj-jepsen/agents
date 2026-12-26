// How many lines a text takes in a width, worked out without measuring it: a virtual list's rows
// have a size before they are drawn. The estimate is from the width of each character in the UI
// font and wraps by whole words, as the text view does. It may err only towards cutting early: a
// row with a gap under its text is a small fault, an overlap is not. So the widths are the font's
// own advances without kerning (kerning only narrows), 1% wider, and a character the table
// lacks counts as a whole em.

export interface TextLayout {
  text: string;
  lines: number;
}

interface WrapLine {
  from: number;
  to: number;
  w: number;
}

/**
 * Advance widths in thousandths of an em for `Geist`, the UI font (`ui_font` of Herdr's settings),
 * measured once from the font files of nixpkgs' `geist-font` 1.9.2 (`Geist-Regular.otf`,
 * `Geist-SemiBold.otf`; `hmtx` advance over `head.unitsPerEm`, 1000) with fontTools. ASCII from the
 * space (32) to `~` (126) first.
 */
const REGULAR: readonly number[] = [
  250, 213, 346, 478, 629, 802, 620, 178, 274, 274, 430, 558, 201, 419, 201, 480, 663, 384, 619,
  613, 615, 626, 593, 524, 604, 593, 297, 297, 544, 540, 544, 559, 906, 668, 680, 703, 694, 603,
  590, 700, 713, 270, 597, 640, 580, 877, 743, 739, 650, 733, 672, 640, 552, 689, 667, 945, 606,
  576, 544, 347, 455, 347, 426, 557, 248, 551, 595, 546, 595, 561, 395, 594, 581, 244, 260, 590,
  267, 877, 581, 573, 595, 595, 379, 520, 392, 575, 536, 819, 585, 537, 537, 389, 264, 389, 523,
];
const SEMIBOLD: readonly number[] = [
  236, 243, 376, 552, 656, 818, 677, 195, 306, 306, 424, 566, 225, 418, 225, 508, 683, 427, 642,
  637, 643, 656, 615, 538, 644, 618, 306, 306, 548, 548, 548, 581, 944, 709, 695, 724, 708, 615,
  600, 726, 719, 290, 617, 672, 586, 902, 748, 763, 664, 757, 689, 668, 584, 699, 709, 991, 660,
  613, 577, 375, 485, 375, 450, 560, 268, 580, 621, 580, 621, 591, 429, 620, 601, 269, 308, 628,
  297, 892, 601, 603, 621, 621, 409, 553, 427, 597, 584, 839, 628, 570, 567, 401, 284, 401, 523,
];
/** Beyond ASCII, [regular, semibold]: the Latin and the punctuation that Danish and English notes use. */
const MORE: Readonly<Record<string, readonly [number, number]>> = {
  å: [551, 580],
  ä: [551, 580],
  ö: [573, 603],
  ø: [573, 603],
  æ: [919, 945],
  é: [561, 591],
  è: [561, 591],
  ê: [561, 591],
  ë: [561, 591],
  ü: [575, 597],
  ù: [575, 597],
  ú: [575, 597],
  û: [575, 597],
  ï: [244, 269],
  î: [244, 269],
  í: [244, 269],
  ì: [244, 269],
  ô: [573, 603],
  ó: [573, 603],
  ò: [573, 603],
  õ: [573, 603],
  ñ: [581, 601],
  ç: [546, 580],
  Å: [669, 713],
  Ä: [668, 709],
  Ö: [739, 763],
  Ø: [739, 763],
  Æ: [972, 1019],
  É: [603, 615],
  "–": [591, 594],
  "—": [907, 910],
  "…": [571, 654],
  "’": [203, 232],
  "‘": [203, 232],
  "“": [368, 431],
  "”": [368, 431],
  "•": [312, 345],
  "→": [800, 796],
  "·": [201, 225],
  "×": [502, 528],
};

/** The estimate is this much wider than the font's advances. */
const SLACK = 1.01;
const ELLIPSIS = "…";

/** What `char` takes in px at `size`; `bold` for the semibold titles. */
function advance(char: string, size: number, bold: boolean): number {
  const code = char.charCodeAt(0);
  const thousandths =
    code >= 32 && code <= 126
      ? ((bold ? SEMIBOLD : REGULAR)[code - 32] ?? 1000)
      : (MORE[char]?.[bold ? 1 : 0] ?? 1000);
  return (thousandths * size * SLACK) / 1000;
}

const widthOf = (text: string, size: number, bold: boolean): number => {
  let sum = 0;
  for (const char of text) sum += advance(char, size, bold);
  return sum;
};

/**
 * The lines `text` takes in `width` px: where each starts and ends in it. Words stay whole and go
 * on the next line when they don't fit; a word longer than a line is broken where the line is full.
 */
function wrap(text: string, width: number, size: number, bold: boolean): WrapLine[] {
  const room = Math.max(width, 4 * size);
  const space = advance(" ", size, bold);
  const lines: WrapLine[] = [];
  let line: WrapLine | null = null;
  for (const word of text.matchAll(/\S+/g)) {
    const match = word[0];
    const from = word.index ?? 0;
    const to = from + match.length;
    const w = widthOf(match, size, bold);
    if (line && line.w + space + w <= room) {
      line.to = to;
      line.w += space + w;
      continue;
    }
    if (line) lines.push(line);
    line = { from, to, w };
    if (w <= room) continue;
    // Unbroken and longer than a line, such as a path: it fills lines to their ends.
    line = { from, to: from, w: 0 };
    let at = from;
    for (const char of match) {
      const c = advance(char, size, bold);
      if (line.w + c > room && line.to > line.from) {
        lines.push(line);
        line = { from: at, to: at, w: 0 };
      }
      at += char.length;
      line.to = at;
      line.w += c;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const KEPT = new Map<string, TextLayout>();
const KEEP = 4000;

/**
 * `text` as it is drawn in `width` px at `size`: cut with an ellipsis where `max` lines end, or
 * whole when it fits, and the lines it takes (one at least, `max` at most). `bold` for the
 * semibold weight. Kept per text and width, so a redraw costs a lookup; a text that fits on one
 * line costs one pass over it.
 */
export function layoutOf(
  text: string,
  width: number,
  size: number,
  max: number,
  bold = false,
): TextLayout {
  const key = `${size}|${max}|${bold ? 1 : 0}|${width}|${text}`;
  const kept = KEPT.get(key);
  if (kept) return kept;
  const layout = work(text, width, size, max, bold);
  // Bounded: a resize makes a new width for every row.
  if (KEPT.size >= KEEP) KEPT.clear();
  KEPT.set(key, layout);
  return layout;
}

function work(text: string, width: number, size: number, max: number, bold: boolean): TextLayout {
  const room = Math.max(width, 4 * size);
  // Words joined by single spaces are never wider than the text, so this is one line.
  if (widthOf(text, size, bold) <= room) return { text, lines: 1 };
  const lines = wrap(text, width, size, bold);
  if (lines.length <= max) return { text, lines: Math.max(1, lines.length) };
  const last = lines[max - 1];
  if (!last) return { text, lines: Math.max(1, lines.length) };
  let cut = text.slice(0, last.to);
  const more = advance(ELLIPSIS, size, bold);
  // The last line gives up its last word, or its last character, until the ellipsis fits.
  while (cut.length > last.from && widthOf(cut.slice(last.from), size, bold) + more > room) {
    const kept = cut.replace(/\s*\S+$/, "");
    cut = kept.length > last.from ? kept : cut.slice(0, -1);
  }
  return { text: `${cut.trimEnd()}${ELLIPSIS}`, lines: max };
}

/** The lines `text` takes in `width` pixels at `size` px: one at least, `max` at most. */
export const linesOf = (
  text: string,
  width: number,
  size: number,
  max: number,
  bold = false,
): number => Math.min(max, layoutOf(text, width, size, max, bold).lines);

/** `text` cut with an ellipsis where `max` lines end, or whole when it fits. */
export const cutOf = (
  text: string,
  width: number,
  size: number,
  max: number,
  bold = false,
): string => layoutOf(text, width, size, max, bold).text;
