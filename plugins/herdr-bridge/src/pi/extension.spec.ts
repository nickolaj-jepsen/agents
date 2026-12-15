import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import herdr from "../pi.ts";

// The real `hc` must never run: this shell may carry a live HC_TERMINAL_ID.
const run = async (
  terminal: string | undefined,
  drive: (log: () => string[][]) => Promise<void>,
) => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-wiring-"));
  const saved = { ...process.env };
  const logFile = join(dir, "log");
  const script = join(dir, "hc");
  writeFileSync(script, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${logFile}'\necho '[]'\n`);
  chmodSync(script, 0o755);
  writeFileSync(logFile, "");
  process.env.PI_HERDR_HC = script;
  delete process.env.HC_TERMINAL_SOCKET;
  if (terminal) process.env.HC_TERMINAL_ID = terminal;
  else delete process.env.HC_TERMINAL_ID;
  try {
    await drive(() =>
      readFileSync(logFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => l.split(" ")),
    );
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    rmSync(dir, { recursive: true, force: true });
  }
};

const fakePi = () => {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const listeners = new Map<string, (value: unknown) => void>();
  const pi = {
    on: (name: string, fn: (event: unknown, ctx: unknown) => unknown) => handlers.set(name, fn),
    registerCommand: () => {},
    events: {
      emit: () => {},
      on: (name: string, fn: (value: unknown) => void) => {
        listeners.set(name, fn);
        return () => listeners.delete(name);
      },
    },
  };
  const ctx = {
    mode: "tui",
    cwd: "/tmp",
    ui: { notify: () => {} },
    sessionManager: { getBranch: () => [], getSessionId: () => "s1" },
  };
  return {
    pi,
    ctx,
    fire: (name: string, event: unknown = {}) => handlers.get(name)!(event, ctx),
    publish: (name: string, value: unknown) => listeners.get(name)?.(value),
  };
};
// The clear and the label are fire-and-forget: poll for them, so a slow machine waits longer instead of failing.
const until = async (done: () => boolean) => {
  for (let i = 0; i < 500 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
};
const questions = { questions: [{ header: "H", question: "Q", options: [{ label: "A" }] }] };

test("outside Herdr nothing runs", async () => {
  await run(undefined, async (log) => {
    const { pi, fire } = fakePi();
    herdr(pi as never);
    await fire("session_start");
    await fire("tool_execution_start", {
      toolCallId: "c1",
      toolName: "ask_user_question",
      args: questions,
    });
    await fire("session_shutdown");
    assert.deepEqual(log(), []);
  });
});

/** The value each `hc label` call gave `key`, in order. */
const valuesOf = (log: string[][], key: string) =>
  log
    .filter((a) => a[0] === "label")
    .flatMap((a) => a.slice(2).filter((kv) => kv.startsWith(`${key}=`)))
    .map((kv) => kv.slice(key.length + 1));

test("inside Herdr: start clears and names the session, a question labels, shutdown clears", async () => {
  await run("fake-terminal", async (log) => {
    const { pi, fire } = fakePi();
    herdr(pi as never);
    await fire("session_start");
    await until(() => valuesOf(log(), "agents.session").length > 0);
    assert.deepEqual(JSON.parse(valuesOf(log(), "agents.session")[0]!), {
      v: 1,
      app: "pi",
      id: "s1",
    });
    assert.deepEqual(valuesOf(log(), "agents.ask"), [""]);
    assert.deepEqual(valuesOf(log(), "fireproof.pi-ask"), [""]);
    await fire("tool_execution_start", {
      toolCallId: "c1",
      toolName: "ask_user_question",
      args: questions,
    });
    await until(() => valuesOf(log(), "agents.ask").length > 1);
    assert.match(valuesOf(log(), "agents.ask").at(-1)!, /^\{"v":1,"id":"c1"/);
    await fire("session_shutdown");
    assert.equal(valuesOf(log(), "agents.ask").at(-1), "");
    assert.equal(valuesOf(log(), "agents.session").at(-1), "");
  });
});

test("inside Herdr: pi-agents' children become one label, and go with pi", async () => {
  await run("fake-terminal", async (log) => {
    const { pi, fire, publish } = fakePi();
    herdr(pi as never);
    await fire("session_start");
    const snapshot = (sequence: number, agents: unknown[]) => ({
      protocol: 1,
      sessionId: "s1",
      instanceId: "i1",
      sequence,
      type: "snapshot",
      agents,
    });
    publish(
      "pi-agents:state",
      snapshot(1, [
        { id: "a1", name: "scout", state: "working", closed: false },
        { id: "a2", name: "gone", state: "idle", closed: true },
      ]),
    );
    await until(() => valuesOf(log(), "agents.children").some(Boolean));
    const value = JSON.parse(valuesOf(log(), "agents.children").filter(Boolean)[0]!);
    assert.equal(value.app, "pi");
    assert.deepEqual(
      value.children.map((c: { name: string; state: string }) => [c.name, c.state]),
      [["scout", "working"]],
    );
    // Another session's snapshot is not this pi's children.
    publish("pi-agents:state", { ...snapshot(2, []), sessionId: "other" });
    await fire("session_shutdown");
    assert.equal(valuesOf(log(), "agents.children").at(-1), "");
    assert.equal(valuesOf(log(), "agents.children").filter(Boolean).length, 1);
  });
});
