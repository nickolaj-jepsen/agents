# @agents/agy

Zero-dependency helpers shared by the Antigravity (`agy`) halves of plugins in this repository:

| File              | What it holds                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `mcp-core.ts`     | Pure JSON-RPC 2.0 MCP server dispatcher (`initialize`, `ping`, `tools/list`, `tools/call`).    |
| `hooks-core.ts`   | Pure Antigravity hook stdin/stdout types, input parsing, and `injectSteps` builders.           |
| `conversation.ts` | Pure `ConversationService/ListConversations` response parser and run-state mapping.            |
| `stdio.ts`        | Node adapter: stdio MCP loop, hook stdin/stdout I/O, and `listChildConversations` via `fetch`. |

`mcp-core.ts`, `hooks-core.ts`, and `conversation.ts` import no Node builtins and have no external dependencies. Only `stdio.ts` touches `process` or `fetch`.
