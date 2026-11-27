import { describe, expect, it } from "vitest";
import {
  ATTEMPT,
  attemptedIn,
  cleanTitle,
  type Entry,
  EXCERPT,
  exchangeOf,
  MAX_TITLE,
  promptFor,
  replied,
  repliesOf,
  textOf,
  unnamed,
} from "./title.ts";

const message = (role: string, content: unknown, stopReason?: string): Entry => ({
  type: "message",
  message: { role, content, stopReason },
});
const text = (value: string) => [{ type: "text", text: value }];

describe("textOf", () => {
  it("joins the text blocks and leaves thinking, images and tool calls out", () => {
    expect(
      textOf([
        { type: "thinking", thinking: "hmm" },
        { type: "text", text: "one" },
        { type: "image", data: "…" },
        { type: "text", text: "two" },
        { type: "toolCall", name: "bash", arguments: {} },
      ]),
    ).toBe("one\ntwo");
  });

  it("takes a string content as it is, trimmed", () => {
    expect(textOf("  hello  ")).toBe("hello");
    expect(textOf(undefined)).toBe("");
    expect(textOf([{ type: "image", data: "…" }])).toBe("");
  });
});

describe("exchangeOf", () => {
  it("is the first prompt with words and the first reply with text", () => {
    expect(
      exchangeOf([
        { type: "custom", customType: "someone-else" },
        message("user", text("Fix the login test")),
        message("assistant", [{ type: "toolCall", name: "read" }]),
        message("assistant", text("The fixture is stale.")),
        message("user", text("And the CI job")),
      ]),
    ).toEqual({ user: "Fix the login test", assistant: "The fixture is stale." });
  });

  it("skips a reply that errored, which is no side of an exchange", () => {
    expect(
      exchangeOf([
        message("user", text("Fix the login test")),
        message("assistant", text("Reading the fixture."), "error"),
        message("assistant", text("The fixture is stale."), "stop"),
      ]),
    ).toEqual({ user: "Fix the login test", assistant: "The fixture is stale." });
  });

  it("has nothing to name when only a bare slash command was typed", () => {
    expect(
      exchangeOf([message("user", text("/clear")), message("assistant", text("Cleared."))]),
    ).toBeUndefined();
  });

  it("keeps the arguments of a slash command that says what to do", () => {
    expect(
      exchangeOf([
        message("user", text("/notes find the store")),
        message("assistant", text("Here it is.")),
      ]),
    ).toEqual({ user: "/notes find the store", assistant: "Here it is." });
  });

  it("is nothing until a reply with text arrives", () => {
    expect(exchangeOf([message("user", text("Fix the login test"))])).toBeUndefined();
    expect(
      exchangeOf([
        message("user", text("Fix the login test")),
        message("assistant", [{ type: "toolCall", name: "read" }]),
      ]),
    ).toBeUndefined();
  });
});

describe("replied", () => {
  it("is the latest reply, and only when it arrived", () => {
    expect(
      replied([message("user", text("hi")), message("assistant", text("hello"), "stop")]),
    ).toBe(true);
    expect(replied([message("user", text("hi")), message("assistant", text(""), "stop")])).toBe(
      false,
    );
    expect(replied([message("user", text("hi")), message("assistant", text("x"), "error")])).toBe(
      false,
    );
    expect(replied([message("user", text("hi")), message("assistant", text("x"), "aborted")])).toBe(
      false,
    );
    expect(replied([message("user", text("hi"))])).toBe(false);
  });
});

describe("repliesOf", () => {
  it("counts every assistant message, failed ones included", () => {
    expect(
      repliesOf([
        message("user", text("hi")),
        message("assistant", text("x"), "error"),
        message("assistant", text("y"), "stop"),
      ]),
    ).toBe(2);
    expect(repliesOf([message("user", text("hi"))])).toBe(0);
  });
});

describe("attemptedIn", () => {
  it("finds the entry an earlier attempt left, and no other", () => {
    expect(attemptedIn([{ type: "custom", customType: ATTEMPT, message: undefined }])).toBe(true);
    expect(attemptedIn([{ type: "custom", customType: "answer-form" }])).toBe(false);
    expect(attemptedIn([message("user", text("hi"))])).toBe(false);
  });
});

describe("unnamed", () => {
  it("treats no name and spaces as unnamed, and anything else as a name", () => {
    expect(unnamed(undefined)).toBe(true);
    expect(unnamed("")).toBe(true);
    expect(unnamed("   ")).toBe(true);
    expect(unnamed("Fix the login test")).toBe(false);
  });
});

describe("promptFor", () => {
  it("carries the two sides, each cut, and no instructions", () => {
    const prompt = promptFor({ user: "a".repeat(EXCERPT + 100), assistant: "The fixture." });
    expect(prompt.startsWith("Person:\n")).toBe(true);
    expect(prompt).toContain("\n\nAssistant:\nThe fixture.");
    const user = prompt.slice("Person:\n".length, prompt.indexOf("\n\nAssistant:"));
    expect(user.length).toBeLessThanOrEqual(EXCERPT);
    expect(user).not.toMatch(/\s$/);
  });

  it("cuts at a word's end rather than mid-word", () => {
    const words = Array.from({ length: 400 }, () => "word");
    const prompt = promptFor({ user: words.join(" "), assistant: "ok" });
    const user = prompt.slice("Person:\n".length, prompt.indexOf("\n\nAssistant:"));
    expect(user.endsWith("word")).toBe(true);
    expect(user.split(" ").every((part) => part === "word")).toBe(true);
  });
});

describe("cleanTitle", () => {
  it("keeps a plain title", () => {
    expect(cleanTitle("Fix the CI login test")).toBe("Fix the CI login test");
  });

  it("takes the first line and drops a label, quotes, markdown and trailing punctuation", () => {
    expect(cleanTitle('Title: "Fix the CI login test."')).toBe("Fix the CI login test");
    expect(cleanTitle("**Rename the auth module**\n\nA note below")).toBe("Rename the auth module");
    expect(cleanTitle("`Session title: Fix login`")).toBe("Fix login");
    expect(cleanTitle("## Why the build fails?")).toBe("Why the build fails");
    expect(cleanTitle("“Fix login”")).toBe("Fix login");
  });

  it("keeps an apostrophe inside a title", () => {
    expect(cleanTitle("Fix the user's login")).toBe("Fix the user's login");
  });

  it("keeps the first six words and forty characters", () => {
    expect(cleanTitle("one two three four five six seven eight")).toBe(
      "one two three four five six",
    );
    const long = "Refactor the authentication middleware and its tests";
    expect(cleanTitle(long)).toBe("Refactor the authentication middleware");
    expect(cleanTitle(long)!.length).toBeLessThanOrEqual(MAX_TITLE);
  });

  it("cuts a single long word rather than returning nothing", () => {
    expect(cleanTitle("a".repeat(MAX_TITLE + 20))).toBe("a".repeat(MAX_TITLE));
  });

  it("is no name when the reply is empty, a refusal or a label alone", () => {
    expect(cleanTitle("")).toBeUndefined();
    expect(cleanTitle("   \n\n")).toBeUndefined();
    expect(cleanTitle("Title:")).toBeUndefined();
    expect(cleanTitle("Here is a title: Fix login")).toBeUndefined();
    expect(cleanTitle("I can't name this session")).toBeUndefined();
    expect(cleanTitle("Untitled")).toBeUndefined();
    expect(cleanTitle("None.")).toBeUndefined();
  });
});
