import { describe, expect, it } from "vitest";
import {
  agyChildrenFromConversations,
  agyChildrenFromTracked,
  trackAgyToolEvent,
} from "./agy-children.ts";

describe("agy-children", () => {
  it("maps ConversationService children to Herdr label inputs", () => {
    expect(
      agyChildrenFromConversations([
        {
          id: "c2",
          title: "Reviewer",
          summary: "Checking diff",
          runState: "working",
          rawRunState: "RUN_STATE_RUNNING",
          updateTime: "2026-12-20T00:02:00Z",
          parentConversationId: "p1",
        },
        {
          id: "c1",
          title: "",
          summary: "Finished scouting",
          runState: "idle",
          rawRunState: "RUN_STATE_IDLE",
          updateTime: "2026-12-20T00:01:00Z",
          parentConversationId: "p1",
        },
      ]),
    ).toEqual([
      {
        id: "c1",
        name: "Finished scouting",
        state: "idle",
        task: "Finished scouting",
        doing: "",
        model: "",
        cwd: "",
        since: Date.parse("2026-12-20T00:01:00Z"),
      },
      {
        id: "c2",
        name: "Reviewer",
        state: "working",
        task: "Checking diff",
        doing: "Checking diff",
        model: "",
        cwd: "",
        since: Date.parse("2026-12-20T00:02:00Z"),
      },
    ]);
  });

  it("tracks fallback subagent and swarm lifecycle events", () => {
    let list = trackAgyToolEvent([], {
      phase: "pre",
      id: "call-1",
      name: "invoke_subagent",
      args: { Role: "Researcher", Prompt: "Scan repo", Model: "flash" },
      cwd: "/repo",
      now: 1000,
    });
    list = trackAgyToolEvent(list, {
      phase: "pre",
      id: "call-2",
      name: "swarm",
      args: { action: "add", name: "worker", brief: "Implement fix", model: "pro" },
      cwd: "/repo",
      now: 2000,
    });
    list = trackAgyToolEvent(list, {
      phase: "post",
      id: "call-2",
      name: "swarm",
      args: { action: "kill", name: "worker" },
      cwd: "/repo",
      now: 3000,
    });
    expect(agyChildrenFromTracked(list)).toEqual([
      {
        id: "call-1",
        name: "Researcher",
        state: "working",
        task: "Scan repo",
        doing: "",
        model: "flash",
        cwd: "/repo",
        since: 1000,
      },
      {
        id: "swarm:worker",
        name: "worker",
        state: "interrupted",
        task: "Implement fix",
        doing: "",
        model: "pro",
        cwd: "/repo",
        since: 2000,
      },
    ]);
  });
});
