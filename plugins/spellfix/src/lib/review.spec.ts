import { expect, test } from "vitest";

import { textOf, type Line } from "@agents/kit-core/lines.ts";
import { tokens } from "@agents/kit-core/tokens.ts";
import {
  ABOVE,
  FINDING_LINES,
  MAX_FINDINGS,
  REVIEW_HIT,
  applyOverrides,
  compactReviewBody,
  findingKey,
  markHit,
  markOfHit,
  reviewBody,
  reviewButtons,
  reviewCaption,
  reviewHeight,
  reviewNotice,
  reviewWindow,
  reviewWidth,
  rowsAbovePrompt,
  rowHit,
  rowOfHit,
  toFindings,
  type Finding,
  type ReviewView,
} from "./review.ts";

const text = "Please fix teh handler, it should seperate the orders";

const miss = (word: string, start: number): Finding["offsets"][number] => ({
  word,
  start,
  end: start + word.length,
});

const finding = (
  word: string,
  fix: string | null,
  at: number,
  kind: Finding["kind"] = "typo",
): Finding => {
  const start = text.indexOf(word, at);
  return {
    word,
    fix,
    kind,
    offsets: [miss(word, start)],
    checked: true,
  } satisfies Finding;
};

const view = (over: Partial<ReviewView> = {}): ReviewView => ({
  text,
  findings: [],
  index: 0,
  top: 0,
  height: 3,
  isChecking: false,
  isPendingAll: false,
  pendingAdd: [],
  hasPersonal: false,
  ...over,
});

const flat = (lines: readonly Line[]) => lines.map(textOf).join("\n");

const spansOf = (lines: readonly Line[], value: string) =>
  lines.flatMap((l) => l.spans.filter((s) => s.text === value));

test("toFindings groups a word's occurrences, reads casing, unsure and extras, and sorts by draft", () => {
  const findings = toFindings(
    [miss("teh", 0), { word: "teh", start: 20, end: 23 }, miss("handler", 5)],
    [{ word: "form", fix: "from", start: 100, end: 104 }],
    new Map([
      ["teh", { kind: "fix", word: "Teh" }],
      ["handler", { kind: "unsure" }],
    ]),
  );
  expect(findings.map((f) => [f.word, f.fix, f.kind, f.offsets.length, f.checked])).toEqual([
    ["teh", "Teh", "casing", 2, false],
    ["handler", null, "unsure", 1, false],
    ["form", "from", "real word", 1, true],
  ]);
});

test("applyOverrides keeps explicit user toggles and leaves other defaults alone", () => {
  const findings = toFindings(
    [miss("teh", 0), miss("seperate", 10)],
    [{ word: "form", fix: "from", start: 20, end: 24 }],
    new Map([
      ["teh", { kind: "fix", word: "Teh" }],
      ["seperate", { kind: "fix", word: "separate" }],
    ]),
  );
  applyOverrides(findings, { teh: true, seperate: false });
  expect(findings.map((f) => [findingKey(f), f.checked])).toEqual([
    ["teh", true],
    ["seperate", false],
    ["form@20", true],
  ]);
});

test("a missed word with no verdict is a typo with no fix yet", () => {
  const [one] = toFindings([miss("teh", 11)], [], new Map());
  expect(one).toMatchObject({ word: "teh", fix: null, kind: "typo", checked: true });
});

test("a window keeps the focused finding whole, only moving as far as it must", () => {
  expect(reviewWindow(0, 8, 3)).toEqual({ top: 0, above: 0, below: 5, rows: 3 });
  expect(reviewWindow(5, 8, 3, 0)).toEqual({ top: 3, above: 3, below: 2, rows: 3 });
  // Inside the window, the top stays where it was.
  expect(reviewWindow(5, 8, 3, 3).top).toBe(3);
  expect(reviewWindow(7, 8, 3, 3).top).toBe(5);
  // Back up: the window follows to keep it in view.
  expect(reviewWindow(0, 8, 3, 5).top).toBe(0);
  // Everything fits: no window.
  expect(reviewWindow(2, 3, 9)).toEqual({ top: 0, above: 0, below: 0, rows: 9 });
  // A previous top past the end is clamped, and a height beyond the cap is the cap.
  expect(reviewWindow(0, 2, 30, 99).rows).toBe(MAX_FINDINGS);
});

test("the height leaves room for the sheet, its footer, its notice and the window's rows", () => {
  // The room is what the sheet may take, so a sheet standing on the prompt has one row fewer
  // (no bottom edge): 24 rows less chrome(2), footer(2) and the two window rows leaves 18.
  expect(reviewHeight(24, { footer: 2, notice: false, foot: "none" })).toBe(9);
  expect(reviewHeight(24, { footer: 2, notice: true, foot: "none" })).toBe(8);
  // A closed sheet on the bottom edge has its own aside.
  expect(reviewHeight(24, { footer: 2, notice: false, foot: "edge" })).toBe(8);
  expect(reviewHeight(45, { footer: 1, notice: true, foot: "none" })).toBe(MAX_FINDINGS);
  // A short terminal still shows a whole finding rather than clipping the sheet to nothing.
  expect(reviewHeight(8, { footer: 3, notice: true, foot: "none" })).toBe(3);
  expect(FINDING_LINES).toBe(2);
});

test("the room above the prompt keeps a row over the sheet and never starves it", () => {
  expect(ABOVE).toBe(1);
  expect(rowsAbovePrompt(24, 8)).toBe(15);
  // A prompt taller than the terminal still leaves a whole finding's room; the sheet clips no
  // differently from before in that case.
  expect(rowsAbovePrompt(4, 10)).toBe(8);
  // Standing with no bottom edge saves a row over the closed sheet.
  const standing = reviewHeight(rowsAbovePrompt(24, 8), {
    footer: 1,
    notice: false,
    foot: "none",
  });
  const closed = reviewHeight(rowsAbovePrompt(24, 8), {
    footer: 1,
    notice: false,
    foot: "edge",
  });
  expect(standing).toBe(closed + 1);
});

test("the width is a dialog's cap with a cell of margin on either side", () => {
  expect(reviewWidth(70)).toBe(68);
  expect(reviewWidth(112)).toBe(72);
  expect(reviewWidth(240)).toBe(72);
  expect(reviewWidth(4)).toBe(2);
});

test("the caption names the plugin and counts what is checked, not what has no fix", () => {
  expect(textOf({ spans: reviewCaption(view()) })).toBe("spellfix");
  expect(textOf({ spans: reviewCaption(view({ pendingAdd: ["Jepsen"] })) })).toBe(
    "spellfix · 1 to learn",
  );
  const findings = [finding("teh", "the", 0), finding("seperate", null, 0)];
  expect(textOf({ spans: reviewCaption(view({ findings })) })).toBe(
    "spellfix · 1 to apply · 2 found",
  );
});

test("the notice shows words waiting to be learned on Apply", () => {
  const line = reviewNotice(view({ pendingAdd: ["Jepsen"] }), 70);
  expect(line && textOf(line)).toBe("will learn: Jepsen");
});

test("the buttons put Apply N on Enter, gate Keep word on hasPersonal, and omit Undo add", () => {
  const findings = [finding("teh", "the", 0), finding("seperate", "separate", 30)];
  const row = reviewButtons(view({ findings, hasPersonal: true }))[0]!;
  expect(row.map((b) => [b.label, b.hotkey, b.hit, b.isLit])).toEqual([
    ["Apply 2", "enter", REVIEW_HIT.applyAll, true],
    ["Toggle", "space", REVIEW_HIT.toggle, undefined],
    ["Keep word", "d", REVIEW_HIT.keep, undefined],
    ["close", "esc", undefined, undefined],
  ]);
  // No personal dictionary: Keep word is hidden.
  expect(
    reviewButtons(view({ findings, hasPersonal: false }))[0]!.some(
      (b) => b.hit === REVIEW_HIT.keep,
    ),
  ).toBe(false);
  // Checking with no fixes yet offers Apply when ready; once Enter is queued, Waiting….
  const checking = [finding("teh", null, 0)];
  expect(reviewButtons(view({ findings: checking, isChecking: true }))[0]![0]!.label).toBe(
    "Apply when ready",
  );
  expect(
    reviewButtons(view({ findings: checking, isChecking: true, isPendingAll: true }))[0]![0]!.label,
  ).toBe("Waiting…");
  // When only auto-learned words are pending, Enter commits them.
  expect(reviewButtons(view({ pendingAdd: ["Jepsen"] }))[0]![0]!.label).toBe("Learn");
  // A real word is a typo the model found, so it is not added to the dictionary.
  const word = [finding("form", "from", 0, "real word")];
  expect(
    reviewButtons(view({ findings: word, hasPersonal: true }))[0]!.some(
      (b) => b.hit === REVIEW_HIT.keep,
    ),
  ).toBe(false);
  // Custom toggle key option is honoured.
  expect(reviewButtons(view({ findings }), undefined, { toggleKey: "t" })[0]![1]!.hotkey).toBe("t");
  // With nothing to act on, the row is the way out.
  expect(reviewButtons(view())[0]!.map((b) => b.label)).toEqual(["close"]);
  expect(reviewButtons(view({ findings }), REVIEW_HIT.applyAll)[0]![0]!.hovered).toBe(true);
});

test("unchecked findings do not count as ready to apply", () => {
  const findings = [finding("teh", "the", 0), finding("seperate", "separate", 30)];
  findings[0]!.checked = false;
  expect(textOf({ spans: reviewCaption(view({ findings })) })).toBe(
    "spellfix · 1 to apply · 2 found",
  );
  expect(reviewButtons(view({ findings }))[0]![0]!.label).toBe("Apply 1");
});

test("compactReviewBody draws one line per finding, omits [typo], and windows tall lists", () => {
  const findings = [
    finding("teh", "the", 0),
    { ...finding("seperate", "separate", 30), kind: "real word" as const },
  ];
  const lines = compactReviewBody(view({ findings }), 72, 4);
  expect(lines).toHaveLength(2);
  expect(textOf(lines[0]!)).toContain("❯ ■ teh → the");
  expect(textOf(lines[0]!)).not.toContain("[typo]");
  expect(textOf(lines[1]!)).toContain("[real word]");
  expect(lines[0]!.spans.find((s) => s.text === tokens.glyph.multi.on)?.hit).toBe(markHit(0));
  expect(lines[0]!.spans.find((s) => s.text === "teh")).toMatchObject({ role: "error" });
  expect(spansOf(lines, "the")[0]).toMatchObject({ role: "success" });

  const many = Array.from({ length: 6 }, () => finding("teh", "the", 0));
  const windowed = compactReviewBody(view({ findings: many, index: 4, top: 0 }), 72, 3);
  expect(windowed).toHaveLength(3);
  expect(flat(windowed)).toContain("↑");
  expect(flat(windowed)).toContain("↓ 1 more");
});

test("a finding is two lines: its kind, mark and count, then the draft with the change", () => {
  const findings = [finding("teh", "the", 0)];
  const lines = reviewBody(view({ findings }), 70);
  expect(lines).toHaveLength(FINDING_LINES + 1);
  expect(textOf(lines[0]!)).toBe("❯ ■ [typo]");
  // The keyboard's row has a neutral pointer and a bold label; the mark is the accent.
  expect(lines[0]!.spans.find((s) => s.text === tokens.glyph.pointer)).toMatchObject({
    role: "text",
    bold: true,
  });
  expect(lines[0]!.spans.find((s) => s.text === "[typo]")?.bold).toBe(true);
  expect(lines[0]!.spans.find((s) => s.text === tokens.glyph.multi.on)).toMatchObject({
    role: "accent",
  });
  expect(textOf(lines[1]!)).toContain("teh the");
  expect(spansOf(lines, "teh")[0]).toMatchObject({ role: "error" });
  expect(spansOf(lines, "the")[0]).toMatchObject({ role: "success" });
  // The mark is its own control; the row's text focuses it.
  expect(lines[0]!.spans.find((s) => s.text === "■")?.hit).toBe(markHit(0));
  expect(lines[1]!.spans.every((s) => s.hit === rowHit(0))).toBe(true);
});

test("a finding with no fix underlines the word in the warning role", () => {
  const findings = [finding("teh", null, 0)];
  const [, line] = reviewBody(view({ findings }), 70);
  expect(spansOf([line!], "teh")[0]).toMatchObject({ role: "warning", underline: true });
});

test("an occurrence count is shown beside the kind", () => {
  const start = text.indexOf("teh");
  const findings = [
    { ...finding("teh", "the", 0), offsets: [miss("teh", start), miss("teh", 35)] },
  ];
  expect(textOf(reviewBody(view({ findings }), 70)[0]!)).toBe("❯ ■ [typo] ×2");
});

test("a tall list is a window with the kit's markers and the keyboard's place", () => {
  const words = ["teh", "seperate", "orders", "handler", "Please", "fix", "should", "it"];
  const findings = words.map((word, i) => finding(word, null, i === 0 ? 0 : 0));
  const lines = reviewBody(view({ findings, index: 5, height: 3, top: 0 }), 70);
  const shown = flat(lines);
  expect(shown).toContain("↑ 3 more");
  expect(shown).toContain("↓ 2 more");
  expect(shown).toContain("6/8");
  // Three whole findings, two lines each, then the marker and the progress.
  expect(lines).toHaveLength(3 * FINDING_LINES + 2);
});

test("an empty review says what it is doing and then that nothing is left", () => {
  expect(flat(reviewBody(view({ isChecking: true }), 70))).toBe("Checking for misspellings…");
  expect(flat(reviewBody(view(), 70))).toBe("No misspellings left.");
});

test("the hits name a focused row and the mark that toggles it", () => {
  expect(rowOfHit(rowHit(4))).toBe(4);
  expect(markOfHit(markHit(2))).toBe(2);
  expect(rowOfHit(markHit(2))).toBeUndefined();
  expect(markOfHit(REVIEW_HIT.applyAll)).toBeUndefined();
  expect(rowOfHit(undefined)).toBeUndefined();
});
