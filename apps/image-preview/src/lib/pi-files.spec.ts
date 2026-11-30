import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadPicture, replyPaths } from "../pi-files.ts";
import { picture } from "../e2e/picture.ts";
import { MAX_INLINE_BYTES } from "./images.ts";

test("only explicit safe local links, distinct after resolving, up to 24", () => {
  const links = Array.from({ length: 30 }, (_, i) => `[p](${i}.png)`).join(" ");
  expect(
    replyPaths(
      `bare.png [remote](https://a/x.jpg) [device](/dev/x.png) [unsafe](../x.png) [a](./0.png) ${links}`,
      "/repo",
    ),
  ).toEqual(Array.from({ length: 24 }, (_, i) => `/repo/${i}.png`));
});

test("draws a bounded local PNG but never a huge bitmap, oversized file or device link", () => {
  const root = mkdtempSync(join(tmpdir(), "pi-preview-"));
  try {
    const path = join(root, "file.png");
    const png = picture(3, 2, [[30, 60, 90]]);
    writeFileSync(path, png);
    expect(loadPicture(path)).toMatchObject({
      mime: "image/png",
      dimensions: { widthPx: 3, heightPx: 2 },
    });
    png.writeUInt32BE(100_000_000, 16);
    writeFileSync(path, png);
    expect(loadPicture(path)).toBeUndefined();
    writeFileSync(path, Buffer.alloc(MAX_INLINE_BYTES + 1));
    expect(loadPicture(path)).toBeUndefined();
    symlinkSync("/dev/zero", join(root, "device.png"));
    expect(loadPicture(join(root, "device.png"))).toBeUndefined();
    expect(loadPicture(join(root, "missing.png"))).toBeUndefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
