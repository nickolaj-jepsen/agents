import { expect, mock, test } from "claude-code/testing";
import { g as openTarget, n as notice, r as paintLines, y as DETACH } from "./terminal-DkUiKtm5.js";

// src/claude/sheet.test.tsx
const PNG$3 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
const READ$2 = {
	type: "image",
	file: {
		type: "image/png",
		base64: PNG$3,
		originalSize: 176
	}
};
const group$1 = (id, path) => ({
	calls: [{
		tool_use_id: id,
		tool: "Read",
		input: { file_path: path },
		isRunning: false,
		isErrored: false,
		isInterrupted: false,
		output: READ$2
	}],
	isActive: false,
	isExpanded: false
});
function world$4(on, opened, runs) {
	on("fs.stat", (_, e) => ({ value: {
		kind: "file",
		size: 176,
		mtimeMs: 1,
		isLink: false,
		realPath: e.path
	} }));
	on("session.cwd", () => ({ value: "/project" }));
	on("session.surfaces", () => ({ value: ["terminal"] }));
	on("ui.open", (_$, e) => {
		opened.push(e);
		return { value: { isPlaced: true } };
	});
	on("process.run", (_, e) => {
		const argv = e.argv;
		if (argv[0] !== "uname") runs.push(argv);
		return { value: {
			exitCode: 0,
			stdout: argv[0] === "uname" ? "Linux\n" : "",
			stderr: "",
			isStdoutTruncated: false,
			isStderrTruncated: false
		} };
	});
}
const PANE = {
	plugin: "image-preview",
	component: "Pane",
	requestId: "images",
	surface: "terminal",
	viewport: {
		columns: 120,
		rows: 45
	},
	props: {
		title: "Images",
		isFocused: true,
		bodyColumns: 80,
		placement: "dock",
		scroll: {
			offset: 0,
			bodyRows: 40
		},
		view: {}
	}
};
const COMMAND = {
	command: "images",
	args: "",
	origin: { kind: "composer" },
	presentation: {
		isFullscreen: false,
		columns: 160
	}
};
test("/images opens a focused pane that Escape closes", async ($, on) => {
	const opened = [];
	world$4(on, opened, []);
	await $.command.run(COMMAND);
	expect(opened).toHaveLength(1);
	expect(opened[0]).toMatchObject({
		id: "images",
		focus: true,
		closeOnEscape: true
	});
});
test("a session with no pictures shows the empty words, and no card", async ($, on) => {
	world$4(on, [], []);
	const ui = await $.ui.mount(PANE);
	expect(await ui.find({ text: /No pictures yet/ })).toBeDefined();
	expect(await ui.find({
		type: "Button",
		text: /Open original/
	})).toBeUndefined();
	await ui.unmount();
});
async function drawOne($, id, path) {
	await (await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport: {
			columns: 120,
			rows: 45
		},
		props: group$1(id, path)
	})).unmount();
}
async function drawTwo($) {
	for (const [id, path] of [["one", "/tmp/one.png"], ["two", "/tmp/two.png"]]) await (await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport: {
			columns: 120,
			rows: 45
		},
		props: group$1(id, path)
	})).unmount();
}
test("each picture the transcript drew is a card, and a press on one seats it without opening anything", async ($, on) => {
	const runs = [];
	world$4(on, [], runs);
	await drawTwo($);
	const ui = await $.ui.mount(PANE);
	expect(await ui.find({ text: /2 of 2/ })).toBeDefined();
	await ui.press({ key: "open:1" });
	await new Promise((r) => setTimeout(r, 50));
	expect(runs).toEqual([]);
	await ui.unmount();
});
test("a seated picture draws full with Open original, which opens that picture's original only", async ($, on) => {
	const runs = [];
	world$4(on, [], runs);
	await drawTwo($);
	const ui = await $.ui.mount(PANE);
	await ui.press({ key: "open:1" });
	expect(await ui.find({ text: /Images .*2 of 2/ })).toBeDefined();
	expect(await ui.find({ text: /Escape returns to the sheet/ })).toBeDefined();
	expect(await ui.find({ text: /1 of 2/ })).toBeUndefined();
	expect(await ui.find({
		type: "Button",
		text: /Open original/
	})).toBeDefined();
	await ui.press({ key: "original" });
	await new Promise((r) => setTimeout(r, 50));
	expect(runs).toEqual([[
		...DETACH,
		"xdg-open",
		"/tmp/two.png"
	]]);
	await ui.unmount();
});
test("a seated picture stays the one seated when the list shifts under it, and the sheet shows when it is gone", async ($, on) => {
	const runs = [];
	world$4(on, [], runs);
	await drawTwo($);
	let ui = await $.ui.mount(PANE);
	await ui.press({ key: "open:1" });
	expect(await ui.find({ text: /Images .*2 of 2/ })).toBeDefined();
	for (let i = 0; i < 11; i++) await drawOne($, `n${i}`, `/tmp/n${i}.png`);
	await ui.unmount();
	ui = await $.ui.mount(PANE);
	expect(await ui.find({ text: /Images .*1 of 12/ })).toBeDefined();
	await ui.press({ key: "original" });
	await new Promise((r) => setTimeout(r, 50));
	expect(runs).toEqual([[
		...DETACH,
		"xdg-open",
		"/tmp/two.png"
	]]);
	await drawOne($, "n11", "/tmp/n11.png");
	await ui.unmount();
	ui = await $.ui.mount(PANE);
	expect(await ui.find({ text: /Escape returns to the sheet/ })).toBeUndefined();
	expect(await ui.find({ text: /Images .*12 pictures/ })).toBeDefined();
	await ui.unmount();
});
test("a picture with no file (an MCP screenshot) is a card too: a press seats it, with no Open original", async ($, on) => {
	const runs = [];
	world$4(on, [], runs);
	on("ui.render", { component: "ToolResult" }, ($, e) => paintLines($.ui.resolve(e), notice({
		text: "host",
		width: 80,
		status: "text"
	})));
	await (await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "terminal",
		viewport: {
			columns: 120,
			rows: 45
		},
		props: {
			tool_use_id: "shot-1",
			tool: "mcp__shot__shot",
			output: [{
				type: "image",
				mimeType: "image/png",
				data: PNG$3
			}],
			isErrored: false
		}
	})).unmount();
	const ui = await $.ui.mount(PANE);
	const keys = async () => (await ui.findAll({ type: "Button" })).map((b) => String(b.props.hit ?? b.props.key ?? ""));
	expect(await keys()).toContain("open:0");
	await ui.press({ key: "open:0" });
	expect(await ui.find({ text: /Escape returns to the sheet/ })).toBeDefined();
	expect(await ui.find({
		type: "Button",
		text: /Open original/
	})).toBeUndefined();
	expect(await ui.find({ text: /Images .*1 of 1/ })).toBeDefined();
	await ui.unmount();
	expect(runs).toEqual([]);
});

// src/claude/open.test.tsx
const READ$1 = {
	type: "image",
	file: {
		type: "image/png",
		base64: "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==",
		originalSize: 176
	}
};
const HOSTILE = `/tmp/a b"$(touch pwned) -rf; \`x\`.png`;
const group = (path) => ({
	calls: [{
		tool_use_id: "one",
		tool: "Read",
		input: { file_path: path },
		isRunning: false,
		isErrored: false,
		isInterrupted: false,
		output: READ$1
	}],
	isActive: false,
	isExpanded: false
});
function world$3(on, opened, fail = false, stat = (path) => ({
	kind: "file",
	realPath: path
})) {
	on("fs.stat", (_, e) => ({ value: {
		size: 176,
		mtimeMs: 1,
		isLink: false,
		...stat(e.path)
	} }));
	on("session.cwd", () => ({ value: "/project" }));
	on("session.surfaces", () => ({ value: ["terminal"] }));
	on("process.run", (_, e) => {
		const argv = e.argv;
		if (argv[0] === "uname") return { value: {
			exitCode: 0,
			stdout: "Linux\n",
			stderr: "",
			isStdoutTruncated: false,
			isStderrTruncated: false
		} };
		opened.push(argv);
		if (fail) throw new Error("timed out");
		return { value: {
			exitCode: 0,
			stdout: "",
			stderr: "",
			isStdoutTruncated: false,
			isStderrTruncated: false
		} };
	});
	on("ui.render", ($, e) => $.ui.resolve(e).Box({ children: [] }));
}
test("a press on a thumbnail opens its original with the path as one argv element", async ($, on) => {
	const opened = [];
	world$3(on, opened);
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport: {
			columns: 120,
			rows: 45
		},
		props: group(HOSTILE)
	});
	await ui.press({ key: "open:0" });
	expect(opened).toHaveLength(1);
	expect(opened[0]).toEqual([
		...DETACH,
		"xdg-open",
		HOSTILE
	]);
	await ui.unmount();
});
test("nothing is a button, and nothing is opened, off the terminal", async ($, on) => {
	const opened = [];
	world$3(on, opened);
	for (const surface of ["desktop", "vscode"]) {
		const ui = await $.ui.mount({
			plugin: "image-preview",
			component: "ToolGroup",
			surface,
			viewport: {
				columns: 120,
				rows: 45
			},
			props: group(HOSTILE)
		});
		expect(await ui.find({ type: "Image" })).toBeUndefined();
		expect(await ui.find({ type: "Button" })).toBeUndefined();
		await ui.unmount();
	}
	expect(opened).toEqual([]);
});
test("a path that starts with a dash is set under ./ so the opener reads it as a name", () => {
	expect(openTarget("-rf")).toBe("./-rf");
	expect(openTarget("--help.png")).toBe("./--help.png");
	expect(openTarget("/-rf")).toBe("/-rf");
	expect(openTarget(HOSTILE)).toBe(HOSTILE);
});
test("a rejected opener is not followed by a second program", async ($, on) => {
	const opened = [];
	world$3(on, opened, true);
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport: {
			columns: 120,
			rows: 45
		},
		props: group("/tmp/shot.png")
	});
	await ui.press({ key: "open:0" });
	await new Promise((r) => setTimeout(r, 50));
	expect(opened).toEqual([[
		...DETACH,
		"xdg-open",
		"/tmp/shot.png"
	]]);
	await ui.unmount();
});
for (const [name, stat] of [
	["a file that is no picture", (p) => ({
		kind: "file",
		realPath: `${p}.txt`
	})],
	["a directory", () => ({
		kind: "directory",
		realPath: "/tmp/dir.png"
	})],
	["a path safeLocalPath refuses", () => ({
		kind: "file",
		realPath: "/tmp/a\nb.png"
	})],
	["no real path", () => ({ kind: "file" })]
]) test(`a press on a path that now resolves to ${name} opens nothing`, async ($, on) => {
	const opened = [];
	world$3(on, opened, false, stat);
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport: {
			columns: 120,
			rows: 45
		},
		props: group("/tmp/link.png")
	});
	await ui.press({ key: "open:0" });
	await new Promise((r) => setTimeout(r, 50));
	expect(opened).toEqual([]);
	await ui.unmount();
});
test("a press on a symlinked picture opens the resolved path", async ($, on) => {
	const opened = [];
	world$3(on, opened, false, () => ({
		kind: "file",
		realPath: "/real/target.png"
	}));
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport: {
			columns: 120,
			rows: 45
		},
		props: group("/tmp/link.png")
	});
	await ui.press({ key: "open:0" });
	expect(opened).toEqual([[
		...DETACH,
		"xdg-open",
		"/real/target.png"
	]]);
	await ui.unmount();
});
test("a folded group of many pictures that will not convert starts a bounded number of conversions", async ($, on) => {
	let conversions = 0;
	on("session.cwd", () => ({ value: "/project" }));
	on("session.surfaces", () => ({ value: ["terminal"] }));
	on("process.run", (_, e) => {
		if (e.argv[0] === "sh") conversions++;
		return { value: {
			exitCode: 1,
			stdout: "",
			stderr: "",
			isStdoutTruncated: false,
			isStderrTruncated: false
		} };
	});
	on("ui.render", ($, e) => $.ui.resolve(e).Box({ children: [] }));
	const calls = Array.from({ length: 40 }, (_, i) => ({
		tool_use_id: `r${i}`,
		tool: "Read",
		input: {},
		isRunning: false,
		isErrored: false,
		isInterrupted: false,
		output: {
			type: "image",
			file: {
				type: "image/jpeg",
				base64: `/9j/4A${"A".repeat(i + 1)}==`,
				originalSize: 10
			}
		}
	}));
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport: {
			columns: 120,
			rows: 45
		},
		props: {
			calls,
			isActive: false,
			isExpanded: false
		}
	});
	expect(conversions).toBe(12);
	await ui.unmount();
});

// src/claude/replies.test.tsx
const PNG$2 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
const viewport$2 = {
	columns: 120,
	rows: 45
};
/** What the mod did with the reply, and what the host would draw where it leaves a site alone. */
function world$2(on, link = false, opened = []) {
	const reads = [];
	const placed = [];
	on("session.cwd", () => ({ value: "/project" }));
	on("session.surfaces", () => ({ value: ["terminal"] }));
	on("turn.complete", (_, e) => ({ text: e.answer }));
	on("fs.stat", (_, e) => ({ value: {
		kind: "file",
		size: 176,
		mtimeMs: 123,
		isLink: link,
		realPath: link && e.path === "/project/link.png" ? "/real/target.png" : e.path
	} }));
	on("fs.read", (_, e) => {
		reads.push(e.path);
		return { value: { base64: PNG$2 } };
	});
	on("process.run", (_, e) => {
		const argv = e.argv;
		if (argv.includes("xdg-open")) opened.push(argv);
		return { value: {
			exitCode: 0,
			stdout: argv[0] === "uname" ? "Linux\n" : `data:image/png;base64,${PNG$2}`,
			stderr: "",
			isStdoutTruncated: false,
			isStderrTruncated: false
		} };
	});
	on("ui.place", (_, e) => {
		placed.push(e.id);
		return { value: {
			isPlaced: true,
			requestId: e.id
		} };
	});
	on("ui.render", ($, e) => ({
		type: "Text",
		props: {},
		children: [`host ${e.component}`]
	}));
	return {
		reads,
		placed
	};
}
const complete = {
	reason: "answer",
	durationMs: 0,
	isAborted: false
};
const reply = (turnId, answer) => ({
	...complete,
	turnId,
	answer
});
const rowOf = (id) => ({
	plugin: "image-preview",
	component: "Placed",
	surface: "terminal",
	viewport: viewport$2,
	props: {
		plugin: "image-preview",
		id
	}
});
test("a reply of several links draws the first two at once, and Show N more adds the next where it stands", async ($, on) => {
	const w = world$2(on);
	await $.turn.complete(reply("five", "![a](a.png)\n![b](b.png)\n![c](c.png)\n![d](d.png)\n![e](e.png)"));
	expect(w.placed).toEqual(["reply-five"]);
	expect(w.reads).toEqual([]);
	const ui = await $.ui.mount(rowOf("reply-five"));
	expect(w.reads).toEqual(["/project/a.png", "/project/b.png"]);
	const images = await ui.findAll({ type: "Image" });
	expect(images).toHaveLength(2);
	expect(images.map((image) => image.props.alt)).toEqual(["[image] a.png", "[image] b.png"]);
	for (const image of images) expect(image.props.rows).toBeLessThanOrEqual(18);
	expect(images[0]?.props.columns).toBeGreaterThan(40);
	expect((await ui.find({ type: "Link" }))?.props).toMatchObject({ href: "file:///project/a.png" });
	expect(await ui.find({
		type: "Text",
		text: "Show 3 more"
	})).toBeDefined();
	await ui.press({ key: "reply-more" });
	expect(await ui.findAll({ type: "Image" })).toHaveLength(5);
	expect(await ui.find({
		type: "Text",
		text: "Show 3 more"
	})).toBeUndefined();
	expect(w.placed).toEqual(["reply-five"]);
	await ui.unmount();
});
test("a reply of many links lists up to the row's ceiling, and every press reaches further", async ($, on) => {
	const w = world$2(on);
	const many = Array.from({ length: 9 }, (_, i) => `![p${i + 1}](p${i + 1}.png)`).join("\n");
	await $.turn.complete(reply("nine", many));
	expect(w.placed).toEqual(["reply-nine"]);
	const ui = await $.ui.mount(rowOf("reply-nine"));
	expect(await ui.findAll({ type: "Image" })).toHaveLength(2);
	expect(await ui.find({
		type: "Text",
		text: "Show 7 more"
	})).toBeDefined();
	await ui.press({ key: "reply-more" });
	expect(await ui.find({
		type: "Text",
		text: "Show 4 more"
	})).toBeDefined();
	await ui.press({ key: "reply-more" });
	expect(await ui.find({
		type: "Text",
		text: "Show 1 more"
	})).toBeDefined();
	await ui.press({ key: "reply-more" });
	expect(await ui.findAll({ type: "Image" })).toHaveLength(9);
	expect(await ui.find({
		type: "Text",
		text: /more$/
	})).toBeUndefined();
	await ui.unmount();
});
test("a reply of one picture is one row with nothing to ask", async ($, on) => {
	const w = world$2(on);
	await $.turn.complete(reply("one", "Here it is: ![chart](chart.png)"));
	expect(w.placed).toEqual(["reply-one"]);
	const ui = await $.ui.mount(rowOf("reply-one"));
	expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
	expect(await ui.find({
		type: "Text",
		text: /more$/
	})).toBeUndefined();
	await ui.unmount();
});
test("a file the terminal cannot draw costs no bytes: its name and its link stand in", async ($, on) => {
	const w = world$2(on);
	await $.turn.complete(reply("open", "![screenshot](shot.webp)"));
	expect(w.placed).toEqual(["reply-open"]);
	const ui = await $.ui.mount(rowOf("reply-open"));
	expect(w.reads).toEqual([]);
	expect(await ui.findAll({ type: "Image" })).toHaveLength(0);
	expect(await ui.find({
		type: "Text",
		text: "[image] shot.webp"
	})).toBeDefined();
	expect((await ui.find({ type: "Link" }))?.props).toMatchObject({ href: "file:///project/shot.webp" });
	await ui.unmount();
});
test("a missing picture does not hide the good file after it, and pressing again reaches it", async ($, on) => {
	on("session.cwd", () => ({ value: "/project" }));
	on("session.surfaces", () => ({ value: ["terminal"] }));
	on("turn.complete", (_, e) => ({ text: e.answer }));
	on("fs.stat", (_, e) => e.path.endsWith("gone.png") ? { deny: "no such file" } : { value: {
		kind: "file",
		size: 176,
		mtimeMs: 123,
		isLink: false,
		realPath: e.path
	} });
	on("fs.read", () => ({ value: { base64: PNG$2 } }));
	on("ui.place", (_, e) => ({ value: {
		isPlaced: true,
		requestId: e.id
	} }));
	on("ui.render", ($, e) => ({
		type: "Text",
		props: {},
		children: [`host ${e.component}`]
	}));
	await $.turn.complete(reply("gap", "![gone](gone.png)\n![here](here.png)\n![last](last.png)"));
	const ui = await $.ui.mount(rowOf("reply-gap"));
	expect((await ui.findAll({ type: "Image" })).map((image) => image.props.alt)).toEqual(["[image] here.png"]);
	expect(await ui.find({
		type: "Text",
		text: "Show 1 more"
	})).toBeDefined();
	await ui.press({ key: "reply-more" });
	expect((await ui.findAll({ type: "Image" })).map((image) => image.props.alt)).toEqual(["[image] here.png", "[image] last.png"]);
	await ui.unmount();
});
test("a reply with nothing to draw and nothing left falls back to the host's row", async ($, on) => {
	on("session.cwd", () => ({ value: "/project" }));
	on("session.surfaces", () => ({ value: ["terminal"] }));
	on("turn.complete", (_, e) => ({ text: e.answer }));
	on("fs.stat", () => ({ deny: "no such file" }));
	on("fs.read", () => ({ value: { base64: PNG$2 } }));
	on("ui.place", (_, e) => ({ value: {
		isPlaced: true,
		requestId: e.id
	} }));
	on("ui.render", ($, e) => ({
		type: "Text",
		props: {},
		children: [`host ${e.component}`]
	}));
	await $.turn.complete(reply("gone", "![missing](missing.png)"));
	const ui = await $.ui.mount(rowOf("reply-gone"));
	expect(await ui.find({ type: "Image" })).toBeUndefined();
	expect(await ui.find({
		type: "Text",
		text: "host Placed"
	})).toBeDefined();
	await ui.unmount();
});
test("a subagent's answer, and a surface with no terminal, place no reply row", async ($, on) => {
	const w = world$2(on);
	await $.turn.complete({
		...reply("agent", "![a](a.png)"),
		agentId: "subagent"
	});
	expect(w.placed).toEqual([]);
	expect(w.reads).toEqual([]);
	await $.turn.complete(reply("text", "plain second.png"));
	expect(w.placed).toEqual([]);
});
test("a placement the host refuses takes no older row's pictures with it", async ($, on) => {
	on("session.cwd", () => ({ value: "/project" }));
	on("session.surfaces", () => ({ value: ["terminal"] }));
	on("turn.complete", (_, e) => ({ text: e.answer }));
	on("fs.stat", (_, e) => ({ value: {
		kind: "file",
		size: 176,
		mtimeMs: 123,
		isLink: false,
		realPath: e.path
	} }));
	on("fs.read", () => ({ value: { base64: PNG$2 } }));
	let asked = 0;
	on("ui.place", (_, e) => {
		asked++;
		return asked <= 33 ? { value: {
			isPlaced: true,
			requestId: e.id
		} } : { value: {
			isPlaced: false,
			reason: "a plugin holds at most 500 placed rows"
		} };
	});
	on("ui.render", ($, e) => ({
		type: "Text",
		props: {},
		children: [`host ${e.component}`]
	}));
	for (let n = 1; n <= 34; n++) await $.turn.complete(reply(`r${n}`, `![p](p${n}.png)`));
	expect(asked).toBe(34);
	for (const id of ["reply-r1", "reply-r33"]) {
		const ui = await $.ui.mount(rowOf(id));
		expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
		await ui.unmount();
	}
	const refused = await $.ui.mount(rowOf("reply-r34"));
	expect(await refused.find({ type: "Image" })).toBeUndefined();
	expect(await refused.find({
		type: "Text",
		text: "host Placed"
	})).toBeDefined();
	await refused.unmount();
});
test("a press on a symlinked picture opens the resolved file that was judged, not the link", async ($, on) => {
	const opened = [];
	world$2(on, true, opened);
	await $.turn.complete(reply("link", "![a](link.png)"));
	const ui = await $.ui.mount(rowOf("reply-link"));
	await ui.press({ key: "open:0" });
	expect(opened.map((argv) => argv.at(-1))).toEqual(["/real/target.png"]);
	await ui.unmount();
});

// src/claude/media.test.tsx
const PNG$1 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
/** A second picture whose bytes are its own, as another paste's would be. */
const OTHER = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAI0lEQVR42mNkYPjPwMDAwMDAxMDAwMDAxMDAwMDAxMDAAAAA6gAB0lq3SgAAAABJRU5ErkJggg==";
const JPEG$1 = "/9j/4A==";
const viewport$1 = {
	columns: 120,
	rows: 45
};
/** One block of an MCP image result, in the shape a server's content list arrives in. */
const sdkImage = (data = PNG$1) => ({
	type: "image",
	source: {
		type: "base64",
		media_type: "image/png",
		data
	}
});
/** The same as a bare MCP block, with its type beside its bytes. */
const bareImage = (mimeType = "image/png", data = PNG$1) => ({
	type: "image",
	mimeType,
	data
});
/** What the mod asked of the engine, and what the host would draw where it leaves a site alone. */
function world$1(on, options = {}) {
	/** Each conversion the mod asked for. */
	const conversions = [];
	on("session.surfaces", () => ({ value: ["terminal"] }));
	mock.session(on);
	on("process.run", () => {
		conversions.push("jpeg");
		return { value: {
			exitCode: options.conversionFails ? 1 : 0,
			stdout: `data:image/png;base64,${PNG$1}`,
			stderr: "",
			isStdoutTruncated: false,
			isStderrTruncated: false
		} };
	});
	on("ui.render", ($, e) => paintLines($.ui.resolve(e), notice({
		text: `host ${e.component}`,
		width: 80,
		status: "text"
	})));
	return { conversions };
}
/** The row of a message as its surface draws it, and of a tool result. */
const message = (requestId, text = "what is this", surface = "terminal") => ({
	plugin: "image-preview",
	component: "UserMessage",
	surface,
	requestId,
	viewport: viewport$1,
	props: {
		text,
		origin: { kind: "composer" },
		isExpanded: true
	}
});
const result = (tool, output, id = "call-1") => ({
	plugin: "image-preview",
	component: "ToolResult",
	surface: "terminal",
	viewport: viewport$1,
	props: {
		tool_use_id: id,
		tool,
		output,
		isErrored: false
	}
});
/** The person's prompt as the session appends it, carrying whatever blocks the prompt held. */
async function append($, uuid, content = [{
	type: "text",
	text: "what is this"
}], door = "prompt") {
	return $.session.append({
		message: {
			type: "user",
			content
		},
		door,
		origin: { kind: "composer" },
		uuid
	});
}
/** One row of a prompt that pasted one picture of these bytes. */
const pasted = (data) => [{
	type: "text",
	text: "what is this"
}, {
	type: "image",
	source: {
		type: "base64",
		media_type: "image/png",
		data
	}
}];
test("a pasted picture draws under its prompt's row, which the engine still draws", async ($, on) => {
	world$1(on);
	await append($, "row-1", pasted(PNG$1));
	const ui = await $.ui.mount(message("row-1"));
	expect(await ui.find({
		type: "Text",
		text: "host UserMessage"
	})).toBeDefined();
	const images = await ui.findAll({ type: "Image" });
	expect(images).toHaveLength(1);
	expect(images[0]?.props).toMatchObject({
		source: { png: PNG$1 },
		alt: "[image] pasted image"
	});
	await ui.redraw(message("row-1").props);
	expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
	await ui.unmount();
});
test("two prompts that read alike keep their own picture", async ($, on) => {
	world$1(on);
	await append($, "row-1", pasted(PNG$1));
	await append($, "row-2", pasted(OTHER));
	const first = await $.ui.mount(message("row-1"));
	expect((await first.find({ type: "Image" }))?.props).toMatchObject({ source: { png: PNG$1 } });
	await first.unmount();
	const second = await $.ui.mount(message("row-2"));
	const images = await second.findAll({ type: "Image" });
	expect(images).toHaveLength(1);
	expect(images[0]?.props).toMatchObject({ source: { png: OTHER } });
	await second.unmount();
});
test("a prompt of words, a row other than the person's, and an agent's keep the engine's row", async ($, on) => {
	world$1(on);
	await append($, "row-words");
	const words = await $.ui.mount(message("row-words", "just words"));
	expect(await words.find({
		type: "Text",
		text: "host UserMessage"
	})).toBeDefined();
	expect(await words.find({ type: "Image" })).toBeUndefined();
	await words.unmount();
	await append($, "row-attachment", pasted(PNG$1), "attachment");
	const attachment = await $.ui.mount(message("row-attachment"));
	expect(await attachment.find({ type: "Image" })).toBeUndefined();
	await attachment.unmount();
	await $.session.append({
		message: {
			type: "user",
			content: pasted(PNG$1)
		},
		door: "prompt",
		origin: { kind: "composer" },
		uuid: "row-agent",
		agentId: "a1"
	});
	const agent = await $.ui.mount(message("row-agent"));
	expect(await agent.find({ type: "Image" })).toBeUndefined();
	await agent.unmount();
});
test("a JPEG paste is converted once and drawn as the PNG the terminal takes", async ($, on) => {
	const w = world$1(on);
	await append($, "row-1", [{
		type: "image",
		source: {
			type: "base64",
			media_type: "image/jpeg",
			data: JPEG$1
		}
	}]);
	expect(w.conversions).toHaveLength(0);
	const ui = await $.ui.mount(message("row-1"));
	expect((await ui.find({ type: "Image" }))?.props).toMatchObject({ source: { png: PNG$1 } });
	expect(w.conversions).toHaveLength(1);
	await ui.redraw(message("row-1").props);
	expect(w.conversions).toHaveLength(1);
	await ui.unmount();
});
test("a paste the terminal cannot draw leaves its row as the engine draws it", async ($, on) => {
	const w = world$1(on, { conversionFails: true });
	await append($, "row-webp", [{
		type: "image",
		source: {
			type: "base64",
			media_type: "image/webp",
			data: PNG$1
		}
	}]);
	await append($, "row-jpeg", [{
		type: "image",
		source: {
			type: "base64",
			media_type: "image/jpeg",
			data: JPEG$1
		}
	}]);
	for (const id of ["row-webp", "row-jpeg"]) {
		const ui = await $.ui.mount(message(id));
		expect(await ui.find({ type: "Image" })).toBeUndefined();
		expect(await ui.find({
			type: "Text",
			text: "host UserMessage"
		})).toBeDefined();
		await ui.unmount();
	}
	expect(w.conversions).toHaveLength(1);
});
test("a paste past the bytes a picture is drawn from, or of no picture at all, is left out", async ($, on) => {
	world$1(on);
	await append($, "row-big", pasted(`${PNG$1}${"A".repeat(3145728)}`));
	await append($, "row-garbage", pasted("not base64 at all"));
	for (const id of ["row-big", "row-garbage"]) {
		const ui = await $.ui.mount(message(id));
		expect(await ui.find({ type: "Image" })).toBeUndefined();
		expect(await ui.find({
			type: "Text",
			text: "host UserMessage"
		})).toBeDefined();
		await ui.unmount();
	}
});
test("a paste holds for the terminal, and another surface keeps the engine's row", async ($, on) => {
	world$1(on);
	await append($, "row-1", pasted(PNG$1));
	const desktop = await $.ui.mount(message("row-1", "what is this", "desktop"));
	expect(await desktop.find({ type: "Image" })).toBeUndefined();
	expect(await desktop.find({
		type: "Text",
		text: "host UserMessage"
	})).toBeDefined();
	await desktop.unmount();
});
test("an MCP result's image block draws under its row, its text blocks untouched", async ($, on) => {
	world$1(on);
	const output = [
		sdkImage(),
		{
			type: "text",
			text: "[Image: source: /tmp/mcp-shot-blob-1.png]"
		},
		{
			type: "text",
			text: "captured 64x36"
		}
	];
	const ui = await $.ui.mount(result("mcp__shot__shot", output));
	expect(await ui.find({
		type: "Text",
		text: "host ToolResult"
	})).toBeDefined();
	const images = await ui.findAll({ type: "Image" });
	expect(images).toHaveLength(1);
	expect(images[0]?.props).toMatchObject({
		source: { png: PNG$1 },
		alt: "[image] tool output"
	});
	await ui.unmount();
});
test("an MCP result draws four pictures and counts the rest of its blocks", async ($, on) => {
	world$1(on);
	const output = [
		...Array.from({ length: 5 }, () => bareImage()),
		{
			type: "resource",
			resource: {
				mimeType: "image/png",
				blob: PNG$1
			}
		},
		{
			type: "text",
			text: "six shots"
		}
	];
	const ui = await $.ui.mount(result("mcp__shot__many", output));
	expect(await ui.findAll({ type: "Image" })).toHaveLength(4);
	expect(await ui.find({
		type: "Text",
		text: "+2 more"
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: "host ToolResult"
	})).toBeDefined();
	await ui.unmount();
});
test("an MCP result of nothing drawable, and a Read, are left to the engine", async ($, on) => {
	world$1(on);
	const words = await $.ui.mount(result("mcp__shot__shot", [
		{
			type: "text",
			text: "[Image: source: /tmp/mcp-shot-blob-2.png]"
		},
		{
			type: "image",
			mimeType: "image/gif",
			data: PNG$1
		},
		bareImage("image/png", "not base64 at all"),
		bareImage("image/png", `${PNG$1}${"A".repeat(3145728)}`)
	]));
	expect(await words.find({ type: "Image" })).toBeUndefined();
	expect(await words.find({
		type: "Text",
		text: "host ToolResult"
	})).toBeDefined();
	await words.unmount();
	const read = await $.ui.mount(result("Read", {
		type: "image",
		file: {
			type: "image/png",
			base64: PNG$1,
			originalSize: 176
		}
	}));
	expect(await read.findAll({ type: "Image" })).toHaveLength(1);
	await read.unmount();
});

// src/claude.test.tsx
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
const READ = {
	type: "image",
	file: {
		type: "image/png",
		base64: PNG,
		originalSize: 176
	}
};
const JPEG = {
	type: "image",
	file: {
		type: "image/jpeg",
		base64: "/9j/4A=="
	}
};
const viewport = {
	columns: 120,
	rows: 45
};
function world(on, conversionFails = false, fileBytes = PNG, fileSize = 176) {
	const reads = [];
	const placed = [];
	on("session.cwd", () => ({ value: "/project" }));
	on("session.surfaces", () => ({ value: ["terminal"] }));
	on("turn.complete", (_, e) => ({ text: e.answer }));
	on("fs.stat", (_, e) => ({ value: {
		kind: "file",
		size: fileSize,
		mtimeMs: 123,
		isLink: false,
		realPath: e.path
	} }));
	on("fs.read", (_, e) => {
		reads.push(e.path);
		return { value: { base64: e.path.endsWith(".jpg") ? JPEG.file.base64 : fileBytes } };
	});
	on("process.run", () => ({ value: {
		exitCode: conversionFails ? 1 : 0,
		stdout: `data:image/png;base64,${PNG}`,
		stderr: "",
		isStdoutTruncated: false,
		isStderrTruncated: false
	} }));
	on("ui.place", (_, e) => {
		placed.push(e.id);
		return { value: {
			isPlaced: true,
			requestId: e.id
		} };
	});
	on("ui.render", ($, e) => {
		return paintLines($.ui.resolve(e), notice({
			text: `host ${e.component}`,
			width: 80,
			status: "text"
		}));
	});
	return {
		reads,
		placed
	};
}
const call = (id, output, isRunning = false) => ({
	tool_use_id: id,
	tool: "Read",
	input: { file_path: `${id}.png` },
	isRunning,
	isErrored: false,
	isInterrupted: false,
	output
});
test("standalone Read grows with the terminal viewport; Desktop draws png bytes, VS Code stays native", async ($, on) => {
	world(on);
	for (const [surface, columns, rows] of [
		[
			"terminal",
			70,
			24
		],
		[
			"terminal",
			240,
			80
		],
		[
			"desktop",
			120,
			45
		],
		[
			"vscode",
			120,
			45
		]
	]) {
		const ui = await $.ui.mount({
			plugin: "image-preview",
			component: "ToolResult",
			surface,
			viewport: {
				columns,
				rows
			},
			props: { ...call("read", READ) }
		});
		const image = await ui.find({ type: "Image" });
		if (surface === "terminal") expect(image?.props).toMatchObject({
			source: { png: PNG },
			columns: columns === 70 ? 64 : 236
		});
		else if (surface === "desktop") {
			expect(image?.props).toMatchObject({
				source: { png: PNG },
				columns: 116,
				alt: "[image] image.png"
			});
			expect(image?.props).not.toHaveProperty("source.file");
			expect(await ui.find({ type: "Link" })).toBeUndefined();
			expect(await ui.find({ type: "Button" })).toBeUndefined();
		} else {
			expect(image).toBeUndefined();
			expect(await ui.find({
				type: "Text",
				text: "host ToolResult"
			})).toBeDefined();
		}
		await ui.unmount();
	}
});
const sent = (id) => ({
	...call(id, {
		caption: "Two pictures",
		attachments: [{
			path: "/tmp/one.png",
			isImage: true
		}, {
			path: "/tmp/two.png",
			isImage: true
		}]
	}),
	tool: "SendUserFile"
});
test("Desktop draws a sent PNG file from its bytes and not as a file", async ($, on) => {
	world(on);
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "desktop",
		viewport,
		props: sent("send")
	});
	const images = await ui.findAll({ type: "Image" });
	expect(images).toHaveLength(2);
	for (const image of images) expect(image.props).toMatchObject({ source: { png: PNG } });
	expect(await ui.find({ type: "Link" })).toBeUndefined();
	await ui.unmount();
});
test("Desktop never reads a PNG whose size passes 2 MiB: its alt stands in", async ($, on) => {
	const w = world(on, false, PNG, 5242880);
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "desktop",
		viewport,
		props: sent("huge")
	});
	expect(await ui.findAll({ type: "Image" })).toHaveLength(0);
	expect(await ui.find({
		type: "Text",
		text: "[image] one.png"
	})).toBeDefined();
	expect(w.reads).toEqual([]);
	await ui.unmount();
});
test("Desktop reads a sent PNG's bytes once, however often the result redraws", async ($, on) => {
	const w = world(on);
	const props = sent("again");
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "desktop",
		viewport,
		props
	});
	expect(await ui.findAll({ type: "Image" })).toHaveLength(2);
	const first = w.reads.length;
	await ui.redraw(props);
	expect(await ui.findAll({ type: "Image" })).toHaveLength(2);
	expect(w.reads).toHaveLength(first);
	await ui.unmount();
});
test("Desktop looks at no more than 12 attachments, counts the rest and reads none again on a redraw", async ($, on) => {
	const w = world(on);
	const props = {
		...call("many", {
			caption: "Twenty",
			attachments: Array.from({ length: 20 }, (_, i) => ({
				path: `/tmp/p${i}.png`,
				isImage: true
			}))
		}),
		tool: "SendUserFile"
	};
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "desktop",
		viewport,
		props
	});
	expect(await ui.findAll({ type: "Image" })).toHaveLength(12);
	expect(await ui.find({
		type: "Text",
		text: "+8 more"
	})).toBeDefined();
	expect(new Set(w.reads).size).toBeLessThanOrEqual(12);
	const first = w.reads.length;
	await ui.redraw(props);
	expect(w.reads).toHaveLength(first);
	await ui.unmount();
});
test("Desktop falls back to the alt when a tree's pictures pass 2 MiB", async ($, on) => {
	world(on, false, PNG.replace(/=+$/, "") + "A".repeat(1677721.6));
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "desktop",
		viewport,
		props: sent("big")
	});
	expect(await ui.findAll({ type: "Image" })).toHaveLength(0);
	expect(await ui.find({
		type: "Text",
		text: "[image] one.png"
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: "[image] two.png"
	})).toBeDefined();
	await ui.unmount();
});
test("folded Read keeps the native summary, one thumbnail and the remaining image count", async ($, on) => {
	world(on);
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport,
		props: {
			calls: [
				call("one", READ),
				call("two", JPEG),
				call("running", READ, true),
				call("text", {})
			],
			isActive: false,
			isExpanded: false
		}
	});
	expect(await ui.find({
		type: "Text",
		text: "host ToolGroup"
	})).toBeDefined();
	expect(await ui.find({
		type: "Text",
		text: "+1 more"
	})).toBeDefined();
	const images = await ui.findAll({ type: "Image" });
	expect(images).toHaveLength(1);
	expect(images[0]?.props).toMatchObject({
		columns: 53,
		rows: 15,
		alt: "[image] one.png"
	});
	expect((await ui.find({ type: "Link" }))?.props).toMatchObject({ href: "file:///project/one.png" });
	await ui.unmount();
});
test("folded Read finds its first picture after more text files than the sheet keeps pictures", async ($, on) => {
	world(on);
	const texts = Array.from({ length: 13 }, (_, i) => call(`text-${i}`, { type: "text" }));
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolGroup",
		surface: "terminal",
		viewport,
		props: {
			calls: [
				...texts,
				call("one", READ),
				call("two", JPEG)
			],
			isActive: false,
			isExpanded: false
		}
	});
	expect(await ui.find({
		type: "Text",
		text: "+1 more"
	})).toBeDefined();
	const images = await ui.findAll({ type: "Image" });
	expect(images).toHaveLength(1);
	expect(images[0]?.props).toMatchObject({ alt: "[image] one.png" });
	await ui.unmount();
});
test("expanded JPEG uses the same ToolResult path as standalone Read", async ($, on) => {
	world(on);
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "terminal",
		viewport,
		props: {
			...call("jpeg", JPEG),
			isExpanded: true
		}
	});
	expect(await ui.findAll({ type: "Image" })).toHaveLength(1);
	expect((await ui.find({ type: "Image" }))?.props).toMatchObject({
		source: { png: PNG },
		alt: "[image] image.jpg"
	});
	await ui.unmount();
});
test("a resumed JPEG Read with no converter keeps a link to the original", async ($, on) => {
	world(on, true);
	const props = call("replayed", JPEG);
	props.input.file_path = "a photo.jpg";
	const row = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolUse",
		surface: "terminal",
		viewport,
		props
	});
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "terminal",
		viewport,
		props
	});
	expect(await ui.find({ type: "Image" })).toBeUndefined();
	expect((await ui.find({ type: "Link" }))?.props).toMatchObject({ href: "file:///project/a%20photo.jpg" });
	await ui.unmount();
	await row.unmount();
});
test("sent previews extend the native result without replacing attachments", async ($, on) => {
	const w = world(on);
	const output = {
		caption: "Two pictures and a CSV",
		attachments: [
			{
				path: "/tmp/chart.png",
				isImage: true
			},
			{
				path: "/tmp/photo.jpg",
				isImage: true
			},
			{
				path: "/tmp/data.csv",
				isImage: false
			}
		]
	};
	const props = {
		...call("send", output),
		tool: "SendUserFile"
	};
	const ui = await $.ui.mount({
		plugin: "image-preview",
		component: "ToolResult",
		surface: "terminal",
		viewport,
		props
	});
	expect(await ui.find({
		type: "Text",
		text: "host ToolResult"
	})).toBeDefined();
	expect(await ui.findAll({ type: "Image" })).toHaveLength(2);
	await ui.redraw(props);
	expect(w.reads).toEqual(["/tmp/chart.png", "/tmp/photo.jpg"]);
	await ui.redraw({
		...props,
		output: {
			...output,
			display: "attach"
		}
	});
	expect(await ui.findAll({ type: "Image" })).toHaveLength(0);
	await ui.unmount();
});
