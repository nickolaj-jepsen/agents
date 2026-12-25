import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import { paintLines } from "@agents/kit-core/paint/claude.tsx";
import { notice } from "@agents/kit-notice/terminal.ts";
import { DETACH } from "@agents/launch/apps.ts";

declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown;

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
const READ = { type: "image", file: { type: "image/png", base64: PNG, originalSize: 176 } };

const group = (id: string, path: string) => ({
  calls: [
    {
      tool_use_id: id,
      tool: "Read",
      input: { file_path: path },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
      output: READ,
    },
  ],
  isActive: false,
  isExpanded: false,
});

type Opened = { id: string; closeOnEscape?: boolean; focus?: boolean };

function world(on: On, opened: Opened[], runs: string[][]) {
  on("fs.stat", (_, e) => ({
    value: { kind: "file", size: 176, mtimeMs: 1, isLink: false, realPath: e.path },
  }));
  on("session.cwd", () => ({ value: "/project" }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("ui.open", (_$, e) => {
    opened.push(e as unknown as Opened);
    return { value: { isPlaced: true } };
  });
  on("process.run", (_, e) => {
    const argv = (e as unknown as { argv: string[] }).argv;
    if (argv[0] !== "uname") runs.push(argv);
    return {
      value: {
        exitCode: 0,
        stdout: argv[0] === "uname" ? "Linux\n" : "",
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
}

const PANE = {
  plugin: "image-preview",
  component: "Pane",
  requestId: "images",
  surface: "terminal",
  viewport: { columns: 120, rows: 45 },
  props: {
    title: "Images",
    isFocused: true,
    bodyColumns: 80,
    placement: "dock",
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const;

const COMMAND = {
  command: "images",
  args: "",
  origin: { kind: "composer" },
  presentation: { isFullscreen: false, columns: 160 },
} as const;

test("/images opens a focused pane that Escape closes", async ($, on) => {
  const opened: Opened[] = [];
  world(on, opened, []);
  await $.command.run(COMMAND);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatchObject({ id: "images", focus: true, closeOnEscape: true });
});

test("a session with no pictures shows the empty words, and no card", async ($, on) => {
  world(on, [], []);
  const ui = await $.ui.mount(PANE);
  expect(await ui.find({ text: /No pictures yet/ })).toBeDefined();
  expect(await ui.find({ type: "Button", text: /Open original/ })).toBeUndefined();
  await ui.unmount();
});

async function drawOne($: Engine, id: string, path: string) {
  const g = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolGroup",
    surface: "terminal",
    viewport: { columns: 120, rows: 45 },
    props: group(id, path),
  });
  await g.unmount();
}

async function drawTwo($: Engine) {
  for (const [id, path] of [
    ["one", "/tmp/one.png"],
    ["two", "/tmp/two.png"],
  ] as const) {
    const g = await $.ui.mount({
      plugin: "image-preview",
      component: "ToolGroup",
      surface: "terminal",
      viewport: { columns: 120, rows: 45 },
      props: group(id, path),
    });
    await g.unmount();
  }
}

test("each picture of a folded Read group is a card, and a press on one seats it without opening anything", async ($, on) => {
  const runs: string[][] = [];
  world(on, [], runs);
  await drawTwo($);
  const ui = await $.ui.mount(PANE);
  expect(await ui.find({ text: /2 of 2/ })).toBeDefined();
  await ui.press({ key: "open:1" });
  await new Promise((r) => setTimeout(r, 50));
  expect(runs).toEqual([]);
  await ui.unmount();
});

test("a seated picture draws full with Open original, which opens that picture's original only", async ($, on) => {
  const runs: string[][] = [];
  world(on, [], runs);
  await drawTwo($);
  const ui = await $.ui.mount(PANE);
  await ui.press({ key: "open:1" });
  expect(await ui.find({ text: /Images .*2 of 2/ })).toBeDefined();
  expect(await ui.find({ text: /Escape returns to the sheet/ })).toBeDefined();
  expect(await ui.find({ text: /1 of 2/ })).toBeUndefined();
  expect(await ui.find({ type: "Button", text: /Open original/ })).toBeDefined();
  await ui.press({ key: "original" });
  await new Promise((r) => setTimeout(r, 50));
  expect(runs).toEqual([[...DETACH, "xdg-open", "/tmp/two.png"]]);
  await ui.unmount();
});

test("a seated picture stays the one seated when the list shifts under it, and the sheet shows when it is gone", async ($, on) => {
  const runs: string[][] = [];
  world(on, [], runs);
  await drawTwo($);
  let ui = await $.ui.mount(PANE);
  await ui.press({ key: "open:1" });
  expect(await ui.find({ text: /Images .*2 of 2/ })).toBeDefined();
  // Eleven more: twelve are kept, so the first falls out and the seated one moves up a place.
  for (let i = 0; i < 11; i++) await drawOne($, `n${i}`, `/tmp/n${i}.png`);
  // A redraw: the pane is drawn again from what the mod holds.
  await ui.unmount();
  ui = await $.ui.mount(PANE);
  expect(await ui.find({ text: /Images .*1 of 12/ })).toBeDefined();
  await ui.press({ key: "original" });
  await new Promise((r) => setTimeout(r, 50));
  expect(runs).toEqual([[...DETACH, "xdg-open", "/tmp/two.png"]]);
  // One more drops the seated picture: the sheet is back.
  await drawOne($, "n11", "/tmp/n11.png");
  await ui.unmount();
  ui = await $.ui.mount(PANE);
  expect(await ui.find({ text: /Escape returns to the sheet/ })).toBeUndefined();
  expect(await ui.find({ text: /Images .*12 pictures/ })).toBeDefined();
  await ui.unmount();
});

test("a picture with no file (an MCP screenshot) is a card too: a press seats it, with no Open original", async ($, on) => {
  const runs: string[][] = [];
  world(on, [], runs);
  on("ui.render", { component: "ToolResult" }, ($, e) =>
    paintLines($.ui.resolve(e), notice({ text: "host", width: 80, status: "text" })),
  );
  const shot = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "terminal",
    viewport: { columns: 120, rows: 45 },
    props: {
      tool_use_id: "shot-1",
      tool: "mcp__shot__shot",
      output: [{ type: "image", mimeType: "image/png", data: PNG }],
      isErrored: false,
    },
  });
  await shot.unmount();
  const ui = await $.ui.mount(PANE);
  const keys = async () =>
    (await ui.findAll({ type: "Button" })).map((b) => String(b.props.hit ?? b.props.key ?? ""));
  expect(await keys()).toContain("open:0");
  await ui.press({ key: "open:0" });
  expect(await ui.find({ text: /Escape returns to the sheet/ })).toBeDefined();
  expect(await ui.find({ type: "Button", text: /Open original/ })).toBeUndefined();
  expect(await ui.find({ text: /Images .*1 of 1/ })).toBeDefined();
  await ui.unmount();
  expect(runs).toEqual([]);
});
