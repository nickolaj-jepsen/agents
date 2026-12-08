import { describe, expect, test } from "vitest";
import { desktopItems } from "./desktop.ts";
import { MAX_INLINE_BYTES, type Preview } from "./images.ts";

const png = (bytes: number) => Buffer.alloc(bytes).toString("base64");
const preview = (key: string, source?: Preview["source"]): Preview => ({
  key,
  source,
  size: { width: 1, height: 1 },
  alt: `[image] ${key}`,
  path: `/p/${key}`,
  original: `/p/${key}`,
  linkLabel: "Open original",
});

describe("desktopItems", () => {
  test("keeps png bytes and drops the path and the link", () => {
    const [item] = desktopItems([preview("a", { png: png(300) })]);
    expect(item).toEqual({
      key: "a",
      size: { width: 1, height: 1 },
      alt: "[image] a",
      source: { png: png(300) },
    });
  });

  test("a file source has no bytes to draw: its alt stands in", () => {
    const [item] = desktopItems([preview("a", { file: "/p/a", format: "png" })]);
    expect(item?.source).toBeUndefined();
  });

  test("a tree at 2 MiB draws, one byte-group past it falls back to the alt", () => {
    const half = MAX_INLINE_BYTES / 2;
    expect(
      desktopItems([preview("a", { png: png(half) }), preview("b", { png: png(half) })]).map(
        (i) => !!i.source,
      ),
    ).toEqual([true, true]);
    expect(
      desktopItems([preview("a", { png: png(half) }), preview("b", { png: png(half + 1) })]).map(
        (i) => !!i.source,
      ),
    ).toEqual([false, false]);
  });
});
