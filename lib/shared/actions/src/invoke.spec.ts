import { beforeEach, describe, expect, it, vi } from "vitest";
import { invokeAction, takeClickAnchor, type ActionHost } from "./invoke.ts";

// The click a run carries outlives a spec, as it outlives a plugin bundle: start each one clean.
beforeEach(() => {
  Reflect.deleteProperty(globalThis, Symbol.for("agents.actions.click"));
});

/**
 * A pi that knows these commands and remembers what it was asked to send. A command of pi's list
 * is a name and where it came from: `extension` for one a plugin registered, `prompt` or `skill`
 * for one pi expands into a prompt.
 */
function fakePi(commands: { name: string; source: string }[]) {
  const sent: { text: string; expandPromptTemplates: boolean }[] = [];
  const host: ActionHost = {
    getCommands: () => commands,
    sendUserMessage: (text, options) =>
      sent.push({ text, expandPromptTemplates: options.expandPromptTemplates }),
  };
  return { host, sent };
}

describe("invoking a checkout action", () => {
  it("runs the command its owner registered", () => {
    const { host, sent } = fakePi([{ name: "open", source: "extension" }]);
    expect(invokeAction(host, "open")).toBe(true);
    expect(sent).toEqual([{ text: "/open", expandPromptTemplates: true }]);
  });

  it("runs nothing when no plugin owns the command", () => {
    const { host, sent } = fakePi([{ name: "git", source: "extension" }]);
    expect(invokeAction(host, "open")).toBe(false);
    expect(sent).toEqual([]);
  });

  it("runs nothing when the name is a prompt template or a skill, which would go to the model", () => {
    const { host, sent } = fakePi([
      { name: "open", source: "prompt" },
      { name: "notes", source: "skill" },
    ]);
    expect(invokeAction(host, "open")).toBe(false);
    expect(invokeAction(host, "notes")).toBe(false);
    expect(sent).toEqual([]);
  });
});

describe("where a control was clicked", () => {
  const anchor = { column: 83, columns: 160 };

  it("is taken once by the command the click asked for, and by no other", () => {
    const { host } = fakePi([
      { name: "open", source: "extension" },
      { name: "git", source: "extension" },
    ]);
    invokeAction(host, "open", { click: anchor });
    expect(takeClickAnchor("git")).toBeUndefined();
    // The other action's take did not consume it: the command it was meant for reads it.
    expect(takeClickAnchor("open")).toEqual(anchor);
    // Taken as it is read, so the next run of the same command is a typed one.
    expect(takeClickAnchor("open")).toBeUndefined();
  });

  it("is carried for a click only: a typed command and a key a frame binds find none", () => {
    const { host } = fakePi([{ name: "open", source: "extension" }]);
    invokeAction(host, "open", { click: anchor });
    expect(takeClickAnchor("open")).toEqual(anchor);
    invokeAction(host, "open");
    expect(takeClickAnchor("open")).toBeUndefined();
  });

  it("is dropped once the owner is gone", () => {
    const { host, sent } = fakePi([{ name: "open", source: "extension" }]);
    invokeAction(host, "open", { click: anchor });
    const unowned = fakePi([{ name: "git", source: "extension" }]);
    expect(invokeAction(unowned.host, "open", { click: anchor })).toBe(false);
    expect(sent).toHaveLength(1);
    // A click with no owner behind it is not kept for whatever opens next.
    expect(takeClickAnchor("open")).toBeUndefined();
  });

  it("is dropped when it has waited too long for its command, so a later typed one finds none", () => {
    const { host } = fakePi([{ name: "open", source: "extension" }]);
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
    try {
      invokeAction(host, "open", { click: anchor });
      now.mockReturnValue(1_000 + 2_001);
      expect(takeClickAnchor("open")).toBeUndefined();
    } finally {
      now.mockRestore();
    }
  });
});
