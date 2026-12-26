import { childrenValue } from "@agents/herdr/children.ts";
import { CHILDREN } from "@agents/herdr/labels.ts";
import { expect, test } from "vitest";
import { childCounts, childRow, childrenOf } from "../mods/nested-spaces/child-row.ts";

const terminal = (app: string, value: string) => ({
  report: { app, state: "working" },
  labels: { [CHILDREN]: value },
});
const kids = [
  { id: "a", name: "scout", state: "working" as const, task: "Map the sidebar", doing: "Reading" },
  { id: "b", name: "fixer", state: "failed" as const, model: "m", cwd: "/w" },
];

test("an agent's children are read off its own label, for the app it reports", () => {
  const value = childrenValue("claude-code", kids);
  expect(childrenOf(terminal("claude-code", value)).children.map((c) => c.name)).toEqual([
    "scout",
    "fixer",
  ]);
  // A label another app left (an agent that died, then another started in the terminal): none.
  expect(childrenOf(terminal("pi", value)).children).toEqual([]);
  expect(childrenOf(undefined).children).toEqual([]);
});

test("a row says what the child is doing, else what it was asked, and its state honestly", () => {
  const [scout, fixer] = childrenOf(terminal("pi", childrenValue("pi", kids))).children;
  expect(childRow(scout!)).toMatchObject({ label: "Working", tone: "working", line: "Reading" });
  expect(childRow(scout!).tooltip).toBe("scout · Working\nMap the sidebar\nNow: Reading");
  expect(childRow(fixer!)).toMatchObject({ label: "Failed", tone: "blocked", line: "" });
  expect(childRow(fixer!).tooltip).toBe("fixer · Failed\nm · /w");
  // Waiting on its parent is not waiting on the person; a finished child is done.
  expect(childRow({ ...scout, state: "waiting" }).tone).toBe("idle");
  expect(childRow({ ...scout, state: "idle" }).label).toBe("Finished");
});

test("the chip counts the children, those that work and those that failed", () => {
  const { children } = childrenOf(terminal("pi", childrenValue("pi", kids)));
  expect(childCounts(children)).toEqual({ total: 2, working: 1, failed: 1 });
  expect(childCounts(children, 3).total).toBe(5);
});
