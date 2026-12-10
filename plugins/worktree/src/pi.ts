/**
 * pi's adapter for `wt`: moves a running session into a worktree, or back to
 * the repo's primary checkout. `wt` owns the worktrees and has to be on PATH
 * (it ships with the system config, not with this plugin); this half only moves
 * the session between them. Leaving keeps the worktree open unless removal
 * was requested. Landing stays an explicit `wt land`.
 *
 * pi pins a session's cwd at startup, so a move forks the conversation into a
 * new session file whose header names the target directory and switches to it:
 * pi rebuilds the whole runtime there (tools, context files, footer, git). Only
 * a command context may switch sessions, so the `enter_worktree` and `exit_worktree`
 * tools use an internal command after the turn settles to get that context.
 * The move needs no UI, but it does need a saved session and a host that
 * switches sessions; where either is missing the tools say so.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { existsSync, rmSync } from "node:fs";
import { Type } from "typebox";
import {
  type ExtensionAPI,
  type ExtensionCommandContext,
  SessionManager,
} from "@earendil-works/pi-coding-agent";
import { leadingDash, newWorktree, type Run, WT_TIMEOUT } from "./lib/wt.ts";

const MOVED = "worktree-moved";
const STAYED = "worktree-stayed";
const ENTER_WORKTREE_TOOL = "enter_worktree";
const EXIT_WORKTREE_TOOL = "exit_worktree";
const MOVE_COMMAND = "_worktree-move";
type Move = { path: string; close?: string };

/** Runs `wt`, resolving its stdout; a non-zero exit rejects with what it said on stderr. */
const wt = (args: string[], cwd: string) =>
  new Promise<string>((resolve, reject) =>
    execFile("wt", args, { cwd, encoding: "utf8", timeout: 120_000 }, (error, stdout, stderr) =>
      error ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout.trim()),
    ),
  );

/** `wt` and git as the shared helper runs them: a program that can't run answers exit -1 with why. */
const run: Run = (argv, init) =>
  new Promise((resolve) =>
    execFile(
      argv[0]!,
      argv.slice(1),
      { cwd: init?.cwd, encoding: "utf8", timeout: init?.timeoutMs ?? WT_TIMEOUT },
      (error, stdout, stderr) =>
        resolve({
          exitCode: !error ? 0 : typeof error.code === "number" ? error.code : -1,
          stdout,
          stderr: error && typeof error.code !== "number" ? stderr || error.message : stderr,
        }),
    ),
  );

/**
 * A worktree's path for a name: open, reopened, or created off `base` (default: the default
 * branch). A folder of that name that holds another branch, or none, is not entered.
 */
const resolveWorktree = async (target: string, cwd: string, base?: string) => {
  // Both come from the model; one that starts with `-` would reach `wt` as an option.
  const dash = leadingDash(target, base);
  if (dash) throw new Error(dash);
  const opened = await newWorktree(run, { name: target, base, cwd });
  if ("path" in opened) return opened.path;
  if ("failed" in opened) throw new Error(opened.failed.stderr || "wt new failed");
  const { path, branch } = opened.mismatch;
  throw new Error(
    `The worktree ${path} ${branch ? `holds ${branch}` : "is on a detached HEAD"}, not ${target}; switch it back or pick another name`,
  );
};

/** A tool's answer that is not an error: an agent retries an error, and one did so 240 times in a single run. */
const says = (text: string, details: { path?: string } = {}) => ({
  content: [{ type: "text" as const, text }],
  details,
});

/**
 * Writes the active branch of the conversation to a new session file rooted at `cwd`, as pi's
 * own fork does. A session directory the person chose holds every checkout's sessions, so the
 * file goes there; pi's default is a directory per cwd.
 */
function forkInto(ctx: ExtensionCommandContext, cwd: string): string {
  const source = ctx.sessionManager.getSessionFile();
  const leaf = ctx.sessionManager.getLeafId();
  if (!source || !leaf || !existsSync(source))
    throw new Error("this session has no saved conversation to carry over");
  const dir = SessionManager.open(source).usesDefaultSessionDir()
    ? SessionManager.create(cwd).getSessionDir()
    : ctx.sessionManager.getSessionDir();
  const file = SessionManager.open(source, dir, cwd).createBranchedSession(leaf);
  if (!file) throw new Error("pi could not prepare a session for the worktree");
  return file;
}

/**
 * pi pins the session's cwd in the runtime and never chdirs, so `process.cwd()`
 * and anything `wt` runs with an implicit cwd stay on the checkout the session
 * left — which, for a worktree that is then removed, is a deleted directory.
 */
const follow = (cwd: string) => {
  try {
    process.chdir(cwd);
  } catch {
    // The checkout vanished; pi's tools pass their cwd explicitly and keep working.
  }
};

export default function (pi: ExtensionAPI) {
  let pending: Move | undefined;
  let settled: Move | undefined;
  /** Why no move can work in this host, once one has shown it: the tools then answer without trying. */
  let hostCannot: string | undefined;

  /** Why this session can't move at all, if it can't. */
  const stuck = (ctx: { sessionManager: { getSessionFile(): string | undefined } }) =>
    ctx.sessionManager.getSessionFile()
      ? hostCannot
      : "it is not saved to a file (pi --no-session), so there is no conversation to carry over";

  /** The move didn't happen. The agent ended its turn expecting one, and a notice reaches only a UI. */
  const stay = async ({ path, close }: Move, ctx: ExtensionCommandContext, why: string) => {
    pi.sendMessage(
      {
        customType: STAYED,
        content:
          `This session did not move to ${path}: ${why}. Your cwd is still ${ctx.cwd}` +
          `${close ? ", and the worktree was not closed" : ""}. Tell the user, and don't try the move again unless they ask.`,
        display: true,
        details: { from: ctx.cwd, to: path },
      },
      { triggerTurn: true },
    );
    // `pi.sendMessage` doesn't wait for the turn it starts, and print mode exits when the command returns.
    await ctx.waitForIdle();
  };

  const moveTo = async (move: Move, ctx: ExtensionCommandContext) => {
    const { path, close } = move;
    const from = ctx.cwd;
    if (path === from) {
      ctx.ui.notify(`Already in ${path}`, "info");
      return;
    }
    let file: string;
    try {
      file = forkInto(ctx, path);
    } catch (error) {
      await stay(move, ctx, (error as Error).message);
      return;
    }
    let moved = false;
    const { cancelled } = await ctx.switchSession(file, {
      withSession: async (next) => {
        moved = true;
        follow(path);
        next.ui.notify(`Moved session to ${path}`, "info");
        let outcome = "";
        if (close) {
          try {
            await wt(["close", close], path);
            outcome = ` Closed ${close} with wt close.`;
          } catch (error) {
            outcome = ` Could not close ${close}: ${(error as Error).message}`;
            next.ui.notify(outcome.trim(), "warning");
          }
        }
        await next.sendMessage(
          {
            customType: MOVED,
            content:
              `This session moved from ${from} to ${path}; that is now your cwd and workspace. ` +
              `Paths under ${from} belong to the old checkout: don't edit them.${outcome} Continue the task here.`,
            display: true,
            details: { from, to: path },
          },
          { triggerTurn: true },
        );
      },
    });
    if (moved) return;
    // Still the old session, and `ctx` still its live context: an extension vetoed the switch, or
    // the host (an SDK embedding that binds no session control) answered without switching.
    rmSync(file, { force: true });
    if (!cancelled) hostCannot = "this host can't switch sessions";
    await stay(move, ctx, hostCannot ?? "the switch was cancelled");
  };

  // Anything run between the worktree tool and the move would still act on the old checkout.
  // `terminate` lets a batch that held more calls still end the turn with the worktree tool's.
  pi.on("tool_call", () => {
    if (pending)
      return {
        block: true,
        reason: `This session moves to ${pending.path} when the turn ends; end your turn now and continue there.`,
        terminate: true,
      };
  });

  pi.on("agent_settled", (event, ctx) => {
    const target = pending;
    pending = undefined;
    if (!target) return;
    if (event.aborted) {
      ctx.ui.notify("Worktree move cancelled.", "info");
      return;
    }
    settled = target;
    pi.sendUserMessage(`/${MOVE_COMMAND}`, { expandPromptTemplates: true });
  });

  pi.registerCommand(MOVE_COMMAND, {
    description: "Internal: finish a move requested by a worktree tool",
    handler: async (_args, ctx) => {
      const target = settled;
      settled = undefined;
      if (!target) return;
      await ctx.waitForIdle();
      await moveTo(target, ctx);
    },
  });

  pi.registerTool({
    name: ENTER_WORKTREE_TOOL,
    label: "Enter worktree",
    description:
      "Create a git worktree (or pick an existing one) and move this session into it, keeping the conversation. " +
      "A new worktree starts from `base`, by default the default branch, so uncommitted changes in the current checkout don't come along. " +
      "Calling it ends your turn; the session then continues in the worktree on its own.",
    promptSnippet: "Move this session into a git worktree of its own",
    promptGuidelines: [
      "Use enter_worktree when the user asks for a worktree, or for more than a quick edit while a peer session works in this checkout (make a quick one in place and tell that peer). Otherwise edit the checkout you are in.",
      "Move with enter_worktree (`wt list` shows existing worktrees), not `wt new`/`wt cd` in bash, which leave this session where it is.",
      "Stay in the worktree after finishing the task so the user can test and request follow-ups. Only exit when the user asks to leave, land, close, or drop it. To land, exit with action keep first, then run `wt land` from the primary checkout; it closes the worktree on success.",
    ],
    parameters: Type.Object({
      name: Type.Optional(
        Type.String({
          description: "Short kebab-case name for a new or existing worktree; generated if omitted",
        }),
      ),
      path: Type.Optional(
        Type.String({
          description: "Path to an open worktree of this repository, instead of name",
        }),
      ),
      base: Type.Optional(
        Type.String({
          description: "Ref a new worktree branches from; ignored for an existing one",
        }),
      ),
    }),
    exposure: "model-only",
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const why = stuck(ctx);
      if (why) return says(`This session can't move to a worktree: ${why}. Carry on here.`);
      if (params.path !== undefined && (params.name !== undefined || params.base !== undefined)) {
        throw new Error("Use path for an open worktree, or name and base to create or reopen one");
      }
      const path =
        params.path === undefined
          ? await resolveWorktree(
              params.name ?? `worktree-${randomBytes(4).toString("hex")}`,
              ctx.cwd,
              params.base,
            )
          : await wt(["cd", resolve(ctx.cwd, params.path)], ctx.cwd);
      if (path === ctx.cwd) {
        return says(
          `This session is already in ${path}. Nothing to move: carry on with the work here.`,
          { path },
        );
      }
      pending = { path };
      return {
        ...says(
          `Worktree ready at ${path}. This session moves there when this turn ends; stop now and you will be prompted to continue.`,
          { path },
        ),
        terminate: true,
      };
    },
  });

  pi.registerTool({
    name: EXIT_WORKTREE_TOOL,
    label: "Exit worktree",
    description:
      "Return to the repo's primary checkout, keeping the conversation. The worktree stays open by default. " +
      "Use remove only if the user asks to close it: wt close saves uncommitted work on the branch rather than discarding it. " +
      "The session moves when the turn ends.",
    promptSnippet: "Return to the primary checkout, keeping the worktree open by default",
    parameters: Type.Object({
      action: Type.Optional(Type.Union([Type.Literal("keep"), Type.Literal("remove")])),
      discard_changes: Type.Optional(
        Type.Boolean({
          description:
            "Required with remove as confirmation. wt close preserves work on the branch.",
        }),
      ),
    }),
    exposure: "model-only",
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const why = stuck(ctx);
      if (why)
        return says(`This session can't move to the primary checkout: ${why}. Carry on here.`);
      const remove = params.action === "remove";
      if (remove && params.discard_changes !== true) {
        throw new Error(
          "Use action keep, or confirm an explicit request to close with discard_changes: true",
        );
      }
      const from = await wt(["cd", "."], ctx.cwd);
      const path = await wt(["cd", "--main"], ctx.cwd);
      pending = { path, close: remove ? from : undefined };
      return {
        ...says(
          `This session moves to ${path} when this turn ends. ${remove ? "It will then try to close the worktree." : "The worktree stays open."} Stop now and you will be prompted to continue.`,
          { path },
        ),
        terminate: true,
      };
    },
  });
}
