import { afterEach, beforeEach, expect, test, vi } from "vitest";

// `pasteInto`'s refusals, over a stand-in for Herdr: the one thing it must never do is put text in
// the wrong terminal, or lose the clipboard for a paste that did not happen.
const world = vi.hoisted(() => ({
  panes: [] as { terminal: string; program?: { agent?: string } }[],
  focused: null as { terminal: string } | null,
  runs: [] as string[],
  onFocus: (_terminal: string) => {},
}));
vi.mock("gpui-kit", () => ({ div: () => ({}), svg: () => ({}) }));
vi.mock("gpui-base", () => ({ Popover: {}, v_flex: () => ({}) }));
vi.mock("herdr", () => ({
  panes: () => world.panes,
  spaces: () => [],
  focused: () => world.focused,
  run: (name: string, args?: { terminal: string }) => {
    world.runs.push(name);
    if (name === "pane.focus" && args) world.onFocus(args.terminal);
  },
}));
const { pasteInto, pasting, isBusy } = await import("../mods/notes/paste.js");

const target = { terminal: "t1", label: "bash" };
/** A context whose clipboard `taken` can change after the write. */
const context = (taken?: () => void) => {
  let clip = "before";
  return {
    clip: () => clip,
    write_to_clipboard: (text: string) => (clip = text),
    read_from_clipboard: () => clip,
    sleep: async () => taken?.(),
  } as never;
};

beforeEach(() => {
  world.panes = [{ terminal: "t1", program: { agent: "claude" } }];
  world.focused = null;
  world.runs = [];
  world.onFocus = (terminal) => (world.focused = { terminal });
  pasting.busy = 0;
});
afterEach(() => vi.useRealTimers());

test("a terminal that has closed is found before the clipboard is written", async () => {
  world.panes = [];
  const cx = context() as unknown as { clip: () => string };
  const done = await pasteInto(target, "note text", cx as never);
  expect(done).toEqual({ ok: false, text: "bash has closed: nothing was pasted." });
  expect(cx.clip()).toBe("before");
  expect(world.runs).toEqual([]);
});

test("a clipboard another program took is not pasted", async () => {
  let clip = "";
  const cx = {
    write_to_clipboard: (t: string) => (clip = t),
    read_from_clipboard: () => clip,
    sleep: async () => (clip = "someone else's"),
  };
  const done = await pasteInto(target, "note text", cx as never);
  expect(done.text).toBe("Another program took the clipboard: nothing was pasted.");
  expect(world.runs).not.toContain("terminal.paste");
});

test("a terminal that closes while the clipboard settles is not pasted into", async () => {
  const cx = context(() => (world.panes = []));
  const done = await pasteInto(target, "note text", cx);
  expect(done.text).toBe("bash has closed: nothing was pasted.");
  expect(world.runs).not.toContain("terminal.paste");
});

test("a keyboard that lands elsewhere pastes nothing", async () => {
  world.onFocus = () => (world.focused = { terminal: "t2" });
  world.panes.push({ terminal: "t2" });
  const done = await pasteInto(target, "note text", context());
  expect(done.text).toBe("The keyboard didn't reach bash: nothing was pasted.");
  expect(world.runs).not.toContain("terminal.paste");
});

test("an agent that quit while the keyboard moved is not pasted into", async () => {
  world.onFocus = (terminal) => {
    world.focused = { terminal };
    world.panes = [{ terminal }];
  };
  const done = await pasteInto(target, "note text", context());
  expect(done.text).toBe("bash has quit: nothing was pasted.");
  expect(world.runs).not.toContain("terminal.paste");
});

test("a paste that goes through pastes once and says so", async () => {
  const done = await pasteInto(target, "note text", context());
  expect(done).toEqual({ ok: true, text: "Pasted into bash." });
  expect(world.runs.filter((r) => r === "terminal.paste")).toHaveLength(1);
  expect(pasting.busy).toBe(0);
});

test("a paste that never finished stops holding the button after a few seconds", () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  // What a cancelled task leaves: `finally` never ran.
  pasting.busy = Date.now();
  expect(isBusy()).toBe(true);
  vi.setSystemTime(1_000_000 + 6000);
  expect(isBusy()).toBe(false);
});
