import type { EngineInterface as Engine, Register } from "claude-code";
import {
  attachmentImages,
  localAbsolute,
  imageAlt,
  ORIGINAL_LABEL,
  safeLocalPath,
  pngSize,
  readJpeg,
  readOriginal,
  readPreview,
  type Preview,
} from "./lib/images";
import { loadLocal, jpegToPng, remember, withBytes, type PreviewCache } from "./claude/local";
import { opening, pressable } from "./claude/open";
import { registerReplies } from "./claude/replies";
import { registerMedia } from "./claude/media";
import { createSheet, registerSheet } from "./claude/sheet";
import { SHEET_PICTURES } from "./lib/sheet";
import { desktopItems } from "./lib/desktop";
import { imageGallery } from "@agents/kit-image/terminal.ts";
import type { ImageGalleryTerminal, ImageItem } from "@agents/kit-image/contract.ts";
import { blank } from "@agents/kit-core/lines.ts";
import { notice } from "@agents/kit-notice/terminal.ts";
import { paintLines, stack } from "@agents/kit-core/paint/claude.tsx";

/** The attachments Desktop looks at: each redraw stats and reads them, so a result's rest is only counted. */
const DESKTOP_ATTACHMENTS = 12;

const fullSize = (viewport?: { columns: number; rows: number }) => ({
  columns: Math.max(1, Math.min(255, (viewport?.columns ?? 84) - 4)),
  rows: Math.max(1, Math.min(255, (viewport?.rows ?? 48) - 6)),
});
/** The images as the terminal draws them: the kit's lines, painted with the event's elements. */
const gallery = (
  $: Engine,
  els: Parameters<typeof paintLines>[0],
  images: readonly ImageItem[],
  options: Pick<ImageGalleryTerminal, "columns" | "rows">,
) =>
  paintLines(
    els,
    imageGallery({
      images: pressable(images.map((image) => ({ ...image, linkLabel: ORIGINAL_LABEL }))),
      ...options,
    }),
    { press: opening($, images) },
  );

const foldedSize = (viewport?: { columns: number; rows: number }) => ({
  columns: fullSize(viewport).columns,
  rows: Math.max(1, Math.floor((viewport?.rows ?? 48) / 3)),
});

const inputPath = (input: unknown) => {
  const path = (input as { file_path?: unknown } | null)?.file_path;
  return typeof path === "string" ? path : undefined;
};

async function pathFor($: Engine, path?: string) {
  if (!path) return undefined;
  const file = path.startsWith("/") ? path : localAbsolute(await $.session.cwd(), path);
  return safeLocalPath(file) ? file : undefined;
}

async function fromRead(
  $: Engine,
  output: unknown,
  path: string | undefined,
  key: string,
  readJpegCache: PreviewCache,
) {
  const png = readPreview(output, path, key);
  if (png) return png;
  const jpeg = readJpeg(output);
  if (!jpeg) return readOriginal(output, path, key);
  const cached = readJpegCache.get(key);
  if (cached) return cached;
  const pending = jpegToPng($, jpeg).then((png): Preview | null =>
    png
      ? {
          key,
          source: { png },
          size: pngSize(png),
          alt: imageAlt(path ?? "image.jpg"),
          path,
        }
      : readOriginal(output, path, key),
  );
  remember(readJpegCache, key, pending, 16);
  return pending;
}

export const register: Register = (on) => {
  const readPaths = new Map<string, string>();
  const localCache = new Map() as PreviewCache;
  const sheet = createSheet();
  const readJpegCache = new Map() as PreviewCache;
  const bytesCache = new Map() as PreviewCache;

  // A resumed session redraws tool calls without executing them again. ToolResult has no input.
  on("ui.render", { component: "ToolUse" }, async ($, e, next) => {
    if (
      e.surface === "terminal" &&
      e.props.tool === "Read" &&
      !readPaths.has(e.props.tool_use_id)
    ) {
      const path = await pathFor($, inputPath(e.props.input));
      if (path) remember(readPaths, e.props.tool_use_id, path, 500);
    }
    return next(e);
  });

  on("tool.call", { tool: "Read" }, async ($, e, next) => {
    const path = await pathFor($, e.file_path);
    if (path) remember(readPaths, e.tool_use_id, path, 500);
    const result = await next(e);
    if (
      !result.isError &&
      readJpeg(result.result) &&
      (await $.session.surfaces()).includes("terminal")
    ) {
      await fromRead($, result.result, path, e.tool_use_id, readJpegCache);
    }
    return result;
  }).catch(($, e, next) => next(e));

  on("ui.render", { component: "ToolGroup" }, async ($, e, next) => {
    if (e.surface !== "terminal" || e.props.isExpanded) return next(e);
    let first: Preview | null = null;
    let count = 0;
    let tries = 0;
    for (const [index, call] of e.props.calls.entries()) {
      if (call.tool !== "Read" || call.isRunning || call.isErrored || call.isInterrupted) continue;
      const key = call.tool_use_id ?? `${e.requestId}:${index}`;
      const path = readPaths.get(key) ?? (await pathFor($, inputPath(call.input)));
      // Only a Read of a picture is a try: a group's text files, however many come first, cost none.
      const isPicture =
        readOriginal(call.output, path, key) ||
        readPreview(call.output, path, key) ||
        readJpeg(call.output);
      if (!isPicture) continue;
      // The sheet keeps the newest few, so a group's pictures past them are only counted.
      // Attempts are bounded, not successes: a picture that will not convert still costs a try.
      if (tries >= SHEET_PICTURES) {
        count++;
        continue;
      }
      tries++;
      const preview = await fromRead($, call.output, path, key, readJpegCache);
      if (preview) {
        first ??= preview;
        sheet.add([preview]);
        count++;
      }
    }
    const native = await next(e);
    if (!first) return native;
    const els = $.ui.resolve(e);
    const thumbnail = foldedSize(e.viewport);
    const columns = thumbnail.columns;
    const lines = [
      ...imageGallery({
        images: pressable([{ ...first, linkLabel: ORIGINAL_LABEL }]),
        ...thumbnail,
      }),
      ...(count > 1 ? notice({ text: `+${count - 1} more`, width: columns, status: "dim" }) : []),
    ];
    return stack(els, native, paintLines(els, lines, { indent: 2, press: opening($, [first]) }));
  });

  on("ui.render", { component: "ToolResult" }, async ($, e, next) => {
    if (e.props.isErrored) return next(e);
    if (e.surface === "desktop") {
      // Claude Desktop: the same pictures from png bytes alone (see `desktopItems`), no press, no
      // way to open the original, and none of the sheet, the folded group or the pasted pictures.
      const els = $.ui.resolve(e);
      const box = fullSize(e.viewport);
      if (e.props.tool === "Read") {
        const key = e.props.tool_use_id;
        const image = await fromRead($, e.props.output, readPaths.get(key), key, readJpegCache);
        return image
          ? paintLines(els, imageGallery({ images: desktopItems([image]), ...box }))
          : next(e);
      }
      if (e.props.tool !== "SendUserFile") return next(e);
      const native = await next(e);
      const previews: Preview[] = [];
      const attached = attachmentImages(e.props.output);
      for (const [index, image] of attached.slice(0, DESKTOP_ATTACHMENTS).entries()) {
        const preview = await loadLocal($, image, localCache);
        if (preview)
          previews.push(
            await withBytes($, { ...preview, key: `${index}:${preview.key}` }, bytesCache),
          );
      }
      const left = attached.length - DESKTOP_ATTACHMENTS;
      return previews.length
        ? stack(
            els,
            native,
            paintLines(els, [
              blank(),
              ...imageGallery({ images: desktopItems(previews), ...box }),
              ...(left > 0
                ? notice({ text: `+${left} more`, width: box.columns, status: "dim" })
                : []),
            ]),
          )
        : native;
    }
    if (e.surface !== "terminal") return next(e);
    const els = $.ui.resolve(e);
    if (e.props.tool === "Read") {
      const key = e.props.tool_use_id;
      const image = await fromRead($, e.props.output, readPaths.get(key), key, readJpegCache);
      if (image) sheet.add([image]);
      return image ? gallery($, els, [image], fullSize(e.viewport)) : next(e);
    }
    if (e.props.tool !== "SendUserFile") return next(e);
    const native = await next(e);
    const images: ImageItem[] = [];
    for (const [index, image] of attachmentImages(e.props.output).entries()) {
      const preview = await loadLocal($, image, localCache);
      if (preview)
        images.push({ ...preview, key: `${index}:${preview.key}`, linkLabel: ORIGINAL_LABEL });
    }
    sheet.add(images);
    return images.length
      ? stack(
          els,
          native,
          paintLines(
            els,
            [blank(), ...imageGallery({ images: pressable(images), ...fullSize(e.viewport) })],
            { press: opening($, images) },
          ),
        )
      : native;
  });

  registerReplies(on, localCache, fullSize, sheet);
  registerMedia(on, fullSize, sheet);
  registerSheet(on, sheet);
};
