/**
 * Pure URL, payload and response helpers for Antigravity's `ConversationService`.
 */

export type ConversationRunState = "working" | "interrupted" | "idle";

export type ChildConversation = {
  id: string;
  title: string;
  summary: string;
  runState: ConversationRunState;
  rawRunState: string;
  updateTime: string;
  parentConversationId: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Maps `ConversationService` `state.runState` to the Herdr child state vocabulary. */
export function mapRunState(raw: unknown): ConversationRunState {
  if (raw === "RUN_STATE_RUNNING") return "working";
  if (raw === "RUN_STATE_CANCELLING") return "interrupted";
  return "idle";
}

/** URL for a Connect HTTP+JSON `ConversationService` method. */
export function conversationServiceUrl(address: string, method: string): string {
  const host = address.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return `http://${host}/product.v1.ConversationService/${method}`;
}

/** Parses a `ListConversations` JSON response into child conversation summaries. */
export function parseListConversations(raw: unknown): ChildConversation[] {
  if (!isRecord(raw) || !Array.isArray(raw.conversations)) return [];
  const out: ChildConversation[] = [];
  for (const item of raw.conversations) {
    if (!isRecord(item) || typeof item.id !== "string" || !item.id) continue;
    const metadata = isRecord(item.metadata) ? item.metadata : {};
    const annotations = isRecord(item.annotations) ? item.annotations : {};
    const state = isRecord(item.state) ? item.state : {};
    const rawRunState = typeof state.runState === "string" ? state.runState : "RUN_STATE_IDLE";
    out.push({
      id: item.id,
      title: typeof annotations.title === "string" ? annotations.title : "",
      summary: typeof state.summary === "string" ? state.summary : "",
      runState: mapRunState(rawRunState),
      rawRunState,
      updateTime: typeof state.updateTime === "string" ? state.updateTime : "",
      parentConversationId:
        typeof metadata.parentConversationId === "string" ? metadata.parentConversationId : "",
    });
  }
  return out;
}
