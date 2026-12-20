/**
 * Pure state helpers for docfix's Antigravity hook: tracks which git-tracked Markdown docs were
 * already reminded in a conversation and queues unseen paths for the next `PreInvocation`.
 */
import { readsInCommand } from "@agents/docfix/docfix.ts";

export type AgyDocfixState = {
  seen: string[];
  pending: string[];
};

export const EMPTY_STATE: AgyDocfixState = { seen: [], pending: [] };

/** Parses stored hook state defensively. */
export function parseState(raw: string | undefined): AgyDocfixState {
  if (!raw) return EMPTY_STATE;
  try {
    const parsed = JSON.parse(raw) as Partial<AgyDocfixState>;
    const seen = Array.isArray(parsed.seen)
      ? parsed.seen.filter((p): p is string => typeof p === "string")
      : [];
    const pending = Array.isArray(parsed.pending)
      ? parsed.pending.filter((p): p is string => typeof p === "string")
      : [];
    return { seen, pending };
  } catch {
    return EMPTY_STATE;
  }
}

/** Extracts candidate file paths from an Antigravity `PostToolUse` tool call. */
export function extractDocPaths(toolName: string, args: Record<string, unknown>): string[] {
  if (toolName === "read_file") {
    const path = typeof args.Path === "string" ? args.Path : "";
    return path ? [path] : [];
  }
  if (toolName === "run_command") {
    const cmd = typeof args.CommandLine === "string" ? args.CommandLine : "";
    return cmd ? readsInCommand(cmd) : [];
  }
  return [];
}

/** Queues newly read tracked paths not already in `seen` or `pending`. */
export function queuePending(state: AgyDocfixState, paths: readonly string[]): AgyDocfixState {
  if (paths.length === 0) return state;
  const known = new Set([...state.seen, ...state.pending]);
  const added: string[] = [];
  for (const path of paths) {
    if (!path || known.has(path)) continue;
    known.add(path);
    added.push(path);
  }
  if (added.length === 0) return state;
  return { seen: state.seen, pending: [...state.pending, ...added] };
}

/** Moves all pending paths into `seen` and returns the drained batch. */
export function drainPending(state: AgyDocfixState): {
  drained: string[];
  next: AgyDocfixState;
} {
  if (state.pending.length === 0) return { drained: [], next: state };
  const seen = [...new Set([...state.seen, ...state.pending])];
  return { drained: [...state.pending], next: { seen, pending: [] } };
}
