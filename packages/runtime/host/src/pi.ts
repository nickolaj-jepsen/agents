/**
 * The one-shot model call on pi, for a pi half: one user message in, the reply's text out, and
 * never a throw. The caller picks the model and the options; this keeps what every caller
 * repeated: the message, the `error` and `aborted` stop reasons, and a call that throws.
 */
import {
  contentText,
  type Api,
  type AssistantMessage,
  type Model,
  type SimpleStreamOptions,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI, ModelRegistry } from "@earendil-works/pi-coding-agent";

/** What the call needs of the session's registry, which resolves the provider's credentials. */
export type Registry = Pick<ModelRegistry, "streamSimple">;

/**
 * Where a reply's usage goes, so pi's footer cost and `/session` count the call: `kind` names the
 * plugin, `note` what it asked for.
 */
export type Recorder = { pi: Pick<ExtensionAPI, "appendUsage">; kind: string; note?: string };

export type OneShot = {
  system: string;
  prompt: string;
  /** Handed to the registry as given: `maxTokens`, `reasoning`, `signal`, `sessionId` and the rest. */
  options?: SimpleStreamOptions;
  /** Records the reply's usage in the session, an error's or an abort's too: those are billed. */
  record?: Recorder;
};

/** The reply's text blocks (not trimmed), or why there is none; `cost` is what it was billed. */
export type OneShotAnswer =
  | { text: string; cost: number; error?: undefined }
  | { error: string; cost: number };

/** Asks `model` once; never throws. A call that threw, ended `error` or was `aborted` is an `error`. */
export async function oneShot(
  registry: Registry,
  model: Model<Api>,
  { system, prompt, options, record }: OneShot,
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
    if (record && reply.usage) recordUsage(record, reply);
    const cost = reply.usage?.cost?.total ?? 0;
    if (reply.stopReason === "error" || reply.stopReason === "aborted") {
      return { error: reply.errorMessage ?? reply.stopReason, cost };
    }
    return { text: contentText(reply.content), cost };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error), cost: 0 };
  }
}

/** A session that is gone or cannot be written takes no record, and the answer stands. */
function recordUsage({ pi, kind, note }: Recorder, reply: AssistantMessage) {
  try {
    pi.appendUsage({
      kind,
      note,
      provider: reply.provider,
      model: reply.model,
      usage: reply.usage,
    });
  } catch {
    // The reply is what the caller asked for; the record is a courtesy to the footer.
  }
}
