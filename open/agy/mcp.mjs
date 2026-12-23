import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

// ../../packages/runtime/agy/src/mcp-core.ts
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const isRecord$1 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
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
		if (!isRecord$1(raw) || raw.jsonrpc !== "2.0" || typeof raw.method !== "string") return {
			jsonrpc: "2.0",
			id: isRecord$1(raw) && (typeof raw.id === "string" || typeof raw.id === "number") ? raw.id : null,
			error: {
				code: -32600,
				message: "Invalid JSON-RPC request"
			}
		};
		const hasId = Object.hasOwn(raw, "id");
		const id = typeof raw.id === "string" || typeof raw.id === "number" || raw.id === null ? raw.id : null;
		const method = raw.method;
		const params = isRecord$1(raw.params) ? raw.params : {};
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
			const args = isRecord$1(params.arguments) ? params.arguments : {};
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

// ../../packages/runtime/launch/src/apps.ts
/** The id of the app that opens a shell, which `terminal: true` apps are started in. */
const TERMINAL = "terminal";
/** The id of the app that opens a link. */
const BROWSER = "browser";
const macApp = (id, label, name, withFiles) => ({
	id,
	label,
	command: ["open"],
	requires: `/Applications/${name}.app`,
	dir: [
		"-a",
		name,
		"{dir}"
	],
	...withFiles ? { file: [
		"-a",
		name,
		"{file}"
	] } : {}
});
/** The apps offered with no configuration at all, in the order they are listed. */
const builtinApps = (platform) => platform === "mac" ? [
	macApp("code", "VS Code", "Visual Studio Code", true),
	macApp("zed", "Zed", "Zed", true),
	macApp("smerge", "Sublime Merge", "Sublime Merge", false),
	{
		id: "files",
		label: "Finder",
		command: ["open"],
		dir: ["{dir}"]
	},
	{
		id: TERMINAL,
		label: "Terminal",
		command: ["open"],
		dir: [
			"-a",
			"Terminal",
			"{dir}"
		]
	},
	{
		id: BROWSER,
		label: "Browser",
		command: ["open"],
		url: ["{url}"]
	}
] : [
	{
		id: "code",
		label: "VS Code",
		command: ["code"],
		dir: ["{dir}"],
		file: [
			"--reuse-window",
			"--goto",
			"{file}:{line}"
		]
	},
	{
		id: "zed",
		label: "Zed",
		command: ["zed", "zeditor"],
		dir: ["{dir}"],
		file: ["{file}:{line}"]
	},
	{
		id: "smerge",
		label: "Sublime Merge",
		command: ["smerge"],
		dir: ["{dir}"]
	},
	{
		id: "files",
		label: "Files",
		command: ["nautilus", "xdg-open"],
		dir: ["{dir}"]
	},
	{
		id: TERMINAL,
		label: "Terminal",
		command: ["xdg-terminal-exec"],
		dir: ["--dir={dir}"],
		ready: ["--print-id"]
	},
	{
		id: BROWSER,
		label: "Browser",
		command: ["xdg-open"],
		url: ["{url}"]
	}
];
/**
* Where the person's configuration is: `$XDG_CONFIG_HOME/agents/open.json`. A relative
* `XDG_CONFIG_HOME` is ignored, as the XDG spec says.
*/
const configPath = (env) => {
	const base = (env.XDG_CONFIG_HOME?.startsWith("/") ? env.XDG_CONFIG_HOME : void 0) ?? (env.HOME?.startsWith("/") ? `${env.HOME}/.config` : void 0);
	return base ? `${base}/agents/open.json` : void 0;
};
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === "string") ? value : void 0;
const KINDS = [
	"dir",
	"file",
	"url"
];
/**
* Ids an app of `open.json` may not take: rows and controls of a menu are found by id, so an app
* named like one would take it over. `copy` is the folder menu's Copy path row, `more` the
* graphical list's control for the rest of its rows, and the `frame:` and `kit-` ids are the kit's
* own (the frame's Close and its answers, the terminal's key ring and number keys).
*/
const isReservedId = (id) => id === "copy" || id === "more" || id.startsWith("frame:") || id.startsWith("kit-");
/**
* One entry of the file's `apps`, laid over the built-in app of the same id when there is one.
* @returns The app, `null` for an entry that hides a built-in one, or why it was left out.
*/
function readApp(raw, at, base) {
	if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return `apps[${at}] has no "id"; left out`;
	const where = `apps[${at}] (${raw.id})`;
	if (isReservedId(raw.id)) return `${where}: "${raw.id}" is a reserved id; left out`;
	if (raw.hidden === true) return null;
	const app = base ? { ...base } : {
		id: raw.id,
		label: raw.id,
		command: []
	};
	if (raw.label !== void 0) {
		if (typeof raw.label !== "string") return `${where}: "label" is not a string; left out`;
		app.label = raw.label;
	}
	if (raw.command !== void 0) {
		const command = typeof raw.command === "string" ? [raw.command] : strings(raw.command);
		if (!command?.length || command.some((name) => !name)) return `${where}: "command" is not a name or a list of names; left out`;
		app.command = command;
		delete app.requires;
		delete app.ready;
	}
	if (raw.requires !== void 0) {
		if (typeof raw.requires !== "string") return `${where}: "requires" is not a path; left out`;
		app.requires = raw.requires;
	}
	if (raw.ready !== void 0) {
		if (raw.ready === null) delete app.ready;
		else {
			const ready = strings(raw.ready);
			if (!ready) return `${where}: "ready" is not a list of arguments; left out`;
			app.ready = ready;
		}
	}
	for (const kind of KINDS) {
		if (raw[kind] === void 0) continue;
		if (raw[kind] === null) {
			delete app[kind];
			continue;
		}
		const args = strings(raw[kind]);
		if (!args) return `${where}: "${kind}" is not a list of arguments; left out`;
		app[kind] = args;
	}
	if (raw.terminal !== void 0) {
		if (typeof raw.terminal !== "boolean") return `${where}: "terminal" is not true or false`;
		app.terminal = raw.terminal;
	}
	if (app.command.length === 0) return `${where} has no "command"; left out`;
	if (!KINDS.some((kind) => app[kind])) return `${where} takes no "dir", "file" or "url"; left out`;
	return app;
}
/**
* The apps and forges for a platform: the file's own apps first, in its order, then the built-in
* ones it does not name. A file that is missing or does not parse leaves the built-in table.
* @param text The contents of `open.json`, if it exists.
*/
function readConfig(text, platform) {
	const builtin = builtinApps(platform);
	const config = {
		apps: builtin,
		forges: {},
		problems: []
	};
	if (text === void 0 || text.trim() === "") return config;
	let raw;
	try {
		raw = JSON.parse(text);
	} catch (error) {
		config.problems.push(`open.json is not JSON: ${error instanceof Error ? error.message : error}`);
		return config;
	}
	if (!isRecord(raw)) {
		config.problems.push("open.json is not an object");
		return config;
	}
	if (raw.forges !== void 0) {
		if (!isRecord(raw.forges)) config.problems.push("\"forges\" is not an object; left out");
		else for (const [host, forge] of Object.entries(raw.forges)) if (typeof forge === "string") config.forges[host.toLowerCase()] = forge;
		else config.problems.push(`forges.${host} is not a forge's name; left out`);
	}
	if (raw.apps === void 0) return config;
	if (!Array.isArray(raw.apps)) {
		config.problems.push("\"apps\" is not a list; left out");
		return config;
	}
	const named = [];
	const seen = /* @__PURE__ */ new Set();
	raw.apps.forEach((entry, at) => {
		const id = isRecord(entry) && typeof entry.id === "string" ? entry.id : void 0;
		if (id !== void 0 && seen.has(id)) {
			config.problems.push(`apps[${at}] (${id}) is listed twice; the first one counts`);
			return;
		}
		const app = readApp(entry, at, builtin.find((b) => b.id === id));
		if (typeof app === "string") config.problems.push(app);
		if (id !== void 0) seen.add(id);
		if (app !== null && typeof app !== "string") named.push(app);
	});
	config.apps = [...named, ...builtin.filter((b) => !seen.has(b.id))];
	return config;
}
const PROBE = `mode=c
for a; do
  if [ "$a" = -- ]; then mode=p; continue; fi
  if [ "$mode" = p ]; then [ -e "$a" ] && printf 'p\\t%s\\n' "$a"; continue; fi
  found=$(command -v "$a" 2>/dev/null) && [ -n "$found" ] && printf 'c\\t%s\\t%s\\n' "$a" "$found"
done
exit 0`;
/**
* The command that finds out which of the apps are installed; `readProbe` reads what it prints.
* A command is looked for on the session's `PATH`, so one that is elsewhere is named by its path.
*/
function probeArgv(apps) {
	const commands = [...new Set(apps.flatMap((app) => app.command))];
	const paths = [...new Set(apps.flatMap((app) => app.requires ? [app.requires] : []))];
	return [
		"sh",
		"-c",
		PROBE,
		"sh",
		...commands,
		"--",
		...paths
	];
}
function readProbe(stdout) {
	const commands = /* @__PURE__ */ new Map();
	const paths = /* @__PURE__ */ new Set();
	for (const line of stdout.split("\n")) {
		const [kind, first, second] = line.split("	");
		if (kind === "c" && first && second) commands.set(first, second);
		else if (kind === "p" && first) paths.add(first);
	}
	return {
		commands,
		paths
	};
}
/**
* The checks to run for what is installed: each installed app's `ready` arguments behind its found
* command. Run each one, and pass the ids of those that did not exit 0 as `Installed.unready`.
*/
function readyChecks(apps, installed) {
	return apps.flatMap((app) => {
		if (!app.ready) return [];
		if (app.requires !== void 0 && !installed.paths.has(app.requires)) return [];
		const found = app.command.map((name) => installed.commands.get(name)).find(Boolean);
		return found ? [{
			id: app.id,
			argv: [found, ...app.ready]
		}] : [];
	});
}
const parent = (path) => {
	const cut = path.replace(/\/+$/, "").lastIndexOf("/");
	return cut > 0 ? path.slice(0, cut) : "/";
};
/** The folder a target's app starts in. */
const cwdOf$1 = (target) => target.kind === "dir" ? target.dir : target.kind === "file" ? target.dir ?? parent(target.file) : void 0;
/**
* An app's arguments for a target, its placeholders filled; a file with no line loses `:{line}`.
* Each value goes in through a function, so a `$&` or `$$` in a path or a link stays as it is.
*/
function fill(args, target) {
	const line = target.kind === "file" && target.line !== void 0 ? String(target.line) : void 0;
	const dir = cwdOf$1(target);
	const put = (text, name, value) => text.replaceAll(name, () => value);
	return args.map((arg) => {
		let out = line === void 0 ? put(put(arg, ":{line}", ""), "{line}", "1") : put(arg, "{line}", line);
		if (dir !== void 0) out = put(out, "{dir}", dir);
		if (target.kind === "file") out = put(out, "{file}", target.file);
		if (target.kind === "url") out = put(out, "{url}", target.url);
		return out;
	});
}
/** `open -a Terminal` and the like: a macOS app takes a folder, and nothing to run in it. */
const runsPrograms = (shell) => !/(^|\/)open$/.test(shell.command[0] ?? "");
/** The app's own command for a target: its first installed executable and the filled arguments. */
function own(app, installed, target) {
	const args = app[target.kind];
	if (!args) return void 0;
	if (app.requires !== void 0 && !installed.paths.has(app.requires)) return void 0;
	const found = app.command.map((name) => installed.commands.get(name)).find(Boolean);
	return found ? [found, ...fill(args, target)] : void 0;
}
/**
* The apps that take a target, in the list's order. One that is not installed keeps its place and
* says why, so the rows never move.
*/
function choices(apps, installed, target) {
	const cwd = cwdOf$1(target);
	const shell = apps.find((app) => app.id === TERMINAL);
	return apps.filter((app) => app[target.kind]).map((app) => {
		const argv = own(app, installed, target);
		if (!argv) return {
			app,
			unavailable: "not installed"
		};
		if (installed.unready?.has(app.id)) return {
			app,
			unavailable: "not set up"
		};
		if (!app.terminal) return {
			app,
			argv,
			cwd
		};
		const window = shell && cwd !== void 0 && runsPrograms(shell) && !installed.unready?.has(shell.id) ? own(shell, installed, {
			kind: "dir",
			dir: cwd
		}) : void 0;
		return window ? {
			app,
			argv: [...window, ...argv],
			cwd
		} : {
			app,
			unavailable: "no terminal to run it in"
		};
	});
}
/** The app a target goes to when nobody picks: the first one in the list that can run. */
const preferred = (offered) => offered.find((choice) => choice.argv);

// ../../packages/runtime/host/src/contract.ts
/**
* What a harness gives the code both halves share: its processes, files, environment and platform.
* Pure, so a lib takes it: a pi half hands over `nodeHost` (`./node.ts`), a mod `engineHost`
* (`./engine.ts`), and a spec a fake.
*/
/**
* `open.json`'s text, when there is one, and the platform its apps are for: a platform that could
* not be asked is read as linux for this load alone.
*/
async function openConfig(host) {
	const [home, xdg, platform] = await Promise.all([
		host.env("HOME"),
		host.env("XDG_CONFIG_HOME"),
		host.platform().catch(() => void 0)
	]);
	const path = configPath({
		HOME: home,
		XDG_CONFIG_HOME: xdg
	});
	return {
		text: (path ? await host.stat(path).catch(() => void 0) : void 0)?.kind === "file" && path ? await host.read(path).catch(() => void 0) : void 0,
		platform: platform ?? "linux"
	};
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

// ../../packages/runtime/status/src/git.ts
const trim = (text) => text.trim();
const step = (files, numFile, endFile) => {
	const num = trim(files.read(numFile));
	const end = trim(files.read(endFile));
	return num && end ? `${num}/${end}` : void 0;
};
/**
* The operation the repository is in the middle of, from the files git leaves under its dir: a
* rebase's step, an `am`, a merge, a cherry-pick or a revert, named the way git's own prompts do.
*/
const detectOperation = (files, gitDir) => {
	const rebaseMerge = `${gitDir}/rebase-merge`;
	if (files.exists(rebaseMerge)) {
		const at = step(files, `${rebaseMerge}/msgnum`, `${rebaseMerge}/end`);
		return at ? `rebase ${at}` : "rebase";
	}
	const rebaseApply = `${gitDir}/rebase-apply`;
	if (files.exists(rebaseApply)) {
		const op = files.exists(`${rebaseApply}/applying`) ? "am" : "rebase";
		const at = step(files, `${rebaseApply}/next`, `${rebaseApply}/last`);
		return at ? `${op} ${at}` : op;
	}
	if (files.exists(`${gitDir}/MERGE_HEAD`)) return "merge";
	if (files.exists(`${gitDir}/CHERRY_PICK_HEAD`)) return "cherry-pick";
	if (files.exists(`${gitDir}/REVERT_HEAD`)) return "revert";
	const next = trim(files.read(`${gitDir}/sequencer/todo`)).split("\n").find((line) => {
		const trimmed = line.trim();
		return trimmed !== "" && !trimmed.startsWith("#");
	});
	if (next?.startsWith("pick ") || next?.startsWith("p ")) return "cherry-pick";
	if (next?.startsWith("revert ")) return "revert";
};
/**
* `gh pr view --json url,number,state,isDraft` as the branch's pull request; `undefined` for output
* that is not that document.
*/
const parsePrView = (stdout) => {
	try {
		const data = JSON.parse(stdout);
		if (typeof data.url !== "string" || typeof data.number !== "number") return void 0;
		const state = data.isDraft ? "draft" : data.state === "MERGED" ? "merged" : data.state === "CLOSED" ? "closed" : "open";
		return {
			url: data.url,
			number: data.number,
			state
		};
	} catch {
		return;
	}
};
/**
* `git status --porcelain=v2 --branch` as the footer's state. `operation` is what the repository is
* in the middle of, which only the filesystem under `.git` says.
*/
const parseStatus = (output, operation) => {
	let branch = null;
	let detached = false;
	let oid = "";
	let upstream = false;
	let upstreamRef;
	let compared = false;
	let ahead = 0;
	let behind = 0;
	let staged = 0;
	let unstaged = 0;
	let untracked = 0;
	let conflicts = 0;
	for (const line of output.split("\n")) if (line.startsWith("# branch.head ")) {
		const head = line.slice(14);
		if (head === "(detached)") detached = true;
		else branch = head;
	} else if (line.startsWith("# branch.oid ")) oid = line.slice(13);
	else if (line.startsWith("# branch.upstream ")) {
		upstream = true;
		upstreamRef = line.slice(18).trim() || void 0;
	} else if (line.startsWith("# branch.ab ")) {
		const match = /\+(\d+) -(\d+)/.exec(line);
		if (match) {
			compared = true;
			ahead = Number(match[1]);
			behind = Number(match[2]);
		}
	} else if (line.startsWith("? ")) untracked++;
	else if (line.startsWith("u ")) conflicts++;
	else if (line.startsWith("1 ") || line.startsWith("2 ")) {
		const xy = line.slice(2, 4);
		if (xy[0] !== ".") staged++;
		if (xy[1] !== ".") unstaged++;
	}
	return {
		branch,
		detached,
		oid,
		upstream,
		...upstreamRef ? { upstreamRef } : {},
		compared,
		staged,
		unstaged,
		untracked,
		conflicts,
		ahead,
		behind,
		operation
	};
};

// ../../packages/runtime/status/src/gather.ts
/**
* Asking git and `gh` for the checkout's state: the one gatherer the footer's two halves and open
* share. Pure: a host hands in `run`, which starts a program and answers with how it ended, and the
* files under `.git` as it can read them. The arguments, the timeouts and what each answer means
* are here, so a spec with a fake `run` is the whole test.
*
* `run` answers `undefined` when the program could not be started or ran out of time. That is not
* an answer: git is then reported apart from a folder that is no repository, and `gh` leaves the
* last pull request in place.
*/
/** How long git may take, and `gh`, which asks the network. */
const GIT_TIMEOUT_MS = 3e3;
const GH_TIMEOUT_MS = 5e3;
const MARKERS = [
	"rebase-merge",
	"rebase-apply",
	"MERGE_HEAD",
	"CHERRY_PICK_HEAD",
	"REVERT_HEAD"
];
/** The operation under `gitDir`: the files `detectOperation` looks at, read first. */
async function operationIn(files, gitDir) {
	const safe = async (read, fallback) => {
		try {
			return await read();
		} catch {
			return fallback;
		}
	};
	const present = /* @__PURE__ */ new Set();
	const text = /* @__PURE__ */ new Map();
	const has = async (name) => {
		const path = `${gitDir}/${name}`;
		if (await safe(() => files.exists(path), false)) present.add(path);
		return present.has(path);
	};
	const load = async (name) => {
		const path = `${gitDir}/${name}`;
		text.set(path, await safe(() => files.read(path), ""));
	};
	const found = await Promise.all(MARKERS.map(has));
	const [merging, applying] = found;
	await Promise.all([
		merging ? Promise.all([load("rebase-merge/msgnum"), load("rebase-merge/end")]) : void 0,
		applying ? Promise.all([
			has("rebase-apply/applying"),
			load("rebase-apply/next"),
			load("rebase-apply/last")
		]) : void 0,
		found.some(Boolean) ? void 0 : load("sequencer/todo")
	]);
	return detectOperation({
		exists: (path) => present.has(path),
		read: (path) => text.get(path) ?? ""
	}, gitDir);
}
/**
* The checkout's git state in `cwd`. With `files`, a rebase, merge or cherry-pick in progress is
* the state's `operation`; without, there is none. `untracked: false` leaves untracked files out of
* the count, which costs a big tree less. `gitDir` is the last reading's git directory: with it,
* git is not asked for it again.
*
* A failing `status` is "no repository" only when `rev-parse --git-dir` also fails; the answer
* never rests on git's words, which are translated.
*/
async function gatherGit(run, cwd, options = {}) {
	const git = (...args) => run([
		"git",
		"--no-optional-locks",
		"-C",
		cwd,
		...args
	], { timeoutMs: GIT_TIMEOUT_MS });
	const gitDirOf = (...flags) => git("rev-parse", ...flags, "--git-dir");
	const status = await git("status", "--porcelain=v2", "--branch", ...options.untracked === false ? ["--untracked-files=no"] : []);
	if (!status) return { kind: "silent" };
	if (status.exitCode !== 0) {
		const probe = await gitDirOf();
		return probe && probe.exitCode !== 0 ? { kind: "none" } : { kind: "silent" };
	}
	if (!status.stdout.trim()) return { kind: "silent" };
	if (!options.files) return {
		kind: "repo",
		state: parseStatus(status.stdout)
	};
	let gitDir = options.gitDir;
	if (!gitDir) {
		const dir = await gitDirOf("--path-format=absolute");
		gitDir = dir?.exitCode === 0 ? dir.stdout.trim() : "";
		if (!gitDir) return { kind: "silent" };
	}
	const operation = await operationIn(options.files, gitDir);
	return {
		kind: "repo",
		state: parseStatus(status.stdout, operation),
		gitDir
	};
}
/** What a lookup is made for: the branch, and the upstream it is made against. */
const prKey = (state) => ({
	branch: state.detached ? null : state.branch,
	upstreamRef: state.upstreamRef ?? (state.upstream ? "" : void 0)
});
/** The two answers `gh pr view` gives for a branch that has no pull request: they are answers. */
const NO_PR = /no pull requests found|no git remotes found/;
/**
* The branch's pull request. A branch with no upstream has none and gh is not asked. With
* `previous`, nothing is asked again for the same branch and upstream unless `force` (a `gh pr`
* command or a push ran); a new branch drops the old one's pull request, a changed upstream does
* not.
*/
async function lookupPr(run, cwd, state, previous, options = {}) {
	const { branch, upstreamRef } = prKey(state);
	const base = {
		branch,
		upstreamRef
	};
	if (!branch || !state.upstream) return {
		...base,
		pr: null,
		status: "answered"
	};
	const same = previous?.branch === branch;
	if (previous && same && previous.upstreamRef === upstreamRef && !options.force) return previous;
	const kept = same ? previous?.pr ?? null : null;
	const ran = await run([
		"gh",
		"pr",
		"view",
		"--json",
		"url,number,state,isDraft"
	], {
		cwd,
		timeoutMs: GH_TIMEOUT_MS
	});
	if (!ran) return {
		...base,
		pr: kept,
		status: "silent"
	};
	if (ran.exitCode !== 0) return NO_PR.test(ran.stderr) ? {
		...base,
		pr: null,
		status: "answered"
	} : {
		...base,
		pr: kept,
		status: "failed"
	};
	const pr = parsePrView(ran.stdout);
	return pr ? {
		...base,
		pr,
		status: "answered"
	} : {
		...base,
		pr: kept,
		status: "failed"
	};
}

// ../../packages/runtime/launch/src/load.ts
/**
* The apps of `open.json`, loaded: the file, then one probe of what the session has, then each
* installed app's `ready` check. Pure: a harness runs the probe and the checks, so the order and
* how long each step gets are here, and a menu and a hand-off see the same apps.
*/
/**
* The times of a caller that names none: a probe of the session's `PATH`, and a check that asks a
* program one question about itself, so it should be quick.
*/
const LOAD_TIMES = {
	probeMs: 3e3,
	readyMs: 1500
};
/**
* Reads `open.json`, asks the session which of the apps' commands and paths exist, and asks each
* installed app that carries a `ready` check whether it is set up.
* @param times How long the probe and each check may take; `LOAD_TIMES` for the steps it leaves out.
* @returns The config, and what is installed: an app whose check failed, or ran out of time, is in
* `installed.unready` and the rest of the table is left as it was.
*/
async function loadApps$1(host, times = {}) {
	const { text, platform } = await host.config();
	const config = readConfig(text, platform);
	const probe = await host.run(probeArgv(config.apps), times.probeMs ?? LOAD_TIMES.probeMs);
	const found = readProbe(probe?.stdout ?? "");
	const checks = readyChecks(config.apps, found);
	const ran = await Promise.all(checks.map((check) => host.run(check.argv, times.readyMs ?? LOAD_TIMES.readyMs)));
	const unready = new Set(checks.filter((_, i) => ran[i]?.exitCode !== 0).map((check) => check.id));
	return {
		config,
		installed: unready.size ? {
			...found,
			unready
		} : found
	};
}

// src/lib/menus.ts
const SHORT_SHA = 7;
const FORGES = {
	"github.com": "github",
	"gitlab.com": "gitlab",
	"codeberg.org": "codeberg"
};
const isForge = (name) => name === "github" || name === "gitlab" || name === "codeberg";
/**
* The public forges and the hosts `open.json` adds to them.
* @param named The file's `forges`: a host and the name of the forge it runs.
* @returns The hosts, and what the file named that is no forge.
*/
function forgesOf(named) {
	const forges = { ...FORGES };
	const problems = [];
	for (const [host, forge] of Object.entries(named)) if (isForge(forge)) forges[host] = forge;
	else problems.push(`forges.${host}: "${forge}" is not github, gitlab or codeberg; left out`);
	return {
		forges,
		problems
	};
}
const parseRemote = (name, raw, forges = FORGES) => {
	const trimmed = raw.trim().replace(/\/+$/, "").replace(/\.git$/, "");
	let host;
	let path;
	/** The names `open.json` may know the forge by, most exact first. */
	let keys;
	let web;
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
		let url;
		try {
			url = new URL(trimmed);
		} catch {
			return;
		}
		const isWeb = url.protocol === "http:" || url.protocol === "https:";
		host = isWeb ? url.host : url.hostname;
		keys = isWeb && url.port ? [url.host, url.hostname] : [url.hostname];
		web = isWeb ? `${url.protocol}//${url.host}` : `https://${url.hostname}`;
		path = url.pathname;
	} else {
		const match = /^(?:[^@/]+@)?([^:/]+):(.+)$/.exec(trimmed);
		if (!match?.[1] || !match[2]) return void 0;
		host = match[1];
		keys = [host.toLowerCase()];
		web = `https://${host.toLowerCase()}`;
		path = match[2];
	}
	host = host.toLowerCase();
	const forge = keys.map((key) => forges[key]).find(Boolean);
	if (!forge) return void 0;
	const segments = path.split("/").filter(Boolean);
	if (segments.length < 2) return void 0;
	const repo = segments[segments.length - 1] ?? "";
	const owner = segments.slice(0, -1).join("/");
	return {
		name,
		forge,
		host,
		owner,
		repo,
		web: `${web}/${owner}/${repo}`
	};
};
/** `config` holds `remote.<name>.url <url>` lines, as `git config --get-regexp` prints them. */
const chooseRemote = (config, branchRemote, forges = FORGES) => {
	const remotes = /* @__PURE__ */ new Map();
	for (const line of config.split("\n")) {
		const match = /^remote\.(.+)\.url\s+(.+)$/.exec(line.trim());
		if (!match?.[1] || !match[2] || remotes.has(match[1])) continue;
		const remote = parseRemote(match[1], match[2], forges);
		if (remote) remotes.set(remote.name, remote);
	}
	const supported = [...remotes.values()];
	return (branchRemote && branchRemote !== "." ? remotes.get(branchRemote) : void 0) ?? remotes.get("origin") ?? (supported.length === 1 ? supported[0] : void 0);
};
/** The names of every remote in `remote.<name>.url` lines, supported or not. */
const remoteNames = (config) => {
	const names = /* @__PURE__ */ new Set();
	for (const line of config.split("\n")) {
		const match = /^remote\.(.+)\.url\s+(.+)$/.exec(line.trim());
		if (match?.[1]) names.add(match[1]);
	}
	return [...names];
};
/**
* The branch's name on the remote the links go to, when it tracks one there under another name
* (`wip` on `origin/feature/real-name`); undefined for any other upstream. A remote's name may hold
* a `/`, so the longest configured name the upstream starts with is the remote.
*/
function upstreamBranch(status, remote, names = []) {
	const ref = status.upstreamRef;
	if (!ref) return void 0;
	const owner = [...names, remote.name].filter((name) => ref.startsWith(`${name}/`)).sort((a, b) => b.length - a.length)[0];
	return owner === remote.name && ref.length > owner.length + 1 ? ref.slice(owner.length + 1) : void 0;
}
/** A branch name as URL path segments, so a `#` or a space still links. */
const segment = (text) => text.split("/").map(encodeURIComponent).join("/");
const branchUrl = (remote, branch) => {
	const leaf = segment(branch);
	switch (remote.forge) {
		case "github": return `${remote.web}/tree/${leaf}`;
		case "gitlab": return `${remote.web}/-/tree/${leaf}`;
		case "codeberg": return `${remote.web}/src/branch/${leaf}`;
	}
};
const commitUrl = (remote, sha) => remote.forge === "gitlab" ? `${remote.web}/-/commit/${sha}` : `${remote.web}/commit/${sha}`;
const compareUrl = (remote, base, branch) => `${remote.web}/compare/${segment(base)}...${segment(branch)}?expand=1`;
const gitMenu = ({ status, remote, base, pr, remoteNames: names }) => {
	const { branch } = status;
	const found = typeof pr === "object" ? pr : null;
	const onRemote = branch && remote ? upstreamBranch(status, remote, names) ?? branch : branch;
	const noRemote = "no supported remote";
	const rows = [remote ? {
		id: "repo",
		label: "Open repository",
		description: remote.host,
		action: {
			kind: "url",
			url: remote.web
		}
	} : {
		id: "repo",
		label: "Open repository",
		unavailable: noRemote
	}];
	if (branch) rows.push({
		id: "branch",
		label: "Open branch",
		unavailable: remote ? void 0 : noRemote,
		action: remote ? {
			kind: "url",
			url: branchUrl(remote, onRemote ?? branch)
		} : void 0
	});
	else {
		const sha = status.oid || "HEAD";
		rows.push({
			id: "commit",
			label: `Open commit ${sha.slice(0, SHORT_SHA)}`,
			unavailable: remote ? void 0 : noRemote,
			action: remote ? {
				kind: "url",
				url: commitUrl(remote, sha)
			} : void 0
		});
	}
	if (found) rows.push({
		id: "pr",
		label: `Open pull request #${found.number}`,
		description: found.state,
		action: {
			kind: "url",
			url: found.url
		}
	});
	const create = found && (found.state === "merged" || found.state === "closed") ? "Create new pull request" : "Create pull request";
	const blocked = !remote ? noRemote : remote.forge !== "github" ? "GitHub only" : !branch ? "detached HEAD" : found && (found.state === "open" || found.state === "draft") ? `PR #${found.number} is open` : !status.upstream ? "push the branch first" : pr === "no-gh" ? "gh not installed" : pr === "unknown" ? "gh could not say" : void 0;
	rows.push(blocked || !remote || !branch ? {
		id: "create",
		label: create,
		unavailable: blocked
	} : {
		id: "create",
		label: create,
		description: `into ${base}`,
		action: {
			kind: "url",
			url: compareUrl(remote, base, onRemote ?? branch)
		}
	});
	rows.push(branch ? {
		id: "copy",
		label: "Copy branch name",
		action: {
			kind: "copy",
			text: branch,
			what: "branch name"
		}
	} : {
		id: "copy",
		label: "Copy commit SHA",
		action: {
			kind: "copy",
			text: status.oid,
			what: "commit SHA"
		}
	});
	if (found) rows.push({
		id: "copy-pr",
		label: "Copy PR URL",
		action: {
			kind: "copy",
			text: found.url,
			what: "pull request URL"
		}
	});
	const preferred = found ? "pr" : !remote ? "repo" : branch ? "branch" : "commit";
	return {
		kind: "git",
		title: "Git",
		context: remote ? `${remote.owner}/${remote.repo}` : void 0,
		rows,
		preferred
	};
};
const folderMenu = (cwd, offered) => ({
	kind: "folder",
	title: "Open folder",
	rows: [...offered.map(({ app, argv, cwd: from, unavailable }) => argv ? {
		id: app.id,
		label: app.label,
		action: {
			kind: "launch",
			argv,
			cwd: from
		}
	} : {
		id: app.id,
		label: app.label,
		unavailable: unavailable ?? "not installed"
	}), {
		id: "copy",
		label: "Copy path",
		action: {
			kind: "copy",
			text: cwd,
			what: "path"
		}
	}],
	preferred: offered.find((choice) => choice.argv)?.app.id
});

// src/lib/gather.ts
/**
* What both halves do to fill a menu and to carry a press out, over a `Host` that runs the
* commands, reads `open.json` and talks to the person. Pure: the Claude mod's host is the engine,
* pi's is node, and the commands, their order and the words said are the same in both.
*/
/** How long an app's readiness check may take. */
const READY_TIMEOUT_MS = 1500;
const TITLES = {
	git: "Git",
	folder: "Open folder"
};
/** One read-only git command; anything it refuses is an empty answer. */
const git = async (host, cwd, args) => {
	const r = await host.run([
		"git",
		"--no-optional-locks",
		"-C",
		cwd,
		...args
	], { timeoutMs: GIT_TIMEOUT_MS });
	return r?.exitCode === 0 ? r.stdout.trim() : "";
};
/**
* Whether `gh` is on the session's `PATH`. The shared `run` answers nothing both for a program
* that cannot start and for one that ran out of time, so a `gh` that said nothing is told apart
* here: one that is installed could not say, one that is not is not installed.
*/
const ghInstalled = async (host) => (await host.run([
	"sh",
	"-c",
	"command -v -- \"$1\" >/dev/null 2>&1",
	"sh",
	"gh"
], { timeoutMs: GIT_TIMEOUT_MS }))?.exitCode === 0;
/** The remote's default branch, then the local main/master refs, then `main`. */
async function defaultBranch(host, cwd, remote) {
	const head = await git(host, cwd, [
		"symbolic-ref",
		"--quiet",
		"--short",
		`refs/remotes/${remote}/HEAD`
	]);
	if (head.startsWith(`${remote}/`)) return head.slice(remote.length + 1);
	for (const candidate of ["main", "master"]) {
		const ref = `refs/remotes/${remote}/${candidate}`;
		if (await git(host, cwd, [
			"rev-parse",
			"--verify",
			"--quiet",
			ref
		])) return candidate;
	}
	return "main";
}
/** The loading `@agents/launch` does, over this host: `open.json` is read through it. */
const loaderOf = (host) => ({
	run: (argv, timeoutMs) => host.run(argv, { timeoutMs }),
	config: () => openConfig(host)
});
/**
* `open.json` read, the session probed and each installed app's `ready` check run: the steps
* `@agents/launch` keeps in order, with the probe getting the time git does and a check less.
*/
const loadApps = (host) => loadApps$1(loaderOf(host), {
	probeMs: GIT_TIMEOUT_MS,
	readyMs: READY_TIMEOUT_MS
});
const report = (host, problems) => {
	if (problems.length) host.report(problems);
};
async function buildGit(host, cwd) {
	const run = (argv, { cwd, timeoutMs }) => host.run(argv, {
		timeoutMs,
		...cwd ? { cwd } : {}
	});
	const reading = await gatherGit(run, cwd, { untracked: false });
	if (reading.kind === "silent") return {
		kind: "git",
		title: TITLES.git,
		rows: [],
		error: "Git did not answer."
	};
	if (reading.kind === "none") return {
		kind: "git",
		title: TITLES.git,
		rows: [],
		error: "Not a git repository."
	};
	const status = reading.state;
	const branch = status.branch;
	const [config, branchRemote, mergeBase, found, apps] = await Promise.all([
		git(host, cwd, [
			"config",
			"--get-regexp",
			"^remote\\..*\\.url$"
		]),
		branch ? git(host, cwd, [
			"config",
			"--get",
			`branch.${branch}.remote`
		]) : "",
		branch ? git(host, cwd, [
			"config",
			"--get",
			`branch.${branch}.gh-merge-base`
		]) : "",
		lookupPr(run, cwd, status),
		loadApps(host)
	]);
	const pr = found.status === "silent" ? await ghInstalled(host) ? "unknown" : "no-gh" : found.status === "failed" ? "unknown" : found.pr;
	const { forges, problems } = forgesOf(apps.config.forges);
	report(host, [...apps.config.problems, ...problems]);
	const remote = chooseRemote(config, branchRemote, forges);
	const base = mergeBase || (remote ? await defaultBranch(host, cwd, remote.name) : "main");
	return gitMenu({
		status,
		remote,
		base,
		pr,
		remoteNames: remoteNames(config)
	});
}
async function buildFolder(host, cwd) {
	const { config, installed } = await loadApps(host);
	report(host, config.problems);
	return folderMenu(cwd, choices(config.apps, installed, {
		kind: "dir",
		dir: cwd
	}));
}
/** The command that opens a link: the first installed app that takes one. */
async function browse(host, url) {
	const { config, installed } = await loadApps(host);
	return preferred(choices(config.apps, installed, {
		kind: "url",
		url
	}))?.argv;
}
/**
* Carries a row's press out and says how it went.
* @returns Whether the menu closes: it stays for a row that cannot run, so the person reads why.
*/
async function pressRow(host, row) {
	if (!row.action) {
		host.say(`${row.label}: ${row.unavailable ?? "not available"}`, "info");
		return "stay";
	}
	const action = row.action;
	if (action.kind === "command") {
		if (host.runCommand?.(action.command)) return "close";
		host.say(`No /${action.command} plugin is installed`, "warning");
		return "stay";
	}
	if (action.kind === "copy") {
		const r = await host.copy(action.text);
		if (r.isCopied) host.say(`Copied the ${action.what}`, "info");
		else host.say(`Couldn't copy: ${r.reason}`, "warning");
		return "close";
	}
	const argv = action.kind === "url" ? await browse(host, action.url) : action.argv;
	if (!argv) {
		host.say(`No ${BROWSER} app is installed to open the link`, "warning");
		return "stay";
	}
	const cwd = action.kind === "launch" ? action.cwd : void 0;
	if (!await host.start(argv, cwd)) host.say(`Couldn't start ${argv[0]}`, "warning");
	return "close";
}
/**
* The menu as plain text, for where no menu can be drawn: each row with its number, its note, and
* what a press would open, copy or start, or why it cannot.
*/
function menuText(m) {
	const head = m.context ? `${m.title}: ${m.context}` : m.title;
	if (m.error) return `${head}\n${m.error}`;
	return [head, ...(m.rows ?? []).map((row, i) => {
		const what = !row.action ? `unavailable, ${row.unavailable ?? "not available"}` : row.action.kind === "url" ? row.action.url : row.action.kind === "copy" ? row.action.text : row.action.kind === "command" ? `runs /${row.action.command}` : row.action.argv.join(" ");
		const note = row.action && row.description ? ` (${row.description})` : "";
		return `${i + 1}. ${row.label}${note}: ${what}`;
	})].join("\n");
}

// src/agy/mcp.ts
/**
* Stdio MCP server exposing `open_checkout` and `git_links` to Antigravity.
*/
function start(argv, cwd) {
	const [file, ...args] = argv;
	if (!file) return Promise.resolve(false);
	return new Promise((resolve) => {
		try {
			const child = spawn(file, args, {
				cwd,
				detached: true,
				stdio: "ignore"
			});
			child.once("error", () => resolve(false));
			child.once("spawn", () => {
				child.unref();
				resolve(true);
			});
		} catch {
			resolve(false);
		}
	});
}
function makeHost(messages) {
	return {
		...nodeHost(),
		report(problems) {
			for (const p of problems) messages.push(`open.json: ${p}`);
		},
		async copy(text) {
			messages.push(text);
			return { isCopied: true };
		},
		start,
		say(text) {
			messages.push(text);
		}
	};
}
const cwdOf = (args) => typeof args.cwd === "string" && args.cwd ? args.cwd : process.cwd();
serveMcpStdio({
	info: {
		name: "open",
		version: "0.0.2"
	},
	tools: [{
		name: "open_checkout",
		description: "List apps that can open a checkout directory, or launch one by id or label.",
		inputSchema: {
			type: "object",
			properties: {
				cwd: {
					type: "string",
					description: "Optional checkout directory."
				},
				app: {
					type: "string",
					description: "Optional app id or label to launch immediately."
				}
			}
		},
		async execute(args) {
			const messages = [];
			const host = makeHost(messages);
			const menu = await buildFolder(host, cwdOf(args));
			const app = typeof args.app === "string" ? args.app.trim().toLowerCase() : "";
			if (!app) {
				const prefix = messages.length ? `${messages.join("\n")}\n\n` : "";
				return textResult(`${prefix}${menuText(menu)}`);
			}
			const row = (menu.rows ?? []).find((r) => r.id.toLowerCase() === app || r.label.toLowerCase() === app);
			if (!row) return errorResult(`Unknown app "${args.app}".\n${menuText(menu)}`);
			await pressRow(host, row);
			return textResult(messages.join("\n") || `Opened ${row.label}.`);
		}
	}, {
		name: "git_links",
		description: "List forge links (repository, branch, commit, PR) for a git checkout, or open one by id or label.",
		inputSchema: {
			type: "object",
			properties: {
				cwd: {
					type: "string",
					description: "Optional repository directory."
				},
				target: {
					type: "string",
					description: "Optional row id or label to open/copy immediately."
				}
			}
		},
		async execute(args) {
			const messages = [];
			const host = makeHost(messages);
			const menu = await buildGit(host, cwdOf(args));
			const target = typeof args.target === "string" ? args.target.trim().toLowerCase() : "";
			if (!target) {
				const prefix = messages.length ? `${messages.join("\n")}\n\n` : "";
				return textResult(`${prefix}${menuText(menu)}`);
			}
			const row = (menu.rows ?? []).find((r) => r.id.toLowerCase() === target || r.label.toLowerCase() === target);
			if (!row) return errorResult(`Unknown link "${args.target}".\n${menuText(menu)}`);
			await pressRow(host, row);
			return textResult(messages.join("\n") || `Opened ${row.label}.`);
		}
	}]
});

export {  };