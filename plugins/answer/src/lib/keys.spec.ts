import { describe, expect, test } from "vitest";

import { apply, type Action, type Draft, type Form, newDraft, parse, view } from "./forms.ts";
import { keyAction } from "./keys.ts";

function formOf(text: string): Form {
  const form = parse(text);
  if (!form) throw new Error("the text asks nothing");
  return form;
}

const steps = (form: Form, actions: Action[], start?: Draft) =>
  actions.reduce((draft, action) => apply(form, draft, action), start ?? newDraft(form));

const ROUND = `**Q1. Which bar?**

- **A.** One default.
- **B.** By kind.
- **C.** A second pick.

> **Recommended:** A.

---

**Q2. Lower the target?**

> **Recommended:** Yes.`;

const SEVERAL = `**Q1. Which checks should run?**

- **A.** lint
- **B.** types
- **C.** tests

> **Recommended:** A and C.`;

// A list's letters run on from its first, which may be B: the printed keys have a gap at A.
const FROM_B = `**Q1. Which one?**

- **B.** Keep it.
- **C.** Drop it.
- **D.** Wait.`;

const WRITE_ONLY = `**Q1. Which licence?**

---

**Q2. Which name?**`;

const NUMBERED = `Ways to close the gap:

1. **Accept it:** the smallest change.
2. **Read the report:** an hour behind.
3. **Use the logs:** real time.

Which do you want?`;

const PICKS = `2 findings from 4 runs

1. The default bar cuts the ideas you act on · 2/3 · S · build
2. The funnel is wide and slow · 3/3 · M · /grill-me

**Top pick: 1.** Make it the default.`;

const letters = (text: string, lettering?: "unused" | "after", actions: Action[] = []) => {
  const form = formOf(text);
  return view(form, steps(form, actions), lettering).item?.entries.map((entry) => entry.letter);
};

describe("an entry's letter", () => {
  test("is the key the message printed, and the rows it printed none for take the next ones", () => {
    expect(letters(ROUND)).toEqual(["A", "B", "C", "D"]);
    // A yes with no options to pick from is A, and its write-in B.
    expect(letters(ROUND, "unused", [{ do: "go", step: 1 }])).toEqual(["A", "B"]);
    expect(letters(NUMBERED)).toEqual(["1", "2", "3", "4"]);
    // A pick list's rows print no letter of their own: each takes one by its place.
    expect(letters(PICKS, "unused", [{ do: "go", step: 1 }])).toEqual(["A", "B", "C"]);
  });

  test("with a gap in the printed keys, the write-in takes the first one free or the one past the last", () => {
    expect(letters(FROM_B)).toEqual(["B", "C", "D", "A"]);
    expect(letters(FROM_B, "after")).toEqual(["B", "C", "D", "E"]);
    // With no gap the two agree.
    for (const text of [ROUND, NUMBERED, PICKS])
      expect(letters(text, "after")).toEqual(letters(text, "unused"));
    expect(letters(PICKS, "after", [{ do: "go", step: 1 }])).toEqual(["A", "B", "C"]);
    expect(letters(ROUND, "after", [{ do: "go", step: 1 }])).toEqual(["A", "B"]);
  });
});

describe("a key on the round", () => {
  const at = (text: string, actions: Action[] = [], lettering?: "unused" | "after") => {
    const form = formOf(text);
    return view(form, steps(form, actions), lettering);
  };

  test("moves, opens the note, toggles the review and gives the keys back", () => {
    const v = at(ROUND);
    expect(keyAction("j", v)).toEqual({ kind: "move", delta: 1 });
    expect(keyAction("k", v)).toEqual({ kind: "move", delta: -1 });
    expect(keyAction("n", v)).toEqual({ kind: "note", step: 0 });
    expect(keyAction("r", v)).toEqual({ kind: "review" });
    expect(keyAction("escape", v)).toEqual({ kind: "release" });
    const review = at(ROUND, [{ do: "review" }]);
    expect(keyAction("n", review)).toEqual({ kind: "note", step: 2 });
    expect(keyAction("r", review)).toEqual({ kind: "review" });
  });

  test("picks a row by its letter, either case, or by its place", () => {
    const v = at(ROUND);
    expect(keyAction("b", v)).toEqual({ kind: "pick", step: 0, entry: 1 });
    expect(keyAction("B", v)).toEqual({ kind: "pick", step: 0, entry: 1 });
    expect(keyAction("2", v)).toEqual({ kind: "pick", step: 0, entry: 1 });
    // The write-in is a row like the others: a pick of it opens its field.
    expect(keyAction("d", v)).toEqual({ kind: "pick", step: 0, entry: 3 });
    expect(keyAction("4", v)).toEqual({ kind: "pick", step: 0, entry: 3 });
    expect(keyAction("e", v)).toBeUndefined();
    expect(keyAction("5", v)).toBeUndefined();
    // A gap in the printed keys: the write-in's letter is the one its lettering gave it.
    expect(keyAction("a", at(FROM_B))).toEqual({ kind: "pick", step: 0, entry: 3 });
    expect(keyAction("a", at(FROM_B, [], "after"))).toBeUndefined();
    expect(keyAction("e", at(FROM_B, [], "after"))).toEqual({ kind: "pick", step: 0, entry: 3 });
  });

  test("clears an answer, and takes a recommendation of several", () => {
    expect(keyAction("x", at(ROUND))).toBeUndefined();
    expect(keyAction("x", at(ROUND, [{ do: "pick", entry: 1 }]))).toEqual({
      kind: "clear",
      step: 0,
    });
    // One recommended option is a press on its row; several are one key.
    expect(keyAction("y", at(ROUND))).toBeUndefined();
    expect(keyAction("y", at(SEVERAL))).toEqual({ kind: "accept", step: 0 });
  });

  test("on the review fills or sends the reply, and with none goes back to the top", () => {
    const empty = at(ROUND, [{ do: "review" }]);
    expect(keyAction("enter", empty)).toEqual({ kind: "top" });
    expect(keyAction("f", empty)).toBeUndefined();
    expect(keyAction("s", empty)).toBeUndefined();
    const answered = at(ROUND, [{ do: "pick", entry: 1 }, { do: "review" }]);
    expect(keyAction("enter", answered)).toEqual({ kind: "fill" });
    expect(keyAction("f", answered)).toEqual({ kind: "fill" });
    expect(keyAction("s", answered)).toEqual({ kind: "send" });
    // The review has no rows to pick or clear.
    expect(keyAction("a", answered)).toBeUndefined();
    expect(keyAction("1", answered)).toBeUndefined();
    expect(keyAction("x", answered)).toBeUndefined();
  });

  test("on a question enter fills the reply, and with none does nothing", () => {
    expect(keyAction("enter", at(ROUND))).toBeUndefined();
    expect(keyAction("enter", at(ROUND, [{ do: "pick", entry: 1 }]))).toEqual({ kind: "fill" });
  });

  test("enter opens a write-in that is the only row, until it has words", () => {
    expect(keyAction("enter", at(WRITE_ONLY))).toEqual({ kind: "pick", step: 0, entry: 0 });
    const written: Action[] = [{ do: "write", text: "MIT" }];
    // The write goes on to the next question, which is still to be written.
    expect(keyAction("enter", at(WRITE_ONLY, written))).toEqual({
      kind: "pick",
      step: 1,
      entry: 0,
    });
    expect(keyAction("enter", at(WRITE_ONLY, [...written, { do: "go", step: 0 }]))).toEqual({
      kind: "fill",
    });
  });

  test("off the review, f and s are no keys of the round's", () => {
    const v = at(ROUND, [{ do: "pick", entry: 1 }]);
    expect(keyAction("s", v)).toBeUndefined();
  });
});
