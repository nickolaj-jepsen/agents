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
/** Everything the mod reads from its host, answered as a session would. */
function world(on, usage = USAGE) {
	const commands = [];
	mock.clock(on);
	mock.env(on, { HOME });
	on("session.cwd", () => ({ value: CWD }));
	on("session.model", () => ({ value: MODEL }));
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
	return commands;
}
test("the row says the model, the effort and the checkout on the terminal", async ($, on) => {
	const commands = world(on);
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
	const commands = world(on);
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
