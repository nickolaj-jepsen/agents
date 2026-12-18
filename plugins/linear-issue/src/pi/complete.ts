/** The shared drafting's model call, asked of pi's selected model. */
import { oneShot } from "@agents/host/pi.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Host } from "../lib/draft.ts";

type Ctx = Pick<ExtensionContext, "model" | "modelRegistry"> & {
  sessionManager: Pick<ExtensionContext["sessionManager"], "getSessionId">;
};

/**
 * `Host.complete` on pi: `signal` is handed to the stream, which then ends `aborted`. The usage goes
 * to the session through `pi`, so pi's cost counts the draft.
 */
export async function piComplete(
  pi: Pick<ExtensionAPI, "appendUsage">,
  ctx: Ctx,
  { system, prompt, maxTokens, signal }: Parameters<Host["complete"]>[0],
): ReturnType<Host["complete"]> {
  const model = ctx.model;
  if (!model) return { error: "no model is selected" };
  const answer = await oneShot(ctx.modelRegistry, model, {
    system,
    prompt,
    options: { maxTokens, signal, sessionId: ctx.sessionManager.getSessionId() },
    record: { pi, kind: "linear-issue", note: "issue draft" },
  });
  return answer.error === undefined ? { text: answer.text } : { error: answer.error };
}
