import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { scenarios, slashCommand, type Step } from "@agents/testkit/scenario.ts";
import { region } from "@agents/testkit/screen.ts";
import type { Session } from "@agents/testkit/session.ts";

/** What a terminal would have put in the environment: the token of the specification's examples. */
const TOKEN = "dummy-token-replace-me";
const LOG = "reports.log";

/**
 * `sh`, first on the session's PATH. The mod writes a report with `sh -c 'cat > /dev/tty'`, and a
 * terminal under test shows nothing of an OSC it does not know: this keeps a copy of each report
 * (its ESC bytes left out, one a line), then writes it as the mod asked. Any other `sh` runs as it
 * is. Each run also notes whether it was handed the terminal's token: none of the mod's is.
 */
const SH = `#!/bin/sh
printf '%s\\n' "\${OSC7577_TOKEN-unset}" >> "$PROGRAM_RESUME_E2E_LOG.env"
if [ "$2" = "cat > /dev/tty" ]; then
  report=$(cat)
  printf '%s\\n' "$report" | tr -d '\\033' >> "$PROGRAM_RESUME_E2E_LOG"
  printf '%s' "$report" | /bin/sh "$@"
  exit $?
fi
exec /bin/sh "$@"
`;

/** A command that notes whether it was handed the token or launcher argv, and ends. */
const witness = (kind: string) =>
  `printf '%s %s\\n' "\${OSC7577_TOKEN-unset}" "\${CLAUDE_PROGRAM_RESUME_ARGV-unset}" >> "$PROGRAM_RESUME_E2E_LOG.${kind}"`;

type Report = { pid: number; time: number; argv?: string[]; cwd?: string; isClear: boolean };

/** One logged report, checked as a terminal checks it: the frame, the mac, the keys. */
function parse(line: string): Report {
  const framed = /^\]7577;(.*):mac=([0-9a-f]{64})\\$/.exec(line);
  assert.ok(framed, `not a report: ${line}`);
  const [, body = "", mac] = framed;
  assert.equal(
    createHash("sha256").update(`${body}:${TOKEN}`).digest("hex"),
    mac,
    "the mac is the hash of the body and the token",
  );
  const fields = new Map(
    body.split(":").map((pair) => {
      const at = pair.indexOf("=");
      return [pair.slice(0, at), pair.slice(at + 1)] as const;
    }),
  );
  const text = (key: string) =>
    fields
      .get(key)
      ?.split(",")
      .map((part) => Buffer.from(part, "base64").toString("utf8"));
  return {
    pid: Number(fields.get("pid")),
    time: Number(fields.get("time")),
    argv: text("argv"),
    cwd: text("cwd")?.[0],
    isClear: fields.get("clear") === "1",
  };
}

const reports = (s: Session): Report[] => {
  const path = join(s.runDir, LOG);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map(parse);
};

/** Waits for the log to hold `count` reports, and hands the last to `check`. */
const reported = (
  count: number,
  check: (last: Report, all: Report[], s: Session) => void,
): Step => ({
  run: async (s) => {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const all = reports(s);
      if (all.length >= count) {
        assert.equal(all.length, count, `more reports than expected: ${JSON.stringify(all)}`);
        check(all[count - 1] as Report, all, s);
        return;
      }
      if (Date.now() > deadline)
        throw new Error(`${all.length} of ${count} reports written: ${JSON.stringify(all)}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  },
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A report of the launcher's command for some session, run where the session is, made just now. */
const isResume = (r: Report, s: Session): string => {
  assert.equal(r.isClear, false);
  assert.ok(r.argv);
  const [program, flag, id = "", ...rest] = r.argv;
  assert.deepEqual(
    [program, flag, ...rest],
    ["claude-work", "--resume", "--permission-mode", "plan"],
  );
  assert.match(id, UUID);
  assert.equal(r.cwd, s.cwd);
  assert.ok(r.pid > 1);
  assert.ok(Math.abs(r.time - Date.now() / 1000) < 60, "the time is the clock's, in seconds");
  return id;
};

const status = [slashCommand("program-resume", "Show the command"), { press: "Enter" }];
const say = (text: string): Step[] => [{ type: text }, { press: "Enter" }, { wait: "Noted." }];
const noReports: Step = {
  run: async (s) => {
    assert.equal(reports(s).length, 0, `unexpected reports: ${JSON.stringify(reports(s))}`);
  },
};

export default scenarios({
  plugin: "program-resume",
  harness: "claude",
  start: {
    hermetic: true,
    plugins: ["program-resume"],
    turns: [{ text: "Noted." }, { text: "Noted." }],
    bin: { sh: SH },
    env: {
      OSC7577_TOKEN: TOKEN,
      // A hermetic session has a config folder of its own, as a launcher's profile has: the
      // launcher states its command.
      CLAUDE_PROGRAM_RESUME_ARGV: '["claude-work","--permission-mode","plan"]',
      PROGRAM_RESUME_E2E_LOG: `{run}/${LOG}`,
      // Whatever the run was started from, the session is in no multiplexer.
      TMUX: "",
      STY: "",
    },
  },
  region: region.rows(/program-resume: /, /program-resume: /),
  scenarios: {
    reported: {
      about:
        "/program-resume after the first message: the command the terminal was told, and where it runs",
      steps: [
        ...say("hello"),
        reported(1, (last, _all, s) => {
          isResume(last, s);
          // The probe for the pid and this report: both ran after the token left the environment.
          const handed = readFileSync(join(s.runDir, `${LOG}.env`), "utf8")
            .trim()
            .split("\n");
          assert.ok(handed.length >= 2);
          assert.deepEqual(
            [...new Set(handed)],
            ["unset"],
            "no child of the mod is handed the token",
          );
        }),
        ...status,
        { wait: "The terminal was told" },
      ],
      region: region.rows(/The terminal was told/, /^\s+in \//),
    },
    empty: {
      about: "a session with no message has nothing to resume, and nothing is written",
      test: "steps",
      steps: [...status, { wait: "the session has no messages yet" }, noReports],
    },
    cleared: {
      about: "/clear takes the report back; the next message reports the new session",
      test: "steps",
      from: "reported",
      fresh: true,
      steps: [
        { type: "/clear" },
        { press: "Enter" },
        reported(2, (last) => assert.equal(last.isClear, true)),
        ...say("again"),
        reported(3, (last, all, s) =>
          assert.notEqual(isResume(last, s), isResume(all[0] as Report, s), "a new session id"),
        ),
      ],
    },
    branched: {
      about: "/branch moves the report to the branch, which is the session the person is now in",
      test: "steps",
      from: "reported",
      fresh: true,
      steps: [
        { type: "/branch" },
        { press: "Enter" },
        {
          run: async (s) => {
            // However the terminal gets there (the branch over the first, or a clear between).
            const deadline = Date.now() + 10_000;
            for (;;) {
              const all = reports(s);
              const last = all.at(-1);
              if (all.length > 1 && last && !last.isClear) {
                assert.notEqual(
                  isResume(last, s),
                  isResume(all[0] as Report, s),
                  "the branch's id",
                );
                return;
              }
              if (Date.now() > deadline)
                throw new Error(`no report of the branch: ${JSON.stringify(all)}`);
              await new Promise((r) => setTimeout(r, 100));
            }
          },
        },
      ],
    },
    restarted: {
      about:
        "a Claude Code that starts itself again (/tui) finds the token it had, and reports the session again",
      test: "steps",
      from: "reported",
      fresh: true,
      steps: [
        { type: "/tui default" },
        { press: "Enter" },
        // Nothing was taken back on the way: the same process, in the same session.
        reported(2, (last, all, s) => {
          const [first] = all as [Report, Report];
          assert.equal(isResume(last, s), isResume(first, s));
          assert.equal(last.pid, first.pid);
        }),
      ],
    },
    quit: {
      about: "/exit takes the report back",
      test: "steps",
      from: "reported",
      fresh: true,
      steps: [
        { type: "/exit" },
        { press: "Enter" },
        reported(2, (last, all) => {
          assert.equal(last.isClear, true);
          assert.equal(last.pid, all[0]?.pid);
        }),
      ],
    },
    hangup: {
      about: "the terminal going away leaves the report: that is when it is needed",
      test: "steps",
      from: "reported",
      fresh: true,
      steps: [
        {
          run: async (s) => {
            const [first] = reports(s);
            assert.ok(first);
            process.kill(first.pid, "SIGHUP");
            // Claude Code's hooks have a second and a half to run in; a clear would be written by then.
            await new Promise((r) => setTimeout(r, 2500));
            assert.equal(reports(s).length, 1, "nothing was written as it ended");
          },
        },
      ],
    },
    configDir: {
      about: "another config folder and no launcher to name the command: nothing is reported",
      test: "steps",
      start: { env: { CLAUDE_PROGRAM_RESUME_ARGV: "" } },
      steps: [...say("hello"), ...status, { wait: "no launcher states the command" }, noReports],
    },
    unknownFlag: {
      about: "a flag the plugin does not know: nothing is reported, and it says which",
      test: "steps",
      start: { env: { CLAUDE_PROGRAM_RESUME_ARGV: '["claude","--frobnicate","hard"]' } },
      steps: [
        ...say("hello"),
        ...status,
        { wait: "what --frobnicate takes is not known" },
        noReports,
      ],
    },
    noToken: {
      about: "a terminal that offers no program resume: the mod says so and writes nothing",
      test: "steps",
      start: { env: { OSC7577_TOKEN: "" } },
      steps: [...say("hello"), ...status, { wait: "offers no program resume" }, noReports],
    },
    startup: {
      about:
        "what Claude Code starts as it starts (an MCP server, a SessionStart hook) is not handed the token or launcher argv, and its debug log holds none",
      test: "steps",
      start: {
        mcp: { witness: { command: "/bin/sh", args: ["-c", witness("mcp")] } },
        args: [
          "--settings",
          JSON.stringify({
            hooks: { SessionStart: [{ hooks: [{ type: "command", command: witness("hook") }] }] },
          }),
          // In the session's folder.
          "--debug-file",
          "debug.log",
        ],
      },
      steps: [
        ...say("hello"),
        {
          run: async (s) => {
            const deadline = Date.now() + 10_000;
            const path = (kind: string) => join(s.runDir, `${LOG}.${kind}`);
            while (!(existsSync(path("mcp")) && existsSync(path("hook")))) {
              if (Date.now() > deadline) throw new Error("the server or the hook never started");
              await new Promise((r) => setTimeout(r, 100));
            }
            for (const kind of ["mcp", "hook"])
              assert.deepEqual(
                [...new Set(readFileSync(path(kind), "utf8").trim().split("\n"))],
                ["unset unset"],
                `the ${kind} was started without the token or launcher argv`,
              );
            // The log of everything Claude Code and the mod did: the report is in it, the token not.
            // The mod logs the report once its write is done, a moment after the reply is on screen.
            const read = () => readFileSync(join(s.cwd, "debug.log"), "utf8");
            let log = read();
            while (!log.includes("program-resume: report written")) {
              if (Date.now() > deadline) throw new Error("the debug log never named the report");
              await new Promise((r) => setTimeout(r, 100));
              log = read();
            }
            assert.ok(!log.includes(TOKEN), "the debug log holds the token");
          },
        },
      ],
    },
    tmux: {
      about: "inside tmux the report would not reach the terminal: nothing is written",
      test: "steps",
      start: { env: { TMUX: "/tmp/tmux-1000/default,4242,0" } },
      steps: [...say("hello"), ...status, { wait: "tmux does not pass the report on" }, noReports],
    },
  },
});
