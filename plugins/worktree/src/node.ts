import { execFile } from "node:child_process";
import { type Run, WT_TIMEOUT } from "./lib/wt.ts";

/** `wt` and git as the shared helper runs them: a program that can't run answers exit -1 with why. */
export const run: Run = (argv, init) =>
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
