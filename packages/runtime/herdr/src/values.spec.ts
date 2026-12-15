import { describe, expect, it } from "vitest";
import { answerKeys, askLabel } from "./ask.ts";
import { CHILD_CAPS, childrenValue, MAX_CHILDREN, readChildren } from "./children.ts";
import { ASK, LEGACY_ASK } from "./labels.ts";
import { readSession, sessionValue } from "./session.ts";

describe("children", () => {
  const child = { id: "a1", name: "Reviewer", state: "working" as const, task: "Review x.ts" };

  it("round-trips through the label, for the app that wrote it", () => {
    const value = childrenValue("pi", [child]);
    expect(readChildren(value, "pi")).toEqual({
      children: [
        {
          id: "a1",
          name: "Reviewer",
          state: "working",
          task: "Review x.ts",
          doing: "",
          model: "",
          cwd: "",
          since: null,
        },
      ],
      more: 0,
    });
  });

  it("is not read under another app: a label left by a dead agent stays unread", () => {
    expect(readChildren(childrenValue("pi", [child]), "claude-code")).toBeNull();
    expect(readChildren(childrenValue("pi", [child]), undefined)).toBeNull();
  });

  it("clears the label when there are no children", () => {
    expect(childrenValue("pi", [])).toBe("");
    expect(readChildren("", "pi")).toBeNull();
  });

  it("names a child by its id when it has no name", () => {
    expect(
      readChildren(childrenValue("pi", [{ ...child, name: " " }]), "pi")?.children[0]?.name,
    ).toBe("a1");
  });

  it("keeps the first children and counts the rest", () => {
    const many = Array.from({ length: MAX_CHILDREN + 3 }, (_, i) => ({ ...child, id: `c${i}` }));
    const read = readChildren(childrenValue("pi", many), "pi");
    expect(read?.children).toHaveLength(MAX_CHILDREN);
    expect(read?.more).toBe(3);
  });

  it("cuts and cleans what a model wrote", () => {
    const value = childrenValue("pi", [
      { ...child, name: "a‮b\x1bc", task: "t".repeat(CHILD_CAPS.task + 10) },
    ]);
    const c = readChildren(value, "pi")?.children[0];
    expect(c?.name).toBe("a b c");
    expect(c?.task).toHaveLength(CHILD_CAPS.task);
  });

  it("refuses a value its writer would not make", () => {
    const ok = JSON.parse(childrenValue("pi", [child]));
    const bad = (patch: object) =>
      readChildren(JSON.stringify({ ...ok, children: [{ ...ok.children[0], ...patch }] }), "pi");
    expect(bad({ state: "constructor" })).toBeNull();
    expect(bad({ id: "" })).toBeNull();
    expect(bad({ task: "x".repeat(CHILD_CAPS.task + 1) })).toBeNull();
    expect(readChildren(JSON.stringify({ ...ok, v: 2 }), "pi")).toBeNull();
    expect(readChildren("{", "pi")).toBeNull();
  });
});

describe("session", () => {
  it("round-trips, and clears without an id", () => {
    expect(readSession(sessionValue("claude-code", "abc"))).toEqual({
      app: "claude-code",
      id: "abc",
    });
    expect(sessionValue("pi", "")).toBe("");
    expect(sessionValue("pi", null)).toBe("");
  });

  it("refuses unsafe or foreign values", () => {
    expect(readSession(JSON.stringify({ v: 1, app: "pi", id: "a\x1bb" }))).toBeNull();
    expect(readSession(JSON.stringify({ v: 2, app: "pi", id: "a" }))).toBeNull();
    expect(readSession("nope")).toBeNull();
  });
});

describe("the question label", () => {
  it("is read under its key, else under the key an older pi bridge wrote", () => {
    expect(askLabel({ [ASK]: "new", [LEGACY_ASK]: "old" })).toBe("new");
    expect(askLabel({ [LEGACY_ASK]: "old" })).toBe("old");
    expect(askLabel({ [ASK]: "", [LEGACY_ASK]: "old" })).toBe("old");
    expect(askLabel(null)).toBeUndefined();
  });

  it("is answered with the key each app's dialog takes", () => {
    expect(answerKeys("pi")).toBe("abcd");
    expect(answerKeys("claude-code")).toBe("1234");
    expect(answerKeys("codex")).toBeNull();
    expect(answerKeys("constructor")).toBeNull();
  });
});
