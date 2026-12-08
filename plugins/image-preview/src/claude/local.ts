import type { EngineInterface as Engine } from "claude-code";
import {
  MAX_INLINE_BYTES,
  MAX_DIMENSION_READ_BYTES,
  isJpeg,
  pngSize,
  base64ByteLength,
  imageAlt,
  ORIGINAL_LABEL,
  safeLocalPath,
  type LocalImage,
  type Preview,
} from "../lib/images";
export function remember<T>(map: Map<string, T>, key: string, value: T, cap: number) {
  map.delete(key);
  map.set(key, value);
  if (map.size > cap) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export async function jpegToPng($: Engine, bytes: string, compact = false): Promise<string | null> {
  if (!isJpeg(bytes) || base64ByteLength(bytes) > MAX_DIMENSION_READ_BYTES) return null;
  try {
    // The pipeline is fixed. Only base64 bytes, never a filename or command, enter stdin.
    const result = await $.process.run(
      [
        "sh",
        "-c",
        `base64 -d | magick -limit thread 1 -limit memory 64MiB -limit map 64MiB -limit disk 0 jpeg:- -auto-orient -thumbnail '${compact ? "640x640" : "1600x1600"}>' -strip inline:png:-`,
      ],
      { stdin: bytes, timeoutMs: 2000 },
    );
    const png = result.stdout
      .trim()
      .match(/^data:image\/png;base64,([\s\S]+)$/)?.[1]
      ?.replace(/\s/g, "");
    if (
      !compact &&
      result.exitCode === 0 &&
      (result.isStdoutTruncated || (png && base64ByteLength(png) > MAX_INLINE_BYTES))
    )
      return jpegToPng($, bytes, true);
    return result.exitCode === 0 &&
      !result.isStdoutTruncated &&
      png &&
      base64ByteLength(png) <= MAX_INLINE_BYTES &&
      pngSize(png)
      ? png
      : null;
  } catch {
    return null;
  }
}

export type PreviewCache = Map<string, Promise<Preview | null>>;

export async function loadLocal(
  $: Engine,
  image: LocalImage,
  localCache: PreviewCache,
): Promise<Preview | null> {
  try {
    const stat = await $.fs.stat(image.path, { resolve: true });
    const file = stat.realPath;
    if (stat.kind !== "file" || !file || !safeLocalPath(file)) return null;
    const generation = image.generation ?? Math.floor(stat.mtimeMs);
    const key = `${image.format}:${file}:${stat.size}:${stat.mtimeMs}:${generation}`;
    let pending = localCache.get(key);
    if (!pending) {
      pending = (async (): Promise<Preview | null> => {
        const preview = { key, alt: imageAlt(image.path) };
        if (image.format === "png" && stat.size > MAX_DIMENSION_READ_BYTES) {
          return {
            ...preview,
            size: image.size ?? null,
            source: { file, format: "png", generation },
          };
        }
        const original = { ...preview, size: image.size ?? null };
        if (image.format !== "png" && image.format !== "jpeg") return original;
        if (stat.size <= 0 || stat.size > MAX_DIMENSION_READ_BYTES) return original;
        const bytes = await $.fs.read(file, { as: "bytes" }).catch(() => null);
        if (!bytes) return original;
        const { base64 } = bytes;
        if (image.format === "png") {
          const size = pngSize(base64);
          if (!size) return original;
          return { ...preview, size, source: { file, format: "png", generation } };
        }
        const png = await jpegToPng($, base64);
        return png ? { ...preview, size: pngSize(png), source: { png } } : original;
      })().catch(() => null);
      remember(localCache, key, pending, 16);
    }
    const preview = await pending;
    if (!preview && localCache.get(key) === pending) localCache.delete(key);
    return preview
      ? {
          ...preview,
          alt: imageAlt(image.path),
          path: safeLocalPath(image.path) ? image.path : file,
          original: file,
          linkLabel: ORIGINAL_LABEL,
        }
      : null;
  } catch {
    return null;
  }
}

/**
 * A preview drawn from a local file, as the png bytes Claude Desktop needs: it draws only the
 * `alt` for a file source. A file that is not a PNG, or passes 2 MiB, or cannot be read, keeps
 * its preview as it was and so is drawn as its `alt`.
 */
export async function withBytes(
  $: Engine,
  preview: Preview,
  cache: PreviewCache,
): Promise<Preview> {
  const source = preview.source;
  if (!source || !("file" in source)) return preview;
  // The key names the file, its size and its time, so a changed file is a new key.
  let pending = cache.get(preview.key);
  if (!pending) {
    pending = (async () => {
      // The size is asked before the bytes are: a file past the bound is never read.
      const stat = await $.fs.stat(source.file).catch(() => null);
      if (!stat || stat.size > MAX_INLINE_BYTES) return preview;
      const bytes = await $.fs.read(source.file, { as: "bytes" }).catch(() => null);
      return bytes && base64ByteLength(bytes.base64) <= MAX_INLINE_BYTES && pngSize(bytes.base64)
        ? { ...preview, source: { png: bytes.base64 } }
        : preview;
    })();
    remember(cache, preview.key, pending, 16);
  }
  return (await pending) ?? preview;
}
