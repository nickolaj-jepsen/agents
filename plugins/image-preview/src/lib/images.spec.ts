import { describe, expect, it } from "vitest";
import {
  MAX_INLINE_BYTES,
  ORIGINAL_LABEL,
  attachmentImages,
  drawnFormat,
  imageFormat,
  readJpeg,
  readOriginal,
  originalPreview,
  base64ByteLength,
  pngSize,
  readPreview,
  replyLinks,
  imageAlt,
  safeLocalPath,
} from "./images.ts";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";

const read = (base64 = PNG, originalSize = 176) => ({
  type: "image",
  file: {
    type: "image/png",
    base64,
    originalSize,
    dimensions: { originalWidth: 64, originalHeight: 36 },
  },
});

describe("PNG parsing", () => {
  it("reads IHDR dimensions without decoding the image", () => {
    expect(pngSize(PNG)).toEqual({ width: 64, height: 36 });
  });

  it("rejects other signatures, short data and malformed headers", () => {
    expect(pngSize("not a png")).toBeNull();
    expect(pngSize(PNG.slice(0, 20))).toBeNull();
    expect(pngSize(`AAAA${PNG.slice(4)}`)).toBeNull();
  });

  it("counts decoded base64 bytes, including padding and whitespace", () => {
    expect(base64ByteLength("TQ==")).toBe(1);
    expect(base64ByteLength("TWE=")).toBe(2);
    expect(base64ByteLength("TWFu")).toBe(3);
    expect(base64ByteLength("TW\nFu")).toBe(3);
  });
});

describe("readPreview", () => {
  it("uses inline PNG bytes and the actual image dimensions", () => {
    const preview = readPreview(read(), "/tmp/a picture.png");
    expect(preview).toMatchObject({
      source: { png: PNG },
      size: { width: 64, height: 36 },
      path: "/tmp/a picture.png",
      alt: "[image] a picture.png",
    });
  });

  it("uses a per-call key and only makes absolute paths clickable", () => {
    expect(readPreview(read(), "chart.png", "call-1")).toMatchObject({
      key: "call-1",
      alt: "[image] chart.png",
    });
    expect(readPreview(read(), "chart.png", "call-1")?.path).toBeUndefined();
    expect(readPreview(read(), "/tmp/chart.png", "call-2")?.path).toBe("/tmp/chart.png");
  });

  it("uses the source file when inline bytes would exceed Image's limit", () => {
    const huge = PNG.padEnd(Math.ceil((MAX_INLINE_BYTES * 4) / 3) + 8, "A");
    expect(readPreview(read(huge, MAX_INLINE_BYTES + 1), "/tmp/huge.png")?.source).toEqual({
      file: "/tmp/huge.png",
      format: "png",
      generation: MAX_INLINE_BYTES + 1,
    });
    expect(readPreview(read(huge, MAX_INLINE_BYTES + 1))).toBeNull();
  });

  it("leaves unsupported formats and malformed images to the host", () => {
    expect(readPreview({ type: "text", file: {} })).toBeNull();
    expect(readPreview({ type: "image", file: { type: "image/jpeg", base64: PNG } })).toBeNull();
    expect(readPreview(read("AAAA"))).toBeNull();
  });
});

describe("imageFormat", () => {
  it("knows the formats it draws, and the ones it only opens", () => {
    expect(imageFormat("/a/b.PNG")).toBe("png");
    expect(imageFormat("/a/b.jpeg")).toBe("jpeg");
    expect(imageFormat("/a/b.jpg")).toBe("jpeg");
    expect(imageFormat("/a/b.gif")).toBe("gif");
    expect(imageFormat("/a/b.webp")).toBe("webp");
    expect(imageFormat("/a/b.pdf")).toBeNull();
    expect(imageFormat("/a/bpng")).toBeNull();
  });

  it("takes no inherited key for a format", () => {
    for (const key of ["constructor", "toString", "__proto__", "hasOwnProperty"])
      expect(imageFormat(`/a/b.${key}`)).toBeNull();
  });

  it("draws only PNG and JPEG", () => {
    expect(drawnFormat("png")).toBe(true);
    expect(drawnFormat("jpeg")).toBe(true);
    expect(drawnFormat("gif")).toBe(false);
    expect(drawnFormat("webp")).toBe(false);
    expect(drawnFormat(null)).toBe(false);
  });
});

describe("originalPreview", () => {
  it("names a local file and links it, with nothing to draw", () => {
    expect(originalPreview("/tmp/a picture.webp", "call-1")).toEqual({
      key: "call-1",
      size: null,
      alt: "[image] a picture.webp",
      path: "/tmp/a picture.webp",
      linkLabel: ORIGINAL_LABEL,
    });
    expect(originalPreview("/tmp/a.webp")?.source).toBeUndefined();
  });

  it("takes no unsafe path", () => {
    for (const path of ["a.webp", "//host/a.webp", "/proc/a.webp", "/tmp/../a.webp"])
      expect(originalPreview(path)).toBeNull();
  });
});

describe("readOriginal", () => {
  const unsupported = { type: "image", file: { type: "image/webp" } };

  it("names the file and links it when the terminal cannot draw it", () => {
    expect(readOriginal(unsupported, "/tmp/a picture.webp", "call-1")).toEqual({
      key: "call-1",
      size: null,
      alt: "[image] a picture.webp",
      path: "/tmp/a picture.webp",
      linkLabel: ORIGINAL_LABEL,
    });
    expect(ORIGINAL_LABEL).toBe("Open original");
  });

  it("falls back to the path as its key", () => {
    expect(readOriginal(unsupported, "/tmp/a.webp")?.key).toBe("/tmp/a.webp");
  });
  it("leaves anything that is not a safe local image to the host", () => {
    expect(readOriginal(unsupported)).toBeNull();
    expect(readOriginal(unsupported, "a.webp")).toBeNull();
    expect(readOriginal(unsupported, "/dev/zero.webp")).toBeNull();
    expect(readOriginal(unsupported, "/proc/self/a.webp")).toBeNull();
    expect(readOriginal(unsupported, "/tmp/../etc/a.webp")).toBeNull();
    expect(readOriginal(unsupported, "/tmp/a\u0000.webp")).toBeNull();
    expect(readOriginal(unsupported, "//host/a.webp")).toBeNull();
    expect(readOriginal({ type: "text", file: { type: "image/webp" } }, "/tmp/a.webp")).toBeNull();
    expect(readOriginal({ type: "image", file: { type: "text/html" } }, "/tmp/a.html")).toBeNull();
    expect(
      readOriginal({ type: "image", file: { type: "image/png", base64: PNG } }, "/tmp/a.png"),
    ).toMatchObject({ path: "/tmp/a.png", linkLabel: ORIGINAL_LABEL });
  });

  it("accepts every image media type the host names", () => {
    for (const type of ["image/png", "image/gif", "image/webp", "image/svg+xml"])
      expect(readOriginal({ type: "image", file: { type } }, "/tmp/a")?.path).toBe("/tmp/a");
  });
});

describe("safeLocalPath", () => {
  it("takes an absolute local path and refuses a device, a kernel file or an escape", () => {
    expect(safeLocalPath("/tmp/a b.png")).toBe(true);
    expect(safeLocalPath("a.png")).toBe(false);
    expect(safeLocalPath("/dev/shm/a.png")).toBe(false);
    expect(safeLocalPath("/proc/a.png")).toBe(false);
    expect(safeLocalPath("/sys/a.png")).toBe(false);
    expect(safeLocalPath("/.//./sys/a.png")).toBe(false);
    expect(safeLocalPath("/tmp/../a.png")).toBe(false);
    expect(safeLocalPath("/tmp/a\\b.png")).toBe(false);
    expect(safeLocalPath("/tmp/a\nb.png")).toBe(false);
    expect(safeLocalPath("//host/a.png")).toBe(false);
    for (const c of [
      "\u0085",
      "\u009b",
      "\u009d",
      "\u061c",
      "\u200e",
      "\u200f",
      "\u2028",
      "\u2029",
      "\u202a",
      "\u202e",
      "\u2066",
      "\u2069",
    ])
      expect(safeLocalPath(`/tmp/a${c}b.png`)).toBe(false);
    for (const name of ["日本語.png", "שלום.png", "مرحبا.png", "é ü.png"])
      expect(safeLocalPath(`/tmp/${name}`)).toBe(true);
    expect(safeLocalPath("/developed/a.png")).toBe(true);
  });
});

describe("attachmentImages", () => {
  const png = {
    path: "/tmp/chart.png",
    isImage: true,
    scaled: { original_width: 1200, original_height: 600 },
  };
  const jpeg = { path: "/tmp/photo", isImage: true, media_type: "image/jpeg" };

  it("selects PNG and JPEG without replacing other attachments", () => {
    expect(
      attachmentImages({
        attachments: [png, jpeg, { path: "/tmp/report.pdf", isImage: false }],
      }),
    ).toMatchObject([
      { path: png.path, format: "png", size: { width: 1200, height: 600 } },
      { path: jpeg.path, format: "jpeg", size: null },
    ]);
  });

  it("skips attach-only, invalid, failed and unsupported attachments", () => {
    expect(attachmentImages({ display: "attach", attachments: [png] })).toEqual([]);
    expect(
      attachmentImages({
        attachments: [
          { ...png, upload_error: "too large" },
          { ...png, partial_error: "failed" },
          { ...png, pathValidated: false },
          { ...png, path: "chart.png" },
          { ...png, path: "/dev/chart.png" },
          { ...png, path: "//host/chart.png" },
          { ...png, media_type: "image/tiff" },
          { ...png, media_type: "constructor" },
        ],
      }),
    ).toEqual([]);
  });

  it("names an unsupported raster format as one to open instead", () => {
    expect(
      attachmentImages({
        attachments: [
          { path: "/tmp/a.webp", isImage: true },
          { path: "/tmp/b.gif", isImage: true, media_type: "image/gif" },
        ],
      }),
    ).toMatchObject([
      { path: "/tmp/a.webp", format: "webp" },
      { path: "/tmp/b.gif", format: "gif" },
    ]);
  });

  it("uses the upload UUID as content generation", () => {
    const [one, two] = attachmentImages({
      attachments: [
        { ...png, file_uuid: "one" },
        { ...png, file_uuid: "two" },
      ],
    });
    expect(one?.generation).toBeTypeOf("number");
    expect(one?.generation).not.toBe(two?.generation);
  });
});

describe("readJpeg", () => {
  it("requires JPEG bytes in an image/jpeg Read result", () => {
    const jpeg = (base64: string) => ({ type: "image", file: { type: "image/jpeg", base64 } });
    expect(readJpeg(jpeg(PNG))).toBeNull();
    expect(readJpeg(jpeg("/9j/4A=="))).toBe("/9j/4A==");
  });
});

describe("imageAlt", () => {
  it("names the file, and a name with a hidden character is not drawn", () => {
    expect(imageAlt("/tmp/日本語.png")).toBe("[image] 日本語.png");
    expect(imageAlt("/tmp/a\u009b31mb.png")).toBe("[image] image");
    expect(imageAlt("/tmp/a\u202eb.png")).toBe("[image] image");
  });
});

describe("replyLinks", () => {
  it("resolves relative links against cwd and keeps absolute ones", () => {
    expect(replyLinks("[a](shots/a.png) [b](/abs/b.jpg) [c](./c.webp)", "/repo/", 24)).toEqual([
      "/repo/shots/a.png",
      "/abs/b.jpg",
      "/repo/c.webp",
    ]);
  });

  it("skips bare paths, remote, unsafe and non-image links", () => {
    expect(
      replyLinks(
        "bare.png [r](https://a/x.jpg) [d](/dev/x.png) [u](../x.png) [t](notes.txt) [ok](ok.png)",
        "/repo",
        24,
      ),
    ).toEqual(["/repo/ok.png"]);
  });

  it("lists a file once, however it is spelled, in first-seen order", () => {
    expect(
      replyLinks("[b](b.png) [a](a.png) [a2](./a.png) [b2](/repo/b.png)", "/repo", 24),
    ).toEqual(["/repo/b.png", "/repo/a.png"]);
  });

  it("stops at max distinct files", () => {
    const links = Array.from({ length: 30 }, (_, i) => `[p](${i}.png)`).join(" ");
    expect(replyLinks(`[x](0.png) ${links}`, "/repo", 24)).toEqual(
      Array.from({ length: 24 }, (_, i) => `/repo/${i}.png`),
    );
    expect(replyLinks(links, "/repo", 2)).toEqual(["/repo/0.png", "/repo/1.png"]);
  });
});
