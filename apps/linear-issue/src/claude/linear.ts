/** Claude Code's side of the draft: Linear through the session's MCP server, and the model beside it. */
import type { EngineInterface } from "claude-code";

import { NO_LINEAR, repoName, type Host, type Last } from "../lib/draft.ts";

const SERVER_WAIT_S = 10;
const WRITE_TRIES = 5;

const servers = { plugin: "engine", key: "servers" } as const;

/** The session's MCP servers named like Linear, as the engine records them. */
async function linearServers($: EngineInterface) {
  const { value } = await $.state.get(servers);
  return (value ?? []).filter((s) => /linear/i.test(s.name));
}

/** True when an MCP server named like Linear is here, one still waiting for sign-in included. */
export async function hasLinear($: EngineInterface): Promise<boolean> {
  return (await linearServers($)).some((s) => s.state === "connected" || s.state === "needs-auth");
}

/** The connected Linear-named servers, as /mcp names them. */
async function connectedLinearServers($: EngineInterface): Promise<string[]> {
  return (await linearServers($)).filter((s) => s.state === "connected").map((s) => s.name);
}

/**
 * What `$.mcp.call` says when no connected server of that name lists the tool. The engine says it
 * before the server is asked, and for three cases alike: the server is not taking calls yet (the
 * state can list it as connected a moment before its client does), it is signed out and lists
 * only the tool that signs in, or it never had the tool.
 */
const NOT_LISTED = /no connected (MCP tool|server)/i;

/** What a server itself says when it has no such tool, as a `linear-docs` server would for `save_issue`. */
const NO_SUCH_TOOL = /unknown tool|no such tool|tool \S+ (was )?not (found|exist)|tool not found/i;

/**
 * Writes `last` as `change` makes it from what the store holds, only while nobody else wrote in
 * between: another session filing at the same time makes this one read again and retry.
 */
async function rememberLast(
  $: EngineInterface,
  change: (last: Last | undefined) => Last | undefined,
) {
  for (let attempt = 0; attempt < WRITE_TRIES; attempt++) {
    const held = await $.store.get("last", { isVersioned: true });
    const next = change(held.value as Last | undefined);
    if (!next) return;
    if ((await $.store.set("last", next, { ifVersion: held.version })).isSet) return;
  }
  throw new Error("linear-issue: the last filed team stayed busy");
}

/**
 * Calls a Linear tool and parses its JSON answer; throws with the server's text on an error. The
 * state lists no tools, so the Linear-named servers are tried in order until one has the tool.
 * While none is connected, or one that is does not list the tool, they are asked again once a
 * second: servers connect after the session starts. When that brings none, no server can file.
 */
async function call($: EngineInterface, tool: string, args: Record<string, unknown>) {
  for (let attempt = 0; attempt < SERVER_WAIT_S; attempt++) {
    const names = await connectedLinearServers($);
    let missing = "";
    let isWaiting = names.length === 0;
    for (const server of names) {
      let text: string;
      try {
        const result = await $.mcp.call(server, tool, args);
        text = result.content.map((c) => ("text" in c ? c.text : "")).join("\n");
        if (result.isError) throw new Error(text.slice(0, 200) || `${tool} failed`);
      } catch (error) {
        const said = error instanceof Error ? error.message : String(error);
        if (NOT_LISTED.test(said)) isWaiting = true;
        else if (NO_SUCH_TOOL.test(said)) missing = said;
        else throw error;
        continue;
      }
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return text;
      }
    }
    // Every server answered for itself that it has no such tool: waiting brings none.
    if (!isWaiting) throw new Error(missing);
    await $.clock.sleep(1000);
  }
  throw new Error(NO_LINEAR);
}

async function gitBranch($: EngineInterface, cwd: string): Promise<string> {
  try {
    const r = await $.process.run(["git", "-C", cwd, "branch", "--show-current"], {
      timeoutMs: 2000,
    });
    return r.exitCode === 0 ? r.stdout.trim() || "(detached)" : "(none)";
  } catch {
    return "(none)";
  }
}

/** What the shared drafting asks of a client, answered by this session. */
/** The draft's own state, which the engine lets only the file that declares it read and write. */
export type Draft = Pick<Host, "read" | "update">;

export function hostFor($: EngineInterface, draft: Draft): Host {
  return {
    now: () => $.clock.now(),
    linear: (tool, args) => call($, tool, args),
    async complete({ system, prompt, maxTokens, signal }) {
      const reply = await $.model.complete(
        { model: "sonnet", system, maxTokens, prompt },
        { signal },
      );
      return reply.isAnswered ? { text: reply.text } : { error: reply.reason };
    },
    async origin() {
      const cwd = await $.session.cwd();
      const [repo, branch, sessionId, messages] = await Promise.all([
        $.session.repo().catch(() => null),
        gitBranch($, cwd),
        $.session.id(),
        $.session.messages().catch(() => []),
      ]);
      return {
        cwd,
        repo: (repo?.remote && repoName(repo.remote)) ?? repo?.root?.split("/").pop(),
        branch,
        sessionId,
        messages: messages.map((m) => ({ role: m.role, text: m.text })),
      };
    },
    last: async () => (await $.store.get("last").catch(() => undefined)) as Last | undefined,
    remember: (change) => rememberLast($, change),
    ...draft,
    log: (message) => $.ui.log(message, { to: "debug" }),
  };
}

export async function openUrl($: EngineInterface, url: string) {
  for (const opener of ["xdg-open", "open"]) {
    try {
      if ((await $.process.run([opener, url], { timeoutMs: 5000 })).exitCode === 0) return;
    } catch {}
  }
  $.ui.toast(`Couldn't open ${url}`);
}
