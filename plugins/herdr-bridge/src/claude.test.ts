/**
 * The mod against a session in memory and a stand-in `hc`: which labels it sets on its terminal,
 * and when. What a label holds has its own tests in `lib/` and `@agents/herdr`; a real Herdr is the
 * scenarios'.
 */
import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";

const CWD = "/home/u/src/app";
const FIRST = "6f1c2a9e-3b4d-4c5e-8f70-112233445566";
const SECOND = "0a1b2c3d-4e5f-4a6b-8c7d-99aabbccddee";

type World = {
  env: Record<string, string>;
  /** Every `hc` call, its arguments after `hc`. */
  hc: string[][];
  /** The labels on the terminal, as the calls left them. */
  labels: Record<string, string>;
  agents: unknown[];
  /** What the labels were while the question's dialog was open. */
  duringAsk?: Record<string, string>;
};

function world(on: On, env: Record<string, string> = { HC_TERMINAL_ID: "t7" }): World {
  const w: World = { env, hc: [], labels: {}, agents: [] };
  on("env.get", (_, e) => ({ value: w.env[e.name] }));
  on("session.id", () => ({ value: FIRST }));
  on("agent.list", () => ({ value: w.agents as never }));
  on("process.run", (_, e) => {
    const answer = (exitCode = 0) => ({
      value: {
        exitCode,
        stdout: "",
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    });
    if (e.argv[0] !== "hc") return answer(127);
    const args = e.argv.slice(1);
    w.hc.push(args);
    if (args[0] === "label")
      for (const kv of args.slice(2)) {
        const at = kv.indexOf("=");
        w.labels[kv.slice(0, at)] = kv.slice(at + 1);
      }
    return answer();
  });
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("classic.SessionStart", () => ({}));
  on("session.end", (_, e) => ({ sessionId: e.sessionId }));
  on("tool.call", () => {
    w.duringAsk = { ...w.labels };
    return { result: { answers: {} } as never };
  });
  on("classic.SubagentStart", () => ({}));
  on("ui.log", () => ({ value: undefined }));
  return w;
}

const start = ($: Engine, surface: "terminal" | "desktop" = "terminal") =>
  $.session.start({ cwd: CWD, surface, isInteractive: true });

const begin = ($: Engine, id: string, source: "startup" | "clear" = "startup") =>
  $.classic.SessionStart({ source, session_id: id, transcript_path: `/t/${id}.jsonl`, cwd: CWD });

const json = (value: string | undefined) => (value ? JSON.parse(value) : value);

test("outside a Herdr terminal nothing runs", async ($, on) => {
  const w = world(on, {});
  await start($);
  await begin($, FIRST);
  expect(w.hc).toEqual([]);
});

test("in the desktop app nothing runs", async ($, on) => {
  const w = world(on);
  await start($, "desktop");
  expect(w.hc).toEqual([]);
});

test("the start clears what an earlier agent left and names the session; /clear names the next", async ($, on) => {
  const w = world(on);
  await start($);
  expect(w.hc[0]).toEqual(["--version"]);
  expect(w.hc[1]?.slice(0, 2)).toEqual(["label", "t7"]);
  expect(w.labels["agents.ask"]).toBe("");
  expect(w.labels["fireproof.pi-ask"]).toBe("");
  expect(w.labels["agents.children"]).toBe("");
  expect(json(w.labels["agents.session"])).toEqual({ v: 1, app: "claude-code", id: FIRST });

  // As Claude Code does it: the first session ends, and no `session.start` follows.
  await $.session.end({ reason: "clear", sessionId: FIRST, resume: { id: FIRST } });
  expect(w.labels["agents.session"]).toBe("");
  await begin($, SECOND, "clear");
  expect(json(w.labels["agents.session"]).id).toBe(SECOND);

  await $.session.end({ reason: "prompt_input_exit", sessionId: SECOND, resume: { id: SECOND } });
  expect(w.labels["agents.session"]).toBe("");
});

test("a question is on the terminal while its dialog is open", async ($, on) => {
  const w = world(on);
  await start($);
  await $.tool.call({
    tool: "AskUserQuestion",
    tool_use_id: "toolu_1",
    questions: [
      {
        header: "Pick",
        question: "Which one?",
        multiSelect: false,
        options: [
          { label: "A", description: "first" },
          { label: "B", description: "second" },
        ],
      },
    ],
  } as never);
  expect(json(w.duringAsk?.["agents.ask"])).toMatchObject({
    v: 1,
    id: "toolu_1",
    questions: [{ question: "Which one?", multi: false }],
  });
  expect(w.labels["agents.ask"]).toBe("");
});

test("the subagents become the children label", async ($, on) => {
  const w = world(on);
  await start($);
  w.agents = [
    {
      id: "agent-1",
      description: "Map the sidebar",
      type: "Explore",
      status: "completed",
      label: "Map the sidebar",
      startTime: 1,
      cwd: CWD,
      model: "claude-haiku-5-5",
    },
  ];
  await $.classic.SubagentStart({
    agent_id: "agent-1",
    agent_type: "Explore",
    session_id: FIRST,
    transcript_path: "/t",
    cwd: CWD,
  } as never);
  // The read runs beside the hook: let it land.
  for (let i = 0; i < 20 && !w.labels["agents.children"]; i++) await Promise.resolve();
  const value = json(w.labels["agents.children"]);
  expect(value.app).toBe("claude-code");
  expect(value.children).toMatchObject([
    { id: "agent-1", name: "Map the sidebar", state: "idle", model: "claude-haiku-5-5" },
  ]);
});
