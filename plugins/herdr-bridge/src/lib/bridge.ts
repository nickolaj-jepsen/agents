/**
 * What one agent tells Herdr about itself, whichever harness it runs in: the session in its
 * terminal and its subagents. The question is `ask-label.ts`'s.
 * Each is a label on the agent's own terminal (`@agents/herdr/labels.ts`); the harness half says
 * when, and this says what.
 */
import { childrenValue, type ChildInput } from "@agents/herdr/children.ts";
import { ASK, CHILDREN, LEGACY_ASK, SESSION } from "@agents/herdr/labels.ts";
import { sessionValue } from "@agents/herdr/session.ts";
import { createSince } from "./children.ts";
import type { Labeler } from "./labeler.ts";

/** Every label a bridge writes: what it clears when its agent starts and when it ends. */
const ALL = { [ASK]: "", [LEGACY_ASK]: "", [CHILDREN]: "", [SESSION]: "" };

export function createBridge(options: { app: string; labeler: Labeler; now?: () => number }) {
  const { app, labeler } = options;
  const since = createSince(options.now);
  let count = 0;
  return {
    /** A session starts in the terminal: whatever an earlier agent left there goes. */
    start(sessionId: string | null | undefined) {
      return labeler.set({ ...ALL, [SESSION]: sessionValue(app, sessionId) });
    },
    /** The terminal now runs another session (`/clear`, `/resume`, a branch). */
    session(sessionId: string | null | undefined) {
      return labeler.set({ [SESSION]: sessionValue(app, sessionId) });
    },
    /** The subagents as they are now, all of them: the label is replaced whole. */
    children(list: readonly ChildInput[]) {
      count = list.length;
      return labeler.set({ [CHILDREN]: childrenValue(app, since(list)) });
    },
    /** The agent is gone: nothing of it stays on the terminal. */
    end() {
      count = 0;
      return labeler.set(ALL);
    },
    status: () => ({ children: count, lastError: labeler.lastError() }),
  };
}

export type Bridge = ReturnType<typeof createBridge>;
