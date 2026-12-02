import { expect, mock, test } from "claude-code/testing";
import { n as paintLines, t as notice } from "./terminal-B8tVOYX2.js";

// src/claude/replies.test.tsx
const PNG$2 = "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAkCAYAAAA5DDySAAAAdklEQVR42u3ZsRGAIAwFUIZxAAtHsLO2ZyVXYyHcAAu5Q8wrfpm78JrkQtqOXFtZ1r2Z2esTAAAAAAAAEBjg7w98qgfQo4FyncMCAAAAAADeAPQYMyMBPrEJAgAAAAAAAJMC2AQBAHARAgAAQFwAP0MAAIQGuAEhKJcojry0RgAAAABJRU5ErkJggg==";
const viewport$2 = {
	columns: 120,
	rows: 45
};
/** What the mod did with the reply, and what the host would draw where it leaves a site alone. */
function world$2(on) {
	const reads = [];
	const placed = [];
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
	on("fs.read", (_, e) => {
		reads.push(e.path);
		return { value: { base64: PNG$2 } };
	});
	on("process.run", () => ({ value: {
		exitCode: 0,
		stdout: `data:image/png;base64,${PNG$2}`,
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
function world(on, conversionFails = false) {
	const reads = [];
	const placed = [];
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
	on("fs.read", (_, e) => {
		reads.push(e.path);
		return { value: { base64: e.path.endsWith(".jpg") ? JPEG.file.base64 : PNG } };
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
test("standalone Read grows with the terminal viewport and leaves graphical clients native", async ($, on) => {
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
		else {
			expect(image).toBeUndefined();
			expect(await ui.find({
				type: "Text",
				text: "host ToolResult"
			})).toBeDefined();
		}
		await ui.unmount();
	}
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
