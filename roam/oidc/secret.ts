// A client secret as the file refers to it: `"$NAME"`, a variable of the server's environment, or
// `"!command"`, whose output it is. Read for each sign-in, so a rotated one is picked up.
import { homedir } from "node:os";
import { runProgram } from "@earendil-works/pi-roam/v1/server/shell-env";

export async function readSecret(reference: string): Promise<string> {
  if (!reference.startsWith("!")) {
    const value = process.env[reference.slice(1)];
    if (!value) throw new Error("oidc: the client secret's variable is not set");
    return value;
  }
  const { code, stdout } = await runProgram("/bin/sh", ["-c", reference.slice(1)], {
    env: process.env,
    cwd: homedir(),
    timeoutMs: 10_000,
    maxBytes: 64 * 1024,
    signal: AbortSignal.timeout(15_000),
    // None of these says the command or what it printed.
    texts: {
      start: "oidc: the client secret's command could not start",
      long: "oidc: the client secret's command took too long",
      much: "oidc: the client secret's command printed too much",
      stopped: "oidc: the client secret's command was stopped",
    },
  });
  const value = stdout.toString("utf8").trim();
  if (code !== 0 || value === "") throw new Error("oidc: the client secret's command gave none");
  return value;
}
