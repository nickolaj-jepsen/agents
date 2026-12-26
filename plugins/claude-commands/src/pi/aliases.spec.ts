import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { beforeEach, describe, expect, it, vi } from "vitest";

const model = {
  provider: "test",
  id: "chosen",
  reasoning: true,
  thinkingLevelMap: { xhigh: "xhigh" },
};
const plainModel = { provider: "test", id: "plain", reasoning: false };

type Command = { name: string; source: "skill" | "prompt" | "extension" };
type Handler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

async function instance(
  options: {
    file?: string | undefined;
    cwd?: string;
    model?: typeof model | typeof plainModel | undefined;
    thinking?: string;
    commands?: Command[];
  } = {},
) {
  // Simulate Pi loading fresh extension modules for each replacement runtime.
  vi.resetModules();
  const { default: aliases } = await import("./aliases.ts");
  const handlers = new Map<string, Handler>();
  const commands = new Map<string, { handler: (...args: unknown[]) => unknown }>();
  let thinking = options.thinking ?? "high";
  const listedCommands: Command[] = options.commands ?? [
    { name: "skill:grill-me", source: "skill" },
    { name: "skill:review-api", source: "skill" },
    { name: "my-prompt", source: "prompt" },
    { name: "clear", source: "extension" },
  ];
  const api = {
    on: vi.fn((name: string, handler: Handler) => handlers.set(name, handler)),
    registerCommand: vi.fn((name: string, command: { handler: (...args: unknown[]) => unknown }) =>
      commands.set(name, command),
    ),
    getCommands: vi.fn(() => listedCommands),
    getThinkingLevel: vi.fn(() => thinking),
    setModel: vi.fn(async () => true),
    setThinkingLevel: vi.fn((level: string) => {
      thinking = level;
    }),
  };
  const selectedModel = "model" in options ? options.model : model;
  const ctx = {
    cwd: options.cwd ?? "/project",
    model: selectedModel,
    sessionManager: {
      getSessionFile: (): string | undefined => ("file" in options ? options.file : "next.jsonl"),
    },
    modelRegistry: { find: vi.fn((): typeof model | undefined => model) },
    ui: { notify: vi.fn() },
  };
  aliases(api as unknown as ExtensionAPI);
  return {
    api,
    ctx,
    commands,
    emit: (name: string, event: Record<string, unknown>) =>
      handlers.get(name)?.(event, ctx as unknown as ExtensionContext),
    runCommand: (name: string, args = "") =>
      commands.get(name)?.handler(args, ctx as unknown as ExtensionContext),
  };
}

beforeEach(() => {
  Reflect.deleteProperty(globalThis, Symbol.for("agents.claude-commands.new-session-selections"));
});

describe("fresh-session model selection", () => {
  it("transfers model and thinking to the fresh extension instance exactly once", async () => {
    const old = await instance({ file: "old.jsonl" });
    await old.emit("session_shutdown", { reason: "new", targetSessionFile: "next.jsonl" });
    const next = await instance();
    await next.emit("session_start", { reason: "new" });
    expect(next.ctx.modelRegistry.find).toHaveBeenCalledWith("test", "chosen");
    expect(next.api.setModel).toHaveBeenCalledWith(model);
    expect(next.api.setThinkingLevel).toHaveBeenCalledWith("high");
    expect(old.api.setModel).not.toHaveBeenCalled();
    next.api.setModel.mockClear();
    await next.emit("session_start", { reason: "new" });
    expect(next.api.setModel).not.toHaveBeenCalled();
  });

  it.each(["startup", "resume", "fork", "reload"])("leaves %s selection alone", async (reason) => {
    const old = await instance({ file: "old.jsonl" });
    await old.emit("session_shutdown", { reason, targetSessionFile: "next.jsonl" });
    const next = await instance();
    await next.emit("session_start", { reason });
    expect(next.api.setModel).not.toHaveBeenCalled();
    expect(next.api.setThinkingLevel).not.toHaveBeenCalled();
  });

  it("does not transfer when a switch was cancelled before shutdown", async () => {
    const next = await instance();
    await next.emit("session_start", { reason: "new" });
    expect(next.api.setModel).not.toHaveBeenCalled();
  });

  it("does not apply a selection to a different destination", async () => {
    const old = await instance({ file: "old.jsonl" });
    await old.emit("session_shutdown", { reason: "new", targetSessionFile: "other.jsonl" });
    const next = await instance();
    await next.emit("session_start", { reason: "new" });
    expect(next.api.setModel).not.toHaveBeenCalled();
  });

  it("supports ephemeral sessions with no session file", async () => {
    const old = await instance();
    await old.emit("session_shutdown", { reason: "new" });
    const next = await instance({ file: undefined });
    await next.emit("session_start", { reason: "new" });
    expect(next.api.setModel).toHaveBeenCalledWith(model);
  });

  it.each(["missing", "unauthenticated"])(
    "warns and keeps defaults when model is %s",
    async (failure) => {
      const old = await instance({ file: "old.jsonl" });
      await old.emit("session_shutdown", { reason: "new", targetSessionFile: "next.jsonl" });
      const next = await instance();
      if (failure === "missing") next.ctx.modelRegistry.find.mockReturnValue(undefined);
      else next.api.setModel.mockResolvedValue(false);
      await next.emit("session_start", { reason: "new" });
      expect(next.api.setThinkingLevel).not.toHaveBeenCalled();
      expect(next.ctx.ui.notify).toHaveBeenCalledWith(
        expect.stringContaining("Could not retain"),
        "warning",
      );
    },
  );

  it("keeps /clear as a new-session alias", async () => {
    const current = await instance();
    const newSession = vi.fn();
    await current.commands.get("clear")!.handler("", { newSession });
    expect(newSession).toHaveBeenCalledWith();
  });
});

describe("/effort command", () => {
  it("warns when no model is selected", async () => {
    const current = await instance({ model: undefined });
    await current.runCommand("effort", "high");
    expect(current.api.setThinkingLevel).not.toHaveBeenCalled();
    expect(current.ctx.ui.notify).toHaveBeenCalledWith("No model selected", "warning");
  });

  it("reports current effort and allowed levels when invoked without arguments", async () => {
    const current = await instance({ thinking: "medium" });
    await current.runCommand("effort", "   ");
    expect(current.api.setThinkingLevel).not.toHaveBeenCalled();
    expect(current.ctx.ui.notify).toHaveBeenCalledWith(
      "Effort: medium (allowed: off, minimal, low, medium, high, xhigh)",
      "info",
    );
  });

  it("sets a supported effort level case-insensitively", async () => {
    const current = await instance({ thinking: "low" });
    await current.runCommand("effort", "  XHIGH  ");
    expect(current.api.setThinkingLevel).toHaveBeenCalledWith("xhigh");
    expect(current.ctx.ui.notify).toHaveBeenCalledWith("Effort: xhigh", "info");
  });

  it("refuses an unsupported effort level on a reasoning model", async () => {
    const current = await instance({ thinking: "high" });
    await current.runCommand("effort", "max");
    expect(current.api.setThinkingLevel).not.toHaveBeenCalled();
    expect(current.ctx.ui.notify).toHaveBeenCalledWith(
      'No "max" effort on this model. Effort: high (allowed: off, minimal, low, medium, high, xhigh)',
      "warning",
    );
  });

  it("allows only off on a non-reasoning model", async () => {
    const current = await instance({ model: plainModel, thinking: "off" });
    await current.runCommand("effort", "high");
    expect(current.api.setThinkingLevel).not.toHaveBeenCalled();
    expect(current.ctx.ui.notify).toHaveBeenCalledWith(
      'No "high" effort on this model. Effort: off (allowed: off)',
      "warning",
    );

    current.ctx.ui.notify.mockClear();
    await current.runCommand("effort", "off");
    expect(current.api.setThinkingLevel).toHaveBeenCalledWith("off");
    expect(current.ctx.ui.notify).toHaveBeenCalledWith("Effort: off", "info");
  });
});

describe("/skill-name input transform", () => {
  it("expands a bare leading /skill-name with no trailing space", async () => {
    const current = await instance();
    expect(current.emit("input", { text: "/grill-me", source: "interactive" })).toEqual({
      action: "transform",
      text: "/skill:grill-me",
    });
  });

  it("expands a leading /skill-name with arguments and collapses leading spaces", async () => {
    const current = await instance();
    expect(
      current.emit("input", { text: "/grill-me   check the plan", source: "interactive" }),
    ).toEqual({
      action: "transform",
      text: "/skill:grill-me check the plan",
    });
  });

  it.each([
    ["/grill-me, check this", "/skill:grill-me , check this"],
    ["/grill-me.", "/skill:grill-me ."],
    ["/grill-me; then ship", "/skill:grill-me ; then ship"],
    ["/grill-me)", "/skill:grill-me )"],
  ])("preserves punctuation after a leading skill token (%s)", async (input, expected) => {
    const current = await instance();
    expect(current.emit("input", { text: input, source: "interactive" })).toEqual({
      action: "transform",
      text: expected,
    });
  });

  it("hoists an inline /skill-name or /skill:<name> while keeping the original prompt", async () => {
    const current = await instance();
    expect(
      current.emit("input", { text: "Please /grill-me, thanks", source: "interactive" }),
    ).toEqual({
      action: "transform",
      text: "/skill:grill-me Please /grill-me, thanks",
    });
    expect(
      current.emit("input", { text: "Run /skill:review-api on auth", source: "interactive" }),
    ).toEqual({
      action: "transform",
      text: "/skill:review-api Run /skill:review-api on auth",
    });
  });

  it("picks the first matching skill token when earlier slash words are unknown", async () => {
    const current = await instance();
    expect(
      current.emit("input", { text: "/nope /review-api /grill-me", source: "interactive" }),
    ).toEqual({
      action: "transform",
      text: "/skill:review-api /nope /review-api /grill-me",
    });
  });

  it.each([
    "Check /tmp/grill-me for notes",
    "Read /grill-me/SKILL.md",
    "Run /unknown-skill now",
    "/skill:grill-me already expanded",
  ])("leaves non-skill or already-expanded input alone (%s)", async (text) => {
    const current = await instance();
    expect(current.emit("input", { text, source: "interactive" })).toBeUndefined();
  });

  it("leaves leading prompt templates untouched even if a skill appears later", async () => {
    const current = await instance();
    expect(
      current.emit("input", { text: "/my-prompt please /grill-me", source: "interactive" }),
    ).toBeUndefined();
  });

  it("ignores extension-sourced input events", async () => {
    const current = await instance();
    expect(
      current.emit("input", { text: "/grill-me check this", source: "extension" }),
    ).toBeUndefined();
  });
});
