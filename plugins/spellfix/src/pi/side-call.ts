/** One model call made beside the conversation. */
import { oneShot, type Recorder } from "@agents/host/pi.ts";
import type { SimpleStreamOptions } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

/** The default side model: the cheap workhorse. */
export const SIDE_MODEL = "opencode-go/deepseek-v4.1-flash";

export type SideCall = {
  system: string;
  prompt: string;
  /** "provider/model"; there is no fallback to the session's model, which can cost thirty times more. */
  model?: string;
  maxTokens: number;
  timeoutMs: number;
  reasoning?: SimpleStreamOptions["reasoning"];
  signal?: AbortSignal;
  /** Where the call's usage goes, so pi's cost counts it. */
  record?: Recorder;
};

/** The reply's text blocks joined by newlines, or why there is none; `cost` is what it was billed. */
export type SideResult = { text: string; cost: number } | { error: string; cost: number };

/** Asks the model once; never throws. */
export const sideCall = async (
  ctx: ExtensionContext,
  { system, prompt, model = SIDE_MODEL, record, ...options }: SideCall,
): Promise<SideResult> => {
  const slash = model.indexOf("/");
  const found =
    slash > 0 ? ctx.modelRegistry.find(model.slice(0, slash), model.slice(slash + 1)) : undefined;
  if (!found) return { error: `${model} is not in the catalog`, cost: 0 };
  return oneShot(ctx.modelRegistry, found, {
    system,
    prompt,
    record,
    options: {
      ...options,
      temperature: 0,
      // The opencode gateway routes on `x-opencode-session`, which pi derives
      // from this; without it the request fails with 400.
      sessionId: ctx.sessionManager.getSessionId(),
    },
  });
};
