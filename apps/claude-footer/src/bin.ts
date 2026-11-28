/**
 * Claude Code's native status line, as a command: the JSON Claude writes on stdin, and the one row
 * this prints back. Informational only — it draws no control, starts no band and registers nothing
 * with the session; what it says can be read and nothing else.
 *
 * A status line is redrawn on the session's own schedule, so nothing here may fail loudly or wait
 * long: input that is not a JSON object draws nothing, a repository git cannot answer for in time
 * is a checkout with no branch, and an unexpected error leaves an empty line rather than a message
 * in the person's prompt.
 */
import { homedir } from "node:os";
import { readGitState } from "./git.ts";
import { parseInput } from "./lib/input.ts";
import { DEFAULT_COLUMNS, INDENT, renderLine } from "./lib/render.ts";

const readStdin = async (): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
};

/** The terminal's width, as Claude tells it; a plain 100 where it says nothing usable. */
const columns = (): number => {
  const value = Number(process.env.COLUMNS);
  return Number.isFinite(value) && value > INDENT ? value : DEFAULT_COLUMNS;
};

const main = async () => {
  const input = parseInput(await readStdin());
  // Not a status line's input at all: there is nothing to say and nothing to report.
  if (!input) return;
  // A JSON object that named neither a model nor a directory is not this host's document: a row
  // saying "no model" would be noise where the session has a footer of its own.
  if (!input.model && !input.cwd) return;
  const cwd = input.cwd ?? process.cwd();
  const line = renderLine(input, readGitState(cwd), {
    home: process.env.HOME ?? homedir(),
    columns: columns(),
  });
  process.stdout.write(`${line}\n`);
};

main().catch(() => {
  // Claude reads stdout for the row: an error goes nowhere, and the session keeps its prompt.
  process.exitCode = 0;
});
