/**
 * `/images`: a pane with one card for each picture of the session, the oldest first. A card is a
 * picture as one Button (the engine's own focus and hover mark, a left bar): Tab and the arrows
 * move between cards, and a press seats that picture full in the pane, with Open original (which
 * goes through `openOriginal`); Escape returns to the sheet, and the next one closes the pane. The
 * body scrolls with the engine's own count row; an empty session says so in the notice kit's words.
 */
import type { EngineInterface as Engine, On } from "claude-code";
import { imageGallery } from "@agents/kit-image/terminal.ts";
import type { ImageItem } from "@agents/kit-image/contract.ts";
import { captionFrameParts, captionParts } from "@agents/kit-frame/terminal.ts";
import { closeOf } from "@agents/kit-frame/contract.ts";
import { emptyState } from "@agents/kit-notice/terminal.ts";
import { blank, line, span, spansWidth, type Line } from "@agents/kit-core/lines.ts";
import { chordKey } from "@agents/kit-core/chords.ts";
import { can, ctxOf } from "@agents/kit-core/surfaces.ts";
import { paneOptions } from "@agents/kit-core/paint/host.tsx";
import { paintLines, scrollPane } from "@agents/kit-core/paint/claude.tsx";
import { buttonRow } from "@agents/kit-buttons/terminal.ts";
import { opening } from "./open";
import { ORIGINAL_LABEL } from "../lib/images";
import { createShots, shotOf, type Shot } from "../lib/sheet";

const PANE = "images";
const WANTED_COLUMNS = 80;
const EMPTY = "No pictures yet. The ones Claude reads or sends this session are listed here.";

/** The session's pictures, as many as the bound keeps. */
export type Sheet = {
  /** Keeps what is needed to draw these pictures again. */
  add(pictures: readonly Shot[]): void;
  /** Leaves a picture out for good, by its key: one with more newer ones after it than are kept. */
  skip(key: string): void;
  all(): readonly Shot[];
};

export function createSheet(): Sheet {
  const shots = createShots();
  return {
    add(pictures) {
      for (const p of pictures) if (p.source || p.path) shots.add(shotOf(p));
    },
    skip: shots.skip,
    all: shots.all,
  };
}

/** The hit of the card at `index`: the one `pressable` gives that picture. */
export const cardHit = (index: number) => `open:${index}`;

/** The hit of the seated picture's Open original, and of the picture itself. */
export const ORIGINAL_HIT = "original";

/** The picture a card's hit names, if the sheet still holds one there. */
export const seatOf = (hit: string, shots: readonly Shot[]): string | undefined => {
  const at = Number(/^open:(\d+)$/.exec(hit)?.[1] ?? NaN);
  return shots[at]?.key;
};

/**
 * What a press does. On the sheet a card seats its picture (`seat`); on the seated picture, Open
 * original opens that one picture's original, by `openOriginal`'s own check.
 */
export function pressCard(
  $: Engine,
  shots: readonly Shot[],
  seated: string | undefined,
  seat: (key: string) => void,
) {
  return (hit: string): void => {
    const shot = seated === undefined ? undefined : shots.find((s) => s.key === seated);
    if (shot) {
      if (hit === ORIGINAL_HIT) opening($, [shot])("open:0");
      return;
    }
    const key = seatOf(hit, shots);
    if (key !== undefined) seat(key);
  };
}

/** The seated picture: as large as the pane allows, one Button, then the actions and the path. */
export function seatedBody(shot: Shot, columns: number, rows: number): Line[] {
  const item: ImageItem = {
    key: shot.key,
    size: shot.size,
    alt: shot.alt,
    ...(shot.source ? { source: shot.source } : {}),
    ...(shot.source && shot.path ? { press: ORIGINAL_HIT } : {}),
  };
  return [
    ...imageGallery({ images: [item], columns, rows }),
    ...(shot.path
      ? [
          blank(),
          ...buttonRow(
            [
              {
                hotkey: "",
                label: ORIGINAL_LABEL,
                hit: ORIGINAL_HIT,
                isLit: true,
                essential: true,
              },
            ],
            columns,
          ),
          line([span(shot.path, { role: "dim" })]),
        ]
      : []),
  ];
}

/** One card's lines: its picture as a Button above its original's link. */
function card(shot: Shot, index: number, columns: number, rows: number): Line[] {
  const item: ImageItem = {
    ...shot,
    linkLabel: ORIGINAL_LABEL,
    ...(shot.source ? { press: cardHit(index) } : {}),
  };
  return imageGallery({ images: [item], columns, rows });
}

/** The pane's rows: the cards under each other, parted by a blank row. */
export function sheetBody(shots: readonly Shot[], columns: number, rows: number): Line[] {
  if (shots.length === 0) return emptyState({ text: EMPTY, width: columns });
  return shots.flatMap((s, i) => [
    ...(i ? [blank()] : []),
    line([span(`${i + 1} of ${shots.length}`, { role: "dim" })]),
    ...card(s, i, columns, rows),
  ]);
}

/**
 * The picture seated full, by its key (`keepShots` keeps one shot a key, so it names one picture
 * wherever the list has shifted to); undefined on the sheet itself.
 */
let seated: string | undefined;
/** Counts the closes that went through, so a pending reopen after Escape knows it is stale. */
let closes = 0;

function seat($: Engine, at: string | undefined) {
  seated = at;
  void $.ui.invalidate("ui.render");
}

const openArgs = () =>
  paneOptions({
    id: PANE,
    title: "Images",
    focus: true as const,
    closeOnEscape: true as const,
    rows: 40,
    columns: WANTED_COLUMNS,
  });

/** What `/images` and its chord do: open the sheet's pane. */
async function openSheet($: Engine) {
  if (!(await $.session.surfaces()).includes("terminal"))
    return { text: "The picture sheet draws in the terminal only." };
  seated = undefined;
  const opened = await $.ui.open(openArgs());
  if (!opened.isPlaced) $.ui.toast(`The images pane can't show yet: ${opened.reason}`);
  return { text: "Opened the images pane." };
}

export function registerSheet(on: On, sheet: Sheet) {
  on("session.start", async ($, e, next) => {
    const started = await next(e);
    await $.command
      .register({ name: "images", description: "Show the pictures of this session" })
      .catch((error) =>
        $.ui.log(`image-preview: /images not registered: ${String(error)}`, { to: "debug" }),
      );
    return started;
  });

  on("command.run", { command: "images" }, ($) => openSheet($)).catch((_$, _e, next) => ({
    text: `images: ${String(next.error)}`,
  }));

  // No `component` filter: a filter keeps the chord from arriving at the prompt. The `key`
  // matcher keeps every other key from waiting on this hook.
  on("ui.key", { key: chordKey("images") }, async ($) => {
    await openSheet($);
    return {};
  }).catch((_$, e, next) => next(e));

  // Escape leaves a seated picture for the sheet and closes the sheet: the close is refused once,
  // and the pane takes the keyboard back after the engine has moved it to the prompt.
  on("ui.close", { id: PANE }, async ($, e, next) => {
    if (e.origin.kind !== "unload" && seated !== undefined) {
      seat($, undefined);
      const asked = ++closes;
      // Not after a close that went through since: the person closed the pane.
      $.clock.after(50, () => {
        if (asked === closes) void $.ui.open(openArgs()).catch(() => undefined);
      });
      return { value: undefined };
    }
    seated = undefined;
    closes++;
    return next(e);
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e, next) => {
    if (e.surface !== "terminal") return next(e);
    const els = $.ui.resolve(e);
    const shots = sheet.all();
    const at = seated === undefined ? -1 : shots.findIndex((s) => s.key === seated);
    const shot = shots[at];
    // A picture the bound dropped is gone: the sheet shows.
    if (seated !== undefined && !shot) seated = undefined;
    // A docked pane keeps a cell from the engine's divider; an inline one has its box's.
    const pad = e.props.placement === "inline" ? 0 : 1;
    const width = Math.max(20, e.props.bodyColumns - pad);
    const inner = Math.max(10, width - 4);
    const rows = Math.max(4, Math.min(12, Math.floor(e.props.scroll.bodyRows / 3)));
    const parts = captionFrameParts({
      title: "Images",
      caption: (room: number) => {
        const title = span("Images", { role: "accent", bold: true });
        const count = shot
          ? `${at + 1} of ${shots.length}`
          : shots.length
            ? `${shots.length} ${shots.length === 1 ? "picture" : "pictures"}`
            : "";
        const both = captionParts([[title], count ? [span(count, { role: "dim" })] : []]);
        return spansWidth(both) <= room ? both : [title];
      },
      close: {},
      width,
      body: shot
        ? seatedBody(shot, inner, Math.max(6, e.props.scroll.bodyRows - 6))
        : sheetBody(shots, inner, rows),
      footer: shot
        ? line([span("Escape returns to the sheet", { role: "dim" })])
        : shots.length
          ? line([span("Enter shows the picture", { role: "dim" })])
          : blank(),
      notice: blank(),
    });
    const press = pressCard($, shots, seated, (key) => seat($, key));
    const paint = {
      width,
      indent: pad,
      // Enter works at once: on the first card, or on the seated picture.
      autoFocus: shot
        ? shot.path
          ? ORIGINAL_HIT
          : undefined
        : shots.length
          ? cardHit(0)
          : undefined,
      press: (hit: string) => {
        if (closeOf(hit)) {
          // Close closes: only Escape steps back from a seated picture.
          seated = undefined;
          void $.ui.close({ id: PANE });
        } else press(hit);
      },
    };
    // Claude's terminal always scrolls the body; the guard keeps the drawing honest elsewhere.
    return can(ctxOf("claude-terminal"), "scrollBody")
      ? scrollPane(els, parts, paint)
      : paintLines(els, [...parts.head, ...parts.body, ...parts.foot], paint);
  });
}
