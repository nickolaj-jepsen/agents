import { describe, expect, test } from "vitest";
import { textOf, widthOf } from "@agents/kit-core/lines.ts";
import { fileUrl, fitImage } from "./internal.ts";
import { imageStories } from "./stories.ts";
import { imageGallery } from "./terminal.ts";

describe("every image-gallery story", () => {
  test.each(imageStories.map((s) => ({ id: `${s.component}/${s.state}`, story: s })))(
    "$id fits every width",
    ({ story }) => {
      for (let width = 32; width <= 130; width++)
        for (const l of imageGallery({ ...story.model, columns: width }))
          expect(widthOf(l), `${width}: ${textOf(l)}`).toBeLessThanOrEqual(width);
    },
  );
});

describe("fitImage", () => {
  test("keeps the aspect ratio within the box, a cell being twice as tall as wide", () => {
    expect(fitImage({ width: 64, height: 36 }, { columns: 40, rows: 15 })).toEqual({
      columns: 40,
      rows: 11,
    });
    expect(fitImage({ width: 24, height: 64 }, { columns: 40, rows: 12 })).toEqual({
      columns: 9,
      rows: 12,
    });
  });
  test("never exceeds 255 cells and falls back to 16:10", () => {
    expect(fitImage(null, { columns: 1000, rows: 1000 })).toEqual({ columns: 255, rows: 80 });
  });
});

test("fileUrl escapes each part and keeps the slashes", () => {
  expect(fileUrl("/a b/c#1.png")).toBe("file:///a%20b/c%231.png");
});

test("a gallery is image, blank, link rows with a blank between images", () => {
  const image = { key: "a", source: { png: "x" }, size: null, alt: "alt", path: "/p/a.png" };
  const rows = imageGallery({
    images: [image, { ...image, key: "b", path: undefined }],
    columns: 30,
  });
  expect(rows.map((l) => l.slot?.kind ?? "")).toEqual(["image", "", "link", "", "image"]);
});

test("a labelled link puts the copyable path under the link's words", () => {
  const rows = imageGallery({
    images: [
      {
        key: "a",
        source: { png: "x" },
        size: null,
        alt: "[image] a.png",
        path: "/p/a b.png",
        linkLabel: "Open original",
      },
    ],
    columns: 30,
  });
  expect(rows.map((l) => l.slot?.kind ?? "")).toEqual(["image", "", "link", ""]);
  expect(rows.map(textOf)).toEqual(["[image] a.png", "", "Open original", "/p/a b.png"]);
  expect(rows[2]?.slot).toEqual({ kind: "link", href: "file:///p/a%20b.png" });
  expect(rows[3]?.spans).toEqual([{ text: "/p/a b.png", role: "dim" }]);
});

test("an item with no source is its name and its link, and draws no picture", () => {
  const rows = imageGallery({
    images: [
      {
        key: "a",
        size: null,
        alt: "[image] animation.webp",
        path: "/p/animation.webp",
        linkLabel: "Open original",
      },
      { key: "b", size: null, alt: "[image] bare.gif" },
    ],
    columns: 30,
  });
  expect(rows.map((l) => l.slot?.kind ?? "")).toEqual(["", "", "link", "", "", ""]);
  expect(rows.map(textOf)).toEqual([
    "[image] animation.webp",
    "",
    "Open original",
    "/p/animation.webp",
    "",
    "[image] bare.gif",
  ]);
});

test("a name and a path wrap to the room, so neither widens the drawing", () => {
  const rows = imageGallery({
    images: [
      {
        key: "a",
        size: null,
        alt: "[image] a-name-that-is-longer-than-the-room.webp",
        path: "/p/a-name-that-is-longer-than-the-room.webp",
        linkLabel: "Open original",
      },
    ],
    columns: 10,
  });
  expect(rows.map(textOf)).toEqual([
    "[image]",
    "a-name-tha",
    "t-is-longe",
    "r-than-the",
    "-room.webp",
    "",
    "Open",
    "original",
    "/p/a-name-",
    "that-is-lo",
    "nger-than-",
    "the-room.w",
    "ebp",
  ]);
  for (const l of rows) expect(widthOf(l)).toBeLessThanOrEqual(10);
});

test("a picture with a press is one line whose hit is that press; one without has none", () => {
  const image = { key: "a", source: { png: "x" }, size: null, alt: "alt" };
  const [pressed] = imageGallery({ images: [{ ...image, press: "open:0" }], columns: 40 });
  const [plain] = imageGallery({ images: [image], columns: 40 });
  expect(pressed?.slot?.kind).toBe("image");
  expect(pressed?.hit).toBe("open:0");
  expect(plain && "hit" in plain).toBe(false);
});
