import { describe, expect, it } from "vitest";
import {
  ASK_CAPS,
  ASK_VERSION,
  askValue,
  MAX_OPTIONS,
  MAX_QUESTIONS,
  MAX_VALUE,
  plainText,
  readAsk,
} from "./ask.ts";

const long = (n: number) => "x".repeat(n + 50);
const option = (label: string, description = "") => ({ label, description });
const input = (question: string, options = [option("A", "a"), option("B")]) => ({
  questions: [{ header: "H", question, options }],
});

describe("the writer and the reader", () => {
  it("agree on a question: what one writes, the other reads back", () => {
    const value = askValue("c1", {
      questions: [
        { header: "H", question: "Which?", options: [option("A", "a"), { label: "B" }] },
        {
          header: "",
          question: "And?",
          multiSelect: true,
          options: [option("1"), option("2"), option("3")],
        },
      ],
    });
    expect(readAsk(value)).toEqual({
      id: "c1",
      questions: [
        {
          header: "H",
          question: "Which?",
          multi: false,
          options: [option("A", "a"), option("B", "")],
        },
        {
          header: "",
          question: "And?",
          multi: true,
          options: [option("1"), option("2"), option("3")],
        },
      ],
    });
  });

  it("maps Antigravity ask_question string options and is_multi_select", () => {
    const value = askValue("agy-1", {
      questions: [
        {
          question: "Which approach?",
          options: ["(Recommended) First", "Second"],
          is_multi_select: true,
        },
      ],
    });
    expect(readAsk(value)).toEqual({
      id: "agy-1",
      questions: [
        {
          header: "",
          question: "Which approach?",
          multi: true,
          options: [option("(Recommended) First"), option("Second")],
        },
      ],
    });
  });

  it("agree at the caps: the longest value the writer makes is one the reader takes", () => {
    const full = {
      header: long(ASK_CAPS.header),
      question: long(ASK_CAPS.question),
      options: Array.from({ length: MAX_OPTIONS + 1 }, () =>
        option(long(ASK_CAPS.label), long(ASK_CAPS.description)),
      ),
    };
    const value = askValue(long(ASK_CAPS.id), {
      questions: Array.from({ length: MAX_QUESTIONS + 1 }, () => full),
    })!;
    expect(value.length).toBeLessThan(MAX_VALUE);
    const ask = readAsk(value)!;
    expect(ask.id).toHaveLength(ASK_CAPS.id);
    expect(ask.questions).toHaveLength(MAX_QUESTIONS);
    expect(ask.questions[0]!.header).toHaveLength(ASK_CAPS.header);
    expect(ask.questions[0]!.question).toHaveLength(ASK_CAPS.question);
    expect(ask.questions[0]!.options).toHaveLength(MAX_OPTIONS);
    expect(ask.questions[0]!.options[0]!.label).toHaveLength(ASK_CAPS.label);
    expect(ask.questions[0]!.options[0]!.description).toHaveLength(ASK_CAPS.description);
  });

  it("agree on hostile text: it is spaces by the time it is written, and stays so when read", () => {
    const hostile = "a\x00b\x1bc\u202ed\u2067e\u200bf\u200fg\u061ch\u2028i\u2029j\ufeffk\u00adl";
    const value = askValue("c1", input(hostile, [option(hostile, hostile), option("-x")]))!;
    expect(value).not.toMatch(/[\u202e\u2067\u200b\u200f\u061c\u2028\u2029\ufeff\u00ad]/);
    const q = readAsk(value)!.questions[0]!;
    expect(q.question).toBe("a b c d e f g h i j k l");
    expect(q.options[0]).toEqual(option("a b c d e f g h i j k l", "a b c d e f g h i j k l"));
    expect(q.options[1]!.label).toBe("-x");
  });

  it("a question the writer keeps but a letter cannot answer reads as none", () => {
    // One option, or a blank question: written as it is, and refused by the reader.
    expect(readAsk(askValue("c1", input("Which?", [option("A")])))).toBeNull();
    expect(readAsk(askValue("c1", input("  ")))).toBeNull();
  });
});

describe("askValue", () => {
  it("is nothing for an input with no questions", () => {
    expect(askValue("c1", undefined)).toBeUndefined();
    expect(askValue("c1", { questions: "x" })).toBeUndefined();
    expect(askValue("c1", { questions: [] })).toBeUndefined();
  });

  it("names its version, and keeps punctuation a shell or a label could trip on", () => {
    const value = askValue("c1", input("Which?", [option('a=b,"c"'), option("-x")]))!;
    const parsed = JSON.parse(value);
    expect(parsed.v).toBe(ASK_VERSION);
    expect(parsed.questions[0].options.map((o: { label: string }) => o.label)).toEqual([
      'a=b,"c"',
      "-x",
    ]);
  });

  it("writes a malformed question or option as empty text, not as an error", () => {
    const parsed = JSON.parse(askValue("c1", { questions: [null, { options: [7, null] }] })!);
    expect(parsed.questions).toEqual([
      { header: "", question: "", multi: false, options: [] },
      { header: "", question: "", multi: false, options: [option(""), option("")] },
    ]);
  });
});

describe("readAsk", () => {
  const label = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ v: ASK_VERSION, id: "c1", ...input("Which?"), ...over }).replace(
      /"options":\[\{"label":"A","description":"a"\},\{"label":"B","description":""\}\]/,
      '"multi":false,"options":[{"label":"A","description":"a"},{"label":"B","description":""}]',
    );

  it("takes this version and no other", () => {
    expect(readAsk(label())).not.toBeNull();
    expect(readAsk(label({ v: 2 }))).toBeNull();
    expect(readAsk(label({ v: "1" }))).toBeNull();
  });

  it("refuses what the writer would not have written", () => {
    expect(readAsk("")).toBeNull();
    expect(readAsk("{")).toBeNull();
    expect(readAsk(7)).toBeNull();
    expect(readAsk(label({ id: "" }))).toBeNull();
    expect(readAsk(label({ id: long(ASK_CAPS.id) }))).toBeNull();
    expect(readAsk(label({ questions: [] }))).toBeNull();
    expect(readAsk(" ".repeat(MAX_VALUE + 1))).toBeNull();
  });
});

describe("plainText", () => {
  it("cleans, trims and cuts", () => {
    expect(plainText(" a\u00adb\x1b ", 10)).toBe("a b");
    expect(plainText("abcdef", 3)).toBe("abc");
    expect(plainText(5, 3)).toBe("");
  });
});
