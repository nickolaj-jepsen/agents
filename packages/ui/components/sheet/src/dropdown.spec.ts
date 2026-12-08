import { textOf, widthOf } from "@agents/kit-core/lines.ts";
import { expect, it } from "vitest";
import { dropdownWidth, dropdownLines } from "./dropdown.ts";

it("matches the pre-sheet folder dropdown including the bottom-edge keys", () => {
  const rows = [
    { label: "VS Code", hit: "code" },
    { label: "Zed" },
    { label: "Sublime Merge", disabled: true, note: "not installed" },
    { label: "Files" },
    { label: "Terminal" },
    { label: "Notes" },
    { label: "Copy path" },
  ];
  const width = dropdownWidth(160, "Open folder", rows);
  const lines = dropdownLines({
    title: "Open folder",
    rows,
    width,
    selected: "code",
    hint: "↑↓ enter esc",
  });
  expect(lines.map(textOf)).toEqual([
    "╭─ Open folder ─────────────────╮",
    "│▸ VS Code                      │",
    "│  Zed                          │",
    "│  Sublime Merge  not installed │",
    "│  Files                        │",
    "│  Terminal                     │",
    "│  Notes                        │",
    "│  Copy path                    │",
    "╰──────────────── ↑↓ enter esc ─╯",
  ]);
  expect(lines.every((l) => widthOf(l) === width)).toBe(true);
  expect(lines[1]?.spans.slice(1, -1).every((s) => s.hit === "code")).toBe(true);
});

it("clamps a long title, wide choices and a clickable host hint without wrapping", () => {
  const rows = [
    { label: "界".repeat(60), note: "first" },
    { label: "folder\nname", note: "second" },
  ];
  const width = dropdownWidth(24, "Long title", rows, "some very long repo name");
  const lines = dropdownLines({
    title: "Long title",
    context: "some very long repo name",
    rows,
    width,
    start: 1,
    count: 1,
    hint: "Close",
    hintHit: "close",
  });
  expect(lines).toHaveLength(3);
  expect(lines.every((l) => widthOf(l) === width)).toBe(true);
  expect(textOf(lines[1]!)).toContain("folder name");
  expect(lines[2]?.spans.find((s) => s.hit === "close")?.text).toBe(" Close ");
});
