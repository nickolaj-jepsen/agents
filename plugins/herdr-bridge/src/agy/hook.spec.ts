import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const HOOK = fileURLToPath(new URL("./hook.ts", import.meta.url));

/** Runs the hook as agy does. `HERDR_HC` is a no-op, so no live terminal is labelled. */
function runHook(event: string, tool: string, terminal?: string): unknown {
  const { HC_TERMINAL_ID: _terminal, ...env } = process.env;
  const result = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({
      hookEventName: event,
      conversationId: "c1",
      toolCall: { id: "t1", name: tool, args: {} },
    }),
    env: { ...env, HERDR_HC: "true", ...(terminal ? { HC_TERMINAL_ID: terminal } : {}) },
    encoding: "utf8",
  });
  return JSON.parse(result.stdout);
}

describe("agy hook", () => {
  for (const tool of [
    "ask_question",
    "invoke_subagent",
    "manage_subagents",
    "swarm",
    "run_workflow",
  ])
    it(`lets ${tool} run, in a Herdr terminal and outside one`, () => {
      expect(runHook("PreToolUse", tool, "term-1")).toEqual({ decision: "allow" });
      expect(runHook("PreToolUse", tool)).toEqual({ decision: "allow" });
    });

  it("sends no decision for other events", () => {
    expect(runHook("PostToolUse", "ask_question", "term-1")).toEqual({});
  });
});
