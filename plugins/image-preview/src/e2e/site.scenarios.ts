import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import type { Turn } from "@agents/testkit/harness.ts";
import { slashCommand, type Step } from "@agents/testkit/scenario.ts";
import { site, type SiteScenario } from "@agents/testkit/site.ts";

type Rgb = [number, number, number];

/** The fixture picture: 8-bit RGB, no interlace, written byte by byte so no binary sits in the repo. */
function png(width: number, height: number, pixel: (x: number, y: number) => Rgb): Buffer {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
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

/** Eight weeks of signups: the run the report covers, and the eight weeks before it. */
const WEEKS = [42, 55, 49, 63, 71, 68, 84, 96];
const EARLIER = [38, 41, 36, 44, 40, 47, 43, 42];

/**
 * A bar chart of weekly signups, in the site's own palette: a picture with a shape to read. `strip`
 * is a low one, so two of them and the reply that links them fit one screen.
 */
const signups = (values = WEEKS, strip = false) => {
  const width = 640;
  const height = strip ? 160 : 360;
  const [left, right, top, bottom] = strip ? [56, 24, 20, 20] : [56, 24, 40, 44];
  const floor = 24;
  const ceiling = 100;
  const chartWidth = width - left - right;
  const chartHeight = height - top - bottom;
  const bar = chartWidth / values.length;
  const yOf = (value: number) =>
    top + chartHeight - Math.round(((value - floor) / (ceiling - floor)) * chartHeight);
  const bars = ["#3AA99F", "#4385BE", "#CE5D97", "#D0A215"];
  return png(width, height, (x, y) => {
    const grid =
      y >= top && y <= top + chartHeight && (top + chartHeight - y) % (chartHeight / 4) < 1;
    const axis = x === left - 1 && y >= top && y <= top + chartHeight + 1;
    const base = y === top + chartHeight + 1 && x >= left && x <= width - right;
    if (axis || base) return [135, 133, 128];
    if (grid) return [226, 222, 209];
    const i = Math.floor((x - left) / bar);
    if (x >= left && x < width - right && i >= 0 && i < values.length) {
      const inner = bar * 0.62;
      const start = left + i * bar + (bar - inner) / 2;
      const column = yOf(values[i]!);
      if (x >= start && x < start + inner && y >= column && y <= top + chartHeight) {
        const shade = bars[i % bars.length]!;
        const edge = y - column < 3 || x - start < 1;
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(shade.slice(at, at + 2), 16)) as Rgb;
        // Darker inside its edge, and never below black: a channel that wraps reads as another hue.
        return edge ? [r, g, b] : [Math.max(0, r - 28), Math.max(0, g - 28), Math.max(0, b - 24)];
      }
    }
    // A little texture, so the picture does not read as a flat block of colour.
    const noise = ((x * 7 + y * 13) % 5) - 2;
    return [247 + noise, 245 + noise, 238 + noise];
  });
};

const CHART = "reports/signups.png";
const setup: SiteScenario["setup"] = (ctx) => {
  const path = join(ctx.cwd, CHART);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, signups());
};

const turns: Turn[] = [
  {
    text: "I'll look at the report the export script wrote.",
    toolCall: { name: "Read", arguments: { file_path: CHART } },
  },
  {
    text: "Signups climbed from 42 to 96 over the eight weeks, with the steepest run over the last two: the referral banner went live in week seven.",
  },
];

const ASK = "What do the signups look like?";

/** Two charts a reply links, so the plugin draws them side by side under it. */
const BEFORE = "reports/before.png";
const AFTER = "reports/after.png";
const pair: SiteScenario["setup"] = (ctx) => {
  mkdirSync(join(ctx.cwd, "reports"), { recursive: true });
  writeFileSync(join(ctx.cwd, BEFORE), signups(EARLIER, true));
  writeFileSync(join(ctx.cwd, AFTER), signups(WEEKS, true));
};
/** Each picture takes the width, so two of them and their reply need a taller terminal. */
const PAIR: [number, number] = [120, 54];
const COMPARE = "Compare signups before and after the banner";
const linked: Turn[] = [
  {
    text: `Signups sat near 40 a week [before the banner](${BEFORE}) and more than doubled in the eight weeks [after it](${AFTER}).`,
  },
];
const COMPARED = "more than doubled";

const claudeLinked = {
  hermetic: true,
  plugins: ["image-preview"],
  turns: linked,
  env: { CLAUDE_CODE_FORCE_TERMINAL_IMAGES: "1" },
};
/** pi is told the terminal draws Kitty graphics, which the capture's own terminal then does. */
const piLinked = {
  hermetic: true,
  plugins: ["image-preview"],
  turns: linked,
  env: { PI_IMAGE_PROTOCOL: "kitty" },
};

/** Two charts Claude reads in one session, which `/images` then has a card for each of. */
const EARLIER_CHART = "reports/earlier.png";
const both: SiteScenario["setup"] = (ctx) => {
  mkdirSync(join(ctx.cwd, "reports"), { recursive: true });
  writeFileSync(join(ctx.cwd, CHART), signups());
  writeFileSync(join(ctx.cwd, EARLIER_CHART), signups(EARLIER));
};
const READ_BOTH = "How do the signups compare with the weeks before?";
const claudeBoth = {
  hermetic: true,
  plugins: ["image-preview"],
  turns: [
    { toolCall: { name: "Read", arguments: { file_path: CHART } } },
    { toolCall: { name: "Read", arguments: { file_path: EARLIER_CHART } } },
    { text: "They sat near 40 a week before, and climbed to 96 after." },
  ] satisfies Turn[],
  args: ["--allowedTools", "Read"],
  env: { CLAUDE_CODE_FORCE_TERMINAL_IMAGES: "1" },
};
/** Both charts read, then `/images`: the pane with a card for each. */
const sheetOpen: Step[] = [
  { type: READ_BOTH },
  { press: "Enter" },
  { wait: "climbed to 96", timeout: 30_000 },
  slashCommand("images", "Show the pictures of this session"),
  { type: " " },
  { press: "Enter" },
  { wait: "2 of 2", timeout: 20_000 },
];

export default site({
  plugin: "image-preview",
  demo: [
    {
      caption:
        "Claude Code previews the pictures Claude links in a reply, each with a link to its original.",
      capture: "kitty",
      project: "growth-report",
      size: PAIR,
      setup: pair,
      start: claudeLinked,
      // The recording holds only the pictures drawn after it starts, so it starts before the first.
      prepare: [{ type: COMPARE }],
      steps: [
        { press: "Enter" },
        { wait: COMPARED, timeout: 20_000 },
        { wait: "Open original", timeout: 20_000 },
        { sleep: 5000 },
      ],
    },
    {
      harness: "pi",
      caption:
        "pi previews the pictures a reply links under the reply, each with a link to its original.",
      capture: "kitty",
      project: "growth-report",
      setup: pair,
      start: piLinked,
      prepare: [{ type: COMPARE }],
      steps: [
        { press: "Enter" },
        { wait: COMPARED, timeout: 20_000 },
        { wait: "Open original", timeout: 20_000 },
        { sleep: 5000 },
      ],
    },
  ],
  stills: {
    read: {
      caption:
        "Ctrl+O shows each picture Claude read, fitted to the terminal, with Open original for the source file.",
      capture: "kitty",
      project: "growth-report",
      // Tall enough for the whole picture above the answer.
      size: [120, 50],
      setup,
      start: {
        hermetic: true,
        plugins: ["image-preview"],
        turns,
        args: ["--allowedTools", "Read"],
        env: { CLAUDE_CODE_FORCE_TERMINAL_IMAGES: "1" },
      },
      steps: [
        { type: ASK },
        { press: "Enter" },
        { wait: "steepest run", timeout: 20_000 },
        { press: "Ctrl+o" },
        { wait: "Open original", timeout: 20_000 },
      ],
    },
    linked: {
      caption:
        "Pictures Claude links in a reply are drawn under it at the terminal's width, each with Open original for the source file.",
      capture: "kitty",
      project: "growth-report",
      size: PAIR,
      setup: pair,
      start: claudeLinked,
      steps: [
        { type: COMPARE },
        { press: "Enter" },
        { wait: COMPARED, timeout: 20_000 },
        { wait: "Open original", timeout: 20_000 },
      ],
    },
    images: {
      caption:
        "/images, or ctrl+x i, opens a pane with a card for each picture Claude read, sent or linked, each with a link to its original.",
      capture: "kitty",
      project: "growth-report",
      // Tall enough that both cards show whole.
      size: [120, 44],
      setup: both,
      start: claudeBoth,
      steps: sheetOpen,
    },
    picture: {
      caption:
        "Enter or a click on a card shows that picture alone, with Open original; Escape goes back to the cards.",
      capture: "kitty",
      project: "growth-report",
      setup: both,
      start: claudeBoth,
      steps: [...sheetOpen, { press: "Enter" }, { wait: "Escape returns to the sheet" }],
    },
    pi: {
      caption:
        "In pi the first two linked pictures are previewed beneath the reply; ctrl+o shows the rest.",
      harness: "pi",
      capture: "kitty",
      project: "growth-report",
      setup: pair,
      start: piLinked,
      steps: [
        { type: COMPARE },
        { press: "Enter" },
        { wait: COMPARED, timeout: 20_000 },
        { wait: "Open original", timeout: 20_000 },
      ],
    },
  },
});
