import { describe, expect, test } from "vitest";
import { apply, type Held, newDraft, parse, reply, view } from "./forms.ts";
import { aboutWords, isAbout, readTyped, typedReply } from "./typed.ts";

function heldOf(text: string): Held {
  const form = parse(text);
  if (!form) throw new Error("the text asks nothing");
  return { form, draft: newDraft(form) };
}

const ROUND = heldOf(`**Q1. Which bar?**

- **A.** One default.
- **B.** By kind.

> **Recommended:** A.

---

**Q2. Which checks?**

- **A.** lint
- **B.** types
- **C.** tests

> **Recommended:** A and C.

---

**Q3. Push it?**

> **Recommended:** Yes.

---

**Q4. How many?**

> **Recommended:** 5 to 6.

---

**Q5. What about the old flag?**`);

const said = (text: string, held = ROUND, isFilled = false) => {
  const typed = readTyped(held, text, isFilled);
  return typed && typedReply(typed);
};

describe("answers typed in the prompt", () => {
  test.each([
    ["1a", "Q1: A"],
    ["1B", "Q1: B"],
    ["q1 b", "Q1: B"],
    ["1 b", "Q1: B"],
    ["1. b", "Q1: B"],
    ["Q1: B", "Q1: B"],
    ["1a 2b 3 yes, but only on main", "Q1: A\nQ2: B\nQ3: yes, but only on main"],
    ["1a, 2 a+c, 3 yes", "Q1: A\nQ2: A, C\nQ3: yes"],
    ["1a; 2b,c; 3: no", "Q1: A\nQ2: B, C\nQ3: no"],
    ["1 a 2 b 3 no 4 yes", "Q1: A\nQ2: B\nQ3: no\nQ4: yes"],
    ["1a\n4: seven\n5 drop it", "Q1: A\nQ4: seven\nQ5: drop it"],
    ["3 yes, 5 drop it", "Q3: yes\nQ5: drop it"],
    ["1: keep 3 copies\n2a", "Q1: keep 3 copies\nQ2: A"],
    ["5: same as Q1, really 2b", "Q2: B\nQ5: same as Q1, really"],
  ])("%j", (typed, want) => expect(said(typed)).toBe(want));

  test("words after a key are the answer's note", () => {
    expect(said("1a but only on main")).toBe("Q1: A\n    Note: but only on main");
    expect(said("1b, rename it later 3 yes")).toBe("Q1: B\n    Note: rename it later\nQ3: yes");
  });

  test("what follows a blank line is sent under the answers as it is", () => {
    expect(said("1a 3 yes\n\nAlso rename the folder.\n\nThen push.")).toBe(
      "Q1: A\nQ3: yes\n\nAlso rename the folder.\n\nThen push.",
    );
    expect(said("1a\n\n3 yes")).toBe("Q1: A\nQ3: yes");
  });

  test("they join the answers the cards have", () => {
    const clicked = { ...ROUND, draft: apply(ROUND.form, ROUND.draft, { do: "pick", entry: 1 }) };
    expect(said("3 yes", clicked)).toBe("Q1: B\nQ3: yes");
    expect(said("1a", clicked)).toBe("Q1: A");
  });

  test.each([
    "never mind",
    "yes",
    "a",
    "1",
    "10:30 works for me",
    "1.5 is too low",
    "3 things first: rename it",
    "3 a day is too many",
    "1 more thing, can you push?",
    "2 and 3 look wrong",
    "Q2 and Q3 look fine",
    "Q5 is unclear",
    "1. Fix the parser\n2. Add tests",
    "1) fix it\n2) push",
    "7a",
    "1z",
    "1/2 of it",
    "/answer",
    "3 yes 5 drop it",
    "how would 1a work?",
    "",
    "   ",
  ])("%j is a message", (typed) => expect(readTyped(ROUND, typed)).toBeNull());

  test("a pasted file is not read", () => {
    expect(readTyped(ROUND, `1a ${"x ".repeat(4000)}`)).toBeNull();
  });
});

describe("the filled reply, edited", () => {
  const draft = [
    { do: "pick", entry: 1 },
    { do: "note", text: "two\nlines" },
    { do: "go", step: 2 },
    { do: "accept" },
    { do: "review" },
    { do: "note", text: "and\nquickly" },
  ].reduce((d, a) => apply(ROUND.form, d, a as never), ROUND.draft);
  const filled = reply(ROUND.form, draft);

  test("reads back as the answers it was made from", () => {
    const typed = readTyped({ ...ROUND, draft }, filled, true);
    expect(typed?.held.draft).toEqual({
      ...draft,
      answers: typed?.held.draft.answers,
      from: undefined,
    });
    expect(typed && typedReply(typed)).toBe(filled);
  });

  test("an answer taken out of it is taken back", () => {
    const less = filled.replace("Q3: yes\n", "");
    expect(less).not.toBe(filled);
    const typed = readTyped({ ...ROUND, draft }, less, true);
    expect(typed && view(typed.held.form, typed.held.draft).answered).toBe(1);
  });
});

describe("a lone question", () => {
  const LONE = heldOf(`Where should the cache live?

- **A.** In memory.
- **B.** On disk.

I'd pick B. Which one?`);
  const MENU = heldOf(`Ways to close the gap:

1. **Accept it:** the smallest change.
2. **Read the report:** about an hour behind.

Which do you want?`);

  test("needs no label, and only an answer is one", () => {
    expect(said("b", LONE)).toBe("B");
    expect(said("B, but later", LONE)).toBe("B\n    Note: but later");
    expect(said("yes", LONE)).toBe("yes");
    expect(said("2", MENU)).toBe("2");
    for (const text of ["a better idea: neither", "2 things", "both", "I like b"])
      expect(readTyped(LONE, text)).toBeNull();
  });
});

describe("a question about a question", () => {
  test("is one by its opening, or when it is all that was typed", () => {
    const item = ROUND.form.items[4]!;
    expect(aboutWords(item, " how would that work? ")).toBe("About Q5: how would that work?");
    expect(isAbout(ROUND, "About Q5: how would that work?")).toBe(true);
    expect(isAbout(ROUND, "Q5: how would that work?")).toBe(true);
    expect(isAbout(ROUND, "About Q9: what?")).toBe(false);
    expect(isAbout(ROUND, "1a 5: how would that work?")).toBe(false);
    expect(isAbout(ROUND, "5: drop it")).toBe(false);
  });
});
