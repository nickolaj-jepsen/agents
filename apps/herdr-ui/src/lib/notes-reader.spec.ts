import { expect, test } from "vitest";
import { LOOK, createReader } from "../mods/notes/reader-state.js";
import { createNotes } from "../mods/notes/work.js";
import { reportsOf, stepReports } from "../mods/notes/lists/reports.pure.js";

// The floating reader is pinned to the note it opened: focus moving to a terminal in another folder
// or repository changes nothing it draws, and it notices its own file rewritten or deleted by a look
// at that file. The tasks run as they are spawned; the test moves the clock and what is followed.

type Note = {
  id: string;
  name: string;
  file: string;
  kind: "markdown" | "html";
  at: number;
  type?: string;
};
type Body = { text: string } | { problem: string };
type Shown = { repo: string; groups: { label: string; notes: Note[] }[] } | null;

const note = (at: number, name = "alpha.md"): Note => ({
  id: `store:reports/${name}`,
  name,
  file: `/store/reports/${name}`,
  kind: "markdown",
  at,
  // The catalogue's type, which a load gives every note.
  type: "report",
});
const listing = (repo: string, ...notes: Note[]): Shown => ({
  repo,
  groups: [{ label: "reports", notes }],
});

function setup() {
  let now = 1_000;
  const disk: Record<string, string | undefined> = { "/store/reports/alpha.md": "# Alpha\n" };
  let failing = false;
  const calls = { read: 0, look: 0 };
  const pending: Promise<void>[] = [];
  const rawDisk: Record<string, string | undefined> = {};
  const t = {
    shown: listing("repo-a", note(1)) as Shown,
    holder: { reader: null as null | { note: Note; body?: Body; path: string; version: number } },
    disk,
    rawDisk,
    calls,
    fail: (on: boolean) => (failing = on),
    tick: (ms: number) => (now += ms),
    spawn: (work: () => Promise<void>) => {
      pending.push(work());
    },
    flush: async () => {
      while (pending.length) await pending.shift();
    },
  };
  const notes = {
    read: async (n: Note): Promise<Body> => {
      calls.read++;
      if (failing) return { problem: "Couldn't read this note: busy" };
      const text = disk[n.file];
      return text === undefined ? { problem: "This note is no longer in the store." } : { text };
    },
    look: async (n: Note) => {
      calls.look++;
      if (failing) return undefined;
      const text = disk[n.file];
      if (text === undefined) return "gone" as const;
      return rawDisk[n.file] === undefined ? { text } : { text, raw: rawDisk[n.file] };
    },
  };
  const reader = createReader({
    notes: () => notes,
    following: () => ({ followed: "k", shown: t.shown }),
    clock: () => now,
  });
  return { t, reader };
}

async function opened() {
  const { t, reader } = setup();
  reader.open(t.spawn, t.holder, note(1));
  await t.flush();
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha\n" });
  expect(t.holder.reader?.path).toBe("reports/alpha.md");
  return { t, reader };
}

test("focus on another folder whose store is still being read keeps the note and its words", async () => {
  const { t, reader } = await opened();
  t.shown = null;
  for (let i = 0; i < 5; i++) {
    t.tick(250);
    reader.watch(t.spawn, t.holder);
    await t.flush();
  }
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha\n" });
});

test("focus on another repository keeps the note, whose own file is looked at now and then", async () => {
  const { t, reader } = await opened();
  t.shown = listing("repo-b", note(5, "other.md"));
  t.tick(250);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.calls.look).toBe(0);
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha\n" });

  // Rewritten while another repository is followed: the look finds the new words.
  t.disk["/store/reports/alpha.md"] = "# Alpha, again\n";
  t.tick(LOOK);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.calls.look).toBe(1);
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha, again\n" });

  // A look that can't tell changes nothing.
  t.fail(true);
  t.tick(LOOK);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha, again\n" });

  // Deleted while another repository is followed: the reader is dropped.
  t.fail(false);
  t.disk["/store/reports/alpha.md"] = undefined;
  t.tick(LOOK);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.holder.reader).toBeNull();
});

test("in the followed repository, a newer listing reads it again; a failed read keeps the words", async () => {
  const { t, reader } = await opened();
  t.disk["/store/reports/alpha.md"] = "# Alpha, two\n";
  t.shown = listing("repo-a", note(2));
  t.fail(true);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha\n" });

  t.fail(false);
  t.tick(LOOK);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha, two\n" });
  expect(t.holder.reader?.note.at).toBe(2);
});

test("gone from the followed list closes it only once its file says so", async () => {
  const { t, reader } = await opened();
  t.shown = listing("repo-a");
  t.tick(LOOK);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha\n" });
  t.disk["/store/reports/alpha.md"] = undefined;
  t.tick(LOOK);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.holder.reader).toBeNull();
});

test("a window going drops only its own note, not the one that replaced it", async () => {
  const { t, reader } = await opened();
  const first = t.holder.reader;
  const second = reader.open(t.spawn, t.holder, note(3, "beta.md"));
  reader.drop(t.holder, first);
  expect(t.holder.reader).toBe(second);
  reader.drop(t.holder, second);
  expect(t.holder.reader).toBeNull();
});

test("a look takes a new raw text when only a change the cleaning hides differs", async () => {
  const { t, reader } = await opened();
  t.rawDisk["/store/reports/alpha.md"] = "# Alpha\r\n";
  t.shown = listing("repo-b", note(5, "other.md"));
  t.tick(LOOK);
  reader.watch(t.spawn, t.holder);
  await t.flush();
  expect(t.holder.reader?.body).toEqual({ text: "# Alpha\n", raw: "# Alpha\r\n" });
});

test("a look at a file tells gone from can't-tell", async () => {
  const files: Record<string, string> = { "/s/a.md": "# A\n" };
  const notes = createNotes({
    host: {
      run: async () => undefined,
      list: async () => [],
      stat: async (path: string) => {
        if (path === "/s/broken.md") throw new Error("Couldn't look");
        const text = files[path];
        return text === undefined ? undefined : { kind: "file", size: text.length };
      },
      read: async (path: string) => files[path] as string,
      env: async () => undefined,
      platform: async () => "linux",
    },
    home: "/home/n",
  });
  const at = (file: string) => ({ ...note(1), file });
  expect(await notes.look(at("/s/a.md"))).toEqual({ text: "# A\n", raw: "# A\n" });
  expect(await notes.look(at("/s/none.md"))).toBe("gone");
  expect(await notes.look(at("/s/broken.md"))).toBeUndefined();
});

test("Enter on a report opens it and the cursor stays; the steps walk the list", () => {
  const a = note(1, "a.md");
  const b = note(2, "b.md");
  const notes = reportsOf(listing("r", a, b)) as (Note & { type?: string })[];
  expect(notes.map((n) => n.name)).toEqual(["b.md", "a.md"]);
  expect(notes.every((n) => n.type === "report")).toBe(true);
  expect(stepReports(notes, null, "j")).toEqual({ cursor: b.id });
  expect(stepReports(notes, b.id, "j")).toEqual({ cursor: a.id });
  expect(stepReports(notes, a.id, "enter")).toEqual({ open: notes[1] });
  expect(stepReports(notes, a.id, "x")).toBeNull();
});
