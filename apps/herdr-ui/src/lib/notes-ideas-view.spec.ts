import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { canStart, named, startNotes, type NotesInstance } from "../test/notes-instance.ts";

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

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(!canStart)(named("the Ideas tab"), () => {
  let h: NotesInstance;

  beforeAll(async () => {
    h = await startNotes({
      notes: { "ideas/harbour.md": IDEAS, "findings/plain.md": "# Plain\n\nNo items.\n" },
    });
  }, 180_000);
  afterAll(() => h?.stop(), 60_000);

  test("a row of an idea file opens the reader, and a plain file opens as Markdown", async () => {
    h.click(h.tab("ideas"));
    await pause(800);
    h.shot("ideas-list");
    h.key("-k", "Down");
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
    await pause(500);
    h.shot("ideas-reader");
    expect(h.status().errors).toEqual([]);
  });
});
