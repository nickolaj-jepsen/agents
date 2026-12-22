import { expect, test } from "vitest";
import { newDraft, parse, step } from "./forms.ts";
import { isHeld } from "./held.ts";

const form = parse("**Q1. Which bar?**\n\n- **A.** One\n- **B.** By kind\n\n**Q2. Push?**")!;
const held = step({ form, draft: newDraft(form) }, { do: "pick", entry: 1 });

test("a round is known by its form and its answers, whatever else a version keeps with it", () => {
  // As the session stores it.
  const stored = JSON.parse(JSON.stringify(held));
  expect(isHeld(stored)).toBe(true);
  expect(isHeld({ ...stored, view: { from: "0.6.0" }, later: [1] })).toBe(true);
});

test("what is no round, or lost a part, is refused", () => {
  const { draft } = held;
  for (const value of [
    null,
    undefined,
    "round",
    {},
    { form },
    { form, draft: { ...draft, answers: [] } },
    { form, draft: { ...draft, notes: [""] } },
    { form: { ...form, items: [] }, draft: { ...draft, answers: [], notes: [] } },
    { form: { ...form, kind: "quiz" }, draft },
  ])
    expect(isHeld(value)).toBe(false);
});
