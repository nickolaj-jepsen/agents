import { describe, expect, it } from "vitest";
import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import { oneShot, type Registry } from "./pi.ts";

const model = { provider: "test", id: "model", api: "test" } as unknown as Model<Api>;

const message = (text: string, extra: Record<string, unknown> = {}): AssistantMessage =>
  ({
    role: "assistant",
    content: [{ type: "text", text }],
    stopReason: "stop",
    usage: { cost: { total: 0.25 } },
    ...extra,
  }) as unknown as AssistantMessage;

/** A registry whose one call answers `answer`, or throws (before a stream, or from `result`). */
function fake(answer: () => Promise<AssistantMessage>, thrown?: unknown) {
  const calls: { model: unknown; context: unknown; options: unknown }[] = [];
  const registry = {
    streamSimple: (given: unknown, context: unknown, options: unknown) => {
      calls.push({ model: given, context, options });
      if (thrown !== undefined) throw thrown;
      return { result: answer };
    },
  } as unknown as Registry;
  return { registry, calls };
}

describe("oneShot", () => {
  it("asks the model once with one user message, and hands the options on as given", async () => {
    const { registry, calls } = fake(async () => message("Hello"));
    const signal = new AbortController().signal;
    const options = { maxTokens: 9, reasoning: "minimal", maxRetries: 0, sessionId: "s", signal };
    await oneShot(registry, model, { system: "SYS", prompt: "ask", options: options as never });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.model).toBe(model);
    expect(calls[0]!.context).toEqual({
      systemPrompt: "SYS",
      messages: [
        { role: "user", content: [{ type: "text", text: "ask" }], timestamp: expect.any(Number) },
      ],
    });
    expect(calls[0]!.options).toEqual(options);
    expect((calls[0]!.options as { signal: AbortSignal }).signal).toBe(signal);
  });

  it("answers the reply's text untrimmed, joined as pi joins blocks, with what it cost", async () => {
    const { registry } = fake(async () => message(" Fix the test \n"));
    expect(await oneShot(registry, model, { system: "", prompt: "" })).toEqual({
      text: " Fix the test \n",
      cost: 0.25,
    });
  });

  it("costs nothing when the reply reports no usage", async () => {
    const { registry } = fake(async () => message("x", { usage: undefined }));
    expect(await oneShot(registry, model, { system: "", prompt: "" })).toEqual({
      text: "x",
      cost: 0,
    });
  });

  it("tells an error and an abort from an answer, by the message or else the stop reason", async () => {
    for (const [extra, error] of [
      [{ stopReason: "error", errorMessage: "overloaded" }, "overloaded"],
      [{ stopReason: "error" }, "error"],
      [{ stopReason: "aborted" }, "aborted"],
    ] as const) {
      const { registry } = fake(async () => message("partial", extra));
      expect(await oneShot(registry, model, { system: "", prompt: "" })).toEqual({
        error,
        cost: 0.25,
      });
    }
  });

  it("records the reply's usage in the session when asked, an error's too", async () => {
    const records: unknown[] = [];
    const pi = { appendUsage: (r: unknown) => void records.push(r) };
    const reply = { provider: "opencode", model: "flash", usage: { cost: { total: 0.25 } } };
    for (const extra of [reply, { ...reply, stopReason: "error" }]) {
      const { registry } = fake(async () => message("x", extra));
      await oneShot(registry, model, {
        system: "",
        prompt: "",
        record: { pi, kind: "spellfix", note: "check" },
      });
    }
    expect(records).toEqual([
      { kind: "spellfix", note: "check", ...reply },
      { kind: "spellfix", note: "check", ...reply },
    ]);
  });

  it("answers as before when the session takes no record, and records nothing it never got", async () => {
    const refusing = {
      appendUsage: () => {
        throw new Error("stale session");
      },
    };
    const { registry } = fake(async () => message("x"));
    expect(
      await oneShot(registry, model, {
        system: "",
        prompt: "",
        record: { pi: refusing, kind: "k" },
      }),
    ).toEqual({ text: "x", cost: 0.25 });

    const records: unknown[] = [];
    const pi = { appendUsage: (r: unknown) => void records.push(r) };
    const bare = fake(async () => message("x", { usage: undefined }));
    await oneShot(bare.registry, model, { system: "", prompt: "", record: { pi, kind: "k" } });
    const refused = fake(async () => message("x"), new Error("no auth"));
    await oneShot(refused.registry, model, { system: "", prompt: "", record: { pi, kind: "k" } });
    expect(records).toEqual([]);
  });

  it("never throws: a failed result, a refused call or a non-error thrown is an error answer", async () => {
    const failed = fake(async () => {
      throw new Error("provider unavailable");
    });
    expect(await oneShot(failed.registry, model, { system: "", prompt: "" })).toEqual({
      error: "provider unavailable",
      cost: 0,
    });
    const refused = fake(async () => message("x"), new Error("no auth"));
    expect(await oneShot(refused.registry, model, { system: "", prompt: "" })).toEqual({
      error: "no auth",
      cost: 0,
    });
    const odd = fake(async () => message("x"), "plain string");
    expect(await oneShot(odd.registry, model, { system: "", prompt: "" })).toEqual({
      error: "plain string",
      cost: 0,
    });
  });
});
