import { expect, test } from "vitest";
import { FILTERS, filtersOf, recentOf } from "../mods/notes/lists/recent.pure.ts";
import { siblingsOf } from "../mods/notes/readers/contents.pure.ts";
import { forestOf, rowsOf } from "../mods/notes/tree.ts";
import { typeOf } from "@agents/notes/catalog.ts";

// Recent's rows are things, not files: a plan's folder, a report with its sources, a folder of
// notes. Files has three groups. Pure parts only; fixtures are invented.

type Note = {
  id: string;
  name: string;
  file: string;
  kind: "markdown";
  at: number;
  path: string;
  type: string;
};
type Group = { label: string; notes: Note[]; artefacts: number; isMemory?: boolean };

const NOW = Date.UTC(2026, 11, 15, 12);
const note = (path: string, at: number, memory = false): Note => {
  const parts = path.split("/");
  return {
    id: memory ? `memory:${path}` : `${parts.length > 1 ? parts[0] : "store"}:${path}`,
    name: memory || parts.length === 1 ? path : parts.slice(1).join("/"),
    file: `/s/${path}`,
    kind: "markdown",
    at,
    path,
    type: typeOf(path, { memory }),
  };
};
const store = (
  paths: Record<string, number>,
  memory: Record<string, number> = {},
  artefacts = {},
) => {
  const groups = new Map<string, Group>();
  for (const [path, at] of Object.entries(paths)) {
    const label = path.includes("/") ? (path.split("/")[0] as string) : "store";
    const group: Group = groups.get(label) ?? {
      label,
      notes: [],
      artefacts: (artefacts as any)[label] ?? 0,
    };
    groups.set(label, group);
    group.notes.push(note(path, at));
  }
  const out = [...groups.values()];
  const mem = Object.entries(memory).map(([p, at]) => note(p, at, true));
  if (mem.length) out.push({ label: "memory", notes: mem, artefacts: 0, isMemory: true });
  return { groups: out };
};
const entryOf = (n: Note) => ({ type: n.type, title: `T:${n.path}`, pending: false });
const rows = (snapshot: Parameters<typeof recentOf>[0], o = {}) =>
  recentOf(snapshot, entryOf as never, { now: NOW, ...o }).flatMap((g) => g.rows) as any[];

test("a plan of 40 files is one row, and moves up when any of them is written", () => {
  const paths: Record<string, number> = { "ideas/a.md": 500 };
  for (let i = 0; i < 40; i++) paths[`plans/big/notes/n${i}.md`] = 100;
  paths["plans/big/HANDOFF.md"] = 100;
  paths["plans/big/PROGRESS.md"] = 100;
  const before = rows(store(paths));
  expect(before.map((r) => r.kind)).toEqual(["note", "plan"]);
  expect(before[1].notes).toHaveLength(42);
  expect(before[1].entry.title).toBe("T:plans/big/HANDOFF.md");
  expect(before[1].detail).toBe("Plan, 42 notes");
  // The status page is what a plan opens.
  expect(before[1].note.path).toBe("plans/big/PROGRESS.md");
  paths["plans/big/notes/n7.md"] = 900;
  expect(rows(store(paths)).map((r) => r.kind)).toEqual(["plan", "note"]);
});

test("a report and its sources are one row", () => {
  const out = rows(
    store({
      "research_notes/topic.md": 300,
      "research_notes/topic/a.md": 200,
      "research_notes/topic/b.md": 250,
      "research_notes/alone.md": 100,
    }),
  );
  expect(out.map((r) => r.detail)).toEqual(["Report, 2 sources", "Report"]);
  expect(out[0].note.path).toBe("research_notes/topic.md");
});

test("a report under reports/ takes the sources filed under its name in research_notes/", () => {
  const out = rows(
    store({
      "reports/Big topic.md": 300,
      "research_notes/Big topic/a.md": 400,
      "research_notes/Big topic/b.md": 250,
      "research_notes/Other/c.md": 100,
    }),
  );
  expect(out.map((r) => r.detail)).toEqual(["Report, 2 sources", "1 note"]);
  expect(out[0].note.path).toBe("reports/Big topic.md");
  expect(out[0].notes).toHaveLength(3);
});

test("a folder of notes is a row, a folder holding only folders gives a row for each", () => {
  const out = rows(
    store(
      {
        "homelab/index.md": 300,
        "homelab/triage.md": 400,
        "bench/a/x.md": 200,
        "bench/a/y.md": 210,
        "bench/b/z.md": 150,
      },
      {},
      { homelab: 3 },
    ),
  );
  expect(out.map((r) => r.id)).toHaveLength(3);
  const home = out.find((r) => r.notes.some((n: Note) => n.path.startsWith("homelab/")));
  expect(home.detail).toBe("2 notes, 3 files");
  expect(home.entry.title).toBe("T:homelab/index.md");
  expect(home.note.path).toBe("homelab/triage.md");
  expect(out.filter((r) => r.notes[0].path.startsWith("bench/"))).toHaveLength(2);
  const bench = siblingsOf(
    store({ "bench/a/x.md": 1, "bench/a/y.md": 2 }).groups,
    note("bench/a/x.md", 1) as never,
  );
  // The contents panel lists the notes of the same folder the row holds.
  expect(bench.map((s: any) => s.note.path).sort()).toEqual(["bench/a/x.md", "bench/a/y.md"]);
  const homeSiblings = siblingsOf(
    store({ "homelab/index.md": 300, "homelab/triage.md": 400 }).groups,
    note("homelab/triage.md", 400) as never,
  );
  expect(homeSiblings).toHaveLength(2);
});

test("a loose note, a fix, a finding and memory stay rows of their own", () => {
  const out = rows(
    store(
      { "loose.md": 100, "docfix/a.md": 200, "docfix/b.md": 300, "findings/f.md": 150 },
      { "m1.md": 120, "m2.md": 130 },
    ),
  );
  expect(out).toHaveLength(6);
  expect(out.every((r) => r.notes.length === 1)).toBe(true);
});

test("the filter offers the types the store has, and finds a note of no other type", () => {
  const snapshot = store({
    "loose.md": 100,
    "plans/p/HANDOFF.md": 200,
    "docfix/a.md": 300,
  });
  expect(filtersOf(snapshot).map((f: any) => f.type)).toEqual([null, "plan", "fix", "note"]);
  expect(filtersOf(snapshot).length).toBeLessThan(FILTERS.length);
  expect(rows(snapshot, { type: "note" }).map((r) => r.notes[0].path)).toEqual(["loose.md"]);
  expect(rows(snapshot, { type: "plan" })).toHaveLength(1);
});

test("Files has Folders, Loose files and the read-only memory, and a folder may be named like a group", () => {
  const snapshot = store(
    {
      "loose.md": 100,
      "plans/p.md": 200,
      "memory/x.md": 300,
      "store/s.md": 400,
      "Folders/f.md": 50,
    },
    { "m1.md": 10 },
  );
  const forest = forestOf(snapshot.groups as never);
  const all = (forest as any[]).map((root) => root.id);
  const shown = rowsOf(
    forest as never,
    {
      state: { opened: all },
      flat: true,
    } as never,
  ) as any[];
  const sections = [...new Set(shown.map((r) => r.section))];
  expect(sections).toEqual(["folders", "loose", "memory"]);
  const of = (section: string) => shown.filter((r) => r.section === section).map((r) => r.id);
  // Loose notes have no folder row of their own.
  expect(of("loose")).toEqual(["store:store/loose.md"]);
  expect(of("folders")).toEqual(
    expect.arrayContaining(["store:memory", "folder:store", "store:Folders", "store:plans"]),
  );
  expect(of("memory")[0]).toBe("memory");
});
