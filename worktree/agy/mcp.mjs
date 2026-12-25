import { createInterface } from "node:readline";
import { execFile } from "node:child_process";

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

// src/lib/wt.ts
/** How long `wt new` may take: it may fetch origin and copy `.worktreeinclude` paths. */
const WT_TIMEOUT = 12e4;
/** The folder `wt new` printed: its last line on stdout (its progress goes to stderr), absolute. */
const printedPath = (stdout) => {
	const path = stdout.trim().split("\n").at(-1)?.trim();
	return path && path.startsWith("/") ? path : void 0;
};
/** Why a name or base that starts with `-` can't go to `wt` (it would be read as an option), if it does. */
function leadingDash(name, base) {
	for (const [what, value] of [["name", name], ["base", base]]) if (value?.startsWith("-")) return `The worktree ${what} can't start with "-": ${value}`;
}
/**
* Opens the worktree `name` with `wt new <name> [base]` in `cwd`, then reads the branch the printed
* folder holds. The branch is compared with `name` as asked: `wt new feat/x` makes the folder
* `feat-x` on branch `feat/x`, which matches.
*/
async function newWorktree(run, { name, base, cwd }) {
	const init = (at) => ({
		...at ? { cwd: at } : {},
		timeoutMs: WT_TIMEOUT
	});
	const made = await run([
		"wt",
		"new",
		name,
		...base ? [base] : []
	], init(cwd));
	if (!made) return { failed: { stderr: "" } };
	if (made.exitCode !== 0) return { failed: {
		stderr: made.stderr.trim(),
		exitCode: made.exitCode
	} };
	const path = printedPath(made.stdout);
	if (!path) return { failed: { stderr: `wt printed no absolute path: ${made.stdout.trim() || "(nothing)"}` } };
	const head = await run([
		"git",
		"symbolic-ref",
		"--short",
		"HEAD"
	], init(path));
	const branch = head?.exitCode === 0 ? head.stdout.trim() : void 0;
	return branch === name ? { path } : { mismatch: {
		path,
		branch: branch || void 0
	} };
}

// src/node.ts
/** `wt` and git as the shared helper runs them: a program that can't run answers exit -1 with why. */
const run = (argv, init) => new Promise((resolve) => execFile(argv[0], argv.slice(1), {
	cwd: init?.cwd,
	encoding: "utf8",
	timeout: init?.timeoutMs ?? 12e4
}, (error, stdout, stderr) => resolve({
	exitCode: !error ? 0 : typeof error.code === "number" ? error.code : -1,
	stdout,
	stderr: error && typeof error.code !== "number" ? stderr || error.message : stderr
})));

// src/agy/mcp.ts
/**
* Stdio MCP server exposing `wt_list`, `wt_new`, `wt_close`, and `wt_land` to Antigravity.
*/
const cwdOf = (args) => typeof args.cwd === "string" && args.cwd ? args.cwd : process.cwd();
serveMcpStdio({
	info: {
		name: "worktree",
		version: "0.5.0"
	},
	tools: [
		{
			name: "wt_list",
			description: "List git worktrees managed by wt in the repository.",
			inputSchema: {
				type: "object",
				properties: { cwd: {
					type: "string",
					description: "Optional repository directory."
				} }
			},
			async execute(args) {
				const res = await run(["wt", "list"], {
					cwd: cwdOf(args),
					timeoutMs: WT_TIMEOUT
				});
				if (!res) return errorResult("wt list did not answer");
				if (res.exitCode !== 0) return errorResult(res.stderr.trim() || "wt list failed");
				return textResult(res.stdout.trim() || "(no worktrees)");
			}
		},
		{
			name: "wt_new",
			description: "Create or reopen a git worktree via `wt new` and verify its folder holds the requested branch.",
			inputSchema: {
				type: "object",
				properties: {
					name: {
						type: "string",
						description: "Branch / worktree name."
					},
					base: {
						type: "string",
						description: "Optional base ref for a new worktree."
					},
					cwd: {
						type: "string",
						description: "Optional repository directory."
					}
				},
				required: ["name"]
			},
			async execute(args) {
				const name = typeof args.name === "string" ? args.name.trim() : "";
				const base = typeof args.base === "string" && args.base.trim() ? args.base.trim() : void 0;
				if (!name) return errorResult("name is required");
				const dash = leadingDash(name, base);
				if (dash) return errorResult(dash);
				const opened = await newWorktree(run, {
					name,
					base,
					cwd: cwdOf(args)
				});
				if ("path" in opened) return textResult(opened.path);
				if ("failed" in opened) return errorResult(opened.failed.stderr || "wt new failed");
				const { path, branch } = opened.mismatch;
				return errorResult(`The worktree ${path} ${branch ? `holds ${branch}` : "is on a detached HEAD"}, not ${name}`);
			}
		},
		{
			name: "wt_close",
			description: "Close a worktree with `wt close` (preserves uncommitted work on its branch rather than discarding it).",
			inputSchema: {
				type: "object",
				properties: {
					name: {
						type: "string",
						description: "Worktree name or path to close."
					},
					cwd: {
						type: "string",
						description: "Optional repository directory."
					}
				},
				required: ["name"]
			},
			async execute(args) {
				const name = typeof args.name === "string" ? args.name.trim() : "";
				if (!name) return errorResult("name is required");
				const dash = leadingDash(name);
				if (dash) return errorResult(dash);
				const res = await run([
					"wt",
					"close",
					name
				], {
					cwd: cwdOf(args),
					timeoutMs: WT_TIMEOUT
				});
				if (!res) return errorResult("wt close did not answer");
				if (res.exitCode !== 0) return errorResult(res.stderr.trim() || "wt close failed");
				return textResult(res.stdout.trim() || `Closed ${name}`);
			}
		},
		{
			name: "wt_land",
			description: "Land a worktree branch into the primary checkout with `wt land`.",
			inputSchema: {
				type: "object",
				properties: {
					name: {
						type: "string",
						description: "Worktree name to land."
					},
					cwd: {
						type: "string",
						description: "Optional primary checkout directory."
					}
				},
				required: ["name"]
			},
			async execute(args) {
				const name = typeof args.name === "string" ? args.name.trim() : "";
				if (!name) return errorResult("name is required");
				const dash = leadingDash(name);
				if (dash) return errorResult(dash);
				const res = await run([
					"wt",
					"land",
					name
				], {
					cwd: cwdOf(args),
					timeoutMs: WT_TIMEOUT
				});
				if (!res) return errorResult("wt land did not answer");
				if (res.exitCode !== 0) return errorResult(res.stderr.trim() || "wt land failed");
				return textResult(res.stdout.trim() || `Landed ${name}`);
			}
		}
	]
});

export {  };