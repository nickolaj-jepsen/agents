import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// ../../packages/runtime/agy/src/mcp-core.ts
const isRecord$1 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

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
	if (!isRecord$1(parsed)) return null;
	const toolCall = isRecord$1(parsed.toolCall) ? {
		...typeof parsed.toolCall.id === "string" ? { id: parsed.toolCall.id } : {},
		...typeof parsed.toolCall.name === "string" ? { name: parsed.toolCall.name } : {},
		...isRecord$1(parsed.toolCall.args) ? { args: parsed.toolCall.args } : {}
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

// ../../packages/runtime/agy/src/conversation.ts
/** Maps `ConversationService` `state.runState` to the Herdr child state vocabulary. */
function mapRunState(raw) {
	if (raw === "RUN_STATE_RUNNING") return "working";
	if (raw === "RUN_STATE_CANCELLING") return "interrupted";
	return "idle";
}
/** URL for a Connect HTTP+JSON `ConversationService` method. */
function conversationServiceUrl(address, method) {
	return `http://${address.replace(/^https?:\/\//, "").replace(/\/+$/, "")}/product.v1.ConversationService/${method}`;
}
/** Parses a `ListConversations` JSON response into child conversation summaries. */
function parseListConversations(raw) {
	if (!isRecord$1(raw) || !Array.isArray(raw.conversations)) return [];
	const out = [];
	for (const item of raw.conversations) {
		if (!isRecord$1(item) || typeof item.id !== "string" || !item.id) continue;
		const metadata = isRecord$1(item.metadata) ? item.metadata : {};
		const annotations = isRecord$1(item.annotations) ? item.annotations : {};
		const state = isRecord$1(item.state) ? item.state : {};
		const rawRunState = typeof state.runState === "string" ? state.runState : "RUN_STATE_IDLE";
		out.push({
			id: item.id,
			title: typeof annotations.title === "string" ? annotations.title : "",
			summary: typeof state.summary === "string" ? state.summary : "",
			runState: mapRunState(rawRunState),
			rawRunState,
			updateTime: typeof state.updateTime === "string" ? state.updateTime : "",
			parentConversationId: typeof metadata.parentConversationId === "string" ? metadata.parentConversationId : ""
		});
	}
	return out;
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
/**
* Lists child conversations started by `parentConversationId` via `ConversationService`.
* Returns `null` when LS env vars are unavailable or the request fails/times out.
*/
async function listChildConversations(env, parentConversationId, timeoutMs = 1500) {
	const address = env.ANTIGRAVITY_LS_ADDRESS;
	const csrf = env.ANTIGRAVITY_CSRF_TOKEN;
	if (!address || !csrf || !parentConversationId) return null;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	timer.unref?.();
	try {
		const res = await fetch(conversationServiceUrl(address, "ListConversations"), {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"Connect-Protocol-Version": "1",
				"x-antigravity-csrf-token": csrf
			},
			body: JSON.stringify({
				parentConversationId,
				pageSize: 50,
				includeArchived: false
			}),
			signal: controller.signal
		});
		if (!res.ok) return null;
		const data = await res.json();
		return parseListConversations(data);
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}

// ../../packages/runtime/herdr/src/labels.ts
/**
* The labels an agent's bridge (`plugins/herdr-bridge`, in pi and in Claude Code) sets on its own
* Herdr terminal, and Herdr's UI (`apps/herdr-ui`) reads. A label is the only channel between the
* two: the bridge runs `hc label <terminal> <key>=<value>`, and a mod reads `terminal.labels[key]`.
* Any program can label its own terminal, so a reader treats every value as untrusted text, and
* takes a value only from a terminal whose reported app is the one the value names.
*/
/** The pending question, as JSON (`ask.ts`); empty when there is none. */
const ASK = "agents.ask";
/**
* Where a pi bridge from before `ASK` wrote the question (it was born in the owner's NixOS
* configuration, `fireproof`). Read as well as `ASK`, and cleared with it, until no such pi runs.
*/
const LEGACY_ASK = "fireproof.pi-ask";
/** The agent's subagents, as JSON (`children.ts`); empty when it has none. */
const CHILDREN = "agents.children";
/** Which harness session runs in the terminal, as JSON (`session.ts`); empty once it has ended. */
const SESSION = "agents.session";
/** The OSC 7501 app name reported by Antigravity CLI (`agy`). */
const ANTIGRAVITY_APP = "antigravity";
/** The states a subagent can be in, as `CHILDREN` holds them. */
const AGENT_STATES = [
	"working",
	"waiting",
	"idle",
	"failed",
	"interrupted",
	"skipped"
];
/** Whether a string is one of the states. Not `in`: `"constructor"` is no state. */
const isAgentState = (value) => typeof value === "string" && AGENT_STATES.includes(value);
/** `key=value`, as `hc label` and `hc run --label` take it. */
const labelArg = (key, value) => `${key}=${value}`;

// ../../packages/runtime/herdr/src/text.ts
/**
* Text a model or a terminal wrote, made safe to put in a label and to draw: the one sanitiser every
* value of this package goes through, at both ends.
*/
/**
* Control characters, every format character (zero-width, bidi, soft hyphen, tags…), the line and
* paragraph separators, and the fillers that draw as blanks: all become spaces.
*/
const UNSAFE = /[\x00-\x1f\x7f-\x9f\p{Cf}\p{Zl}\p{Zp}؜ᅟᅠ᠎⠀ㅤﾠ]/gu;
/** A string as plain one-line text: unsafe characters as spaces, trimmed, cut to `max`. */
const plainText = (v, max) => typeof v === "string" ? v.replace(UNSAFE, " ").trim().slice(0, max) : "";
/** What a writer keeps of a string: unsafe characters as spaces, cut to `max`, not trimmed. */
const written = (v, max) => typeof v === "string" ? v.replace(UNSAFE, " ").slice(0, max) : "";
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// ../../packages/runtime/herdr/src/ask.ts
/** The value's version: a reader takes this one and no other. */
const ASK_VERSION = 1;
/** How many questions a value holds, and how many options a question. */
const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 4;
/** The longest string of each kind: the writer cuts to these, and a longer one was not written by it. */
const ASK_CAPS = {
	id: 200,
	header: 200,
	label: 200,
	question: 2e3,
	description: 1e3
};
/**
* The label value of one question call (`ASK_TOOLS`), or nothing if its input has no questions.
* A label holds 100 KB, so the caps only bound the noise.
*/
function askValue(id, args) {
	const raw = isRecord(args) ? args.questions : void 0;
	if (!Array.isArray(raw)) return void 0;
	const questions = raw.slice(0, 4).map((q) => {
		const question = isRecord(q) ? q : {};
		const options = Array.isArray(question.options) ? question.options.slice(0, 4) : [];
		return {
			header: written(question.header, ASK_CAPS.header),
			question: written(question.question, ASK_CAPS.question),
			multi: question.multiSelect === true || question.is_multi_select === true,
			options: options.map((o) => {
				if (typeof o === "string") return {
					label: written(o, ASK_CAPS.label),
					description: ""
				};
				const option = isRecord(o) ? o : {};
				return {
					label: written(option.label, ASK_CAPS.label),
					description: written(option.description, ASK_CAPS.description)
				};
			})
		};
	});
	if (!questions.length) return void 0;
	return JSON.stringify({
		v: 1,
		id: written(id, ASK_CAPS.id),
		questions
	});
}

// ../../packages/runtime/herdr/src/children.ts
/**
* An agent's subagents as the value of the `CHILDREN` label on its own terminal: what the bridge
* writes (`childrenValue`) and what Herdr's sidebar reads back (`readChildren`) to draw a row for
* each under the agent's own. pi's children (`pi-agents`) and Claude Code's (`$.agent.list()`) are
* mapped to the same fields by their bridge.
*
* One label for the whole list, replaced on every change: no terminal or process per child, nothing
* to end when a child goes, and a reader holds no state. The value names the app that wrote it, and
* a reader takes it only from a terminal that reports that app, so a label an agent left behind when
* it died is not read under the next program in that terminal.
*/
const CHILDREN_VERSION = 1;
/** The most children a value holds: the first ones given, which the writer orders. */
const MAX_CHILDREN = 24;
/** The longest string of each kind: the writer cuts to these, and a longer one was not written by it. */
const CHILD_CAPS = {
	app: 40,
	id: 200,
	name: 160,
	task: 600,
	doing: 300,
	model: 120,
	cwd: 600
};
/**
* The label value for these children, or `""` (which clears the label) when there are none.
* Children past `MAX_CHILDREN` are left out, and `more` says how many.
*/
function childrenValue(app, children) {
	const kept = children.filter((c) => typeof c.id === "string" && c.id && isAgentState(c.state));
	if (!kept.length) return "";
	const list = kept.slice(0, 24).map((c) => ({
		id: plainText(c.id, CHILD_CAPS.id),
		name: plainText(c.name, CHILD_CAPS.name) || plainText(c.id, CHILD_CAPS.name),
		state: c.state,
		task: plainText(c.task, CHILD_CAPS.task),
		doing: plainText(c.doing, CHILD_CAPS.doing),
		model: plainText(c.model, CHILD_CAPS.model),
		cwd: plainText(c.cwd, CHILD_CAPS.cwd),
		since: typeof c.since === "number" && Number.isFinite(c.since) ? Math.round(c.since) : null
	}));
	return JSON.stringify({
		v: 1,
		app: plainText(app, CHILD_CAPS.app),
		children: list,
		more: kept.length - list.length
	});
}

// ../../packages/runtime/herdr/src/session.ts
/**
* Which harness session runs in a terminal, as the value of the `SESSION` label: the bridge writes
* it when the session starts or changes (`/clear`, `/resume`) and empties it when the session ends.
* The sessions the updates tool knows (`agents status`) are joined to Herdr's terminals by it, so a
* reload can be asked of the session in a terminal by the terminal's address.
*/
const SESSION_VERSION = 1;
const SESSION_CAPS = {
	app: 40,
	id: 200
};
/** The label value for `app`'s session `id`, or `""` (which clears the label) without an id. */
function sessionValue(app, id) {
	const session = plainText(id, SESSION_CAPS.id);
	if (!session) return "";
	return JSON.stringify({
		v: 1,
		app: plainText(app, SESSION_CAPS.app),
		id: session
	});
}

// src/lib/agy-children.ts
/** Converts `ConversationService` child records into Herdr `ChildInput[]`. */
function agyChildrenFromConversations(conversations) {
	return [...conversations].sort((a, b) => a.updateTime < b.updateTime ? -1 : a.updateTime > b.updateTime ? 1 : 0).map((c) => {
		const parsed = c.updateTime ? Date.parse(c.updateTime) : NaN;
		return {
			id: c.id,
			name: c.title || c.summary || c.id,
			state: c.runState,
			task: c.summary || c.title,
			doing: c.runState === "working" ? c.summary : "",
			model: "",
			cwd: "",
			since: Number.isFinite(parsed) ? parsed : null
		};
	});
}
/** Updates a fallback tracked child map for a `PreToolUse` / `PostToolUse` subagent call. */
function trackAgyToolEvent(current, event) {
	const list = [...current];
	if (event.name === "manage_subagents") {
		const action = typeof event.args.Action === "string" ? event.args.Action : "";
		if (event.phase === "post" && action === "kill_all") return list.map((c) => c.state === "working" ? {
			...c,
			state: "interrupted"
		} : c);
		return list;
	}
	if (event.name === "invoke_subagent") {
		const role = typeof event.args.Role === "string" ? event.args.Role : "";
		const prompt = typeof event.args.Prompt === "string" ? event.args.Prompt : "";
		const model = typeof event.args.Model === "string" ? event.args.Model : "";
		const id = event.id || role || `sub-${event.now}`;
		const idx = list.findIndex((c) => c.id === id);
		if (event.phase === "pre") {
			const entry = {
				id,
				name: role || "Subagent",
				state: "working",
				task: prompt,
				model,
				cwd: event.cwd,
				since: event.now
			};
			if (idx >= 0) list[idx] = entry;
			else list.push(entry);
		} else if (idx >= 0 && event.error) list[idx] = {
			...list[idx],
			state: "failed"
		};
		return list;
	}
	if (event.name === "swarm") {
		const action = typeof event.args.action === "string" ? event.args.action : "";
		const name = typeof event.args.name === "string" ? event.args.name : "";
		if (event.phase === "pre" && action === "add" && name) {
			const brief = typeof event.args.brief === "string" ? event.args.brief : "";
			const model = typeof event.args.model === "string" ? event.args.model : "";
			const entry = {
				id: `swarm:${name}`,
				name,
				state: "working",
				task: brief,
				model,
				cwd: event.cwd,
				since: event.now
			};
			const idx = list.findIndex((c) => c.id === entry.id);
			if (idx >= 0) list[idx] = entry;
			else list.push(entry);
		} else if (event.phase === "post" && action === "kill" && name) {
			const idx = list.findIndex((c) => c.id === `swarm:${name}`);
			if (idx >= 0) list[idx] = {
				...list[idx],
				state: "interrupted"
			};
		}
		return list;
	}
	return list;
}
/** Converts fallback tracked children into Herdr `ChildInput[]`. */
function agyChildrenFromTracked(tracked) {
	return tracked.map((c) => ({
		id: c.id,
		name: c.name,
		state: c.state,
		task: c.task,
		doing: "",
		model: c.model,
		cwd: c.cwd,
		since: c.since
	}));
}

// src/agy/hook.ts
/**
* Antigravity lifecycle hook for `herdr-bridge`.
* Updates `agents.session`, `agents.ask`, and `agents.children` on `HC_TERMINAL_ID`.
* Always fails open and prints `{}` on stdout.
*/
const exec = promisify(execFile);
const HC_TIMEOUT_MS = 2e3;
async function setLabels(hc, terminal, values) {
	const args = [
		"label",
		terminal,
		...Object.entries(values).map(([k, v]) => labelArg(k, v))
	];
	await exec(hc, args, { timeout: HC_TIMEOUT_MS }).catch(() => void 0);
}
const STATE_FILE = ".herdr-children.json";
const readTracked = (artifactDir) => {
	const parsed = readScratchJson(artifactDir, STATE_FILE);
	return Array.isArray(parsed) ? parsed : [];
};
async function publishChildren(hc, terminal, conversationId, artifactDir, fallback) {
	const live = await listChildConversations(process.env, conversationId);
	if (live !== null) {
		await setLabels(hc, terminal, { [CHILDREN]: childrenValue(ANTIGRAVITY_APP, agyChildrenFromConversations(live)) });
		return;
	}
	const tracked = fallback ?? readTracked(artifactDir);
	await setLabels(hc, terminal, { [CHILDREN]: childrenValue(ANTIGRAVITY_APP, agyChildrenFromTracked(tracked)) });
}
async function main() {
	const terminal = process.env.HC_TERMINAL_ID;
	if (!terminal) return writeHookStdout({});
	const input = await readHookStdin();
	if (!input) return writeHookStdout({});
	const hc = process.env.HERDR_HC || "hc";
	const event = input.hookEventName ?? "";
	const conversationId = input.conversationId ?? "";
	const toolName = input.toolCall?.name ?? "";
	const toolArgs = input.toolCall?.args ?? {};
	const artifactDir = input.artifactDirectoryPath;
	if (event === "SessionStart") {
		await setLabels(hc, terminal, {
			[ASK]: "",
			[LEGACY_ASK]: "",
			[CHILDREN]: "",
			[SESSION]: sessionValue(ANTIGRAVITY_APP, conversationId)
		});
		return writeHookStdout({});
	}
	if (event === "PreToolUse" && toolName === "ask_question") {
		const value = askValue(input.toolCall?.id || conversationId || "ask", toolArgs);
		if (value) await setLabels(hc, terminal, { [ASK]: value });
		return writeHookStdout({});
	}
	if (event === "PostToolUse" && toolName === "ask_question") {
		await setLabels(hc, terminal, {
			[ASK]: "",
			[LEGACY_ASK]: ""
		});
		return writeHookStdout({});
	}
	if ((event === "PreToolUse" || event === "PostToolUse") && (toolName === "invoke_subagent" || toolName === "manage_subagents" || toolName === "swarm" || toolName === "run_workflow")) {
		const tracked = trackAgyToolEvent(readTracked(artifactDir), {
			phase: event === "PreToolUse" ? "pre" : "post",
			id: input.toolCall?.id ?? "",
			name: toolName,
			args: toolArgs,
			cwd: hookCwd(input),
			error: input.error,
			now: Date.now()
		});
		writeScratchJson(artifactDir, STATE_FILE, tracked);
		await publishChildren(hc, terminal, conversationId, artifactDir, tracked);
		return writeHookStdout({});
	}
	if (event === "PreInvocation") {
		if (input.invocationNum === 0 && conversationId) await setLabels(hc, terminal, { [SESSION]: sessionValue(ANTIGRAVITY_APP, conversationId) });
		await publishChildren(hc, terminal, conversationId, artifactDir);
		return writeHookStdout({});
	}
	if (event === "Stop") {
		await setLabels(hc, terminal, {
			[ASK]: "",
			[LEGACY_ASK]: ""
		});
		await publishChildren(hc, terminal, conversationId, artifactDir);
		return writeHookStdout({});
	}
	return writeHookStdout({});
}
runHook(main);

export {  };