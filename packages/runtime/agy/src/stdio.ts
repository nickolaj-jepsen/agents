/**
 * Node adapter for Antigravity MCP servers, lifecycle hooks, and `ConversationService` queries.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import {
  type ChildConversation,
  conversationServiceUrl,
  parseListConversations,
} from "./conversation.ts";
import { type HookInput, hookOutput, parseHookInput } from "./hooks-core.ts";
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

/** The event this hook process answers, known once `readHookStdin` has parsed it. */
let hookEvent: string | undefined;

/**
 * Reads the whole hook stdin stream and parses it as a `HookInput`.
 * Call it before any `writeHookStdout`, whose output depends on the event.
 */
export async function readHookStdin(): Promise<HookInput | null> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer));
  }
  const input = parseHookInput(Buffer.concat(chunks).toString("utf8"));
  hookEvent = input?.hookEventName;
  return input;
}

/** Writes a JSON response object for an Antigravity lifecycle hook, completed by `hookOutput`. */
export function writeHookStdout(output: Record<string, unknown> = {}): void {
  process.stdout.write(`${JSON.stringify(hookOutput(hookEvent, output))}\n`);
}

/** Runs a hook entrypoint, emitting an empty response on any uncaught error so the host is never blocked. */
export function runHook(fn: () => Promise<void>): void {
  fn().catch(() => writeHookStdout({}));
}

/** Reads a JSON file from a hook's artifact scratch directory, or null when missing/corrupt. */
export function readScratchJson<T>(artifactDir: string | undefined, fileName: string): T | null {
  if (!artifactDir) return null;
  const path = join(artifactDir, "scratch", fileName);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Writes a JSON file into a hook's artifact scratch directory, ignoring write errors. */
export function writeScratchJson(
  artifactDir: string | undefined,
  fileName: string,
  data: unknown,
): void {
  if (!artifactDir) return;
  const path = join(artifactDir, "scratch", fileName);
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(data));
  } catch {
    // Non-fatal: scratch state is best-effort.
  }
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
