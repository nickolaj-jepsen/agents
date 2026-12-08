import type { ImageItem } from "@agents/kit-image/contract.ts";
import { MAX_INLINE_BYTES, base64ByteLength, type Preview } from "./images.ts";

/**
 * Previews as Claude Desktop draws them: an `Image` given png bytes, never a file, because Desktop
 * draws only the `alt` for a `file` source. It draws at most 2 MiB of picture a tree, so pictures
 * that pass that together all fall back to their `alt`, as one that has no bytes does. Nothing
 * here opens a file or links one: no path, no press.
 */
export function desktopItems(previews: readonly Preview[]): ImageItem[] {
  const total = previews.reduce(
    (sum, { source }) => sum + (source && "png" in source ? base64ByteLength(source.png) : 0),
    0,
  );
  return previews.map(({ key, source, size, alt }) => ({
    key,
    size,
    alt,
    ...(source && "png" in source && total <= MAX_INLINE_BYTES ? { source } : {}),
  }));
}
