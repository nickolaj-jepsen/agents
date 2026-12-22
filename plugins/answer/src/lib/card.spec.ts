import { textOf } from "@agents/kit-core/lines.ts";
import { describe, expect, test } from "vitest";

import { type CardRow, type CardState, cardRows } from "./card.ts";
import { apply, type Action, type Form, newDraft, parse, view } from "./forms.ts";

function formOf(text: string): Form {
  const form = parse(text);
  if (!form) throw new Error("the text asks nothing");
  return form;
}

const ROUND = `Context for the round.

**Q1. Which bar?**

- **A.** One default.
- **B.** By kind.

> **Recommended:** A.

---

**Q2. Lower the target?**

> **Recommended:** Yes.`;

const SEVERAL = `**Q1. Which checks should run?**

- **A.** lint
- **B.** types
- **C.** tests

> **Recommended:** A and C.`;

const FROM_B = `**Q1. Which one?**

- **B.** Keep it.
- **C.** Drop it.
- **D.** Wait.`;

const DETAILED = `**Q1. Which one?**

- **A.** First.
  More about first.
- **B.** Second.
  - a list
  - of two`;

/** A pick list is made by a half, not parsed: its rows carry no printed key. */
const PICKS: Form = {
  kind: "picks",
  items: [
    {
      label: "1",
      title: "Which branch?",
      body: "Three worktrees, the size of each.",
      options: [
        { key: "", text: "A. thing", detail: "" },
        { key: "", text: "other", detail: "" },
      ],
    },
  ],
};

/** What a half passes today: Claude's choices, pi's differ in the four options. */
const CLAUDE: CardState = {
  width: 60,
  here: true,
  live: true,
  body: "all",
  detail: "whole",
  strip: "any",
  writeMarks: "single",
};
const PI: CardState = {
  ...CLAUDE,
  body: "picks",
  detail: "clamped",
  strip: "key",
  writeMarks: "question",
};

const rows = (form: Form, step: number, state: CardState, actions: Action[] = []) => {
  const draft = actions.reduce((d, a) => apply(form, d, a), newDraft(form));
  return cardRows(view(form, { ...draft, step }, "after"), step, state);
};
const kinds = (list: CardRow[]) => list.map((row) => row.kind);
const words = (row: CardRow | undefined) =>
  row && "lines" in row ? row.lines.map(textOf).join("\n") : "";

describe("cardRows, a question", () => {
  const form = formOf(ROUND);

  test("one choice: heading, each option, the write-in, the note, the recommendation", () => {
    const list = rows(form, 0, CLAUDE);
    expect(kinds(list)).toEqual(["heading", "choice", "choice", "choice", "note", "recommended"]);
    const choices = list.filter((row) => row.kind === "choice");
    expect(words(choices[0])).toContain("A");
    expect(words(choices[0])).toContain("One default.");
    expect(words(choices[0])).toContain("Recommended");
    expect(words(choices[1])).not.toContain("Recommended");
    expect(words(choices[2])).toContain("Write your own answer");
    expect(choices.map((row) => row.kind === "choice" && row.entry)).toEqual([0, 1, 2]);
    expect(words(list.find((row) => row.kind === "note"))).toContain("Add a note");
  });

  test("a card with no options offers the recommendation to take", () => {
    const list = rows(form, 1, CLAUDE);
    expect(kinds(list)).toEqual(["heading", "choice", "choice", "note"]);
    expect(words(list[1])).toContain("Yes");
  });

  test("a chosen option is marked and a write-in shows the words", () => {
    const list = rows(form, 0, CLAUDE, [{ do: "pick", entry: 0 }]);
    expect(words(list[1])).toContain("●");
    const written = rows(form, 0, CLAUDE, [{ do: "write", text: "my own" }]);
    expect(words(written.filter((row) => row.kind === "choice").at(-1))).toContain("my own");
  });

  test("the note shows its words", () => {
    const list = rows(form, 0, CLAUDE, [{ do: "note", text: "mind the gap" }]);
    expect(words(list.find((row) => row.kind === "note"))).toContain("mind the gap");
  });

  test("a card that is not live hides an unchosen write-in and an empty note", () => {
    const quiet = { ...CLAUDE, live: false };
    expect(kinds(rows(form, 0, quiet))).toEqual(["heading", "choice", "choice", "recommended"]);
    const written = rows(form, 0, quiet, [
      { do: "write", text: "mine" },
      { do: "go", step: 0 },
      { do: "note", text: "n" },
    ]);
    expect(kinds(written)).toEqual([
      "heading",
      "choice",
      "choice",
      "choice",
      "note",
      "recommended",
    ]);
  });

  test("a recommendation of several has a Take row when live, with its keys", () => {
    const several = formOf(SEVERAL);
    const list = rows(several, 0, CLAUDE);
    expect(kinds(list)).toEqual([
      "heading",
      "choice",
      "choice",
      "choice",
      "choice",
      "note",
      "recommended",
      "take",
    ]);
    const take = list.find((row) => row.kind === "take");
    expect(take && "text" in take && take.text).toBe("Take A, C");
    expect(kinds(rows(several, 0, { ...CLAUDE, live: false }))).not.toContain("take");
    expect(kinds(rows(form, 0, CLAUDE))).not.toContain("take");
  });

  test("the options of a list that runs on from B keep their letters and the write-in follows", () => {
    const list = rows(formOf(FROM_B), 0, CLAUDE);
    const text = list.filter((row) => row.kind === "choice").map(words);
    expect(text[0]).toMatch(/B/);
    expect(text[2]).toMatch(/D/);
    expect(text[3]).toMatch(/E/);
    expect(text[3]).toContain("Write your own answer");
  });

  test("a detail of plain words is the option's, a detail of blocks is a row of its own", () => {
    const form2 = formOf(DETAILED);
    const claude = rows(form2, 0, CLAUDE);
    expect(words(claude.find((row) => row.kind === "choice"))).toContain("More about first");
    const block = claude.find((row) => row.kind === "detail");
    expect(block && "entry" in block && block.entry).toBe(1);
    const pi = rows(form2, 0, PI);
    expect(kinds(pi)).not.toContain("detail");
  });

  test("the body is a row for every round in Claude and only for a pick list in pi", () => {
    expect(kinds(rows(PICKS, 0, PI))).toContain("body");
    const withBody = formOf(`**Q1. Which?**

Some body text here.

- **A.** yes
- **B.** no`);
    expect(kinds(rows(withBody, 0, CLAUDE))).toContain("body");
    expect(kinds(rows(withBody, 0, PI))).not.toContain("body");
  });

  test("a pick list's row loses a lettered start in Claude only", () => {
    const text = (state: CardState) =>
      rows(PICKS, 0, state)
        .filter((row) => row.kind === "choice")
        .map(words);
    expect(text(CLAUDE)[0]).not.toContain("A. thing");
    expect(text(CLAUDE)[0]).toContain("thing");
    expect(text(PI)[0]).toContain("A. thing");
  });

  test("the write-in's marks follow the question in pi and stay single in Claude", () => {
    const several = formOf(SEVERAL);
    const claude = rows(several, 0, CLAUDE)
      .filter((row) => row.kind === "choice")
      .at(-1);
    const pi = rows(several, 0, PI)
      .filter((row) => row.kind === "choice")
      .at(-1);
    expect(words(claude)).toContain("○");
    expect(words(pi)).toContain("□");
  });

  test("names for hits come from the half, and only for a live card", () => {
    const hit = (name: string) => `q-${name}`;
    const list = rows(form, 0, { ...CLAUDE, hit });
    const heading = list[0];
    expect(
      heading && "lines" in heading && heading.lines.every((l) => l.hit === "q-activate"),
    ).toBe(true);
    const choice = list[1];
    expect(choice && "lines" in choice && choice.lines[0]?.hit).toBe("q-choose-0");
    expect(kinds(list)).toEqual(kinds(rows(form, 0, CLAUDE)));
  });

  test("a write-in being typed shows its words under the pointer, and the saved ones wait", () => {
    const saved: Action[] = [{ do: "write", text: "my own" }];
    const typing = rows(
      form,
      0,
      { ...CLAUDE, writing: { field: "write", text: "an embedded st" } },
      saved,
    );
    const row = typing.filter((r) => r.kind === "choice").at(-1);
    expect(words(row)).toMatch(/^❯ .*an embedded st$/);
    expect(words(typing[0])).not.toContain("❯");
    const emptied = rows(form, 0, { ...CLAUDE, writing: { field: "write", text: "" } });
    expect(words(emptied.filter((r) => r.kind === "choice").at(-1))).toContain(
      "Write your own answer",
    );
  });

  test("a note being typed shows its words, and the write-in stays as it was", () => {
    const list = rows(form, 0, { ...CLAUDE, writing: { field: "note", text: "mind" } });
    expect(words(list.find((r) => r.kind === "note"))).toContain("❯ Note: mind");
    expect(words(list.filter((r) => r.kind === "choice").at(-1))).toContain(
      "Write your own answer",
    );
  });

  test("the pointer on a pick hovers its row, except the answer already chosen", () => {
    const hovered = rows(form, 0, { ...PI, hovered: { kind: "pick", step: 0, entry: 1 } });
    const plain = rows(form, 0, PI);
    expect(hovered[2]).not.toEqual(plain[2]);
    expect(hovered[1]).toEqual(plain[1]);
  });
});

describe("cardRows, the closing row", () => {
  const form = formOf(ROUND);
  const review = (state: CardState, actions: Action[] = []) => {
    const draft = actions.reduce((d, a) => apply(form, d, a), newDraft(form));
    return cardRows(view(form, { ...draft, step: 2 }, "after"), 2, state);
  };

  test("unanswered: the count and Fill prompt, no note", () => {
    const list = review(CLAUDE);
    expect(kinds(list)).toEqual(["closing"]);
    expect(words(list[0])).toContain("0 of 2 answered");
  });

  test("answered: the count follows, a note stands under it", () => {
    const list = review(CLAUDE, [
      { do: "pick", entry: 0 },
      { do: "go", step: 1 },
      { do: "pick", entry: 0 },
    ]);
    expect(words(list[0])).toContain("2 of 2 answered");
    const noted = cardRows(
      { ...view(form, { ...newDraft(form), step: 2, note: "all done" }, "after") },
      2,
      CLAUDE,
    );
    expect(kinds(noted)).toEqual(["closing", "note"]);
    expect(words(noted[1])).toContain("all done");
  });

  test("a note being written has a row, first with no words and then with what is typed", () => {
    const list = review({ ...CLAUDE, writing: { field: "note", text: "" } });
    expect(kinds(list)).toEqual(["closing", "note"]);
    expect(words(list[1])).toContain("❯ Note: Add a note");
    expect(words(list[0])).not.toContain("❯");
    const typed = review({ ...CLAUDE, writing: { field: "note", text: "roll out sl" } });
    expect(words(typed[1])).toContain("❯ Note: roll out sl");
  });

  test("sent says so, and a card not live draws the count alone", () => {
    expect(words(review({ ...CLAUDE, sent: true })[0])).toContain("Sent");
    const hit = (name: string) => `x-${name}`;
    const live = review({ ...CLAUDE, hit })[0];
    expect(live && "lines" in live && live.lines.some((l) => l.spans.some((s) => s.hit))).toBe(
      true,
    );
    const quiet = review({ ...CLAUDE, live: false, hit })[0];
    expect(quiet && "lines" in quiet && quiet.lines.some((l) => l.spans.some((s) => s.hit))).toBe(
      false,
    );
  });
});
