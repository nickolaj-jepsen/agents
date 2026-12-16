import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
} from "../test/notes-instance.ts";
import { READER_PAD } from "../mods/notes/ui.js";

// The Ideas tab and the reader of an idea file, in a real Herdr: the tab is drawn, a row opens the
// reader, and nothing the mod draws fails. Fixtures are invented.

const IDEAS = [
  "# Ideas: harbour lights (a parenthesis)",
  "",
  "### 1. Light the north pier",
  "",
  "Words that stay readable.",
  "",
  "- Basis: the pier is dark",
  "- Size: M · Next: build",
  "- Status: picked 2026-11-02",
  "",
  "### 2. Paint the buoys",
  "",
  "- Size: S",
  "- Status: Rejected after grilling: too costly",
  "",
  "### 3. Count the boats",
  "",
  "- Size: L",
  "",
].join("\n");

const PLAIN = "# Plain\n\nNo items.\n";

describe.skipIf(!canStart)(named("the Ideas tab"), () => {
  let h: NotesInstance;
  let looks = 0;

  beforeAll(async () => {
    h = await startNotes({
      notes: { "ideas/harbour.md": IDEAS, "findings/plain.md": PLAIN },
    });
    // The same words as a report, drawn as Markdown: what a plain file's body must be.
    h.writeNote("reports/plain-ref.md", PLAIN);
  }, 900_000);
  afterAll(() => h?.stop(), 60_000);

  /** The reader's body from its first inked row, 70 rows of it: equal for the same words drawn the same way. */
  const body = () => {
    const shot = readShot(h.shot(`ideas-view-${++looks}`));
    const at = h.inWindow(0, -READER_PAD.y);
    const rows: string[] = [];
    for (let y = 0; y < 260; y++) {
      let row = "";
      for (let x = 0; x < 300; x++) row += shot.light(at.x + x, at.y + y) > 128 ? "1" : "0";
      rows.push(row);
    }
    const first = rows.findIndex((row) => row.includes("1"));
    return first < 0 ? "" : rows.slice(first, first + 70).join("\n");
  };
  const closeReader = async () => {
    h.click(h.close());
    expect(await h.until(() => h.status().overlays.length === 0, 10_000)).toBe(true);
  };

  test("a row of an idea file opens the reader, and a plain file opens as Markdown", async () => {
    // A plain note as Markdown: the report of the same words.
    expect(await h.showTab("reports")).toBe(true);
    h.click(h.row(0));
    expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
    const markdown = await h.still(body, "");
    expect(markdown).not.toBeNull();
    await closeReader();

    expect(await h.showTab("ideas")).toBe(true);
    h.shot("ideas-list");
    // Rows in turn from the top, with the keys: the first row, the plain file, opens exactly that body, an
    // item of the idea file opens its own reader, which draws other words.
    const opened: string[] = [];
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i <= row; i++) h.key("-k", "Down");
      h.key("-k", "Return");
      expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
      const seen = await h.still(body, "");
      expect(seen).not.toBeNull();
      opened.push(seen!);
      await closeReader();
      // The list has the keys again after a press on its tab; its cursor starts at the top.
      h.click(h.tab("ideas"));
      await h.until(() => false, 500);
    }
    expect(opened[0]).toBe(markdown);
    expect(opened[1]).not.toBe(markdown);
    expect(opened[2]).not.toBe(markdown);
    expect(h.status().errors).toEqual([]);
  }, 120_000);
});
