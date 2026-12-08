/**
 * One bounded request beside the conversation: the title, and never a second one.
 *
 * It carries the exchange and the system prompt and nothing else: no tools, no session context, no
 * files. The options cap what it may cost (`MAX_TOKENS`), how long it may take (`TIMEOUT_MS`, which
 * providers that support it honor) and how often it may try (`maxRetries: 0`). `sessionId` is what
 * gateways that route on it, such as the opencode one, require of any request from a session.
 */
import { contentText, type Api, type Model } from "@earendil-works/pi-ai";
import type { ModelRegistry } from "@earendil-works/pi-coding-agent";
import { SYSTEM } from "../lib/title.ts";

/** Leave answer room for models whose output budget also includes mandatory thinking. */
export const MAX_TOKENS = 1024;

/** The longest the request may take: a session name is worth seconds, not a minute. */
export const TIMEOUT_MS = 8000;

export type Ask = {
  /** The session's registry, which resolves the provider's credentials at request time. */
  registry: Pick<ModelRegistry, "streamSimple">;
  /** The session's own model, so the name costs what that model costs. */
  model: Model<Api>;
  sessionId: string;
  prompt: string;
  signal: AbortSignal;
};

/** The reply's words, or nothing when the request failed, was aborted or came back empty. Never throws. */
export async function askTitle({
  registry,
  model,
  sessionId,
  prompt,
  signal,
}: Ask): Promise<string | undefined> {
  try {
    const reply = await registry
      .streamSimple(
        model,
        {
          systemPrompt: SYSTEM,
          messages: [
            { role: "user", content: [{ type: "text", text: prompt }], timestamp: Date.now() },
          ],
        },
        {
          maxTokens: MAX_TOKENS,
          reasoning: model.reasoning ? "minimal" : undefined,
          disableContinuation: true,
          maxRetries: 0,
          timeoutMs: TIMEOUT_MS,
          sessionId,
          signal,
        },
      )
      .result();
    if (reply.stopReason === "error" || reply.stopReason === "aborted") return undefined;
    return contentText(reply.content).trim() || undefined;
  } catch {
    return undefined;
  }
}
