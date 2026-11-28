/**
 * Claude Code's native status line, as a command: the JSON Claude writes on stdin, and the one row
 * this prints back. Informational only — it draws no control, starts no band and registers nothing
 * with the session; what it says can be read and nothing else.
 *
 * A machine may add three words of its own through the file `$CLAUDE_FOOTER_CONFIG` names
 * (`./lib/config.ts`): the profile a session is on, fast mode, and a plan's rate-limit windows. That
 * file is read on every refresh; a field that does not parse costs the word it configures and never
 * the row, and `claude-footer --check-config` says what was understood.
 *
 * A status line is redrawn on the session's own schedule, so nothing here may fail loudly or wait
 * long: input that is not a JSON object draws nothing, a repository git cannot answer for in time is
 * a checkout with no branch, and an unexpected error leaves an empty line rather than a message in
 * the person's prompt.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { readGitState } from "./git.ts";
import type { ConfigProblem } from "./lib/config.ts";
import { readConfig } from "./lib/config.ts";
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

/** The configuration file's text, and the one problem reading it can have. */
const configText = (): { text: string | undefined; problem: ConfigProblem | undefined } => {
  const file = process.env.CLAUDE_FOOTER_CONFIG;
  if (file === undefined || file === "") return { text: undefined, problem: undefined };
  try {
    return { text: readFileSync(file, "utf8"), problem: undefined };
  } catch {
    return { text: undefined, problem: { where: "", problem: `cannot read ${file}` } };
  }
};

/** `--check-config`: what the command makes of the machine's words, and what it refused. */
const checkConfig = (): number => {
  const { text, problem } = configText();
  const { config, problems } = readConfig(text);
  const all = problem ? [problem, ...problems] : problems;
  process.stdout.write(`${JSON.stringify({ config, problems: all }, null, 2)}\n`);
  return all.length > 0 ? 1 : 0;
};

const main = async () => {
  if (process.argv.includes("--check-config")) {
    process.exitCode = checkConfig();
    return;
  }

  const input = parseInput(await readStdin());
  // Not a status line's input at all: there is nothing to say and nothing to report.
  if (!input) return;
  // A JSON object that named neither a model nor a directory is not this host's document: a row
  // saying "no model" would be noise where the session has a footer of its own.
  if (!input.model && !input.cwd) return;

  const cwd = input.cwd ?? process.cwd();
  const line = renderLine(input, readGitState(cwd), {
    home: process.env.HOME ?? homedir(),
    config: readConfig(configText().text).config,
    columns: columns(),
  });
  process.stdout.write(`${line}\n`);
};

main().catch(() => {
  // Claude reads stdout for the row: an error goes nowhere, and the session keeps its prompt.
  process.exitCode = 0;
});
