import { describe, expect, test } from "vitest";
import type { Drafter, Filed } from "./draft.ts";
import { type EffectPorts, effectRunner, openUrl, parseJson, toolResult } from "./linear.ts";

const text = (value: string) => ({ type: "text", text: value });

describe("toolResult", () => {
  test("a JSON result is parsed", () => {
    expect(toolResult("save_issue", [text('{"id":"A-1"}')], false)).toEqual({ id: "A-1" });
  });

  test("text blocks are joined with a newline, and other blocks add nothing", () => {
    expect(toolResult("t", [text("[1,"), { type: "image" }, text("2]")], false)).toEqual([1, 2]);
  });

  test("a text result that is not JSON comes back as it is", () => {
    expect(toolResult("t", [text("Done, thanks")], false)).toBe("Done, thanks");
  });

  test("a malformed result comes back as text, not as an error", () => {
    expect(toolResult("t", [text('{"id":')], false)).toBe('{"id":');
  });

  test("an error throws the server's words, cut at 200 characters", () => {
    const words = "x".repeat(250);
    expect(() => toolResult("t", [text(words)], true)).toThrow(new Error("x".repeat(200)));
  });

  test("an error with no words says which tool failed", () => {
    expect(() => toolResult("save_issue", [], true)).toThrow("save_issue failed");
  });
});

describe("parseJson", () => {
  test("gives the value, or undefined for what is not JSON", () => {
    expect(parseJson('{"a":1}')).toEqual({ a: 1 });
    expect(parseJson("{")).toBeUndefined();
  });
});

describe("openUrl", () => {
  test("stops at the first opener that works, and says nothing", async () => {
    const ran: unknown[] = [];
    const said: string[] = [];
    await openUrl(
      "https://linear.app/a/issue/A-1",
      async (...call) => (ran.push(call), 0),
      (message) => said.push(message),
    );
    expect(ran).toEqual([["xdg-open", ["https://linear.app/a/issue/A-1"], 5000]]);
    expect(said).toEqual([]);
  });

  test("an opener that throws or fails gives way to the next, and the last failure is said", async () => {
    const ran: string[] = [];
    const said: string[] = [];
    await openUrl(
      "https://x.test/1",
      async (command) => {
        ran.push(command);
        if (command === "xdg-open") throw new Error("ENOENT");
        return 1;
      },
      (message) => said.push(message),
    );
    expect(ran).toEqual(["xdg-open", "open", "rundll32.exe"]);
    expect(said).toEqual(["Couldn't open https://x.test/1"]);
  });

  test("picks open first on macOS and rundll32 on Windows", async () => {
    const macRan: unknown[] = [];
    await openUrl(
      "https://x.test/mac",
      async (...call) => (macRan.push(call), 0),
      () => {},
      "darwin",
    );
    expect(macRan).toEqual([["open", ["https://x.test/mac"], 5000]]);

    const winRan: unknown[] = [];
    await openUrl(
      "https://x.test/win",
      async (...call) => (winRan.push(call), 0),
      () => {},
      "win32",
    );
    expect(winRan).toEqual([
      ["rundll32.exe", ["url.dll,FileProtocolHandler", "https://x.test/win"], 5000],
    ]);
  });
});

describe("effectRunner", () => {
  const filed: Filed = { key: "A-1", title: "t", url: "https://x.test/A-1" };
  /** Ports whose `submit` waits for the test to settle it, and a log of what was called. */
  const setup = () => {
    const log: string[] = [];
    const pending: { resolve(value: Filed | undefined): void; reject(error: Error): void }[] = [];
    const ports: EffectPorts = {
      drafter: () =>
        ({
          submit: () =>
            new Promise<Filed | undefined>((resolve, reject) => {
              log.push("submit");
              pending.push({ resolve, reject });
            }),
        }) as unknown as Drafter,
      hide: () => void log.push("hide"),
      discard: () => void log.push("discard"),
      set: () => void log.push("set"),
      filed: (result) => void log.push(result ? `filed ${result.key}` : "not filed"),
      open: (url) => void log.push(`open ${url}`),
    };
    return { log, pending, ports, run: effectRunner() };
  };

  test("a second filing while one is on its way does nothing, and the next one after it goes", async () => {
    const { log, pending, ports, run } = setup();
    const first = run({ do: "create", open: true }, ports);
    await run({ do: "comment", open: false }, ports);
    expect(log).toEqual(["submit"]);
    pending[0]?.resolve(filed);
    await first;
    expect(log).toEqual(["submit", "filed A-1", "open https://x.test/A-1"]);
    const next = run({ do: "create", open: false }, ports);
    pending[1]?.resolve(undefined);
    await next;
    expect(log.slice(3)).toEqual(["submit", "not filed"]);
  });

  test("a filing that throws lets the next one through", async () => {
    const { log, pending, ports, run } = setup();
    const first = run({ do: "create", open: false }, ports);
    pending[0]?.reject(new Error("offline"));
    await expect(first).rejects.toThrow("offline");
    void run({ do: "create", open: false }, ports);
    expect(log).toEqual(["submit", "submit"]);
  });

  test("the client's own effects pass the guard", async () => {
    const { log, ports, run } = setup();
    void run({ do: "create", open: false }, ports);
    await run({ do: "hide" }, ports);
    await run({ do: "set", patch: {} }, ports);
    await run({ do: "discard" }, ports);
    expect(log).toEqual(["submit", "hide", "set", "discard"]);
  });
});
