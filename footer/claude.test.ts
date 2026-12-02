import { expect, mock, test } from "claude-code/testing";

// src/claude.test.tsx
const CWD = "/work/orders-api";
const HOME = "/home/reader";
const MODEL = "claude-sonnet-5-5";
/** What the engine passes to a `ui.render` hook for the prompt's hint line. */
const HINT = {
	plugin: "footer",
	component: "PromptHint",
	requestId: "footer",
	props: {
		isDraft: false,
		isWorking: false,
		hint: "? for shortcuts"
	}
};
const gitStatus = [
	"# branch.oid 1111111111111111111111111111111111111111",
	"# branch.head feature/footer-row",
	""
].join("\n");
/** A session's figures, as `$.session.usage()` answers them: measured, or before the first reply. */
const USAGE = {
	startedAt: 0,
	context: {
		tokens: 6e4,
		window: 2e5,
		percent: 30
	},
	rateLimits: [],
	cost: { usd: .42 }
};
/**
* Everything the mod reads from its host, answered as a session would. A test that needs a host
* that refuses, or answers slowly, leaves that reading out and registers its own stub before the
* first call on `$`.
*/
function world(on, usage = USAGE, opts = {}) {
	const commands = [];
	const clock = mock.clock(on);
	mock.env(on, {
		HOME,
		...opts.env
	});
	if (!opts.ownCwd) on("session.cwd", () => ({ value: CWD }));
	if (!opts.ownModel) on("session.model", () => ({ value: MODEL }));
	on("session.usage", () => ({ value: usage }));
	on("process.run", () => ({ value: {
		exitCode: 0,
		stdout: gitStatus,
		stderr: "",
		isStdoutTruncated: false,
		isStderrTruncated: false
	} }));
	on("command.run", (_$, e) => {
		commands.push(e.command);
		return { value: void 0 };
	});
	on("session.start", () => ({ cwd: CWD }));
	return {
		commands,
		clock
	};
}
test("the row says the model, the effort and the checkout on the terminal", async ($, on) => {
	const { commands } = world(on);
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: MODEL
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: "feature/footer-row"
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /orders-api/
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /30% \/ 200k/
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /\$0\.42/
	})).toBeDefined();
	for (const [hit, command] of [
		["model", "model"],
		["path", "open"],
		["branch", "git"]
	]) {
		await ui.press({ key: hit });
		expect(commands.at(-1)).toBe(command);
	}
	expect(commands).toEqual([
		"model",
		"open",
		"git"
	]);
	await ui.unmount();
});
test("a turn's own report names the effort, and the chip opens the effort control", async ($, on) => {
	const { commands } = world(on);
	on("turn.step", async function* (_$, e) {
		yield {
			kind: "text",
			index: 0,
			text: "ok"
		};
		return {
			turnId: e.turnId,
			index: e.index,
			answer: "ok",
			toolUses: [],
			stopReason: "end_turn",
			usage: null
		};
	});
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const stream = $.turn.step({
		turnId: "t",
		index: 0,
		model: MODEL,
		effort: "medium",
		messageCount: 1
	});
	let step = await stream.next();
	while (step.done !== true) step = await stream.next();
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: /medium/
	})).toBeDefined();
	await ui.press({ key: "effort" });
	expect(commands).toEqual(["effort"]);
	await ui.unmount();
});
test("a subagent's request leaves the session's model and effort on the row", async ($, on) => {
	world(on);
	on("turn.step", async function* (_$, e) {
		yield {
			kind: "text",
			index: 0,
			text: "ok"
		};
		return {
			turnId: e.turnId,
			index: e.index,
			answer: "ok",
			toolUses: [],
			stopReason: "end_turn",
			usage: null
		};
	});
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const step = async (event) => {
		const stream = $.turn.step({
			turnId: "t",
			index: 0,
			messageCount: 1,
			...event
		});
		let next = await stream.next();
		while (next.done !== true) next = await stream.next();
	};
	await step({
		model: MODEL,
		effort: "high"
	});
	await step({
		model: "claude-haiku-5-5",
		effort: "medium",
		agentId: "worker"
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: MODEL
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /high/
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /haiku/
	})).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: /medium/
	})).toBeUndefined();
	await ui.unmount();
});
test("a conversation that ends takes its effort with it, and the next one's row says nothing stale", async ($, on) => {
	world(on);
	on("turn.step", async function* (_$, e) {
		yield {
			kind: "text",
			index: 0,
			text: "ok"
		};
		return {
			turnId: e.turnId,
			index: e.index,
			answer: "ok",
			toolUses: [],
			stopReason: "end_turn",
			usage: null
		};
	});
	on("session.end", (_$, e) => ({ sessionId: e.sessionId }));
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const step = async () => {
		const stream = $.turn.step({
			turnId: "t",
			index: 0,
			model: MODEL,
			effort: "medium",
			messageCount: 1
		});
		let next = await stream.next();
		while (next.done !== true) next = await stream.next();
	};
	await step();
	const before = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await before.find({
		type: "Text",
		text: /medium/
	})).toBeDefined();
	await before.unmount();
	await $.session.end({
		reason: "clear",
		sessionId: "ended"
	});
	const after = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await after.find({
		type: "Text",
		text: /medium/
	})).toBeUndefined();
	expect(await after.find({
		type: "Text",
		text: MODEL
	})).toBeDefined();
	expect(await after.find({
		type: "Text",
		text: "feature/footer-row"
	})).toBeDefined();
	await after.unmount();
});
test("the row holds its words at 70 columns, and the desktop app draws it too", async ($, on) => {
	world(on);
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	for (const [surface, columns, rows] of [[
		"terminal",
		70,
		24
	], [
		"desktop",
		160,
		45
	]]) {
		const ui = await $.ui.mount({
			...HINT,
			surface,
			viewport: {
				columns,
				rows
			}
		});
		expect(await ui.find({
			type: "Text",
			text: MODEL
		})).toBeDefined();
		expect(await ui.find({
			type: "Text",
			text: "feature/footer-row"
		})).toBeDefined();
		await ui.unmount();
	}
});
test("without a reading the row leaves the context and the cost out rather than zeroing them", async ($, on) => {
	world(on, {
		startedAt: 0,
		context: { window: 2e5 },
		rateLimits: []
	});
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: /% \/ 200k/
	})).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: /\$0/
	})).toBeUndefined();
	await ui.unmount();
});
/** A local wall clock for an instant, read through the platform's own formatting. */
const clockOf = (iso) => new Date(iso).toLocaleTimeString("en-GB", {
	hour: "2-digit",
	minute: "2-digit",
	hour12: false
});
test("the first frame comes before the session starts, and asks for the row itself", async ($, on) => {
	world(on);
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: "no model"
	})).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: MODEL
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /orders-api/
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: "feature/footer-row"
	})).toBeUndefined();
	await ui.unmount();
});
test("a session's own start redraws a row that was drawn before it", async ($, on) => {
	world(on, {
		startedAt: 0,
		context: { window: 2e5 },
		rateLimits: []
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: "feature/footer-row"
	})).toBeUndefined();
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	expect(await ui.find({
		type: "Text",
		text: MODEL
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: "feature/footer-row"
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /orders-api/
	})).toBeDefined();
	await ui.unmount();
});
test("a host that refuses a reading is asked again, and the row keeps what it had meanwhile", async ($, on) => {
	const { clock } = world(on, USAGE, { ownModel: true });
	let asked = 0;
	on("session.model", () => {
		asked += 1;
		return asked <= 2 ? { deny: "not ready" } : { value: MODEL };
	});
	const logged = [];
	on("ui.log", (_$, e) => {
		logged.push(e.text);
		return { value: void 0 };
	});
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: MODEL
	})).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: "feature/footer-row"
	})).toBeDefined();
	expect(logged.some((line) => line.includes("session.model refused"))).toBe(true);
	await ui.unmount();
	await clock.advance(2e3);
	const again = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await again.find({
		type: "Text",
		text: MODEL
	})).toBeDefined();
	await again.unmount();
});
test("a host that answers an empty model is asked again, so the row is not empty until a turn", async ($, on) => {
	const { clock } = world(on, USAGE, { ownModel: true });
	let asked = 0;
	on("session.model", () => ({ value: asked++ === 0 ? "" : MODEL }));
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: "no model"
	})).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: MODEL
	})).toBeUndefined();
	await ui.unmount();
	await clock.advance(2e3);
	const again = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await again.find({
		type: "Text",
		text: MODEL
	})).toBeDefined();
	await again.unmount();
});
test("the checkout is drawn from the start event's own cwd before the call answers", async ($, on) => {
	world(on, USAGE, { ownCwd: true });
	on("session.cwd", () => ({ deny: "not ready" }));
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: /orders-api/
	})).toBeDefined();
	await ui.unmount();
});
/** A usage report with a plan's windows, as `$.session.usage()` answers them. */
const planUsage = (rateLimits) => ({
	startedAt: 0,
	context: {
		tokens: 6e4,
		window: 2e5,
		percent: 30
	},
	rateLimits,
	cost: { usd: .42 }
});
/** A machine's own words: the same file Claude's native status line reads, named as it names it. */
const CONFIG_FILE = "/home/reader/.config/agents/footer.json";
const MACHINE = { CLAUDE_FOOTER_CONFIG: CONFIG_FILE };
/** What the named file holds: a document, or the text of one that does not parse. */
const documentFile = (on, document) => {
	on("fs.read", (_$, e) => {
		expect(e.path).toBe(CONFIG_FILE);
		return { value: typeof document === "string" ? document : JSON.stringify(document) };
	});
};
test("a configured profile leads the row, and a plan's windows warn at the configured fill", async ($, on) => {
	world(on, planUsage([{
		kind: "five_hour",
		percentUsed: 82.4,
		resetsAt: "2026-11-30T18:00:00Z"
	}, {
		kind: "seven_day",
		percentUsed: 70
	}]), { env: MACHINE });
	documentFile(on, {
		profile: "work",
		fast: true,
		limits: { warn: 70 }
	});
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: "work"
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: new RegExp(`5h 82% ↻${clockOf("2026-11-30T18:00:00Z")}`)
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: "7d 70%"
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /fast/
	})).toBeUndefined();
	await ui.unmount();
});
test("a window under the threshold, or a gateway's spend limit, draws no warning", async ($, on) => {
	world(on, planUsage([{
		kind: "five_hour",
		percentUsed: 69
	}, {
		kind: "spend_limit",
		percentUsed: 99
	}]), { env: MACHINE });
	documentFile(on, {
		profile: "work",
		limits: { warn: 70 }
	});
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: /5h /
	})).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: /99%/
	})).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: /7d /
	})).toBeUndefined();
	await ui.unmount();
});
test("a measured zero is drawn under a threshold of zero, and a window the host never sent is not", async ($, on) => {
	world(on, planUsage([{
		kind: "five_hour",
		percentUsed: 0
	}]), { env: MACHINE });
	documentFile(on, { limits: { warn: 0 } });
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: /^5h 0%/
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: /7d /
	})).toBeUndefined();
	await ui.unmount();
});
test("the neutral row says none of it when no machine names a document", async ($, on) => {
	world(on, planUsage([{
		kind: "five_hour",
		percentUsed: 95
	}]));
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: /5h /
	})).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: /^work$/
	})).toBeUndefined();
	await ui.unmount();
});
test("a document that does not parse costs the word it configures, and says so in the debug log", async ($, on) => {
	world(on, USAGE, { env: MACHINE });
	documentFile(on, "{\"profile\": \"work\", \"limits\": {\"warn\": 700}}");
	const logged = [];
	on("ui.log", (_$, e) => {
		logged.push(e.text);
		return { value: void 0 };
	});
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	const ui = await $.ui.mount({
		...HINT,
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	expect(await ui.find({
		type: "Text",
		text: "work"
	})).toBeDefined();
	expect(logged.some((line) => line.includes("limits.warn"))).toBe(true);
	expect(await ui.find({
		type: "Text",
		text: /% ↻|7d /
	})).toBeUndefined();
	await ui.unmount();
});
test("a badge the machine wrote as a long, unsafe word stays one bounded row", async ($, on) => {
	world(on, USAGE, { env: MACHINE });
	documentFile(on, { profile: `\u001b[2J\u0007${"a-very-long-profile ".repeat(20)}` });
	await $.session.start({
		surface: "terminal",
		isInteractive: true,
		cwd: CWD
	});
	for (const columns of [
		70,
		112,
		160,
		240
	]) {
		const ui = await $.ui.mount({
			...HINT,
			surface: "terminal",
			viewport: {
				columns,
				rows: 45
			}
		});
		const badge = await ui.find({
			type: "Text",
			text: /a-very-long-profile/
		});
		if (badge) expect(JSON.stringify(badge)).not.toContain("\\u001b");
		expect(await ui.find({
			type: "Text",
			text: MODEL
		})).toBeDefined();
		await ui.unmount();
	}
});
