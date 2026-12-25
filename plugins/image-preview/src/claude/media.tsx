/**
 * The pictures an MCP tool sent back with its result: the row the engine draws stays exactly as it
 * draws it, and the pictures go under it.
 *
 * The payload has no file of its own, so nothing here reads the disk or makes a path out of words: a
 * picture is drawn from the base64 bytes the result carries, and one the terminal cannot draw (a
 * GIF, a WebP, a payload past 2 MiB) leaves its row as it was. A path that an output happens to
 * mention in text is text, and is left to the engine.
 *
 * Work is bounded: a result is searched to a fixed number of blocks and drawn to a fixed number of
 * pictures, and a JPEG is converted once and remembered for its row's redraws.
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

/** The pictures one row draws at most. */
const MAX_DRAWN = 4;
/** A result's text blocks can come before its pictures, so the search is wider than the drawing. */
const MAX_BLOCKS = 64;
/** The conversions held for their rows' redraws. */
const KEEP_JPEGS = 8;

/** What a terminal that draws no pictures shows in one's place. */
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

/** An image's base64 bytes and MIME type, in the shapes a result's block arrives in. */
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
 * Registers the pictures a tool result carries on `on`, drawn under its row.
 *
 * `layout` is the box one picture is fitted in, as the mod's other previews take it, so a picture
 * is as large as the viewport allows and several of them simply make the row taller.
 */
export function registerMedia(on: On, layout: Layout, sheet: Sheet) {
  /** The PNG each JPEG payload converted to, so a redraw converts it no more. */
  const converted = new Map<string, Converted>();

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
