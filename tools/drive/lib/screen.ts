/**
 * A snapshot is the styled text of the plugin's own surface: the grid cropped to a
 * region, volatile values masked, then written as rows of text, a grid of style ids
 * and a legend. Text and styles diff as plain lines, so a review reads like any diff.
 */
import { realHome } from "./fonts.ts";
import type { Cell, Grid } from "./term.ts";
import { gridLines, rowText, type Mask, type Rect } from "@agents/testkit/screen.ts";

export {
  findText,
  gridLines,
  matches,
  region,
  rowText,
  type Mask,
  type Pattern,
  type Rect,
  type Region,
  type Row,
} from "@agents/testkit/screen.ts";

export const crop = (grid: Grid, r: Rect): Grid =>
  grid.slice(r.y, r.y + r.h).map((row) => row.slice(r.x, r.x + r.w));

// ---- masks

/** `text` padded to `len` cells; a placeholder that does not fit becomes bullets, so columns never move. */
const fit = (text: string, len: number) =>
  text.length > len ? "•".repeat(len) : text.padEnd(len, " ");

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A path as a surface may show it: whole, and from `~` when it is under the home folder, as pi's
 * footer shows a run folder whose `$TMPDIR` is there.
 */
const spellings = (path: string) => {
  const home = realHome;
  return path.startsWith(`${home}/`) ? [path, `~${path.slice(home.length)}`] : [path];
};

/** What every plugin's surface can carry that changes between runs. */
export function builtinMasks(paths: string[] = []): Mask[] {
  return [
    ...paths
      .flatMap(spellings)
      .map((p) => ({ pattern: new RegExp(`${escapeRe(p)}[^\\s│]*`, "g"), with: "<tmp>" })),
    { pattern: /\/(?:tmp|var\/folders|run\/user)\/[^\s│]+/g, with: "<tmp>" },
    // pi's footer: the branch follows the folder, so it would stand where the path's length put it.
    { pattern: /<tmp> +(\([^\s()]+\))(?=\s*$)/g, with: "<tmp> $1" },
    // Claude's banner, also where a box cuts it short: the version, the signed-in account's model,
    // effort and plan, and the folder, which it shortens (`~/…/state/agents`).
    { pattern: /(?<=▐▛███▛█ {3})Claude Code[^│]*[^\s│]/g, with: "Claude Code <ver>" },
    { pattern: /(?<=▝▜██████▀ {2})[^│]*[^\s│]/g, with: "<model>" },
    { pattern: /(?<=▝▝ {3}▝▝ {3})[^│]*[^\s│]/g, with: "<tmp>" },
    { pattern: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, with: "<uuid>" },
    { pattern: /\bv?\d+\.\d+\.\d+(?:-[\w.]+)?\b/g, with: "<ver>" },
    { pattern: /\$\d+(?:\.\d+)?/g, with: "$<cost>" },
    { pattern: /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?/g, with: "<date>" },
    // A twelve-hour clock with its half of the day, as Claude's transcript stamps a reply
    // (`08:47 AM`): masked whole, so a snapshot taken in the evening holds in the morning.
    { pattern: /\b\d{1,2}:\d{2}(?::\d{2})? ?[AaPp][Mm]\b/g, with: "<time>" },
    { pattern: /\b\d{1,2}:\d{2}(?::\d{2})?\b/g, with: "<time>" },
    { pattern: /\b\d+h \d+m\b|\b\d+m \d+s\b|\b\d+(?:\.\d+)?(?:ms|s)\b/g, with: "<elapsed>" },
    // pi's context meter estimates the prompt's tokens, and the prompt names the paths of pi's
    // docs: a different install (a store path, a checkout's node_modules) moves the figure.
    { pattern: /\d+(?:\.\d+)?%(?=\/\d+k\b)/g },
  ];
}

const BLANK: Cell = {
  char: " ",
  fg: "default",
  bg: "default",
  bold: false,
  dim: false,
  italic: false,
  inverse: false,
  strike: false,
  invisible: false,
  blink: false,
  underline_style: "none",
};

/**
 * Masks `grid` in place of its text. Each match keeps the cells it covered: the placeholder's keep
 * their styles, and those past it are blank.
 */
export function applyMasks(grid: Grid, masks: Mask[]): Grid {
  const out = grid.map((row) => row.map((c) => ({ ...c })));
  for (const row of out) {
    for (const mask of masks) {
      const { text, at } = rowText(row);
      const re = new RegExp(
        mask.pattern.source,
        mask.pattern.flags.includes("g") ? mask.pattern.flags : mask.pattern.flags + "g",
      );
      for (const m of text.matchAll(re)) {
        if (m[0] === "") continue;
        const start = m.index ?? 0;
        const covered = row.filter(
          (c, i) => c.char !== "" && (at[i] ?? -1) >= start && (at[i] ?? -1) < start + m[0].length,
        );
        const fill =
          mask.with === undefined
            ? "•".repeat(covered.length)
            : fit(
                mask.with.replace(/\$(\d)/g, (_, n: string) => m[Number(n)] ?? ""),
                covered.length,
              );
        const filled = fill.trimEnd().length;
        covered.forEach((c, i) => {
          // Past the placeholder a cell is blank, or a style run keeps the masked text's length
          // (a run folder under a longer $TMPDIR).
          if (i >= filled) Object.assign(c, BLANK);
          else c.char = fill[i] ?? " ";
        });
      }
    }
  }
  return out;
}

// ---- serialization

const IDS = "123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

const color = (c: Cell["fg"]) => (typeof c === "number" ? `p${c}` : c);

function styleKey(c: Cell): string {
  const parts: string[] = [];
  if (c.fg !== "default") parts.push(`fg=${color(c.fg)}`);
  if (c.bg !== "default") parts.push(`bg=${color(c.bg)}`);
  for (const flag of ["bold", "dim", "italic", "inverse", "strike", "blink", "invisible"] as const)
    if (c[flag]) parts.push(flag);
  if (c.underline_style !== "none") parts.push(`underline=${c.underline_style}`);
  return parts.join(" ");
}

/** Text rows, then each row's runs of style ids (`.` is the default style), then what each id means. */
export function serialize(title: string, grid: Grid): string {
  const text = gridLines(grid);
  const legend = new Map<string, string>();
  const styleRows = grid.map((row) => {
    const ids = row.map((c) => {
      const key = styleKey(c);
      if (key === "") return ".";
      let id = legend.get(key);
      if (id === undefined) {
        id = IDS[legend.size] ?? "*";
        legend.set(key, id);
      }
      return id;
    });
    while (ids[ids.length - 1] === ".") ids.pop();
    const runs: string[] = [];
    for (let i = 0; i < ids.length;) {
      let j = i;
      while (ids[j] === ids[i]) j++;
      runs.push(j - i > 1 ? `${ids[i]}x${j - i}` : (ids[i] as string));
      i = j;
    }
    return runs.length ? runs.join(" ") : "-";
  });
  const h = grid.length;
  const w = grid[0]?.length ?? 0;
  return [
    `# ${title} (${w}x${h})`,
    ...text,
    "--- styles",
    ...styleRows,
    "--- legend",
    ...[...legend].map(([key, id]) => `${id} ${key}`),
    "",
  ].join("\n");
}
