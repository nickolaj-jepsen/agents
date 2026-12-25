import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";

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
const isRecord$1 = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// ../../packages/runtime/herdr/src/ask.ts
/** pi's tool (`plugins/questions`). */
const ASK_TOOL = "ask_user_question";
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
	const raw = isRecord$1(args) ? args.questions : void 0;
	if (!Array.isArray(raw)) return void 0;
	const questions = raw.slice(0, 4).map((q) => {
		const question = isRecord$1(q) ? q : {};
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
				const option = isRecord$1(o) ? o : {};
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

// src/lib/agents.ts
/**
* pi-agents' child lifecycle: the snapshots that package publishes on pi's event bus, read here so
* each child agent gets a row under pi's in Herdr's sidebar. This is the consumer's half of that
* protocol and imports nothing of pi-agents: a snapshot is checked whole before any of it is used.
* The states are the ones the children label carries (`@agents/herdr/labels.ts`).
*/
/** Channels pi-agents publishes its child lifecycle on, independent of its UI. */
const AGENTS_STATE_EVENT = "pi-agents:state";
const AGENTS_STATE_REQUEST_EVENT = "pi-agents:state:request";
const PROTOCOL = 1;
const isRecord = (value) => typeof value === "object" && value !== null;
const isAgent = (value) => isRecord(value) && typeof value.id === "string" && typeof value.name === "string" && typeof value.closed === "boolean" && isAgentState(value.state);
/** A whole snapshot, or `undefined`: a partial one would misstate a child. */
const parseSnapshot = (value) => {
	if (!isRecord(value) || value.protocol !== PROTOCOL) return void 0;
	if (typeof value.sessionId !== "string" || value.sessionId === "") return void 0;
	if (typeof value.instanceId !== "string" || value.instanceId === "") return void 0;
	if (typeof value.sequence !== "number" || !Number.isInteger(value.sequence)) return void 0;
	if (value.sequence < 1) return void 0;
	if (value.type !== "snapshot" && value.type !== "stopped") return void 0;
	if (!Array.isArray(value.agents) || !value.agents.every(isAgent)) return void 0;
	return value;
};
/**
* Orders one publisher's snapshots: each one accepted replaces the last, so an older one must not
* follow it. What a snapshot holds, `stopped` included, is the caller's to apply.
*/
const createAgentTracker = (sessionId = () => void 0) => {
	let instanceId;
	let sequence = 0;
	return { accept(value) {
		const snapshot = parseSnapshot(value);
		if (!snapshot) return false;
		const current = sessionId();
		if (current !== void 0 && snapshot.sessionId !== current) return false;
		if (snapshot.instanceId === instanceId) {
			if (snapshot.sequence <= sequence) return false;
		} else instanceId = snapshot.instanceId;
		sequence = snapshot.sequence;
		return true;
	} };
};

// src/lib/ask-label.ts
/**
* The agent's pending question, published as the `ASK` label on its own terminal, where Herdr's
* sidebar reads it and offers to answer. The value is `@agents/herdr/ask.ts`'s to write and to read;
* this keeps track of which call is in front.
*/
/** Publishes the pending question of `tool` as a label. Best effort: a failed `hc` is not the agent's problem. */
function createAskLabel(options) {
	const pending = /* @__PURE__ */ new Map();
	const label = (value) => options.labeler.set({ [ASK]: value });
	const front = () => [...pending.values()].at(-1) ?? "";
	return {
		start(id, name, args) {
			if (name !== options.tool) return;
			const value = askValue(id, args);
			if (!value) return;
			pending.delete(id);
			pending.set(id, value);
			return label(value);
		},
		end(id, name) {
			if (name !== options.tool || !pending.has(id)) return;
			const wasFront = [...pending.keys()].at(-1) === id;
			pending.delete(id);
			return wasFront ? label(front()) : void 0;
		},
		/** Remove whatever is there, even a label an earlier agent left, under either key. */
		clear() {
			pending.clear();
			return options.labeler.set({
				[ASK]: "",
				[LEGACY_ASK]: ""
			});
		}
	};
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

// src/lib/children.ts
/**
* When each child entered the state it is in, as this bridge first saw it there. A child keeps its
* time while its state holds, and the times of children no longer listed are forgotten.
*/
function createSince(now = Date.now) {
	const seen = /* @__PURE__ */ new Map();
	return (children) => {
		const ids = new Set(children.map((c) => c.id));
		for (const id of seen.keys()) if (!ids.has(id)) seen.delete(id);
		return children.map((c) => {
			const held = seen.get(c.id);
			if (held?.state === c.state) return {
				...c,
				since: held.at
			};
			const at = now();
			seen.set(c.id, {
				state: c.state,
				at
			});
			return {
				...c,
				since: at
			};
		});
	};
}
/** pi's open children, in the snapshot's order, with what their spawn calls said about them. */
function piChildren(snapshot, context) {
	if (!snapshot || snapshot.type === "stopped") return [];
	return snapshot.agents.filter((a) => !a.closed).map((a) => ({
		id: a.id,
		name: a.name,
		state: a.state,
		...context(a.id, a.name)
	}));
}

// src/lib/bridge.ts
/**
* What one agent tells Herdr about itself, whichever harness it runs in: the session in its
* terminal and its subagents. The question is `ask-label.ts`'s.
* Each is a label on the agent's own terminal (`@agents/herdr/labels.ts`); the harness half says
* when, and this says what.
*/
/** Every label a bridge writes: what it clears when its agent starts and when it ends. */
const ALL = {
	[ASK]: "",
	[LEGACY_ASK]: "",
	[CHILDREN]: "",
	[SESSION]: ""
};
function createBridge(options) {
	const { app, labeler } = options;
	const since = createSince(options.now);
	let count = 0;
	return {
		/** A session starts in the terminal: whatever an earlier agent left there goes. */
		start(sessionId) {
			return labeler.set({
				...ALL,
				[SESSION]: sessionValue(app, sessionId)
			});
		},
		/** The terminal now runs another session (`/clear`, `/resume`, a branch). */
		session(sessionId) {
			return labeler.set({ [SESSION]: sessionValue(app, sessionId) });
		},
		/** The subagents as they are now, all of them: the label is replaced whole. */
		children(list) {
			count = list.length;
			return labeler.set({ [CHILDREN]: childrenValue(app, since(list)) });
		},
		/** The agent is gone: nothing of it stays on the terminal. */
		end() {
			count = 0;
			return labeler.set(ALL);
		},
		status: () => ({
			children: count,
			lastError: labeler.lastError()
		})
	};
}

// src/lib/labeler.ts
/**
* The bridge's one way to tell Herdr anything: labels on the agent's own terminal, set with
* `hc label <terminal> <key>=<value>...`. Both halves use it. Writes go out one at a time and in
* order, and a value that did not change is not written again. When `hc` fails the agent carries on,
* and the next `set`, of any key, writes what failed as well.
*/
function createLabeler(options) {
	const written = /* @__PURE__ */ new Map();
	const failed = /* @__PURE__ */ new Map();
	let queue = Promise.resolve();
	let lastError;
	return {
		set(values) {
			const wanted = {
				...Object.fromEntries(failed),
				...values
			};
			failed.clear();
			const changed = Object.entries(wanted).filter(([key, value]) => written.get(key) !== value);
			if (!changed.length) return queue;
			for (const [key, value] of changed) written.set(key, value);
			const args = [
				"label",
				options.terminal,
				...changed.map(([k, v]) => labelArg(k, v))
			];
			queue = queue.then(() => options.run(args).then(() => {
				lastError = void 0;
			}, (error) => {
				for (const [key, value] of changed) {
					if (written.get(key) !== value) continue;
					written.delete(key);
					failed.set(key, value);
				}
				lastError = error instanceof Error ? error.message : String(error);
				options.onError?.(error);
			}), () => void 0);
			return queue;
		},
		lastError: () => lastError
	};
}

// src/pi/context.ts
const object = (v) => v !== null && typeof v === "object" ? v : {};
const array = (v) => Array.isArray(v) ? v : [];
const text = (v) => typeof v === "string" && v ? v : void 0;
/** Only public tool inputs/receipts; never read the durable agents' private DB. */
function createAgentContext(cwd) {
	const names = /* @__PURE__ */ new Map();
	const ids = /* @__PURE__ */ new Map();
	const pending = /* @__PURE__ */ new Map();
	const merge = (name, data) => {
		const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== void 0));
		names.set(name, {
			...names.get(name),
			...clean
		});
		return names.get(name);
	};
	const result = (toolCallId, toolName, value) => {
		const args = object(pending.get(toolCallId));
		pending.delete(toolCallId);
		const output = object(value);
		const receipt = object(object(output.details).receipt);
		const receipts = array(receipt.graphs).flatMap((g) => array(object(g).agents));
		const inputs = toolName === "agent_spawn" ? array(args.agents) : [];
		const live = array(object(output.structuredContent).agents);
		for (const [i, entry] of receipts.entries()) {
			const r = object(entry);
			const name = text(r.name);
			if (!name) continue;
			const input = receipts.length === inputs.length ? object(inputs[i]) : {};
			const context = merge(name, {
				task: (text(input.job) ?? text(r.job))?.slice(0, 8e3),
				model: text(r.model) ?? text(input.model),
				cwd: text(input.cwd) ? resolve(cwd, String(input.cwd)) : void 0
			});
			const agent = object(live[i]);
			if (agent.name === name && text(agent.id)) ids.set(String(agent.id), context);
		}
		for (const entry of array(receipt.agents)) {
			const r = object(entry);
			if (text(r.name)) merge(String(r.name), {
				task: text(r.job)?.slice(0, 8e3),
				model: text(r.model)
			});
		}
	};
	return {
		start(toolCallId, toolName, args) {
			if (toolName === "agent_spawn") pending.set(toolCallId, args);
		},
		result,
		get(id, name) {
			return {
				...ids.get(id),
				...names.get(name)
			};
		},
		restore(entries) {
			for (const entry of entries) {
				const message = object(object(entry).message);
				if (message.role === "assistant") for (const block of array(message.content)) {
					const call = object(block);
					if (call.type === "toolCall" && call.name === "agent_spawn" && text(call.id)) pending.set(String(call.id), call.arguments);
				}
				else if (message.role === "toolResult" && text(message.toolCallId)) result(String(message.toolCallId), String(message.toolName), message);
			}
			pending.clear();
		}
	};
}

// src/pi.ts
const exec = promisify(execFile);
/** How often a write that failed is tried again, and pi-agents asked for its state. */
const RETRY_MS = 5e3;
function herdr(pi) {
	let bridge;
	let context;
	let ask;
	let snapshot;
	let sessionId;
	let unsubscribe;
	let timer;
	const request = () => pi.events.emit(AGENTS_STATE_REQUEST_EVENT, { protocol: 1 });
	const publish = () => bridge?.children(piChildren(snapshot, (id, name) => context?.get(id, name) ?? {}));
	pi.on("session_start", async (_event, ctx) => {
		const terminal = process.env.HC_TERMINAL_ID;
		if (!terminal || ctx.mode !== "tui") return;
		const hc = process.env.HERDR_HC || process.env.PI_HERDR_HC || "hc";
		try {
			await exec(hc, ["--version"], { timeout: 5e3 });
		} catch {
			ctx.ui.notify("Herdr bridge disabled: hc is unavailable. Install it, then /reload.", "warning");
			return;
		}
		let warned = false;
		const labeler = createLabeler({
			terminal,
			run: (args) => exec(hc, args, {
				timeout: 5e3,
				maxBuffer: 1048576
			}),
			onError: () => {
				if (warned) return;
				warned = true;
				ctx.ui.notify("Herdr is not answering; pi carries on, and the sidebar catches up when it is back (/herdr for status).", "warning");
			}
		});
		sessionId = ctx.sessionManager.getSessionId();
		bridge = createBridge({
			app: "pi",
			labeler
		});
		ask = createAskLabel({
			labeler,
			tool: ASK_TOOL
		});
		bridge.start(sessionId);
		context = createAgentContext(ctx.cwd);
		context.restore(ctx.sessionManager.getBranch());
		const tracker = createAgentTracker(() => sessionId);
		unsubscribe = pi.events.on(AGENTS_STATE_EVENT, (value) => {
			if (!tracker.accept(value)) return;
			snapshot = parseSnapshot(value);
			publish();
		});
		request();
		timer = setInterval(() => {
			if (!bridge?.status().lastError) return;
			bridge.session(sessionId);
			request();
			publish();
		}, RETRY_MS);
		timer.unref();
	});
	pi.on("session_tree", (_event, ctx) => {
		if (!bridge) return;
		context = createAgentContext(ctx.cwd);
		context.restore(ctx.sessionManager.getBranch());
		request();
		publish();
	});
	pi.on("tool_execution_start", (event) => {
		ask?.start(event.toolCallId, event.toolName, event.args);
		context?.start(event.toolCallId, event.toolName, event.args);
	});
	pi.on("tool_execution_end", (event) => {
		ask?.end(event.toolCallId, event.toolName);
		context?.result(event.toolCallId, event.toolName, event.result);
		if (event.toolName === "agent_spawn") publish();
	});
	pi.registerCommand("herdr", {
		description: "Show what Herdr's sidebar is told; /herdr reconnect tells it again",
		handler: async (args, ctx) => {
			if (!bridge) {
				ctx.ui.notify("The Herdr bridge needs an interactive pi session inside Herdr. After switching, restart pi once to pick up its new package path.", "info");
				return;
			}
			if (args.trim() === "reconnect") {
				await bridge.session(sessionId);
				request();
				await publish();
			}
			const status = bridge.status();
			const n = status.children;
			ctx.ui.notify(`Herdr: ${n} ${n === 1 ? "subagent" : "subagents"} in the sidebar.${status.lastError ? " Herdr is not answering; retrying every few seconds." : " Connected."}`, status.lastError ? "warning" : "info");
		}
	});
	pi.on("session_shutdown", async () => {
		if (timer) clearInterval(timer);
		timer = void 0;
		unsubscribe?.();
		unsubscribe = void 0;
		const old = bridge;
		bridge = void 0;
		ask = void 0;
		context = void 0;
		snapshot = void 0;
		await old?.end();
	});
}

export { herdr as default };