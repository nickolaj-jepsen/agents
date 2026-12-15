import { expect, test, vi } from "vitest";

// What was said about one note ("Dismissed 1 fix.", a warning) is not said under another one: the
// dock's and the window's `saying` is cleared when the note changes, by the contents panel or by
// another note opened in the reader. Their modules over stand-ins for Herdr and the drawing.
vi.mock("gpui-base", () => ({
  ScrollHandle: { new: () => ({ scroll_to_item: () => {}, offset: () => ({ y: 0 }) }) },
  v_flex: () => ({}),
}));
vi.mock("herdr", () => ({
  checking: () => false,
  closeOverlay: () => {},
  focused: () => null,
  props: () => ({}),
  run: () => {},
}));
vi.mock("../mods/notes/reader.js", () => ({ drawReader: () => ({}) }));
vi.mock("../mods/notes/readers/contents.js", () => ({
  outlineOf: () => ({ sections: [] }),
  scrollToSection: () => {},
}));
vi.mock("../mods/notes/readers/index.js", () => ({ readerOf: () => ({}) }));
vi.mock("../mods/notes/paste.js", () => ({ noticeFocus: () => {} }));
vi.mock("../mods/notes/where.js", () => ({
  appSize: () => ({ width: 2000, height: 1000 }),
  node: () => ({ hidden: false }),
  panelNow: () => 368,
  placeWindow: () => {},
}));
const { readerDock } = await import("../mods/notes/dock.js");
const { floating, place } = await import("../mods/notes/reader-state.js");

const record = (id: string) => ({ note: { id }, version: 0 });

test("the dock does not keep a note's words over another note", () => {
  const ticks: ((cx: unknown) => void)[] = [];
  const cx = {
    timer: { every: (_ms: number, fn: (cx: unknown) => void) => ticks.push(fn) },
    notify: () => {},
  };
  place.mode = "docked";
  floating.reader = record("a") as never;
  const view = {
    spawnFor: () => () => {},
    mend: () => {},
    reader: () => ({
      open: (_spawn: unknown, holder: typeof floating, note: { id: string }) => {
        holder.reader = record(note.id) as never;
      },
      watch: () => {},
    }),
  } as unknown as Record<string, any>;
  readerDock.init(view as never, cx as never);

  // Another note from the contents panel.
  view.saying.said = { text: "Dismissed 1 fix.", warn: false };
  view.navigate({ id: "b" }, cx);
  expect(view.saying.said).toBeNull();

  // Another note opened from the list: the reader's record is replaced under the dock.
  view.saying.said = { text: "a.md changed since it was read", warn: true };
  floating.reader = record("c") as never;
  ticks[0]?.(cx);
  expect(view.saying.said).toBeNull();
  floating.reader = null;
});
