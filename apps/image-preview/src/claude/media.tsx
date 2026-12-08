/**
 * A picture the person pasted into their prompt, and the pictures an MCP tool sent back with its
 * result: the row the engine draws stays exactly as it draws it, and the pictures go under it,
 * because the terminal's own renderer draws none of them.
 *
 * A pasted picture belongs to one row and no other, so it is bound to that row's own id: the uuid
 * the session appends the row under, which is what the row is later drawn as. Nothing is matched by
 * the prompt's words, which two prompts can share, and no submission is tracked, which a queued one
 * could race.
 *
 * Neither kind of payload has a file of its own, so nothing here reads the disk or makes a path out
 * of words: a picture is drawn from the base64 bytes the row or the result carries, and one the
 * terminal cannot draw (a GIF, a WebP, a payload past 2 MiB) leaves its row as it was. A path that
 * an output happens to mention in text is text, and is left to the engine.
 *
 * Work is bounded: one row's paste is a handful of blocks, only bytes that can be drawn are kept,
 * and only the last few rows are held. A result is searched to a fixed number of blocks and drawn to
 * a fixed number of pictures, and a JPEG is converted once and remembered for its row's redraws.
 */
import type { EngineInterface as Engine, On } from "claude-code";
import {
  MAX_DIMENSION_READ_BYTES,
  MAX_INLINE_BYTES,
  base64ByteLength,
  isJpeg,
  pngSize,
} from "../lib/images";
import { jpegToPng, remember } from "./local";
import type { Sheet } from "./sheet";
import { imageGallery } from "@agents/kit-image/terminal.ts";
import type { ImageItem } from "@agents/kit-image/contract.ts";
import { blank } from "@agents/kit-core/lines.ts";
import { notice } from "@agents/kit-notice/terminal.ts";
import { paintLines, stack } from "@agents/kit-core/paint/claude.tsx";

/** The room one picture is fitted in, as the mod's other previews are. */
type Layout = (viewport?: { columns: number; rows: number }) => {
  columns: number;
  rows: number;
};

/** The pictures one row draws at most, and the blocks of one result searched at most. */
const MAX_DRAWN = 4;
/** A result's text blocks can come before its pictures, so the search is wider than the drawing. */
const MAX_BLOCKS = 64;
/** The rows whose pasted pictures are held, and the conversions held for their redraws. */
const KEEP_ROWS = 4;
const KEEP_JPEGS = 8;

/** What a terminal that draws no pictures shows in one's place. */
const PASTED_ALT = "[image] pasted image";
const TOOL_ALT = "[image] tool output";

/** The two types the terminal draws. Anything else has no file here to open instead. */
const DRAWN_MIMES = new Set(["image/png", "image/jpeg"]);

/** An object field, for payloads that arrive as plain data of several shapes. */
const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/** The first of `keys` that holds a non-empty string. */
const asText = (value: Record<string, unknown> | null, ...keys: string[]) => {
  for (const key of keys) {
    const field = value?.[key];
    if (typeof field === "string" && field !== "") return field;
  }
  return undefined;
};

/** An image's base64 bytes and MIME type, in the shapes a row's block and an MCP block arrive in. */
function payloadOf(block: unknown): { data: string; mime: string } | null {
  const own = asRecord(block);
  const source = asRecord(own?.source);
  const resource = asRecord(own?.resource);
  const kind = asText(own, "type");
  if (kind !== "image" && kind !== "resource") return null;
  const mime = (
    asText(own, "mediaType", "mimeType", "media_type") ??
    asText(source, "media_type", "mimeType") ??
    asText(resource, "mimeType")
  )?.toLowerCase();
  const data = asText(own, "data", "base64") ?? asText(source, "data") ?? asText(resource, "blob");
  return mime && data && DRAWN_MIMES.has(mime) ? { data, mime } : null;
}

/** The blocks of one tool result: an MCP content list, or the result that holds it. */
const blocksOf = (output: unknown): unknown[] => {
  if (Array.isArray(output)) return output;
  const content = asRecord(output)?.content;
  return Array.isArray(content) ? content : [];
};

/** A payload as the gallery draws it, or null for bytes the terminal draws no picture from. */
function itemOf(
  key: string,
  alt: string,
  payload: { data: string; mime: string },
): ImageItem | null {
  // Inline bytes are capped by the gallery itself: a bigger payload is a broken picture there.
  if (payload.mime !== "image/png" || base64ByteLength(payload.data) > MAX_INLINE_BYTES)
    return null;
  const size = pngSize(payload.data);
  return size ? { key, source: { png: payload.data }, size, alt } : null;
}

/** One payload with the row's own address and words, as the gallery would draw it. */
type Picture = { key: string; alt: string; data: string; mime: string };

/** The PNG a JPEG payload converted to, kept with the payload it came from. */
type Converted = { data: string; png: Promise<string | null> };

/** One payload as the gallery draws it: a PNG as it stands, a JPEG converted, the rest left out. */
async function mediaPicture(
  $: Engine,
  converted: Map<string, Converted>,
  picture: Picture,
): Promise<ImageItem | null> {
  if (picture.mime === "image/png") return itemOf(picture.key, picture.alt, picture);
  // Only bytes a conversion takes are kept: the payload is refused before it is remembered.
  if (!isJpeg(picture.data) || base64ByteLength(picture.data) > MAX_DIMENSION_READ_BYTES)
    return null;
  const kept = converted.get(picture.key);
  let png: Promise<string | null>;
  if (kept && kept.data === picture.data) png = kept.png;
  else {
    png = jpegToPng($, picture.data);
    remember(converted, picture.key, { data: picture.data, png }, KEEP_JPEGS);
  }
  const bytes = await png;
  // Made afresh from the picture at hand, so a hit carries this row's own key and words.
  return bytes ? itemOf(picture.key, picture.alt, { data: bytes, mime: "image/png" }) : null;
}

/**
 * Registers the transcript's own pictures on `on`: the ones a person pastes, drawn under the row of
 * the prompt they came with, and the ones a tool result carries, drawn under its row.
 *
 * `layout` is the box one picture is fitted in, as the mod's other previews take it, so a picture
 * is as large as the viewport allows and several of them simply make the row taller.
 */
export function registerMedia(on: On, layout: Layout, sheet: Sheet) {
  /** The payloads of each row's paste, by that row's uuid, newest last. */
  const pasted = new Map<string, Picture[]>();
  /** The PNG each JPEG payload converted to, so a redraw converts it no more. */
  const converted = new Map<string, Converted>();

  // The row of a prompt, as the session keeps it: `content` carries the pasted picture's own bytes,
  // which nothing else reaches once the row is stored. Keep them under the row's own id and pass the
  // row on as it arrived: nothing here converts, so the prompt is stored as fast as without this.
  on("session.append", async ($, e, next) => {
    if (e.door !== "prompt" || e.agentId || e.message.type !== "user") return next(e);
    const blocks = Array.isArray(e.message.content) ? e.message.content : [];
    const pictures = blocks
      .flatMap((block) => {
        const payload = payloadOf(block);
        return payload ? [payload] : [];
      })
      .slice(0, MAX_DRAWN)
      // The row's own id and the block's place address its picture: no picture is another's.
      .map((payload, index): Picture => ({
        key: `paste:${e.uuid}:${index}`,
        alt: PASTED_ALT,
        ...payload,
      }));
    if (pictures.length === 0 || !(await $.session.surfaces()).includes("terminal")) return next(e);
    remember(pasted, e.uuid, pictures, KEEP_ROWS);
    return next(e);
  }).catch(($, e, next) => next(e));

  // The row itself: the engine's own drawing, with its pasted pictures under it. A picture the
  // terminal does not draw drops out here, and an empty lot leaves the row as the engine drew it.
  on("ui.render", { component: "UserMessage" }, async ($, e, next) => {
    if (e.surface !== "terminal") return next(e);
    const held = pasted.get(e.requestId);
    if (!held?.length) return next(e);
    const drawn = await Promise.all(held.map((picture) => mediaPicture($, converted, picture)));
    const pictures = drawn.flatMap((picture) => (picture ? [picture] : []));
    const native = await next(e);
    if (pictures.length === 0) return native;
    sheet.add(pictures);
    const els = $.ui.resolve(e);
    return stack(
      els,
      native,
      paintLines(els, [blank(), ...imageGallery({ images: pictures, ...layout(e.viewport) })]),
    );
  });

  // A tool result that carries pictures, as an MCP server's screenshot does: its own row, then the
  // pictures it sent. Only a result whose blocks carry image bytes reaches this, so the Read and
  // SendUserFile previews draw their own rows alone.
  on("ui.render", { component: "ToolResult" }, async ($, e, next) => {
    if (e.surface !== "terminal" || e.props.isErrored) return next(e);
    const payloads = blocksOf(e.props.output)
      .slice(0, MAX_BLOCKS)
      .flatMap((block) => {
        const payload = payloadOf(block);
        return payload ? [payload] : [];
      })
      .map((payload, index): Picture => ({
        ...payload,
        key: `${e.props.tool_use_id}:${index}`,
        alt: TOOL_ALT,
      }));
    if (payloads.length === 0) return next(e);
    const native = await next(e);
    const shown = payloads.slice(0, MAX_DRAWN);
    const pictures = (
      await Promise.all(shown.map((picture) => mediaPicture($, converted, picture)))
    ).flatMap((picture) => (picture ? [picture] : []));
    if (pictures.length === 0) return native;
    sheet.add(pictures);
    const els = $.ui.resolve(e);
    const box = layout(e.viewport);
    const lines = [blank(), ...imageGallery({ images: pictures, ...box })];
    const rest = payloads.length - shown.length;
    if (rest > 0)
      lines.push(...notice({ text: `+${rest} more`, width: box.columns, status: "dim" }));
    return stack(els, native, paintLines(els, lines));
  });
}
