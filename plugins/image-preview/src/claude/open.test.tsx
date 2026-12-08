import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import { DETACH } from "@agents/launch/apps.ts";
import { openTarget } from "./open";

declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown;

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
const READ = { type: "image", file: { type: "image/png", base64: PNG, originalSize: 176 } };
const HOSTILE = `/tmp/a b"$(touch pwned) -rf; \`x\`.png`;

const group = (path: string) => ({
  calls: [
    {
      tool_use_id: "one",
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

function world(
  on: On,
  opened: string[][],
  fail = false,
  stat: (path: string) => { kind: string; realPath?: string } = (path) => ({
    kind: "file",
    realPath: path,
  }),
) {
  on("fs.stat", (_, e) => ({
    value: { size: 176, mtimeMs: 1, isLink: false, ...stat(e.path) } as never,
  }));
  on("session.cwd", () => ({ value: "/project" }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("process.run", (_, e) => {
    const argv = (e as unknown as { argv: string[] }).argv;
    if (argv[0] === "uname")
      return {
        value: {
          exitCode: 0,
          stdout: "Linux\n",
          stderr: "",
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      };
    opened.push(argv);
    if (fail) throw new Error("timed out");
    return {
      value: {
        exitCode: 0,
        stdout: "",
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("ui.render", ($, e) => $.ui.resolve(e).Box({ children: [] }));
}

test("a press on a thumbnail opens its original with the path as one argv element", async ($, on) => {
  const opened: string[][] = [];
  world(on, opened);
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolGroup",
    surface: "terminal",
    viewport: { columns: 120, rows: 45 },
    props: group(HOSTILE),
  });
  await ui.press({ key: "open:0" });
  expect(opened).toHaveLength(1);
  expect(opened[0]).toEqual([...DETACH, "xdg-open", HOSTILE]);
  await ui.unmount();
});

test("nothing is a button, and nothing is opened, off the terminal", async ($, on) => {
  const opened: string[][] = [];
  world(on, opened);
  for (const surface of ["desktop", "vscode"] as const) {
    const ui = await $.ui.mount({
      plugin: "image-preview",
      component: "ToolGroup",
      surface,
      viewport: { columns: 120, rows: 45 },
      props: group(HOSTILE),
    });
    expect(await ui.find({ type: "Image" })).toBeUndefined();
    expect(await ui.find({ type: "Button" })).toBeUndefined();
    await ui.unmount();
  }
  expect(opened).toEqual([]);
});

test("a path that starts with a dash is set under ./ so the opener reads it as a name", () => {
  expect(openTarget("-rf")).toBe("./-rf");
  expect(openTarget("--help.png")).toBe("./--help.png");
  expect(openTarget("/-rf")).toBe("/-rf");
  expect(openTarget(HOSTILE)).toBe(HOSTILE);
});

test("a rejected opener is not followed by a second program", async ($, on) => {
  const opened: string[][] = [];
  world(on, opened, true);
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolGroup",
    surface: "terminal",
    viewport: { columns: 120, rows: 45 },
    props: group("/tmp/shot.png"),
  });
  await ui.press({ key: "open:0" });
  await new Promise((r) => setTimeout(r, 50));
  expect(opened).toEqual([[...DETACH, "xdg-open", "/tmp/shot.png"]]);
  await ui.unmount();
});

for (const [name, stat] of [
  ["a file that is no picture", (p: string) => ({ kind: "file", realPath: `${p}.txt` })],
  ["a directory", () => ({ kind: "directory", realPath: "/tmp/dir.png" })],
  ["a path safeLocalPath refuses", () => ({ kind: "file", realPath: "/tmp/a\nb.png" })],
  ["no real path", () => ({ kind: "file" })],
] as const) {
  test(`a press on a path that now resolves to ${name} opens nothing`, async ($, on) => {
    const opened: string[][] = [];
    world(on, opened, false, stat);
    const ui = await $.ui.mount({
      plugin: "image-preview",
      component: "ToolGroup",
      surface: "terminal",
      viewport: { columns: 120, rows: 45 },
      props: group("/tmp/link.png"),
    });
    await ui.press({ key: "open:0" });
    await new Promise((r) => setTimeout(r, 50));
    expect(opened).toEqual([]);
    await ui.unmount();
  });
}

test("a press on a symlinked picture opens the resolved path", async ($, on) => {
  const opened: string[][] = [];
  world(on, opened, false, () => ({ kind: "file", realPath: "/real/target.png" }));
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolGroup",
    surface: "terminal",
    viewport: { columns: 120, rows: 45 },
    props: group("/tmp/link.png"),
  });
  await ui.press({ key: "open:0" });
  expect(opened).toEqual([[...DETACH, "xdg-open", "/real/target.png"]]);
  await ui.unmount();
});

test("a folded group of many pictures that will not convert starts a bounded number of conversions", async ($, on) => {
  let conversions = 0;
  on("session.cwd", () => ({ value: "/project" }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("process.run", (_, e) => {
    const argv = (e as unknown as { argv: string[] }).argv;
    if (argv[0] === "sh") conversions++;
    return {
      value: {
        exitCode: 1,
        stdout: "",
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("ui.render", ($, e) => $.ui.resolve(e).Box({ children: [] }));
  const calls = Array.from({ length: 40 }, (_, i) => ({
    tool_use_id: `r${i}`,
    tool: "Read",
    // No path: a JPEG that will not convert then has nothing to show, so it is a failed try.
    input: {},
    isRunning: false,
    isErrored: false,
    isInterrupted: false,
    // A distinct JPEG each, so no conversion can be shared.
    output: {
      type: "image",
      file: { type: "image/jpeg", base64: `/9j/4A${"A".repeat(i + 1)}==`, originalSize: 10 },
    },
  }));
  const ui = await $.ui.mount({
    plugin: "image-preview",
    component: "ToolGroup",
    surface: "terminal",
    viewport: { columns: 120, rows: 45 },
    props: { calls, isActive: false, isExpanded: false },
  });
  expect(conversions).toBe(12);
  await ui.unmount();
});
