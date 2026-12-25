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
/** Claude Code's agent statuses, as the label's states. */
const CLAUDE_STATES = {
	pending: "working",
	running: "working",
	waiting: "waiting",
	idle: "idle",
	completed: "idle",
	failed: "failed",
	killed: "interrupted"
};
/**
* Claude Code's subagents and teammates, oldest first. `label` is the agent's latest progress
* summary, or its description when it has none: only a summary that differs is what it is doing.
*/
function claudeChildren(agents) {
	return [...agents].filter((a) => typeof a.id === "string" && a.id && Object.hasOwn(CLAUDE_STATES, a.status)).sort((a, b) => (a.startTime ?? 0) - (b.startTime ?? 0)).map((a) => {
		const task = a.description ?? "";
		const label = a.label ?? "";
		return {
			id: a.id,
			name: a.name || task || a.type || a.id,
			state: CLAUDE_STATES[a.status],
			task,
			doing: label && label !== task ? label.split("\n").find((l) => l.trim()) ?? "" : "",
			model: a.model ?? "",
			cwd: a.cwd ?? ""
		};
	});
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

// src/claude.ts
const APP = "claude-code";
const QUESTION = "AskUserQuestion";
/** How often the subagents are read again while one of them works: their progress moves. */
const POLL_MS = 3e3;
let bridge;
let ask;
let stopPoll;
let reading;
/** Whether an agent started or stopped since the read under way listed them. */
let isStale = false;
/** Reads the agents again and replaces the label; polls while one of them works. */
function readChildren($) {
	isStale = true;
	reading ??= (async () => {
		try {
			let children = [];
			while (isStale) {
				isStale = false;
				children = claudeChildren(await $.agent.list());
				if (!bridge) return;
				await bridge.children(children);
			}
			if (!bridge) return;
			const working = children.some((c) => c.state === "working");
			if (working && !stopPoll) {
				const timer = $.clock.every(POLL_MS, () => void readChildren($));
				stopPoll = () => timer.cancel();
			}
			if (!working && stopPoll) {
				stopPoll();
				stopPoll = void 0;
			}
		} catch (error) {
			$.ui.log(`herdr-bridge: subagents not read: ${String(error)}`, { to: "debug" });
		} finally {
			reading = void 0;
		}
	})();
	return reading;
}
/** Starts the bridge if this is a person's Claude Code in a Herdr terminal with `hc` to run. */
async function connect($, e) {
	if (bridge || !e.isInteractive || e.surface !== "terminal") return;
	const terminal = await $.env.get("HC_TERMINAL_ID");
	if (!terminal) return;
	const hc = await $.env.get("HERDR_HC") || "hc";
	const probe = await $.process.run([hc, "--version"], { timeoutMs: 5e3 }).catch(() => null);
	if (!probe || probe.exitCode !== 0) {
		$.ui.log("herdr-bridge: inside Herdr, but `hc` does not run; nothing is told", { to: "debug" });
		return;
	}
	const labeler = createLabeler({
		terminal,
		run: async (args) => {
			const result = await $.process.run([hc, ...args], { timeoutMs: 5e3 });
			if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `hc: ${result.exitCode}`);
		},
		onError: (error) => $.ui.log(`herdr-bridge: ${String(error)}`, { to: "debug" })
	});
	bridge = createBridge({
		app: APP,
		labeler
	});
	ask = createAskLabel({
		labeler,
		tool: QUESTION
	});
	await bridge.start(await $.session.id().catch(() => null));
}
async function disconnect() {
	stopPoll?.();
	stopPoll = void 0;
	const old = bridge;
	bridge = void 0;
	ask = void 0;
	await old?.end();
}
const register = (on) => {
	on("session.start", async ($, e, next) => {
		const started = await next(e);
		await connect($, e).catch((error) => $.ui.log(`herdr-bridge: not started: ${String(error)}`, { to: "debug" }));
		return started;
	});
	on("classic.SessionStart", async (_$, e, next) => {
		const result = await next(e);
		await bridge?.session(e.session_id);
		return result;
	});
	on("session.end", async (_$, e, next) => {
		if (e.reason === "clear" || e.reason === "resume") await bridge?.end();
		else await disconnect();
		return next(e);
	});
	on("tool.call", { tool: QUESTION }, async (_$, e, next) => {
		await ask?.start(e.tool_use_id, e.tool, e);
		try {
			return await next(e);
		} finally {
			await ask?.end(e.tool_use_id, e.tool);
		}
	});
	on("classic.SubagentStart", async ($, e, next) => {
		const result = await next(e);
		readChildren($);
		return result;
	});
	on("classic.SubagentStop", async ($, e, next) => {
		const result = await next(e);
		readChildren($);
		return result;
	});
	on("turn.start", async ($, e, next) => {
		readChildren($);
		return next(e);
	});
	on("turn.complete", async ($, e, next) => {
		const result = await next(e);
		readChildren($);
		return result;
	});
};

export { register };