/**
 * pi only: names the session after its first exchange, the way Claude Code does, with one small
 * request on the session's own model beside the conversation.
 *
 * The name is pi's own: `pi.setSessionName` writes the `session_info` entry `/name`, `--name` and
 * the picker's rename write, so the title shows in the picker, the footer and the terminal title,
 * and any name already there wins. Nothing is drawn, no message enters the conversation, and the
 * exchange the request reads is the person's first prompt and its reply: no tools, no context, no
 * files.
 *
 * One ask per session. The attempt is written into the session file before the request goes out,
 * so a reload, a crash, a failure or a quit leaves it spent rather than billed again. A request in
 * flight is dropped by the lifecycle that would strand it: `/new`, `/resume`, `/fork`, `/reload` and
 * quit all invalidate the generation it belongs to before its answer could name another session.
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  ATTEMPT,
  attemptedIn,
  cleanTitle,
  type Entry,
  exchangeOf,
  promptFor,
  replied,
  repliesOf,
  unnamed,
} from "./lib/title.ts";
import { askTitle, TIMEOUT_MS } from "./pi/ask.ts";

/** The branch's entries, which is the conversation the reply belongs to. */
const entriesOf = (ctx: ExtensionContext): Entry[] => ctx.sessionManager.getBranch() as Entry[];

export default function autoName(pi: ExtensionAPI) {
  /**
   * Which binding of this instance serves which session. Every session start and shutdown bumps it,
   * so a request that outlives the session it was asked for cannot write its answer anywhere.
   */
  let generation = 0;
  let sessionId: string | undefined;
  /** The replies the session had when this binding started: a resumed or forked history is not named. */
  let repliesAtStart = 0;
  /** A name was asked for in this session, by this binding or one before it. */
  let attempted = false;
  /** Someone else named the session while the request was out: a person, `--name`, or a peer. */
  let named = false;
  /** The request out now, so a session end can drop it. */
  let inFlight: AbortController | undefined;

  /** The session's name as pi has it; a call on an instance pi has invalidated is no answer. */
  const nameOf = (): string | undefined => {
    try {
      return pi.getSessionName();
    } catch {
      return undefined;
    }
  };

  /** The session that is starting is the one this instance serves now. */
  const bind = (ctx: ExtensionContext) => {
    generation += 1;
    inFlight?.abort();
    inFlight = undefined;
    sessionId = ctx.sessionManager.getSessionId();
    named = false;
    // The attempt is the session's, not its branch's: `/tree` can leave the entry on another branch.
    attempted = attemptedIn(ctx.sessionManager.getEntries() as Entry[]);
    repliesAtStart = repliesOf(entriesOf(ctx));
  };

  pi.on("session_start", (_event, ctx) => bind(ctx));

  /** The session is gone: drop its request and stop answering for it. */
  pi.on("session_shutdown", () => {
    generation += 1;
    inFlight?.abort();
    inFlight = undefined;
    sessionId = undefined;
    attempted = false;
  });

  /** A name set now, by a person or a peer, is the one the session keeps. */
  pi.on("session_info_changed", (event) => {
    if (event.name) named = true;
  });

  pi.on("agent_settled", (event, ctx) => {
    // An aborted run answered nothing. Naming is not awaited: the settle is a notification, and the
    // request is worth nothing to anyone still waiting on it.
    if (event.aborted) return;
    void attemptName(ctx).catch(() => undefined);
  });

  /** Asks once, if this session wants a name and this is its first exchange. */
  async function attemptName(ctx: ExtensionContext): Promise<void> {
    // The interactive session only: print and json runs exit with their prompt, RPC hosts draw their
    // own session list, and the subagents peers start are json runs.
    if (ctx.mode !== "tui") return;
    if (sessionId === undefined || attempted || named) return;
    if (!unnamed(nameOf())) return;
    // A history that was already here is someone's session, not this instance's first exchange.
    if (repliesAtStart > 0) return;
    const entries = entriesOf(ctx);
    if (!replied(entries)) return;
    const exchange = exchangeOf(entries);
    if (!exchange) return;
    const model = ctx.model;
    if (!model) return;

    // The attempt is recorded before the request: nothing is spent that a reload could spend again.
    try {
      pi.appendEntry(ATTEMPT, { model: `${model.provider}/${model.id}`, at: Date.now() });
    } catch {
      return;
    }
    attempted = true;

    const mine = generation;
    const id = sessionId;
    const request = new AbortController();
    inFlight = request;
    // Providers that honor `timeoutMs` fail inside it; this drops the request whatever they do with it.
    const deadline = setTimeout(() => request.abort(), TIMEOUT_MS);
    deadline.unref?.();
    try {
      const answer = await askTitle({
        registry: ctx.modelRegistry,
        model,
        sessionId: id,
        prompt: promptFor(exchange),
        signal: request.signal,
        record: { pi, kind: "auto-name", note: "session name" },
      });
      if (request.signal.aborted || mine !== generation || id !== sessionId) return;
      // The one attempt is spent whether or not it produced a name.
      if (!answer) return;
      const title = cleanTitle(answer);
      if (!title || named || !unnamed(nameOf())) return;
      pi.setSessionName(title);
    } finally {
      clearTimeout(deadline);
      if (inFlight === request) inFlight = undefined;
    }
  }
}
