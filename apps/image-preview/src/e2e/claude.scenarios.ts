import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import type { Turn } from "@agents/drive/lib/harness.ts";
import { scenarios, type Scenario } from "@agents/drive/lib/scenario.ts";
import { gridLines } from "@agents/drive/lib/screen.ts";

type Rgb = [number, number, number];

/**
 * A fixture picture: 8-bit RGB, no interlace, drawn as horizontal bands so every fixture has a
 * shape of its own as well as a name, and no binary sits in the repo.
 */
function picture(width: number, height: number, bands: Rgb[]): Buffer {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = bands[Math.min(bands.length - 1, Math.floor((y / height) * bands.length))]!;
      const at = y * (stride + 1) + 1 + x * 3;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
    }
  const chunk = (type: string, body: Buffer) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, "latin1");
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A 1x1 WebP: a raster Claude reads but the terminal cannot draw, so it offers its original. */
const WEBP = "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=";

/** Read through a relative path with wide characters, so the thumbnail's own name has to wrap. */
const READ_WIDE = "a-very-long-directory-name/with-several-levels/picture#1-日本語.png";
/** The second Read, which the folded group counts rather than draws. */
const READ_SQUARE = "extra.png";
/** The reply's two pictures: one wide, one tall, under a long relative path that has to wrap. */
const REPLY_WIDE = "result.png";
const REPLY_TALL = "reports/with-several-levels/again/deeper/picture-two.png";
/** The reply's third link: behind its expander, drawn as a name and a link, never as a picture. */
const REPLY_WEBP = "shots/render.webp";

const setup: Scenario["setup"] = (ctx) => {
  const write = (path: string, bytes: Buffer) => {
    const full = join(ctx.cwd, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, bytes);
  };
  write(
    READ_WIDE,
    picture(480, 270, [
      [58, 169, 159],
      [67, 133, 190],
      [206, 93, 151],
    ]),
  );
  write(
    READ_SQUARE,
    picture(300, 300, [
      [208, 162, 21],
      [32, 94, 166],
    ]),
  );
  write(
    REPLY_WIDE,
    picture(640, 360, [
      [135, 133, 128],
      [218, 216, 206],
    ]),
  );
  write(
    REPLY_TALL,
    picture(240, 480, [
      [175, 48, 41],
      [102, 128, 11],
      [36, 131, 123],
    ]),
  );
  write(REPLY_WEBP, Buffer.from(WEBP, "base64"));
};

/** The plugin's surface: the transcript above Claude's input box, without its empty tail. */
const throughGallery: Scenario["region"] = (grid) => {
  const lines = gridLines(grid);
  const input = lines.findIndex((line) => /^─{10,}$/.test(line));
  let h = input > 0 ? input : grid.length;
  while (h > 1 && lines[h - 1]!.trim() === "") h--;
  return { x: 0, y: 0, w: grid[0]?.length ?? 0, h };
};

/** How many rows of a screen contain `text`. */
const rows = (screen: string, text: string) =>
  screen.split("\n").filter((line) => line.includes(text)).length;

const turns: Turn[] = [
  { toolCall: { name: "Read", arguments: { file_path: READ_WIDE } } },
  { toolCall: { name: "Read", arguments: { file_path: READ_SQUARE } } },
  {
    text: `preview ready: [result](${REPLY_WIDE}), [the tall one](${REPLY_TALL}) and [the animation](${REPLY_WEBP})`,
  },
];

export default scenarios({
  plugin: "image-preview",
  harness: "claude",
  region: throughGallery,
  scenarios: {
    read: {
      about:
        "a folded Read group counts the image it hides; two reply pictures draw with their originals, a third waits behind the expander",
      setup,
      start: {
        hermetic: true,
        plugins: ["image-preview"],
        args: ["--settings", '{"showTurnDuration":false}'],
        // Identify the Ghostty backend. Its libghostty probe currently reports kittyGraphics=no,
        // so these screenshots exercise Image's alt fallback; plugin tests check the picture boxes.
        env: { TERM: "xterm-ghostty", TERM_PROGRAM: "ghostty" },
        turns,
      },
      steps: [
        { type: "show the preview" },
        { press: "Enter" },
        { wait: "Read 2 files" },
        {
          run: async (s) => {
            const screen = await s.text();
            if (rows(screen, "[image] picture#1-日本語.png") !== 1)
              throw new Error(`Expected the folded group's one thumbnail\n${screen}`);
            if (!screen.includes("+1 more"))
              throw new Error(`Expected the folded group to count what it hides\n${screen}`);
            if (rows(screen, "[image] extra.png"))
              throw new Error(`The folded group drew its second image\n${screen}`);
          },
        },
        { wait: "[image] picture-two.png", timeout: 20_000 },
        {
          run: async (s) => {
            const screen = await s.text();
            for (const name of ["result.png", "picture-two.png"])
              if (rows(screen, `[image] ${name}`) !== 1)
                throw new Error(`The reply did not draw ${name} once\n${screen}`);
            if (screen.includes("[image] render.webp"))
              throw new Error(`The reply drew a still it can only open\n${screen}`);
            if (!screen.includes("Show 1 more"))
              throw new Error(`Expected the reply's expander for its third link\n${screen}`);
            if (rows(screen, "Open original") !== 3)
              throw new Error(
                `Expected an original link for the thumbnail and both pictures\n${screen}`,
              );
          },
        },
        { resize: [70, 24] },
        { sleep: 500 },
        {
          run: async (s) => {
            const screen = await s.text();
            if (!screen.includes("❯")) throw new Error(`The prompt is gone at 70x24\n${screen}`);
            if (
              !["result.png", "picture-two.png"].some((name) => screen.includes(`[image] ${name}`))
            )
              throw new Error(`The narrow screen shows neither reply picture\n${screen}`);
            if (!screen.includes("Open original"))
              throw new Error(`The narrow screen drops the link to each original\n${screen}`);
          },
        },
        { resize: [160, 45] },
        { sleep: 300 },
      ],
      extreme: true,
    },
    expanded: {
      about:
        "Ctrl+O opens the Read group: one preview per Read, each with the link to its original",
      from: "read",
      steps: [
        { press: "Ctrl+o" },
        { wait: "[image] extra.png" },
        {
          run: async (s) => {
            const screen = await s.text();
            for (const name of ["[image] picture#1-日本語.png", "[image] extra.png"])
              if (rows(screen, name) !== 1)
                throw new Error(`Expected the opened group to draw ${name} once\n${screen}`);
            if (rows(screen, "Open original") < 2)
              throw new Error(`Expected a link to each Read image's original\n${screen}`);
            if (screen.includes("+1 more"))
              throw new Error(`The opened group still reads as folded\n${screen}`);
          },
        },
      ],
      extreme: true,
    },
    more: {
      about:
        "the reply's Show 1 more draws its third link where it stands, as a name and an Open original",
      from: "read",
      steps: [
        { click: "Show 1 more" },
        { wait: "[image] render.webp", timeout: 20_000 },
        {
          run: async (s) => {
            const screen = await s.text();
            for (const name of ["result.png", "picture-two.png", "render.webp"])
              if (!screen.includes(`[image] ${name}`))
                throw new Error(`Expected ${name} after the expander\n${screen}`);
            if (screen.includes("Show 1 more"))
              throw new Error(`The expander stayed after the last link\n${screen}`);
          },
        },
      ],
    },
  },
});
