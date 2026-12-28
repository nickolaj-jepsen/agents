import { describe, expect, it } from "vitest";
import { hookCwd, hookOutput, parseHookInput, systemMessageStep } from "./hooks-core.ts";

describe("hooks-core", () => {
  it("parses valid hook stdin and rejects invalid payloads", () => {
    expect(parseHookInput("")).toBeNull();
    expect(parseHookInput("{nope")).toBeNull();
    expect(parseHookInput("[]")).toBeNull();
    const parsed = parseHookInput(
      JSON.stringify({
        conversationId: "c1",
        workspacePaths: ["/repo", 42],
        cwd: "/repo/sub",
        hookEventName: "PreToolUse",
        toolCall: { id: "t1", name: "ask_question", args: { questions: [] } },
        invocationNum: 0,
      }),
    );
    expect(parsed).toEqual({
      conversationId: "c1",
      workspacePaths: ["/repo"],
      cwd: "/repo/sub",
      hookEventName: "PreToolUse",
      toolCall: { id: "t1", name: "ask_question", args: { questions: [] } },
      invocationNum: 0,
    });
    expect(hookCwd(parsed!)).toBe("/repo/sub");
    expect(hookCwd({ workspacePaths: ["/ws"] })).toBe("/ws");
  });

  it("answers PreToolUse with a decision, and leaves other events alone", () => {
    expect(hookOutput("PreToolUse")).toEqual({ decision: "allow" });
    expect(hookOutput("PreToolUse", { decision: "deny", reason: "no" })).toEqual({
      decision: "deny",
      reason: "no",
    });
    expect(hookOutput("PostToolUse")).toEqual({});
    expect(hookOutput(undefined)).toEqual({});
  });

  it("builds systemMessage steps with optional user_markdown", () => {
    expect(systemMessageStep("hello")).toEqual({ systemMessage: { systemMessage: "hello" } });
    expect(systemMessageStep("", "**note**")).toEqual({
      systemMessage: { systemMessage: "", metadata: { user_markdown: "**note**" } },
    });
  });
});
