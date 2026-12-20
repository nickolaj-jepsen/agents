/**
 * Pure JSONL inbox helpers shared by claude-peers' Antigravity MCP server and `PreInvocation` hook.
 */

export type AgyInboxRecord = {
  at: number;
  from?: string;
  fromName?: string;
  fromSession?: string;
  body: string;
};

const joinPath = (...parts: string[]) => parts.join("/").replace(/\/+/g, "/");

/** Default inbox path inside the conversation's artifact scratch dir, or runtime fallback. */
export function inboxPaths(opts: {
  artifactDirectoryPath?: string;
  appDataDir?: string;
  conversationId: string;
  runtimeDir?: string;
}): string[] {
  const paths: string[] = [];
  if (opts.artifactDirectoryPath) {
    paths.push(joinPath(opts.artifactDirectoryPath, "scratch", ".claude-peers-inbox.jsonl"));
  } else if (opts.appDataDir && opts.conversationId) {
    paths.push(
      joinPath(
        opts.appDataDir,
        "brain",
        opts.conversationId,
        "scratch",
        ".claude-peers-inbox.jsonl",
      ),
    );
  }
  const base = opts.runtimeDir || "/tmp";
  const safeId = (opts.conversationId || "default").replace(/[^A-Za-z0-9_-]/g, "_");
  paths.push(joinPath(base, `agy-peers-${safeId}.jsonl`));
  return [...new Set(paths)];
}

/** Parses non-empty JSONL lines into `AgyInboxRecord`s, skipping malformed lines. */
export function parseInboxLines(raw: string): AgyInboxRecord[] {
  const records: AgyInboxRecord[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Partial<AgyInboxRecord>;
      if (typeof parsed.body !== "string") continue;
      records.push({
        at: typeof parsed.at === "number" ? parsed.at : 0,
        ...(typeof parsed.from === "string" ? { from: parsed.from } : {}),
        ...(typeof parsed.fromName === "string" ? { fromName: parsed.fromName } : {}),
        ...(typeof parsed.fromSession === "string" ? { fromSession: parsed.fromSession } : {}),
        body: parsed.body,
      });
    } catch {
      // Ignore malformed lines.
    }
  }
  return records;
}

/** Formats drained peer messages for injection into an Antigravity turn. */
export function formatInboxInjection(records: readonly AgyInboxRecord[]): string {
  return records
    .map((record) => {
      const who =
        record.fromName ||
        (record.fromSession ? `session ${record.fromSession.slice(0, 8)}` : "another agent");
      return `Message from peer (${who}):\n${record.body}`;
    })
    .join("\n\n---\n\n");
}
