/**
 * The one-shot model call on pi, for a pi half: one user message in, the reply's text out, and
 * never a throw. The caller picks the model and the options; this keeps what every caller
 * repeated: the message, the `error` and `aborted` stop reasons, and a call that throws.
 */
import { contentText, type Api, type Model, type SimpleStreamOptions } from "@earendil-works/pi-ai";
import type { ModelRegistry } from "@earendil-works/pi-coding-agent";

/** What the call needs of the session's registry, which resolves the provider's credentials. */
export type Registry = Pick<ModelRegistry, "streamSimple">;

export type OneShot = {
  system: string;
  prompt: string;
  /** Handed to the registry as given: `maxTokens`, `reasoning`, `signal`, `sessionId` and the rest. */
  options?: SimpleStreamOptions;
};

/** The reply's text blocks (not trimmed), or why there is none; `cost` is what it was billed. */
export type OneShotAnswer =
  | { text: string; cost: number; error?: undefined }
  | { error: string; cost: number };

/** Asks `model` once; never throws. A call that threw, ended `error` or was `aborted` is an `error`. */
export async function oneShot(
  registry: Registry,
  model: Model<Api>,
  { system, prompt, options }: OneShot,
): Promise<OneShotAnswer> {
  try {
    const reply = await registry
      .streamSimple(
        model,
        {
          systemPrompt: system,
          messages: [
            { role: "user", content: [{ type: "text", text: prompt }], timestamp: Date.now() },
          ],
        },
        options,
      )
      .result();
    const cost = reply.usage?.cost?.total ?? 0;
    if (reply.stopReason === "error" || reply.stopReason === "aborted") {
      return { error: reply.errorMessage ?? reply.stopReason, cost };
    }
    return { text: contentText(reply.content), cost };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), cost: 0 };
  }
}
