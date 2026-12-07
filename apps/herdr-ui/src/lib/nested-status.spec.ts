import { expect, test } from "vitest";
import { agentCount, badge, formatShortcut, needCount } from "../mods/nested-status/count.js";

test("counts agree in number", () => {
  expect([0, 1, 2, 5].map(agentCount)).toEqual(["0 agents", "1 agent", "2 agents", "5 agents"]);
  expect([1, 2, 5].map(needCount)).toEqual(["1 needs you", "2 need you", "5 need you"]);
});

test("shortcuts are written the way Herdr writes them", () => {
  expect(formatShortcut("cmd-shift-p", true)).toBe("⇧⌘P");
  expect(formatShortcut("ctrl-shift-p", false)).toBe("Ctrl ⇧ P");
  expect(formatShortcut("ctrl-alt-k", false)).toBe("Ctrl Alt K");
  expect(formatShortcut("secondary-k", false)).toBe("Ctrl K");
  expect(formatShortcut("ctrl--", false)).toBe("Ctrl -");
  expect(formatShortcut("ctrl-a ctrl-b", false)).toBe("Ctrl A, Ctrl B");
  expect(formatShortcut(undefined, false)).toBe("");
});

test("the Dock badge is the count on macOS, and nothing at 0 or elsewhere", () => {
  expect(badge(2, "macos")).toBe("2");
  expect(badge(0, "macos")).toBeNull();
  expect(badge(2, "linux")).toBeNull();
  expect(badge(2, undefined)).toBeNull();
});
