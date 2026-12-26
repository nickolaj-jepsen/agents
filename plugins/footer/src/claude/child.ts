/**
 * A held child over Claude Code's `$.process` calls, in the shape `createChecksWatch` holds: its
 * stdout pieces go to `data` listeners, a child that could not start or a read that failed to
 * `error`, its exit to `close`, and `kill` closes it — also when it is still being opened. Only
 * stdout is read; the engine keeps stderr apart.
 */
import type { Child, EngineInterface } from "claude-code";
import type { Held } from "../lib/checks-watch.ts";

/** The child closes asked for and not yet done: the next child opens after them. */
let closing: Promise<void> = Promise.resolve();

/**
 * Starts one held `$.process` child and serialises each close ahead of subsequent opens, so a new
 * `gh pr checks --watch` child never starts before the old one finishes closing.
 */
export function engineChild($: EngineInterface, argv: readonly string[], cwd: string): Held {
  const data: ((chunk: unknown) => void)[] = [];
  const errors: ((error: Error) => void)[] = [];
  const closes: (() => void)[] = [];
  let killed = false;
  let token: Child | undefined;
  const fail = (error: unknown) => {
    // A read the close cut short is the watch moving on, not `gh` refusing.
    if (!killed)
      errors.forEach((fn) => fn(error instanceof Error ? error : new Error(String(error))));
  };
  const pump = async (held: Child) => {
    for (;;) {
      const piece = await $.process.read({ token: held });
      if (killed) return;
      if ("exit" in piece) return closes.forEach((fn) => fn());
      if (piece.stream === "stdout" && "text" in piece) data.forEach((fn) => fn(piece.text));
    }
  };
  // Settled once the child is open, or could not be: what a close waits for.
  const opened = (async () => {
    // The child the watch closed for this one is closed first.
    await closing;
    if (killed) return;
    try {
      token = (await $.process.open({ argv: [...argv], cwd })).token;
    } catch (error) {
      fail(error);
    }
  })();
  void opened.then(() => (token && !killed ? pump(token).catch(fail) : undefined));
  return {
    stdout: { on: (_event, listener) => void data.push(listener) },
    stderr: { resume: () => undefined },
    on: ((event: "error" | "close", listener: never) => {
      if (event === "error") errors.push(listener);
      else closes.push(listener);
    }) as Held["on"],
    kill: () => {
      killed = true;
      // The close waits for a child still being opened, and the next child's open waits for it.
      closing = Promise.all([
        closing,
        opened.then(() => (token ? $.process.close({ token }).catch(() => undefined) : undefined)),
      ]).then(() => undefined);
    },
  };
}
