/**
 * `media.tsx`'s two kinds of picture, drawn as Claude Code's terminal draws them: a pasted image
 * under the row of the prompt it came with, and the image blocks of an MCP tool's result under its
 * row. The engine's own row is kept above each, every other payload leaves its row untouched, and a
 * paste is bound to its own row by the row's id rather than by the prompt's words.
 *
 * Runs in `claude.test.tsx`, which imports this file: the kit loads the mod once per test.
 */
import type { On, RenderSurface } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { TestBody } from "claude-code/testing";
import { notice } from "@agents/kit-notice/terminal.ts";
import { paintLines } from "@agents/kit-core/paint/claude.tsx";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
/** A second picture whose bytes are its own, as another paste's would be. */
const OTHER =
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAI0lEQVR42mNkYPjPwMDAwMDAxMDAwMDAxMDAwMDAxMDAAAAA6gAB0lq3SgAAAABJRU5ErkJggg==";
const JPEG = "/9j/4A==";
const viewport = { columns: 120, rows: 45 };

/** One block of an MCP image result, in the shape a server's content list arrives in. */
const sdkImage = (data = PNG) => ({
  type: "image",
  source: { type: "base64", media_type: "image/png", data },
});
/** The same as a bare MCP block, with its type beside its bytes. */
const bareImage = (mimeType = "image/png", data = PNG) => ({ type: "image", mimeType, data });

/** What the mod asked of the engine, and what the host would draw where it leaves a site alone. */
function world(on: On, options: { conversionFails?: boolean } = {}) {
  /** Each conversion the mod asked for. */
  const conversions: string[] = [];
  on("session.surfaces", () => ({ value: ["terminal"] }));
  // The kit's own bottom for `session.append`: it keeps a row as a session stores one.
  mock.session(on);
  on("process.run", () => {
    conversions.push("jpeg");
    return {
      value: {
        exitCode: options.conversionFails ? 1 : 0,
        stdout: `data:image/png;base64,${PNG}`,
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("ui.render", ($, e) =>
    paintLines($.ui.resolve(e), notice({ text: `host ${e.component}`, width: 80, status: "text" })),
  );
  return { conversions };
}

/** What a test's `$` is, for the helpers that raise events on it. */
type Engine = Parameters<TestBody>[0];

/** The row of one append, as `session.append` is raised for it. */
type Row = Parameters<Engine["session"]["append"]>[0];

/** The row of a message as its surface draws it, and of a tool result. */
const message = (requestId: string, text = "what is this", surface: RenderSurface = "terminal") =>
  ({
    plugin: "image-preview",
    component: "UserMessage",
    surface,
    requestId,
    viewport,
    props: { text, origin: { kind: "composer" }, isExpanded: true },
  }) as const;

const result = (tool: string, output: unknown, id = "call-1") =>
  ({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "terminal",
    viewport,
    props: { tool_use_id: id, tool, output, isErrored: false },
  }) as const;

/** The person's prompt as the session appends it, carrying whatever blocks the prompt held. */
async function append(
  $: Engine,
  uuid: string,
  content: Row["message"]["content"] = [{ type: "text", text: "what is this" }],
  door: Row["door"] = "prompt",
) {
  return $.session.append({
    message: { type: "user", content },
    door,
    origin: { kind: "composer" },
    uuid,
  });
}

/** One row of a prompt that pasted one picture of these bytes. */
const pasted = (data: string): Row["message"]["content"] => [
  { type: "text", text: "what is this" },
  { type: "image", source: { type: "base64", media_type: "image/png", data } },
];

test("a pasted picture draws under its prompt's row, which the engine still draws", async ($, on) => {
  world(on);
  await append($, "row-1", pasted(PNG));
  const ui = await $.ui.mount(message("row-1"));
  expect(await ui.find({ type: "Text", text: "host UserMessage" })).toBeDefined();
  const images = await ui.findAll({ type: "Image" });
  expect(images).toHaveLength(1);
  expect(images[0]?.props).toMatchObject({ source: { png: PNG }, alt: "[image] pasted image" });
  // Drawn again, the row reads what it holds: no second read of anything.
  await ui.redraw(message("row-1").props);
  expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
  await ui.unmount();
});

test("two prompts that read alike keep their own picture", async ($, on) => {
  world(on);
  await append($, "row-1", pasted(PNG));
  await append($, "row-2", pasted(OTHER));

  const first = await $.ui.mount(message("row-1"));
  expect((await first.find({ type: "Image" }))?.props).toMatchObject({ source: { png: PNG } });
  await first.unmount();
  const second = await $.ui.mount(message("row-2"));
  const images = await second.findAll({ type: "Image" });
  expect(images).toHaveLength(1);
  expect(images[0]?.props).toMatchObject({ source: { png: OTHER } });
  await second.unmount();
});

test("a prompt of words, a row other than the person's, and an agent's keep the engine's row", async ($, on) => {
  world(on);
  await append($, "row-words");
  const words = await $.ui.mount(message("row-words", "just words"));
  expect(await words.find({ type: "Text", text: "host UserMessage" })).toBeDefined();
  expect(await words.find({ type: "Image" })).toBeUndefined();
  await words.unmount();

  // A row the engine injected beside the conversation is no prompt of the person's.
  await append($, "row-attachment", pasted(PNG), "attachment");
  const attachment = await $.ui.mount(message("row-attachment"));
  expect(await attachment.find({ type: "Image" })).toBeUndefined();
  await attachment.unmount();

  // A subagent's conversation keeps its own rows; a terminal draws none of them.
  await $.session.append({
    message: { type: "user", content: pasted(PNG) },
    door: "prompt",
    origin: { kind: "composer" },
    uuid: "row-agent",
    agentId: "a1",
  });
  const agent = await $.ui.mount(message("row-agent"));
  expect(await agent.find({ type: "Image" })).toBeUndefined();
  await agent.unmount();
});

test("a JPEG paste is converted once and drawn as the PNG the terminal takes", async ($, on) => {
  const w = world(on);
  await append($, "row-1", [
    { type: "image", source: { type: "base64", media_type: "image/jpeg", data: JPEG } },
  ]);
  // Storing the row costs no conversion: the picture is made when the row is drawn.
  expect(w.conversions).toHaveLength(0);
  const ui = await $.ui.mount(message("row-1"));
  expect((await ui.find({ type: "Image" }))?.props).toMatchObject({ source: { png: PNG } });
  expect(w.conversions).toHaveLength(1);
  // The row drawn again converts nothing more.
  await ui.redraw(message("row-1").props);
  expect(w.conversions).toHaveLength(1);
  await ui.unmount();
});

test("a paste the terminal cannot draw leaves its row as the engine draws it", async ($, on) => {
  const w = world(on, { conversionFails: true });
  await append($, "row-webp", [
    { type: "image", source: { type: "base64", media_type: "image/webp", data: PNG } },
  ]);
  await append($, "row-jpeg", [
    { type: "image", source: { type: "base64", media_type: "image/jpeg", data: JPEG } },
  ]);
  for (const id of ["row-webp", "row-jpeg"]) {
    const ui = await $.ui.mount(message(id));
    expect(await ui.find({ type: "Image" })).toBeUndefined();
    expect(await ui.find({ type: "Text", text: "host UserMessage" })).toBeDefined();
    await ui.unmount();
  }
  expect(w.conversions).toHaveLength(1);
});

test("a paste past the bytes a picture is drawn from, or of no picture at all, is left out", async ($, on) => {
  world(on);
  // Inline bytes are capped, so a payload past it is no picture to draw, however its header reads.
  await append($, "row-big", pasted(`${PNG}${"A".repeat(3 * 1024 * 1024)}`));
  await append($, "row-garbage", pasted("not base64 at all"));
  for (const id of ["row-big", "row-garbage"]) {
    const ui = await $.ui.mount(message(id));
    expect(await ui.find({ type: "Image" })).toBeUndefined();
    expect(await ui.find({ type: "Text", text: "host UserMessage" })).toBeDefined();
    await ui.unmount();
  }
});

test("a paste holds for the terminal, and another surface keeps the engine's row", async ($, on) => {
  world(on);
  await append($, "row-1", pasted(PNG));
  const desktop = await $.ui.mount(message("row-1", "what is this", "desktop"));
  expect(await desktop.find({ type: "Image" })).toBeUndefined();
  expect(await desktop.find({ type: "Text", text: "host UserMessage" })).toBeDefined();
  await desktop.unmount();
});

test("an MCP result's image block draws under its row, its text blocks untouched", async ($, on) => {
  world(on);
  const output = [
    sdkImage(),
    { type: "text", text: "[Image: source: /tmp/mcp-shot-blob-1.png]" },
    { type: "text", text: "captured 64x36" },
  ];
  const ui = await $.ui.mount(result("mcp__shot__shot", output));
  expect(await ui.find({ type: "Text", text: "host ToolResult" })).toBeDefined();
  const images = await ui.findAll({ type: "Image" });
  // One picture: the row is the engine's, and the bytes are drawn once.
  expect(images).toHaveLength(1);
  expect(images[0]?.props).toMatchObject({ source: { png: PNG }, alt: "[image] tool output" });
  await ui.unmount();
});

test("an MCP result draws four pictures and counts the rest of its blocks", async ($, on) => {
  world(on);
  const output = [
    ...Array.from({ length: 5 }, () => bareImage()),
    { type: "resource", resource: { mimeType: "image/png", blob: PNG } },
    { type: "text", text: "six shots" },
  ];
  const ui = await $.ui.mount(result("mcp__shot__many", output));
  expect(await ui.findAll({ type: "Image" })).toHaveLength(4);
  expect(await ui.find({ type: "Text", text: "+2 more" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "host ToolResult" })).toBeDefined();
  await ui.unmount();
});

test("an MCP result of nothing drawable, and a Read, are left to the engine", async ($, on) => {
  world(on);
  const words = await $.ui.mount(
    result("mcp__shot__shot", [
      { type: "text", text: "[Image: source: /tmp/mcp-shot-blob-2.png]" },
      { type: "image", mimeType: "image/gif", data: PNG },
      bareImage("image/png", "not base64 at all"),
      bareImage("image/png", `${PNG}${"A".repeat(3 * 1024 * 1024)}`),
    ]),
  );
  expect(await words.find({ type: "Image" })).toBeUndefined();
  expect(await words.find({ type: "Text", text: "host ToolResult" })).toBeDefined();
  await words.unmount();

  // The Read preview draws a Read's own picture: this mod adds none beside it.
  const read = await $.ui.mount(
    result("Read", { type: "image", file: { type: "image/png", base64: PNG, originalSize: 176 } }),
  );
  expect(await read.findAll({ type: "Image" })).toHaveLength(1);
  await read.unmount();
});
