import { describe, expect, it } from "vitest";
import { formatInboxInjection, inboxPaths, parseInboxLines } from "./agy-inbox.ts";

describe("claude-peers agy-inbox", () => {
  it("resolves artifact scratch path and runtime fallback", () => {
    expect(
      inboxPaths({
        artifactDirectoryPath: "/brain/conv-1",
        conversationId: "conv-1",
        runtimeDir: "/run/user/1000",
      }),
    ).toEqual([
      "/brain/conv-1/scratch/.claude-peers-inbox.jsonl",
      "/run/user/1000/agy-peers-conv-1.jsonl",
    ]);
    expect(
      inboxPaths({
        appDataDir: "/home/u/.gemini/antigravity-cli",
        conversationId: "conv-2",
        runtimeDir: "/run/user/1000",
      }),
    ).toEqual([
      "/home/u/.gemini/antigravity-cli/brain/conv-2/scratch/.claude-peers-inbox.jsonl",
      "/run/user/1000/agy-peers-conv-2.jsonl",
    ]);
  });

  it("parses JSONL defensively and formats peer messages", () => {
    const records = parseInboxLines(
      [
        JSON.stringify({ at: 1, fromName: "planner", body: "Ready for review" }),
        "bad json",
        JSON.stringify({ at: 2, fromSession: "abcdef123456", body: "Check tests" }),
      ].join("\n"),
    );
    expect(records).toHaveLength(2);
    const text = formatInboxInjection(records);
    expect(text).toContain("Message from peer (planner):\nReady for review");
    expect(text).toContain("Message from peer (session abcdef12):\nCheck tests");
  });
});
