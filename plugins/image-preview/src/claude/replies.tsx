/**
 * A reply's pictures, as one row in the transcript. An assistant answer that links local images
 * gets a placed row under it: the first few links drawn as a gallery, and, while links are left, a
 * dim `Show N more` row that adds the next few where they stand when it is clicked.
 *
 * The row is the transcript's, so nothing here opens a pane or takes a keyboard: a click on the row
 * is the whole control, as a click on one of answer's cards is. A row holds only its links, which
 * cost nothing to keep, and reads a picture when it is drawn; a file the terminal cannot draw costs
 * no bytes at all, and is drawn as its name and its `Open original` link from the reply's own path.
 */
import type { On } from "claude-code";
import { imageFormat, localAbsolute, safeLocalPath, type ImageFormat } from "../lib/images";
import { opening, pressable } from "./open";
import type { Sheet } from "./sheet";
import { loadLocal, type PreviewCache } from "./local";
import { imageLinks } from "../lib/links";
import { imageGallery } from "@agents/kit-image/terminal.ts";
import type { ImageItem } from "@agents/kit-image/contract.ts";
import { blank, line, span, type Line } from "@agents/kit-core/lines.ts";
import { paintLines } from "@agents/kit-core/paint/claude.tsx";

/** The links a reply's row draws before it asks. */
const FIRST = 2;
/** The links a click adds. */
const NEXT = 3;
/**
 * The links one reply's row lists. Only the shown ones are ever read, so this is the length of the
 * row rather than work on the way in: a reply of more pictures than this leaves the rest to its
 * own Markdown links, and eight presses of `Show N more` reach all of these.
 */
const MAX_LINKS = 24;
/** How much of the viewport's height each picture of a pair or more takes, so they fit together. */
const SHARE = 0.4;
/** The control the row ends with while links are left. */
const MORE = "reply-more";
/** The mod's own name, as a placed row carries it. */
const PLUGIN = "image-preview";

/** A link of the reply, made absolute. Only its path is held: a picture is read to draw it. */
type Link = { path: string; format: ImageFormat };
/** A reply's row: its links, and how many of them it shows. */
type Reply = { links: Link[]; shown: number };

/** What `imageGallery` needs of an image, for a picture, a link that would not load, or either. */
type Els = Parameters<typeof paintLines>[0];

/**
 * Registers the reply rows on `on`: the links of a completed answer, the gallery each row draws,
 * and the click that adds the next few.
 *
 * `cache` is the mod's own preview cache, so a row drawn again costs no more than the pictures it
 * shows have changed; `layout` is the box one picture is fitted in, so each stays as readable as
 * the viewport allows and a row of several is simply taller: the scrollback is where the rest goes.
 */
export function registerReplies(
  on: On,
  cache: PreviewCache,
  layout: (viewport?: { columns: number; rows: number }) => { columns: number; rows: number },
  sheet: Sheet,
) {
  const replies = new Map<string, Reply>();
  on("turn.complete", async ($, e, next) => {
    if (e.agentId || e.reason !== "answer" || !e.answer.includes("](")) return next(e);
    if (!(await $.session.surfaces()).includes("terminal")) return next(e);
    const cwd = await $.session.cwd();
    const links: Link[] = [];
    const seen = new Set<string>();
    for (const path of imageLinks(e.answer)) {
      if (links.length >= MAX_LINKS) break;
      const format = imageFormat(path);
      const at = localAbsolute(cwd, path);
      if (format && safeLocalPath(at) && !seen.has(at)) {
        seen.add(at);
        links.push({ path: at, format });
      }
    }
    // No picture is read here: the row reads what it draws, and a reply of links is worth a row
    // even where the first of them turns out to be gone.
    if (links.length === 0) return next(e);
    const id = `reply-${e.turnId}`;
    replies.set(id, { links, shown: Math.min(FIRST, links.length) });
    const placed = await $.ui.place({ id });
    // The host takes at most 500 rows per mod: a reply past that keeps no state, and, above all,
    // does not take an older row's pictures away.
    if (!placed.isPlaced) replies.delete(id);
    return next(e);
  }).catch(($, e, next) => next(e));

  on("ui.render", { component: "Placed" }, async ($, e, next) => {
    if (e.surface !== "terminal" || e.props.plugin !== PLUGIN) return next(e);
    const reply = replies.get(e.props.id);
    if (!reply) return next(e);
    const shown = reply.links.slice(0, reply.shown);
    const pictures = await Promise.all(shown.map((link) => loadLocal($, link, cache)));
    const images: ImageItem[] = pictures.flatMap((image) => (image ? [image] : []));
    const left = Math.max(0, reply.links.length - reply.shown);
    if (images.length === 0 && left === 0) return next(e);
    sheet.add(images);
    const els: Els = $.ui.resolve(e);
    const box = layout(e.viewport);
    // One picture has the row's whole box; a pair, or more, gives each this share of the viewport
    // it is drawn in, so the two read together instead of one filling the screen.
    const rows =
      images.length > 1
        ? Math.max(1, Math.min(box.rows, Math.round((e.viewport?.rows ?? 48) * SHARE)))
        : box.rows;
    const lines: Line[] = images.length
      ? imageGallery({ images: pressable(images), columns: box.columns, rows })
      : [];
    if (left > 0) lines.push(blank(), line([span(`Show ${left} more`, { role: "dim" })], MORE));
    return paintLines(els, lines, {
      width: box.columns,
      press: (hit) => {
        if (hit !== MORE) return opening($, images)(hit);
        reply.shown = Math.min(reply.links.length, reply.shown + NEXT);
        $.ui.invalidate("ui.render");
      },
    });
  });
}
