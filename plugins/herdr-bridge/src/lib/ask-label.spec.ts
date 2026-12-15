import assert from "node:assert/strict";
import { test } from "vitest";
import { createAskLabel } from "./ask-label.ts";
import { createLabeler } from "./labeler.ts";

const setup = (tool = "ask_user_question") => {
  const calls: string[][] = [];
  const labeler = createLabeler({
    terminal: "t1",
    run: async (args) => {
      calls.push(args);
    },
  });
  return { calls, ask: createAskLabel({ labeler, tool }) };
};
const input = (question: string) => ({
  questions: [
    {
      header: "H",
      question,
      options: [{ label: "A", description: "a" }, { label: "B" }],
    },
  ],
});

test("a start sets the label with the questions; its end removes it", async () => {
  const { calls, ask } = setup();
  await ask.start("c1", "ask_user_question", input("Which?"));
  assert.deepEqual(calls[0]!.slice(0, 2), ["label", "t1"]);
  const [key, ...rest] = calls[0]![2]!.split("=");
  assert.equal(key, "agents.ask");
  assert.deepEqual(JSON.parse(rest.join("=")), {
    v: 1,
    id: "c1",
    questions: [
      {
        header: "H",
        question: "Which?",
        multi: false,
        options: [
          { label: "A", description: "a" },
          { label: "B", description: "" },
        ],
      },
    ],
  });
  await ask.end("c1", "ask_user_question");
  assert.deepEqual(calls[1], ["label", "t1", "agents.ask="]);
});

test("other tools change nothing", async () => {
  const { calls, ask } = setup();
  await ask.start("c1", "bash", input("x"));
  await ask.end("c1", "bash");
  assert.equal(calls.length, 0);
});

test("a second question replaces the first, and the first's end keeps it", async () => {
  const { calls, ask } = setup();
  await ask.start("c1", "ask_user_question", input("one"));
  await ask.start("c2", "ask_user_question", input("two"));
  await ask.end("c1", "ask_user_question");
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[1]![2]!.slice("agents.ask=".length)).id, "c2");
});

test("clear removes a stale label, under the key an older pi bridge wrote too", async () => {
  const { calls, ask } = setup();
  await ask.clear();
  assert.deepEqual(calls, [["label", "t1", "agents.ask=", "fireproof.pi-ask="]]);
});

test("Claude Code's question tool is followed the same way", async () => {
  const { calls, ask } = setup("AskUserQuestion");
  await ask.start("t9", "ask_user_question", input("not this one"));
  await ask.start("t9", "AskUserQuestion", input("Which?"));
  await ask.end("t9", "AskUserQuestion");
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[0]![2]!.slice("agents.ask=".length)).id, "t9");
  assert.deepEqual(calls[1], ["label", "t1", "agents.ask="]);
});

const valueOf = (call: string[]) => call[2]!.slice("agents.ask=".length);

test("with two pending, the label names the one in front; it goes only when none is left", async () => {
  const { calls, ask } = setup();
  await ask.start("c1", "ask_user_question", input("one"));
  await ask.start("c2", "ask_user_question", input("two"));
  await ask.end("c2", "ask_user_question");
  assert.equal(JSON.parse(valueOf(calls.at(-1)!)).id, "c1");
  await ask.end("c1", "ask_user_question");
  assert.deepEqual(calls.at(-1), ["label", "t1", "agents.ask="]);
  const n = calls.length;
  await ask.end("c1", "ask_user_question");
  await ask.end("c9", "ask_user_question");
  assert.equal(calls.length, n);
});
