/**
 * The reply rows of `replies.tsx`, drawn as Claude Code draws them: the first few links of an
 * answer as a gallery, `Show N more` adding the next where they stand, a file the terminal cannot
 * draw as its name and its link, and a row that outlives the scrollback it sits in.
 *
 * Runs in `claude.test.tsx`, which imports this file: the kit loads the mod once per test.
 */
import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
const viewport = { columns: 120, rows: 45 };

/** What the mod did with the reply, and what the host would draw where it leaves a site alone. */
function world(on: On, link = false, opened: string[][] = []) {
  const reads: string[] = [];
  const placed: string[] = [];
  on("session.cwd", () => ({ value: "/project" }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("turn.complete", (_, e) => ({ text: e.answer }));
  on("fs.stat", (_, e) => ({
    value: {
      kind: "file",
      size: 176,
      mtimeMs: 123,
      isLink: link,
      realPath: link && e.path === "/project/link.png" ? "/real/target.png" : e.path,
    },
  }));
  on("fs.read", (_, e) => {
    reads.push(e.path);
    return { value: { base64: PNG } };
  });
  on("process.run", (_, e) => {
    const argv = (e as unknown as { argv: string[] }).argv;
    if (argv.includes("xdg-open")) opened.push(argv);
    return {
      value: {
        exitCode: 0,
        stdout: argv[0] === "uname" ? "Linux\n" : `data:image/png;base64,${PNG}`,
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("ui.place", (_, e) => {
    placed.push(e.id);
    return { value: { isPlaced: true, requestId: e.id } };
  });
  on("ui.render", ($, e) => ({
    type: "Text",
    props: {},
    children: [`host ${e.component}`],
  }));
  return { reads, placed };
}

const complete = { reason: "answer", durationMs: 0, isAborted: false } as const;

const reply = (turnId: string, answer: string) => ({ ...complete, turnId, answer });

const rowOf = (id: string) =>
  ({
    plugin: "image-preview",
    component: "Placed",
    surface: "terminal",
    viewport,
    props: { plugin: "image-preview", id },
  }) as const;

test("a reply of several links draws the first two at once, and Show N more adds the next where it stands", async ($, on) => {
  const w = world(on);
  await $.turn.complete(
    reply("five", "![a](a.png)\n![b](b.png)\n![c](c.png)\n![d](d.png)\n![e](e.png)"),
  );
  // One row for the reply, and no file read until the row is drawn.
  expect(w.placed).toEqual(["reply-five"]);
  expect(w.reads).toEqual([]);

  const ui = await $.ui.mount(rowOf("reply-five"));
  expect(w.reads).toEqual(["/project/a.png", "/project/b.png"]);
  const images = await ui.findAll({ type: "Image" });
  expect(images).toHaveLength(2);
  expect(images.map((image) => image.props.alt)).toEqual(["[image] a.png", "[image] b.png"]);
  // The pair shares one viewport: each picture takes about 40% of its height, not all of it.
  for (const image of images) expect(image.props.rows).toBeLessThanOrEqual(18);
  expect(images[0]?.props.columns).toBeGreaterThan(40);
  // Each picture's path is a link that opens the original, and the path under it still reads.
  expect((await ui.find({ type: "Link" }))?.props).toMatchObject({ href: "file:///project/a.png" });
  expect(await ui.find({ type: "Text", text: "Show 3 more" })).toBeDefined();

  // A click adds the next links and the row grows where it stands: no second row, no pane.
  await ui.press({ key: "reply-more" });
  expect(await ui.findAll({ type: "Image" })).toHaveLength(5);
  expect(await ui.find({ type: "Text", text: "Show 3 more" })).toBeUndefined();
  expect(w.placed).toEqual(["reply-five"]);
  await ui.unmount();
});

test("a reply of many links lists up to the row's ceiling, and every press reaches further", async ($, on) => {
  const w = world(on);
  const many = Array.from({ length: 9 }, (_, i) => `![p${i + 1}](p${i + 1}.png)`).join("\n");
  await $.turn.complete(reply("nine", many));
  expect(w.placed).toEqual(["reply-nine"]);
  const ui = await $.ui.mount(rowOf("reply-nine"));
  expect(await ui.findAll({ type: "Image" })).toHaveLength(2);
  // A reply past the old ceiling of eight still lists all of its links: 2 + 3 + 3 + 1.
  expect(await ui.find({ type: "Text", text: "Show 7 more" })).toBeDefined();
  await ui.press({ key: "reply-more" });
  expect(await ui.find({ type: "Text", text: "Show 4 more" })).toBeDefined();
  await ui.press({ key: "reply-more" });
  expect(await ui.find({ type: "Text", text: "Show 1 more" })).toBeDefined();
  await ui.press({ key: "reply-more" });
  expect(await ui.findAll({ type: "Image" })).toHaveLength(9);
  expect(await ui.find({ type: "Text", text: /more$/ })).toBeUndefined();
  await ui.unmount();
});

test("a reply of one picture is one row with nothing to ask", async ($, on) => {
  const w = world(on);
  await $.turn.complete(reply("one", "Here it is: ![chart](chart.png)"));
  expect(w.placed).toEqual(["reply-one"]);
  const ui = await $.ui.mount(rowOf("reply-one"));
  expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
  expect(await ui.find({ type: "Text", text: /more$/ })).toBeUndefined();
  await ui.unmount();
});

test("a file the terminal cannot draw costs no bytes: its name and its link stand in", async ($, on) => {
  const w = world(on);
  await $.turn.complete(reply("open", "![screenshot](shot.webp)"));
  expect(w.placed).toEqual(["reply-open"]);
  const ui = await $.ui.mount(rowOf("reply-open"));
  // Read for its size only: the picture is never loaded, because it could not be drawn.
  expect(w.reads).toEqual([]);
  expect(await ui.findAll({ type: "Image" })).toHaveLength(0);
  expect(await ui.find({ type: "Text", text: "[image] shot.webp" })).toBeDefined();
  expect((await ui.find({ type: "Link" }))?.props).toMatchObject({
    href: "file:///project/shot.webp",
  });
  await ui.unmount();
});

test("a missing picture does not hide the good file after it, and pressing again reaches it", async ($, on) => {
  // The reply's own links are listed whether or not a file is there to read.
  on("session.cwd", () => ({ value: "/project" }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("turn.complete", (_, e) => ({ text: e.answer }));
  on("fs.stat", (_, e) =>
    e.path.endsWith("gone.png")
      ? { deny: "no such file" }
      : { value: { kind: "file", size: 176, mtimeMs: 123, isLink: false, realPath: e.path } },
  );
  on("fs.read", () => ({ value: { base64: PNG } }));
  on("ui.place", (_, e) => ({ value: { isPlaced: true, requestId: e.id } }));
  on("ui.render", ($, e) => ({ type: "Text", props: {}, children: [`host ${e.component}`] }));

  await $.turn.complete(reply("gap", "![gone](gone.png)\n![here](here.png)\n![last](last.png)"));
  const ui = await $.ui.mount(rowOf("reply-gap"));
  // The first batch holds one missing file and one picture: the picture is drawn, and the row
  // still offers the link it has not tried yet.
  expect((await ui.findAll({ type: "Image" })).map((image) => image.props.alt)).toEqual([
    "[image] here.png",
  ]);
  expect(await ui.find({ type: "Text", text: "Show 1 more" })).toBeDefined();
  await ui.press({ key: "reply-more" });
  expect((await ui.findAll({ type: "Image" })).map((image) => image.props.alt)).toEqual([
    "[image] here.png",
    "[image] last.png",
  ]);
  await ui.unmount();
});

test("a reply with nothing to draw and nothing left falls back to the host's row", async ($, on) => {
  on("session.cwd", () => ({ value: "/project" }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("turn.complete", (_, e) => ({ text: e.answer }));
  on("fs.stat", () => ({ deny: "no such file" }));
  on("fs.read", () => ({ value: { base64: PNG } }));
  on("ui.place", (_, e) => ({ value: { isPlaced: true, requestId: e.id } }));
  on("ui.render", ($, e) => ({ type: "Text", props: {}, children: [`host ${e.component}`] }));

  await $.turn.complete(reply("gone", "![missing](missing.png)"));
  const ui = await $.ui.mount(rowOf("reply-gone"));
  expect(await ui.find({ type: "Image" })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: "host Placed" })).toBeDefined();
  await ui.unmount();
});

test("a subagent's answer, and a surface with no terminal, place no reply row", async ($, on) => {
  const w = world(on);
  await $.turn.complete({ ...reply("agent", "![a](a.png)"), agentId: "subagent" } as never);
  expect(w.placed).toEqual([]);
  expect(w.reads).toEqual([]);
  await $.turn.complete(reply("text", "plain second.png"));
  expect(w.placed).toEqual([]);
});

test("a placement the host refuses takes no older row's pictures with it", async ($, on) => {
  // The host holds 500 of a mod's rows and refuses the next: simulate a refusal after crossing the old 32-row limit.
  on("session.cwd", () => ({ value: "/project" }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("turn.complete", (_, e) => ({ text: e.answer }));
  on("fs.stat", (_, e) => ({
    value: { kind: "file", size: 176, mtimeMs: 123, isLink: false, realPath: e.path },
  }));
  on("fs.read", () => ({ value: { base64: PNG } }));
  let asked = 0;
  on("ui.place", (_, e) => {
    asked++;
    return asked <= 33
      ? { value: { isPlaced: true, requestId: e.id } }
      : { value: { isPlaced: false, reason: "a plugin holds at most 500 placed rows" } };
  });
  on("ui.render", ($, e) => ({ type: "Text", props: {}, children: [`host ${e.component}`] }));

  for (let n = 1; n <= 34; n++) await $.turn.complete(reply(`r${n}`, `![p](p${n}.png)`));
  expect(asked).toBe(34);
  // The rows that are in the transcript keep their pictures, refused placement included.
  for (const id of ["reply-r1", "reply-r33"]) {
    const ui = await $.ui.mount(rowOf(id));
    expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
    await ui.unmount();
  }
  // The row the host would not place draws nothing of ours: it keeps no state at all.
  const refused = await $.ui.mount(rowOf("reply-r34"));
  expect(await refused.find({ type: "Image" })).toBeUndefined();
  expect(await refused.find({ type: "Text", text: "host Placed" })).toBeDefined();
  await refused.unmount();
});

test("a press on a symlinked picture opens the resolved file that was judged, not the link", async ($, on) => {
  const opened: string[][] = [];
  world(on, true, opened);
  await $.turn.complete(reply("link", "![a](link.png)"));
  const ui = await $.ui.mount(rowOf("reply-link"));
  await ui.press({ key: "open:0" });
  expect(opened.map((argv) => argv.at(-1))).toEqual(["/real/target.png"]);
  await ui.unmount();
});
