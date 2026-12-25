import "./claude/sheet.test";
import "./claude/open.test";
import "./claude/replies.test";
import "./claude/media.test";
import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import { notice } from "@agents/kit-notice/terminal.ts";
import { paintLines } from "@agents/kit-core/paint/claude.tsx";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
const READ = { type: "image", file: { type: "image/png", base64: PNG, originalSize: 176 } };
const JPEG = { type: "image", file: { type: "image/jpeg", base64: "/9j/4A==" } };
const viewport = { columns: 120, rows: 45 };

function world(on: On, conversionFails = false, fileBytes = PNG, fileSize = 176) {
  const reads: string[] = [];
  const placed: string[] = [];
  on("session.cwd", () => ({ value: "/project" }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("turn.complete", (_, e) => ({ text: e.answer }));
  on("fs.stat", (_, e) => ({
    value: { kind: "file", size: fileSize, mtimeMs: 123, isLink: false, realPath: e.path },
  }));
  on("fs.read", (_, e) => {
    reads.push(e.path);
    return { value: { base64: e.path.endsWith(".jpg") ? JPEG.file.base64 : fileBytes } };
  });
  on("process.run", () => ({
    value: {
      exitCode: conversionFails ? 1 : 0,
      stdout: `data:image/png;base64,${PNG}`,
      stderr: "",
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }));
  on("ui.place", (_, e) => {
    placed.push(e.id);
    return { value: { isPlaced: true, requestId: e.id } };
  });
  on("ui.render", ($, e) => {
    return paintLines(
      $.ui.resolve(e),
      notice({ text: `host ${e.component}`, width: 80, status: "text" }),
    );
  });
  return { reads, placed };
}

const call = (id: string, output: unknown, isRunning = false) => ({
  tool_use_id: id,
  tool: "Read",
  input: { file_path: `${id}.png` },
  isRunning,
  isErrored: false,
  isInterrupted: false,
  output,
});

/** The names of the pictures `/images` has a card for, in the order it shows them. */
async function sheetAlts($: Engine) {
  const pane = await $.ui.mount({
    plugin: "image-preview",
    component: "Pane",
    requestId: "images",
    surface: "terminal",
    viewport,
    props: {
      title: "Images",
      isFocused: true,
      bodyColumns: 80,
      placement: "dock",
      scroll: { offset: 0, bodyRows: 40 },
      view: {},
    },
  });
  const alts = (await pane.findAll({ type: "Image" })).map((image) => image.props.alt);
  await pane.unmount();
  return alts;
}

test("standalone Read grows with the terminal viewport; Desktop draws png bytes, VS Code stays native", async ($, on) => {
  world(on);
  for (const [surface, columns, rows] of [
    ["terminal", 70, 24],
    ["terminal", 240, 80],
    ["desktop", 120, 45],
    ["vscode", 120, 45],
  ] as const) {
    const ui = await $.ui.mount({
      plugin: "image-preview",
      component: "ToolResult",
      surface,
      viewport: { columns, rows },
      props: { ...call("read", READ) },
    });
    const image = await ui.find({ type: "Image" });
    if (surface === "terminal") {
      expect(image?.props).toMatchObject({
        source: { png: PNG },
        columns: columns === 70 ? 64 : 236,
      });
    } else if (surface === "desktop") {
      expect(image?.props).toMatchObject({
        source: { png: PNG },
        columns: 116,
        alt: "[image] image.png",
      });
      expect(image?.props).not.toHaveProperty("source.file");
      expect(await ui.find({ type: "Link" })).toBeUndefined();
      expect(await ui.find({ type: "Button" })).toBeUndefined();
    } else {
      expect(image).toBeUndefined();
      expect(await ui.find({ type: "Text", text: "host ToolResult" })).toBeDefined();
    }
    await ui.unmount();
  }
});

const sent = (id: string) => ({
  ...call(id, {
    caption: "Two pictures",
    attachments: [
      { path: "/tmp/one.png", isImage: true },
      { path: "/tmp/two.png", isImage: true },
    ],
  }),
  tool: "SendUserFile",
});

test("Desktop draws a sent PNG file from its bytes and not as a file", async ($, on) => {
  world(on);
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "desktop",
    viewport,
    props: sent("send"),
  });
  const images = await ui.findAll({ type: "Image" });
  expect(images).toHaveLength(2);
  for (const image of images) expect(image.props).toMatchObject({ source: { png: PNG } });
  expect(await ui.find({ type: "Link" })).toBeUndefined();
  await ui.unmount();
});

test("Desktop never reads a PNG whose size passes 2 MiB: its alt stands in", async ($, on) => {
  const w = world(on, false, PNG, 5 * 1024 * 1024);
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "desktop",
    viewport,
    props: sent("huge"),
  });
  expect(await ui.findAll({ type: "Image" })).toHaveLength(0);
  expect(await ui.find({ type: "Text", text: "[image] one.png" })).toBeDefined();
  expect(w.reads).toEqual([]);
  await ui.unmount();
});

test("Desktop reads a sent PNG's bytes once, however often the result redraws", async ($, on) => {
  const w = world(on);
  const props = sent("again");
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "desktop",
    viewport,
    props,
  });
  expect(await ui.findAll({ type: "Image" })).toHaveLength(2);
  const first = w.reads.length;
  await ui.redraw(props);
  expect(await ui.findAll({ type: "Image" })).toHaveLength(2);
  expect(w.reads).toHaveLength(first);
  await ui.unmount();
});

test("Desktop looks at no more than 12 attachments, counts the rest and reads none again on a redraw", async ($, on) => {
  const w = world(on);
  const props = {
    ...call("many", {
      caption: "Twenty",
      attachments: Array.from({ length: 20 }, (_, i) => ({
        path: `/tmp/p${i}.png`,
        isImage: true,
      })),
    }),
    tool: "SendUserFile",
  };
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "desktop",
    viewport,
    props,
  });
  expect(await ui.findAll({ type: "Image" })).toHaveLength(12);
  expect(await ui.find({ type: "Text", text: "+8 more" })).toBeDefined();
  expect(new Set(w.reads).size).toBeLessThanOrEqual(12);
  const first = w.reads.length;
  await ui.redraw(props);
  expect(w.reads).toHaveLength(first);
  await ui.unmount();
});

test("Desktop falls back to the alt when a tree's pictures pass 2 MiB", async ($, on) => {
  // The PNG's header, then padding: 1.2 MiB of bytes each, so two pass 2 MiB and one does not.
  world(on, false, PNG.replace(/=+$/, "") + "A".repeat(1.6 * 1024 * 1024));
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "desktop",
    viewport,
    props: sent("big"),
  });
  expect(await ui.findAll({ type: "Image" })).toHaveLength(0);
  expect(await ui.find({ type: "Text", text: "[image] one.png" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "[image] two.png" })).toBeDefined();
  await ui.unmount();
});

test("a folded Read group is left to Claude, and its pictures are kept for /images", async ($, on) => {
  world(on);
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolGroup",
    surface: "terminal",
    viewport,
    props: {
      calls: [call("one", READ), call("two", JPEG), call("running", READ, true), call("text", {})],
      isActive: false,
      isExpanded: false,
    },
  });
  expect(await ui.find({ type: "Text", text: "host ToolGroup" })).toBeDefined();
  expect(await ui.find({ type: "Image" })).toBeUndefined();
  expect(await ui.find({ type: "Link" })).toBeUndefined();
  await ui.unmount();
  expect(await sheetAlts($)).toEqual(["[image] one.png", "[image] two.png"]);
});

test("a folded Read group of more pictures than /images keeps leaves it the newest", async ($, on) => {
  world(on);
  const texts = Array.from({ length: 13 }, (_, i) => call(`text-${i}`, { type: "text" }));
  const pictures = Array.from({ length: 14 }, (_, i) => call(`p${i}`, READ));
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolGroup",
    surface: "terminal",
    viewport,
    props: { calls: [...texts, ...pictures], isActive: false, isExpanded: false },
  });
  await ui.unmount();
  const newest = Array.from({ length: 12 }, (_, i) => `[image] p${i + 2}.png`);
  expect(await sheetAlts($)).toEqual(newest);
  // Opening the group draws every picture: the oldest do not come back as the newest.
  for (const props of pictures)
    for (const component of ["ToolUse", "ToolResult"] as const) {
      const row = await $.ui.mount({
        plugin: "image-preview",
        component,
        surface: "terminal",
        viewport,
        props,
      });
      await row.unmount();
    }
  expect(await sheetAlts($)).toEqual(newest);
});

test("expanded JPEG uses the same ToolResult path as standalone Read", async ($, on) => {
  world(on);
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "terminal",
    viewport,
    props: { ...call("jpeg", JPEG), isExpanded: true },
  });
  expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
  expect((await ui.find({ type: "Image" }))?.props).toMatchObject({
    source: { png: PNG },
    alt: "[image] image.jpg",
  });
  await ui.unmount();
});

test("a resumed JPEG Read with no converter keeps a link to the original", async ($, on) => {
  world(on, true);
  const props = call("replayed", JPEG);
  props.input.file_path = "a photo.jpg";
  const row = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolUse",
    surface: "terminal",
    viewport,
    props,
  });
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "terminal",
    viewport,
    props,
  });
  expect(await ui.find({ type: "Image" })).toBeUndefined();
  expect((await ui.find({ type: "Link" }))?.props).toMatchObject({
    href: "file:///project/a%20photo.jpg",
  });
  await ui.unmount();
  await row.unmount();
});

test("sent previews extend the native result without replacing attachments", async ($, on) => {
  const w = world(on);
  const output = {
    caption: "Two pictures and a CSV",
    attachments: [
      { path: "/tmp/chart.png", isImage: true },
      { path: "/tmp/photo.jpg", isImage: true },
      { path: "/tmp/data.csv", isImage: false },
    ],
  };
  const props = { ...call("send", output), tool: "SendUserFile" };
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "terminal",
    viewport,
    props,
  });
  expect(await ui.find({ type: "Text", text: "host ToolResult" })).toBeDefined();
  expect(await ui.findAll({ type: "Image" })).toHaveLength(2);
  await ui.redraw(props);
  expect(w.reads).toEqual(["/tmp/chart.png", "/tmp/photo.jpg"]);
  await ui.redraw({ ...props, output: { ...output, display: "attach" } });
  expect(await ui.findAll({ type: "Image" })).toHaveLength(0);
  await ui.unmount();
});
