import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { canStart, named, startNotes, type NotesInstance } from "../test/notes-instance.ts";
import { dismiss, parse, serialize, type Suggestion } from "@agents/docfix/docfix.ts";

const NOW = "2026-12-14T10:00:00.000Z";
const fix = (over: Partial<Suggestion>): Suggestion => ({
  id: "a-gap",
  target: "docs/a.md",
  kind: "missing",
  claim: "A gap",
  status: "open",
  created: NOW,
  updated: NOW,
  dismissed: "",
  sessions: ["claude:1"],
  evidence: [{ at: NOW, session: "claude:1", text: "It says nothing about the gap." }],
  ...over,
});

describe.skipIf(!canStart)(named("Apply and Dismiss in a real Herdr"), () => {
  let h: NotesInstance;
  const one = serialize(fix({ id: "one", target: "docs/a.md", claim: "Pier lights are missing" }));
  const two = serialize(fix({ id: "two", target: "docs/b.md", claim: "Harbour chart is wrong" }));
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const read = (name: string) => readFileSync(join(h.store, "docfix", name), "utf8");

  beforeAll(async () => {
    h = await startNotes({ notes: { "docfix/one.md": one, "docfix/two.md": two } });
    if (!(await h.showTab("fixes", { fixes: 2 }))) throw new Error("the Fixes tab never drew");
  }, 900_000);
  afterAll(() => h?.stop(), 60_000);

  test("Apply pastes docfix's prompt naming the fix and writes nothing", async () => {
    h.key("j");
    await pause(300);
    h.key("a");
    const squash = (words: string) => words.replace(/\s+/g, "");
    const got = await h.until(
      () => squash(h.read("t1")).includes(squash("Pier lights are missing")),
      8000,
    );
    expect(got, h.read("t1")).toBe(true);
    expect(squash(h.read("t1"))).toContain(squash(".agents/store/docfix/one.md"));
    expect(read("one.md")).toBe(one);
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("Dismiss changes the status line only, and Undo gives the bytes back", async () => {
    // The paste gave the keyboard to the terminal: the tab takes it back.
    h.click(h.tab("fixes", { fixes: 2 }));
    await pause(500);
    h.key("d");
    expect(await h.until(() => read("one.md") !== one, 8000), "the file was dismissed").toBe(true);
    expect(parse(read("one.md"))?.status).toBe("dismissed");
    expect(parse(read("one.md"))?.dismissed).not.toBe("");
    expect(read("two.md")).toBe(two);
    await pause(500);
    h.key("u");
    expect(await h.until(() => read("one.md") === one, 8000), "undone").toBe(true);
    expect(h.status().errors).toEqual([]);
  }, 60_000);

  test("R7 two fixes chosen by their marks: Apply names both, Dismiss writes both, Undo gives both back", async () => {
    h.click(h.tab("fixes", { fixes: 2 }));
    await pause(500);
    for (let n = 0; n < 3; n++) h.key("k");
    await pause(200);
    h.key("-k", "space");
    await pause(200);
    h.key("j");
    await pause(200);
    h.key("-k", "space");
    await pause(300);
    h.key("a");
    const squash = (words: string) => words.replace(/\s+/g, "");
    // The first test pasted only "one": the other's claim is there only if both were applied.
    const got = await h.until(
      () => squash(h.read("t1")).includes(squash("Harbour chart is wrong")),
      8000,
    );
    expect(got, h.read("t1")).toBe(true);
    expect(squash(h.read("t1"))).toContain(squash(".agents/store/docfix/two.md"));
    expect(read("one.md")).toBe(one);
    expect(read("two.md")).toBe(two);
    h.click(h.tab("fixes", { fixes: 2 }));
    await pause(500);
    h.key("d");
    expect(
      await h.until(() => read("one.md") !== one && read("two.md") !== two, 8000),
      "both were dismissed",
    ).toBe(true);
    for (const [name, original] of [
      ["one.md", one],
      ["two.md", two],
    ] as const) {
      expect(parse(read(name))).toEqual(
        dismiss(parse(original) as Suggestion, parse(read(name))?.dismissed as string),
      );
    }
    await pause(500);
    h.key("u");
    expect(
      await h.until(() => read("one.md") === one && read("two.md") === two, 8000),
      "both undone",
    ).toBe(true);
    expect(h.status().errors).toEqual([]);
  }, 90_000);
});
