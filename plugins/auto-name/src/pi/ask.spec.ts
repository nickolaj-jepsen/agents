import { describe, expect, it } from "vitest";
import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import type { ModelRegistry } from "@earendil-works/pi-coding-agent";
import { SYSTEM } from "../lib/title.ts";
import { askTitle, MAX_TOKENS, TIMEOUT_MS } from "./ask.ts";

const model = { provider: "test", id: "model", api: "test" } as unknown as Model<Api>;
const signal = new AbortController().signal;

const message = (text: string, stopReason = "stop"): AssistantMessage =>
  ({
    role: "assistant",
    content: [{ type: "text", text }],
    stopReason,
    usage: { input: 10, output: 3, cost: { total: 0.0001 } },
  }) as unknown as AssistantMessage;

/** A registry whose one call answers `answer`, or throws before there is a stream. */
function registry(answer: () => Promise<AssistantMessage>, thrown?: Error) {
  const calls: { context: unknown; options: Record<string, unknown> }[] = [];
  const stream = {
    streamSimple: (given: unknown, context: unknown, options: Record<string, unknown>) => {
      calls.push({ context, options });
      if (thrown) throw thrown;
      return { result: answer };
    },
  } as unknown as Pick<ModelRegistry, "streamSimple">;
  return { stream, calls };
}

const ask = (
  stream: Pick<ModelRegistry, "streamSimple">,
  overrides: { prompt?: string; signal?: AbortSignal } = {},
) =>
  askTitle({
    registry: stream,
    model,
    sessionId: "session-1",
    prompt: overrides.prompt ?? "Person:\nfix the login test\n\nAssistant:\nreading it",
    signal: overrides.signal ?? signal,
  });

describe("askTitle", () => {
  it("asks the session's model with the exchange and the bounds", async () => {
    const { stream, calls } = registry(async () => message("Fix the login test"));
    expect(await ask(stream)).toBe("Fix the login test");
    expect(calls).toHaveLength(1);
    const { context, options } = calls[0]!;
    expect(context).toEqual({
      systemPrompt: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Person:\nfix the login test\n\nAssistant:\nreading it",
            },
          ],
          timestamp: expect.any(Number),
        },
      ],
    });
    expect(options).toMatchObject({
      maxTokens: MAX_TOKENS,
      reasoning: undefined,
      disableContinuation: true,
      maxRetries: 0,
      timeoutMs: TIMEOUT_MS,
      sessionId: "session-1",
      signal,
    });
  });

  it("requests minimal thinking with answer room for reasoning models", async () => {
    const { stream, calls } = registry(async () => message("Fix login"));
    await askTitle({
      registry: stream,
      model: { ...model, reasoning: true },
      sessionId: "session-1",
      prompt: "Fix login",
      signal,
    });
    expect(calls[0]!.options).toMatchObject({
      reasoning: "minimal",
      maxTokens: 1024,
      disableContinuation: true,
    });
    expect(calls[0]!.options).not.toHaveProperty("temperature");
  });

  it("joins the reply's text blocks and trims them", async () => {
    const { stream } = registry(async () => message(" Fix the login test "));
    expect(await ask(stream)).toBe("Fix the login test");
  });

  it("is no answer for an error, an abort or an empty reply", async () => {
    for (const [reply, expected] of [
      [message("Fix the login test", "error"), undefined],
      [message("Fix the login test", "aborted"), undefined],
      [message("   "), undefined],
    ] as const) {
      const { stream } = registry(async () => reply);
      expect(await ask(stream)).toBe(expected);
    }
  });

  it("is no answer when the request fails, and never throws", async () => {
    const failed = registry(async () => {
      throw new Error("provider unavailable");
    });
    expect(await ask(failed.stream)).toBeUndefined();
    const refused = registry(async () => message("Fix the login test"), new Error("no auth"));
    expect(await ask(refused.stream)).toBeUndefined();
  });
});
