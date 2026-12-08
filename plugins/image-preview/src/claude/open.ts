import { opener } from "@agents/launch/apps.ts";
import type { EngineInterface as Engine } from "claude-code";
import { imageFormat, safeLocalPath } from "../lib/images.ts";

/**
 * What the opener is given for a path, so it cannot be read as an option: an absolute path
 * already starts with `/`; a relative one is set under `./`, so a leading dash stays a name.
 */
export const openTarget = (path: string) => (path.startsWith("/") ? path : `./${path}`);

let platform: Promise<string> | undefined;

/** `darwin` or `linux`, asked of the host once: a mod has no `process` of its own. */
function platformOf($: Engine): Promise<string> {
  return (platform ??= $.process
    .run(["uname", "-s"], { timeoutMs: 2000 })
    .then((r): string => (r.stdout.trim() === "Darwin" ? "darwin" : "linux"))
    .catch((): string => "linux"));
}

/**
 * Opens a picture's original with the platform's opener, detached, so a viewer the opener waits
 * on is not cut off and no second program runs after it. The path is one element of an argv,
 * never part of a shell line. It never throws.
 */
export async function openOriginal($: Engine, path: string): Promise<void> {
  try {
    // Judged now, not when the preview was made: a link may point elsewhere by this time.
    const stat = await $.fs.stat(path, { resolve: true });
    const file = stat.realPath;
    if (stat.kind !== "file" || !file || !safeLocalPath(file) || !imageFormat(file)) {
      $.ui.log("image-preview: not opened, the path is no longer a picture file", { to: "debug" });
      return;
    }
    const argv = opener(openTarget(file), await platformOf($));
    if (!argv) return;
    await $.process.run(argv, { timeoutMs: 5000 });
  } catch (error) {
    $.ui.log(`image-preview: the opener did not start: ${String(error)}`, { to: "debug" });
  }
}

/** The `hit` of the picture at `index`. */
const hitOf = (index: number) => `open:${index}`;

/** The images with each drawn picture that has an original made a control. */
export function pressable<T extends { source?: unknown; path?: string; press?: string }>(
  images: readonly T[],
): T[] {
  return images.map((image, i) =>
    image.source && image.path ? { ...image, press: hitOf(i) } : image,
  );
}

/** What a press on one of `images`' pictures does: opens that picture's original. */
export function opening($: Engine, images: readonly { path?: string; original?: string }[]) {
  return (hit: string): void => {
    const image = images[Number(/^open:(\d+)$/.exec(hit)?.[1] ?? NaN)];
    // The resolved file the preview was judged on, not the path that may point elsewhere by now.
    const path = image?.original ?? image?.path;
    if (path) void openOriginal($, path);
  };
}
