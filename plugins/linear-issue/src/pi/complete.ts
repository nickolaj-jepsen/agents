/** The shared drafting's model call, asked of pi's selected model. */
import { contentText } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { errorText, type Host } from "../lib/draft.ts";

type Ctx = Pick<ExtensionContext, "model" | "modelRegistry"> & {
  sessionManager: Pick<ExtensionContext["sessionManager"], "getSessionId">;
};

/** `Host.complete` on pi: `signal` is handed to the stream, which then ends `aborted`. */
export async function piComplete(
  ctx: Ctx,
  { system, prompt, maxTokens, signal }: Parameters<Host["complete"]>[0],
): ReturnType<Host["complete"]> {
  const model = ctx.model;
  if (!model) return { error: "no model is selected" };
  try {
    const reply = await ctx.modelRegistry
      .streamSimple(
        model,
        {
          systemPrompt: system,
          messages: [
            { role: "user", content: [{ type: "text", text: prompt }], timestamp: Date.now() },
          ],
        },
        { maxTokens, signal, sessionId: ctx.sessionManager.getSessionId() },
      )
      .result();
    if (reply.stopReason === "error" || reply.stopReason === "aborted")
      return { error: reply.errorMessage ?? reply.stopReason };
    return { text: contentText(reply.content) };
  } catch (error) {
    return { error: errorText(error) };
  }
}
