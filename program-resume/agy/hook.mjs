import { execFileSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// ../../packages/runtime/agy/src/mcp-core.ts
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// ../../packages/runtime/agy/src/hooks-core.ts
/** Parses hook stdin JSON into a typed HookInput, or null when malformed. */
function parseHookInput(raw) {
	if (!raw.trim()) return null;
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!isRecord(parsed)) return null;
	const toolCall = isRecord(parsed.toolCall) ? {
		...typeof parsed.toolCall.id === "string" ? { id: parsed.toolCall.id } : {},
		...typeof parsed.toolCall.name === "string" ? { name: parsed.toolCall.name } : {},
		...isRecord(parsed.toolCall.args) ? { args: parsed.toolCall.args } : {}
	} : void 0;
	return {
		...typeof parsed.conversationId === "string" ? { conversationId: parsed.conversationId } : {},
		...Array.isArray(parsed.workspacePaths) ? { workspacePaths: parsed.workspacePaths.filter((p) => typeof p === "string") } : {},
		...typeof parsed.transcriptPath === "string" ? { transcriptPath: parsed.transcriptPath } : {},
		...typeof parsed.artifactDirectoryPath === "string" ? { artifactDirectoryPath: parsed.artifactDirectoryPath } : {},
		...typeof parsed.modelName === "string" ? { modelName: parsed.modelName } : {},
		...typeof parsed.lastUserInput === "string" ? { lastUserInput: parsed.lastUserInput } : {},
		...typeof parsed.hookEventName === "string" ? { hookEventName: parsed.hookEventName } : {},
		...typeof parsed.cwd === "string" ? { cwd: parsed.cwd } : {},
		...toolCall ? { toolCall } : {},
		...typeof parsed.stepIdx === "number" ? { stepIdx: parsed.stepIdx } : {},
		...typeof parsed.error === "string" ? { error: parsed.error } : {},
		...typeof parsed.invocationNum === "number" ? { invocationNum: parsed.invocationNum } : {},
		...typeof parsed.initialNumSteps === "number" ? { initialNumSteps: parsed.initialNumSteps } : {},
		...typeof parsed.executionNum === "number" ? { executionNum: parsed.executionNum } : {},
		...typeof parsed.terminationReason === "string" ? { terminationReason: parsed.terminationReason } : {},
		...typeof parsed.fullyIdle === "boolean" ? { fullyIdle: parsed.fullyIdle } : {},
		...typeof parsed.continuationActive === "boolean" ? { continuationActive: parsed.continuationActive } : {}
	};
}
/** Resolves the agent's cwd from hook input, falling back to the first workspace path or `fallback`. */
function hookCwd(input, fallback = "") {
	return input.cwd || input.workspacePaths?.[0] || fallback;
}

// ../../packages/runtime/agy/src/stdio.ts
/**
* Node adapter for Antigravity MCP servers, lifecycle hooks, and `ConversationService` queries.
*/
/** Reads the whole hook stdin stream and parses it as a `HookInput`. */
async function readHookStdin() {
	const chunks = [];
	for await (const chunk of process.stdin) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
	return parseHookInput(Buffer.concat(chunks).toString("utf8"));
}
/** Writes a JSON response object for an Antigravity lifecycle hook. */
function writeHookStdout(output = {}) {
	process.stdout.write(`${JSON.stringify(output)}\n`);
}
/** Runs a hook entrypoint, emitting `{}` on any uncaught error so the host is never blocked. */
function runHook(fn) {
	fn().catch(() => writeHookStdout({}));
}
/** Reads a JSON file from a hook's artifact scratch directory, or null when missing/corrupt. */
function readScratchJson(artifactDir, fileName) {
	if (!artifactDir) return null;
	const path = join(artifactDir, "scratch", fileName);
	if (!existsSync(path)) return null;
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return null;
	}
}
/** Writes a JSON file into a hook's artifact scratch directory, ignoring write errors. */
function writeScratchJson(artifactDir, fileName, data) {
	if (!artifactDir) return;
	const path = join(artifactDir, "scratch", fileName);
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, JSON.stringify(data));
	} catch {}
}

// src/lib/agy.ts
/**
* Pure helpers for building Antigravity's OSC 7577 resume argv and parsing ancestor process info.
*/
const AGY_TOKEN_ENV = "AGY_OSC7577_TOKEN";
const AGY_ARGV_ENV = "AGY_PROGRAM_RESUME_ARGV";
/** Flags that run non-interactively: a resume cannot repeat them. */
const NON_INTERACTIVE_FLAGS = /* @__PURE__ */ new Set([
	"-p",
	"--print",
	"--prompt"
]);
/** Bare flags that choose a session and must be stripped. */
const SESSION_BARE_FLAGS = /* @__PURE__ */ new Set(["-c", "--continue"]);
/** Flags that choose a session with an optional/value argument and must be stripped. */
const SESSION_VALUE_FLAGS = /* @__PURE__ */ new Set([
	"-r",
	"--resume",
	"--conversation"
]);
/** Flags that carry an initial interactive prompt and must be stripped with their value. */
const PROMPT_VALUE_FLAGS = /* @__PURE__ */ new Set(["-i", "--prompt-interactive"]);
/** Parses `AGY_PROGRAM_RESUME_ARGV` as a non-empty JSON array of strings. */
function parseStatedArgv(raw) {
	if (!raw?.trim()) return null;
	try {
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed) || parsed.length === 0) return null;
		if (!parsed.every((item) => typeof item === "string")) return null;
		return parsed;
	} catch {
		return null;
	}
}
/**
* Splits Linux `/proc/<pid>/cmdline` into arguments, preserving empty-string arguments
* (dropping only the trailing NUL terminator).
*/
function parseProcCmdline(raw) {
	if (raw === "") return [];
	return (raw.endsWith("\0") ? raw.slice(0, -1) : raw).split("\0");
}
/** Extracts `ppid` from Linux `/proc/<pid>/stat`, returning `null` if malformed. */
function parseProcStatPpid(stat) {
	const closeParen = stat.lastIndexOf(")");
	if (closeParen === -1) return null;
	const raw = stat.slice(closeParen + 2).split(" ")[1];
	if (!raw || !/^\d+$/.test(raw)) return null;
	const ppid = Number.parseInt(raw, 10);
	return Number.isSafeInteger(ppid) ? ppid : null;
}
/**
* Parses one line of macOS `ps -o ppid=,args= -p <pid>`.
* When `args` contains whitespace (`hasArgs: true`), flags cannot be recovered reliably because
* `ps` joins arguments with spaces.
*/
function parseMacPsLine(raw) {
	const line = raw.trim();
	const match = /^(\d+)\s+(.*)$/.exec(line);
	if (!match) return null;
	const ppid = Number.parseInt(match[1], 10);
	if (!Number.isSafeInteger(ppid)) return null;
	const args = match[2].trim();
	if (!args) return null;
	const ws = args.search(/\s/);
	if (ws === -1) return {
		ppid,
		program: args,
		hasArgs: false
	};
	return {
		ppid,
		program: args.slice(0, ws),
		hasArgs: true
	};
}
/**
* Builds the resume argv for an Antigravity conversation: keeps the program and non-session
* flags, drops session/prompt flags (`-c`/`--continue`, `-r`/`--resume`/`--conversation`,
* `-i`/`--prompt-interactive`), stops flag parsing at `--`, and returns `null` for
* non-interactive launches (`-p`/`--print`/`--prompt`).
*/
function buildAgyResumeArgv(baseArgv, conversationId) {
	const [program, ...rest] = baseArgv.length > 0 ? baseArgv : ["agy"];
	const kept = [];
	for (let i = 0; i < rest.length; i++) {
		const word = rest[i];
		if (word === "--") {
			kept.push(...rest.slice(i));
			break;
		}
		const eq = word.startsWith("-") && word !== "-" ? word.indexOf("=") : -1;
		const name = eq > 0 ? word.slice(0, eq) : word;
		if (NON_INTERACTIVE_FLAGS.has(name)) return null;
		if (SESSION_BARE_FLAGS.has(name)) continue;
		if (SESSION_VALUE_FLAGS.has(name)) {
			if (eq < 0) {
				const next = rest[i + 1];
				if (next !== void 0 && !next.startsWith("-")) i += 1;
			}
			continue;
		}
		if (PROMPT_VALUE_FLAGS.has(name)) {
			if (eq < 0 && i + 1 < rest.length) i += 1;
			continue;
		}
		kept.push(word);
	}
	return [
		program,
		"--resume",
		conversationId,
		...kept
	];
}

// src/lib/report.ts
/**
* A report of the Program Resume Protocol (OSC 7577): the bytes that tell a terminal which command
* brings a program back, or that it should no longer be brought back.
*
* `ESC ] 7577 ; pid=…:time=…:argv=…[:cwd=…]:mac=… ESC \`. The mac is the SHA-256 of everything
* before `:mac=`, a colon and the token the terminal put in `OSC7577_TOKEN`, so the token itself is
* never written. https://www.superlogical.com/rex/docs/build/program-resume
*/
/** The variable a terminal that resumes programs sets for the first process on its pty. */
const TOKEN_ENV = "OSC7577_TOKEN";
/** What every terminal accepts: a longer report, or one with more arguments, may be ignored. */
const MAX_BYTES = 2048;
const MAX_ARGV = 64;
/** What a sequence holds beside its body: `ESC ] 7577 ;`, `:mac=` and its 64 characters, `ESC \`. */
const FRAME = 78;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Standard base64 of the text's UTF-8 bytes, padded. */
function base64(text) {
	const bytes = new TextEncoder().encode(text);
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		const a = bytes[i] ?? 0;
		const b = bytes[i + 1];
		const c = bytes[i + 2];
		out += BASE64[a >> 2];
		out += BASE64[(a & 3) << 4 | (b ?? 0) >> 4];
		out += b === void 0 ? "=" : BASE64[(b & 15) << 2 | (c ?? 0) >> 6];
		out += c === void 0 ? "=" : BASE64[c & 63];
	}
	return out;
}
const isText = (s) => !CONTROL.test(s) && !LONE_SURROGATE.test(s);
/** A command name the terminal looks up on `PATH`: no path separator, no drive, no leading dash. */
const isBareName = (s) => s !== "" && s !== "." && s !== ".." && !/[/\\]/.test(s) && !/^[A-Za-z]:/.test(s) && s[0] !== "-";
/**
* Why the protocol cannot carry this command, if it cannot: a program then says nothing, or
* clears, so an earlier command is not resumed in its place.
*/
function unreportable(command) {
	const [program] = command.argv;
	if (program === void 0) return "there is no command";
	if (!isBareName(program) && !program.startsWith("/")) return `\`${program}\` is neither a command name nor an absolute path`;
	if (command.argv.length > MAX_ARGV) return `the command has more than ${MAX_ARGV} arguments`;
	if (!command.argv.every(isText)) return "an argument holds a control character or text that is not valid Unicode";
	if (command.cwd !== void 0 && (!command.cwd.startsWith("/") || !isText(command.cwd))) return `\`${command.cwd}\` is not an absolute path the report can carry`;
	if (body({
		pid: 0xffffffff,
		time: 9999999999
	}, command).length + FRAME > MAX_BYTES) return "the command is longer than every terminal has to accept";
}
/** Everything of a report before its mac: what the terminal hashes with the token. */
function body(owner, what) {
	const head = `pid=${owner.pid}:time=${owner.time}`;
	if (what === "clear") return `${head}:clear=1`;
	const cwd = what.cwd === void 0 ? "" : `:cwd=${base64(what.cwd)}`;
	return `${head}:argv=${what.argv.map(base64).join(",")}${cwd}`;
}
/** The mac of a body: SHA-256 of the body, a colon and the token, as 64 hex characters. */
async function mac(reportBody, token) {
	const bytes = new TextEncoder().encode(`${reportBody}:${token}`);
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
	return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}
/** The whole sequence for the terminal. Its body is ASCII: a character is a byte. */
async function sequence(owner, what, token) {
	const reportBody = body(owner, what);
	return `\x1b]7577;${reportBody}:mac=${await mac(reportBody, token)}\x1b\\`;
}

// src/agy/hook.ts
/**
* Antigravity lifecycle hook for `program-resume`.
* Writes an OSC 7577 report to `/dev/tty` once per conversation when a resume token is present.
*/
const STATE_FILE = ".program-resume.json";
const MAX_ANCESTOR_DEPTH = 16;
const isAgyExe = (name) => name === "agy" || name === "antigravity";
function findAgyAncestor(overrides = {}) {
	const platform = overrides.platform ?? process.platform;
	const selfPid = overrides.pid ?? process.pid;
	const startPpid = overrides.ppid ?? process.ppid;
	const readFile = overrides.readFile ?? ((path) => readFileSync(path, "utf8"));
	const execPs = overrides.execPs ?? ((pid) => execFileSync("ps", [
		"-o",
		"ppid=,args=",
		"-p",
		String(pid)
	], {
		encoding: "utf8",
		timeout: 1e3
	}));
	if (platform === "linux") {
		let pid = startPpid;
		const seen = /* @__PURE__ */ new Set();
		for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && pid > 1 && !seen.has(pid); depth++) {
			seen.add(pid);
			try {
				const argv = parseProcCmdline(readFile(`/proc/${pid}/cmdline`));
				const exe = argv[0] ? basename(argv[0]) : "";
				if (isAgyExe(exe)) return {
					pid,
					argv
				};
				const ppid = parseProcStatPpid(readFile(`/proc/${pid}/stat`));
				if (ppid === null || ppid <= 1 || ppid === pid) break;
				pid = ppid;
			} catch {
				break;
			}
		}
	} else if (platform === "darwin") {
		let pid = startPpid;
		const seen = /* @__PURE__ */ new Set();
		for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && pid > 1 && !seen.has(pid); depth++) {
			seen.add(pid);
			try {
				const parsed = parseMacPsLine(execPs(pid));
				if (!parsed) break;
				if (isAgyExe(basename(parsed.program))) return {
					pid,
					argv: parsed.hasArgs ? null : [parsed.program]
				};
				if (parsed.ppid <= 1 || parsed.ppid === pid) break;
				pid = parsed.ppid;
			} catch {
				break;
			}
		}
	}
	return {
		pid: startPpid || selfPid,
		argv: ["agy"]
	};
}
function writeTty(bytes) {
	let fd;
	try {
		fd = openSync("/dev/tty", "w");
		writeSync(fd, bytes);
		return true;
	} catch {
		return false;
	} finally {
		if (fd !== void 0) try {
			closeSync(fd);
		} catch {}
	}
}
async function handleHook(input, overrides = {}) {
	if (!input) return false;
	const event = input.hookEventName ?? "";
	if (event !== "SessionStart" && !(event === "PreInvocation" && input.invocationNum === 0)) return false;
	const env = overrides.env ?? process.env;
	if (env.TMUX || env.STY) return false;
	const token = env["OSC7577_TOKEN"] || env["AGY_OSC7577_TOKEN"] || "";
	const conversationId = input.conversationId ?? "";
	if (!token || !conversationId) return false;
	const readState = overrides.readState ?? readScratchJson;
	const writeState = overrides.writeState ?? writeScratchJson;
	const artifactDir = input.artifactDirectoryPath;
	if (readState(artifactDir, STATE_FILE)?.conversationId === conversationId) return false;
	const ancestor = (overrides.findAncestor ?? (() => findAgyAncestor()))();
	const rawStated = env[AGY_ARGV_ENV];
	let baseArgv;
	if (rawStated) {
		baseArgv = parseStatedArgv(rawStated);
		if (!baseArgv) return false;
	} else baseArgv = ancestor.argv;
	if (!baseArgv) return false;
	const argv = buildAgyResumeArgv(baseArgv, conversationId);
	if (!argv) return false;
	const cwd = hookCwd(input) || void 0;
	const command = cwd ? {
		argv,
		cwd
	} : { argv };
	if (unreportable(command)) return false;
	const now = overrides.now ?? Date.now;
	const bytes = await sequence({
		pid: ancestor.pid,
		time: Math.floor(now() / 1e3)
	}, command, token);
	if (!(overrides.writeTty ?? writeTty)(bytes)) return false;
	writeState(artifactDir, STATE_FILE, { conversationId });
	return true;
}
async function main() {
	await handleHook(await readHookStdin());
	return writeHookStdout({});
}
function isEntrypoint() {
	const entry = process.argv[1];
	if (!entry) return false;
	try {
		return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
	} catch {
		return resolve(entry) === resolve(fileURLToPath(import.meta.url));
	}
}
if (isEntrypoint()) runHook(main);

export { findAgyAncestor, handleHook };