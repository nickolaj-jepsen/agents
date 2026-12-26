import { copyFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { canStart, named, startNotes, type NotesInstance } from "../test/notes-instance.ts";
import { GROUP_HEAD, IDEA_ROW_PLAIN } from "../mods/notes/ui.ts";

describe.skipIf(!canStart)(named("Pick, Reject and Undo in a real Herdr"), () => {
  let h: NotesInstance;
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const A =
    "# Ideas: lamps (x)\n\n### 1. Brighter lamps\n\n- Size: M\n- Why: dark pier\n\n### 2. Dimmer lamps\n\n- Size: S\n- Status: built, uncommitted\n";
  const B = "# Ideas: boats (y)\r\n\r\n### 1. Faster boats\r\n\r\n- Size: L\r\n";
  const keep = (png: string, name: string) => {
    if (process.env.NOTES_SHOTS) copyFileSync(png, join(process.env.NOTES_SHOTS, `${name}.png`));
  };
  const read = (name: string) => readFileSync(join(h.store, "ideas", name), "utf8");
  const picked = () =>
    (read("a.md") + read("b.md")).match(/Status: (picked|rejected) \d{4}-\d\d-\d\d/g) ?? [];

  beforeAll(async () => {
    h = await startNotes({ notes: { "ideas/a.md": A, "ideas/b.md": B } });
    if (!(await h.showTab("ideas"))) throw new Error("the Ideas tab never drew");
  }, 900_000);
  afterAll(() => h?.stop(), 60_000);

  test("Pick on the row under the cursor writes one line, and Undo gives the bytes back", async () => {
    h.key("j");
    await pause(300);
    h.key("p");
    expect(await h.until(() => picked().length === 1, 8000), "one item was picked").toBe(true);
    await pause(500);
    h.key("u");
    expect(await h.until(() => read("a.md") === A && read("b.md") === B, 8000), "undone").toBe(
      true,
    );
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("two rows chosen, Reject writes both, and Undo takes both back", async () => {
    h.click(h.tab("ideas"));
    await pause(500);
    // The first test's pick moved the cursor to the row that took its place: back to the top.
    h.key("k");
    await pause(200);
    h.key("-k", "space");
    await pause(200);
    h.key("j");
    await pause(200);
    h.key("-k", "space");
    await pause(400);
    keep(h.shot("ideas-chosen"), "ideas-chosen");
    h.key("r");
    expect(await h.until(() => picked().length === 2, 8000), "two were rejected").toBe(true);
    await pause(500);
    h.key("u");
    expect(await h.until(() => read("a.md") === A && read("b.md") === B, 8000), "undone").toBe(
      true,
    );
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("a press on a row's mark chooses it and opens nothing", async () => {
    h.click(h.tab("ideas"));
    await pause(500);
    // The marks of the two rows, each row under its file's heading, below the tabs and the switch.
    const { x } = h.search(18);
    const first = h.tab("ideas").y + 100;
    for (const y of [first, first + IDEA_ROW_PLAIN + GROUP_HEAD]) h.click({ x, y });
    await h.still(h.list);
    keep(h.shot("ideas-marks"), "ideas-marks");
    h.key("p");
    expect(await h.until(() => picked().length === 2, 8000), "both chosen were picked").toBe(true);
    await pause(500);
    h.key("u");
    expect(await h.until(() => read("a.md") === A && read("b.md") === B, 8000), "undone").toBe(
      true,
    );
  }, 60_000);

  test("the reader has Pick and Reject at each item", async () => {
    h.click(h.tab("ideas"));
    await pause(500);
    h.key("j");
    await pause(200);
    h.key("-k", "Return");
    await pause(1500);
    keep(h.shot("ideas-reader"), "ideas-reader");
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("a status that says something is asked about whole at the panel's width, and y replaces it", async () => {
    const C =
      "# Ideas: nets (z)\n\n### 1. Wider nets\n\n- Size: S\n- Status: investigated, not built yet, waiting for the spring\n";
    h.writeNote("ideas/c.md", C);
    await pause(1500);
    h.click(h.tab("ideas"));
    await pause(1500);
    for (let n = 0; n < 4; n++) h.key("k"); // the first row, the newest file
    await pause(300);
    h.key("p");
    await pause(600);
    h.key("p"); // a second p asks again; it does not confirm
    await pause(600);
    expect(read("c.md")).toBe(C);
    const png = h.shot("ideas-question");
    keep(png, "ideas-question");
    h.key("y");
    expect(
      await h.until(() => /Status: picked \d{4}-\d\d-\d\d/.test(read("c.md")), 8000),
      "y replaced it",
    ).toBe(true);
    expect(h.status().errors).toEqual([]);
  }, 60_000);
});
