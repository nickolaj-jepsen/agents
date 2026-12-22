import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, join } from "node:path";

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
* Pure helpers for building Antigravity's OSC 7577 resume argv.
*/
const AGY_TOKEN_ENV = "AGY_OSC7577_TOKEN";
const AGY_ARGV_ENV = "AGY_PROGRAM_RESUME_ARGV";
/** Flags that choose a session and must be stripped before adding `--resume <id>`. */
const SESSION_VALUE_FLAGS = /* @__PURE__ */ new Set([
	"-r",
	"--resume",
	"--conversation"
]);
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
* Builds the resume argv for an Antigravity conversation: keeps the program and non-session
* flags, drops any existing `--resume`/`-r`/`--conversation` pair, and appends `--resume <id>`.
*/
function buildAgyResumeArgv(baseArgv, conversationId) {
	const [program, ...rest] = baseArgv.length > 0 ? baseArgv : ["agy"];
	const kept = [];
	for (let i = 0; i < rest.length; i++) {
		const word = rest[i];
		if (SESSION_VALUE_FLAGS.has(word)) {
			const next = rest[i + 1];
			if (next !== void 0 && !next.startsWith("-")) i += 1;
			continue;
		}
		if (word.startsWith("--resume=") || word.startsWith("--conversation=")) continue;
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
const isBareName = (s) => s !== "" && !/[/\\]/.test(s) && !/^[A-Za-z]:/.test(s) && s[0] !== "-";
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
function findAgyAncestor() {
	if (process.platform === "linux") {
		let pid = process.ppid;
		for (let depth = 0; depth < 16 && pid > 1; depth++) try {
			const argv = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean);
			const exe = argv[0] ? basename(argv[0]) : "";
			if (exe === "agy" || exe === "antigravity") return {
				pid,
				argv
			};
			const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
			const after = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
			const ppid = Number.parseInt(after[1] ?? "0", 10);
			if (!Number.isFinite(ppid) || ppid <= 1 || ppid === pid) break;
			pid = ppid;
		} catch {
			break;
		}
	}
	return {
		pid: process.ppid || process.pid,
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
async function main() {
	const input = await readHookStdin();
	if (!input) return writeHookStdout({});
	const event = input.hookEventName ?? "";
	if (event !== "SessionStart" && !(event === "PreInvocation" && input.invocationNum === 0)) return writeHookStdout({});
	if (process.env.TMUX || process.env.STY) return writeHookStdout({});
	const token = process.env["OSC7577_TOKEN"] || process.env["AGY_OSC7577_TOKEN"] || "";
	const conversationId = input.conversationId ?? "";
	if (!token || !conversationId) return writeHookStdout({});
	const artifactDir = input.artifactDirectoryPath;
	if (readScratchJson(artifactDir, STATE_FILE)?.conversationId === conversationId) return writeHookStdout({});
	const ancestor = findAgyAncestor();
	const baseArgv = parseStatedArgv(process.env["AGY_PROGRAM_RESUME_ARGV"]) ?? ancestor.argv;
	const argv = buildAgyResumeArgv(baseArgv, conversationId);
	const cwd = hookCwd(input) || void 0;
	const command = cwd ? {
		argv,
		cwd
	} : { argv };
	if (unreportable(command)) return writeHookStdout({});
	if (writeTty(await sequence({
		pid: ancestor.pid,
		time: Math.floor(Date.now() / 1e3)
	}, command, token))) writeScratchJson(artifactDir, STATE_FILE, { conversationId });
	return writeHookStdout({});
}
runHook(main);

export {  };