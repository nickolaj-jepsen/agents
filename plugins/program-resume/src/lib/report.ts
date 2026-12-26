/**
 * A report of the Program Resume Protocol (OSC 7577): the bytes that tell a terminal which command
 * brings a program back, or that it should no longer be brought back.
 *
 * `ESC ] 7577 ; pid=…:time=…:argv=…[:cwd=…]:mac=… ESC \`. The mac is the SHA-256 of everything
 * before `:mac=`, a colon and the token the terminal put in `OSC7577_TOKEN`, so the token itself is
 * never written. https://www.superlogical.com/rex/docs/build/program-resume
 */

/** The variable a terminal that resumes programs sets for the first process on its pty. */
export const TOKEN_ENV = "OSC7577_TOKEN";

/** What every terminal accepts: a longer report, or one with more arguments, may be ignored. */
const MAX_BYTES = 2048;
const MAX_ARGV = 64;
/** What a sequence holds beside its body: `ESC ] 7577 ;`, `:mac=` and its 64 characters, `ESC \`. */
const FRAME = 7 + 5 + 64 + 2;

/** The command that brings the program back, and the directory to run it in. */
export type Command = { argv: readonly string[]; cwd?: string };

/** Whose record it is, and when the report was made (seconds since the epoch). */
export type Owner = { pid: number; time: number };

// C0, DEL and C1: a terminal rejects a report whose decoded text holds one.
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
// A surrogate with no partner is not UTF-8: the encoder would write U+FFFD in its place.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Standard base64 of the text's UTF-8 bytes, padded. */
export function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += BASE64[a >> 2];
    out += BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : BASE64[c & 63];
  }
  return out;
}

const isText = (s: string) => !CONTROL.test(s) && !LONE_SURROGATE.test(s);

/** A command name the terminal looks up on `PATH`: no path separator, no drive, no leading dash. */
const isBareName = (s: string) =>
  s !== "" && s !== "." && s !== ".." && !/[/\\]/.test(s) && !/^[A-Za-z]:/.test(s) && s[0] !== "-";

/**
 * Why the protocol cannot carry this command, if it cannot: a program then says nothing, or
 * clears, so an earlier command is not resumed in its place.
 */
export function unreportable(command: Command): string | undefined {
  const [program] = command.argv;
  if (program === undefined) return "there is no command";
  if (!isBareName(program) && !program.startsWith("/"))
    return `\`${program}\` is neither a command name nor an absolute path`;
  if (command.argv.length > MAX_ARGV) return `the command has more than ${MAX_ARGV} arguments`;
  if (!command.argv.every(isText))
    return "an argument holds a control character or text that is not valid Unicode";
  if (command.cwd !== undefined && (!command.cwd.startsWith("/") || !isText(command.cwd)))
    return `\`${command.cwd}\` is not an absolute path the report can carry`;
  // With the widest pid and time a system gives: the length does not depend on who reports.
  if (body({ pid: 4_294_967_295, time: 9_999_999_999 }, command).length + FRAME > MAX_BYTES)
    return "the command is longer than every terminal has to accept";
  return undefined;
}

/** Everything of a report before its mac: what the terminal hashes with the token. */
export function body(owner: Owner, what: Command | "clear"): string {
  const head = `pid=${owner.pid}:time=${owner.time}`;
  if (what === "clear") return `${head}:clear=1`;
  const cwd = what.cwd === undefined ? "" : `:cwd=${base64(what.cwd)}`;
  return `${head}:argv=${what.argv.map(base64).join(",")}${cwd}`;
}

/** The mac of a body: SHA-256 of the body, a colon and the token, as 64 hex characters. */
export async function mac(reportBody: string, token: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${reportBody}:${token}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The whole sequence for the terminal. Its body is ASCII: a character is a byte. */
export async function sequence(
  owner: Owner,
  what: Command | "clear",
  token: string,
): Promise<string> {
  const reportBody = body(owner, what);
  return `\x1b]7577;${reportBody}:mac=${await mac(reportBody, token)}\x1b\\`;
}
