import { plainText, readAsk } from "@agents/herdr/ask.ts";
import { ASK, LEGACY_ASK } from "@agents/herdr/labels.ts";
import { describe, expect, test } from "vitest";
import { answerAction, answerKey, letterIndex, questionText } from "../shared/answer.js";

const option = (label: string, description = "") => ({ label, description });
const question = (over: Record<string, unknown> = {}) => ({
  header: "Database",
  question: "Which database?",
  multi: false,
  options: [option("Postgres"), option("SQLite")],
  ...over,
});
const label = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ v: 1, id: "call-1", questions: [question()], ...over });
const term = (over: Record<string, unknown> = {}, value: string | null = label()) => ({
  address: "t1",
  status: "blocked",
  report: { app: "pi", kind: "question", msg: "", state: "blocked" },
  labels: value === null ? {} : { [ASK]: value },
  ...over,
});

describe("readAsk", () => {
  test("reads the bridge's label", () => {
    expect(readAsk(label())).toEqual({
      id: "call-1",
      questions: [
        {
          header: "Database",
          question: "Which database?",
          multi: false,
          options: [
            { label: "Postgres", description: "" },
            { label: "SQLite", description: "" },
          ],
        },
      ],
    });
  });

  test("takes strings up to the bridge's caps", () => {
    const q = question({
      header: "h".repeat(200),
      question: "q".repeat(2000),
      options: [option("l".repeat(200), "d".repeat(1000)), option("x")],
    });
    expect(readAsk(label({ id: "i".repeat(200), questions: [q, q, q, q] }))).not.toBeNull();
  });

  test.each([
    ["no label", undefined],
    ["an empty label (the bridge's removal)", ""],
    ["not JSON", "{v:1"],
    ["JSON that is no object", "[1]"],
    ["null", "null"],
    ["another version", label({ v: 2 })],
    ["a version as a string", label({ v: "1" })],
    ["no id", label({ id: undefined })],
    ["an empty id", label({ id: "" })],
    ["an id over 200", label({ id: "i".repeat(201) })],
    ["an id that is a number", label({ id: 7 })],
    ["no questions", label({ questions: [] })],
    ["questions that are no list", label({ questions: { 0: question() } })],
    ["more than four questions", label({ questions: Array(5).fill(question()) })],
    ["a question that is a string", label({ questions: ["Which?"] })],
    ["a question with no text", label({ questions: [question({ question: undefined })] })],
    ["a question over 2000", label({ questions: [question({ question: "q".repeat(2001) })] })],
    ["a header over 200", label({ questions: [question({ header: "h".repeat(201) })] })],
    ["a header that is a number", label({ questions: [question({ header: 1 })] })],
    ["multi missing", label({ questions: [question({ multi: undefined })] })],
    ["multi as a string", label({ questions: [question({ multi: "false" })] })],
    ["one option", label({ questions: [question({ options: [option("Only")] })] })],
    ["no options", label({ questions: [question({ options: [] })] })],
    [
      "more than four options",
      label({ questions: [question({ options: Array(5).fill(option("x")) })] }),
    ],
    ["an option that is a string", label({ questions: [question({ options: ["a", "b"] })] })],
    [
      "an option with no label",
      label({ questions: [question({ options: [option("a"), { description: "" }] })] }),
    ],
    [
      "an option with no description",
      label({ questions: [question({ options: [option("a"), { label: "b" }] })] }),
    ],
    [
      "a label over 200",
      label({ questions: [question({ options: [option("a"), option("l".repeat(201))] })] }),
    ],
    [
      "a description over 1000",
      label({ questions: [question({ options: [option("a"), option("b", "d".repeat(1001))] })] }),
    ],
    ["a label over 40000 characters", label({ id: "i".repeat(40000) })],
    ["a blank question", label({ questions: [question({ question: " \u200b\u3164\u2800 " })] })],
    [
      "a blank option label",
      label({ questions: [question({ options: [option("a"), option("\u00ad \u2060\uffa0")] })] }),
    ],
  ])("%s is no valid label", (_name, value) => {
    expect(readAsk(value)).toBeNull();
  });

  test("hands hostile text back as plain text, with control and bidi characters as spaces", () => {
    const hostile = [
      `<b>bold</b> [link](https://x) {{x}} \${HOME} $(rm -rf ~) \`id\` --force; a=b "q" 'q' \\`,
      "æøå 日本 🙂 __proto__",
    ].join(" ");
    const ask = readAsk(
      label({
        id: "call\u202e-1",
        questions: [
          question({
            header: hostile,
            question: `a\x1b[31mred\x07\nnext\u2066x\u200by`,
            options: [option(hostile, hostile), option("-n", "\u0000")],
          }),
        ],
      }),
    );
    expect(ask?.id).toBe("call -1");
    expect(ask?.questions[0]?.header).toBe(hostile);
    expect(ask?.questions[0]?.question).toBe("a [31mred  next x y");
    expect(ask?.questions[0]?.options).toEqual([option(hostile, hostile), option("-n", " ")]);
  });

  test("invisible and blank-looking characters become spaces; blank header and description pass", () => {
    const ask = readAsk(
      label({
        questions: [
          question({
            header: "\u3164",
            question:
              "a\u00adb\u2060c\u206ad\u{e0041}e\ufff9f\u180eg\u2800h\u115fi\u1160j\uffa0k\u2029l",
            options: [option("x\u00ady", "\u2800"), option("z")],
          }),
        ],
      }),
    );
    expect(ask?.questions[0]?.question).toBe("a b c d e f g h i j k l");
    expect(ask?.questions[0]?.options[0]).toEqual({ label: "x y", description: " " });
  });

  test("plainText cleans, trims and cuts", () => {
    expect(plainText(" a\u00adb\x1b ", 10)).toBe("a b");
    expect(plainText("abcdef", 3)).toBe("abc");
    expect(plainText(5, 3)).toBe("");
  });

  test("keeps only the fields it knows", () => {
    const ask = readAsk(
      JSON.stringify({
        v: 1,
        id: "x",
        run: "rm -rf ~",
        questions: [
          { ...question(), html: "<script>", options: [{ ...option("a"), key: "q" }, option("b")] },
        ],
      }),
    );
    expect(ask).toEqual({
      id: "x",
      questions: [question({ options: [option("a"), option("b")] })],
    });
  });
});

describe("answerAction", () => {
  test("popup for one single-select question", () => {
    expect(answerAction(term())).toBe("popup");
  });

  test("open agent for several questions, or a multi-select one", () => {
    expect(answerAction(term({}, label({ questions: [question(), question()] })))).toBe(
      "open agent",
    );
    expect(answerAction(term({}, label({ questions: [question({ multi: true })] })))).toBe(
      "open agent",
    );
  });

  test("peek for an agent that is not pi with no label", () => {
    const codex = { app: "codex", kind: "question", msg: "Allow?", state: "blocked" };
    expect(answerAction(term({ report: codex }, null))).toBe("peek");
    expect(answerAction(term({ report: { ...codex, kind: "permission" } }, null))).toBe("peek");
  });

  test("peek for an agent that is not pi even with a valid label left by a pi that died", () => {
    const codex = { app: "codex", kind: "question", msg: "Allow?", state: "blocked" };
    expect(answerAction(term({ report: codex }))).toBe("peek");
    expect(answerKey(term({ report: codex }), "call-1", 0, drawn())).toBeNull();
  });

  test("none for pi with no label, or no valid one", () => {
    expect(answerAction(term({}, null))).toBe("none");
    expect(answerAction(term({}, ""))).toBe("none");
    expect(answerAction(term({}, label({ v: 2 })))).toBe("none");
  });

  test("a label counts only while the terminal is blocked on a question", () => {
    expect(answerAction(term({ status: "working" }))).toBe("none");
    expect(answerAction(term({ status: "done" }))).toBe("none");
    expect(
      answerAction(term({ report: { app: "pi", kind: "permission", state: "blocked" } })),
    ).toBe("none");
    expect(answerAction(undefined)).toBe("none");
  });
});

const drawn = () => questionText(readAsk(label())!.questions[0]);

describe("answerKey, read just before sending", () => {
  test("still blocked on the same question: the letter of the option", () => {
    expect(answerKey(term(), "call-1", 0, drawn())).toBe("a");
    expect(answerKey(term(), "call-1", 1, drawn())).toBe("b");
    const four = label({
      questions: [question({ options: ["1", "2", "3", "4"].map((l) => option(l)) })],
    });
    const fourQ = readAsk(four)!.questions[0];
    expect(answerKey(term({}, four), "call-1", 3, questionText(fourQ))).toBe("d");
  });

  test.each([
    ["the terminal is gone", undefined],
    ["the label was removed", term({}, null)],
    ["the label was emptied", term({}, "")],
    ["another question took its place", term({}, label({ id: "call-2" }))],
    ["it is no longer blocked", term({ status: "working" })],
    [
      "it is blocked on something else",
      term({ report: { app: "pi", kind: "permission", state: "blocked" } }),
    ],
    ["the form became several questions", term({}, label({ questions: [question(), question()] }))],
    [
      "the question text changed under the same id",
      term({}, label({ questions: [question({ question: "Which one?" })] })),
    ],
    [
      "an option's label changed",
      term(
        {},
        label({ questions: [question({ options: [option("Postgres"), option("MySQL")] })] }),
      ),
    ],
    [
      "a description changed",
      term(
        {},
        label({
          questions: [question({ options: [option("Postgres", "fast"), option("SQLite")] })],
        }),
      ),
    ],
    [
      "two options swapped",
      term(
        {},
        label({ questions: [question({ options: [option("SQLite"), option("Postgres")] })] }),
      ),
    ],
    [
      "an option was added",
      term(
        {},
        label({
          questions: [
            question({ options: [option("Postgres"), option("SQLite"), option("MySQL")] }),
          ],
        }),
      ),
    ],
    [
      "an option was removed",
      term({}, label({ questions: [question({ options: [option("Postgres")] })] })),
    ],
    ["the header changed", term({}, label({ questions: [question({ header: "Other" })] }))],
  ])("nothing is sent when %s", (_name, t) => {
    expect(answerKey(t as never, "call-1", 0, drawn())).toBeNull();
  });

  test("no drawn text sends nothing", () => {
    expect(answerKey(term(), "call-1", 0, undefined)).toBeNull();
  });

  test("an index outside the options sends nothing", () => {
    for (const i of [-1, 2, 4, 1.5, Number.NaN, "0", null])
      expect(answerKey(term(), "call-1", i as number, drawn())).toBeNull();
  });
});

test("a key picks an option by its letter, a to d, or its number, 1 to 4", () => {
  expect(["a", "b", "c", "d"].map(letterIndex)).toEqual([0, 1, 2, 3]);
  expect(["1", "2", "3", "4"].map(letterIndex)).toEqual([0, 1, 2, 3]);
  for (const key of ["e", "A", "0", "5", "escape", "", "ab"]) expect(letterIndex(key)).toBe(-1);
});

describe("Claude Code", () => {
  const claude = { app: "claude-code", kind: "question", msg: "", state: "blocked" };

  test("its question is answered from the popup, with the number its dialog takes", () => {
    expect(answerAction(term({ report: claude }))).toBe("popup");
    expect(answerKey(term({ report: claude }), "call-1", 0, drawn())).toBe("1");
    expect(answerKey(term({ report: claude }), "call-1", 1, drawn())).toBe("2");
  });

  test("a report with no kind still counts as the question the label holds", () => {
    expect(answerAction(term({ report: { ...claude, kind: null } }))).toBe("popup");
  });

  test("its permission prompt is only peeked at, whatever the label says", () => {
    const permission = { ...claude, kind: "permission", msg: "approve Bash: make" };
    expect(answerAction(term({ report: permission }))).toBe("peek");
    expect(answerKey(term({ report: permission }), "call-1", 0, drawn())).toBeNull();
  });
});

test("a label where an older pi bridge wrote it is still answered", () => {
  const t = term({ labels: { [LEGACY_ASK]: label() } }, null);
  expect(answerAction(t)).toBe("popup");
  expect(answerKey(t, "call-1", 0, drawn())).toBe("a");
});

describe("Antigravity", () => {
  const agy = { app: "antigravity", kind: "question", msg: "", state: "blocked" };

  test("its single-select question is answered from the popup with 1-4", () => {
    expect(answerAction(term({ report: agy }))).toBe("popup");
    expect(answerKey(term({ report: agy }), "call-1", 0, drawn())).toBe("1");
    expect(answerKey(term({ report: agy }), "call-1", 1, drawn())).toBe("2");
  });

  test("its multi-select question jumps to the agent and permissions only peek", () => {
    expect(
      answerAction(term({ report: agy }, label({ questions: [question({ multi: true })] }))),
    ).toBe("open agent");
    expect(answerAction(term({ report: { ...agy, kind: "permission" } }))).toBe("peek");
  });
});
