import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";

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
/** Builds a `systemMessage` step for `injectSteps`; `userMarkdown` shows inline to the user only. */
function systemMessageStep(text, userMarkdown) {
	return userMarkdown !== void 0 ? { systemMessage: {
		systemMessage: text,
		metadata: { user_markdown: userMarkdown }
	} } : { systemMessage: { systemMessage: text } };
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

// ../../packages/runtime/host/src/node.ts
/**
* The host on Node, for a pi half: its own processes and files. A version is the file's SHA-256
* up to `HASHED_MAX` bytes, so a rewrite of as many bytes within one tick of the clock is still a
* change; past that, its device, inode, size and nanosecond times.
*/
/**
* Most a program may print on each stream before it is stopped: the largest any pi caller allowed
* before the host (the footer's `git status --porcelain` of a big dirty tree), not what the engine keeps.
*/
const MAX_OUTPUT = 33554432;
/** The largest file whose version is its content's hash: as much as the engine reads at once. */
const HASHED_MAX = 4194304;
const isMissing = (error) => ["ENOENT", "ENOTDIR"].includes(error?.code);
const hashOf = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
/** What a file stands at now: `ABSENT` when there is none. Reads a file up to `HASHED_MAX` whole. */
async function versionAt(path) {
	const at = await stat(path, { bigint: true }).catch((error) => {
		if (isMissing(error)) return void 0;
		throw error;
	});
	if (!at) return "0";
	if (at.isFile() && at.size <= BigInt(4194304)) return hashOf(await readFile(path));
	return `meta:${at.dev}:${at.ino}:${at.size}:${at.mtimeNs}:${at.ctimeNs}`;
}
function runIn(env) {
	return (argv, o = {}) => new Promise((resolve) => {
		const [command, ...args] = argv;
		if (!command) return resolve(void 0);
		try {
			const child = execFile(command, args, {
				cwd: o.cwd,
				env,
				timeout: o.timeoutMs ?? 3e4,
				killSignal: "SIGKILL",
				encoding: "utf8",
				maxBuffer: MAX_OUTPUT
			}, (error, stdout, stderr) => {
				if (!error) return resolve({
					exitCode: 0,
					stdout,
					stderr
				});
				if (typeof error.code !== "number") return resolve(void 0);
				resolve({
					exitCode: error.code,
					stdout,
					stderr
				});
			});
			child.stdin?.on("error", () => void 0);
			child.stdin?.end(o.stdin ?? "");
		} catch {
			resolve(void 0);
		}
	});
}
async function readAt(path, o) {
	if (o?.version === void 0) return readFile(path, "utf8");
	const bytes = await readFile(path).catch((error) => {
		if (isMissing(error)) return void 0;
		throw error;
	});
	if (!bytes) return void 0;
	return (bytes.length <= 4194304 ? hashOf(bytes) : await versionAt(path)) === o.version ? bytes.toString("utf8") : void 0;
}
async function writeAt(path, text, o) {
	if (o?.version !== void 0 && o.version !== "0" && await versionAt(path) !== o.version) return false;
	await mkdir(dirname(path), { recursive: true });
	if (o?.version === "0") return writeFile(path, text, { flag: "wx" }).then(() => true, (error) => {
		if (error?.code === "EEXIST") return false;
		throw error;
	});
	await writeFile(path, text);
	return true;
}
async function removeAt(path, o) {
	if (o?.version !== void 0 && await versionAt(path) !== o.version) return false;
	await rm(path, { force: true });
	return true;
}
async function list(dir) {
	const entries = await readdir(dir, { withFileTypes: true });
	return Promise.all(entries.map(async (entry) => {
		if (entry.isDirectory()) return {
			name: entry.name,
			kind: "dir",
			size: 0,
			mtimeMs: 0
		};
		if (!entry.isFile()) return {
			name: entry.name,
			kind: "other",
			size: 0,
			mtimeMs: 0
		};
		const at = await lstat(join(dir, entry.name)).catch(() => void 0);
		return {
			name: entry.name,
			kind: "file",
			size: at?.size ?? 0,
			mtimeMs: at?.mtimeMs ?? 0
		};
	}));
}
async function statAt(path, o) {
	const at = await stat(path).catch((error) => {
		if (isMissing(error)) return void 0;
		throw error;
	});
	if (!at) return await lstat(path).catch(() => void 0) ? {
		kind: "other",
		size: 0
	} : void 0;
	const kind = at.isFile() ? "file" : at.isDirectory() ? "dir" : "other";
	const realPath = await realpath(path).catch(() => void 0);
	const version = kind === "file" && o?.version ? await versionAt(path).catch(() => void 0) : void 0;
	return {
		kind,
		size: at.size,
		...realPath ? { realPath } : {},
		...version ? { version } : {}
	};
}
/** The host over an environment: the session's own, or a test's. */
function nodeHost(env = process.env) {
	return {
		run: runIn(env),
		read: readAt,
		write: writeAt,
		remove: removeAt,
		list,
		stat: statAt,
		env: async (name) => env[name],
		platform: async () => process.platform === "darwin" ? "mac" : "linux"
	};
}

// ../../packages/runtime/docfix/src/docfix.ts
const TOOL_NAME = "docfix";
const KINDS = [
	"wrong",
	"missing",
	"stale"
];
const TOOL_DESCRIPTION = [
	"File a suggestion that a doc in this repo is wrong, instead of editing it.",
	"Call it whenever this session has shown you that a git-tracked doc (AGENTS.md, CLAUDE.md, docs/**, a README) doesn't match reality, for example:",
	"you followed a doc's command or steps and they failed or needed changing;",
	"code or output you read contradicts a line in a doc;",
	"you hit a trap or needed a fact that the doc covering that area should have told you;",
	"a doc describes something removed or renamed, or a plan that is done or abandoned.",
	"It needs proof you saw in this session: a file and line you read, or a command and its output. A hunch, a guess or a style preference is not proof: don't file those, and don't go looking for problems.",
	"File it and carry on with your task. If the doc covers code you're changing in this task, update it in the same change instead.",
	"action \"suggest\": file is the doc's repo path; kind is wrong, missing or stale; claim is one line saying what the doc should say or why it is wrong; evidence quotes the doc's line and what you saw that contradicts it (a code location, or a command and its output).",
	"When the file already has suggestions the call lists them and files nothing: call again with same_as set to the one that says the same thing, or same_as \"none\" for a different one.",
	"action \"resolve\" with id is only for the person's /docfix apply prompt, after the edit is made."
].join(" ");
/** The input schema as JSON Schema, for harnesses that take one. */
const INPUT_SCHEMA = {
	type: "object",
	properties: {
		action: {
			type: "string",
			enum: ["suggest", "resolve"]
		},
		file: {
			type: "string",
			description: "Repo-relative path of the doc (suggest)."
		},
		kind: {
			type: "string",
			enum: [...KINDS],
			description: "suggest"
		},
		claim: {
			type: "string",
			description: "One line: what the doc should say, or why it is wrong (suggest)."
		},
		evidence: {
			type: "string",
			description: "The doc's line and what you saw that contradicts it: a code location, or a command and its output (suggest)."
		},
		same_as: {
			type: "string",
			description: "Id of the listed suggestion this repeats, or \"none\" for a new one (suggest)."
		},
		id: {
			type: "string",
			description: "The suggestion to resolve (resolve)."
		}
	},
	required: ["action"]
};
function normalizeTarget(file, root) {
	if (/[\u0000-\u001f\u007f]/.test(file)) return {
		ok: false,
		error: "file has a control character in its name"
	};
	let path = file.trim().replace(/\\/g, "/");
	const top = root.replace(/\/+$/, "");
	if (path.startsWith(`${top}/`)) path = path.slice(top.length + 1);
	path = path.replace(/^\.\//, "");
	if (!path) return {
		ok: false,
		error: "file is empty"
	};
	if (path.endsWith("/")) return {
		ok: false,
		error: `${path} is a folder, not a file`
	};
	if (path.startsWith("/")) return {
		ok: false,
		error: `${file} is outside this repo`
	};
	if (path.split("/").includes("..")) return {
		ok: false,
		error: `${file} leaves the repo`
	};
	if (!/\.md$/i.test(path)) return {
		ok: false,
		error: `${path} is not a Markdown file`
	};
	return {
		ok: true,
		target: path
	};
}
/** Commands whose file arguments a shell call reads whole or in part. */
const READERS = /* @__PURE__ */ new Set([
	"cat",
	"head",
	"tail",
	"sed",
	"less",
	"more",
	"bat",
	"nl",
	"glow"
]);
/**
* The Markdown files a shell command reads with a plain reader, as written in it:
* `cd docs && sed -n 1,80p layout.md` gives `layout.md`.
*/
function readsInCommand(command) {
	const paths = [];
	for (const segment of command.split(/&&|\|\||[;|\n]/)) {
		const words = segment.trim().split(/\s+/).map((word) => word.replace(/^["']|["']$/g, ""));
		if (!READERS.has(words[0] ?? "")) continue;
		paths.push(...words.slice(1).filter((word) => !word.startsWith("-") && /\.md$/i.test(word)));
	}
	return [...new Set(paths)];
}
/**
* The repo-relative docs `paths` name, a relative one read against `cwd`; a path outside the
* repo or not Markdown is left out.
*/
function docTargets(paths, cwd, root) {
	const targets = paths.flatMap((path) => {
		const target = normalizeTarget(path.startsWith("/") ? path : `${cwd.replace(/\/+$/, "")}/${path}`, root);
		return target.ok ? [target.target] : [];
	});
	return [...new Set(targets)];
}
/**
* What the model reads the first time a session reads a doc: the tool, while the doc is in
* front of it. It files nothing by itself; the bar for proof stays the tool's.
*/
const readReminder = (targets) => `You read ${targets.join(", ")}. If this session shows ${targets.length > 1 ? "one of them" : "it"} is wrong, misses a trap you hit, or describes something gone, and that isn't part of your change, file it with the ${TOOL_NAME} tool, citing what you saw. Otherwise ignore this.`;

// src/lib/agy-state.ts
/**
* Pure state helpers for docfix's Antigravity hook: tracks which git-tracked Markdown docs were
* already reminded in a conversation and queues unseen paths for the next `PreInvocation`.
*/
const EMPTY_STATE = {
	seen: [],
	pending: []
};
/** Parses stored hook state defensively. */
function parseState(raw) {
	if (!raw) return EMPTY_STATE;
	try {
		const parsed = JSON.parse(raw);
		return {
			seen: Array.isArray(parsed.seen) ? parsed.seen.filter((p) => typeof p === "string") : [],
			pending: Array.isArray(parsed.pending) ? parsed.pending.filter((p) => typeof p === "string") : []
		};
	} catch {
		return EMPTY_STATE;
	}
}
/** Extracts candidate file paths from an Antigravity `PostToolUse` tool call. */
function extractDocPaths(toolName, args) {
	if (toolName === "read_file") {
		const path = typeof args.Path === "string" ? args.Path : "";
		return path ? [path] : [];
	}
	if (toolName === "run_command") {
		const cmd = typeof args.CommandLine === "string" ? args.CommandLine : "";
		return cmd ? readsInCommand(cmd) : [];
	}
	return [];
}
/** Queues newly read tracked paths not already in `seen` or `pending`. */
function queuePending(state, paths) {
	if (paths.length === 0) return state;
	const known = /* @__PURE__ */ new Set([...state.seen, ...state.pending]);
	const added = [];
	for (const path of paths) {
		if (!path || known.has(path)) continue;
		known.add(path);
		added.push(path);
	}
	if (added.length === 0) return state;
	return {
		seen: state.seen,
		pending: [...state.pending, ...added]
	};
}
/** Moves all pending paths into `seen` and returns the drained batch. */
function drainPending(state) {
	if (state.pending.length === 0) return {
		drained: [],
		next: state
	};
	const seen = [.../* @__PURE__ */ new Set([...state.seen, ...state.pending])];
	return {
		drained: [...state.pending],
		next: {
			seen,
			pending: []
		}
	};
}

// ../../packages/runtime/docfix/src/store.ts
const GIT_TIMEOUT_MS = 1e4;
/** The checkout's top level, or undefined outside git. */
async function repoRoot(host, cwd) {
	const top = await host.run([
		"git",
		"rev-parse",
		"--show-toplevel"
	], {
		cwd,
		timeoutMs: GIT_TIMEOUT_MS
	}).catch(() => void 0);
	return (top?.exitCode === 0 ? top.stdout.trim() : "") || void 0;
}
/**
* Whether git tracks `target` (repo-relative) in the checkout at `root`. Git takes the name
* literally, never as a pathspec, so a glob or `:(top)` names no file; a folder is no tracked file
* either, as `normalizeTarget` already turns away a trailing `/`.
*/
async function isTracked(host, root, target) {
	return (await host.run([
		"git",
		"--literal-pathspecs",
		"ls-files",
		"--error-unmatch",
		"--",
		target
	], {
		cwd: root,
		timeoutMs: GIT_TIMEOUT_MS
	}).catch(() => void 0))?.exitCode === 0;
}
const exists = async (host, path) => await host.stat(path).catch(() => void 0) !== void 0;
/** Whether the checkout has a store (`.agents/store`): a repository that never kept one is left quiet. */
const hasStore = (host, root) => exists(host, `${root}/.agents/store`);

// src/lib/tool.ts
/**
* The reminder for docs this session has not read yet, or undefined; only in a checkout with a
* store (`.agents/store`), so a repository that never kept one is left quiet, and only for what
* git tracks. `reminded` holds what was said, so each doc is named once per session; never throws.
*/
async function reminderFor(host, reminded, read) {
	try {
		if (read.paths.length === 0) return void 0;
		const root = await repoRoot(host, read.cwd);
		if (!root || !await hasStore(host, root)) return void 0;
		const key = (target) => `${read.session}\0${target}`;
		const fresh = docTargets(read.paths, read.cwd, root).filter((t) => !reminded.has(key(t)));
		const tracked = [];
		for (const target of fresh) if (await isTracked(host, root, target)) tracked.push(target);
		for (const target of tracked) reminded.add(key(target));
		return tracked.length > 0 ? readReminder(tracked) : void 0;
	} catch {
		return;
	}
}

// src/agy/hook.ts
/**
* Antigravity lifecycle hook for `docfix`.
* `PostToolUse` queues unread doc paths from `read_file` / `run_command`;
* `PreInvocation` drains them and injects the one-time docfix reminder.
*/
const STATE_FILE = ".docfix-state.json";
const readState = (artifactDir) => {
	const raw = readScratchJson(artifactDir, STATE_FILE);
	return parseState(raw ? JSON.stringify(raw) : void 0);
};
async function main() {
	const input = await readHookStdin();
	if (!input) return writeHookStdout({});
	const artifactDir = input.artifactDirectoryPath;
	if (!artifactDir) return writeHookStdout({});
	const event = input.hookEventName ?? "";
	if (event === "PostToolUse" && !input.error) {
		const toolName = input.toolCall?.name ?? "";
		const paths = extractDocPaths(toolName, input.toolCall?.args ?? {});
		if (paths.length === 0) return writeHookStdout({});
		writeScratchJson(artifactDir, STATE_FILE, queuePending(readState(artifactDir), paths));
		return writeHookStdout({});
	}
	if (event === "PreInvocation") {
		const current = readState(artifactDir);
		if (current.pending.length === 0) return writeHookStdout({});
		const { drained, next } = drainPending(current);
		writeScratchJson(artifactDir, STATE_FILE, next);
		const cwd = hookCwd(input);
		if (!cwd) return writeHookStdout({});
		const reminded = /* @__PURE__ */ new Set();
		const reminder = await reminderFor(nodeHost(), reminded, {
			cwd,
			session: input.conversationId ?? "agy",
			paths: drained
		});
		if (!reminder) return writeHookStdout({});
		return writeHookStdout({ injectSteps: [systemMessageStep(reminder)] });
	}
	return writeHookStdout({});
}
runHook(main);

export {  };