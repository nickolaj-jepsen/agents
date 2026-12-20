import { describe, expect, it } from "vitest";
import { createMcpHandler, errorResult, textResult } from "./mcp-core.ts";

describe("createMcpHandler", () => {
  const server = createMcpHandler({
    info: { name: "test-server", version: "0.1.0" },
    tools: [
      {
        name: "echo",
        description: "Echoes text",
        inputSchema: { type: "object", properties: { text: { type: "string" } } },
        execute: (args) =>
          args.fail ? errorResult("boom") : textResult(`echo:${String(args.text ?? "")}`),
      },
      {
        name: "thrower",
        description: "Always throws",
        inputSchema: { type: "object" },
        execute: () => {
          throw new Error("kaboom");
        },
      },
    ],
  });

  it("handles initialize, ping, notifications, and tools/list", async () => {
    const init = await server.handle({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(init).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: { name: "test-server", version: "0.1.0" },
      },
    });
    expect(await server.handle({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await server.handle({ jsonrpc: "2.0", id: 2, method: "ping" })).toEqual({
      jsonrpc: "2.0",
      id: 2,
      result: {},
    });
    const list = await server.handle({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    expect(list && "result" in list && (list.result as { tools: unknown[] }).tools).toHaveLength(2);
  });

  it("dispatches tools/call and converts thrown errors into isError results", async () => {
    const ok = await server.handle({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "echo", arguments: { text: "hi" } },
    });
    expect(ok).toEqual({
      jsonrpc: "2.0",
      id: 10,
      result: { content: [{ type: "text", text: "echo:hi" }] },
    });
    const thrown = await server.handle({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "thrower", arguments: {} },
    });
    expect(thrown).toEqual({
      jsonrpc: "2.0",
      id: 11,
      result: { content: [{ type: "text", text: "kaboom" }], isError: true },
    });
    const unknown = await server.handle({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: { name: "missing" },
    });
    expect(unknown && "error" in unknown && unknown.error.code).toBe(-32602);
  });

  it("handles parse errors and blank lines", async () => {
    expect(await server.handleLine("   ")).toBeNull();
    const bad = JSON.parse((await server.handleLine("{bad")) ?? "");
    expect(bad.error.code).toBe(-32700);
  });
});
