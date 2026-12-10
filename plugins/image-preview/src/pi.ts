import { clamp } from "@agents/kit-core/lines.ts";
import { paintSpans, paintText } from "@agents/kit-core/paint/pi.ts";
import { imageGallery } from "@agents/kit-image/terminal.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Component, getCapabilities, hyperlink, Image } from "@earendil-works/pi-tui";
import { MAX_REPLY_LINKS, originalPreview, replyLinks, safeLocalPath } from "./lib/images.ts";
import { loadPicture } from "./pi-files.ts";

const TYPE = "image-preview:reply";

export default function imagePreview(pi: ExtensionAPI) {
  pi.on("before_agent_start", (event, ctx) => {
    if (ctx.mode !== "tui") return;
    event.systemPromptOptions.sections["image-preview"] =
      "When sharing a local image with the user, link it in Markdown so their terminal can preview it, e.g. [Screenshot](screenshot.png).";
  });

  pi.on("turn_end", (event, ctx) => {
    if (ctx.mode !== "tui" || event.message.role !== "assistant") return;
    const paths = replyLinks(
      event.message.content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n\n"),
      ctx.cwd,
      MAX_REPLY_LINKS,
    );
    if (paths.length)
      return { entries: [...event.entries, { type: "custom", customType: TYPE, data: paths }] };
  });

  pi.registerEntryRenderer<string[]>(TYPE, (entry, options, theme) => {
    if (!Array.isArray(entry.data)) return;
    const paths = entry.data
      .slice(0, MAX_REPLY_LINKS)
      .filter((path) => typeof path === "string" && safeLocalPath(path));
    const visible = paths.slice(0, options.expanded ? MAX_REPLY_LINKS : 2);
    const settings = pi.getSettings().terminal;
    const caps = getCapabilities();
    const parts: Component[] = [];
    for (const path of visible) {
      const item = originalPreview(path)!;
      const picture = caps.images && settings?.showImages !== false ? loadPicture(path) : undefined;
      const image =
        picture &&
        new Image(
          picture.data,
          picture.mime,
          { fallbackColor: (value) => paintText(theme, value, { role: "dim" }) },
          {
            filename: path,
            maxWidthCells: settings?.imageWidthCells ?? 60,
            maxHeightCells: Math.max(
              3,
              Math.floor((process.stdout.rows || 30) / (options.expanded ? 1.5 : 3)),
            ),
          },
          picture.dimensions,
        );
      parts.push({
        invalidate: () => image?.invalidate(),
        render(width) {
          const rows = imageGallery({
            columns: width,
            images: [image ? { ...item, source: { file: path, format: "png" } } : item],
          });
          return rows.flatMap((row) => {
            if (row.slot?.kind === "image" && image) return [...image.render(width)];
            const label = paintSpans(theme, row.spans);
            return [
              row.slot?.kind === "link" && caps.hyperlinks
                ? hyperlink(label, row.slot.href)
                : label,
            ];
          });
        },
      });
    }
    return {
      invalidate() {
        for (const part of parts) part.invalidate();
      },
      render(width) {
        const lines = parts.flatMap((part, i) => [...(i ? [""] : []), ...part.render(width)]);
        if (visible.length < paths.length) {
          const hint = `${paths.length - visible.length} more · ${options.keyText("app.tools.expand")} to expand`;
          lines.push(...clamp(hint, width).map((s) => paintText(theme, s, { role: "dim" })));
        }
        return lines;
      },
    };
  });
}
