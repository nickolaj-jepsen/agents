import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path, { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { connect, createServer } from "node:net";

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

// src/lib/agy-inbox.ts
const joinPath = (...parts) => parts.join("/").replace(/\/+/g, "/");
/** Default inbox path inside the conversation's artifact scratch dir, or runtime fallback. */
function inboxPaths(opts) {
	const paths = [];
	if (opts.artifactDirectoryPath) paths.push(joinPath(opts.artifactDirectoryPath, "scratch", ".claude-peers-inbox.jsonl"));
	else if (opts.appDataDir && opts.conversationId) paths.push(joinPath(opts.appDataDir, "brain", opts.conversationId, "scratch", ".claude-peers-inbox.jsonl"));
	const base = opts.runtimeDir || "/tmp";
	const safeId = (opts.conversationId || "default").replace(/[^A-Za-z0-9_-]/g, "_");
	paths.push(joinPath(base, `agy-peers-${safeId}.jsonl`));
	return [...new Set(paths)];
}

// ../../packages/runtime/status/src/format.ts
/** A coarse age: minutes, hours up to two days, then days; `fresh` under a minute. */
const formatAge = (ms, fresh) => {
	const minutes = Math.floor(ms / 6e4);
	if (minutes < 1) return fresh;
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	return hours < 48 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
};

// src/pi/peers/protocol.ts
/**
* Claude Code's same-machine cross-session protocol, as read out of the Claude Code 2.1.331 binary
* and its cross-session-messaging docs, and probed against 2.1.335 (below): a session registry
* under `<config dir>/sessions` (`~/.claude` on a plain install, `~/.claude-work` for a work
* wrapper), one Unix socket per session under `cc-socks`, and newline-delimited JSON frames on it.
* Undocumented upstream, so any Claude Code release may change it: everything here is read off one
* version, not promised by an API.
*
* Probed on 2.1.335 (a hermetic `pnpm drive goto docfix queue` session): its registry entry has
* every field of `RegistryEntry` that Claude writes (`peerProtocol: 1`, `peerFeatures`
* `notify_idle`, `reply_across_default_dirs`, `artifact_yield`, socket
* `<runtime dir>/cc-socks/<pid>.sock`); `userFrame` written to that socket, with and without a
* first line `{"type":"auth","token":<peerToken>}` (the token is in
* `sessions/<pid>.<sha256 of the socket path>.key`, new since 2.1.331), reached the transcript as
* "Another Claude session sent a message". So the inbox's auth line is optional on a default
* install (the binary's `authRequired` flag is off); this module sends none, and would need to
* read the key file if a release turns it on.
*
* Node built-ins only, so it can run outside pi for protocol tests.
*/
const PEER_PROTOCOL = 1;
const TAG = "cross-session-message";
const MAX_FRAME_BYTES = 1048576;
const MAX_SOCKET_PATH = 103;
const MAX_INBOX_CONNECTIONS = 64;
/**
* Claude config dirs this machine uses: the one CLAUDE_CONFIG_DIR names, `~/.claude`, and sibling
* profiles such as `~/.claude-work` that already hold a registry. Each profile keeps its own
* registry, so one without the others hides every session belonging to a different login.
*/
function configDirs() {
	const home = homedir();
	const dirs = [process.env.CLAUDE_CONFIG_DIR, path.join(home, ".claude")].filter((dir) => !!dir);
	for (const name of entries(home).sort()) if (/^\.claude-[^.]+$/.test(name) && existsSync(path.join(home, name, "sessions"))) dirs.push(path.join(home, name));
	return [...new Set(dirs)];
}
function real(dir) {
	try {
		return realpathSync(dir);
	} catch {
		return dir;
	}
}
function entries(dir) {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}
/** Every session registry on this machine; profiles symlinked together count once. */
function registryDirs() {
	return [...new Set(configDirs().map((dir) => real(path.join(dir, "sessions"))))];
}
/** Socket directory Claude itself binds in; reply addresses outside it are refused. */
function socketDir() {
	const base = process.env.XDG_RUNTIME_DIR || process.env.CLAUDE_CODE_TMPDIR || tmpdir();
	const dir = path.join(base, "cc-socks");
	return path.join(dir, `${2 ** 22}-ffffffff.sock`).length <= MAX_SOCKET_PATH ? dir : `/tmp/cc-socks-${process.getuid?.() ?? 0}`;
}
/** Create the socket dir 0700, refusing one owned by another user like Claude does. */
function ensureSocketDir(dir) {
	mkdirSync(dir, {
		recursive: true,
		mode: 448
	});
	const st = lstatSync(dir);
	if (!st.isDirectory()) throw new Error(`${dir} is not a directory`);
	if (process.getuid && st.uid !== process.getuid()) throw new Error(`${dir} is owned by another user`);
	if ((st.mode & 63) !== 0) chmodSync(dir, 448);
}
/**
* Process start token Claude stores as `procStart` to tell a live owner from a
* recycled PID: field 22 of /proc/<pid>/stat on Linux, `ps lstart` elsewhere.
*/
function procStart(pid) {
	try {
		if (process.platform === "linux") {
			const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
			return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
		}
		return execFileSync("ps", [
			"-o",
			"lstart=",
			"-p",
			String(pid)
		], {
			env: {
				...process.env,
				LC_ALL: "C",
				TZ: "UTC"
			},
			timeout: 1e3
		}).toString().trim() || void 0;
	} catch {
		return;
	}
}
let domain;
/** Identifies the PID namespace; Claude treats entries from another domain as foreign. */
function pidDomain() {
	if (domain) return domain.value;
	domain = {};
	if (process.platform !== "linux") return void 0;
	try {
		const machineId = readFileSync("/etc/machine-id", "utf8").trim();
		domain.value = `linux:${machineId}:${readlinkSync("/proc/self/ns/pid")}`;
	} catch {}
	return domain.value;
}
/** `uds:` address with every byte outside `A-Za-z0-9:_/.-` percent-encoded. */
function encodeAddress(socketPath) {
	const enc = new TextEncoder();
	return `uds:${socketPath.replace(/[^A-Za-z0-9:_/.-]/gu, (ch) => Array.from(enc.encode(ch), (b) => `%${b.toString(16).toUpperCase().padStart(2, "0")}`).join(""))}`;
}
/** Socket path of a `uds:` address, or undefined for any other address kind. */
function decodeAddress(address) {
	if (!address.startsWith("uds:")) return void 0;
	try {
		return decodeURIComponent(address.slice(4));
	} catch {
		return address.slice(4);
	}
}
function pidAlive(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (e) {
		return e.code === "EPERM";
	}
}
function socketReachable(socketPath, timeoutMs = 300) {
	return new Promise((resolve) => {
		const c = connect({ path: socketPath });
		const done = (ok) => {
			c.destroy();
			resolve(ok);
		};
		c.setTimeout(timeoutMs, () => done(false));
		c.on("connect", () => done(true));
		c.on("error", () => done(false));
	});
}
async function readEntry(file) {
	try {
		return JSON.parse(await readFile(file, "utf8"));
	} catch {
		return;
	}
}
/**
* Live, messageable sessions of other processes from every Claude registry,
* newest first.
*/
async function listPeers() {
	const domain = pidDomain();
	const files = (await Promise.all(registryDirs().map((dir) => readdir(dir).then((names) => names.filter((n) => /^\d+\.json$/.test(n)).map((n) => path.join(dir, n)), () => [])))).flat();
	const read = await Promise.all(files.map(readEntry));
	const candidates = /* @__PURE__ */ new Map();
	for (const entry of read) {
		if (!entry) continue;
		const sock = entry.messagingSocketPath;
		if (typeof sock !== "string" || !sock) continue;
		if (candidates.has(sock)) continue;
		if ((entry.peerProtocol ?? 0) < 1) continue;
		if (entry.pidDomain !== void 0 && domain !== void 0 && entry.pidDomain !== domain) continue;
		if (entry.pid === process.pid) continue;
		if (!pidAlive(entry.pid)) continue;
		if (entry.procStart !== void 0 && procStart(entry.pid) !== entry.procStart) continue;
		candidates.set(sock, {
			...entry,
			messagingSocketPath: sock,
			name: entry.name || `pid ${entry.pid}`
		});
	}
	const peers = [...candidates.values()];
	const reachable = await Promise.all(peers.map((p) => socketReachable(p.messagingSocketPath)));
	return peers.filter((_, i) => reachable[i]).sort((a, b) => b.startedAt - a.startedAt);
}
/**
* Claude's own `[ref]` for a session, so an id read off either harness resolves
* in both: the first 6 hex digits of sha256(`session:<socket path>`). Claude
* lengthens a ref only while two collide, so match refs as a prefix of the full
* digest. Its tengu_session_stable_address flag would hash
* `session:sid:<sessionId>` instead.
*/
function shortId(peer) {
	return refHash(peer).slice(0, 6);
}
function refHash(peer) {
	return createHash("sha256").update(`session:${peer.messagingSocketPath}`).digest("hex");
}
/**
* When the session last did anything: now while it is not idle, otherwise when
* it went idle. Claude Code stamps `statusUpdatedAt` on each status change.
*/
function lastActive(peer, now = Date.now()) {
	if (peer.status !== "idle") return now;
	return peer.statusUpdatedAt ?? peer.updatedAt ?? peer.startedAt;
}
const harness = (peer) => peer.entrypoint === "pi" ? "pi" : "claude-code";
/** "busy", or how long ago the session went idle, coarsely ("idle 3h"). */
function activityLabel(peer, now = Date.now()) {
	if (peer.status !== "idle") return peer.status ?? "unknown";
	return `idle ${formatAge(now - lastActive(peer, now), "<1m")}`;
}
/**
* Find one peer by `uds:` address, session id (or its short-id prefix),
* `name [shortid]`, or name. Prefix matches only when unambiguous.
*/
function resolvePeer(peers, to) {
	const query = to.trim().replace(/^@/, "").replace(/^"(.*)"$/, "$1");
	if (!query) return { error: "a target session is required: a name, `name [shortid]`, a session id or a uds: address" };
	const bracket = /^(.*?)\s*\[([0-9a-f]{4,})\]$/i.exec(query);
	const bracketName = bracket?.[1];
	const bracketId = bracket?.[2];
	const byId = (id) => peers.filter((p) => p.sessionId === id || refHash(p).startsWith(id.toLowerCase()));
	const tries = [
		() => peers.filter((p) => encodeAddress(p.messagingSocketPath) === query || p.messagingSocketPath === decodeAddress(query)),
		() => bracketId === void 0 ? [] : byId(bracketId).filter((p) => !bracketName || p.name === bracketName),
		() => peers.filter((p) => p.sessionId === query),
		() => peers.filter((p) => p.name === query),
		() => peers.filter((p) => p.name.toLowerCase() === query.toLowerCase()),
		() => /^[0-9a-f]{4,}$/i.test(query) ? byId(query) : [],
		() => peers.filter((p) => p.name.toLowerCase().startsWith(query.toLowerCase()))
	];
	for (const attempt of tries) {
		const hits = attempt();
		const [only] = hits;
		if (hits.length === 1 && only) return { peer: only };
		if (hits.length > 1) return { error: `"${to}" matches several sessions: ${hits.map((p) => `${p.name} [${shortId(p)}]`).join(", ")}` };
	}
	return { error: `no live session matches "${to}". Reachable: ${peers.map((p) => `${p.name} [${shortId(p)}]`).join(", ") || "none"}` };
}
/**
* `body` with the `<` of every `<tag` and `</tag` turned into `<\`, the way
* Claude keeps a body from closing its envelope. Claude also folds lookalike
* characters, which this simpler escape does not.
*/
function escapeTag(body, tag) {
	return body.replace(new RegExp(`<(?=\\s*/?\\s*${tag})`, "giu"), "<\\");
}
const escapedTagInBody = new RegExp(`<\\\\(?=\\s*/?\\s*${TAG})`, "giu");
/** `value` made safe for a double-quoted attribute, capped at 64 characters. */
function attr(value) {
	const clean = value.replace(/["<>]/g, "").replace(/[\p{Cf}\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/gu, "").trim();
	const chars = [...clean];
	return chars.length > 64 ? `${chars.slice(0, 64).join("")}…` : clean;
}
/** Attribute order is fixed: Claude re-serializes what it parses and drops a mismatch. */
function buildEnvelope(e) {
	const attrs = [];
	if (e.from) attrs.push(`from="${e.from}"`);
	if (e.fromSession && /^[A-Za-z0-9_-]{1,80}$/.test(e.fromSession)) attrs.push(`from-session="${e.fromSession}"`);
	const name = e.fromName === void 0 ? "" : attr(e.fromName);
	if (name) attrs.push(`from-name="${name}"`);
	if (e.fromMode) attrs.push(`from-mode="${e.fromMode}"`);
	return `<${TAG}${attrs.map((a) => ` ${a}`).join("")}>\n${escapeTag(e.body, TAG)}\n</${TAG}>`;
}
/** Parse an inbound envelope; content without one comes back as the body. */
function parseEnvelope(content) {
	const m = new RegExp(`^<${TAG}((?:\\s+[a-z-]+="[^"]*")*)>\\n([\\s\\S]*)\\n</${TAG}>$`).exec(content);
	if (!m) return { body: content };
	const [, attrsPart = "", body = ""] = m;
	const attrs = Object.fromEntries([...attrsPart.matchAll(/([a-z-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
	const mode = attrs["from-mode"];
	return {
		from: attrs.from,
		fromSession: attrs["from-session"],
		fromName: attrs["from-name"],
		fromMode: mode === "bypass" || mode === "prompting" ? mode : void 0,
		body: body.replace(escapedTagInBody, "<")
	};
}
function userFrame(o) {
	return {
		msgV: 1,
		msg_id: randomUUID(),
		type: "user",
		message: {
			role: "user",
			content: o.content
		},
		priority: "next",
		...o.from && { from: o.from },
		...o.sessionId && { session_id: o.sessionId }
	};
}
/**
* Write one frame and wait for the receiver to close. Resolving means the frame was written to this
* side's socket and the receiver then closed cleanly: nothing more. It is not a delivery receipt —
* only the receiver's own `peer_message_status` can say what became of it.
*
* Rejects when the write did not complete: a connection error, the timeout, or a receiver that
* closed before our write callback ran. That last one is why `wrote` is tracked: a clean close on
* its own used to leave the promise pending for its whole timeout, and resolving on any close would
* report a send that may never have been written.
*/
function sendFrame(socketPath, frame, timeoutMs = 5e3) {
	const line = `${JSON.stringify(frame)}\n`;
	if (Buffer.byteLength(line) > 1048576) return Promise.reject(/* @__PURE__ */ new Error("message is over the 1 MiB frame limit"));
	return new Promise((resolve, reject) => {
		const c = connect({ path: socketPath });
		let wrote = false;
		let settled = false;
		let timer;
		const settle = (error) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			c.destroy();
			if (error) reject(error);
			else resolve();
		};
		timer = setTimeout(() => settle(/* @__PURE__ */ new Error(`timed out sending to ${socketPath}`)), timeoutMs);
		c.on("error", (error) => settle(error));
		c.on("connect", () => c.end(line, () => wrote = true));
		c.on("close", (hadError) => {
			if (hadError) settle(/* @__PURE__ */ new Error(`connection to ${socketPath} closed with an error`));
			else if (wrote) settle();
			else settle(/* @__PURE__ */ new Error(`connection to ${socketPath} closed before the frame was written`));
		});
		c.on("data", () => {});
	});
}
/** Larger than a frame, by characters or by bytes, is a line nobody should be sending. */
const overCap = (text) => text.length > 1048576 || Buffer.byteLength(text) > 1048576;
/**
* Bind a 0600 listening socket that hands each parsed frame to `onFrame`.
* Node exposes no SO_PEERCRED, so unlike Claude it cannot verify the sender's pid.
*/
async function bindInbox(socketPath, onFrame) {
	ensureSocketDir(path.dirname(socketPath));
	if (await socketReachable(socketPath)) throw new Error(`${socketPath} is already in use`);
	await unlink(socketPath).catch(() => {});
	const connections = /* @__PURE__ */ new Set();
	const deliver = (line) => {
		if (!line.trim()) return;
		if (overCap(line)) return;
		try {
			const frame = JSON.parse(line);
			if (frame && typeof frame === "object") onFrame(frame);
		} catch {}
	};
	const server = createServer((conn) => {
		if (connections.size >= 64) {
			conn.destroy();
			return;
		}
		connections.add(conn);
		conn.on("close", () => connections.delete(conn));
		conn.setEncoding("utf8");
		let pending = "";
		conn.setTimeout(3e4, () => conn.destroy());
		conn.on("data", (chunk) => {
			pending += chunk;
			let start = 0;
			for (let at = pending.indexOf("\n"); at !== -1; at = pending.indexOf("\n", start)) {
				deliver(pending.slice(start, at));
				start = at + 1;
			}
			pending = pending.slice(start);
			if (overCap(pending)) conn.destroy();
		});
		conn.on("end", () => conn.end());
		conn.on("error", () => {});
	});
	await new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(socketPath, () => {
			server.off("error", reject);
			resolve();
		});
	});
	chmodSync(socketPath, 384);
	let closing;
	return {
		socketPath,
		close: () => closing ??= (async () => {
			for (const conn of connections) conn.destroy();
			const closed = new Promise((resolve) => server.close(() => resolve()));
			await unlink(socketPath).catch(() => {});
			await closed;
		})()
	};
}
/** Register in every Claude profile's registry, so each login sees this session. */
async function writeRegistryEntry(entry) {
	const body = JSON.stringify(entry);
	await Promise.allSettled(registryDirs().map(async (dir) => {
		mkdirSync(dir, {
			recursive: true,
			mode: 448
		});
		const file = path.join(dir, `${entry.pid}.json`);
		const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
		await writeFile(tmp, body, { mode: 420 });
		await rename(tmp, file);
	}));
}
async function removeRegistryEntry(pid) {
	await Promise.all(registryDirs().map((dir) => unlink(path.join(dir, `${pid}.json`)).catch(() => {})));
}

// src/agy/mcp.ts
/**
* Stdio MCP server exposing `list_agents` and `send_message` to Antigravity, reusing the
* cross-session registry and Unix socket protocol from `../pi/peers/protocol.ts`.
*/
const sessionId = process.env.ANTIGRAVITY_CONVERSATION_ID || `agy-${process.pid}`;
const cwd = process.cwd();
const name = basename(cwd) || `agy-${sessionId.slice(0, 6)}`;
const inboxFile = inboxPaths({
	appDataDir: process.env.ANTIGRAVITY_APP_DATA_DIR,
	conversationId: sessionId,
	runtimeDir: process.env.XDG_RUNTIME_DIR || tmpdir()
})[0];
let ownAddress;
let inbox;
function appendInbound(frame) {
	if (frame.type !== "user") return;
	const message = frame.message;
	if (typeof message?.content !== "string") return;
	const env = parseEnvelope(message.content);
	const record = {
		at: Date.now(),
		...env.from ? { from: env.from } : {},
		...env.fromName ? { fromName: env.fromName } : {},
		...env.fromSession ? { fromSession: env.fromSession } : {},
		body: env.body
	};
	try {
		mkdirSync(dirname(inboxFile), { recursive: true });
		appendFileSync(inboxFile, `${JSON.stringify(record)}\n`, { mode: 384 });
	} catch {}
}
async function registerSelf() {
	const sock = join(socketDir(), `${process.pid}.sock`);
	inbox = await bindInbox(sock, appendInbound);
	ownAddress = encodeAddress(sock);
	await writeRegistryEntry({
		pid: process.pid,
		sessionId,
		cwd,
		startedAt: Date.now(),
		procStart: procStart(process.pid),
		pidDomain: pidDomain(),
		peerProtocol: 1,
		peerFeatures: [],
		kind: "interactive",
		entrypoint: "antigravity",
		messagingSocketPath: sock,
		name,
		status: "idle",
		statusUpdatedAt: Date.now()
	});
}
let registered = false;
async function ensureRegistered() {
	if (registered) return;
	registered = true;
	await registerSelf().catch(() => {
		registered = false;
	});
}
function cleanup() {
	removeRegistryEntry(process.pid).catch(() => {});
	inbox?.close().catch(() => {});
}
process.once("SIGTERM", () => {
	cleanup();
	process.exit(0);
});
process.once("SIGINT", () => {
	cleanup();
	process.exit(0);
});
process.once("exit", cleanup);
ensureRegistered();
serveMcpStdio({
	info: {
		name: "claude-peers",
		version: "0.3.0"
	},
	tools: [{
		name: "list_agents",
		description: "List live Claude Code, pi, and Antigravity sessions on this machine.",
		inputSchema: {
			type: "object",
			properties: {}
		},
		async execute() {
			await ensureRegistered();
			const peers = await listPeers();
			if (peers.length === 0) return textResult("No live peer sessions found.");
			const lines = peers.map((p) => `- ${p.name} [${shortId(p)}] (${harness(p)}, ${activityLabel(p)}) — ${p.cwd} (${encodeAddress(p.messagingSocketPath)})`);
			return textResult(lines.join("\n"));
		}
	}, {
		name: "send_message",
		description: "Send a cross-session message to another live agent on this machine.",
		inputSchema: {
			type: "object",
			properties: {
				to: {
					type: "string",
					description: "Target name, `name [shortid]`, session id, or uds: address."
				},
				message: {
					type: "string",
					description: "Message text to send."
				}
			},
			required: ["to", "message"]
		},
		async execute(args) {
			await ensureRegistered();
			const to = typeof args.to === "string" ? args.to : "";
			const body = typeof args.message === "string" ? args.message : "";
			if (!body.trim()) return errorResult("message is required");
			const peers = await listPeers();
			const resolved = resolvePeer(peers, to);
			if ("error" in resolved) return errorResult(resolved.error);
			const content = buildEnvelope({
				from: ownAddress,
				fromSession: sessionId,
				fromName: name,
				fromMode: "prompting",
				body
			});
			await sendFrame(resolved.peer.messagingSocketPath, userFrame({
				content,
				from: ownAddress,
				sessionId
			}));
			return textResult(`Sent message to ${resolved.peer.name} [${shortId(resolved.peer)}].`);
		}
	}]
});

export {  };