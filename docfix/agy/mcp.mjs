import { createInterface } from "node:readline";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

// ../../packages/runtime/agy/src/mcp-core.ts
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
/** Wraps plain text as a successful MCP tool result. */
const textResult = (text) => ({ content: [{
	type: "text",
	text
}] });
/** Wraps plain text as an errored MCP tool result. */
const errorResult = (text) => ({
	content: [{
		type: "text",
		text
	}],
	isError: true
});
/** Creates a stateless dispatcher over the supplied MCP tool definitions. */
function createMcpHandler(options) {
	const byName = new Map(options.tools.map((tool) => [tool.name, tool]));
	async function handle(raw) {
		if (!isRecord(raw) || raw.jsonrpc !== "2.0" || typeof raw.method !== "string") return {
			jsonrpc: "2.0",
			id: isRecord(raw) && (typeof raw.id === "string" || typeof raw.id === "number") ? raw.id : null,
			error: {
				code: -32600,
				message: "Invalid JSON-RPC request"
			}
		};
		const hasId = Object.hasOwn(raw, "id");
		const id = typeof raw.id === "string" || typeof raw.id === "number" || raw.id === null ? raw.id : null;
		const method = raw.method;
		const params = isRecord(raw.params) ? raw.params : {};
		if (!hasId) return null;
		if (method === "initialize") return {
			jsonrpc: "2.0",
			id,
			result: {
				protocolVersion: (typeof params.protocolVersion === "string" ? params.protocolVersion : "") || "2025-03-26",
				capabilities: { tools: {} },
				serverInfo: options.info
			}
		};
		if (method === "ping") return {
			jsonrpc: "2.0",
			id,
			result: {}
		};
		if (method === "tools/list") return {
			jsonrpc: "2.0",
			id,
			result: { tools: options.tools.map((tool) => ({
				name: tool.name,
				description: tool.description,
				inputSchema: tool.inputSchema
			})) }
		};
		if (method === "tools/call") {
			const name = typeof params.name === "string" ? params.name : "";
			const tool = byName.get(name);
			if (!tool) return {
				jsonrpc: "2.0",
				id,
				error: {
					code: -32602,
					message: `Unknown tool: ${name}`
				}
			};
			const args = isRecord(params.arguments) ? params.arguments : {};
			try {
				return {
					jsonrpc: "2.0",
					id,
					result: await tool.execute(args)
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				return {
					jsonrpc: "2.0",
					id,
					result: errorResult(message)
				};
			}
		}
		return {
			jsonrpc: "2.0",
			id,
			error: {
				code: -32601,
				message: `Method not found: ${method}`
			}
		};
	}
	return {
		handle,
		/** Parses one line of JSON and returns a response line (or null for notifications / blanks). */
		async handleLine(line) {
			const trimmed = line.trim();
			if (!trimmed) return null;
			let parsed;
			try {
				parsed = JSON.parse(trimmed);
			} catch {
				return JSON.stringify({
					jsonrpc: "2.0",
					id: null,
					error: {
						code: -32700,
						message: "Parse error"
					}
				});
			}
			const response = await handle(parsed);
			return response === null ? null : JSON.stringify(response);
		}
	};
}

// ../../packages/runtime/agy/src/stdio.ts
/** Runs a newline-delimited JSON-RPC 2.0 MCP server on stdin/stdout. */
function serveMcpStdio(options) {
	const handler = createMcpHandler(options);
	const rl = createInterface({
		input: process.stdin,
		crlfDelay: 1e400
	});
	let chain = Promise.resolve();
	rl.on("line", (line) => {
		chain = chain.then(async () => {
			const reply = await handler.handleLine(line);
			if (reply !== null) process.stdout.write(`${reply}\n`);
		}).catch((error) => {
			const message = error instanceof Error ? error.message : String(error);
			process.stdout.write(`${JSON.stringify({
				jsonrpc: "2.0",
				id: null,
				error: {
					code: -32603,
					message
				}
			})}\n`);
		});
	});
}

// ../../packages/runtime/docfix/src/docfix.ts
const oneLine = (text) => text.replace(/\s+/g, " ").trim();
const TOOL_NAME = "docfix";
const KINDS = [
	"wrong",
	"missing",
	"stale"
];
/** The store folder suggestions live in, under the checkout's `.agents/store`. */
const STORE_DIR = "docfix";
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
const CLAIM_MAX = 300;
const EVIDENCE_MAX = 4e3;
const SLUG_MAX = 48;
/** Lowercase words joined by `-`, cut at a word boundary within `max`. */
function slugify(text, max = SLUG_MAX) {
	const full = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
	if (full.length <= max) return full || "doc";
	const cut = full.slice(0, max + 1);
	const boundary = cut.lastIndexOf("-");
	return (boundary > 0 ? cut.slice(0, boundary) : full.slice(0, max)) || "doc";
}
/** `<target>--<claim>`, the target's folders folded so the id is one file name. */
function suggestionId(target, claim, taken) {
	const base = `${slugify(target.replace(/\.md$/i, ""), 40)}--${slugify(claim)}`;
	if (!taken.has(base)) return base;
	for (let n = 2;; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}
const fileName = (id) => `${id}.md`;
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
const EVIDENCE_HEADING = "## Evidence";
function serialize(s) {
	const front = [
		"---",
		`id: ${s.id}`,
		`target: ${s.target}`,
		`kind: ${s.kind}`,
		`status: ${s.status}`,
		`created: ${s.created}`,
		`updated: ${s.updated}`,
		...s.dismissed ? [`dismissed: ${s.dismissed}`] : [],
		`sessions: ${s.sessions.join(", ")}`,
		"---"
	];
	const evidence = s.evidence.flatMap((e) => [
		"",
		`### ${e.at} · ${e.session}`,
		"",
		e.text.trim()
	]);
	return [
		...front,
		"",
		s.claim,
		"",
		EVIDENCE_HEADING,
		...evidence,
		""
	].join("\n");
}
const isKind = (value) => KINDS.includes(value);
/** The suggestion `text` holds, or null for anything this version didn't write. */
function parse(text) {
	const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/\r\n/g, "\n"));
	if (!match) return null;
	const fields = /* @__PURE__ */ new Map();
	for (const line of (match[1] ?? "").split("\n")) {
		const colon = line.indexOf(":");
		if (colon > 0) fields.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
	}
	const body = match[2] ?? "";
	const cut = body.indexOf(`\n${EVIDENCE_HEADING}`);
	const claim = oneLine(cut < 0 ? body : body.slice(0, cut));
	const id = fields.get("id") ?? "";
	const target = fields.get("target") ?? "";
	const kind = fields.get("kind") ?? "";
	const status = fields.get("status");
	if (!id || !target || !claim || !isKind(kind)) return null;
	if (status !== "open" && status !== "dismissed") return null;
	const evidence = [];
	if (cut >= 0) {
		const blocks = body.slice(cut + 11 + 1).split(/\n### /);
		for (const block of blocks.slice(1)) {
			const newline = block.indexOf("\n");
			const [at = "", session = ""] = (newline < 0 ? block : block.slice(0, newline)).split(" · ");
			evidence.push({
				at: at.trim(),
				session: session.trim(),
				text: block.slice(newline + 1).trim()
			});
		}
	}
	return {
		id,
		target,
		kind,
		claim,
		status,
		created: fields.get("created") ?? "",
		updated: fields.get("updated") ?? "",
		dismissed: fields.get("dismissed") ?? "",
		sessions: (fields.get("sessions") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
		evidence
	};
}
const seen = (s) => Math.max(1, s.sessions.length);
const describe = (s) => s.status === "dismissed" ? `- ${s.id} (dismissed ${s.dismissed.slice(0, 10)}): ${s.claim}` : `- ${s.id} (open, seen ${seen(s)}×): ${s.claim}`;
function plan(call) {
	const { input, existing } = call;
	if (input.action === "resolve") {
		const id = (input.id ?? "").trim();
		const found = existing.find((s) => s.id === id);
		if (!id) return {
			kind: "error",
			text: "resolve needs the id of the suggestion"
		};
		if (!found) return {
			kind: "error",
			text: `no suggestion with id ${id}`
		};
		return {
			kind: "remove",
			suggestion: found,
			text: `Resolved ${id}.`
		};
	}
	if (input.action !== "suggest") return {
		kind: "error",
		text: "action is \"suggest\" or \"resolve\""
	};
	const target = call.target ?? {
		ok: false,
		error: "file is empty"
	};
	if (!target.ok) return {
		kind: "error",
		text: target.error
	};
	const kind = (input.kind ?? "").trim();
	if (!isKind(kind)) return {
		kind: "error",
		text: `kind is one of ${KINDS.join(", ")}`
	};
	const claim = oneLine(input.claim ?? "");
	if (!claim) return {
		kind: "error",
		text: "claim is empty"
	};
	if (claim.length > CLAIM_MAX) return {
		kind: "error",
		text: `claim is ${claim.length} chars; keep it under ${CLAIM_MAX} and put the rest in evidence`
	};
	const evidenceText = (input.evidence ?? "").trim().slice(0, EVIDENCE_MAX);
	if (!evidenceText) return {
		kind: "error",
		text: "evidence is empty: cite the doc's line and what contradicts it"
	};
	const evidence = {
		at: call.now,
		session: call.session,
		text: evidenceText
	};
	const sameAs = (input.same_as ?? "").trim();
	const siblings = existing.filter((s) => s.target === target.target);
	if (sameAs && sameAs !== "none") {
		const repeat = existing.find((s) => s.id === sameAs);
		if (!repeat) return {
			kind: "error",
			text: `no suggestion with id ${sameAs}`
		};
		if (repeat.status === "dismissed") return {
			kind: "answer",
			text: `${repeat.id} was dismissed on ${repeat.dismissed.slice(0, 10)}; not filed again. Carry on with your task.`
		};
		const isNewSession = !repeat.sessions.includes(call.session);
		const isNewEvidence = !repeat.evidence.some((e) => e.text === evidenceText);
		const bumped = {
			...repeat,
			updated: call.now,
			sessions: isNewSession ? [...repeat.sessions, call.session] : repeat.sessions,
			evidence: isNewEvidence ? [...repeat.evidence, evidence] : repeat.evidence
		};
		return {
			kind: "write",
			suggestion: bumped,
			isNew: false,
			text: `Added to ${repeat.id}: seen ${seen(bumped)}×, /docfix to review. Carry on with your task.`
		};
	}
	if (!sameAs && siblings.length > 0) return {
		kind: "answer",
		text: [
			`Not filed yet: ${target.target} already has these suggestions:`,
			...siblings.map(describe),
			`Call again with same_as: "<id>" if one says the same thing, or same_as: "none" if yours is different.`
		].join("\n")
	};
	const suggestion = {
		id: suggestionId(target.target, claim, new Set(existing.map((s) => s.id))),
		target: target.target,
		kind,
		claim,
		status: "open",
		created: call.now,
		updated: call.now,
		dismissed: "",
		sessions: [call.session],
		evidence: [evidence]
	};
	return {
		kind: "write",
		suggestion,
		isNew: true,
		text: `Filed ${suggestion.id}: seen 1×, /docfix to review. Carry on with your task.`
	};
}

// ../../packages/runtime/docfix/src/store.ts
/**
* Where a checkout's suggestions live and the file IO on them, over a `Host`:
* `<repo>/.agents/store/docfix/`, shared by every worktree of the repo when the notes plugin links
* the store, so a gap one worktree hit is in the next one's queue too.
*
* A write or a removal lands only while the file stands where this session read it. The version
* is looked at first and the file is read at it (a miss is a change), and the write is then
* handed the same version. On Node those are two steps, so a writer between the check and the
* write is not caught: accepted, the window being the time of one write. The engine checks at
* the write itself.
*/
const newVersions = () => /* @__PURE__ */ new Map();
const GIT_TIMEOUT_MS = 1e4;
/** The words for a write or removal that was refused because the file changed meanwhile. */
const CHANGED = (s) => `${fileName(s.id)} was changed by another session since it was read; nothing was written, so look again`;
/** An id that is one plain file name's stem: no folder, no `..`. */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const isSafeId = (id) => SAFE_ID.test(id) && !id.includes("..");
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
/**
* The suggestions folder under the checkout's store, or a sentence for why there is none. It is
* under the root git names for the session's own folder, never anything the tool was handed;
* `make` creates the folder when it is missing.
*/
async function placeStore(host, cwd, make = true) {
	const root = await repoRoot(host, cwd);
	if (!root) return "not inside a git repository, so there are no repo docs to file against";
	const store = `${root}/.agents/store`;
	const dir = `${store}/${STORE_DIR}`;
	if (make && !await exists(host, dir)) {
		if ((await host.run([
			"mkdir",
			"-p",
			"--",
			dir
		]).catch(() => void 0))?.exitCode !== 0) return `cannot create ${dir}`;
	}
	const at = await host.stat(dir).catch(() => null);
	if (at === void 0 && !make) return {
		root,
		dir
	};
	const base = (await host.stat(store).catch(() => void 0))?.realPath;
	if (!at || !base || at.realPath !== `${base}/${"docfix"}`) return `${dir} is not a plain folder inside the store, so nothing is filed there`;
	return {
		root,
		dir
	};
}
/**
* Every suggestion in the folder, remembering what each file stood at. A file that changes
* between the look and the read is a miss, not a lost update, and is left out; so is a suggestion
* whose id is no plain file name, which a save could not address.
*/
async function loadAll(host, versions, dir) {
	const entries = await host.list(dir).catch(() => []);
	return (await Promise.all(entries.filter((entry) => entry.kind === "file" && entry.name.endsWith(".md")).map(async (entry) => {
		const path = `${dir}/${entry.name}`;
		const at = await host.stat(path, { version: true }).catch(() => void 0);
		if (at?.version === void 0) return null;
		const text = await host.read(path, { version: at.version }).catch(() => void 0);
		if (text === void 0) {
			versions.delete(path);
			return null;
		}
		versions.set(path, at.version);
		const s = parse(text);
		return s && isSafeId(s.id) ? s : null;
	}))).filter((s) => s !== null);
}
function pathOf(dir, s) {
	if (!isSafeId(s.id)) throw new Error(`${JSON.stringify(s.id)} is no suggestion id`);
	return `${dir}/${fileName(s.id)}`;
}
/** False when another session changed the file since it was read: nothing is written then. */
async function saveSuggestion(host, versions, dir, s) {
	const path = pathOf(dir, s);
	if (!await host.write(path, serialize(s), { version: versions.get(path) ?? "0" })) return false;
	const now = await host.stat(path, { version: true }).catch(() => void 0);
	if (now?.version !== void 0) versions.set(path, now.version);
	else versions.delete(path);
	return true;
}
/** False when another session changed the file since it was read: it is left as it is then. */
async function removeSuggestion(host, versions, dir, s) {
	const path = pathOf(dir, s);
	const done = await host.remove(path, { version: versions.get(path) ?? "0" });
	if (done) versions.delete(path);
	return done;
}
/**
* A sentence when `target` (repo-relative, already free of `..`) does not stay inside the
* checkout: where it lands, every link followed, or where its nearest folder does for a file that
* is not there yet, must be the repository's own real path or under it. `write` and `read` follow
* links, so the names are not enough. A host that cannot say where a path lands refuses.
*/
async function confineTarget(host, root, target) {
	const leaves = `${target} leaves the repo`;
	const base = (await host.stat(root).catch(() => void 0))?.realPath;
	if (!base) return leaves;
	const parts = target.split("/");
	while (parts.length > 0) {
		const at = await host.stat(`${root}/${parts.join("/")}`).catch(() => null);
		if (at === null) return leaves;
		if (at) {
			const real = at.realPath;
			return real !== void 0 && (real === base || real.startsWith(`${base}/`)) ? void 0 : leaves;
		}
		parts.pop();
	}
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

// src/lib/tool.ts
/**
* Files, changes or removes a suggestion for one call. `file` is the model's: it is made
* repo-relative (`normalizeTarget` turns away `..` and an absolute path outside the repo), kept
* inside the checkout once links are followed (`confineTarget`) and must be a file git tracks.
* The store's place comes from the session's folder, not from the call. A half refreshes its
* queue when the answer is `ok`.
*/
async function runTool(host, versions, call) {
	const fail = (text) => ({
		ok: false,
		text
	});
	const where = await placeStore(host, call.cwd);
	if (typeof where === "string") return fail(where);
	let target = call.input.file ? normalizeTarget(call.input.file, where.root) : void 0;
	if (target?.ok) {
		const leaves = await confineTarget(host, where.root, target.target);
		if (leaves) target = {
			ok: false,
			error: leaves
		};
	}
	if (target?.ok && !await isTracked(host, where.root, target.target)) target = {
		ok: false,
		error: `${target.target} is not a file git tracks in this repo`
	};
	const outcome = plan({
		input: call.input,
		existing: await loadAll(host, versions, where.dir),
		target,
		now: call.now,
		session: call.session
	});
	if (outcome.kind === "error") return fail(outcome.text);
	if (outcome.kind === "write" && !await saveSuggestion(host, versions, where.dir, outcome.suggestion)) return fail(CHANGED(outcome.suggestion));
	if (outcome.kind === "remove" && !await removeSuggestion(host, versions, where.dir, outcome.suggestion)) return fail(CHANGED(outcome.suggestion));
	return {
		ok: true,
		text: outcome.text
	};
}

// src/agy/mcp.ts
/**
* Stdio MCP server exposing `docfix` to Antigravity.
*/
const host = nodeHost();
const versions = newVersions();
serveMcpStdio({
	info: {
		name: "docfix",
		version: "0.0.6"
	},
	tools: [{
		name: TOOL_NAME,
		description: TOOL_DESCRIPTION,
		inputSchema: INPUT_SCHEMA,
		async execute(args) {
			const cwd = process.cwd();
			const sessionId = process.env.ANTIGRAVITY_CONVERSATION_ID || "unknown";
			const answer = await runTool(host, versions, {
				cwd,
				now: (/* @__PURE__ */ new Date()).toISOString(),
				session: `antigravity:${sessionId}`,
				input: args
			});
			return answer.ok ? textResult(answer.text) : errorResult(answer.text);
		}
	}]
});

export {  };