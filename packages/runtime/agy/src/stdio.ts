/**
 * Node adapter for Antigravity MCP servers, lifecycle hooks, and `ConversationService` queries.
 */
import { createInterface } from "node:readline";
import {
  type ChildConversation,
  conversationServiceUrl,
  parseListConversations,
} from "./conversation.ts";
import { type HookInput, parseHookInput } from "./hooks-core.ts";
import { createMcpHandler, type McpServerOptions } from "./mcp-core.ts";

/** Runs a newline-delimited JSON-RPC 2.0 MCP server on stdin/stdout. */
export function serveMcpStdio(options: McpServerOptions): void {
  const handler = createMcpHandler(options);
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain = Promise.resolve();
  rl.on("line", (line) => {
    chain = chain
      .then(async () => {
        const reply = await handler.handleLine(line);
        if (reply !== null) process.stdout.write(`${reply}\n`);
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message } })}\n`,
        );
      });
  });
}

/** Reads the whole hook stdin stream and parses it as a `HookInput`. */
export async function readHookStdin(): Promise<HookInput | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return parseHookStdin(Buffer.concat(chunks).toString("utf8"));
}

function parseHookStdin(raw: string): HookInput | null {
  return parseHookInput(raw);
}

/** Writes a JSON response object for an Antigravity lifecycle hook. */
export function writeHookStdout(output: Record<string, unknown> = {}): void {
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

/**
 * Lists child conversations started by `parentConversationId` via `ConversationService`.
 * Returns `null` when LS env vars are unavailable or the request fails/times out.
 */
export async function listChildConversations(
  env: NodeJS.ProcessEnv,
  parentConversationId: string,
  timeoutMs = 1500,
): Promise<ChildConversation[] | null> {
  const address = env.ANTIGRAVITY_LS_ADDRESS;
  const csrf = env.ANTIGRAVITY_CSRF_TOKEN;
  if (!address || !csrf || !parentConversationId) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetch(conversationServiceUrl(address, "ListConversations"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        "x-antigravity-csrf-token": csrf,
      },
      body: JSON.stringify({ parentConversationId, pageSize: 50, includeArchived: false }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    return parseListConversations(data);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
