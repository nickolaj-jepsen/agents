import { describe, expect, it } from "vitest";
import { conversationServiceUrl, mapRunState, parseListConversations } from "./conversation.ts";

describe("conversation helpers", () => {
  it("builds Connect URLs and maps run states", () => {
    expect(conversationServiceUrl("127.0.0.1:4321/", "ListConversations")).toBe(
      "http://127.0.0.1:4321/product.v1.ConversationService/ListConversations",
    );
    expect(mapRunState("RUN_STATE_RUNNING")).toBe("working");
    expect(mapRunState("RUN_STATE_CANCELLING")).toBe("interrupted");
    expect(mapRunState("RUN_STATE_IDLE")).toBe("idle");
    expect(mapRunState("UNKNOWN")).toBe("idle");
  });

  it("parses ListConversations responses safely", () => {
    expect(parseListConversations(null)).toEqual([]);
    expect(
      parseListConversations({
        conversations: [
          {
            id: "child-1",
            metadata: { parentConversationId: "parent-1" },
            annotations: { title: "Scout" },
            state: {
              summary: "Reading files",
              runState: "RUN_STATE_RUNNING",
              updateTime: "2026-12-20T00:00:00Z",
            },
          },
          { id: "" },
        ],
      }),
    ).toEqual([
      {
        id: "child-1",
        title: "Scout",
        summary: "Reading files",
        runState: "working",
        rawRunState: "RUN_STATE_RUNNING",
        updateTime: "2026-12-20T00:00:00Z",
        parentConversationId: "parent-1",
      },
    ]);
  });
});
