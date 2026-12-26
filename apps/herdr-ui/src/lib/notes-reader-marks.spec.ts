import { beforeEach, expect, test, vi } from "vitest";
import { marks } from "../mods/notes/reader-state.ts";

// The words a search opened a note on are marked in the parts of an idea file the reader draws as
// Markdown, and the item that holds them is scrolled to. Herdr's kit is a recording stand-in.
const seen = vi.hoisted(() => ({ marked: [] as string[], texts: [] as string[] }));
const kit = (): object => {
  const el: object = new Proxy(() => el, {
    get: (_t, name) => (cond: unknown, fn: (e: object) => unknown) =>
      name === "when" ? (cond ? fn(el) : el) : el,
  });
  return el;
};
vi.mock("gpui-kit", () => ({ div: kit }));
vi.mock("herdr", () => ({ settings: () => ({ zoom: 1 }) }));
vi.mock("gpui-base", () => {
  return {
    h_flex: kit,
    v_flex: kit,
    Scrollbar: {},
    TextView: {
      markdown: (_id: string, text: string) => {
        seen.texts.push(text);
        const view: object = new Proxy(() => view, {
          get: (_t, name) => (a: number, b: number) => {
            if (name === "highlight_range") seen.marked.push(text.slice(a, b));
            return view;
          },
        });
        return view;
      },
    },
  };
});

const { draw } = await import("../mods/notes/readers/ideas.ts");

const TEXT = [
  "# Ideas: harbour",
  "",
  "Words before the items, with a zeppelin in them.",
  "",
  "### 1. Light the pier",
  "",
  "- Size: M",
  "",
  "Prose under item one.",
  "",
  "### 2. Paint the buoys",
  "",
  "- Size: S",
  "",
  "The zeppelin docks late.",
  "",
].join("\n");

beforeEach(() => {
  seen.marked.length = 0;
  seen.texts.length = 0;
});

test("a search's words are marked in an idea file's Markdown parts, and its item is scrolled to", () => {
  const spawned: unknown[] = [];
  const view: any = {
    async: { spawn: (fn: unknown) => spawned.push(fn) },
    bodyScroll: {},
    ctl: () => ({ textOf: () => undefined, derive: () => undefined, entry: () => ({}) }),
    hint: () => ({}),
  };
  const note = {
    id: "g:ideas/h.md",
    file: "/s/ideas/h.md",
    path: "ideas/h.md",
    type: "idea",
    name: "h.md",
    kind: "markdown" as const,
    at: 0,
  };
  (marks as { file: string | null }).file = note.file;
  marks.needle = "zeppelin";
  marks.scrolled = false;
  draw(view, { foreground: "#fff", dim: "#888", muted: "#999", border: "#333" } as never, {
    note,
    body: { text: TEXT, raw: TEXT },
    where: {},
  });
  expect(seen.marked.length).toBeGreaterThanOrEqual(2);
  expect(new Set(seen.marked)).toEqual(new Set(["zeppelin"]));
  expect(spawned).toHaveLength(1);
});
