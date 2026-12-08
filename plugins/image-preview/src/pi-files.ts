import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { getImageDimensions } from "@earendil-works/pi-tui";
import {
  drawnFormat,
  imageFormat,
  localAbsolute,
  MAX_INLINE_BYTES,
  safeLocalPath,
} from "./lib/images.ts";
import { imageLinks } from "./lib/links.ts";

export const MAX_LINKS = 24;

export function replyPaths(markdown: string, cwd: string): string[] {
  const paths = new Set<string>();
  for (const link of imageLinks(markdown)) {
    const path = localAbsolute(cwd, link);
    if (safeLocalPath(path)) paths.add(path);
    if (paths.size >= MAX_LINKS) break;
  }
  return [...paths];
}

/** Never block on a FIFO, follow a link into /proc, or allocate an unbounded file or bitmap. */
export function loadPicture(path: string) {
  const format = imageFormat(path);
  if (!safeLocalPath(path) || !drawnFormat(format)) return;
  let fd: number | undefined;
  try {
    const real = realpathSync(path);
    if (!safeLocalPath(real)) return;
    fd = openSync(real, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    const stat = fstatSync(fd);
    if (!stat.isFile() || !stat.size || stat.size > MAX_INLINE_BYTES) return;
    const buffer = Buffer.alloc(stat.size);
    if (readSync(fd, buffer, 0, stat.size, 0) !== stat.size) return;
    const data = buffer.toString("base64");
    const mime = `image/${format}`;
    const dimensions = getImageDimensions(data, mime);
    if (
      dimensions &&
      dimensions.heightPx > 0 &&
      dimensions.widthPx > 0 &&
      dimensions.heightPx * dimensions.widthPx <= 16_000_000
    )
      return { data, mime, dimensions };
  } catch {
    // Missing, unreadable, or replaced while opening: keep the original link.
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return undefined;
}
