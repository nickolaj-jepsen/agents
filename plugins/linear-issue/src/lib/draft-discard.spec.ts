import { describe, expect, test } from "vitest";
import { cutDraft, drafter, type Form, type Host } from "./draft.ts";
import { piComplete } from "../pi/complete.ts";

type Ask = Parameters<Host["complete"]>[0];

/** A host whose model calls wait until the test answers them, keeping the signal each had. */
function fakeHost() {
  let form: Form | null = null;
  const calls: { ask: Ask; answer: (r: { text: string }) => void }[] = [];
  const host: Host = {
    now: () => 1,
    linear: async (tool) => {
      if (tool === "get_user") return { teams: [{ name: "Misc", key: "MSC" }] };
      if (tool === "list_issues")
        return { issues: [{ id: "MSC-1", title: "t", statusType: "started", team: "Misc" }] };
      if (tool === "list_issue_statuses") return [{ id: "s1", name: "Todo", type: "unstarted" }];
      if (tool === "list_issue_labels") return { labels: [] };
      return { projects: [] };
    },
    complete: (ask) => new Promise((resolve) => calls.push({ ask, answer: resolve })),
    origin: async () => ({ cwd: "/r", branch: "b", sessionId: "s", messages: [] }),
    last: async () => undefined,
    remember: async () => {},
    read: () => form,
    update: (change) => {
      form = change(form);
    },
    log: () => {},
  };
  return { host, calls, form: () => form, clear: () => (form = null) };
}

const until = async (test: () => boolean) => {
  for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(test()).toBe(true);
};

const DRAFT = JSON.stringify({
  team: "MSC",
  title: "T",
  description: "D",
  priority: 3,
  search: ["x"],
});

describe("discard cuts the model calls", () => {
  test("the draft call and the duplicate check see the signal abort, and a late result revives nothing", async () => {
    const f = fakeHost();
    const d = drafter(f.host);
    await d.start({ kind: "note", text: "n" });
    await until(() => f.calls.length === 1);
    const draft = f.calls[0]!;
    expect(draft.ask.signal?.aborted).toBe(false);

    cutDraft(f.form()!.draftId);
    f.clear();
    expect(draft.ask.signal?.aborted).toBe(true);

    draft.answer({ text: DRAFT });
    await new Promise((r) => setTimeout(r, 30));
    expect(f.form()).toBeNull();
    expect(f.calls).toHaveLength(1);
  });

  test("the duplicate check's call has the signal too, and its late verdict revives nothing", async () => {
    const f = fakeHost();
    await drafter(f.host).start({ kind: "note", text: "n" });
    await until(() => f.calls.length === 1);
    f.calls[0]!.answer({ text: DRAFT });
    await until(() => f.calls.length === 2);
    const check = f.calls[1]!;
    expect(check.ask.prompt).toContain("<candidates>");
    expect(check.ask.signal?.aborted).toBe(false);

    cutDraft(f.form()!.draftId);
    f.clear();
    expect(check.ask.signal?.aborted).toBe(true);
    expect(f.calls[0]!.ask.signal).toBe(check.ask.signal);

    check.answer({ text: JSON.stringify({ duplicate: { issue: "MSC-1", comment: "c" } }) });
    await new Promise((r) => setTimeout(r, 30));
    expect(f.form()).toBeNull();
  });
});

describe("a discard that lands before the model call starts", () => {
  test("the call it was about to make gets a signal that is already aborted", async () => {
    const f = fakeHost();
    const host: Host = {
      ...f.host,
      // Discard lands while the stage is being written: after the last check, before the call.
      update: (change) => {
        const before = f.form();
        f.host.update(change);
        if (before && f.form()?.stage === "writing" && before.stage !== "writing") {
          cutDraft(before.draftId);
          f.clear();
        }
      },
    };
    await drafter(host).start({ kind: "note", text: "n" });
    await new Promise((r) => setTimeout(r, 50));
    expect(f.calls.every((c) => c.ask.signal?.aborted === true)).toBe(true);
  });
});

describe("pi passes the signal to its stream", () => {
  test("streamSimple gets the same signal in its options; an aborted stream is an error", async () => {
    let seen: { signal?: AbortSignal; maxTokens?: number } | undefined;
    const ctx = {
      model: {},
      modelRegistry: {
        streamSimple: (_m: unknown, _c: unknown, options: typeof seen) => {
          seen = options;
          return { result: async () => ({ stopReason: "aborted", content: [] }) };
        },
      },
      sessionManager: { getSessionId: () => "s" },
    };
    const stop = new AbortController();
    const reply = await piComplete({ appendUsage: () => {} }, ctx as never, {
      system: "s",
      prompt: "p",
      maxTokens: 5,
      signal: stop.signal,
    });
    expect(seen?.signal).toBe(stop.signal);
    expect(reply).toEqual({ error: "aborted" });
  });
});
