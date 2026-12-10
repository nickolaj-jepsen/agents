import { imageLinks } from "./links.ts";

export const MAX_INLINE_BYTES = 2 * 1024 * 1024;
export const MAX_DIMENSION_READ_BYTES = 4 * 1024 * 1024;

export type Size = { width: number; height: number };
export type ImageSource = { png: string } | { file: string; format: "png"; generation?: number };
export type Preview = {
  key: string;
  /** Omitted when the terminal cannot draw the file: its name and its link stand in its place. */
  source?: ImageSource;
  size: Size | null;
  alt: string;
  path?: string;
  /** The resolved absolute file the preview was judged on: what a press opens. */
  original?: string;
  /** The words of the path's link, as the image gallery's items take them. */
  linkLabel?: string;
};

/** The words on the link that opens a file the terminal cannot draw. */
export const ORIGINAL_LABEL = "Open original";

/** The formats the terminal draws. */
export const DRAWN_FORMATS = ["png", "jpeg"] as const;

/** Raster formats Read returns that the terminal cannot draw: the person opens the original. */
export const OPEN_FORMATS = ["gif", "webp"] as const;

export type ImageFormat = (typeof DRAWN_FORMATS)[number] | (typeof OPEN_FORMATS)[number];

/** The media type Read reports for each format, and any other image type the host names. Never an
 * inherited key: `constructor` and `toString` are not a format. */
const MIMES = new Map<string, ImageFormat>([
  ["image/png", "png"],
  ["image/jpeg", "jpeg"],
  ["image/gif", "gif"],
  ["image/webp", "webp"],
]);
const IMAGE_MIME = /^image\/[a-z0-9.+-]+$/i;

const mediaFormat = (type: unknown): ImageFormat | null =>
  typeof type === "string" ? (MIMES.get(type.toLowerCase()) ?? null) : null;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Decodes only enough of a PNG to validate its signature and read its IHDR dimensions. */
const header = (base64: string): Uint8Array => {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of base64.slice(0, 44)) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
};

const hasSignature = (bytes: Uint8Array) =>
  SIGNATURE.every((value, index) => bytes[index] === value);

const size = (width: unknown, height: unknown): Size | null =>
  typeof width === "number" &&
  typeof height === "number" &&
  Number.isFinite(width) &&
  Number.isFinite(height) &&
  width > 0 &&
  height > 0
    ? { width, height }
    : null;

/** Returns the dimensions in a PNG header, or null for another format or a malformed header. */
export const pngSize = (base64: string): Size | null => {
  const bytes = header(base64);
  if (bytes.length < 24 || !hasSignature(bytes)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13) return null;
  if (String.fromCharCode(...bytes.slice(12, 16)) !== "IHDR") return null;
  return size(view.getUint32(16), view.getUint32(20));
};

/** The decoded byte count of standard padded or unpadded base64, without allocating its bytes. */
export const base64ByteLength = (base64: string): number => {
  const clean = base64.replace(/\s/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
};

export const imageAlt = (path?: string) => {
  const name = path?.split("/").pop();
  return `[image] ${name && !HIDDEN_CHARS.test(name) ? name : "image"}`;
};

export const isJpeg = (base64: string) => {
  const bytes = header(base64);
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
};

export const readJpeg = (output: unknown): string | null => {
  const read = output as ReadOutput | null;
  const file = read?.file;
  return read?.type === "image" &&
    file?.type === "image/jpeg" &&
    typeof file.base64 === "string" &&
    isJpeg(file.base64)
    ? file.base64
    : null;
};

type ReadOutput = {
  type?: unknown;
  file?: {
    type?: unknown;
    base64?: unknown;
    originalSize?: unknown;
    dimensions?: {
      originalWidth?: unknown;
      originalHeight?: unknown;
      displayWidth?: unknown;
      displayHeight?: unknown;
    };
  };
};

/**
 * Extracts a drawable PNG from a Read result. Large results use their absolute source path when
 * one is available, since Image's inline source is capped at 2 MiB.
 */
export const readPreview = (output: unknown, path?: string, key?: string): Preview | null => {
  const read = output as ReadOutput | null;
  const file = read?.file;
  if (read?.type !== "image" || file?.type !== "image/png" || typeof file.base64 !== "string")
    return null;

  const bytes = header(file.base64);
  if (!hasSignature(bytes)) return null;
  const dimensions = file.dimensions;
  const dimensionsSize =
    size(dimensions?.originalWidth, dimensions?.originalHeight) ??
    size(dimensions?.displayWidth, dimensions?.displayHeight);
  const imageSize = pngSize(file.base64) ?? dimensionsSize;
  if (!imageSize) return null;

  const local = path !== undefined && safeLocalPath(path) ? path : null;
  const source: ImageSource | null =
    base64ByteLength(file.base64) <= MAX_INLINE_BYTES
      ? { png: file.base64 }
      : local && typeof file.originalSize === "number"
        ? { file: local, format: "png", generation: file.originalSize }
        : null;
  if (!source) return null;

  return {
    key: key ?? path ?? file.base64.slice(0, 44),
    source,
    size: imageSize,
    alt: imageAlt(path ?? "image.png"),
    ...(local ? { path: local } : {}),
  };
};

type Attachment = {
  path?: unknown;
  size?: unknown;
  isImage?: unknown;
  media_type?: unknown;
  file_uuid?: unknown;
  pathValidated?: unknown;
  upload_error?: unknown;
  partial_error?: unknown;
  scaled?: {
    original_width?: unknown;
    original_height?: unknown;
  };
};

/**
 * A Preview of a local file alone, for one the terminal cannot draw: its name, and a link to open
 * the original. Only a safe local path: anything else is left to the host.
 */
export const originalPreview = (path: string, key?: string): Preview | null =>
  safeLocalPath(path)
    ? { key: key ?? path, size: null, alt: imageAlt(path), path, linkLabel: ORIGINAL_LABEL }
    : null;

/**
 * A Read the terminal cannot draw, as the name of its file and a link to open the original. Only a
 * Read the host called an image, of a safe local path: anything else is left to the host.
 */
export const readOriginal = (output: unknown, path?: string, key?: string): Preview | null => {
  const read = output as ReadOutput | null;
  const type = read?.file?.type;
  if (read?.type !== "image" || typeof type !== "string" || !IMAGE_MIME.test(type)) return null;
  return path === undefined ? null : originalPreview(path, key);
};

type SendOutput = { display?: unknown; attachments?: unknown };
export type LocalImage = {
  path: string;
  format: ImageFormat;
  size?: Size | null;
  generation?: number;
};

const EXTENSIONS = new Map<string, ImageFormat>([
  ["png", "png"],
  ["jpg", "jpeg"],
  ["jpeg", "jpeg"],
  ["gif", "gif"],
  ["webp", "webp"],
]);

/** The image format a path names, drawn or opened, or null for a file we do not know. */
export const imageFormat = (path: string): ImageFormat | null =>
  EXTENSIONS.get(/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "") ?? null;

/** Whether the terminal draws that format, rather than handing out a link to open it. */
export const drawnFormat = (format: ImageFormat | null | undefined): format is "png" | "jpeg" =>
  format === "png" || format === "jpeg";

/** Join without resolving symlinks or turning a network path into a local path. */
export const localAbsolute = (cwd: string, path: string) =>
  (path.startsWith("/") ? path : `${cwd.replace(/\/+$/, "")}/${path}`).replace(
    /(?:\/\.)+(?=\/)/g,
    "",
  );

/** Controls (C0, DEL, C1), line and paragraph separators and bidi controls: never drawn or opened. */
// oxlint-disable-next-line no-control-regex
const HIDDEN_CHARS = /[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const UNSAFE_CHARS = /[\x00-\x1f\x7f\\]/;
const UNSAFE_ROOT = /^\/(?:\.?\/)*(?:dev|proc|sys)(?:\/|$)/;

/**
 * An absolute local path a link may point at: no network host, device, kernel file, escape or
 * control character.
 */
export const safeLocalPath = (path: string) =>
  path.startsWith("/") &&
  !path.startsWith("//") &&
  !UNSAFE_CHARS.test(path) &&
  !HIDDEN_CHARS.test(path) &&
  !UNSAFE_ROOT.test(path) &&
  !path.split("/").includes("..");

/** Select previews only; Claude still draws every attachment and the caption. */
export const attachmentImages = (output: unknown): LocalImage[] => {
  const send = output as SendOutput | null;
  if (send?.display === "attach" || !Array.isArray(send?.attachments)) return [];
  return send.attachments.flatMap((file: Attachment | null) => {
    if (
      !file ||
      file.isImage !== true ||
      typeof file.path !== "string" ||
      !safeLocalPath(file.path) ||
      file.pathValidated === false ||
      file.upload_error ||
      file.partial_error
    )
      return [];
    const format =
      mediaFormat(file.media_type) ?? (file.media_type == null ? imageFormat(file.path) : null);
    if (!format) return [];
    let generation: number | undefined;
    if (typeof file.file_uuid === "string" && file.file_uuid) {
      let hash = 0x811c9dc5;
      for (const char of file.file_uuid) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
      generation = hash >>> 0;
    }
    return [
      {
        path: file.path,
        format,
        generation,
        size: size(file.scaled?.original_width, file.scaled?.original_height),
      },
    ];
  });
};

/**
 * The links one reply lists. Only the shown ones are ever read, so this is the length of the row
 * rather than work on the way in: a reply of more pictures than this leaves the rest to its own
 * Markdown links.
 */
export const MAX_REPLY_LINKS = 24;

/** The distinct safe local image files a reply links, absolute, in order, at most `max`. */
export function replyLinks(markdown: string, cwd: string, max: number): string[] {
  const paths = new Set<string>();
  for (const link of imageLinks(markdown)) {
    if (paths.size >= max) break;
    const path = localAbsolute(cwd, link);
    if (safeLocalPath(path)) paths.add(path);
  }
  return [...paths];
}
