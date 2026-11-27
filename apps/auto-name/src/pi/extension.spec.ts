/**
 * The extension in a mocked pi: entries the fake session appends, an answer the test decides, and
 * the lifecycle events pi emits around them (see docs/extensions.md's session events and its
 * "Session replacement lifecycle and footguns").
 */
import { describe, expect, it, vi } from "vitest";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import autoName from "../pi.ts";
import { ATTEMPT, SYSTEM } from "../lib/title.ts";
import { MAX_TOKENS, TIMEOUT_MS } from "./ask.ts";

type Entry = {
  type: string;
  customType?: string;
  message?: { role?: string; content?: unknown; stopReason?: string };
};
type Answer = { content: { type: "text"; text: string }[]; stopReason: string };
type Asked = {
  model: unknown;
  context: unknown;
  options: {
    signal: AbortSignal;
    sessionId: string;
    maxTokens: number;
    reasoning: string;
    disableContinuation: boolean;
    maxRetries: number;
    timeoutMs: number;
  };
};
type HostHandler = (event: never, ctx: ExtensionContext) => unknown;

const reply = (text: string, stopReason = "stop"): Answer => ({
  content: [{ type: "text", text }],
  stopReason,
});

function host(
  options: {
    entries?: Entry[];
    branch?: Entry[];
    mode?: string;
    model?: boolean;
    name?: string;
    id?: string;
  } = {},
) {
  const entries: Entry[] = options.entries ?? [];
  /** The active branch, when the test moves the tree away from the entries the session keeps. */
  const branch = options.branch ?? entries;
  const handlers = new Map<string, HostHandler>();
  const asked: Asked[] = [];
  const written: string[] = [];
  const sent: unknown[] = [];
  let sessionId = options.id ?? "session-1";
  let name = options.name;
  let running = 0;
  let stallNext = false;
  let throwNext = false;
  const idleWaiters: (() => void)[] = [];
  const askWaiters: (() => void)[] = [];
  let answers: (() => Promise<Answer>)[] = [];

  const settleIdle = () => {
    if (running > 0) return;
    for (const resolve of idleWaiters.splice(0)) resolve();
  };

  const ctx = {
    mode: options.mode ?? "tui",
    hasUI: (options.mode ?? "tui") === "tui",
    cwd: "/work/repo",
    model: options.model === false ? undefined : { provider: "test", id: "model" },
    modelRegistry: {
      streamSimple: (model: unknown, context: unknown, streamOptions: Asked["options"]) => {
        asked.push({ model, context, options: streamOptions });
        for (const resolve of askWaiters.splice(0)) resolve();
        if (throwNext) {
          throwNext = false;
          throw new Error("streamSimple refused");
        }
        const answer = answers.shift();
        return {
          result: async () => {
            running += 1;
            try {
              if (stallNext) {
                stallNext = false;
                return await new Promise<Answer>((_done, fail) => {
                  streamOptions.signal.addEventListener("abort", () => fail(new Error("aborted")));
                });
              }
              return answer ? await answer() : reply("Fix the login test");
            } finally {
              running -= 1;
              settleIdle();
            }
          },
        };
      },
    },
    sessionManager: {
      getBranch: () => branch,
      getEntries: () => entries,
      getSessionId: () => sessionId,
    },
  } as unknown as ExtensionContext;

  const api = {
    on: (event: string, handler: HostHandler) => handlers.set(event, handler),
    appendEntry: (customType: string, data?: unknown) =>
      entries.push({ type: "custom", customType, ...(data === undefined ? {} : { data }) }),
    getSessionName: () => name,
    setSessionName: (next: string) => {
      name = next;
      written.push(next);
      fire("session_info_changed", { type: "session_info_changed", name: next });
    },
    sendMessage: (message: unknown) => sent.push(message),
    sendUserMessage: (message: unknown) => sent.push(message),
  } as unknown as ExtensionAPI;

  autoName(api);

  const fire = async (event: string, payload: unknown = {}) =>
    await handlers.get(event)?.(payload as never, ctx);
  /** Lets every promise the extension is waiting on run; no timers, so a fake clock is safe. */
  const flush = async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };
  const idle = async () => {
    await flush();
    while (running > 0) await new Promise<void>((resolve) => idleWaiters.push(resolve));
    await flush();
  };

  return {
    entries,
    asked,
    written,
    sent,
    ctx,
    fire,
    idle,
    flush,
    get name() {
      return name;
    },
    /** This session starts here, with the history it arrives with. */
    start: async (reason = "startup") => {
      await fire("session_start", { type: "session_start", reason });
      await flush();
    },
    /** The session is gone, and the next one is a session of its own. */
    shutdown: async (reason = "reload") => {
      await fire("session_shutdown", { type: "session_shutdown", reason });
      await flush();
    },
    /** A person's `/name`, or a peer's: a name the extension must not overwrite. */
    rename: async (next: string | undefined) => {
      name = next;
      await fire("session_info_changed", { type: "session_info_changed", name: next });
    },
    /** A whole session replacement: the old one shuts down and a new one starts with a new id. */
    replace: async (nextId: string, reason = "new") => {
      await fire("session_shutdown", { type: "session_shutdown", reason });
      sessionId = nextId;
      entries.length = 0;
      name = undefined;
      await fire("session_start", { type: "session_start", reason });
      await flush();
    },
    say: (role: "user" | "assistant", text: string, stopReason = "stop") => {
      const entry: Entry = {
        type: "message",
        message: { role, content: [{ type: "text", text }], stopReason },
      };
      entries.push(entry);
      if (branch !== entries) branch.push(entry);
    },
    /** The next request answers `text`. */
    willAnswer: (text: string, stopReason = "stop") =>
      answers.push(async () => reply(text, stopReason)),
    /** The next request fails, as a provider error does. */
    willFail: (error = "provider unavailable") =>
      answers.push(async () => {
        throw new Error(error);
      }),
    /** The next `streamSimple` call throws before a stream exists. */
    willThrow: () => {
      throwNext = true;
    },
    /** The next request never answers; it can only be dropped by the signal. */
    willStall: () => {
      stallNext = true;
    },
    /** A request whose answer the test gives later, after acting on the session. */
    hold: () => {
      let answer: (value: Answer) => void = () => {};
      const held = new Promise<Answer>((resolve) => {
        answer = resolve;
      });
      answers.push(async () => await held);
      return {
        resolve: (value: string, stopReason = "stop") => answer(reply(value, stopReason)),
      };
    },
    waitForAsk: async () => {
      while (asked.length === 0) await new Promise<void>((resolve) => askWaiters.push(resolve));
    },
    /** A run finished; naming is background work, so this waits for it. */
    settle: async (event: { aborted: boolean } = { aborted: false }) => {
      await fire("agent_settled", { type: "agent_settled", ...event });
      await idle();
    },
  };
}

/** A session with one exchange in it, ready for `agent_settled`. */
async function exchanged(session: ReturnType<typeof host>) {
  await session.start();
  session.say("user", "The login test fails on CI");
  session.say("assistant", "Let me read the fixture.");
}

describe("the first exchange", () => {
  it("names the session with the reply's title", async () => {
    const session = host();
    await exchanged(session);
    session.willAnswer('Title: "Fix the CI login test."');
    await session.settle();
    expect(session.written).toEqual(["Fix the CI login test"]);
    expect(session.name).toBe("Fix the CI login test");
  });

  it("asks once, with the exchange and nothing else", async () => {
    const session = host();
    await exchanged(session);
    await session.settle();
    expect(session.asked).toHaveLength(1);
    const [{ model, context, options }] = session.asked as [Asked];
    expect(model).toEqual({ provider: "test", id: "model" });
    const { systemPrompt, messages, tools } = context as {
      systemPrompt: string;
      messages: { role: string; content: { type: string; text: string }[] }[];
      tools?: unknown;
    };
    expect(systemPrompt).toBe(SYSTEM);
    expect(tools).toBeUndefined();
    expect(messages).toHaveLength(1);
    expect(messages[0]!.role).toBe("user");
    expect(messages[0]!.content).toHaveLength(1);
    expect(messages[0]!.content[0]!.text).toContain("The login test fails on CI");
    expect(messages[0]!.content[0]!.text).toContain("Let me read the fixture.");
    expect(options).toMatchObject({
      maxTokens: MAX_TOKENS,
      reasoning: undefined,
      disableContinuation: true,
      maxRetries: 0,
      timeoutMs: TIMEOUT_MS,
      sessionId: "session-1",
    });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("adds no message and no turn to the conversation", async () => {
    const session = host();
    await exchanged(session);
    await session.settle();
    expect(session.sent).toEqual([]);
    // The one entry it writes is state, not a message: pi keeps it out of the model's context.
    expect(session.entries.filter((entry) => entry.type !== "message")).toEqual([
      {
        type: "custom",
        customType: ATTEMPT,
        data: { model: "test/model", at: expect.any(Number) },
      },
    ]);
  });
});

describe("a name that is already there", () => {
  it("leaves `--name` alone and asks nothing", async () => {
    const session = host({ name: "Thursday's session" });
    await exchanged(session);
    await session.settle();
    expect(session.asked).toEqual([]);
    expect(session.written).toEqual([]);
  });

  it("leaves a peer's name alone and asks nothing", async () => {
    const session = host();
    await session.start();
    await session.rename("Review the auth module");
    session.say("user", "The login test fails on CI");
    session.say("assistant", "Let me read the fixture.");
    await session.settle();
    expect(session.asked).toEqual([]);
    expect(session.name).toBe("Review the auth module");
  });

  it("lets a rename made while the request is out win", async () => {
    const session = host();
    await exchanged(session);
    const asked = session.hold();
    const settling = session.settle();
    await session.waitForAsk();
    await session.rename("My own name");
    asked.resolve("Fix the CI login test");
    await settling;
    expect(session.written).toEqual([]);
    expect(session.name).toBe("My own name");
  });

  it("does not ask again after the name is cleared", async () => {
    const session = host();
    await exchanged(session);
    await session.settle();
    expect(session.name).toBe("Fix the login test");
    await session.rename(undefined);
    session.say("user", "Now the lint job");
    session.say("assistant", "Read the config.");
    await session.settle();
    expect(session.asked).toHaveLength(1);
    expect(session.name).toBeUndefined();
  });
});

describe("one attempt", () => {
  it("keeps the attempt when the request fails, and the next settle asks nothing", async () => {
    const session = host();
    await exchanged(session);
    session.willFail();
    await session.settle();
    expect(session.asked).toHaveLength(1);
    expect(session.written).toEqual([]);
    expect(session.entries.some((entry) => entry.customType === ATTEMPT)).toBe(true);
    session.say("user", "Try again");
    session.say("assistant", "The fixture is stale.");
    await session.settle();
    expect(session.asked).toHaveLength(1);
  });

  it("keeps the attempt when the request throws before it starts", async () => {
    const session = host();
    await exchanged(session);
    session.willThrow();
    await session.settle();
    expect(session.written).toEqual([]);
    expect(session.entries.some((entry) => entry.customType === ATTEMPT)).toBe(true);
    await session.settle();
    expect(session.asked).toHaveLength(1);
  });

  it("asks nothing a second time after a reload, even though the first attempt failed", async () => {
    const first = host();
    await exchanged(first);
    first.willFail();
    await first.settle();
    expect(first.written).toEqual([]);
    // /reload: a new extension instance over the same session file.
    const reloaded = host({ entries: first.entries });
    await reloaded.start("reload");
    reloaded.say("user", "And the lint job");
    reloaded.say("assistant", "Read the config.");
    await reloaded.settle();
    expect(reloaded.asked).toEqual([]);
    expect(reloaded.written).toEqual([]);
  });

  it("finds the attempt a tree move left on another branch", async () => {
    // The leaf is on a branch without the entry; the session still holds it, and naming is per session.
    const reloaded = host({
      entries: [{ type: "custom", customType: ATTEMPT }],
      branch: [],
    });
    await reloaded.start("reload");
    reloaded.say("user", "And the lint job");
    reloaded.say("assistant", "Read the config.");
    await reloaded.settle();
    expect(reloaded.asked).toEqual([]);
  });

  it("asks nothing when the reply is no title", async () => {
    const session = host();
    await exchanged(session);
    session.willAnswer("");
    await session.settle();
    expect(session.written).toEqual([]);
    session.say("user", "And the lint job");
    session.say("assistant", "Read the config.");
    await session.settle();
    expect(session.asked).toHaveLength(1);
    expect(session.name).toBeUndefined();
  });

  it("drops a request that outlives its session", async () => {
    const session = host();
    await exchanged(session);
    const asked = session.hold();
    const settling = session.settle();
    await session.waitForAsk();
    await session.shutdown("new");
    expect(session.asked[0]!.options.signal.aborted).toBe(true);
    asked.resolve("Fix the CI login test");
    await settling;
    expect(session.written).toEqual([]);
  });

  it("names the session that replaced it, with an ask of its own", async () => {
    const session = host();
    await exchanged(session);
    const asked = session.hold();
    const settling = session.settle();
    await session.waitForAsk();
    await session.replace("session-2");
    asked.resolve("The session before");
    await settling;
    expect(session.written).toEqual([]);
    session.say("user", "Rename the middleware");
    session.say("assistant", "Which one?");
    await session.settle();
    expect(session.asked).toHaveLength(2);
    expect(session.asked[1]!.options.sessionId).toBe("session-2");
    expect(session.written).toEqual(["Fix the login test"]);
  });

  it("ignores a late answer even when the provider ignores the deadline signal", async () => {
    vi.useFakeTimers();
    try {
      const session = host();
      await exchanged(session);
      const asked = session.hold();
      const settling = session.settle();
      await session.waitForAsk();
      await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
      asked.resolve("Too late to name");
      await settling;
      expect(session.written).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a stalled request at the deadline", async () => {
    vi.useFakeTimers();
    try {
      const session = host();
      await session.start();
      session.say("user", "The login test fails on CI");
      session.say("assistant", "Let me read the fixture.");
      session.willStall();
      const settling = session.settle();
      await session.waitForAsk();
      await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
      await settling;
      expect(session.asked[0]!.options.signal.aborted).toBe(true);
      expect(session.written).toEqual([]);
      // The attempt is still spent: a deadline is a failure, and failures are asked once.
      expect(session.entries.some((entry) => entry.customType === ATTEMPT)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a session this instance did not start", () => {
  it("does not name a resumed history", async () => {
    const session = host({
      entries: [
        {
          type: "message",
          message: { role: "user", content: [{ type: "text", text: "An older prompt" }] },
        },
        {
          type: "message",
          message: { role: "assistant", content: [{ type: "text", text: "An older reply" }] },
        },
      ],
    });
    await session.start("resume");
    session.say("user", "And now something else");
    session.say("assistant", "Sure.");
    await session.settle();
    expect(session.asked).toEqual([]);
    expect(session.written).toEqual([]);
  });

  it("does not name the history a fork inherited, even with the attempt's entry in it", async () => {
    const parent = host();
    await exchanged(parent);
    parent.willFail();
    await parent.settle();
    const fork = host({ entries: [...parent.entries], id: "session-fork" });
    await fork.start("fork");
    fork.say("user", "Try the other approach");
    fork.say("assistant", "Here it goes.");
    await fork.settle();
    expect(fork.asked).toEqual([]);
  });
});

describe("where it does not run", () => {
  it("leaves print and json runs alone", async () => {
    for (const mode of ["print", "json"]) {
      const session = host({ mode });
      await exchanged(session);
      await session.settle();
      expect(session.asked, mode).toEqual([]);
      expect(session.written, mode).toEqual([]);
      expect(
        session.entries.some((entry) => entry.customType === ATTEMPT),
        mode,
      ).toBe(false);
    }
  });

  it("leaves an aborted run alone", async () => {
    const session = host();
    await exchanged(session);
    await session.settle({ aborted: true });
    expect(session.asked).toEqual([]);
    expect(session.entries.some((entry) => entry.customType === ATTEMPT)).toBe(false);
  });

  it("asks nothing without a model", async () => {
    const session = host({ model: false });
    await exchanged(session);
    await session.settle();
    expect(session.asked).toEqual([]);
  });

  it("asks nothing after a failed reply, and names the first one that arrives", async () => {
    const session = host();
    await session.start();
    session.say("user", "The login test fails on CI");
    session.say("assistant", "Let me read the fixture.", "error");
    await session.settle();
    expect(session.asked).toEqual([]);
    expect(session.entries.some((entry) => entry.customType === ATTEMPT)).toBe(false);
    session.say("assistant", "The fixture is stale.");
    await session.settle();
    expect(session.asked).toHaveLength(1);
    expect(session.written).toEqual(["Fix the login test"]);
  });

  it("asks nothing for a bare slash command", async () => {
    const session = host();
    await session.start();
    session.say("user", "/clear");
    session.say("assistant", "Cleared.");
    await session.settle();
    expect(session.asked).toEqual([]);
  });
});
