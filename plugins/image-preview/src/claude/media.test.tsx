/**
 * `media.tsx`'s pictures, drawn as Claude Code's terminal draws them: the image blocks of an MCP
 * tool's result under its row. The engine's own row is kept above them, and every other payload
 * leaves its row untouched.
 *
 * Runs in `claude.test.tsx`, which imports this file: the kit loads the mod once per test.
 */
import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import { notice } from "@agents/kit-notice/terminal.ts";
import { paintLines } from "@agents/kit-core/paint/claude.tsx";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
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

const result = (tool: string, output: unknown, id = "call-1") =>
  ({
    plugin: "image-preview",
    component: "ToolResult",
    surface: "terminal",
    viewport,
    props: { tool_use_id: id, tool, output, isErrored: false },
  }) as const;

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

test("a JPEG an MCP result carries is converted once and drawn as the PNG the terminal takes", async ($, on) => {
  const w = world(on);
  const row = result("mcp__shot__shot", [bareImage("image/jpeg", JPEG)]);
  const ui = await $.ui.mount(row);
  expect((await ui.find({ type: "Image" }))?.props).toMatchObject({ source: { png: PNG } });
  expect(w.conversions).toHaveLength(1);
  // The row drawn again converts nothing more.
  await ui.redraw(row.props);
  expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
  expect(w.conversions).toHaveLength(1);
  await ui.unmount();
});

test("a JPEG that will not convert, and a WebP, leave an MCP result's row to the engine", async ($, on) => {
  const w = world(on, { conversionFails: true });
  const ui = await $.ui.mount(
    result("mcp__shot__shot", [bareImage("image/jpeg", JPEG), bareImage("image/webp")]),
  );
  expect(await ui.find({ type: "Image" })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: "host ToolResult" })).toBeDefined();
  expect(w.conversions).toHaveLength(1);
  await ui.unmount();
});
