/**
 * Stdio MCP server exposing `docfix` to Antigravity.
 */
import { errorResult, textResult } from "@agents/agy/mcp-core.ts";
import { serveMcpStdio } from "@agents/agy/stdio.ts";
import { INPUT_SCHEMA, TOOL_DESCRIPTION, TOOL_NAME, type Input } from "@agents/docfix/docfix.ts";
import { newVersions } from "@agents/docfix/store.ts";
import { nodeHost } from "@agents/host/node.ts";
import { runTool } from "../lib/tool.ts";

const host = nodeHost();
const versions = newVersions();

serveMcpStdio({
  info: {
    name: "docfix",
    version: typeof __PLUGIN_VERSION__ !== "undefined" ? __PLUGIN_VERSION__ : "0.0.0",
  },
  tools: [
    {
      name: TOOL_NAME,
      description: TOOL_DESCRIPTION,
      inputSchema: INPUT_SCHEMA as unknown as Record<string, unknown>,
      async execute(args) {
        const cwd = process.cwd();
        const sessionId = process.env.ANTIGRAVITY_CONVERSATION_ID || "unknown";
        const answer = await runTool(host, versions, {
          cwd,
          now: new Date().toISOString(),
          session: `antigravity:${sessionId}`,
          input: args as Input,
        });
        return answer.ok ? textResult(answer.text) : errorResult(answer.text);
      },
    },
  ],
});
