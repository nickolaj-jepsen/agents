import { expect, test } from "vitest";
import { showJump } from "../mods/nested-pane/jump.js";

test("the jump to the end shows only while scrolled up", () => {
  expect(showJump({ scroll: { total: 500, offset: 400, len: 40, from_bottom: 60 } })).toBe(true);
  expect(showJump({ scroll: { total: 500, offset: 460, len: 40, from_bottom: 0 } })).toBe(false);
  expect(showJump({ scroll: null })).toBe(false);
  expect(showJump(undefined)).toBe(false);
});
