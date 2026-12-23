import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { picture } from "./picture.ts";
import type { Turn } from "@agents/testkit/harness.ts";
import { scenarios, slashCommand, type Scenario } from "@agents/testkit/scenario.ts";
import { gridLines, region } from "@agents/testkit/screen.ts";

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

/** An opener that writes the one argument it was given, as it arrived, to `opened.log`. */
const OPENER = `#!/bin/sh\nprintf 'argc=%s arg=%s\\n' "$#" "$1" >> "$(dirname "$0")/../opened.log"\nexit 0\n`;

/** `/images`, once the menu offers it, then a space so the typed command is what runs. */
const openSheet = [
  slashCommand("images", "Show the pictures of this session"),
  { type: " " },
  { press: "Enter" },
];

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
    thumbPress: {
      about: "a click on the folded thumbnail runs the platform opener with its original's path",
      from: "read",
      test: "steps",
      start: { bin: { "xdg-open": OPENER, open: OPENER } },
      steps: [
        { click: "[image] picture#1" },
        {
          run: async (s) => {
            const file = join(s.runDir, "opened.log");
            const want =
              /^argc=1 arg=\/.*\/a-very-long-directory-name\/with-several-levels\/picture#1-日本語\.png$/m;
            const deadline = Date.now() + 5000;
            for (;;) {
              const text = existsSync(file) ? readFileSync(file, "utf8") : "";
              if (want.test(text)) return;
              if (Date.now() > deadline)
                throw new Error(`opened.log has no line for the thumbnail; it holds:\n${text}`);
              await new Promise((r) => setTimeout(r, 100));
            }
          },
        },
      ],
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
    sheet: {
      about: "/images: one card for each of the session's two pictures, each with its original",
      setup,
      region: region.any(region.sidebar, region.box(), region.full),
      start: {
        hermetic: true,
        plugins: ["image-preview"],
        args: ["--settings", '{"showTurnDuration":false}'],
        env: { TERM: "xterm-ghostty", TERM_PROGRAM: "ghostty" },
        turns: [
          { toolCall: { name: "Read", arguments: { file_path: READ_WIDE } } },
          { toolCall: { name: "Read", arguments: { file_path: READ_SQUARE } } },
          { text: "both read" },
        ],
      },
      steps: [
        { type: "read both" },
        { press: "Enter" },
        { wait: "both read", timeout: 30_000 },
        ...openSheet,
        { wait: "2 of 2" },
        {
          run: async (s) => {
            const screen = await s.text();
            for (const name of ["[image] picture#1-日本語.png", "[image] extra.png"])
              if (rows(screen, name) < 1)
                throw new Error(`The sheet has no card for ${name}\n${screen}`);
            if (rows(screen, "Open original") < 3)
              throw new Error(`Each card should offer its original\n${screen}`);
          },
        },
      ],
      extreme: true,
    },
    sheetSeat: {
      about:
        "/images: Enter on a card seats that picture full with Open original, which opens its original; Escape returns to the sheet and the next one closes the pane",
      setup,
      region: region.any(region.sidebar, region.box(), region.full),
      start: {
        hermetic: true,
        plugins: ["image-preview"],
        args: ["--settings", '{"showTurnDuration":false}'],
        env: { TERM: "xterm-ghostty", TERM_PROGRAM: "ghostty" },
        bin: { "xdg-open": OPENER, open: OPENER },
        turns: [
          { toolCall: { name: "Read", arguments: { file_path: READ_WIDE } } },
          { toolCall: { name: "Read", arguments: { file_path: READ_SQUARE } } },
          { text: "both read" },
        ],
      },
      steps: [
        { type: "read both" },
        { press: "Enter" },
        { wait: "both read", timeout: 30_000 },
        ...openSheet,
        { wait: "2 of 2" },
        // The first card holds the focus when the sheet opens.
        { press: "Enter" },
        { wait: "Escape returns to the sheet" },
        {
          run: async (s) => {
            const screen = await s.text();
            if (!/Images\s+─+\s+1 of 2/.test(screen) || screen.includes("2 of 2"))
              throw new Error(`Expected the first picture alone, seated\n${screen}`);
            // The transcript's own link above, and the seated picture's.
            if (rows(screen, "Open original") !== 2)
              throw new Error(`Expected Open original on the seated picture\n${screen}`);
          },
        },
        { press: "Escape" },
        { wait: "2 pictures", timeout: 15_000 },
        {
          run: async (s) => {
            const screen = await s.text();
            if (screen.includes("Escape returns to the sheet"))
              throw new Error(`Escape left the seated picture up\n${screen}`);
            if (!screen.includes("2 of 2"))
              throw new Error(`The sheet did not come back\n${screen}`);
          },
        },
        { press: "Escape" },
        {
          run: async (s) => {
            const deadline = Date.now() + 5000;
            for (;;) {
              if (!(await s.text()).includes("2 of 2")) return;
              if (Date.now() > deadline) throw new Error("A second Escape left the pane open");
              await new Promise((r) => setTimeout(r, 100));
            }
          },
        },
        // Again, and this time Open original: the opener's stand-in logs the picture's path.
        ...openSheet,
        { wait: "2 of 2" },
        { press: "Enter" },
        { wait: "Escape returns to the sheet" },
        { press: "Enter" },
        {
          run: async (s) => {
            const file = join(s.runDir, "opened.log");
            const deadline = Date.now() + 5000;
            for (;;) {
              const text = existsSync(file) ? readFileSync(file, "utf8") : "";
              if (/^argc=1 arg=\/.*\.png$/m.test(text)) return;
              if (Date.now() > deadline)
                throw new Error(`opened.log has no line for the original; it holds:\n${text}`);
              await new Promise((r) => setTimeout(r, 100));
            }
          },
        },
      ],
    },
    sheetClose: {
      about: "Escape closes the images pane",
      from: "sheet",
      test: "steps",
      steps: [
        { press: "Escape" },
        {
          run: async (s) => {
            const deadline = Date.now() + 5000;
            for (;;) {
              if (!(await s.text()).includes("2 of 2")) return;
              if (Date.now() > deadline) throw new Error("Escape left the images pane open");
              await new Promise((r) => setTimeout(r, 100));
            }
          },
        },
      ],
    },
    sheetCloseSeated: {
      about: "Close on a seated picture closes the pane, where Escape only steps back to the sheet",
      from: "sheet",
      test: "steps",
      steps: [
        { press: "Enter" },
        { wait: "Escape returns to the sheet" },
        { click: "Close ×" },
        // Gone, and still gone: a close that only stepped back shows the sheet, with its own Close.
        { wait: "Close ×", gone: true },
        { sleep: 500 },
        {
          run: async (s) => {
            if ((await s.text()).includes("Close ×"))
              throw new Error("The images pane came back after Close");
          },
        },
      ],
    },
    sheetEmpty: {
      about: "/images in a session with no pictures says so, in the empty words",
      region: region.any(region.sidebar, region.box(), region.full),
      start: {
        hermetic: true,
        plugins: ["image-preview"],
        args: ["--settings", '{"showTurnDuration":false}'],
        env: { TERM: "xterm-ghostty", TERM_PROGRAM: "ghostty" },
        turns: [],
      },
      steps: [...openSheet, { wait: "No pictures yet" }],
    },
    chord: {
      about: "ctrl+x i at the prompt opens the same pane /images does",
      test: "steps",
      region: region.any(region.sidebar, region.box(), region.full),
      start: {
        hermetic: true,
        plugins: ["image-preview"],
        args: ["--settings", '{"showTurnDuration":false}'],
        env: { TERM: "xterm-ghostty", TERM_PROGRAM: "ghostty" },
        turns: [],
      },
      steps: [{ press: "Ctrl+x" }, { press: "i" }, { wait: "No pictures yet" }],
    },
  },
});
