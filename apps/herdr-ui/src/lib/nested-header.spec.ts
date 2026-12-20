import { describe, expect, test } from "vitest";
import { label } from "../mods/nested-header/tab-label.js";
import { newSwipe, readPanels, wheelStep } from "../mods/nested-header/wheel.js";
import { dropIndex, moved } from "../shared/drop.js";

const agent = (title: string, extra = {}) => ({
  title,
  terminal: "t1",
  program: { name: "Claude", key: "claude", agent: true },
  ...extra,
});

describe("label", () => {
  test("a tab Herdr named follows the agent's live title", () => {
    expect(label({ name: "Claude", named: true }, agent("✳ fix login"))).toBe("fix login");
    expect(label({ name: "tb1", named: false }, agent("fix login"))).toBe("fix login");
  });
  test("a name the person gave stays", () => {
    expect(label({ name: "mine", named: true }, agent("fix login"))).toBe("mine");
  });
  test("a title that tells nothing falls back to the program", () => {
    expect(label({ name: "tb1", named: false }, agent("~/src/x"))).toBe("Claude");
    expect(label({ name: "tb1", named: false }, agent("me@host"))).toBe("Claude");
    expect(label({ name: "tb1", named: false }, agent("claude"))).toBe("Claude");
  });
  test("a pane that is no agent keeps the program's name", () => {
    const lead = { title: "vim", terminal: "t1", program: { name: "Vim", key: "vim" } };
    expect(label({ name: "tb1", named: false }, lead)).toBe("Vim");
    expect(label({ name: "tb1", named: false }, undefined)).toBe("Terminal");
  });
  test("an Antigravity tab falls back to report.msg when the terminal title is generic", () => {
    const lead = agent("agy… · ~/d/agents", {
      app: "antigravity",
      report: { app: "antigravity", msg: "Refactor parser" },
      program: { name: "Antigravity", key: "antigravity", agent: true },
    });
    expect(label({ name: "tb1", named: false }, lead)).toBe("Refactor parser");
    expect(label({ name: "mine", named: true }, lead)).toBe("mine");
  });
});

describe("wheelStep", () => {
  test("a mouse notch is one tab", () => {
    expect(wheelStep(newSwipe(), { delta_lines: { y: 1 }, delta: { y: 40 } }, 1000)).toBe(
      "tab.prev",
    );
    expect(wheelStep(newSwipe(), { delta_lines: { y: -3 }, delta: { y: -90 } }, 1000)).toBe(
      "tab.next",
    );
  });
  test("a touchpad needs 20 px, then 60 per step, one per 100 ms", () => {
    const s = newSwipe();
    const ev = (y: number) => ({ delta: { y } });
    expect(wheelStep(s, ev(10), 1000)).toBeNull();
    expect(wheelStep(s, ev(10), 1010)).toBe("tab.prev");
    expect(wheelStep(s, ev(50), 1020)).toBeNull();
    expect(wheelStep(s, ev(20), 1030)).toBeNull(); // 70 px, but within 100 ms
    expect(wheelStep(s, ev(1), 1200)).toBe("tab.prev");
  });
  test("a turn starts a new gesture", () => {
    const s = newSwipe();
    wheelStep(s, { delta: { y: 10 } }, 1000);
    expect(wheelStep(s, { delta: { y: -25 } }, 1010)).toBe("tab.next");
  });
});

describe("readPanels", () => {
  test("a broken value is an empty object", () => {
    expect(readPanels("{nope")).toEqual({});
    expect(readPanels("[1]")).toEqual({});
    expect(readPanels("null")).toEqual({});
    expect(readPanels(null)).toEqual({});
    expect(readPanels('{"a":"files"}')).toEqual({ a: "files" });
  });
});

describe("dropIndex", () => {
  // Three tabs 100 wide with a 3 gap, starting at 10: [10,110) [113,213) [216,316).
  const row = { sizes: [100, 100, 100], gap: 3 };
  test("the tab under the pointer is where the dragged one lands", () => {
    expect(dropIndex({ ...row, from: 0, fromStart: 10, pointer: 60 })).toBe(0);
    expect(dropIndex({ ...row, from: 0, fromStart: 10, pointer: 150 })).toBe(1);
    expect(dropIndex({ ...row, from: 2, fromStart: 216, pointer: 150 })).toBe(1);
  });
  test("past either end it is the first or last tab", () => {
    expect(dropIndex({ ...row, from: 0, fromStart: 10, pointer: 900 })).toBe(2);
    expect(dropIndex({ ...row, from: 1, fromStart: 113, pointer: -40 })).toBe(0);
  });
  test("tabs of different widths are measured, not counted", () => {
    const sizes = [40, 200, 60];
    expect(dropIndex({ sizes, gap: 3, from: 0, fromStart: 0, pointer: 100 })).toBe(1);
    expect(dropIndex({ sizes, gap: 3, from: 0, fromStart: 0, pointer: 250 })).toBe(2);
  });
});

describe("moved", () => {
  test("the others make room for the held one", () => {
    expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
  });
});
