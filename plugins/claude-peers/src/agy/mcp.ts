/**
 * Stdio MCP server exposing `list_agents` and `send_message` to Antigravity, reusing the
 * cross-session registry and Unix socket protocol from `../pi/peers/protocol.ts`.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { errorResult, textResult } from "@agents/agy/mcp-core.ts";
import { serveMcpStdio } from "@agents/agy/stdio.ts";
import { inboxPaths, type AgyInboxRecord } from "../lib/agy-inbox.ts";
import {
  activityLabel,
  bindInbox,
  buildEnvelope,
  encodeAddress,
  harness,
  listPeers,
  parseEnvelope,
  PEER_PROTOCOL,
  pidDomain,
  procStart,
  removeRegistryEntry,
  resolvePeer,
  sendFrame,
  shortId,
  socketDir,
  userFrame,
  writeRegistryEntry,
  type Inbox,
} from "../pi/peers/protocol.ts";

const sessionId = process.env.ANTIGRAVITY_CONVERSATION_ID || `agy-${process.pid}`;
const cwd = process.cwd();
const name = basename(cwd) || `agy-${sessionId.slice(0, 6)}`;
const inboxCandidates = inboxPaths({
  appDataDir: process.env.ANTIGRAVITY_APP_DATA_DIR,
  conversationId: sessionId,
  runtimeDir: process.env.XDG_RUNTIME_DIR || tmpdir(),
});
const inboxFile = inboxCandidates[0]!;
let ownAddress: string | undefined;
let inbox: Inbox | undefined;

function appendInbound(frame: Record<string, unknown>): void {
  if (frame.type !== "user") return;
  const message = frame.message as { content?: unknown } | undefined;
  if (typeof message?.content !== "string") return;
  const env = parseEnvelope(message.content);
  const record: AgyInboxRecord = {
    at: Date.now(),
    ...(env.from ? { from: env.from } : {}),
    ...(env.fromName ? { fromName: env.fromName } : {}),
    ...(env.fromSession ? { fromSession: env.fromSession } : {}),
    body: env.body,
  };
  try {
    mkdirSync(dirname(inboxFile), { recursive: true });
    appendFileSync(inboxFile, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  } catch {
    // Best effort only.
  }
}

async function registerSelf(): Promise<void> {
  const sock = join(socketDir(), `${process.pid}.sock`);
  inbox = await bindInbox(sock, appendInbound);
  ownAddress = encodeAddress(sock);
  await writeRegistryEntry({
    pid: process.pid,
    sessionId,
    cwd,
    startedAt: Date.now(),
    procStart: procStart(process.pid),
    pidDomain: pidDomain(),
    peerProtocol: PEER_PROTOCOL,
    peerFeatures: [],
    kind: "interactive",
    entrypoint: "antigravity",
    messagingSocketPath: sock,
    name,
    status: "idle",
    statusUpdatedAt: Date.now(),
  });
}

let registered = false;
async function ensureRegistered(): Promise<void> {
  if (registered) return;
  registered = true;
  await registerSelf().catch(() => {
    registered = false;
  });
}

function cleanup(): void {
  void removeRegistryEntry(process.pid).catch(() => {});
  void inbox?.close().catch(() => {});
}

process.once("SIGTERM", () => {
  cleanup();
  process.exit(0);
});
process.once("SIGINT", () => {
  cleanup();
  process.exit(0);
});
process.once("exit", cleanup);

void ensureRegistered();

serveMcpStdio({
  info: {
    name: "claude-peers",
    version: typeof __PLUGIN_VERSION__ !== "undefined" ? __PLUGIN_VERSION__ : "0.0.0",
  },
  tools: [
    {
      name: "list_agents",
      description: "List live Claude Code, pi, and Antigravity sessions on this machine.",
      inputSchema: { type: "object", properties: {} },
      async execute() {
        await ensureRegistered();
        const peers = await listPeers();
        if (peers.length === 0) return textResult("No live peer sessions found.");
        const lines = peers.map(
          (p) =>
            `- ${p.name} [${shortId(p)}] (${harness(p)}, ${activityLabel(p)}) — ${p.cwd} (${encodeAddress(p.messagingSocketPath)})`,
        );
        return textResult(lines.join("\n"));
      },
    },
    {
      name: "send_message",
      description: "Send a cross-session message to another live agent on this machine.",
      inputSchema: {
        type: "object",
        properties: {
          to: {
            type: "string",
            description: "Target name, `name [shortid]`, session id, or uds: address.",
          },
          message: { type: "string", description: "Message text to send." },
        },
        required: ["to", "message"],
      },
      async execute(args) {
        await ensureRegistered();
        const to = typeof args.to === "string" ? args.to : "";
        const body = typeof args.message === "string" ? args.message : "";
        if (!body.trim()) return errorResult("message is required");
        const peers = await listPeers();
        const resolved = resolvePeer(peers, to);
        if ("error" in resolved) return errorResult(resolved.error);
        const content = buildEnvelope({
          from: ownAddress,
          fromSession: sessionId,
          fromName: name,
          fromMode: "prompting",
          body,
        });
        await sendFrame(
          resolved.peer.messagingSocketPath,
          userFrame({ content, from: ownAddress, sessionId }),
        );
        return textResult(`Sent message to ${resolved.peer.name} [${shortId(resolved.peer)}].`);
      },
    },
  ],
});
