/**
 * Pure JSON-RPC 2.0 MCP server handler for stdio servers exposed to Antigravity.
 * Handles `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call`.
 */

declare global {
  const __PLUGIN_VERSION__: string | undefined;
}

export const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

export type JsonRpcId = string | number | null;

export type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: unknown;
};

export type JsonRpcError = {
  code: number;
  message: string;
  data?: unknown;
};

export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: JsonRpcError };

export type McpTextContent = { type: "text"; text: string };

export type McpToolResult = {
  content: McpTextContent[];
  isError?: boolean;
};

export type McpTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute(args: Record<string, unknown>): Promise<McpToolResult> | McpToolResult;
};

export type McpServerInfo = {
  name: string;
  version: string;
};

export type McpServerOptions = {
  info: McpServerInfo;
  tools: readonly McpTool[];
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Wraps plain text as a successful MCP tool result. */
export const textResult = (text: string): McpToolResult => ({
  content: [{ type: "text", text }],
});

/** Wraps plain text as an errored MCP tool result. */
export const errorResult = (text: string): McpToolResult => ({
  content: [{ type: "text", text }],
  isError: true,
});

/** Creates a stateless dispatcher over the supplied MCP tool definitions. */
export function createMcpHandler(options: McpServerOptions) {
  const byName = new Map(options.tools.map((tool) => [tool.name, tool]));

  async function handle(raw: unknown): Promise<JsonRpcResponse | null> {
    if (!isRecord(raw) || raw.jsonrpc !== "2.0" || typeof raw.method !== "string") {
      const id =
        isRecord(raw) && (typeof raw.id === "string" || typeof raw.id === "number") ? raw.id : null;
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32600, message: "Invalid JSON-RPC request" },
      };
    }

    const hasId = Object.hasOwn(raw, "id");
    const id: JsonRpcId =
      typeof raw.id === "string" || typeof raw.id === "number" || raw.id === null ? raw.id : null;
    const method = raw.method;
    const params = isRecord(raw.params) ? raw.params : {};

    // Notifications carry no id and expect no response.
    if (!hasId) return null;

    if (method === "initialize") {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: requested || DEFAULT_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: options.info,
        },
      };
    }

    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: options.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        },
      };
    }

    if (method === "tools/call") {
      const name = typeof params.name === "string" ? params.name : "";
      const tool = byName.get(name);
      if (!tool) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown tool: ${name}` },
        };
      }
      const args = isRecord(params.arguments) ? params.arguments : {};
      try {
        const result = await tool.execute(args);
        return { jsonrpc: "2.0", id, result };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { jsonrpc: "2.0", id, result: errorResult(message) };
      }
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }

  return {
    handle,
    /** Parses one line of JSON and returns a response line (or null for notifications / blanks). */
    async handleLine(line: string): Promise<string | null> {
      const trimmed = line.trim();
      if (!trimmed) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        });
      }
      const response = await handle(parsed);
      return response === null ? null : JSON.stringify(response);
    },
  };
}
