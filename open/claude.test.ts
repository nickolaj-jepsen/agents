import { expect, mock, test } from "claude-code/testing";
import { B as spansWidth, D as closeOf, U as tokens, _ as nextStart, h as drawPopover, l as DETACH, m as asksForFloat, p as PAGE, u as CLOSE } from "./gather-BS_dN6Ed.js";

// ../../packages/ui/core/src/paint/checks.tsx
/**
* The house style's graphical rules as test assertions, for a mod's `claude plugin test`: a mod's
* test imports it from `@agents/kit-core/paint/checks.tsx` and the build bundles it. A `.tsx` file
* so the package's `tsc -b`, which has no Claude types, leaves it out.
*/
/** The glyphs a graphical surface draws no controls with. */
const GLYPHS = /[□■☐☑○●✎▸▾❯↑↓╰│]/;
/**
* What a mounted tree shows, one string per element that shows text. A `Markdown`'s text is
* source the host draws (its table rules and code fences are not painted), so it is cut out of
* the elements that hold it too, a Box's text being its children's.
*/
async function shown(ui) {
	const all = await ui.findAll({});
	const sources = all.filter((e) => e.type === "Markdown" && e.text).map((e) => e.text);
	return all.filter((e) => e.type !== "Markdown").map((e) => sources.reduce((text, source) => text.replaceAll(source, ""), e.text ?? "")).filter(Boolean);
}
/**
* A tree drawn for a graphical surface keeps the style's rules (`style.md`, "Graphical
* surfaces"): no rule of repeated characters, no glyph standing in for a control, no text cut
* by the mod, no key hints, no hotkey but on an action row, and nothing sized to the viewport:
* no frame drawn in a colour, no width but a side rule's fraction of a cell or a message's
* reading measure (`tokens.prose`), no height but an icon's line, and only the surface cuts a
* line.
*/
async function expectNative(ui, options = {}) {
	const hotkeys = new Set(options.hotkeys ?? []);
	for (const text of await shown(ui)) {
		expect(text).not.toMatch(/[─-]{3,}/);
		expect(text).not.toMatch(GLYPHS);
		expect(text).not.toMatch(/…$/m);
		expect(text).not.toMatch(/\b(?:ctrl\+|Enter\b|Esc\b)|\b[a-z]: /);
	}
	for (const e of await ui.findAll({})) {
		if (e.type === "Button" && !hotkeys.has(String(e.key))) expect(e.props.hotkey).toBeUndefined();
		if (e.type === "Box") {
			if (e.props.borderStyle !== void 0) expect(e.props.borderColor).toBe("#00000000");
			expect(e.props.minHeight).toBeUndefined();
			if (e.props.width !== void 0 && e.props.width !== tokens.prose) expect(e.props.width).toBeLessThan(1);
			if (e.props.height !== void 0) expect(e.props.height).toBe(1);
		}
		if (e.type === "Text") expect([void 0, "truncate-end"]).toContain(e.props.wrap);
	}
}

// src/claude.test.tsx
const PANE = {
	plugin: "open",
	component: "Pane",
	requestId: "open",
	props: {
		title: "Git",
		isFocused: true,
		bodyColumns: 60,
		placement: "inline",
		scroll: {
			offset: 0,
			bodyRows: 10
		},
		view: {}
	}
};
const RUN = {
	origin: { kind: "composer" },
	presentation: {
		isFullscreen: true,
		columns: 160
	},
	args: ""
};
const PR = "{\"url\":\"https://github.com/me/repo/pull/12\",\"number\":12,\"state\":\"OPEN\",\"isDraft\":false}";
const HOME = "/home/me";
const CONFIG = `${HOME}/.config/agents/open.json`;
const BIN = "/usr/bin";
const XDG = `${BIN}/xdg-terminal-exec`;
const CHECKOUT = "/repo with spaces/作業";
/** What the machine has by default: Code, a file manager and a browser, and no terminal launcher. */
const DEFAULT_INSTALLED = [
	"code",
	"nautilus",
	"xdg-open"
];
/** The engine's clock, which a menu's settling time is read from. */
let clock;
const ok = (stdout, exitCode = 0, stderr = "") => ({ value: {
	exitCode,
	stdout,
	stderr,
	isStdoutTruncated: false,
	isStderrTruncated: false
} });
const startsWith = (argv, prefix) => prefix.every((item, i) => argv[i] === item);
function world(on, { pr = PR, mac = false, cwd = "/repo", installed = DEFAULT_INSTALLED, paths = [], config = void 0, remote = "git@github.com:me/repo.git", upstream = "origin/feat/x", printId = 0, gh = void 0, noGh = false, hold = void 0, focusLateMs = void 0 } = {}) {
	const w = {
		launched: [],
		launchCwds: [],
		copied: [],
		toasts: [],
		toastOptions: [],
		closed: [],
		opened: [],
		ran: []
	};
	clock = mock.clock(on);
	on("env.get", (_, e) => ({ value: {
		HOME,
		USER: "me"
	}[e.name] }));
	const focusFrom = /* @__PURE__ */ new Map();
	on("ui.open", (_, e) => {
		w.opened.push(e.id);
		focusFrom.set(e.id, e.focus ? clock.now() + (focusLateMs ?? 0) : Number.POSITIVE_INFINITY);
		return { value: { isPlaced: true } };
	});
	on("ui.close", (_, e) => {
		w.closed.push(e.id);
		focusFrom.delete(e.id);
		return { value: void 0 };
	});
	on("ui.panes", () => ({ value: (focusLateMs === void 0 ? [] : [...focusFrom]).map(([id, from]) => ({
		id,
		title: id,
		isShown: true,
		isFocused: clock.now() >= from,
		isPlaced: true
	})) }));
	on("ui.toast", (_, e) => {
		w.toasts.push(e.text);
		w.toastOptions.push({
			place: e.place,
			key: e.key,
			priority: e.priority
		});
		return { value: void 0 };
	});
	on("ui.copy", (_, e) => {
		w.copied.push(e.text);
		return { value: { isCopied: true } };
	});
	on("session.cwd", () => ({ value: cwd }));
	on("fs.stat", (_, e) => config !== void 0 && e.path === CONFIG ? { value: {
		kind: "file",
		size: config.length,
		mtimeMs: 0,
		isLink: false
	} } : { deny: `ENOENT: ${e.path}` });
	on("fs.read", (_, e) => {
		if (config === void 0 || e.path !== CONFIG) throw new Error(`ENOENT: ${e.path}`);
		return { value: config };
	});
	on("process.run", async (_, e) => {
		const argv = [...e.argv];
		const line = argv.join(" ");
		w.ran.push(argv);
		if (argv[0] === "uname") return ok(mac ? "Darwin\n" : "Linux\n");
		if (argv[0] === "gh") {
			if (gh === "timeout") throw new Error("process timed out");
			return pr === null ? ok("", 1, "no pull requests found for branch") : ok(pr);
		}
		if (argv[0] === "git") {
			if (line.includes(" status ")) return ok(`# branch.oid abc1234def\n# branch.head feat/x\n# branch.upstream ${upstream}\n`);
			if (line.includes("--get-regexp")) return ok(`remote.origin.url ${remote}\n`);
			if (line.endsWith("branch.feat/x.remote")) return ok("origin\n");
			if (line.includes("symbolic-ref")) return ok("origin/main\n");
			return ok("", 1);
		}
		if (argv[0] === "sh" && argv[2]?.startsWith("mode=c")) {
			const rest = argv.slice(4);
			const cut = rest.indexOf("--");
			const commands = rest.slice(0, cut);
			const wanted = rest.slice(cut + 1);
			return ok([...commands.filter((c) => installed.includes(c)).map((c) => `c\t${c}\t${BIN}/${c}\n`), ...wanted.filter((p) => paths.includes(p)).map((p) => `p\t${p}\n`)].join(""));
		}
		if (argv[0] === "sh" && argv[2]?.startsWith("command -v")) return ok("", argv[4] === "gh" && !noGh || installed.includes(argv[4] ?? "") ? 0 : 1);
		if (argv[0] === XDG && argv[1] === "--print-id") return ok("", printId);
		if (startsWith(argv, DETACH)) {
			if (hold) await new Promise((release) => hold.release = release);
			w.launched.push(argv.slice(DETACH.length));
			w.launchCwds.push(e.init?.cwd);
			return ok("");
		}
		return ok("", 1);
	});
	return w;
}
async function start($, on, surface = "terminal") {
	on("command.register", (_, e) => ({ value: { command: e.name } }));
	on("session.start", (_, e) => ({ cwd: e.cwd }));
	await $.session.start({
		cwd: "/repo",
		surface,
		isInteractive: true
	});
}
/** Everything the pane says. */
async function paneText($, surface = "terminal") {
	const pane = await $.ui.mount({
		...PANE,
		surface
	});
	const texts = await pane.findAll({ type: "Text" });
	await pane.unmount();
	return texts.map((t) => t.text).join(" ");
}
/** The keys of the pane's buttons. */
async function buttonKeys($, surface = "terminal") {
	const pane = await $.ui.mount({
		...PANE,
		surface
	});
	const keys = (await pane.findAll({ type: "Button" })).map((b) => String(b.key));
	await pane.unmount();
	return keys;
}
test("/git opens the branch's pull request on the forge", async ($, on) => {
	const w = world(on);
	await start($, on);
	for (const surface of ["terminal", "desktop"]) {
		w.launched = [];
		await $.command.run({
			...RUN,
			command: "git"
		});
		await clock.advance(600);
		const pane = await $.ui.mount({
			...PANE,
			surface
		});
		await pane.press({ key: "pr" });
		await pane.unmount();
		expect(w.launched).toEqual([[`${BIN}/xdg-open`, "https://github.com/me/repo/pull/12"]]);
	}
});
test("a row that cannot run starts nothing", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	expect(await pane.find({
		type: "Button",
		key: "create"
	})).toBeUndefined();
	await pane.press({ key: "kit-key-4" });
	await pane.unmount();
	expect(w.launched).toEqual([]);
	expect(w.toasts).toEqual(["Create pull request: PR #12 is open"]);
});
test("what open says replaces the line before it, and a failure ranks above a notice", async ($, on) => {
	const w = world(on, { installed: ["code", "nautilus"] });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "pr" });
	await pane.unmount();
	const [first] = w.toastOptions;
	expect(first).toMatchObject({
		place: "bar",
		key: "open",
		priority: "medium"
	});
	w.toastOptions.length = 0;
	const again = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await again.press({ key: "pr" });
	await again.unmount();
	expect(w.toastOptions).toEqual([first]);
});
test("without a pull request, create links the compare page into the default branch", async ($, on) => {
	const w = world(on, { pr: null });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "create" });
	await pane.unmount();
	expect(w.launched).toContainEqual([`${BIN}/xdg-open`, "https://github.com/me/repo/compare/main...feat/x?expand=1"]);
});
test("the copy row puts the branch name on the clipboard", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "copy" });
	await pane.unmount();
	expect(w.copied).toEqual(["feat/x"]);
	expect(w.launched).toEqual([]);
});
test("a repository on a host nobody named has no forge links", async ($, on) => {
	const w = world(on, { remote: "git@git.example.com:team/repo.git" });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	expect(await pane.find({
		type: "Button",
		key: "repo"
	})).toBeUndefined();
	await pane.press({ key: "kit-key-1" });
	await pane.unmount();
	expect(w.toasts).toEqual(["Open repository: no supported remote"]);
	expect(w.launched).toEqual([]);
});
test("/open hands the checkout to an installed app and not to a missing one", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	expect(await pane.find({
		type: "Button",
		key: "smerge"
	})).toBeUndefined();
	await pane.press({ key: "kit-key-3" });
	expect(w.launched).toEqual([]);
	expect(w.toasts).toEqual(["Sublime Merge: not installed"]);
	await pane.press({ key: "code" });
	await pane.unmount();
	expect(w.launched).toEqual([[`${BIN}/code`, "/repo"]]);
	expect(w.launchCwds).toEqual(["/repo"]);
});
for (const { label, options, argv } of [{
	label: "the desktop's terminal on Linux",
	options: { installed: [...DEFAULT_INSTALLED, "xdg-terminal-exec"] },
	argv: [XDG, `--dir=${CHECKOUT}`]
}, {
	label: "Terminal.app on macOS",
	options: {
		mac: true,
		installed: ["open"],
		paths: []
	},
	argv: [
		`${BIN}/open`,
		"-a",
		"Terminal",
		CHECKOUT
	]
}]) test(`/open Terminal uses ${label} in the checkout`, async ($, on) => {
	const w = world(on, {
		...options,
		cwd: CHECKOUT
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "terminal" });
	await pane.unmount();
	expect(w.launched).toEqual([argv]);
	expect(w.launchCwds).toEqual([CHECKOUT]);
});
test("/open on macOS offers the apps whose bundle exists", async ($, on) => {
	const w = world(on, {
		mac: true,
		installed: ["open"],
		paths: ["/Applications/Zed.app"]
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	const keys = await buttonKeys($);
	expect(keys).toContain("zed");
	expect(keys).not.toContain("code");
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "zed" });
	await pane.unmount();
	expect(w.launched).toEqual([[
		`${BIN}/open`,
		"-a",
		"Zed",
		"/repo"
	]]);
});
test("on macOS a link goes to `open`", async ($, on) => {
	const w = world(on, {
		mac: true,
		installed: ["open"]
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "pr" });
	await pane.unmount();
	expect(w.launched).toEqual([[`${BIN}/open`, "https://github.com/me/repo/pull/12"]]);
});
test("/open Terminal is unavailable without a launcher", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	expect(await paneText($)).toContain("not installed");
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	expect(await pane.find({
		type: "Button",
		key: "terminal"
	})).toBeUndefined();
	await pane.press({ key: "kit-key-5" });
	await pane.unmount();
	expect(w.toasts).toEqual(["Terminal: not installed"]);
	expect(w.launched).toEqual([]);
});
const inverseIn = (n) => typeof n !== "object" || n === null ? 0 : (n.props?.inverse ? 1 : 0) + (n.children ?? []).reduce((sum, c) => sum + inverseIn(c), 0);
/**
* The row buttons that draw the kit's focus bar. In the terminal each row that can run is one card
* Button: the list kit draws the keyboard's row inverse, there is no pointer.
*/
const marked = async (ui) => (await ui.findAll({ type: "Button" })).filter((b) => !String(b.key).startsWith("kit-") && b.key !== "frame:close" && inverseIn(b) > 0).map((b) => String(b.key));
test("the terminal pane keeps its rows' keys, the keyboard on the pull request, and Close", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	const said = (await pane.findAll({ type: "Text" })).map((t) => t.text).join("\n");
	expect(said).toContain("Git");
	expect(said).toContain("me/repo");
	expect(said).toMatch(/ 3 Open pull request #12/);
	expect(said).not.toContain("❯");
	expect(await marked(pane)).toEqual(["pr"]);
	expect(said).toContain("Close ×");
	for (const key of ["kit-key-1", "kit-key-6"]) expect(await pane.find({
		type: "Button",
		key
	})).toBeDefined();
	await pane.press({ key: "frame:close" });
	await pane.unmount();
	expect(w.closed).toEqual(["open"]);
	expect(w.launched).toEqual([]);
});
test("the engine records the pane's focus after the open resolved: the pane still holds the keys", async ($, on) => {
	world(on, { focusLateMs: 200 });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.settle();
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	expect(await pane.find({
		type: "Text",
		text: /Keys here/
	})).toBeDefined();
	await clock.advance(1e3);
	expect(await pane.find({
		type: "Text",
		text: /Keys here/
	})).toBeUndefined();
	await pane.unmount();
});
test("bare /open shows the folder menu, with a row to copy the path", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	const keys = await buttonKeys($);
	expect(await paneText($)).toContain("Open folder");
	expect(keys).toEqual(expect.arrayContaining([
		"code",
		"files",
		"copy"
	]));
	expect(keys).not.toContain("notes");
	expect(await paneText($)).not.toContain("Notes");
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "copy" });
	await pane.unmount();
	expect(w.copied).toEqual(["/repo"]);
});
test("/open plan is gone: the folder menu opens as for a bare /open", async ($, on) => {
	world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open",
		args: "plan"
	});
	await clock.advance(600);
	expect(await paneText($)).toContain("Open folder");
});
/** The row the keyboard starts on, as the terminal draws it. */
const pointed = async ($) => {
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	const keys = await marked(pane);
	await pane.unmount();
	return keys;
};
test("open.json puts its apps first, and the first installed one is preselected", async ($, on) => {
	const w = world(on, { config: JSON.stringify({ apps: [
		{ id: "zed" },
		{ id: "files" },
		{ id: "code" }
	] }) });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	const keys = await buttonKeys($);
	expect(keys.filter((k) => !k.startsWith("kit-") && k !== "frame:close")).toEqual([
		"files",
		"code",
		"copy"
	]);
	const text = await paneText($);
	expect(text.indexOf("Zed")).toBeLessThan(text.indexOf("Files"));
	expect(text.indexOf("Files")).toBeLessThan(text.indexOf("VS Code"));
	expect(text.indexOf("VS Code")).toBeLessThan(text.indexOf("Sublime Merge"));
	expect(await pointed($)).toEqual(["files"]);
	expect(w.toasts).toEqual([]);
});
test("open.json adds an app of its own, started in a terminal", async ($, on) => {
	const w = world(on, {
		installed: [
			...DEFAULT_INSTALLED,
			"xdg-terminal-exec",
			"nvim"
		],
		config: JSON.stringify({ apps: [{
			id: "nvim",
			label: "Neovim",
			command: "nvim",
			dir: ["{dir}"],
			terminal: true
		}] })
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	expect(await paneText($)).toContain("Neovim");
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "nvim" });
	await pane.unmount();
	expect(w.launched).toEqual([[
		XDG,
		"--dir=/repo",
		`${BIN}/nvim`,
		"/repo"
	]]);
	expect(w.launchCwds).toEqual(["/repo"]);
	expect(w.toasts).toEqual([]);
});
test("open.json hides a built-in app", async ($, on) => {
	world(on, { config: JSON.stringify({ apps: [{
		id: "zed",
		hidden: true
	}] }) });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	const text = await paneText($);
	expect(text).not.toContain("Zed");
	expect(text).toContain("Sublime Merge");
	expect(text).toContain("VS Code");
});
test("open.json names a self-hosted forge, and /git links it", async ($, on) => {
	const w = world(on, {
		remote: "git@git.example.com:team/sub/repo.git",
		pr: null,
		config: JSON.stringify({ forges: { "Git.Example.com": "gitlab" } })
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "repo" });
	await pane.unmount();
	expect(w.launched).toEqual([[`${BIN}/xdg-open`, "https://git.example.com/team/sub/repo"]]);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const again = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await again.press({ key: "branch" });
	await again.unmount();
	expect(w.launched[1]).toEqual([`${BIN}/xdg-open`, "https://git.example.com/team/sub/repo/-/tree/feat/x"]);
});
test("a forge that is none of the three is reported", async ($, on) => {
	const w = world(on, { config: JSON.stringify({ forges: { "git.example.com": "gitea" } }) });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	expect(w.toasts).toHaveLength(1);
	expect(w.toasts[0]).toMatch(/^open\.json: .*gitea/);
});
test("a broken open.json is a toast, and the built-in apps still work", async ($, on) => {
	const w = world(on, { config: "{ not json" });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "code" });
	await pane.unmount();
	expect(w.toasts).toHaveLength(1);
	expect(w.toasts[0]).toMatch(/^open\.json:/);
	expect(w.launched).toEqual([[`${BIN}/code`, "/repo"]]);
});
test("a broken open.json is a toast in /git too", async ($, on) => {
	const w = world(on, { config: "[1, 2]" });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	expect(w.toasts).toHaveLength(1);
	expect(w.toasts[0]).toMatch(/^open\.json:/);
});
test("a link with no browser installed says so and starts nothing", async ($, on) => {
	const w = world(on, { installed: ["code", "nautilus"] });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "pr" });
	await pane.unmount();
	expect(w.launched).toEqual([]);
	expect(w.toasts).toEqual(["No browser app is installed to open the link"]);
});
for (const surface of ["desktop", "vscode"]) {
	/** The pane as the host opens it: titled with its menu's name. */
	const mount = ($, title) => $.ui.mount({
		...PANE,
		props: {
			...PANE.props,
			title
		},
		surface
	});
	/** What the mounted pane's Text shows, in order; a Text inside a Text is one line, once. */
	const said = async (pane) => [...new Set((await pane.findAll({ type: "Text" })).map((t) => t.text))];
	test(`${surface}: /git draws a row per action, and a press runs it`, async ($, on) => {
		const w = world(on);
		await start($, on, surface);
		await $.command.run({
			...RUN,
			command: "git"
		});
		await clock.advance(600);
		const pane = await $.ui.mount({
			...PANE,
			surface
		});
		await expectNative(pane);
		expect(await said(pane)).toEqual(expect.arrayContaining([
			"me/repo",
			"Open repository",
			"github.com",
			"Open pull request #12"
		]));
		for (const key of ["pr", "copy"]) expect(await pane.find({
			type: "Button",
			key
		})).toBeDefined();
		expect(await pane.find({
			type: "Button",
			key: "create"
		})).toBeUndefined();
		expect(await pane.find({
			type: "Text",
			text: "Create pull request"
		})).toBeDefined();
		await pane.press({ key: "pr" });
		await pane.unmount();
		expect(w.launched).toEqual([[`${BIN}/xdg-open`, "https://github.com/me/repo/pull/12"]]);
		await $.command.run({
			...RUN,
			command: "git"
		});
		await clock.advance(600);
		const again = await $.ui.mount({
			...PANE,
			surface
		});
		await again.press({ key: "copy" });
		await again.unmount();
		expect(w.launched).toHaveLength(1);
		expect(w.copied).toEqual(["feat/x"]);
	});
	test(`${surface}: without a pull request, create is a button`, async ($, on) => {
		const w = world(on, { pr: null });
		await start($, on, surface);
		await $.command.run({
			...RUN,
			command: "git"
		});
		await clock.advance(600);
		const pane = await $.ui.mount({
			...PANE,
			surface
		});
		await expectNative(pane);
		await pane.press({ key: "create" });
		await pane.unmount();
		expect(w.launched).toContainEqual([`${BIN}/xdg-open`, "https://github.com/me/repo/compare/main...feat/x?expand=1"]);
	});
	test(`${surface}: /open draws the folder menu, and a press opens the terminal`, async ($, on) => {
		const w = world(on, { installed: [...DEFAULT_INSTALLED, "xdg-terminal-exec"] });
		await start($, on, surface);
		await $.command.run({
			...RUN,
			command: "open"
		});
		await clock.advance(600);
		const pane = await mount($, "Open folder");
		await expectNative(pane);
		const keys = (await pane.findAll({ type: "Button" })).map((b) => b.key);
		expect(keys).toEqual(expect.arrayContaining([
			"code",
			"terminal",
			"copy"
		]));
		expect(keys).not.toContain("notes");
		expect(keys).not.toContain("smerge");
		expect(await said(pane)).toEqual(expect.arrayContaining(["Sublime Merge", "not installed"]));
		expect(await said(pane)).toContain("Terminal");
		expect(await said(pane)).not.toContain("Notes");
		await pane.press({ key: "terminal" });
		await pane.unmount();
		expect(w.launched).toEqual([[XDG, "--dir=/repo"]]);
		expect(w.launchCwds).toEqual(["/repo"]);
	});
	test(`${surface}: no row carries a hotkey and no hint is drawn`, async ($, on) => {
		world(on);
		await start($, on, surface);
		await $.command.run({
			...RUN,
			command: "open"
		});
		await clock.advance(600);
		const pane = await mount($, "Open folder");
		for (const b of await pane.findAll({ type: "Button" })) expect(b.props.hotkey).toBeUndefined();
		expect((await said(pane)).join(" ")).not.toMatch(/Enter|Esc/);
		await pane.unmount();
	});
	test(`${surface}: an app from open.json is a row with a button`, async ($, on) => {
		const w = world(on, {
			installed: [...DEFAULT_INSTALLED, "idea"],
			config: JSON.stringify({ apps: [{
				id: "idea",
				label: "IntelliJ",
				command: "idea",
				dir: ["{dir}"]
			}] })
		});
		await start($, on, surface);
		await $.command.run({
			...RUN,
			command: "open"
		});
		await clock.advance(600);
		const pane = await mount($, "Open folder");
		await expectNative(pane);
		expect(await said(pane)).toContain("IntelliJ");
		await pane.press({ key: "idea" });
		await pane.unmount();
		expect(w.launched).toEqual([[`${BIN}/idea`, "/repo"]]);
	});
}
test("a press just after the rows come is ignored, and taken after the settling time", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "code" });
	await clock.advance(600 - 1);
	await pane.press({ key: "kit-key-1" });
	expect(w.launched).toEqual([]);
	expect(w.closed).toEqual([]);
	await clock.advance(1);
	await pane.press({ key: "code" });
	await pane.unmount();
	expect(w.launched).toEqual([[`${BIN}/code`, "/repo"]]);
});
test("a press while another is under way is dropped", async ($, on) => {
	const hold = {};
	const w = world(on, { hold });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	const first = pane.press({ key: "code" });
	for (let i = 0; i < 20 && !hold.release; i++) await clock.advance(0);
	expect(hold.release).toBeDefined();
	await pane.press({ key: "files" });
	hold.release?.();
	await first;
	await pane.unmount();
	expect(w.launched).toEqual([[`${BIN}/code`, "/repo"]]);
});
test("a gh that times out is `gh could not say`, not `gh not installed`", async ($, on) => {
	world(on, { gh: "timeout" });
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	const text = await paneText($);
	expect(text).toContain("gh could not say");
	expect(text).not.toContain("gh not installed");
});
test("a gh that is not installed says so", async ($, on) => {
	world(on, {
		gh: "timeout",
		installed: ["xdg-open"],
		noGh: true
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	expect(await paneText($)).toContain("gh not installed");
});
test("a web remote keeps its port and scheme, and open.json names the host with its port", async ($, on) => {
	const w = world(on, {
		remote: "http://git.example.com:8443/team/repo.git",
		config: JSON.stringify({ forges: { "git.example.com:8443": "gitlab" } })
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "repo" });
	await pane.unmount();
	expect(w.launched).toEqual([[`${BIN}/xdg-open`, "http://git.example.com:8443/team/repo"]]);
});
test("a branch that tracks another name links the upstream's", async ($, on) => {
	const w = world(on, {
		upstream: "origin/feature/real-name",
		pr: null
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	await pane.press({ key: "branch" });
	await pane.unmount();
	expect(w.launched).toEqual([[`${BIN}/xdg-open`, "https://github.com/me/repo/tree/feature/real-name"]]);
});
test("/open Terminal is `not set up` while the launcher has no terminal chosen", async ($, on) => {
	const w = world(on, {
		installed: [...DEFAULT_INSTALLED, "xdg-terminal-exec"],
		printId: 1
	});
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	expect(await paneText($)).toContain("not set up");
	const pane = await $.ui.mount({
		...PANE,
		surface: "terminal"
	});
	expect(await pane.find({
		type: "Button",
		key: "terminal"
	})).toBeUndefined();
	await pane.press({ key: "kit-key-5" });
	await pane.unmount();
	expect(w.toasts).toEqual(["Terminal: not set up"]);
	expect(w.launched).toEqual([]);
});
/** The menu a popover is drawn from: the folder menu, as `buildFolder` makes it. */
const FOLDER = {
	kind: "folder",
	title: "Open folder",
	rows: [
		{
			id: "code",
			label: "VS Code",
			action: {
				kind: "launch",
				argv: ["code"]
			}
		},
		{
			id: "zed",
			label: "Zed",
			unavailable: "not installed"
		},
		{
			id: "files",
			label: "Files",
			action: {
				kind: "launch",
				argv: ["nautilus"]
			}
		},
		{
			id: "copy",
			label: "Copy path",
			action: {
				kind: "copy",
				text: "/repo",
				what: "path"
			}
		}
	]
};
test("only the footer's click on a fullscreen terminal with room floats the menu", () => {
	const room = {
		columns: 40,
		rows: 8
	};
	const click = {
		origin: {
			kind: "plugin",
			name: "footer"
		},
		presentation: { isFullscreen: true }
	};
	expect(asksForFloat(click, room)).toBe(true);
	expect(asksForFloat({
		...click,
		origin: { kind: "plugin" }
	}, room)).toBe(true);
	expect(asksForFloat({
		...click,
		origin: {
			kind: "plugin",
			name: "spellfix"
		}
	}, room)).toBe(false);
	expect(asksForFloat({
		...click,
		origin: { kind: "composer" }
	}, room)).toBe(false);
	expect(asksForFloat({
		...click,
		presentation: { isFullscreen: false }
	}, room)).toBe(false);
	expect(asksForFloat(click, void 0)).toBe(false);
	expect(asksForFloat(click, {
		columns: 20,
		rows: 8
	})).toBe(false);
	expect(asksForFloat(click, {
		columns: 40,
		rows: 3
	})).toBe(false);
});
test("the popover is the pre-sheet dropdown: padded labels, no numbers, Close in the foot", () => {
	const lines = drawPopover(FOLDER, {
		columns: 40,
		rows: 8
	});
	const said = (n) => (lines[n]?.spans ?? []).map((s) => s.text).join("");
	expect(lines).toHaveLength(FOLDER.rows.length + 2);
	expect(said(0)).toContain("Open folder");
	expect(said(1)).toMatch(/^│ {2}VS Code/);
	expect(lines.some((line) => line.spans.some((s) => s.text === "Close"))).toBe(false);
	const foot = lines.at(-1);
	expect(foot?.spans.some((s) => s.hit === CLOSE)).toBe(true);
	expect(foot?.spans.map((s) => s.text).join("")).toMatch(/Close/);
	expect(closeOf(CLOSE)).toBe("close");
	const hits = lines.flatMap((line) => line.spans.flatMap((s) => s.hit ? [s.hit] : []));
	expect(hits).toContain("code");
	expect(hits).toContain("copy");
	expect(hits).toContain("zed");
	expect(lines.some((line) => line.spans.some((s) => s.text.includes("not installed")))).toBe(true);
	expect(new Set(lines.map((l) => spansWidth(l.spans))).size).toBe(1);
});
test("a menu with choices left over pages by a row of its own, and says how many", () => {
	const rows = Array.from({ length: 12 }, (_, i) => ({
		id: `app${i}`,
		label: `App ${i}`,
		action: {
			kind: "launch",
			argv: ["app"]
		}
	}));
	const room = {
		columns: 40,
		rows: 8
	};
	const menu = {
		...FOLDER,
		rows
	};
	const said = (lines) => lines.flatMap((l) => l.spans.map((s) => s.text)).join("");
	const first = drawPopover(menu, room, 0);
	expect(first.some((line) => line.spans.some((s) => s.hit === PAGE))).toBe(true);
	expect(said(first)).toContain("App 4");
	expect(said(first)).not.toContain("App 9");
	const start = nextStart(menu, room, 0);
	expect(start).toBeGreaterThan(0);
	const second = drawPopover(menu, room, start);
	expect(said(second)).not.toEqual(said(first));
	expect(nextStart(menu, room, start + start + 1)).toBe(0);
	const noted = {
		...menu,
		rows: menu.rows.map((row, i) => ({
			...row,
			description: i % 2 ? `deed ${i}` : void 0
		}))
	};
	const column = (lines) => lines.map((l) => l.spans.map((s) => s.text).join("")).map((text) => text.indexOf("deed ")).filter((at) => at > 0);
	const windows = [column(drawPopover(noted, room, 0)), column(drawPopover(noted, room, nextStart(noted, room, 0)))];
	expect(windows[0]?.length).toBeGreaterThan(0);
	expect(windows[1]?.length).toBeGreaterThan(0);
	expect(new Set(windows.flat()).size).toBe(1);
	const short = drawPopover(FOLDER, room);
	expect(short.some((line) => line.spans.some((s) => s.hit === PAGE))).toBe(false);
	expect(short).toHaveLength(FOLDER.rows.length + 2);
});
test("a room too small for a dropdown draws nothing, so the pane takes the menu", () => {
	expect(drawPopover(FOLDER, {
		columns: 20,
		rows: 8
	})).toBeUndefined();
	expect(drawPopover(FOLDER, {
		columns: 40,
		rows: 3
	})).toBeUndefined();
});
/** The git menu, as `buildGit` makes it: a repository in the context, rows that cannot run. */
const GIT = {
	kind: "git",
	title: "Git",
	context: "me/repo",
	rows: [
		{
			id: "repo",
			label: "Open repository",
			unavailable: "no supported remote"
		},
		{
			id: "branch",
			label: "Open branch",
			unavailable: "no supported remote"
		},
		{
			id: "copy",
			label: "Copy branch name",
			action: {
				kind: "copy",
				text: "feat/x",
				what: "branch"
			}
		}
	]
};
test("the branch's menu is the same dropdown: its context in the rule, its rows as they are", () => {
	const lines = drawPopover(GIT, {
		columns: 40,
		rows: 8
	});
	const top = lines[0]?.spans.map((s) => s.text).join("") ?? "";
	expect(top).toContain("Git");
	expect(top).toContain("me/repo");
	expect(lines).toHaveLength(GIT.rows.length + 2);
	const notes = lines.map((l) => l.spans.map((s) => s.text).join(""));
	expect(notes.join("\n")).toContain("no supported");
	expect(notes[0]).toContain("me/repo");
	const hits = lines.flatMap((line) => line.spans.flatMap((s) => s.hit ? [s.hit] : []));
	expect(hits).toContain("repo");
	expect(hits).toContain("branch");
	expect(hits).toContain("copy");
});
test("a typed /git is the pane on every terminal, and a footer click with no cell too", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "git"
	});
	await clock.advance(600);
	expect(w.opened).toEqual(["open"]);
	await $.command.run({
		...RUN,
		command: "git",
		origin: {
			kind: "plugin",
			name: "footer"
		}
	});
	await clock.advance(600);
	expect(w.opened).toEqual(["open", "open"]);
	expect(await paneText($)).toContain("Git");
});
test("a click on the checkout with no cell beside the prompt takes the pane, as /open does", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open",
		origin: {
			kind: "plugin",
			name: "footer"
		}
	});
	await clock.advance(600);
	expect(w.opened).toEqual(["open"]);
	expect(await paneText($)).toContain("Open folder");
});
test("a click on the checkout floats the menu from the cell that reported a room", async ($, on) => {
	const w = world(on);
	await start($, on);
	const cell = await $.ui.mount({
		plugin: "open",
		surface: "terminal",
		component: "BesidePrompt",
		props: {
			maxColumns: 20,
			floatColumns: 60,
			floatRows: 12,
			isWorking: false,
			view: {}
		},
		viewport: {
			columns: 160,
			rows: 45,
			isFullscreen: true
		}
	});
	expect(await cell.findAll({ type: "Client" })).toEqual([]);
	await $.command.run({
		...RUN,
		command: "open",
		origin: {
			kind: "plugin",
			name: "footer"
		}
	});
	await clock.advance(600);
	expect(w.opened).toEqual([]);
	expect(await cell.findAll({ type: "Client" })).toHaveLength(1);
	await cell.unmount();
});
test("the menu is drawn no wider than what a cell beside the prompt leaves it", async ($, on) => {
	world(on);
	await start($, on);
	const viewport = {
		columns: 160,
		rows: 45,
		isFullscreen: true
	};
	const cell = await $.ui.mount({
		plugin: "open",
		surface: "terminal",
		component: "BesidePrompt",
		props: {
			maxColumns: 53,
			floatColumns: 40,
			floatRows: 12,
			isWorking: false,
			view: {}
		},
		viewport
	});
	const hint = await $.ui.mount({
		plugin: "open",
		component: "PromptHint",
		requestId: "hint",
		props: {
			isDraft: false,
			isWorking: false,
			hint: "? for shortcuts"
		},
		surface: "terminal",
		viewport
	});
	await $.command.run({
		...RUN,
		command: "git",
		origin: {
			kind: "plugin",
			name: "footer"
		}
	});
	await clock.advance(600);
	const width = async () => Number((await cell.find({ type: "Client" }))?.props?.width ?? NaN);
	const whole = await width();
	expect(whole).toBeGreaterThan(28);
	await hint.resize({
		columns: 144,
		rows: 0,
		in: "kit-ruler"
	});
	expect(await width()).toBeLessThanOrEqual(28);
	await hint.resize({
		columns: 156,
		rows: 0,
		in: "kit-ruler"
	});
	expect(await width()).toBe(whole);
	await hint.unmount();
	await cell.unmount();
});
test("a press on the footer's checkout or branch opens the menu here, and runs no command", { plugins: [{
	name: "footer",
	register(on) {
		on("ui.render", { component: "PromptHint" }, async ($, e) => {
			const { Box, Button, Text } = $.ui.resolve(e);
			return /* @__PURE__ */ h(Box, { flexDirection: "row" }, /* @__PURE__ */ h(Button, {
				key: "path",
				label: "checkout",
				onPress: () => $.ui.toast("open")
			}, /* @__PURE__ */ h(Text, null, "~/repo")), /* @__PURE__ */ h(Button, {
				key: "branch",
				label: "branch",
				onPress: () => $.ui.toast("git")
			}, /* @__PURE__ */ h(Text, null, "main")), /* @__PURE__ */ h(Button, {
				key: "model",
				label: "model",
				onPress: () => $.ui.toast("model")
			}, /* @__PURE__ */ h(Text, null, "opus")));
		});
	}
}] }, async ($, on) => {
	const w = world(on);
	await start($, on);
	const hint = await $.ui.mount({
		plugin: "footer",
		component: "PromptHint",
		requestId: "footer",
		props: {
			isDraft: false,
			isWorking: false,
			hint: "? for shortcuts"
		},
		surface: "terminal",
		viewport: {
			columns: 160,
			rows: 45
		}
	});
	await hint.press({ key: "path" });
	await clock.advance(600);
	expect(w.opened).toEqual(["open"]);
	expect(await paneText($)).toContain("Open folder");
	await hint.press({ key: "branch" });
	await clock.advance(600);
	expect(await paneText($)).toContain("Git");
	await hint.press({ key: "model" });
	expect(w.toasts).toEqual(["model"]);
	await hint.unmount();
});
test("a typed /open is the pane on every terminal", async ($, on) => {
	const w = world(on);
	await start($, on);
	await $.command.run({
		...RUN,
		command: "open"
	});
	await clock.advance(600);
	expect(w.opened).toEqual(["open"]);
});
