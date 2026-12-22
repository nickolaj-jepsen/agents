import { atom, read, update } from "claude-code";
import { A as moreText, B as tokens, C as clamp, D as inline, E as hitSpans, F as textOf, H as ctxOf, I as truncate, L as truncateSpans, M as scrolled, N as span, O as line, P as spansWidth, R as wrapSpans, S as cellWidth, T as escapeMarkdown, U as holds, V as can, W as surfaces, _ as ringLanding, a as probeArgv, b as block, c as readyChecks, d as ring, f as scrollPane, g as ringKey, h as isSeatRest, i as preferred, j as rail, k as literal, l as keysHint, m as SEAT, n as choices, o as readConfig, p as stack, r as configPath, s as readProbe, t as DETACH, u as paintLines, v as seated, w as controlStyle, x as capital, y as blank, z as meaningOf } from "./apps-Cv8SaVBR.js";

// ../../packages/ui/core/src/manifest.ts
/** A contract's model fields, checked against the model type: a field left out is an error. */
const modelFields = () => (keys) => keys;

// ../../packages/ui/components/frame/src/contract.ts
/** The control a close action is, as a drawn span's `hit`. */
const closeHit = (action) => `frame:${action}`;
/** The close action a `hit` names. */
const closeOf = (hit) => hit === "frame:close" || hit === "frame:discard" || hit === "frame:keep" ? hit.slice(6) : void 0;
/** Where the frame puts its body, and the rows it takes besides. */
const captionFrameLayout = {
	/** Cells and rows from the frame's corner to the body's. */
	x: 2,
	y: 2,
	/** Rows of the frame, its notice and its buttons. */
	chrome: 5,
	/** Cells of the top rule the caption may not take. */
	reserved: 5
};
const frameFields = modelFields()([
	"title",
	"caption",
	"end",
	"close",
	"body",
	"footer",
	"notice",
	"width",
	"hostTitle",
	"head",
	"actions"
]);

// ../../packages/ui/core/src/chords.ts
/**
* The two-key chords of Claude Code's terminal, one per mod, as `ui.key` spells them: the
* whole chord in one `key` (`ctrl+x n`). The engine raises one only when nothing of the
* person's binds it. No host imports, so a spec reads the table as it is.
*/
/** The key every chord starts with. */
const CHORD_PREFIX = "ctrl+x";
/**
* Each mod's chord: the letter after the prefix. A letter belongs to one mod. Claude Code
* 2.1.337 keeps `ctrl+x a` and `ctrl+x r` for itself, and 2.1.352 `ctrl+x o` and `ctrl+x y`
* too (allow once, always allow): none of them ever reaches a `ui.key` hook. The other letters
* probed (`d`, `f`, `g`, `i`, `l`, `n`, `q`, `w`) arrive.
*/
const CHORDS = {
	answer: "q",
	docfix: "d",
	linear: "l",
	notes: "n",
	open: "f",
	git: "g",
	images: "i"
};
/**
* The `key` a `ui.key` hook is handed when the person presses `name`'s chord. Give it to the
* hook as its matcher (`on("ui.key", { key: chordKey("notes") }, ...)`): a hook with no `key`
* hears every key typed at the prompt, and each waits for its answer.
*/
const chordKey = (name) => `${CHORD_PREFIX} ${CHORDS[name]}`;

// ../../packages/ui/core/src/paint/host.tsx
/** Whether the event's surface draws with native controls (Desktop, VS Code, mobile), not cells. */
const isGui = (e) => e.surface !== "terminal";
/**
* The context of a `gui.tsx` function, from the event's resolved elements. Call it only where
* `isGui(e)` holds.
* @param els What `$.ui.resolve(e)` answered.
* @param events What a control does: `press` with its `hit`, `input` and `submit` with a field's text.
* The one reducer a mod wires for both surfaces. A bare function is `press` alone; events left out do nothing.
*/
const guiOf = (els, e, events = {}) => ({
	...ctxOf(e.surface, typeof events === "function" ? { press: events } : events),
	els
});
/**
* The one door through which a mod draws by surface itself: a terminal screen laid out to the
* cell beside a graphical one built from the kit's `gui.tsx`. Only the chosen drawing runs.
*/
function forSurface(e, drawings) {
	if (!isGui(e)) return drawings.tui();
	return (drawings[e.surface] ?? drawings.gui)();
}
/**
* The arguments of `$.ui.open` for a pane: yours, with the house style's (transparent, no fill)
* added. A pane is always opened through this.
* @param extra `id`, `title`, `focus`, `rows` and the rest of what the pane takes.
*/
const paneOptions = (extra) => ({
	...extra,
	backgroundColor: tokens.pane.backgroundColor
});
/** Says whether the pane holds the keyboard. */
async function holdKeys(pane, isHeld) {
	if (await pane.isHeld() !== isHeld) await pane.hold(isHeld);
}
/** Whether the pane `id` is drawn, as the engine records it: a band steps aside for it. */
async function isPaneUp($, id) {
	return (await $.ui.panes().catch(() => [])).some((p) => p.id === id && p.isPlaced);
}
/** Whether the pane `id` holds the keyboard, as the engine records it. */
async function isPaneFocused($, id) {
	return (await $.ui.panes().catch(() => [])).some((p) => p.id === id && p.isFocused);
}
/** Says the pane holds the keyboard once the engine records that it does. */
async function holdIfFocused($, pane) {
	if (await isPaneFocused($, pane.id)) await holdKeys(pane, true);
}
/**
* How long after an open the pane's focus is read again. The engine can record the focus an open
* gave a frame or more after the open resolves, later on a busy machine, and no `ui.focus` says so
* then: read once, the pane says "Keys here" while it holds them.
*/
const REREAD_MS = [
	100,
	300,
	1e3
];
/**
* After an open with `focus` was placed: the pane takes the keyboard, unless a click left it in
* the prompt, and the engine's record of it, which can come after the open, is read again then.
* A key's hook has 50 ms to ask for the pane, and past that the engine opens it as unasked, which
* below 144 columns is not drawn: ask for the pane first, read what it shows while it opens, and
* call this once the open resolved.
*/
async function paneOpened($, pane) {
	await holdKeys(pane, await isPaneFocused($, pane.id));
	for (const ms of REREAD_MS) $.clock.after(ms, () => void holdIfFocused($, pane));
}
/**
* Takes the keyboard back for the pane: asking to open the open pane with focus brings it back
* while the prompt is empty.
* @param args The open's arguments, `paneOptions` with `focus`.
*/
async function reclaimPane($, pane, args) {
	await $.ui.open(await args()).catch(() => void 0);
	await holdIfFocused($, pane);
}
/** How long after a refused close the keys are taken back: once the engine has moved them to the prompt. */
const RECLAIM_MS = 50;
/**
* For a `ui.close` hook that refuses the close (an Escape the screen takes as its own): the
* engine hands the keys to the prompt either way, so the pane takes them back once it has.
* @param args As `reclaimPane`'s, read when the keys are taken back.
*/
function reclaimAfterRefusal($, pane, args) {
	$.clock.after(RECLAIM_MS, () => void reclaimPane($, pane, args));
}
/**
* The terminal's step in the pane's `ui.focus` hook, after any of the mod's own: the hook then
* answers `{}`, which keeps the engine's ring off the rows it would invert. A landing that is a
* step of the keys read with others, which no `ui.key` hook hears, is `move`; a person's click
* on a control is `hit`, with the `#n` that tells a control drawn twice apart cut off. Either
* way the pane now holds the keyboard.
* @param move A step of the screen's focus: -1 back, 1 on.
*/
async function paneFocus(pane, e, move, hit) {
	const at = e.element?.replace(/#\d+$/, "");
	if (!ringLanding(e.element, await pane.isHeld(), move) && at && e.origin.kind === "person") await hit?.(at);
	await holdKeys(pane, true);
}
/**
* The terminal's step in the pane's `ui.key` hook, after any of the mod's own: the event to pass
* on (`next`), or `undefined` when the screen took the key and the hook answers `{}`.
* @param els The elements the pane's `ring` was drawn with last.
* @param move A step of the screen's focus: -1 back, 1 on.
* @param isScrolled Whether the engine scrolls the pane's body: the arrows and page keys are
* passed on to it, and j and k as its scroll's.
*/
function paneKey(pane, e, els, move, isScrolled = false) {
	if (isScrolled) {
		if ([
			"up",
			"down",
			"pageup",
			"pagedown"
		].includes(e.key)) return e;
		if (e.key === "j") return {
			...e,
			action: "pane:scrollDown"
		};
		if (e.key === "k") return {
			...e,
			action: "pane:scrollUp"
		};
	}
	if (!ringKey(e, els, move)) return e;
	holdKeys(pane, true);
}
/**
* The rows a `ui.scroll` on the terminal's screen moves what it shows by: `rows` a notch of the
* wheel, else the engine's `by` (a page key). `undefined` when the move is the engine's to make:
* a body it scrolls (`isScrolled`), or a move a mod asked for.
*/
function paneScrollBy(e, rows, isScrolled = false) {
	if (isScrolled || e.origin.kind === "plugin") return void 0;
	return e.pointer ? rows * Math.sign(e.by) : e.by;
}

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
/** The platform `uname -s` names; nothing for an answer that is no name. */
function platformOfUname(ran) {
	if (ran?.exitCode !== 0) return void 0;
	const name = ran.stdout.trim();
	return name === "Darwin" ? "mac" : name ? "linux" : void 0;
}

// ../../packages/runtime/host/src/engine.ts
/**
* The host over Claude Code's engine, for a mod: `$.process`, `$.fs` and `$.env`. A version is
* the engine's own `$.fs` version, which it reads from the file's size and times: a rewrite of as
* many bytes within one tick of the volume's clock can keep it, which the engine documents.
*
* The engine takes `$` handed only to a function declared at the top of a module, so a mod calls
* `engineHost($)` in its hook and hands the lib what it answers.
*/
/** The engine's answer to a missing path ends ` failed: ENOENT`; a test engine's deny names it. */
const isMissing = (error) => /\b(ENOENT|ENOTDIR)\b/.test(error instanceof Error ? error.message : String(error));
/** The engine's version as the contract's, and back: a whole number above 0, or 0 for absent. */
const versionOf = (n) => n === void 0 ? void 0 : String(n);
const engineVersion = (v) => /^\d+$/.test(v) ? Number(v) : void 0;
/** The platform, once it was answered: a call that got no answer leaves it to be asked again. */
let platformAsked;
/** The engine as the contract's host. */
function engineHost($) {
	const run = async (argv, o = {}) => {
		try {
			const r = await $.process.run(argv, {
				timeoutMs: o.timeoutMs ?? 3e4,
				...o.cwd ? { cwd: o.cwd } : {},
				...o.stdin !== void 0 ? { stdin: o.stdin } : {}
			});
			return {
				exitCode: r.exitCode,
				stdout: r.stdout,
				stderr: r.stderr
			};
		} catch {
			return;
		}
	};
	const stat = async (path) => {
		const at = await $.fs.stat(path, { resolve: true }).catch((error) => {
			if (isMissing(error)) return void 0;
			throw error;
		});
		if (!at) return void 0;
		const version = versionOf(at.version);
		return {
			kind: at.kind,
			size: at.size,
			...at.realPath !== void 0 ? { realPath: at.realPath } : {},
			...version !== void 0 ? { version } : {}
		};
	};
	const read = async (path, o) => {
		if (o?.version === void 0) return $.fs.read(path);
		const text = await $.fs.read(path).catch((error) => {
			if (isMissing(error)) return void 0;
			throw error;
		});
		return (text === void 0 ? void 0 : await stat(path))?.version === o.version ? text : void 0;
	};
	return {
		run,
		read,
		write: async (path, text, o) => {
			if (o?.version === void 0) {
				await $.fs.write(path, text);
				return true;
			}
			const ifVersion = engineVersion(o.version);
			if (ifVersion === void 0) return false;
			return (await $.fs.write(path, text, { ifVersion })).isSet;
		},
		remove: async (path, o) => {
			if (o?.version === void 0) {
				await $.fs.remove(path).catch((error) => {
					if (!isMissing(error)) throw error;
				});
				return true;
			}
			const ifVersion = engineVersion(o.version);
			if (ifVersion === void 0) return false;
			if ((await $.fs.remove(path, { ifVersion }).catch((error) => {
				if (!isMissing(error)) throw error;
			}))?.isDeleted) return true;
			return o.version === "0" && await stat(path) === void 0;
		},
		list: async (dir) => (await $.fs.list(dir)).map((e) => ({
			name: e.name,
			kind: e.kind,
			size: e.size,
			mtimeMs: e.mtimeMs
		})),
		stat,
		env: (name) => {
			switch (name) {
				case "HOME": return $.env.get("HOME");
				case "XDG_CONFIG_HOME": return $.env.get("XDG_CONFIG_HOME");
				case "XDG_DATA_HOME": return $.env.get("XDG_DATA_HOME");
				case "CLAUDE_CONFIG_DIR": return $.env.get("CLAUDE_CONFIG_DIR");
			}
		},
		platform: () => {
			const asked = platformAsked ??= run(["uname", "-s"], { timeoutMs: 2e3 }).then(platformOfUname);
			return asked.then((platform) => {
				if (platform === void 0 && platformAsked === asked) platformAsked = void 0;
				return platform;
			});
		}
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
async function loadApps(host, times = {}) {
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

// ../../packages/runtime/notes/src/clean.ts
/**
* What may be drawn: text from a file, a file's name or a command's output with every control
* character made visible. The harnesses refuse a tree with one in a text (Claude Code) or hand it
* to the terminal as it is (pi: a clipboard write, a title, a cleared screen), and a note's text
* and a folder's names are not ours to trust.
*/
/** What stands in for a character that is not drawn. */
const REPLACEMENT = "�";
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
/**
* Characters that draw nothing or reorder what is around them: the bidi marks, embeddings,
* overrides and isolates, the zero-width space and the word joiner. A zero-width joiner stays: an
* emoji sequence needs it. `\uFEFF` is a byte-order mark, kept in a text and dropped from a title.
*/
const HIDDEN = /[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069]/g;
/**
* `text` with line ends as `\n` (`\r\n` and a lone `\r` both) and every other control character
* (C0 but tab and newline, DEL, C1) and every `HIDDEN` one as U+FFFD.
*/
const clean = (text) => text.replace(/\r\n?/g, "\n").replace(CONTROL, "�").replace(HIDDEN, "�");

// ../../packages/runtime/notes/src/hand.ts
/**
* Handing a note to something else: the app a file goes to, the browser an HTML note goes to,
* and the size past which a note is not read in the harness. Pure: a harness loads the apps
* (`@agents/launch`), starts the command and reads the file.
*/
/** A note larger than this is not read in the harness. */
const MAX_READ_BYTES = 262144;
/** `1.2 MiB`, `300 KiB`: a file's size in the fewest letters. */
const sizeText = (bytes) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MiB` : `${Math.max(1, Math.round(bytes / 1024))} KiB`;
/** Why a note of `bytes` is not read here; nothing for one that is. */
const tooLarge = (bytes) => bytes > 262144 ? `This note is ${sizeText(bytes)}, too large to read here. Open hands it to an app.` : void 0;
/** The `file://` link of a path, each part of it encoded. */
const fileUrl = (path) => `file://${path.split("/").map(encodeURIComponent).join("/")}`;
/**
* The command that opens `file` the given way: the first installed app that takes a file, or
* the first that takes a link.
*/
function handOff(apps, installed, file, way) {
	const offered = way === "browser" ? choices(apps, installed, {
		kind: "url",
		url: fileUrl(file)
	}) : choices(apps, installed, {
		kind: "file",
		file
	});
	const choice = preferred(offered);
	if (choice?.argv) return {
		argv: choice.argv,
		cwd: choice.cwd,
		label: choice.app.label
	};
	return { problem: nothingTook(offered, way) };
}
/** `Mine is not set up`, `Lazygit has no terminal to run it in`: why an app there cannot run. */
const whyNot = (choice) => choice.unavailable === "no terminal to run it in" ? `${choice.app.label} has no terminal to run it in` : `${choice.app.label} is ${choice.unavailable ?? "not available"}`;
/**
* Why nothing took the note. An app that is installed but cannot run says so, and names itself,
* so a terminal program with no terminal is not mistaken for an app that is not there; only
* apps that are not installed, or none at all, get the words that say where to add one.
*/
function nothingTook(offered, way) {
	const blocked = offered.filter((choice) => choice.unavailable !== void 0 && choice.unavailable !== "not installed");
	const [first] = blocked;
	if (!first) return way === "browser" ? "No app that opens a link is installed, so there is nothing to open the note in." : "No app that opens a file is installed. Add one to ~/.config/agents/open.json.";
	const more = blocked.length > 1 ? ` (and ${blocked.length - 1} more)` : "";
	return `${whyNot(first)}${more}, so there is nothing to open the note in.`;
}

// ../../packages/runtime/notes/src/shelf.ts
/**
* What a store holds, sorted for reading: its notes under the folder each is in, newest first,
* and a count of everything else. A harness walks the folders; this decides what the walk means.
*/
/** The label of the notes that are in no folder of the store. */
const LOOSE = "store";
/** The label of the group for what the harness itself saved. */
const MEMORY = "memory";
/** The label of the group for Antigravity conversation artifacts. */
const ARTIFACTS = "artifacts";
/** Whether a walk goes into a folder: not a dot folder, which no note is in. */
const isWalked = (folder) => !folder.startsWith(".");
const kindOf = (path) => {
	const lower = path.toLowerCase();
	if (lower.endsWith(".md")) return "markdown";
	if (lower.endsWith(".html") || lower.endsWith(".htm")) return "html";
};
/** A superseded copy, which skills keep under a `history` folder, is no note to read. */
const isSuperseded = (parts) => parts.slice(0, -1).includes("history");
const newestFirst = (a, b) => b.at - a.at || a.name.localeCompare(b.name);
/**
* The store's files as groups, one per top-level folder: the group written to last comes first,
* and a folder with no notes at all comes after those that have some.
* @param root The store's path on disk.
*/
function shelve(root, entries) {
	const groups = /* @__PURE__ */ new Map();
	for (const entry of entries) {
		const parts = clean(entry.path).split("/").filter(Boolean);
		if (parts.length === 0 || parts.some((part) => part.startsWith("."))) continue;
		const label = parts.length > 1 ? parts[0] : LOOSE;
		const group = groups.get(label) ?? {
			label,
			notes: [],
			artefacts: 0
		};
		groups.set(label, group);
		const kind = isSuperseded(parts) ? void 0 : kindOf(entry.path);
		if (!kind) {
			group.artefacts += 1;
			continue;
		}
		group.notes.push({
			id: `${label}:${parts.join("/")}`,
			name: parts.length > 1 ? parts.slice(1).join("/") : parts[0],
			file: `${root}/${entry.path}`,
			kind,
			at: entry.mtimeMs
		});
	}
	const shelved = [...groups.values()];
	for (const group of shelved) group.notes.sort(newestFirst);
	const latest = (group) => group.notes[0]?.at ?? -1;
	return shelved.sort((a, b) => latest(b) - latest(a) || a.label.localeCompare(b.label));
}
function readonlyGroup(label, root, entries, extra, filter) {
	const notes = entries.filter((entry) => (!filter || filter(entry)) && kindOf(entry.path) === "markdown").map((entry) => ({
		id: `${label}:${clean(entry.path)}`,
		name: clean(entry.path),
		file: `${root}/${entry.path}`,
		kind: "markdown",
		at: entry.mtimeMs
	})).sort(newestFirst);
	return notes.length ? {
		label,
		notes,
		artefacts: 0,
		...extra
	} : void 0;
}
/**
* What the harness saved about the project, as one more group; none when it saved nothing.
* @param root The memory folder's path on disk.
*/
const memoryGroup = (root, entries) => readonlyGroup(MEMORY, root, entries, { isMemory: true });
/**
* Antigravity conversation artifacts as a read-only group; none when empty.
* @param root The conversation's brain directory (`~/.gemini/antigravity-cli/brain/<id>`).
*/
const artifactsGroup = (root, entries) => readonlyGroup(ARTIFACTS, root, entries, { isArtifact: true }, (entry) => {
	const parts = clean(entry.path).split("/").filter(Boolean);
	return parts.length > 0 && !parts.some((p) => p.startsWith(".")) && parts[0] !== "scratch";
});
/** Every note of the groups, in the order they are listed. */
const notesOf = (groups) => groups.flatMap((group) => group.notes);
/** How long ago, in the fewest letters: `now`, `12m`, `5h`, `3d`. */
const age = (ms) => {
	const minutes = Math.floor(Math.max(0, ms) / 6e4);
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
};
/** What a group's heading says after its name: how many files it has that are no notes. */
const artefactsLabel = (count) => count === 0 ? void 0 : count === 1 ? "1 artefact" : `${count} artefacts`;
/**
* The store's notes written since `since`, newest first: what the band tells the person about.
* Memory is the harness's own and is left out.
* @param within Whether a time is one this session wrote in (`duringTurns`): the store is shared
*   by every worktree, so a note's time says whose it is. Every time when left out.
*/
const written = (groups, since, within = () => true) => groups.filter((group) => !group.isMemory && !group.isArtifact).flatMap((group) => group.notes).filter((note) => note.at > since && within(note.at)).sort(newestFirst);
/** What the band says about notes written this session; nothing when there are none. */
function writtenLabel(notes, groups) {
	const [newest] = notes;
	if (!newest) return void 0;
	const group = groups.find((g) => g.notes.includes(newest));
	const path = group && group.label !== "store" ? `${group.label}/${newest.name}` : newest.name;
	return notes.length === 1 ? `Note written: ${path}` : `${notes.length} notes written, last ${path}`;
}
/** Claude Code's longest folder name for a project before it adds a hash. */
const KEY_MAX = 200;
/**
* Claude Code's name for a project's folder: the path with every character that is not a
* letter or digit as `-`; one over 200 is cut there and followed by `-` and the base-36 of a hash
* of the whole path, a 32-bit sum over its UTF-16 units. Probed on 2.1.335: `claude -p` in a
* 361-character path ending in `é ü`, with a scratch `CLAUDE_CONFIG_DIR`, made a `projects/` folder
* named exactly as this returns for it, and the binary's own `replace(/[^a-zA-Z0-9]/g,"-")` and
* 200-character cut read the same.
*/
function projectKey(path) {
	const slug = path.replace(/[^a-zA-Z0-9]/g, "-");
	if (slug.length <= KEY_MAX) return slug;
	let hash = 0;
	for (let i = 0; i < path.length; i++) hash = (hash << 5) - hash + path.charCodeAt(i) | 0;
	return `${slug.slice(0, KEY_MAX)}-${Math.abs(hash).toString(36)}`;
}
/**
* Where Claude Code keeps a project's memory when no setting moves it: a folder named after the
* main checkout's path (`projectKey`), under the configuration directory the session runs with.
* @param configDir `$CLAUDE_CONFIG_DIR`, else `~/.claude`.
* @param main The main checkout's root, which every worktree of a repository shares.
*/
const claudeMemoryDir = (configDir, main) => `${configDir}/projects/${projectKey(main)}/memory`;

// ../../packages/runtime/notes/src/store.ts
/**
* Where a repository's store is and the link a checkout sees it through (docs/adr/0001).
* The work is one POSIX shell script, so Claude Code and pi run the same thing with whatever
* starts a process; this file builds its command and reads what it prints.
*/
/** The link's path below a checkout's root, and the line that keeps git from seeing it. */
const LINK = ".agents/store";
/** The file in the repository's common git directory that holds the store's name. */
const ID_FILE = "agents-store-id";
/**
* Where every repository's store lives: `$XDG_DATA_HOME/agents/store`. A relative
* `XDG_DATA_HOME` is ignored, as the XDG spec says: it would land wherever the script ran.
*/
const storeRoot = (env) => {
	const base = (env.XDG_DATA_HOME?.startsWith("/") ? env.XDG_DATA_HOME : void 0) ?? (env.HOME?.startsWith("/") ? `${env.HOME}/.local/share` : void 0);
	return base ? `${base}/agents/store` : void 0;
};
const SCRIPT = String.raw`cwd=$1; stores=$2
say() { printf '%s\t%s\n' "$1" "$2"; }
# The checkout is the one cwd is in, whatever the caller's environment points git at.
unset GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_NAMESPACE
top=$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null) || { say state not-git; exit 0; }
common=$(git -C "$cwd" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || { say state not-git; exit 0; }
say root "$top"
main=$(git -C "$cwd" worktree list --porcelain 2>/dev/null | sed -n 's/^worktree //p' | head -n 1)
[ -n "$main" ] || main=$top
real=$(cd "$main" 2>/dev/null && pwd -P) && main=$real
say main "$main"

idfile=$common/${ID_FILE}
id=
[ -f "$idfile" ] && id=$(head -n 1 "$idfile" | tr -cd 'A-Za-z0-9._-')
case $id in .|..) id= ;; esac
if [ -z "$id" ]; then
  name=$(basename "$main" | sed 's/[^A-Za-z0-9._-]\{1,\}/-/g; s/^[-.]*//; s/[-.]*$//')
  [ -n "$name" ] || name=repo
  if command -v sha256sum >/dev/null 2>&1; then hash=$(printf %s "$main" | sha256sum)
  else hash=$(printf %s "$main" | shasum -a 256); fi
  id=$name-$(printf %s "$hash" | cut -c1-8)
  { printf '%s\n' "$id" > "$idfile"; } 2>/dev/null || { say state failed; say detail "cannot write $idfile"; exit 0; }
fi
store=$stores/$id
say id "$id"
say store "$store"
mkdir -p "$store" 2>/dev/null || { say state failed; say detail "cannot create $store"; exit 0; }

# One run at a time for a store. The lock names the run holding it; a lock whose run is gone, or
# that names none and is over a minute old (a run killed before it wrote its name), is taken over.
# Two runs could still both take over one dead lock, so every move below refuses to overwrite.
# The wait stays well under the harness's own timeout, so a held lock is told as busy.
lock=$stores/.$id.lock
tries=0
while ! mkdir "$lock" 2>/dev/null; do
  holder=$(cat "$lock/pid" 2>/dev/null)
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
    [ "$(cat "$lock/pid" 2>/dev/null)" = "$holder" ] && rm -f "$lock/pid" && rmdir "$lock" 2>/dev/null
    continue
  fi
  if [ -z "$holder" ] && [ -n "$(find "$lock" -prune -mmin +1 2>/dev/null)" ]; then
    rmdir "$lock" 2>/dev/null
    continue
  fi
  tries=$((tries + 1))
  [ "$tries" -le 4 ] || { say state busy; exit 0; }
  sleep 1
done
printf '%s\n' "$$" > "$lock/pid"
trap 'rm -f "$lock/pid"; rmdir "$lock" 2>/dev/null' EXIT
trap 'exit 1' HUP INT TERM

# Counts the names below $1 that $2 already has: what moving $1 into $2 would overwrite.
clashes=0
clash() {
  for entry in "$1"/* "$1"/.[!.]* "$1"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    name=$(basename "$entry")
    if [ -d "$entry" ] && [ ! -L "$entry" ] && [ -d "$2/$name" ] && [ ! -L "$2/$name" ]; then
      clash "$entry" "$2/$name"
    elif [ -e "$2/$name" ] || [ -L "$2/$name" ]; then
      clashes=$((clashes + 1))
    fi
  done
}
# Moves $1 to the free name $2. Each step that claims $2 (a link, a hard link, a new folder) fails
# when the name is taken, so a move never overwrites, even beside another run doing the same.
put() {
  if [ -L "$1" ]; then
    ln -s "$(readlink "$1")" "$2" 2>/dev/null && rm -f "$1"
  elif [ -d "$1" ]; then
    if mkdir "$2" 2>/dev/null || { [ -d "$2" ] && [ ! -L "$2" ]; }; then merge "$1" "$2"; fi
  elif ln "$1" "$2" 2>/dev/null; then
    rm -f "$1"
  elif [ ! -e "$2" ] && [ ! -L "$2" ]; then
    # Another filesystem: copy beside the name, then claim it.
    part=$(dirname "$2")/.$(basename "$2").adopting.$$
    if cp -p "$1" "$part" 2>/dev/null && ln "$part" "$2" 2>/dev/null; then rm -f "$1"; fi
    rm -f "$part"
  fi
}
# Hides the link from git, in the repository's own exclude file. Run before the link is made: a
# status taken between the two would show the checkout as holding an untracked .agents folder.
hide() {
  exclude=$common/info/exclude
  grep -qxF '/${LINK}' "$exclude" 2>/dev/null && return
  mkdir -p "$common/info" 2>/dev/null
  [ -s "$exclude" ] && [ -n "$(tail -c 1 "$exclude")" ] && printf '\n' >> "$exclude"
  { printf '%s\n' '/${LINK}' >> "$exclude"; } 2>/dev/null
}
# Moves what is in $1 into $2, going into a folder both have. Run only once clash found nothing.
merge() {
  for entry in "$1"/* "$1"/.[!.]* "$1"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    name=$(basename "$entry")
    if [ -d "$entry" ] && [ ! -L "$entry" ] && [ -d "$2/$name" ] && [ ! -L "$2/$name" ]; then
      merge "$entry" "$2/$name"
    else
      put "$entry" "$2/$name"
    fi
  done
  rmdir "$1" 2>/dev/null
}
same() { [ "$(cd "$1" 2>/dev/null && pwd -P)" = "$(cd "$2" 2>/dev/null && pwd -P)" ]; }

link=$top/${LINK}
state=ok
if [ -L "$link" ]; then
  same "$link" "$store" || { state=foreign; say detail "$(readlink "$link")"; }
elif [ -e "$link" ]; then
  if [ ! -d "$link" ]; then state=file
  # A git that cannot answer counts as tracked: moving the repository's own files is not undone.
  elif ! tracked=$(git -C "$top" ls-files -- ${LINK} 2>/dev/null) || [ -n "$tracked" ]; then state=tracked
  else
    clash "$link" "$store"
    if [ "$clashes" -gt 0 ]; then state=conflict; say count "$clashes"
    else
      files=$(find "$link" \( -type f -o -type l \) 2>/dev/null | wc -l | tr -d ' ')
      merge "$link" "$store"
      if [ -e "$link" ]; then state=failed; say detail "could not move everything in $link into $store"
      elif hide; ln -sn "$store" "$link" 2>/dev/null; then state=adopted; say count "$files"
      else state=failed; say detail "cannot link $link"; fi
    fi
  fi
else
  hide
  mkdir -p "$top/.agents" 2>/dev/null
  if ln -sn "$store" "$link" 2>/dev/null; then state=linked
  elif [ -L "$link" ] && same "$link" "$store"; then state=ok
  else state=failed; say detail "cannot link $link"; fi
fi

# A link already in place gets the line too: an older version of this, or a hand, may have made it
# without one.
[ "$state" = ok ] && hide
say state "$state"
exit 0`;
/**
* The command that names the store of the repository `cwd` is in and links the checkout to it.
* @param stores The folder every store is in, from `storeRoot`.
*/
const ensureArgv = (cwd, stores) => [
	"sh",
	"-c",
	SCRIPT,
	"sh",
	cwd,
	stores
];
const STATES = [
	"ok",
	"linked",
	"adopted",
	"conflict",
	"tracked",
	"foreign",
	"file",
	"not-git",
	"busy",
	"failed"
];
/** What the script printed; a run that printed no state counts as failed. */
function readEnsure(stdout) {
	const said = /* @__PURE__ */ new Map();
	for (const line of stdout.split("\n")) {
		const cut = line.indexOf("	");
		if (cut > 0) said.set(line.slice(0, cut), line.slice(cut + 1));
	}
	const state = STATES.find((known) => known === said.get("state")) ?? "failed";
	const count = Number(said.get("count"));
	return {
		state,
		id: said.get("id"),
		store: said.get("store"),
		root: said.get("root"),
		main: said.get("main"),
		count: Number.isFinite(count) && said.has("count") ? count : void 0,
		detail: said.get("detail")
	};
}
/**
* Whether `.agents/store` is the shared store, out of git: what the agent may be told it is. A
* tracked or clashing folder is the checkout's own, and a foreign link is somewhere else.
*/
const isShared = (ensured) => ensured.state === "ok" || ensured.state === "linked" || ensured.state === "adopted";
/** Whether the checkout has a folder to write notes in and read them from. */
const hasStore = (ensured) => ensured.state !== "not-git" && ensured.state !== "failed" && ensured.state !== "file" && ensured.state !== "busy";
const files = (count) => count === 1 ? "1 file" : `${count ?? 0} files`;
/**
* What to tell the person once, when the link is not simply there; nothing for `ok`, `linked`
* and a folder outside git.
*/
function noticeOf(ensured) {
	switch (ensured.state) {
		case "adopted": return `Moved ${files(ensured.count)} from ${LINK} into this repository's store and linked it.`;
		case "conflict": return `${LINK} holds ${files(ensured.count)} the store already has, so nothing was moved. Move or rename them by hand; the link is made once the folder is gone.`;
		case "tracked": return `${LINK} is tracked by git, so notes written there stay in this checkout.`;
		case "foreign": return `${LINK} links to ${ensured.detail ?? "another folder"}, not to this repository's store. Left alone.`;
		case "file": return `${LINK} is a file, so this checkout has no store.`;
		case "failed": return `Couldn't set up the store: ${ensured.detail ?? "the script did not finish"}.`;
		default: return;
	}
}
/** The line that tells an agent where its files go. */
const CONTEXT = `Write notes, plans and other files worth keeping for this repository under \`${LINK}/\`. It is shared by every checkout of the repository and kept out of git.`;

// ../../packages/runtime/notes/src/walk.ts
/**
* The walk over a store's folders, written once: a harness says how a folder is listed, and this
* decides which folders are gone into and when to stop.
*/
const WALK_LIMITS = {
	depth: 8,
	files: 4e3
};
/**
* Every file under `root`, its path below it and when it was written. Folders are taken a level
* at a time, so a cut walk has the files nearest the root.
*/
async function walk(list, root, limits = WALK_LIMITS) {
	const found = [];
	let level = [""];
	for (let depth = 0; depth <= limits.depth && level.length > 0; depth++) {
		const next = [];
		const listed = await Promise.all(level.map(async (below) => ({
			below,
			entries: await list(below ? `${root}/${below}` : root).catch(() => [])
		})));
		for (const { below, entries } of listed) for (const entry of entries) {
			const path = below ? `${below}/${entry.name}` : entry.name;
			if (entry.kind === "dir") {
				if (isWalked(entry.name)) next.push(path);
			} else if (entry.kind === "file") {
				if (found.length >= limits.files) return found;
				found.push({
					path,
					mtimeMs: entry.mtimeMs
				});
			}
		}
		level = next.sort();
	}
	return found;
}

// ../../packages/runtime/notes/src/gather.ts
/**
* What both halves do over a `Host`: link the checkout to its store, walk the store and the
* harness's memory, read a note, and hand one to an app. Pure: Claude Code's host is the
* engine, pi's is node, and the commands and the words said are the same in both.
*/
/**
* How long the link script may run: well over the few seconds it waits on a store another session
* holds, so that wait ends as `busy` (which says so) and not as a run that timed out.
*/
const ENSURE_TIMEOUT_MS = 1e4;
const PROBE_TIMEOUT_MS = 3e3;
/** A memory folder is flat: a few levels and a few hundred files are all it holds. */
const MEMORY_LIMITS = {
	depth: 2,
	files: 500
};
const message = (error) => error instanceof Error ? error.message : String(error);
/**
* Names the store of the repository `cwd` is in and links the checkout to it; never throws.
* @param stores The folder every store is in (`storeRoot`); nothing when no home is known.
*/
async function ensureAt(host, cwd, stores) {
	if (!stores) return {
		state: "failed",
		detail: "neither XDG_DATA_HOME nor HOME is set"
	};
	const ran = await host.run(ensureArgv(cwd, stores), { timeoutMs: ENSURE_TIMEOUT_MS }).catch(() => void 0);
	if (!ran) return {
		state: "failed",
		detail: "the script did not run"
	};
	return readEnsure(ran.stdout);
}
/** Where the folder stands, for what the screen says. */
const placeOf = (e) => e.state === "not-git" ? "outside" : hasStore(e) ? "store" : "none";
/**
* What to tell the person once about a link that is not simply there, ready to draw: its words
* name paths a repository chose, so they have no control character.
*/
const noticeText = (e) => {
	const text = noticeOf(e);
	return text === void 0 ? void 0 : clean(text);
};
/**
* What the list says about the link over its rows: the link's notice, or that another session
* held the store too long to wait for.
*/
const linkNotice = (e) => noticeText(e) ?? (e.state === "busy" ? "Another session is setting up this repository's store. Open /notes again in a moment." : void 0);
/** Whether a link is worth asking about again later: another session held it, or it failed. */
const isSettled = (e) => e.state !== "busy" && e.state !== "failed";
/** How long a folder whose link failed, was busy or timed out is left alone. */
const BACKOFF_MS = 3e4;
/**
* How long an ask that has not ended is waited on. The script stops at `ENSURE_TIMEOUT_MS`, so one
* still out past this never will: its task was cancelled (Herdr ends a closed view's tasks).
*/
const ASK_GONE_MS = 2 * ENSURE_TIMEOUT_MS;
/** The links of a session, shared by both harnesses so they back off the same way. */
function createLinks() {
	const entries = /* @__PURE__ */ new Map();
	return { get(cwd, { ensure, clock, fresh = false }) {
		const prior = entries.get(cwd);
		const ask = { over: false };
		ask.linked = (async () => {
			try {
				ask.since = await clock();
				const last = prior?.over === false && prior.since !== void 0 && ask.since - prior.since > 2e4 ? void 0 : await prior?.linked.catch(() => void 0);
				if (last) {
					if (isSettled(last.ensured)) return last;
					if (!fresh && await clock() < last.until) return last;
				}
				const ensured = await ensure(cwd).catch(() => ({
					state: "failed",
					detail: "the script did not run"
				}));
				return {
					ensured,
					until: isSettled(ensured) ? 0 : await clock() + BACKOFF_MS
				};
			} finally {
				ask.over = true;
			}
		})();
		entries.set(cwd, ask);
		return ask.linked.then((linked) => linked.ensured);
	} };
}
/**
* The folder the list walks: where the checkout's `.agents/store` lands, links followed. That
* is the store itself when it is linked, and the folder an agent writes to when it is not.
*/
async function shelfOf(host, e) {
	if (!hasStore(e) || !e.root) return void 0;
	return (await host.stat(`${e.root}/${LINK}`).catch(() => void 0))?.realPath;
}
/**
* Claude Code's memory folder for the checkout: the `autoMemoryDirectory` setting when it
* is an absolute path or starts with `~/` (the home), else the one named after the main checkout
* under the configuration directory: a relative path or a bare `~` counts as unset, as it does
* for Claude Code. Nothing outside git, where there is no main checkout.
*/
function memoryDirOf(o) {
	const dir = typeof o.setting === "string" ? o.setting.trim() : "";
	if (dir.startsWith("/")) return dir;
	if (dir.startsWith("~/") && o.home) return `${o.home}${dir.slice(1)}`;
	const config = o.configDir || (o.home ? `${o.home}/.claude` : void 0);
	return config && o.main ? claudeMemoryDir(config, o.main) : void 0;
}
/**
* The groups the list shows: the store's folders, then the harness's memory and Antigravity
* artifacts when present.
* @param memoryDir Where the harness keeps its memory of the project; none for pi.
* @param artifactsDir Antigravity's active conversation brain folder; none outside agy.
*/
async function loadGroups(host, e, memoryDir, artifactsDir) {
	const dir = await shelfOf(host, e);
	const groups = dir ? shelve(dir, await walk(host.list, dir)) : [];
	if (memoryDir) {
		const memory = memoryGroup(memoryDir, await walk(host.list, memoryDir, MEMORY_LIMITS));
		if (memory) groups.push(memory);
	}
	if (artifactsDir) {
		const artifacts = artifactsGroup(artifactsDir, await walk(host.list, artifactsDir, MEMORY_LIMITS));
		if (artifacts) groups.push(artifacts);
	}
	return groups;
}
/**
* A note's text for the reader, or why it is not read here. `raw` also gives the file's own text,
* which a write must compare with: `text` is cleaned for drawing.
*/
async function readBody(host, note, o = {}) {
	const at = await host.stat(note.file).catch(() => void 0);
	const bytes = at?.kind === "file" ? at.size : void 0;
	if (bytes === void 0) return { problem: "This note is no longer in the store." };
	const big = tooLarge(bytes);
	if (big) return { problem: big };
	try {
		const text = await host.read(note.file);
		return o.raw ? {
			text: clean(text),
			raw: text
		} : { text: clean(text) };
	} catch (error) {
		return { problem: clean(`Couldn't read this note: ${message(error)}`) };
	}
}
/**
* The loading `@agents/launch` does, over this host: a probe and a readiness check run to their
* end in a given time, in no folder of their own, and `open.json` is read through the host.
*/
const loaderOf = (host) => ({
	run: (argv, timeoutMs) => host.run(argv, { timeoutMs }),
	config: () => openConfig(host)
});
/**
* Hands a note to the first installed app that takes a file, or an HTML note to the first that
* takes a link, from the person's `open.json` over the built-in table, and starts it detached.
* Apps are loaded the way a menu loads them: one that says it is not set up is passed over.
*/
async function handNote(host, note, way) {
	const { config, installed } = await loadApps(loaderOf(host), { probeMs: PROBE_TIMEOUT_MS });
	const handed = handOff(config.apps, installed, note.file, way);
	if ("problem" in handed) return { problem: clean(handed.problem) };
	return (await host.run([...DETACH, ...handed.argv], {
		cwd: handed.cwd,
		timeoutMs: PROBE_TIMEOUT_MS
	}).catch(() => void 0))?.exitCode === 0 ? { app: handed.label } : { problem: clean(`Couldn't start ${handed.label} (${handed.argv[0]}).`) };
}

// ../../packages/ui/components/band/src/internal.ts
/** The meaning each status marks the band with on a graphical surface. */
const statusMeaning = (status) => `state:${status}`;

// ../../packages/ui/components/band/src/terminal.ts
/** The status band as styled lines: the one drawing both terminals paint. */
/**
* The band's line: the status mark and the text in the status's role, the hint dim after it,
* and the whole line one control. The text is cut with `…` so the hint stays whole.
*/
function statusBand$1({ text, hint, hit, width, status = "warning", hovered }) {
	const tail = ` ${hint}`;
	const room = Math.max(1, width - cellWidth(tail));
	const head = truncateSpans([span(`${meaningOf(statusMeaning(status)).glyph} ${text}`, {
		role: status,
		bold: hovered
	})], room);
	return [line([...head, span(tail, {
		role: "dim",
		bold: hovered
	})], hit)];
}

// ../../packages/ui/components/buttons/src/model.ts
/**
* The button row's view model: what is lit, what goes quiet and what is drawn on a surface.
* Pure and plain: the drawings read it, and so does the snapshot that holds it across surfaces.
* No host imports.
*/
/** How a button's key is printed after its label: `↵` for Enter, else in brackets; nothing for none. */
const shortcutOf = (b) => b.hit === void 0 || !b.hotkey ? b.hotkey : b.hotkey === "enter" ? tokens.glyph.enter : `[${b.hotkey}]`;
/**
* The buttons as a screen shows them. One button of a screen is lit, the first that asks, so a
* screen never has two suggested actions; while Close asks, none is lit and every control is
* quiet, whatever the caller said.
*/
function settle(rows, confirming = false) {
	let isLitOne = false;
	return rows.map((row) => row.map((b) => {
		if (confirming) return {
			...b,
			isLit: false,
			isQuiet: b.hit === void 0 ? void 0 : true
		};
		if (!b.isLit) return b;
		if (isLitOne) return {
			...b,
			isLit: false
		};
		isLitOne = true;
		return b;
	}));
}
/** What `settle`d buttons are drawn as on `surface`. */
function view$6(model, surface) {
	const hasKeys = holds(surface, "hotkeys");
	const isGui = surfaces[surface].drawing === "gui";
	const rows = settle(model.rows, model.confirming).flatMap((row) => {
		const drawn = row.flatMap((b) => {
			if (b.hit === void 0) return hasKeys ? [{
				label: b.label,
				key: b.hotkey,
				tone: "hint"
			}] : [];
			const key = hasKeys ? shortcutOf(b) : "";
			return [{
				label: isGui && !b.isLiteral ? capital(b.label) : b.label,
				hit: b.hit,
				...key ? { key } : {},
				tone: b.isLit ? "lit" : b.isChosen && isGui && !model.confirming ? "chosen" : b.isQuiet ? "quiet" : isGui ? "quiet" : "plain"
			}];
		});
		return drawn.length ? [drawn] : [];
	});
	return {
		lead: textOf({ spans: [...model.lead ?? []] }),
		rows
	};
}

// ../../packages/ui/components/buttons/src/terminal.ts
/** The button row as styled lines: the one drawing both terminals paint. */
/**
* Actions left to right, label first with the key dim after it, the suggested one in the
* accent; and dim keyboard-only hints, key first. One row drops what is neither suggested nor
* essential, last first, until it fits; with `wrap` nothing drops. One button is lit: the
* first that asks (`settle`).
*/
function buttonRow(keys, width, { wrap = false, lead = [], hover } = {}) {
	const chips = (settle([keys])[0] ?? []).map((key) => {
		const shortcut = shortcutOf(key);
		return {
			...key,
			shortcut,
			width: cellWidth(shortcut ? `${key.label} ${shortcut}` : key.label)
		};
	});
	const prefix = truncateSpans(lead, width);
	if (!wrap) {
		let remaining = spansWidth(prefix) + chips.reduce((n, chip) => n + chip.width + tokens.gutter, 0) - (prefix.length || !chips.length ? 0 : tokens.gutter);
		while (remaining > width) {
			const index = chips.map((chip) => !chip.essential && !chip.isLit).lastIndexOf(true);
			if (index < 0) break;
			remaining -= (chips.splice(index, 1)[0]?.width ?? 0) + tokens.gutter;
		}
	}
	const rows = [];
	let spans = [...prefix];
	for (const chip of chips) {
		if (wrap && spans.length && spansWidth(spans) + tokens.gutter + chip.width > width) {
			rows.push(line(spans));
			spans = [];
		}
		const start = spansWidth(spans) + (spans.length ? tokens.gutter : 0);
		if (start >= width) break;
		const isHovered = chip.hovered || hover?.y === rows.length && hover.x >= start && hover.x < start + chip.width;
		const entry = chip.hit === void 0 ? [span(`${chip.shortcut} ${chip.label}`, { role: "dim" })] : [span(chip.label, {
			...controlStyle({
				primary: chip.isLit,
				highlighted: isHovered,
				rest: chip.isQuiet ? "dim" : "text"
			}),
			hit: chip.hit
		}), ...chip.shortcut ? [span(" ", { hit: chip.hit }), span(chip.shortcut, {
			role: "dim",
			hit: chip.hit
		})] : []];
		if (spans.length) spans.push(span(" ".repeat(tokens.gutter)));
		spans.push(...truncateSpans(entry, width - start));
	}
	rows.push(line(spans));
	return rows;
}

// ../../packages/ui/components/frame/src/terminal.ts
/** The captioned frame as styled lines: the one drawing both terminals paint. */
const confirmButtons = (keep) => [{
	label: "Discard",
	hotkey: "enter",
	hit: closeHit("discard"),
	essential: true
}, {
	label: "Keep",
	hotkey: keep,
	hit: closeHit("keep"),
	essential: true
}];
/**
* Close, or the question it asks before the answers go: `undefined` when neither fits a top
* edge `width` cells wide, which keeps seven of them for its own rule and a caption's start.
*/
function closeSpans(width, { confirming, hover, question = "Discard answers?", keep = "esc" }) {
	const room = width - 7;
	if (!confirming) {
		const label = width < 40 ? tokens.glyph.times : `Close ${tokens.glyph.times}`;
		if (cellWidth(label) > room) return void 0;
		return [span(label, {
			...controlStyle({ highlighted: hover === "close" }),
			hit: closeHit("close")
		})];
	}
	const buttonsWidth = cellWidth(`Discard ${tokens.glyph.enter}`) + tokens.gutter + cellWidth(`Keep [${keep}]`);
	if (room < buttonsWidth) return void 0;
	const prompt = question;
	const lead = room >= buttonsWidth + tokens.gutter + cellWidth(prompt) ? [span(prompt, { role: "warning" })] : [];
	const buttons = confirmButtons(keep).map((b) => ({
		...b,
		hovered: hover !== void 0 && b.hit === closeHit(hover)
	}));
	return buttonRow(buttons, room, { lead })[0]?.spans;
}
/** Cells a title needs to be worth cutting into. */
const MIN_TITLE = 8;
const ruleSpan = (n) => span(tokens.glyph.rule.repeat(Math.max(0, n)), { role: "border" });
/** `words ── words`: the parts of a rule's caption, a short rule between two. */
const captionParts = (parts) => parts.filter((part) => part.length).flatMap((part, i) => i ? [
	span(" "),
	ruleSpan(tokens.gutter),
	span(" "),
	...part
] : part);
/** Cells of a caption rule its caption can take: the rest are its rules and its control. */
const captionRoom = ({ width, end = [], tail = 0 }) => Math.max(0, width - 3 - (end.length ? spansWidth(end) + 2 + (tail ? tail + 1 : 0) : 1));
/**
* `─ words ── words ──────── control ─`: a rule across `width` cells with a caption at its
* start and a control at its end. The one rule a frame's top and a section's heading are.
*/
function captionRule({ width, caption = [], end = [], tail = 0 }) {
	const label = truncateSpans(caption, captionRoom({
		width,
		end,
		tail
	}));
	const head = spansWidth(label) ? [
		ruleSpan(1),
		span(" "),
		...label,
		span(" ")
	] : [];
	const close = end.length ? [
		span(" "),
		...end,
		...tail ? [span(" "), ruleSpan(tail)] : []
	] : [];
	const spans = [
		...head,
		ruleSpan(width - spansWidth(head) - spansWidth(close)),
		...close
	];
	return line(truncateSpans(spans, width));
}
/**
* A frame's top edge, `width` cells of rule: the title or caption at its left, and Close or its
* question at its right, a cell of rule after it for the corner.
*/
function frameTop$1(f) {
	const { width } = f;
	const action = f.close && closeSpans(width, f.close) || void 0;
	const limit = Math.max(0, captionRoom({
		width,
		end: action,
		tail: 1
	}) - 1);
	const content = typeof f.caption === "function" ? f.caption(limit) : f.caption;
	return captionRule({
		width,
		caption: content || limit >= MIN_TITLE ? truncateSpans(content ?? [span(f.title, {
			role: "accent",
			bold: true
		})], limit) : [],
		end: action,
		tail: 1
	});
}

// ../../packages/ui/components/list/src/terminal.ts
/** The list as styled lines: the one drawing both terminals paint. */
const GAP$1 = " ".repeat(tokens.gutter);
/** Cells the rail and its gap take: where a group's label and a row's pointer start. */
const LIST_INSET = cellWidth(tokens.glyph.rail) + tokens.gutter;
/** Cells of the pointer column and the space after it. */
const POINTER = cellWidth(tokens.glyph.pointer) + 1;
/** Cells of a mark and the space after it. */
const MARK = cellWidth(tokens.glyph.single.off) + 1;
const allRows = (l) => (l.groups ?? []).flatMap((g) => g.rows);
/** Cells the list's keys take, with the space after: the widest key, or none where no row has one. */
const keyCells = (l) => {
	const widest = Math.max(0, ...allRows(l).map((r) => cellWidth(r.key ?? "")));
	return widest ? widest + 1 : 0;
};
/** Cells the mark takes: none where every row says `none`, so a menu of keys starts at its keys. */
const markCells = (l) => {
	const rows = allRows(l);
	return rows.length && rows.every((r) => r.mark === "none") ? 0 : MARK;
};
/** Cells before a row's text: the pointer column, the key, the mark and their spaces. */
const leadCells = (l) => POINTER + keyCells(l) + markCells(l);
/** Cells a group's label keeps beside its controls. */
const MIN_LABEL = 10;
/** Between a flat row's group label and its text. */
const SEPARATOR = " › ";
/** Cells before a group's label and a row's pointer: the rail and its gap, or none without rails. */
const insetOf = (l) => l.rail === false ? 0 : LIST_INSET;
/** Cells a row's text has at `width`, beside the list's aside column. */
function listTextRoom(width, l = {}) {
	const aside = l.aside ?? 0;
	return Math.max(1, width - insetOf(l) - leadCells(l) - (aside > 0 ? aside + tokens.gutter : 0));
}
/** `label` cut from the left to `width` cells: whole folders first, then letters. */
function cutLeft(label, width) {
	if (cellWidth(label) <= width) return label;
	const parts = label.split("/");
	for (let i = 1; i < parts.length; i++) {
		const tail = `${"…"}/${parts.slice(i).join("/")}`;
		if (cellWidth(tail) <= width) return tail;
	}
	const chars = [...label];
	let out = "";
	for (let i = chars.length - 1; i >= 0; i--) {
		const next = (chars[i] ?? "") + out;
		if (cellWidth("…" + next) > width) break;
		out = next;
	}
	return width < 1 ? "" : "…" + out;
}
/** A flat row's group label: whole when it fits `width`, else its last part, cut from the left. */
function shortLabel(label, width) {
	if (cellWidth(label) <= width) return label;
	return cutLeft(label.split("/").pop() ?? label, width);
}
/** `left` and `right` on one row of `width` cells, `right` at its end. */
function spread(left, right, width) {
	const room = width - spansWidth(right) - (right.length ? tokens.gutter : 0);
	const cut = truncateSpans(left, Math.max(0, room));
	const pad = width - spansWidth(cut) - spansWidth(right);
	return right.length ? [
		...cut,
		span(" ".repeat(Math.max(1, pad))),
		...right
	] : cut;
}
const actionSpans = (actions) => buttonRow(actions.map((a) => ({
	...a,
	hotkey: "",
	isQuiet: true
})), Number.MAX_SAFE_INTEGER)[0]?.spans ?? [];
/** A line behind its group's rail, or as it is where the list draws none. */
const behind = (l, state, row) => l.rail === false ? row : rail(state, row);
/** A group's row: its label, cut from the left, and its controls at the right. */
function groupRow(g, l, width) {
	const room = width - insetOf(l);
	const all = g.actions?.length ? actionSpans(g.actions) : [];
	const actions = room - spansWidth(all) - tokens.gutter >= MIN_LABEL ? all : [];
	const labelRoom = room - (actions.length ? spansWidth(actions) + tokens.gutter : 0);
	const spans = spread([span(cutLeft(g.label, Math.max(1, labelRoom)), {
		role: g.active ? "accent" : "dim",
		...g.hit && actions.length ? { hit: g.hit } : {}
	})], actions, room);
	return behind(l, {
		active: g.active,
		answered: g.done
	}, line(spans, actions.length ? void 0 : g.hit));
}
/** Rows a row's text may take: one in a flat list, whose rows are for little room. */
const textRows = (l) => l.flat ? 1 : Math.max(1, l.lines ?? 1);
/**
* One row: the pointer column, the mark, the text and the aside at the right. The text is cut
* to the row, or with `rows` over one wrapped to as many, each later line hanging under the first.
*/
function itemRows(r, g, l, width, rows = textRows(l)) {
	const mark = r.mark ?? "open";
	const isLit = (r.focused || r.hovered) && !r.disabled;
	const hit = r.disabled ? void 0 : r.hit;
	const markHit = r.disabled ? void 0 : r.markHit;
	const words = r.disabled || mark === "dropped" ? {
		role: "dim",
		bold: isLit || void 0
	} : controlStyle({
		primary: mark === "chosen",
		highlighted: isLit
	});
	const glyph = mark === "chosen" ? span(tokens.glyph.single.on, {
		role: "accent",
		bold: true
	}) : mark === "dropped" ? span(tokens.glyph.dropped, { role: "dim" }) : span(tokens.glyph.single.off, { role: "dim" });
	const keys = keyCells(l);
	const key = keys ? [span((r.key ?? "").padEnd(keys - 1), { role: g.active && !r.disabled ? "accent" : "dim" }), span(" ")] : [];
	const hasMark = markCells(l) > 0;
	const pointer = r.focused ? [span(tokens.glyph.pointer, {
		role: "text",
		bold: true
	}), span(" ")] : [span(" ".repeat(cellWidth(tokens.glyph.pointer) + 1))];
	const room = width - insetOf(l);
	const aside = l.aside ?? 0;
	const textRoom = listTextRoom(width, l);
	let spans = (r.literal ? literal(r.text, words) : inline(r.text, words)).map((sp) => sp.role === "code" ? {
		...words,
		text: sp.text
	} : sp);
	if (l.flat) {
		const label = shortLabel(g.label, Math.max(4, Math.floor(textRoom / 3)));
		spans = [
			span(label, { role: "dim" }),
			span(SEPARATOR, { role: "dim" }),
			...spans
		];
	}
	const texts = rows > 1 ? block(spans, textRoom, { max: rows }).map((row) => row.spans) : [truncateSpans(spans, textRoom)];
	const lead = [
		...pointer,
		...key,
		...hasMark ? mark === "none" ? [span(" ".repeat(MARK))] : [glyph, span(" ")] : []
	];
	const right = aside > 0 ? [span(truncate(r.aside ?? "", aside).padStart(aside), { role: r.aside ? "dim" : void 0 })] : [];
	const state = {
		active: g.active,
		answered: g.done
	};
	if (r.card && hit) {
		const blankLead = [span(" ".repeat(POINTER)), ...lead.slice(pointer.length)];
		const isBar = r.focused && !r.hovered;
		const bar = (spans) => {
			if (!isBar) return spans;
			const pad = Math.max(0, room - spansWidth(spans));
			return [...spans, ...pad ? [span(" ".repeat(pad))] : []].map((sp) => ({
				...sp,
				role: void 0,
				inverse: true
			}));
		};
		return texts.map((text, i) => behind(l, state, {
			...line(bar(i ? [span(" ".repeat(spansWidth(lead))), ...text] : [...blankLead, ...spread(text, right, room - spansWidth(lead))]), hit),
			card: true
		}));
	}
	return texts.map((text, i) => {
		if (i > 0) {
			const hang = span(" ".repeat(spansWidth(lead)));
			return behind(l, state, line([hang, ...hit ? hitSpans(text, hit) : text]));
		}
		const body = spread(text, right, room - spansWidth(lead));
		if (markHit === void 0) return behind(l, state, line([...lead, ...body], hit));
		return behind(l, state, line([...hitSpans(lead, markHit), ...hit ? hitSpans(body, hit) : body]));
	});
}
/**
* The group, row and line of each line of the list drawn whole at `width`: a group's row, each
* line of each of its rows, and with `space` a blank line before every group but the first.
*/
const entriesOf = (l, width) => l.groups.flatMap((g, group) => [
	...l.space && !l.flat && group > 0 ? [{
		group,
		isGap: true
	}] : [],
	...l.flat || !g.label ? [] : [{ group }],
	...g.rows.flatMap((r, row) => textRows(l) > 1 ? itemRows(r, g, l, width).map((_, part) => ({
		group,
		row,
		part
	})) : [{
		group,
		row,
		part: 0
	}])
]);
const isGroupRow = (e) => !!e && e.row === void 0 && !e.isGap;
const isFocused = (l, e) => e.row !== void 0 && Boolean(l.groups[e.group]?.rows[e.row]?.focused);
/** The first line of a row: what counts it, where its later lines do not. */
const isRow = (e) => e.row !== void 0 && !e.part;
const sameRow = (a, b) => !!a && !!b && a.row !== void 0 && a.group === b.group && a.row === b.row;
/** The window's rows, its more-row aside, and the furthest its top goes; none when all fits. */
function windowOf(l, entries) {
	const height = l.height ?? 1e400;
	if (entries.length <= height) return void 0;
	const rows = height >= 3 ? height - 1 : Math.max(1, height);
	const max = Math.max(0, entries.length - rows);
	let top = Math.max(0, Math.min(max, l.top ?? 0));
	while (entries[top]?.part || entries[top]?.isGap) top++;
	return {
		top,
		rows,
		max
	};
}
/**
* The top a window takes so the keyboard's row stays in it, every line of it, with `context`
* lines on either side: it moves only as far as that needs, and not at all while the row is well
* inside.
*/
function listFollow(l, width, context = 2) {
	const entries = entriesOf(l, width);
	const w = windowOf(l, entries);
	if (!w) return 0;
	const at = entries.findIndex((e) => isFocused(l, e));
	if (at < 0) return w.top;
	let end = at;
	while (end + 1 < entries.length && isFocused(l, entries[end + 1])) end++;
	const ctx = Math.min(context, Math.max(0, Math.floor((w.rows - (end - at + 1)) / 2)));
	let top = w.top;
	if (end > top + w.rows - 1 - ctx) top = end - (w.rows - 1 - ctx);
	if (at < top + ctx) top = at - ctx;
	return Math.max(0, Math.min(w.max, top));
}
/** The furthest a window's `top` goes at `width`: 0 for a list drawn whole. */
function listTopMax(l, width) {
	return windowOf(l, entriesOf(l, width))?.max ?? 0;
}
/** How many rows a run of lines holds: a row counts where its first line is. */
const rowsIn = (entries) => entries.filter(isRow).length;
/**
* Groups of rows behind the card's rail: each group's row, then a row per item with its mark and
* its text, on one line or wrapped to `lines`. Taller than `height`, it is a window from `top`:
* the keyboard's group row stands in for its first row when it is above the window, a group row
* is never its last, a row its end cuts ends in `…` there, and its last row says how many rows
* are above it and below.
*/
function list$1(l, width) {
	const entries = entriesOf(l, width);
	/** Line `e.part` of its row, the row drawn in `rows` lines where the window has no more. */
	const draw = (e, rows) => {
		const g = l.groups[e.group];
		const r = e.row === void 0 ? void 0 : g.rows[e.row];
		if (e.isGap) return blank();
		return r ? itemRows(r, g, l, width, rows)[e.part ?? 0] ?? blank() : groupRow(g, l, width);
	};
	const w = windowOf(l, entries);
	if (!w) return entries.map((e) => draw(e));
	const shown = Array.from({ length: w.rows }, (_, i) => {
		const e = entries[w.top + i];
		return e && { e };
	});
	const at = entries.findIndex((e) => isFocused(l, e));
	const head = entries.findIndex((e) => isGroupRow(e) && e.group === entries[at]?.group);
	const stands = w.rows > 1 && head >= 0 && head < w.top && at > w.top && at < w.top + w.rows;
	let under = 0;
	if (stands) {
		const covered = entries[w.top];
		while (sameRow(shown[1 + under]?.e, covered)) under++;
		for (let i = 0; i < under; i++) shown[1 + i] = {
			e: {
				...covered,
				part: i
			},
			rows: under
		};
		shown[0] = { e: entries[head] };
	}
	const lastAt = shown.length - 1;
	if (w.rows > 1 && isGroupRow(shown[lastAt]?.e)) shown[lastAt] = void 0;
	const last = shown[lastAt]?.e;
	const cut = sameRow(last, entries[w.top + w.rows]) ? (last?.part ?? 0) + 1 : void 0;
	const lines = shown.map((x) => x ? draw(x.e, x.rows ?? (sameRow(x.e, last) ? cut : void 0)) : blank());
	if (w.rows >= (l.height ?? 0)) return lines;
	const up = rowsIn(entries.slice(0, w.top + (stands && !under ? 1 : 0)));
	const down = rowsIn(entries.slice(w.top + w.rows));
	const text = [up ? moreText(tokens.glyph.more.up, up) : "", down ? moreText(tokens.glyph.more.down, down) : ""].filter(Boolean).join(GAP$1);
	const more = line(text ? [span(" ".repeat(insetOf(l))), span(text, { role: "dim" })] : []);
	return [...lines, {
		...more,
		spans: truncateSpans(more.spans, width)
	}];
}

// ../../packages/ui/components/notice/src/terminal.ts
/** The notice and the empty state as styled lines: the one drawing both terminals paint. */
/** The cells a moving state keeps for its mark, ahead of its words. */
const MARK_CELLS = "  ";
/**
* One line telling the person what just happened, in the role of its status, cut to the room
* with `…`. A terminal has no icon: the words take the status's colour, and a span with no role
* takes it too.
*/
function notice$1({ text, width, status = "warning", isWrapped = false, isMoving = false }) {
	const role = status === "pending" ? "dim" : status;
	if (isMoving && status === "pending") {
		const [row] = notice$1({
			text,
			width: Math.max(1, width - 2),
			status,
			isWrapped: false
		});
		return row ? [{
			...row,
			spans: [{ text: MARK_CELLS }, ...row.spans],
			slot: {
				kind: "spinner",
				label: textOf(row)
			}
		}] : [];
	}
	if (typeof text !== "string") {
		const styled = text.map((s) => ({
			...s,
			role: s.role ?? role
		}));
		return isWrapped ? wrapSpans(styled, width).map((row) => line(row)) : [line(truncateSpans(styled, width))];
	}
	return (isWrapped ? clamp(text, width) : clamp(text, width, {
		min: 1,
		max: 1
	})).map((row) => line([{
		text: row,
		role
	}]));
}
/**
* What a list says when there is nothing in it: dim words standing in for its rows, wrapped.
* Say what is missing and, if it helps, what makes rows appear.
*/
function emptyState$1({ text, width }) {
	return clamp(text, width).map((row) => line([{
		text: row,
		role: "dim"
	}]));
}

// ../../packages/ui/components/prose/src/terminal.ts
/**
* Prose as styled lines: the one drawing both terminals paint. A text of several blocks is set
* here, not by each host's Markdown renderer, wherever its rows have to be counted: in a room
* that shows a window of it and scrolls. A host's own renderer (a `slot` line) still draws what
* needs syntax colours or runs as long as it likes.
*/
const GAP = " ".repeat(tokens.gutter);
const ITEM = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/;
const FENCE = /^\s*(```|~~~)/;
const ROW = /^\s*\|.*\|\s*$/;
const DIVIDER = /^:?-{2,}:?$/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
/** A table row's cells. */
const cellsOf = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
/**
* A table to `width` cells: columns two apart, each as wide as its widest cell while they fit
* and sharing the room in proportion when they do not, cells wrapped, the first row bold.
*/
function table(rows, width, base) {
	const all = rows.map(cellsOf).filter((cells) => !cells.every((cell) => DIVIDER.test(cell)));
	const count = Math.max(0, ...all.map((cells) => cells.length));
	if (!count) return [];
	const plain = (cell) => inline(cell).reduce((n, s) => n + cellWidth(s.text), 0);
	const natural = Array.from({ length: count }, (_, i) => Math.max(1, ...all.map((cells) => plain(cells[i] ?? ""))));
	const room = Math.max(count, width - (count - 1) * tokens.gutter);
	const total = natural.reduce((n, w) => n + w, 0);
	const widths = natural.map((w) => total <= room ? w : Math.max(1, Math.floor(room * w / total)));
	return all.flatMap((cells, r) => {
		const style = r === 0 ? {
			...base,
			role: base.role ?? "text",
			bold: true
		} : base;
		const columns = widths.map((w, i) => block(inline(cells[i] ?? "", style), w));
		const height = Math.max(1, ...columns.map((column) => column.length));
		return Array.from({ length: height }, (_, y) => {
			const spans = [];
			columns.forEach((column, i) => {
				const cell = column[y]?.spans ?? [];
				const used = cell.reduce((n, s) => n + cellWidth(s.text), 0);
				const isLast = i === columns.length - 1;
				spans.push(...cell);
				if (!isLast) spans.push(span(" ".repeat(Math.max(0, (widths[i] ?? 0) - used)) + GAP));
			});
			return line(spans);
		});
	});
}
/**
* Markdown's blocks as lines of `width` cells: paragraphs, lists (bulleted, numbered, ticked,
* nested), headings, quotes, rules, fenced code and tables, with inline Markdown in each. One
* blank row between blocks, none between the items of a list or the lines of a paragraph.
*/
function prose$1({ text, width, isDim = false }) {
	const base = isDim ? { role: "dim" } : {};
	const quiet = { role: "dim" };
	const out = [];
	/** A blank row before a block, unless it follows one or starts the text. */
	const gap = () => {
		const last = out[out.length - 1];
		if (last && (last.spans.length || last.slot)) out.push(blank());
	};
	const rows = text.replace(/\r\n?/g, "\n").split("\n");
	let paragraph = [];
	let wasItem = false;
	const flush = () => {
		if (!paragraph.length) return;
		gap();
		for (const words of paragraph) out.push(...block(inline(words, base), width));
		paragraph = [];
	};
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i] ?? "";
		const fence = FENCE.exec(row);
		if (fence) {
			flush();
			gap();
			const code = [];
			for (i++; i < rows.length && !(rows[i] ?? "").trim().startsWith(fence[1] ?? "```"); i++) code.push(rows[i] ?? "");
			for (const l of code) out.push(line([span(GAP), span(truncate(l, width - tokens.gutter), { role: "code" })]));
			wasItem = false;
			continue;
		}
		if (ROW.test(row)) {
			flush();
			gap();
			const from = i;
			while (i + 1 < rows.length && ROW.test(rows[i + 1] ?? "")) i++;
			out.push(...table(rows.slice(from, i + 1), width, base));
			wasItem = false;
			continue;
		}
		if (!row.trim()) {
			flush();
			wasItem = false;
			continue;
		}
		if (RULE.test(row)) {
			flush();
			gap();
			out.push(line([span(tokens.glyph.rule.repeat(width), { role: "border" })]));
			wasItem = false;
			continue;
		}
		const heading = /^\s*#{1,6}\s+(.*?)\s*#*\s*$/.exec(row);
		if (heading) {
			flush();
			gap();
			out.push(...block(inline(heading[1] ?? "", {
				...base,
				role: base.role ?? "text",
				bold: true
			}), width));
			wasItem = false;
			continue;
		}
		const quote = /^\s*>\s?(.*)$/.exec(row);
		if (quote) {
			flush();
			const lead = [span(tokens.glyph.rail, quiet), span(" ")];
			if (!wasItem) gap();
			out.push(...block(inline(quote[1] ?? "", quiet), width, {
				lead,
				hang: lead
			}));
			wasItem = true;
			continue;
		}
		const item = ITEM.exec(row);
		if (item) {
			flush();
			if (!wasItem) gap();
			const [, indent = "", , number, tick, words = ""] = item;
			let rest = words;
			while (i + 1 < rows.length && /^\s+\S/.test(rows[i + 1] ?? "") && !ITEM.test(rows[i + 1] ?? "") && !FENCE.test(rows[i + 1] ?? "")) rest += ` ${(rows[++i] ?? "").trim()}`;
			const depth = Math.min(3, Math.floor(indent.replace(/\t/g, "  ").length / 2));
			const mark = tick !== void 0 ? span(tick === " " ? "[ ]" : "[x]", tick === " " ? quiet : { role: "success" }) : span(number ? `${number}.` : tokens.glyph.bullet, quiet);
			out.push(...block(inline(rest, base), width, { lead: [
				span(" ".repeat(depth * tokens.gutter)),
				mark,
				span(" ")
			] }));
			wasItem = true;
			continue;
		}
		wasItem = false;
		paragraph.push(row.trim());
	}
	flush();
	while (out.length && !out[out.length - 1]?.spans.length) out.pop();
	return out;
}

// src/lib/screen.ts
/**
* /notes' terminal screen, drawn once for pi and Claude Code's terminal: the store's notes under
* the folder each is in, the reader that shows one note in a window that scrolls, and the buttons
* on the last row. A pure function from the state, the width and the height to styled lines, each
* control with its `hit`, and the reducer the keys and clicks of both clients go through. The
* line above the prompt for notes written since the person last looked is here too.
*
* It imports the kit packages, which the build bundles into the mod and the pi extension.
*/
const TITLE = "Notes";
/** The state with the reader on `id`, as the band's way in opens it. */
const readingState = (s, id) => ({
	...s,
	focus: id,
	reader: {
		id,
		offset: 0
	},
	said: void 0
});
const rowHit = (id) => `row:${id}`;
const BUTTONS = {
	main: "main",
	open: "open",
	back: "back"
};
const idOf = (hit, prefix) => hit.startsWith(prefix) ? hit.slice(prefix.length) : void 0;
const focused = (s) => {
	const notes = notesOf(s.groups);
	return notes.find((n) => n.id === s.focus) ?? notes[0];
};
/** The note the reader is on; none once it is gone from the store. */
const reading = (s) => s.reader ? notesOf(s.groups).find((n) => n.id === s.reader?.id) : void 0;
/**
* Whether a reader is on a note that is still on the shelf. One that is not shows the list, so
* Escape on it has nothing to go back from: it closes the pane.
*/
const isReaderLive = (groups, reader) => !!reader && notesOf(groups).some((n) => n.id === reader.id);
const groupOf = (s, note) => s.groups.find((g) => g.notes.some((n) => n.id === note.id));
/** A note's path as it is read: under its group's folder, or bare for one in no folder. */
function pathOf(groups, note) {
	const group = groups.find((g) => g.notes.some((n) => n.id === note.id));
	return group && group.label !== "store" ? `${group.label}/${note.name}` : note.name;
}
/** `12 notes`, `1 note`. */
const countLabel = (count) => count === 1 ? "1 note" : `${count} notes`;
/** What the screen says in place of rows, by where the folder stands. */
const emptyText = (place) => place === "store" ? "No notes yet. What an agent writes under .agents/store shows up here." : place === "outside" ? "This folder is in no git repository, so it has no store." : void 0;
/** The main action on a note: an HTML note goes to the browser, any other is read here. */
const mainLabel = (note) => note?.kind === "html" ? "Open in browser" : "Read";
/**
* The folders' other files in one sentence, `2 artefacts in plans and 1 in screens.`: what a
* graphical surface says under the list, whose group headings take no count.
*/
function artefactsText(groups) {
	const parts = groups.filter((g) => g.artefacts > 0).map((g, i) => `${i === 0 ? artefactsLabel(g.artefacts) : g.artefacts} in ${g.label}`);
	if (parts.length === 0) return void 0;
	const last = parts.pop();
	return `${parts.length ? `${parts.join(", ")} and ${last}` : last}.`;
}
/** Cells the text is set in by on both sides: where the caption rule has its words. */
const X = captionFrameLayout.x;
/** The age's column at the right of every row: `now`, `59m`, `365d`. */
const ASIDE = 4;
/** Below this many rows the frame drops its blank row and a title its second. */
const SHORT = 20;
/** Below this many rows the list is all there is: Claude Code's pane above the prompt of a 24-row terminal. */
const TINY = 9;
/** Rows a note's name may take in the list. */
const NAME_ROWS = 2;
/** Rows the notice takes over the list at most, on a tall screen and on a short one. */
const NOTICE_ROWS = 4;
const SHORT_NOTICE_ROWS = 3;
/** Cells of ` › ` between a flat row's folder and its name. */
const FLAT_SEPARATOR = 3;
function frameOf(o) {
	const mode = o.height < TINY ? "tiny" : o.height < SHORT ? "short" : "tall";
	const head = mode === "tall" ? 2 : 1;
	const foot = mode === "tiny" ? 1 : 2;
	return {
		mode,
		inner: Math.max(1, o.width - 2 * X),
		head,
		body: Math.max(1, o.height - head - foot)
	};
}
/** A row set in to where the text starts: the caption's words, the names, the buttons. */
const inset = (l) => l.spans.length ? {
	...l,
	spans: [span(" ".repeat(X)), ...l.spans]
} : l;
const padTo = (rows, n) => [...rows.slice(0, Math.max(0, n)), ...Array.from({ length: Math.max(0, n - rows.length) }, blank)];
const rule = (width) => captionRule({ width });
/** The link's notice over the list, a blank row under it; a pane of a few rows has no room for it. */
function noticeRows(s, f) {
	if (!s.notice || f.mode === "tiny") return [];
	const max = f.mode === "tall" ? NOTICE_ROWS : SHORT_NOTICE_ROWS;
	return [...clamp(s.notice, f.inner, { max }).flatMap((row) => notice$1({
		text: row,
		width: f.inner,
		status: "warning"
	})), blank()];
}
/** What the last action said, on the row over the buttons' rule. */
const saidRows = (s, f) => s.said ? notice$1({
	text: s.said,
	width: f.inner,
	status: "warning"
}) : [];
/** The list's own numbers: the age column, no marks' rails, a blank row between folders. */
const ROWS = {
	aside: ASIDE,
	rail: false,
	space: true
};
/** The notes as the kit's list, in `height` rows: whole without. */
function listOf(s, o, f, height) {
	const at = focused(s);
	const lines = f.mode === "tiny" ? 1 : NAME_ROWS;
	const shape = {
		...ROWS,
		lines,
		flat: f.mode === "tiny"
	};
	const like = [{
		label: "",
		rows: [{
			text: "",
			mark: "none"
		}]
	}];
	const room = listTextRoom(f.inner, {
		...shape,
		groups: like
	});
	return {
		groups: s.groups.map((g) => {
			const count = artefactsLabel(g.artefacts);
			const label = shape.flat ? Math.min(cellWidth(g.label), Math.max(4, Math.floor(room / 3))) + FLAT_SEPARATOR : 0;
			return {
				label: g.label,
				active: g.notes.some((n) => n.id === at?.id),
				actions: count ? [{
					label: count,
					hotkey: ""
				}] : void 0,
				rows: g.notes.map((n) => ({
					text: cutLeft(n.name, Math.max(8, lines * (room - label) - lines)),
					literal: true,
					mark: "none",
					aside: age(o.now - n.at),
					focused: n.id === at?.id,
					hovered: s.hover === rowHit(n.id),
					hit: rowHit(n.id),
					...o.isCards ? { card: true } : {}
				}))
			};
		}),
		height,
		top: s.top,
		...shape
	};
}
/** Rows the list has on a screen of `o`: what the caption, the notice and the buttons leave. */
const listRoom = (s, f) => Math.max(1, f.body - noticeRows(s, f).length - saidRows(s, f).length);
function footer$1(s, f, keys) {
	const hovered = keys.map((k) => ({
		...k,
		hovered: k.hit !== void 0 && k.hit === s.hover
	}));
	return inset(buttonRow(hovered, f.inner)[0] ?? line([]));
}
const close = (s) => ({ hover: closeOf(s.hover) });
/** `Notes ── 12 notes` where both fit, else the title. */
function caption(s, room) {
	const title = span(TITLE, {
		role: "accent",
		bold: true
	});
	const count = notesOf(s.groups).length;
	const both = captionParts([[title], count ? [span(countLabel(count), { role: "dim" })] : []]);
	return spansWidth(both) <= room ? both : [title];
}
/** The screen with no note to list: the caption, the notice, and why there are no rows. */
function drawEmpty(s, o, f) {
	const said = emptyText(s.place);
	const rows = [
		...noticeRows(s, f),
		...said ? emptyState$1({
			text: said,
			width: f.inner
		}) : [],
		...s.groups.length ? [blank(), ...list$1(listOf(s, o, f), f.inner)] : []
	];
	while (rows.length && !rows[rows.length - 1]?.spans.length) rows.pop();
	return {
		lines: [
			frameTop$1({
				width: o.width,
				title: TITLE,
				close: close(s)
			}),
			...f.mode === "tall" ? [blank()] : [],
			...rows.map(inset)
		].slice(0, Math.max(2, o.height)),
		zones: {}
	};
}
function drawList(s, o, f) {
	const over = noticeRows(s, f);
	const said = saidRows(s, f);
	const room = listRoom(s, f);
	const rows = list$1(listOf(s, o, f, room), f.inner);
	const at = focused(s);
	const keys = [{
		hotkey: "enter",
		label: mainLabel(at),
		hit: BUTTONS.main,
		essential: true
	}, {
		hotkey: "o",
		label: "Open",
		hit: BUTTONS.open,
		essential: true
	}];
	return {
		lines: [
			frameTop$1({
				width: o.width,
				title: TITLE,
				caption: (width) => caption(s, width),
				close: close(s)
			}),
			...f.mode === "tall" ? [blank()] : [],
			...[
				...over,
				...padTo(rows, room),
				...said
			].map(inset),
			...f.mode === "tiny" ? [] : [rule(o.width)],
			footer$1(s, f, keys)
		],
		zones: { list: [f.head + over.length, f.head + over.length + room] }
	};
}
/** The last text set as prose and the width it was set at: a scroll draws the same lines again. */
let set;
function proseLines(text, width) {
	if (set?.text !== text || set.width !== width) set = {
		text,
		width,
		lines: prose$1({
			text,
			width
		})
	};
	return set.lines;
}
/** Every row of what the reader shows of its note, uncut. */
function bodyLines(reader, f) {
	const { body } = reader;
	if (!body) return [line([span("Reading…", { role: "dim" })])];
	if ("problem" in body) return notice$1({
		text: body.problem,
		width: f.inner,
		status: "warning",
		isWrapped: true
	});
	if (!body.text.trim()) return [line([span("This note is empty.", { role: "dim" })])];
	return proseLines(body.text, Math.min(f.inner, tokens.prose));
}
/** The reader's rows over its window: the note's path, and a rule with its folder and age. */
function readerHead(s, note, o, f) {
	if (f.mode === "tiny") return [];
	const path = pathOf(s.groups, note);
	const rows = f.mode === "tall" ? 2 : 1;
	const title = block([span(cutLeft(path, Math.max(8, rows * f.inner - rows)), {
		role: "text",
		bold: true
	})], f.inner, { max: rows }).map(inset);
	const group = groupOf(s, note);
	const meta = captionParts([group?.label ?? "", age(o.now - note.at)].filter(Boolean).map((part) => [span(part, { role: "dim" })]));
	return [...title, captionRule({
		width: o.width,
		caption: meta
	})];
}
/** The reader's window: the rows it has and how far it scrolls. */
function readerWindow(s, note, o, f) {
	const reader = s.reader;
	const head = readerHead(s, note, o, f);
	const said = saidRows(s, f);
	const rows = Math.max(1, f.body - head.length - said.length);
	return {
		head,
		said,
		rows,
		window: scrolled(bodyLines(reader, f).map(inset), {
			rows,
			top: reader.offset,
			inset: X
		})
	};
}
function drawReader(s, note, o, f) {
	const { head, said, rows, window } = readerWindow(s, note, o, f);
	const isRefused = s.reader?.body !== void 0 && "problem" in s.reader.body;
	const keys = [{
		hotkey: "enter",
		label: "Back",
		hit: BUTTONS.back,
		essential: true
	}, {
		hotkey: "o",
		label: "Open",
		hit: BUTTONS.open,
		essential: true,
		isLit: isRefused
	}];
	const path = pathOf(s.groups, note);
	const old = age(o.now - note.at);
	const top = f.mode === "tiny" ? frameTop$1({
		width: o.width,
		title: TITLE,
		caption: (width) => captionParts([[span(cutLeft(path, Math.max(4, width - cellWidth(old) - tokens.gutter - 2)), {
			role: "accent",
			bold: true
		})], [span(old, { role: "dim" })]]),
		close: o.isFull ? void 0 : close(s)
	}) : frameTop$1({
		width: o.width,
		title: TITLE,
		caption: (width) => caption(s, width),
		close: o.isFull ? void 0 : close(s)
	});
	const from = f.head + head.length;
	const all = bodyLines(s.reader, f).map(inset);
	if (o.isScrolling && all.length > rows) {
		const parts = {
			head: [
				top,
				...f.mode === "tall" ? [blank()] : [],
				...head
			],
			body: all,
			foot: [
				...said.map(inset),
				...f.mode === "tiny" ? [] : [rule(o.width)],
				footer$1(s, f, keys)
			]
		};
		return {
			lines: [
				...parts.head,
				...parts.body,
				...parts.foot
			],
			zones: {},
			parts
		};
	}
	return {
		lines: [
			top,
			...f.mode === "tall" ? [blank()] : [],
			...head,
			...padTo(window.rows, rows),
			...said.map(inset),
			...f.mode === "tiny" ? [] : [rule(o.width)],
			footer$1(s, f, keys)
		],
		zones: { reader: [from, from + rows] }
	};
}
/**
* The screen at `width` by `height` cells: every row at most `width` cells. The buttons are its
* last row: what is under it, a prompt or the window's edge, closes it.
*/
function drawScreen(s, o) {
	const f = frameOf(o);
	const note = reading(s);
	if (note) return drawReader(s, note, o, f);
	if (notesOf(s.groups).length === 0) return drawEmpty(s, o, f);
	return drawList(s, o, f);
}
/** `s` with the keyboard on `id`; the list's window stays where it is. */
const focusOn = (s, id) => id === void 0 || id === s.focus ? s : {
	...s,
	focus: id
};
/** The list's window moved as little as keeps the keyboard's row in it, two rows round it. */
function follow(s, o) {
	const f = frameOf(o);
	return {
		...s,
		top: listFollow(listOf(s, o, f, listRoom(s, f)), f.inner)
	};
}
function scrollZone(s, o, zone, by) {
	const f = frameOf(o);
	const note = reading(s);
	if (zone === "reader") {
		if (!note || !s.reader) return s;
		const { max, top } = readerWindow(s, note, o, f).window;
		return {
			...s,
			reader: {
				...s.reader,
				offset: Math.max(0, Math.min(max, top + by))
			}
		};
	}
	if (note) return s;
	const max = listTopMax(listOf(s, o, f, listRoom(s, f)), f.inner);
	return {
		...s,
		top: Math.max(0, Math.min(max, s.top + by))
	};
}
const done = (state, effect) => ({
	state,
	effect
});
/** What a key or click does: the next state, and what the client does besides drawing. */
function reduce(s, intent, o) {
	if (intent.do === "hover") return done({
		...s,
		hover: intent.hit
	});
	if (intent.do === "say") return done({
		...s,
		said: intent.text
	});
	if (intent.do === "loaded") return done(s.reader?.id === intent.id ? {
		...s,
		reader: {
			...s.reader,
			body: intent.body
		}
	} : s);
	const note = reading(s);
	const at = note ?? focused(s);
	const here = note || !s.reader ? s : {
		...s,
		reader: void 0
	};
	const quiet = here.said === void 0 ? here : {
		...here,
		said: void 0
	};
	switch (intent.do) {
		case "move": {
			if (note) return done(scrollZone(quiet, o, "reader", intent.by));
			const ids = notesOf(s.groups).map((n) => n.id);
			const from = ids.indexOf(at?.id ?? "");
			const to = ids[Math.max(0, Math.min(ids.length - 1, from + intent.by))];
			return done(follow(focusOn(quiet, to), o));
		}
		case "scroll": return done(scrollZone(here, o, intent.zone, intent.by));
		case "main":
			if (note) return reduce(s, { do: "back" }, o);
			if (!at) return done(here, { do: "close" });
			if (at.kind === "html") return done(quiet, {
				do: "hand",
				note: at,
				way: "browser"
			});
			return done(readingState(quiet, at.id), {
				do: "read",
				note: at
			});
		case "open": return at ? done(quiet, {
			do: "hand",
			note: at,
			way: "app"
		}) : done(here);
		case "back": return done(follow({
			...quiet,
			reader: void 0
		}, o));
		case "close": return done(here, { do: "close" });
		case "escape": return note ? reduce(s, { do: "back" }, o) : done(here, { do: "close" });
		case "focus":
		case "press": {
			const { hit } = intent;
			const row = idOf(hit, "row:");
			if (row !== void 0) {
				if (intent.do === "focus") return done(focusOn(here, row));
				const there = focusOn({
					...quiet,
					reader: void 0
				}, row);
				const target = notesOf(s.groups).find((n) => n.id === row);
				if (!target) return done(here);
				if (target.kind === "html") return done(there, {
					do: "hand",
					note: target,
					way: "browser"
				});
				return done(readingState(there, target.id), {
					do: "read",
					note: target
				});
			}
			if (intent.do === "focus") return done(here);
			const next = {
				[BUTTONS.main]: { do: "main" },
				[BUTTONS.open]: { do: "open" },
				[BUTTONS.back]: { do: "back" },
				"frame:close": { do: "close" }
			}[hit];
			return next ? reduce(s, next, o) : done(here);
		}
	}
}
/** A step the page keys take: a window less two rows, so a line stays in view. */
function page(s, o) {
	const f = frameOf(o);
	const note = reading(s);
	const rows = note ? readerWindow(s, note, o, f).rows : listRoom(s, f);
	return Math.max(1, rows - 2);
}
/**
* What a key does, by name: `up`, `down`, `pageup`, `pagedown`, `enter`, `escape`, or the
* character typed. `undefined` for a key the screen does not take.
*/
function keyIntent(key, s, o) {
	const zone = reading(s) ? "reader" : "list";
	switch (key) {
		case "up":
		case "k": return {
			do: "move",
			by: -1
		};
		case "down":
		case "j": return {
			do: "move",
			by: 1
		};
		case "pageup": return {
			do: "scroll",
			zone,
			by: -page(s, o)
		};
		case "pagedown": return {
			do: "scroll",
			zone,
			by: page(s, o)
		};
		case "enter": return { do: "main" };
		case "escape": return { do: "escape" };
		case "o": return { do: "open" };
	}
}
/** The zone of the screen row `y`, for the wheel. */
function zoneAt(zones, y) {
	if (zones.list && y >= zones.list[0] && y < zones.list[1]) return "list";
	if (zones.reader && y >= zones.reader[0] && y < zones.reader[1]) return "reader";
}
/** Every control's `hit` the screen draws, for a client that asks whether one is its own. */
const isScreenHit = (hit) => /^(row|frame):/.test(hit) || Object.values(BUTTONS).includes(hit);
/** The band's controls: the line itself reads the newest note, and Dismiss clears it. */
const BAND = {
	read: "notes:read",
	dismiss: "notes:dismiss"
};
/**
* The band for the store's notes written since `since`, the newest named; nothing when none was.
* Memory is the harness's own and never shows here.
* @param within Whether a time is one this session wrote in (`duringTurns`).
*/
function bandOf(groups, since, within) {
	const notes = written(groups, since, within);
	const text = writtenLabel(notes, groups);
	return text && notes[0] ? {
		text,
		newest: notes[0].id,
		count: notes.length
	} : void 0;
}
/**
* `✓ Note written: plans/retry.md read  Dismiss`: the kit's status band, which is the way in, and
* Dismiss after it as a control of its own.
*/
function bandLine({ text, hint, width, hover }) {
	const dismiss = buttonRow([{
		hotkey: "",
		label: "Dismiss",
		hit: BAND.dismiss,
		hovered: hover === BAND.dismiss
	}], width)[0]?.spans ?? [];
	const room = Math.max(1, width - spansWidth(dismiss) - tokens.gutter);
	const [way] = statusBand$1({
		text,
		hint,
		hit: BAND.read,
		status: "success",
		width: room,
		hovered: hover === BAND.read
	});
	return line([
		...hitSpans(way?.spans ?? [], BAND.read),
		span(" ".repeat(tokens.gutter)),
		...dismiss
	]);
}

// src/lib/session.ts
/**
* What a session makes news: when the person last looked, the turns it worked in, and the line
* above the prompt computed from both over a walk of the store. The store is shared by every
* worktree of a repository, so a note is this session's when it was written during one of its
* turns, and news when it was written after the person last looked: what another session writes
* between turns is no news here. Memory is the harness's own and is never news.
*
* Pure: a harness says when the session started, when a turn began and ended, when the person
* looked, and walks the store. How those become news is here once, for Claude Code and for pi,
* whose events differ and are all translated into these four.
*
* The line itself is the screen's (`bandOf` in `./screen.ts`): this decides when it is asked for
* and what it is asked with.
*/
/** Slack at both ends of a turn for the file system's clock, which is not the session's. */
const SLACK_MS = 2e3;
/** Whether a time falls inside one of the turns, give or take the slack. */
const duringTurns = (turns, at) => turns.spans.some((span) => at >= span.from - 2e3 && at <= span.to + 2e3);
/**
* A session starts: notes written from here are news, and a turn nobody began begins where it did.
*/
const startSession = (at) => ({
	since: at,
	turns: {
		start: at,
		spans: []
	}
});
/**
* A turn starts. One already under way (a second prompt queued behind it, a run started inside it)
* keeps its start, so a note the first prompt wrote stays this turn's.
*/
const beginTurn = (session, at) => session.turns.open === void 0 ? {
	...session,
	turns: {
		...session.turns,
		open: at
	}
} : session;
/**
* The turn under way ends. One no start was told for began where the last ended, or where the
* session did. A turn that ended a slack before the person last looked is dropped: no note written
* after it can fall inside one.
*/
function endTurn(session, at) {
	const { turns } = session;
	const from = turns.open ?? turns.spans.at(-1)?.to ?? turns.start;
	const spans = [...turns.spans, {
		from: Math.min(from, at),
		to: at
	}].filter((span) => span.to + SLACK_MS > session.since).slice(-100);
	return {
		...session,
		turns: {
			start: turns.start,
			spans
		}
	};
}
/**
* The person has looked: the notes written so far are no news. Nothing else is forgotten, least of
* all the last turn's end: it is where a turn nobody began begins, however long ago it was.
*/
const markLooked = (session, at) => ({
	...session,
	since: at
});
/**
* The line above the prompt: the newest note written after the person last looked, during one of
* the session's turns, and how many there are; nothing when there is none.
*/
const news = (session, groups) => bandOf(groups, session.since, (at) => duringTurns(session.turns, at));

// ../../packages/runtime/status/src/notice.ts
/** The plugin that draws the notices, as a press on one names it. */
const FOOTER_PLUGIN = "footer";
/**
* The control `plugin`'s notice is, by the key the footer draws it under. That plugin answers a
* press on it (`ui.press`, matched to `FOOTER_PLUGIN`), so nothing is queued as a command.
*/
const noticeHit = (plugin) => `notice:${plugin}`;

// ../../packages/ui/core/src/paint/gui.tsx
/** The props of a `Text` in a role of the style. `code` is a chip; `link` is underlined. */
const roleProps = (role) => {
	switch (role) {
		case void 0:
		case "text": return {};
		case "dim":
		case "border": return { dimColor: true };
		case "accent": return { color: "claude" };
		case "warning": return { color: tokens.gui.tone.warning };
		case "success":
		case "error": return { color: role };
		case "code": return {
			backgroundColor: tokens.gui.chip,
			mono: true
		};
		case "link": return { underline: true };
		case "plan": return { color: "planMode" };
		case "edits": return { color: "autoAccept" };
	}
};
/**
* The `Text` props of a type role: its size and weight from the host's scale, and dim for a role
* that is. A drawing takes a role and never a size.
* @param o `tabular` sets digits of one width, for a count or a time that changes or lines up.
* `isSized: false` leaves the size out, for a host that draws none: its `section` is then dim,
* since it cannot be smaller. `isToned: false` leaves the role's tone to the spans inside.
*/
const typeProps = (role, o = {}) => {
	const r = tokens.type[role];
	const isSized = o.isSized !== false;
	const isDim = o.isToned !== false && (r.role === "dim" || !isSized && role === "section");
	return {
		...isSized ? { size: r.size } : {},
		weight: r.weight,
		...isDim ? { dimColor: true } : {},
		...o.tabular ? { tabular: true } : {}
	};
};
/**
* The Markdown heading level a role takes where the host draws no `Text` sizes. The webview
* leaves about an em under a heading, which a `Box` cannot take back (it reads no negative
* margin), so a heading sits a little further from what it heads than a `Text` would.
*/
const HEADING = {
	title: "##",
	heading: "###"
};
/**
* Words in a type role: a `Text` that sets its size, weight and tone from `tokens.type`. Where
* the host draws no `Text` size (`textSize`: VS Code's webview reads none), a `title` or a
* `heading` of plain words is the host's own Markdown heading, which has real sizes; every other
* role is told apart by weight and tone. `wrap: "truncate-end"` cuts the words at the edge with
* `…` instead of wrapping them.
*/
function typed(g, role, children, o = {}) {
	const { Box, Markdown, Text } = g.els;
	const isSized = can(g, "textSize");
	if (!isSized && (role === "title" || role === "heading") && typeof children === "string") return /* @__PURE__ */ h(Box, { key: o.key }, /* @__PURE__ */ h(Markdown, { text: `${HEADING[role]} ${escapeMarkdown(children)}` }));
	return /* @__PURE__ */ h(Text, {
		key: o.key,
		wrap: o.wrap,
		...typeProps(role, {
			...o,
			isSized
		})
	}, children);
}
/**
* What opens in place, set apart as one object: a filled well, set in by `tokens.gui.panel`, so
* its words stay a step inside the fill and a control in it stays on it. A terminal draws the
* same object as a rail (`panelLines`).
* Use it for an editor, a note, a warning with its own actions and an opened row: whatever the
* person opens or is asked about, not for a group of rows that is always there.
* @param o `key` addresses it. `gap` is the step between its parts. @default "sm"
*/
function panel(g, o, ...parts) {
	const { Box } = g.els;
	return /* @__PURE__ */ h(Box, {
		key: o.key,
		flexDirection: "column",
		rowGap: tokens.gui.space[o.gap ?? "sm"],
		paddingX: tokens.gui.panel.x,
		paddingY: tokens.gui.panel.y,
		backgroundColor: tokens.gui.fill,
		borderStyle: "round",
		borderColor: "#00000000"
	}, parts.filter(Boolean));
}
/**
* One row of a list or a form: its line and `tokens.gui.row.pad` above and below, whether or not a Button is in it, its
* parts on one centre line a step apart. A column of these keeps one beat.
* @param o `align: "start"` sets the parts on the first line instead of the centre, for a row whose
* text may wrap: its icon stays beside the first line.
*/
function rowOf(g, o, ...parts) {
	const { Box } = g.els;
	return /* @__PURE__ */ h(Box, {
		key: o.key,
		flexDirection: "row",
		flexWrap: "nowrap",
		alignItems: o.align === "start" ? "flex-start" : "center",
		justifyContent: o.justify,
		paddingY: tokens.gui.row.pad,
		columnGap: tokens.gui.across.sm
	}, parts.filter(Boolean));
}
/** Rows under each other, `tokens.gui.row.gap` apart: the column a list's `rowOf`s stand in. */
function rows(g, o, ...parts) {
	const { Box } = g.els;
	return /* @__PURE__ */ h(Box, {
		key: o.key,
		flexDirection: "column",
		rowGap: tokens.gui.row.gap
	}, parts.filter(Boolean));
}
/**
* Blocks of a pane under each other, a step apart: the column a mod lays the kit's drawings in.
* Parts that are `null` are left out.
*/
function blocks(g, ...parts) {
	const { Box } = g.els;
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		rowGap: tokens.gui.space.md
	}, parts.filter(Boolean));
}
/**
* A column that has an address: what the host scrolls to or finds by `key`. Parts that are
* `null` are left out.
* @param o `gap` is the step between the parts. @default "sm". `isMeasured` sets it as wide as a
* line of prose (`tokens.prose`), shrinking in a narrower room: for the block a host sets in a
* message, which it sizes by its content, so text that wraps would otherwise be a few cells wide.
*/
function column(g, o, ...parts) {
	const { Box } = g.els;
	const body = /* @__PURE__ */ h(Box, {
		key: o.isMeasured ? void 0 : o.key,
		flexDirection: "column",
		width: o.isMeasured ? tokens.prose : void 0,
		flexShrink: o.isMeasured ? 1 : void 0,
		minWidth: o.isMeasured ? 0 : void 0,
		rowGap: tokens.gui.space[o.gap ?? "sm"],
		paddingX: o.isInset ? tokens.gui.across.inset : void 0
	}, parts.filter(Boolean));
	return o.isMeasured ? /* @__PURE__ */ h(Box, {
		key: o.key,
		flexDirection: "row",
		minWidth: 0
	}, body) : body;
}
/**
* Styled spans as one `Text`: a nested run per span, in its role and face. A span's `hit` is not
* a control here: a graphical control is a `Button`, which a component draws itself.
* @param spans A caption or a line of a contract, as `terminal.ts` takes it.
* @param options `type` sets the line in a type role; `wrap: "truncate-end"` cuts it at the
* edge with `…` instead of wrapping.
*/
function spans(g, list, options = {}) {
	const { Text } = g.els;
	return /* @__PURE__ */ h(Text, {
		wrap: options.wrap,
		...options.type ? typeProps(options.type, {
			...options,
			isSized: can(g, "textSize"),
			isToned: false
		}) : {}
	}, list.map((s, i) => /* @__PURE__ */ h(Text, {
		key: `s${i}`,
		...roleProps(s.role),
		weight: s.bold ? "bold" : void 0,
		italic: s.italic || void 0,
		underline: s.underline || void 0,
		inverse: s.inverse || void 0
	}, s.text)));
}
/** The kit's icons: small stroked drawings on a 16-pixel grid. */
const ICONS = {
	wrong: "<circle cx=\"8\" cy=\"8\" r=\"6.2\"/><path d=\"M8 4.7v4\"/><path d=\"M8 11.3v.01\"/>",
	stale: "<path d=\"M13.2 8.2A5.2 5.2 0 1 1 11.7 4.4\"/><path d=\"M13.4 2.4v3.2h-3.2\"/>",
	missing: "<path d=\"M8 3.2v9.6M3.2 8h9.6\"/>",
	warning: "<path d=\"M8 2.6 14.2 13.2H1.8L8 2.6Z\"/><path d=\"M8 6.8v2.9\"/><path d=\"M8 11.7v.01\"/>",
	success: "<circle cx=\"8\" cy=\"8\" r=\"6.2\"/><path d=\"M5.2 8.2l2 2 3.6-4\"/>",
	error: "<circle cx=\"8\" cy=\"8\" r=\"6.2\"/><path d=\"M5.9 5.9l4.2 4.2M10.1 5.9l-4.2 4.2\"/>",
	pending: "<circle cx=\"8\" cy=\"8\" r=\"6.2\" stroke-dasharray=\"2.4 2.4\"/>",
	open: "<circle cx=\"8\" cy=\"8\" r=\"5.4\"/>",
	chosen: "<circle cx=\"8\" cy=\"8\" r=\"5.4\"/><circle cx=\"8\" cy=\"8\" r=\"2.6\" fill=\"currentColor\" stroke=\"none\"/>",
	dropped: "<circle cx=\"8\" cy=\"8\" r=\"5.4\"/><path d=\"M5.6 8h4.8\"/>",
	note: "<path d=\"M2.6 3.4h10.8v7.2H7.4l-3 2.4v-2.4H2.6Z\"/><path d=\"M5.2 6h5.6M5.2 8h3.6\"/>",
	question: "<circle cx=\"8\" cy=\"8\" r=\"6.2\"/><path d=\"M6.3 6.3a1.8 1.8 0 1 1 2.5 1.7c-.5.2-.8.6-.8 1.1v.4\"/><path d=\"M8 11.4v.01\"/>",
	write: "<path d=\"M10.6 2.9l2.5 2.5-7.6 7.6-3.1.6.6-3.1 7.6-7.6Z\"/><path d=\"M9.2 4.3l2.5 2.5\"/>",
	status: "<circle cx=\"8\" cy=\"8\" r=\"5.6\"/><circle cx=\"8\" cy=\"8\" r=\"1.6\" fill=\"currentColor\"/>",
	priorityNone: "<path d=\"M3.2 8h1.4M7.3 8h1.4M11.4 8h1.4\"/>",
	priorityLow: "<path d=\"M4 13v-2.6\"/><path d=\"M8 13V7.4\" stroke-opacity=\".4\"/><path d=\"M12 13V4.4\" stroke-opacity=\".4\"/>",
	priorityMedium: "<path d=\"M4 13v-2.6M8 13V7.4\"/><path d=\"M12 13V4.4\" stroke-opacity=\".4\"/>",
	priorityHigh: "<path d=\"M4 13v-2.6M8 13V7.4M12 13V4.4\"/>",
	priorityUrgent: "<rect x=\"2.6\" y=\"2.6\" width=\"10.8\" height=\"10.8\" rx=\"2.6\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M8 5.2v3.4M8 10.8v.01\" stroke=\"#ffffff\"/>",
	project: "<path d=\"M8 2.4 13.2 5.2v5.6L8 13.6 2.8 10.8V5.2Z\"/><path d=\"M2.8 5.2 8 8l5.2-2.8M8 8v5.6\"/>",
	label: "<circle cx=\"8\" cy=\"8\" r=\"3.4\" fill=\"currentColor\" stroke=\"none\"/>",
	draft: "<path d=\"M10.6 2.8 13.2 5.4 5.7 12.9 2.6 13.4 3.1 10.3Z\"/><path d=\"M9.2 4.2l2.6 2.6\"/>"
};
/**
* The markup of an icon, a whole `<svg>` document.
* @param tone The state it marks; grey when none.
* @param size Its side in CSS pixels.
*/
const iconSvg = (name, tone = "neutral", size = tokens.gui.icon) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" color="${tokens.gui.tone[tone]}" stroke="${tokens.gui.tone[tone]}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
/**
* An icon: an image, grey or in the colour of the state it marks.
* @param alt What it says, for a reader that cannot see it. @default the icon's name
*/
function icon(g, name, options = {}) {
	const { Svg } = g.els;
	const { tone = "neutral", alt = name, size = tokens.gui.icon } = options;
	return /* @__PURE__ */ h(Svg, {
		source: iconSvg(name, tone, size),
		alt,
		width: size,
		height: size
	});
}
/**
* An icon that carries a meaning (`priority:high`, `kind:stale`, `decision:apply`,
* `state:error`): the kit's drawing for it, in its role's colour. A terminal draws the same
* name as a glyph (`meaningSpan`).
* @param o `size` in CSS pixels; `alt` replaces what it says.
*/
function meaning(g, name, o = {}) {
	const m = meaningOf(name);
	return icon(g, m.shape, {
		tone: m.tone,
		alt: o.alt ?? m.alt,
		size: o.size
	});
}

// ../../packages/ui/components/band/src/model.ts
function view$5(model, surface) {
	if (holds(surface, "cells")) return {
		mark: void 0,
		text: model.text,
		buttons: [],
		layout: "line"
	};
	const actions = model.actions ?? [];
	return {
		mark: model.mark ?? statusMeaning(model.status ?? "warning"),
		text: model.words ?? model.text,
		buttons: [{
			label: model.hint,
			hit: model.hit
		}, ...actions].map((b) => ({
			label: capital(b.label),
			hit: b.hit
		})),
		layout: actions.length === 0 || model.isOneLine ? "line" : "stacked"
	};
}

// ../../packages/ui/components/band/src/gui.tsx
/** The status band on the graphical surfaces: an icon, the text and quiet buttons. */
/**
* The band's line: the status mark, the text, a quiet way-in button (`hint`) and a quiet button
* per further action, at the inset. A button's `hit` goes to `g.press`.
*/
function statusBand(g, b) {
	const { Box, Button } = g.els;
	const v = view$5(b, g.surface);
	const { across } = tokens.gui;
	const isOneLine = Boolean(b.isOneLine);
	const mark = v.mark ? meaning(g, v.mark) : null;
	const words = /* @__PURE__ */ h(Box, {
		flexShrink: 1,
		flexGrow: isOneLine ? 1 : void 0
	}, typed(g, "body", v.text, { wrap: isOneLine ? "truncate-end" : void 0 }));
	const buttons = v.buttons.map((x) => /* @__PURE__ */ h(Button, {
		key: x.hit,
		dimColor: true,
		label: x.label,
		onPress: () => g.press?.(x.hit)
	}));
	if (v.layout === "line") return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		paddingX: across.inset
	}, rowOf(g, {}, /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexWrap: "nowrap",
		alignItems: "center",
		columnGap: across.sm,
		flexGrow: 1
	}, mark, words, /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexShrink: 0,
		columnGap: across.xs
	}, buttons))));
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		paddingX: across.inset
	}, rows(g, {}, rowOf(g, {}, /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexWrap: "nowrap",
		alignItems: "center",
		columnGap: across.sm
	}, mark, words)), rowOf(g, {}, /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexWrap: "wrap",
		columnGap: across.xs
	}, buttons))));
}

// ../../packages/ui/components/buttons/src/gui.tsx
/** Before the label of the chosen button. */
const CHECK = tokens.glyph.done;

// ../../packages/ui/components/frame/src/model.ts
/**
* The frame's view model: what its head, its footer and its notice are on a surface. Pure and
* plain: the graphical drawing reads it, and so does the snapshot that holds it across surfaces.
* The footer is decided by the buttons' view model (`@agents/kit-buttons/model.ts`), which
* says what is lit and what goes quiet while Close asks. A frame has one lit button: the head's
* own actions come first, so the footer's lit one is quieted where they have one. No host imports.
*/
const words$1 = (spans) => textOf({ spans: [...spans ?? []] });
function view$4(model, surface) {
	const isCells = holds(surface, "cells");
	const asks = !!model.close?.confirming;
	const hasCaption = (model.caption?.length ?? 0) > 0;
	const keep = model.close?.keep ?? "esc";
	const [acts = [], ...footer] = settle([model.actions ?? [], ...model.footer ?? []], asks);
	return {
		head: {
			title: isCells ? hasCaption ? void 0 : model.title : model.title && model.title !== model.hostTitle ? model.title : void 0,
			caption: words$1(model.caption),
			close: asks ? "question" : isCells ? "control" : "host",
			question: asks ? view$6({
				rows: [[{
					hotkey: "enter",
					label: "Discard",
					hit: "frame:discard",
					essential: true
				}, {
					hotkey: keep,
					label: "Keep",
					hit: "frame:keep",
					essential: true
				}]],
				confirming: true
			}, surface) : void 0,
			actions: !isCells && !asks && acts.length ? view$6({ rows: [acts] }, surface) : void 0
		},
		footer: view$6({
			rows: footer,
			confirming: asks
		}, surface),
		notice: words$1(model.notice)
	};
}

// ../../packages/ui/components/frame/src/gui.tsx
const asModel = (f) => ({
	title: f.title ?? "",
	caption: f.caption,
	close: f.close,
	hostTitle: f.hostTitle,
	actions: f.actions,
	footer: f.footer,
	notice: f.notice,
	body: { question: "" }
});
/** Close's question, once it asks, set apart as a panel: it is a warning with its own actions. */
function question(g, f, v) {
	const { Box, Button, Text } = g.els;
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		paddingX: tokens.gui.across.inset
	}, panel(g, { key: "ask" }, rowOf(g, {}, meaning(g, "state:warning"), /* @__PURE__ */ h(Text, {
		...typeProps("body"),
		...roleProps("warning")
	}, f.close?.question ?? "Discard answers?"), /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexWrap: "wrap",
		columnGap: tokens.gui.across.xs
	}, v.head.question?.rows[0]?.map((b) => /* @__PURE__ */ h(Button, {
		key: b.hit,
		dimColor: true,
		label: b.label,
		onPress: () => g.press(b.hit)
	}))))));
}
/** The toolbar line both heads are: the words at the start, the pane's own actions at the far edge. */
function head(g, f, v) {
	const { Box, Button } = g.els;
	if (v.head.close === "question") return question(g, f, v);
	const words = f.head ?? (v.head.title || v.head.caption ? /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		rowGap: tokens.gui.space.xs
	}, v.head.title ? typed(g, "heading", v.head.title) : null, v.head.caption ? spans(g, f.caption ?? [], { type: "caption" }) : null) : null);
	const acts = v.head.actions?.rows[0] ?? [];
	if (!words && acts.length === 0) return null;
	return /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		columnGap: tokens.gui.across.md,
		rowGap: tokens.gui.space.xs,
		paddingX: tokens.gui.across.inset,
		paddingY: tokens.gui.row.pad
	}, words, acts.length ? /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: tokens.gui.across.xs
	}, acts.map((b) => /* @__PURE__ */ h(Button, {
		key: b.hit,
		variant: b.tone === "lit" ? "primary" : void 0,
		dimColor: b.tone !== "lit" || void 0,
		label: b.label,
		onPress: () => g.press(b.hit)
	}))) : null);
}
/**
* A frame's top: the pane's toolbar line. Its title is the `heading` and left out where it
* repeats `hostTitle`; a `caption` follows it as a `caption`. Close is the host's, so it appears
* only as the question it asks, with Discard and Keep.
*/
function frameTop(g, f) {
	return head(g, f, view$4(asModel(f), g.surface));
}

// ../../packages/ui/components/list/src/model.ts
/**
* The list's view model: what each row and group is on a surface. Pure and plain: the graphical
* drawing reads it, and so does the snapshot that holds it across surfaces. A terminal's rows
* are its own lines (`terminal.ts`), so its view says only what they are marked with. No host
* imports.
*/
/** What a row's `markHit` Button says a press steps the mark to. */
const STEP_TEXT = {
	open: "Choose",
	chosen: "Set aside",
	dropped: "Restore"
};
/** The longest an aside is, in cells, to scan as a column. */
const COLUMN_MAX = 8;
/** A count or a time: it starts with a digit and is short. */
const isColumn = (aside) => /^\d/.test(aside) && [...aside].length <= COLUMN_MAX;
const words = (text, fallback) => text ?? fallback;
/** How a row is drawn on `surface`. */
function rowView(r, l, isGui, isOpened) {
	const mark = r.mark ?? "open";
	const isDisabled = Boolean(r.disabled);
	const lead = mark === "none" ? void 0 : isGui && r.icon ? { meaning: r.icon } : { mark };
	const hasHit = isGui && r.hit !== void 0 && !isDisabled;
	return {
		text: r.text,
		isLiteral: Boolean(r.literal),
		isDim: isDisabled || mark === "dropped",
		...lead ? { lead } : {},
		...r.aside ? {
			aside: r.aside,
			...isGui ? { asideIn: isColumn(r.aside) ? "column" : "text" } : {}
		} : {},
		...hasHit ? { action: {
			hit: r.hit,
			label: isOpened ? words(l.closeAction, "Close") : words(r.action ?? l.action, "Open")
		} } : {},
		...isGui && r.markHit !== void 0 && !isDisabled && mark !== "none" ? { step: {
			hit: r.markHit,
			label: STEP_TEXT[mark]
		} } : {},
		isOpened,
		...r.hit !== void 0 ? { hit: r.hit } : {}
	};
}
/** What the list is on `surface`: rows with their leads and controls, groups capped. */
function view$3(model, surface) {
	const isGui = surfaces[surface].drawing === "gui";
	const max = model.maxItems ?? tokens.gui.maxItems;
	const opened = model.opened ?? {};
	const isOpened = (r) => r.hit !== void 0 && opened[r.hit] !== void 0;
	const groups = model.groups.map((g) => {
		const capped = isGui && model.more && !model.more.isAll && g.rows.length > max;
		const shown = capped ? g.rows.filter((r, n) => n < max || isOpened(r)) : g.rows;
		const left = g.rows.length - shown.length;
		return {
			label: g.label,
			isActive: Boolean(g.active),
			isDone: Boolean(g.done),
			...isGui && g.hit !== void 0 ? { action: {
				hit: g.hit,
				label: words(model.action, "Open")
			} } : {},
			actions: isGui ? (g.actions ?? []).flatMap((a) => a.hit ? [{
				hit: a.hit,
				label: capital(a.label)
			}] : []) : [],
			rows: shown.map((r) => rowView(r, model, isGui, isOpened(r))),
			...capped && left > 0 && model.more ? { more: {
				hit: model.more.hit,
				label: `Show ${left} more`
			} } : {}
		};
	});
	return {
		groups,
		asideCells: Math.max(0, ...groups.flatMap((g) => g.rows.flatMap((r) => r.asideIn === "column" ? [[...r.aside ?? ""].length] : [])))
	};
}

// ../../packages/ui/components/list/src/gui.tsx
/**
* The list on the graphical surfaces: groups under a `section` heading, rows of one height a
* step apart, each led by an icon that says what it is.
*/
const { across } = tokens.gui;
/** What each mark is called for a reader who cannot see its icon. */
const MARK_TEXT = {
	open: "Left alone",
	chosen: "Chosen",
	dropped: "Set aside"
};
/** A row's lead: its meaning, or the bare mark where it was given none. */
function leadOf(g, r) {
	if (!r.lead) return null;
	const { Box } = g.els;
	return /* @__PURE__ */ h(Box, {
		key: "lead",
		flexShrink: 0
	}, "meaning" in r.lead ? meaning(g, r.lead.meaning) : icon(g, r.lead.mark, {
		tone: r.lead.mark === "chosen" ? "accent" : "neutral",
		alt: MARK_TEXT[r.lead.mark]
	}));
}
/** A quiet Button at a row's or heading's edge. */
function control(g, c, key = c.hit) {
	const { Box, Button } = g.els;
	return /* @__PURE__ */ h(Box, {
		key: `c:${c.hit}`,
		flexShrink: 0
	}, /* @__PURE__ */ h(Button, {
		key,
		dimColor: true,
		label: c.label,
		onPress: () => g.press(c.hit)
	}));
}
/**
* One row: its lead beside the first line, the text (wrapped whole, or one line the surface cuts),
* a count or time in the list's shared right-aligned column before the Button, which is at the far
* edge. A word aside follows the text. Two Buttons would crowd the text of a narrow pane, so they
* sit under it. A row opened in place gives its claim the panel's width: its lead, aside and
* Button are a line of their own over it.
* @param asideCells The width of the shared aside column, 0 where the list has none.
*/
function item(g, r, key, isCut, asideCells) {
	const { Box, Text } = g.els;
	const words = /* @__PURE__ */ h(Text, {
		dimColor: r.isDim || void 0,
		wrap: isCut ? "truncate-end" : void 0
	}, spans(g, r.isLiteral ? literal(r.text) : inline(r.text)));
	const isStacked = r.action !== void 0 && r.step !== void 0;
	const single = isStacked ? null : r.action ?? r.step;
	const under = isStacked ? /* @__PURE__ */ h(Box, {
		key: "under",
		flexDirection: "row",
		flexWrap: "wrap",
		columnGap: across.xs
	}, control(g, r.action), control(g, r.step)) : null;
	const column = asideCells > 0 ? /* @__PURE__ */ h(Box, {
		key: "count",
		flexShrink: 0,
		minWidth: asideCells,
		justifyContent: "flex-end"
	}, r.asideIn === "column" ? /* @__PURE__ */ h(Text, typeProps("caption", { tabular: true }), r.aside) : null) : null;
	if (r.isOpened) return /* @__PURE__ */ h(Box, {
		key,
		flexDirection: "column",
		rowGap: tokens.gui.space.xs
	}, rowOf(g, {
		key: `${key}:head`,
		justify: "space-between"
	}, /* @__PURE__ */ h(Box, {
		key: "who",
		flexDirection: "row",
		alignItems: "center",
		columnGap: across.sm
	}, leadOf(g, r), r.aside ? /* @__PURE__ */ h(Text, typeProps("caption", { tabular: true }), r.aside) : null), single ? control(g, single) : null), /* @__PURE__ */ h(Box, { key: "claim" }, words), under);
	const follows = r.asideIn === "text" ? /* @__PURE__ */ h(Box, {
		key: "aside",
		flexShrink: 0
	}, /* @__PURE__ */ h(Text, typeProps("caption"), r.aside)) : null;
	return rowOf(g, {
		key,
		align: "start"
	}, leadOf(g, r), /* @__PURE__ */ h(Box, {
		key: "body",
		flexDirection: "column",
		flexGrow: 1,
		flexShrink: 1,
		rowGap: tokens.gui.space.xs
	}, /* @__PURE__ */ h(Box, {
		key: "line",
		flexDirection: "row",
		flexWrap: "nowrap",
		alignItems: "flex-start",
		columnGap: across.sm
	}, /* @__PURE__ */ h(Box, {
		key: "text",
		flexShrink: 1,
		flexGrow: follows ? 0 : 1
	}, words), follows), under), column, single ? control(g, single) : null);
}
/** A group's heading: its label in the `section` role, its controls at the far edge. */
function heading(g, group, key) {
	const { Box, Text } = g.els;
	const section = typeProps("section", { isSized: can(g, "textSize") });
	const label = /* @__PURE__ */ h(Box, {
		key: "label",
		flexDirection: "row",
		alignItems: "center",
		columnGap: across.sm,
		flexShrink: 1
	}, /* @__PURE__ */ h(Text, {
		...section,
		...group.isActive ? roleProps("accent") : {},
		dimColor: void 0
	}, group.label), group.isDone ? meaning(g, "state:success", { alt: "Decided" }) : null);
	if (!group.action && !group.actions.length) return label;
	return rowOf(g, {
		key,
		justify: "space-between"
	}, label, /* @__PURE__ */ h(Box, {
		key: "actions",
		flexDirection: "row",
		flexWrap: "wrap",
		columnGap: across.xs,
		flexShrink: 0
	}, group.action ? control(g, group.action) : null, group.actions.map((a) => control(g, a))));
}
/**
* Groups of rows under a heading, a step apart. The host scrolls the pane, so there is no window,
* no rails, no flat rows and no key. A row's text wraps whole, or with `lines: 1` is one line the
* surface cuts at its edge, except an opened row's, which is shown whole in a panel with what
* belongs to it. A group of more than `maxItems` rows shows that many, then `Show N more`.
*/
function list(g, l) {
	const { Box } = g.els;
	const v = view$3(l, g.surface);
	const under = l.opened ?? {};
	const inset = across.inset + (l.opened ? tokens.gui.panel.x : 0);
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		rowGap: tokens.gui.space.md
	}, v.groups.map((group, i) => /* @__PURE__ */ h(Box, {
		key: `g${i}`,
		flexDirection: "column",
		rowGap: tokens.gui.row.gap
	}, group.label ? /* @__PURE__ */ h(Box, {
		key: "head",
		paddingX: across.inset,
		flexDirection: "column"
	}, heading(g, group, `g${i}:head`)) : null, rows(g, { key: "rows" }, ...group.rows.map((r, n) => {
		const key = `g${i}:r${n}`;
		const row = item(g, r, key, l.lines === 1 && !r.isOpened, v.asideCells);
		const open = r.hit === void 0 ? void 0 : under[r.hit];
		return open ? /* @__PURE__ */ h(Box, {
			key: `${key}:panel`,
			paddingX: across.inset,
			flexDirection: "column"
		}, panel(g, { gap: "sm" }, row, open)) : /* @__PURE__ */ h(Box, {
			key: `${key}:row`,
			paddingX: inset,
			flexDirection: "column"
		}, row);
	})), group.more ? /* @__PURE__ */ h(Box, {
		key: "more",
		paddingX: inset,
		flexDirection: "row"
	}, rowOf(g, {}, control(g, group.more, `g${i}:more:${group.more.hit}`))) : null)));
}

// ../../packages/ui/components/notice/src/model.ts
/** The meaning a state is marked with, on a surface that draws icons. */
const MARKS = {
	success: "state:success",
	warning: "state:warning",
	error: "state:error",
	pending: "state:pending"
};
/** The colour role each status's words take: a pending one is quiet, as the dim words are. */
const TONES = {
	success: "success",
	warning: "warning",
	error: "error",
	pending: "dim",
	dim: "dim",
	text: "text"
};
function view$2(model, surface) {
	const isCells = holds(surface, "cells");
	const status = model.isEmpty ? "dim" : model.status ?? "warning";
	const tone = TONES[status];
	const said = isCells ? model.text : model.words ?? model.text;
	const text = typeof said === "string" ? [{
		text: said,
		role: tone
	}] : said.map((s) => ({
		...s,
		role: s.role ?? tone
	}));
	return {
		mark: !isCells && !model.isEmpty ? MARKS[status] : void 0,
		type: model.isEmpty || tone === "dim" ? "caption" : "body",
		rows: model.isEmpty ? "wrap" : (isCells ? model.isWrapped : !model.isCut) ? "wrap" : "cut",
		text
	};
}

// ../../packages/ui/components/notice/src/gui.tsx
/** The notice and the empty state on the graphical surfaces: the same model, in native controls. */
/**
* The words in their type role. One plain span is a single `Text` carrying its role's colour;
* spans of several styles are nested runs.
*/
function said(g, v, wrap) {
	const { Text } = g.els;
	const [only] = v.text;
	if (v.text.length === 1 && only && !only.bold && !only.italic && !only.underline) return /* @__PURE__ */ h(Text, {
		wrap,
		...typeProps(v.type, {
			isSized: can(g, "textSize"),
			isToned: false
		}),
		...roleProps(only.role)
	}, only.text);
	return spans(g, v.text, {
		type: v.type,
		wrap
	});
}
/**
* One line telling the person what just happened: an icon for the state it is in (success,
* warning, error, pending) and its words in a type role, at the inset. The surface wraps it, or
* with `isCut` cuts it at the edge.
*/
function notice(g, n) {
	const { Box } = g.els;
	const v = view$2({
		...n,
		isEmpty: false
	}, g.surface);
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		paddingX: tokens.gui.across.inset
	}, rowOf(g, {}, /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexWrap: "nowrap",
		alignItems: "center",
		columnGap: tokens.gui.across.sm
	}, v.mark ? meaning(g, v.mark) : null, /* @__PURE__ */ h(Box, { flexShrink: 1 }, said(g, v, v.rows === "cut" ? "truncate-end" : void 0)))));
}
/**
* What a list says when there is nothing in it: a caption-role line at the inset, wrapped by the
* surface. `words` is the fuller sentence a graphical surface says in its place.
*/
function emptyState(g, e) {
	const { Box } = g.els;
	const v = view$2({
		...e,
		isEmpty: true
	}, g.surface);
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		paddingX: tokens.gui.across.inset
	}, said(g, v));
}

// ../../packages/ui/components/prose/src/model.ts
/**
* Prose's view model: whether a passage is drawn whole, folded to its first line or opened. Pure
* and plain: the graphical drawing reads it, and so does the snapshot that holds it across
* surfaces. No host imports.
*/
/** A passage of one short line is never folded: there is nothing to give way. */
const isLong = (text) => text.includes("\n") || cellWidth(text) > tokens.gui.excerptCells;
function view$1(model, surface) {
	const shape = !(!holds(surface, "cells") && model.excerpt !== void 0 && isLong(model.text)) ? "whole" : model.excerpt?.isOpen ? "opened" : "folded";
	return {
		shape,
		isDim: !!model.isDim,
		first: shape === "folded" ? model.text.replace(/\s*\n\s*/g, " ") : void 0
	};
}

// ../../packages/ui/components/prose/src/gui.tsx
/** Prose on the graphical surfaces: the host's own `Markdown`, as it draws a reply. */
/**
* A text of several blocks, at the inset every block of a pane has. The host sets it and wraps
* it; the surface scrolls, so there is no window. An `excerpt` folds a long passage to its first
* line with a `More` Button.
*/
function prose(g, p) {
	const { Box, Button, Markdown, Text } = g.els;
	const { across } = tokens.gui;
	const v = view$1(p, g.surface);
	const words = /* @__PURE__ */ h(Markdown, {
		text: p.text,
		dimColor: v.isDim || void 0
	});
	if (v.shape === "whole" || !p.excerpt) return /* @__PURE__ */ h(Box, { paddingX: across.inset }, words);
	const { hit } = p.excerpt;
	const toggle = /* @__PURE__ */ h(Button, {
		key: hit,
		dimColor: true,
		label: v.shape === "opened" ? "Less" : "More",
		onPress: () => g.press?.(hit)
	});
	if (v.shape === "folded") return /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		flexWrap: "nowrap",
		alignItems: "center",
		columnGap: across.md,
		paddingX: across.inset
	}, /* @__PURE__ */ h(Box, {
		flexGrow: 1,
		flexShrink: 1,
		width: 0
	}, /* @__PURE__ */ h(Text, {
		dimColor: true,
		wrap: "truncate-end"
	}, spans(g, inline(v.first ?? "")))), /* @__PURE__ */ h(Box, { flexShrink: 0 }, toggle));
	return panel(g, {}, words, /* @__PURE__ */ h(Box, {
		flexDirection: "row",
		justifyContent: "flex-end"
	}, toggle));
}

// src/claude/gui.tsx
/**
* /notes on Desktop and VS Code, drawn with the kit's `gui.tsx` functions: the toolbar from
* `frame`, the notes from `list` (a row's button reads it, or opens an HTML note), the reader's
* text from `prose`, and what went wrong from `notice`. The host frames and scrolls the pane, so
* there are no rows to count here; every control is a `hit` that `g.press` hands to the mod.
*/
/** The control that shows the rest of a long group. */
const MORE = "more";
/**
* The most of a note's text one tree draws: the host draws the first 100,000 characters of a
* tree, so a longer note is cut here and says so.
*/
const MAX_SHOWN = 9e4;
/** The notes under their folders, a button on each: Read, or Open for an HTML note. */
function notesList(g, v) {
	const groups = v.groups.filter((group) => group.notes.length > 0).map((group) => ({
		label: group.label,
		rows: group.notes.map((n) => ({
			text: n.name,
			literal: true,
			mark: "none",
			aside: age(v.now - n.at),
			hit: rowHit(n.id),
			action: n.kind === "html" ? "Open" : "Read"
		}))
	}));
	return list(g, {
		groups,
		lines: 1,
		more: {
			isAll: v.isAll,
			hit: MORE
		}
	});
}
function listPane(g, v) {
	const count = notesOf(v.groups).length;
	const others = artefactsText(v.groups);
	const empty = emptyText(v.place);
	return blocks(g, frameTop(g, {
		title: TITLE,
		hostTitle: TITLE,
		caption: count ? [span(countLabel(count), { role: "dim" })] : void 0
	}), v.notice ? notice(g, {
		text: v.notice,
		status: "warning"
	}) : null, v.said ? notice(g, {
		text: v.said,
		status: "warning"
	}) : null, count ? notesList(g, v) : empty ? emptyState(g, { text: empty }) : null, others ? notice(g, {
		text: others,
		status: "dim"
	}) : null);
}
/** One note read whole: Back and Open in the toolbar, its folder and age, its path, its text. */
function readerPane(g, v, reader) {
	const note = notesOf(v.groups).find((n) => n.id === reader.id);
	if (!note) return listPane(g, v);
	const group = v.groups.find((x) => x.notes.includes(note));
	const body = reader.body;
	const isRefused = body !== void 0 && "problem" in body;
	const text = body && "text" in body ? body.text : void 0;
	const isCut = text !== void 0 && text.length > MAX_SHOWN;
	return blocks(g, frameTop(g, {
		title: TITLE,
		hostTitle: TITLE,
		actions: [{
			hotkey: "",
			label: "Back",
			hit: BUTTONS.back
		}, {
			hotkey: "",
			label: "Open",
			hit: BUTTONS.open,
			isLit: isRefused
		}]
	}), v.said ? notice(g, {
		text: v.said,
		status: "warning"
	}) : null, column(g, {
		key: "head",
		gap: "xs",
		isInset: true
	}, typed(g, "caption", [group?.label, age(v.now - note.at)].filter(Boolean).join(" · "), { tabular: true }), typed(g, "heading", pathOf(v.groups, note))), body === void 0 ? emptyState(g, { text: "Reading the note" }) : "problem" in body ? notice(g, {
		text: body.problem,
		status: "warning"
	}) : (text ?? "").trim() ? prose(g, { text: isCut ? (text ?? "").slice(0, MAX_SHOWN) : text ?? "" }) : emptyState(g, { text: "This note is empty." }), isCut ? notice(g, {
		text: "The rest of this note is not shown here: Open shows it whole.",
		status: "dim"
	}) : null);
}
/** The pane: the reader while a note is read, else the list or why it has none. */
function notesPane(g, v) {
	return v.reader ? readerPane(g, v, v.reader) : listPane(g, v);
}
/** The band: what was written, Read for the newest, and Dismiss. */
function notesBand(g, band) {
	return statusBand(g, {
		text: band.text,
		hint: "read",
		hit: BAND.read,
		status: "success",
		actions: [{
			hit: BAND.dismiss,
			label: "Dismiss"
		}]
	});
}

// src/claude.tsx
/**
* The Claude Code half of notes: the link from each checkout to its repository's store, the line
* that tells the agent where its files go, /notes, and the band above the prompt for notes a turn
* wrote. What the link, the walk and a hand-off do is `@agents/notes/gather.ts`, the steps pi's
* half runs too, over a host made of the engine's calls.
*
* In the terminal the pane is the screen pi draws too (`lib/screen.ts`), painted by the kit with
* its own focus: the notes under their folders and the reader. Desktop and VS Code draw the same
* list and reader with the kit's graphical components (`claude/gui.tsx`).
*/
const PANE = "notes";
/** The name of the block that tells the agent where its files go. */
const CONTEXT_BLOCK = "agentsStore";
const shelf = atom({
	plugin: "notes",
	key: "shelf"
}, {
	groups: [],
	place: "none",
	notice: null
}, { shape: "shelf-1" });
const view = atom({
	plugin: "notes",
	key: "view"
}, {
	focus: null,
	top: 0,
	reader: null,
	said: null
}, { shape: "view-1" });
const band = atom({
	plugin: "notes",
	key: "band"
}, null, { shape: "band-2" });
/** The band in short, as the footer plugin draws it (`@agents/status/notice.ts`). */
const footer = atom({
	plugin: "notes",
	key: "footer"
}, null);
const bandFocus = atom({
	plugin: "notes",
	key: "bandFocus"
}, null);
const showAll = atom({
	plugin: "notes",
	key: "showAll"
}, false);
const keys = atom({
	plugin: "notes",
	key: "keys"
}, false, { shape: "keys-1" });
/**
* This session's news: when the person last looked and the turns it worked in (`lib/session.ts`).
* The store is shared by every worktree, so only a note written during one of these turns is news.
*/
let session = startSession(0);
/** The link of each folder a session ran in: made once, a failed or busy one left alone for a while. */
const links = createLinks();
/** `<root>\0<state>` for each notice told: once a session for each. */
const told = /* @__PURE__ */ new Set();
/**
* Whether the last `prompt.context` answer held the store's line; nothing before the first. That
* answer stands for the conversation, so a change of it is asked for again.
*/
let contextSent;
/** Tells the person what a link that is not simply there means, once a session for each. */
function tell($, cwd, ensured) {
	const text = noticeText(ensured);
	const key = `${ensured.root ?? cwd}\0${ensured.state}`;
	if (!text || told.has(key)) return;
	try {
		$.ui.toast(`notes: ${text}`);
		told.add(key);
	} catch {}
}
/**
* Links the checkout `cwd` is in to its store, once for each folder. A link that failed or was
* busy is not asked about again for a while (`createLinks`); `fresh`, the person opening /notes,
* asks at once. Never throws.
*/
function linkFolder($, cwd, fresh = false) {
	return links.get(cwd, {
		fresh,
		clock: () => $.clock.now(),
		ensure: async (folder) => {
			const stores = storeRoot({
				XDG_DATA_HOME: await $.env.get("XDG_DATA_HOME"),
				HOME: await $.env.get("HOME")
			});
			const ensured = await ensureAt(engineHost($), folder, stores);
			tell($, folder, ensured);
			return ensured;
		}
	});
}
/**
* The link of the folder the session runs in now. The line for the agent is answered once a
* conversation, so when the folder gains or loses the shared store since it was answered, the
* engine is asked for it again.
*/
async function linkHere($, fresh = false) {
	const ensured = await linkFolder($, await $.session.cwd(), fresh);
	if (contextSent !== void 0 && contextSent !== isShared(ensured)) {
		contextSent = void 0;
		try {
			$.ui.invalidate("prompt.context");
		} catch {}
	}
	return ensured;
}
/** Claude Code's memory of the project: the setting, else the folder named after the main checkout. */
async function memoryDir($, ensured) {
	return memoryDirOf({
		setting: await $.settings.read({ key: "autoMemoryDirectory" }).catch(() => void 0),
		configDir: await $.env.get("CLAUDE_CONFIG_DIR"),
		home: await $.env.get("HOME"),
		main: ensured.main
	});
}
/**
* The store's groups and the session's memory, walked now, into `shelf`; a reader on a note that
* is no longer there is dropped.
* @param ensured The link, when the hook has asked for it already: no second ask in one event.
*/
async function loadShelf($, ensured) {
	const linkedNow = ensured ?? await linkHere($);
	const groups = await loadGroups(engineHost($), linkedNow, await memoryDir($, linkedNow));
	const next = {
		groups,
		place: placeOf(linkedNow),
		notice: linkNotice(linkedNow) ?? null
	};
	await update($, shelf, () => next);
	const reading = (await read($, view)).reader;
	if (reading && !isReaderLive(groups, reading)) {
		await update($, view, (v) => ({
			...v,
			reader: null
		}));
		await reseat($, false);
	}
	return next;
}
/** Shows the band for this session's notes written since the person last looked, or takes it down. */
async function showBand($, groups) {
	const next = news(session, groups) ?? null;
	const now = await read($, band);
	if (next?.text === now?.text && next?.newest === now?.newest) return;
	await update($, band, () => next);
	const text = next && (next.count === 1 ? "1 new note" : `${next.count} new notes`);
	await update($, footer, () => text ? {
		text,
		role: "success"
	} : null);
}
/** The person has looked: notes written so far are no news. */
async function looked($) {
	session = markLooked(session, await $.clock.now());
	await update($, band, () => null);
	await update($, footer, () => null);
	await update($, bandFocus, () => null);
}
/** The width a pane is asked to open at, docked or inline; the surface caps it. */
const WANTED_COLUMNS = 80;
/**
* The pane as `$.ui.open` asks for it, the first time and when it takes the keyboard back.
* @param isFull Whether it asks for the whole window: the reader's, in the fullscreen layout.
*/
const openArgs = (isFull = false) => paneOptions({
	id: PANE,
	title: TITLE,
	focus: true,
	closeOnEscape: true,
	rows: 40,
	columns: WANTED_COLUMNS,
	...isFull ? { placement: "full" } : {}
});
/** The pane's keyboard, as the kit's helpers ask for it: whether it holds the keys is `keys`. */
function paneKeys($) {
	return {
		id: PANE,
		isHeld: () => read($, keys),
		hold: (held) => update($, keys, () => held)
	};
}
/**
* The event as a person's: the kit's scroll step singles that origin out, and this mod's hook
* has always taken the others the same way.
*/
const asPerson = (e) => ({
	...e,
	origin: { kind: "person" }
});
/**
* Opens /notes: the list, or with `id` the reader on that note. The list's pane is asked for
* first and the shelf read while it opens: a key's hook has 50 ms to ask, and past that the
* engine lets the key go on and opens the pane as unasked, which below 144 columns is not drawn.
* A note's pane waits for the shelf, which says whether the note is there to seat full.
*/
async function openPane($, id) {
	let opening;
	if (id === void 0) {
		isAskedFull = false;
		isSeatedFull = false;
		opening = $.ui.open(openArgs());
		opening.catch(() => void 0);
		await update($, view, (v) => ({
			...v,
			top: 0,
			reader: null,
			said: null
		}));
		await update($, keys, () => false);
		await update($, showAll, () => false);
	}
	await looked($);
	const { groups } = await loadShelf($, await linkHere($, true));
	const first = notesOf(groups)[0]?.id ?? null;
	const wanted = id ? notesOf(groups).find((n) => n.id === id) : void 0;
	await update($, view, () => ({
		focus: wanted?.id ?? first,
		top: 0,
		reader: wanted ? {
			id: wanted.id,
			offset: 0
		} : null,
		said: null
	}));
	if (!opening) {
		await update($, keys, () => false);
		await update($, showAll, () => false);
		isAskedFull = !!wanted && canSeatFull();
		isSeatedFull = false;
		opening = $.ui.open(openArgs(isAskedFull));
	}
	const opened = await opening;
	if (!opened.isPlaced) {
		$.ui.toast(`The notes pane can't show yet: ${opened.reason}`);
		return;
	}
	await paneOpened($, paneKeys($));
	if (wanted) await act($, {
		do: "loaded",
		id: wanted.id,
		body: await readBody(engineHost($), wanted)
	});
}
/** Where the pane was last drawn, unknown before the first drawing: graphical surfaces keep their own pane and close. */
let paneSurface;
/** Whether the terminal draws its fullscreen layout, as the last drawing or command said. */
let isFullscreen = false;
/** Whether the pane last asked for the whole window, which the reader has in that layout. */
let isAskedFull = false;
/** Whether the engine seated the pane full, as its last drawing said (`props.placement`). */
let isSeatedFull = false;
/** Whether the reader may ask for the whole window: only a surface known to be the terminal's fullscreen layout. */
const canSeatFull = () => isFullscreen && paneSurface === "terminal";
/** The screen's size as last drawn, for a key or a wheel that comes between two draws. */
let drawnAt = {
	width: 80,
	height: 24,
	now: 0
};
let drawnScreen = {
	lines: [],
	zones: {}
};
/** The elements the pane's and the band's rings were drawn with last, for their keys. */
let paneEls;
let bandEls;
/**
* Whether the band holds the keyboard: the engine's ring landed on one of its controls, and
* neither Escape, typing nor a landing on another plugin's control has taken the keys away
* since. The engine's ring then rests on the band's seat, which draws nothing, and a key there
* names this plugin. One read before the ring is seated names none, and another mod's
* band hears it too: only the row the ring last landed on takes it.
*/
let hasBandKeys = false;
/** The pane's Enter is being handed to the engine, whose ring is moved for it first. */
let isGivingEnter = false;
/** A hand-off is under way: a second press while it starts is dropped. */
let isHanding = false;
/** The screen's state from the atoms that hold it. */
async function screenState($) {
	const s = await read($, shelf);
	const v = await read($, view);
	return {
		groups: s.groups,
		place: s.place,
		notice: s.notice ?? void 0,
		focus: v.focus ?? void 0,
		top: v.top,
		reader: v.reader ?? void 0,
		said: v.said ?? void 0
	};
}
async function closeScreen($) {
	await update($, keys, () => false);
	await $.ui.close({ id: PANE });
}
/** What the reducer asks for besides a redraw: closing, reading a note, handing one off. */
async function carryOut($, effect) {
	if (effect.do === "close") return closeScreen($);
	const host = engineHost($);
	if (effect.do === "read") return act($, {
		do: "loaded",
		id: effect.note.id,
		body: await readBody(host, effect.note)
	});
	if (isHanding) return;
	isHanding = true;
	try {
		const handed = await handNote(host, effect.note, effect.way);
		if ("problem" in handed) await act($, {
			do: "say",
			text: handed.problem
		});
		else $.ui.toast(`Opened ${effect.note.name} in ${handed.app}`);
	} finally {
		isHanding = false;
	}
}
/**
* Seats the pane for what it shows: in the terminal's fullscreen layout a note read fills the
* window, and the list is docked again. Asked only when that changes.
*/
async function reseat($, isReading) {
	const isFull = isReading && canSeatFull();
	if (isFull === isAskedFull) return;
	isAskedFull = isFull;
	await $.ui.open(openArgs(isFull)).catch(() => void 0);
}
/** Whether the last drawing handed the reader's text to the engine's scrolling box. */
let isScrollDrawn = false;
/** Records the seat the engine drew (`props.placement`) and, for a full one, rests the ring where the kit's keys are read: the engine does not move it there by itself. */
function seatFull($, placement) {
	const isFull = placement === "full";
	const isNew = isFull && !isSeatedFull;
	isSeatedFull = isFull;
	if (isNew) $.clock.after(20, () => void $.ui.focus({
		requestId: PANE,
		key: SEAT.rest
	}).catch(() => void 0));
}
/** A key or a click on the screen: the reducer's next state into the atoms, then its effect. */
async function act($, intent) {
	if (!intent) return;
	const before = await screenState($);
	const { state, effect } = reduce(before, intent, {
		...drawnAt,
		now: await $.clock.now()
	});
	await update($, view, () => ({
		focus: state.focus ?? null,
		top: state.top,
		reader: state.reader ?? null,
		said: state.said ?? null
	}));
	await reseat($, isReaderLive(before.groups, state.reader));
	if (effect) await carryOut($, effect);
}
/** A hotkey of the screen's, read against the state as it is when it lands. */
async function press($, key) {
	await act($, keyIntent(key, await screenState($), drawnAt));
}
/** The keys the screen binds besides Enter and the arrows: one lowercase letter each. */
const SCREEN_KEYS = [
	"j",
	"k",
	"o"
];
/**
* Rows under the screen: the keyboard hint's. The ring, which draws nothing, is first in the
* pane, where it takes no row of its own.
*/
const ROWS_UNDER = 1;
/** The band's controls, in the order the keyboard steps through them. */
const BAND_ORDER = [BAND.read, BAND.dismiss];
/** A step of the band's focus through its controls, round at either end. */
async function stepBand($, by) {
	const held = await read($, bandFocus);
	const at = BAND_ORDER.indexOf(held ?? "");
	const target = BAND_ORDER[((at < 0 ? by > 0 ? -1 : 0 : at) + by + BAND_ORDER.length) % BAND_ORDER.length];
	if (target !== held) await update($, bandFocus, () => target ?? null);
}
/** A press on the band: its way in reads the newest note, Dismiss takes it down. */
async function pressBand($, hit) {
	const shown = await read($, band);
	if (!shown) return;
	if (hit === BAND.dismiss) return looked($);
	if (hit !== BAND.read) return;
	const note = notesOf((await read($, shelf)).groups).find((n) => n.id === shown.newest);
	if (note?.kind === "html") {
		await looked($);
		return carryOut($, {
			do: "hand",
			note,
			way: "browser"
		});
	}
	return openPane($, shown.newest);
}
const register = (on) => {
	on("session.start", async ($, e, next) => {
		const started = await next(e);
		session = startSession(await $.clock.now());
		contextSent = void 0;
		await $.command.register({
			name: "notes",
			description: "List and read the notes in this repository's store"
		}).catch((error) => $.ui.log(`notes: /notes not registered: ${String(error)}`, { to: "debug" }));
		await linkHere($).catch(() => void 0);
		return started;
	});
	on("vcs.isolate", async ($, e, next) => {
		const made = await next(e);
		if ("path" in made && made.path) await linkFolder($, made.path).catch(() => void 0);
		return made;
	});
	on("agent.spawn", async ($, e, next) => {
		const started = await next(e);
		if (e.cwd) await linkFolder($, e.cwd.startsWith("/") ? e.cwd : `${await $.session.cwd()}/${e.cwd}`).catch(() => void 0);
		return started;
	});
	on("prompt.submit", async ($, e, next) => {
		session = beginTurn(session, await $.clock.now());
		await linkHere($).catch(() => void 0);
		return next(e);
	});
	on("prompt.context", async ($, e, next) => {
		const context = await next(e);
		const ensured = await $.session.cwd().then((cwd) => linkFolder($, cwd)).catch(() => void 0);
		const isTold = ensured !== void 0 && isShared(ensured);
		contextSent = isTold;
		if (!isTold) return context;
		return {
			...context,
			blocks: [...context.blocks, {
				name: CONTEXT_BLOCK,
				text: CONTEXT
			}]
		};
	});
	on("turn.complete", async ($, e, next) => {
		const done = await next(e);
		const ensured = await linkHere($).catch(() => void 0);
		if (e.agentId !== void 0) return done;
		session = endTurn(session, await $.clock.now());
		const loaded = await loadShelf($, ensured).catch(() => void 0);
		if (loaded) await showBand($, loaded.groups);
		return done;
	});
	on("command.run", { command: "notes" }, async ($, e) => {
		isFullscreen = e.presentation.isFullscreen;
		await openPane($);
		return { text: "Opened the notes pane." };
	}).catch((_$, _e, next) => ({ text: `notes: ${String(next.error)}` }));
	on("ui.key", { key: chordKey("notes") }, async ($) => {
		await openPane($);
		return {};
	}).catch((_$, e, next) => next(e));
	on("ui.close", { id: PANE }, async ($, e, next) => {
		const isReading = isReaderLive((await read($, shelf)).groups, (await read($, view)).reader);
		if (e.origin.kind !== "unload" && paneSurface === "terminal" && isReading) {
			await act($, { do: "escape" });
			reclaimAfterRefusal($, paneKeys($), () => openArgs());
			return { value: void 0 };
		}
		await update($, keys, () => false);
		return next(e);
	});
	on("ui.focus", { requestId: PANE }, async ($, e, next) => {
		if (paneSurface !== "terminal") return next(e);
		if (isGivingEnter && e.origin.kind === "plugin" || isSeatRest(e.element)) {
			await holdKeys(paneKeys($), true);
			return next(e);
		}
		await paneFocus(paneKeys($), e, (by) => act($, {
			do: "move",
			by
		}), (hit) => isScreenHit(hit) && act($, {
			do: "focus",
			hit
		}));
		return {};
	}).catch((_$, e, next) => next(e));
	on("ui.key", {
		component: "Pane",
		requestId: PANE
	}, async ($, e, next) => {
		if (paneSurface !== "terminal") return next(e);
		if (isFullscreen && e.key === "return" && !e.shift && !e.ctrl && !e.meta) {
			const s = await screenState($);
			const row = s.reader ? void 0 : s.focus;
			const opens = isReaderLive(s.groups, reduce(s, { do: "main" }, drawnAt).state.reader);
			if (row !== void 0 && opens) {
				isGivingEnter = true;
				const moved = await $.ui.focus({
					requestId: PANE,
					key: rowHit(row)
				}).catch((error) => ({ deny: String(error) }));
				isGivingEnter = false;
				if (moved.deny === void 0) return next(e);
			}
		}
		const passed = paneKey(paneKeys($), e, paneEls, (by) => act($, {
			do: "move",
			by
		}), !!drawnScreen.parts);
		return passed ? next(passed) : {};
	}).catch((_$, e, next) => next(e));
	on("ui.focus", {
		component: "AbovePrompt",
		plugin: "*"
	}, async ($, e, next) => {
		if (e.plugin !== void 0 && e.plugin !== "notes") {
			hasBandKeys = false;
			if (await read($, bandFocus)) await update($, bandFocus, () => null);
			return next(e);
		}
		const hit = e.element?.replace(/#\d+$/, "");
		if (!hit) return next(e);
		if (hasBandKeys && ringLanding(hit, true, (by) => stepBand($, by))) return {};
		const isControl = BAND_ORDER.includes(hit);
		if (!isControl && !isSeatRest(hit) && hit !== SEAT.down) return next(e);
		hasBandKeys = true;
		if (await read($, bandFocus) === null) await update($, bandFocus, () => isControl ? hit : BAND.read);
		return next(seated(e));
	}).catch((_$, e, next) => next(e));
	on("ui.key", { component: "AbovePrompt" }, async ($, e, next) => {
		const isMine = hasBandKeys && (e.plugin ?? "notes") === "notes";
		if (isMine && e.key === "escape") hasBandKeys = false;
		if (!isMine) return next(e);
		return ringKey(e, bandEls, (by) => stepBand($, by)) ? {} : next(e);
	}).catch((_$, e, next) => next(e));
	on("ui.scroll", { requestId: PANE }, async ($, e, next) => {
		if (paneSurface !== "terminal") return next(e);
		if ((await read($, view)).reader !== null && drawnScreen.parts) return next(e);
		const isReading = (await read($, view)).reader !== null;
		const zone = e.pointer ? zoneAt(drawnScreen.zones, e.pointer.row) : isReading ? "reader" : "list";
		const by = paneScrollBy(asPerson(e), 3) ?? 0;
		if (zone) await act($, {
			do: "scroll",
			zone,
			by
		});
		return {};
	}).catch((_$, e, next) => next(e));
	on("prompt.edit", async ($, e, next) => {
		hasBandKeys = false;
		await holdKeys(paneKeys($), false);
		if (await read($, bandFocus)) await update($, bandFocus, () => null);
		return next(e);
	});
	on("prompt.change", async ($, e, next) => {
		if (e.origin.kind !== "plugin") {
			hasBandKeys = false;
			await holdKeys(paneKeys($), false);
			if (await read($, bandFocus)) await update($, bandFocus, () => null);
		}
		return next(e);
	});
	on("ui.press", {
		plugin: FOOTER_PLUGIN,
		element: noticeHit("notes")
	}, async ($, e) => {
		await pressBand($, BAND.read);
		return { element: e.element };
	});
	on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
		if (e.props.hasSurvey) return next(e);
		const below = await next(e);
		const shown = await read($, band);
		const isFullNow = e.surface === "terminal" ? e.viewport?.isFullscreen : void 0;
		if (isFullNow !== void 0) isFullscreen = isFullNow;
		if (!shown || !await read($, footer) || await isPaneUp($, PANE)) return below;
		const els = $.ui.resolve(e);
		bandEls = els;
		const pressed = (hit) => pressBand($, hit);
		return forSurface(e, {
			tui: async () => {
				const focus = await read($, bandFocus);
				const width = e.props.bodyColumns;
				return stack(els, below, ring(els, async () => pressed(await read($, bandFocus) ?? BAND.read), [], { isBand: true }), paintLines(els, [bandLine({
					text: shown.text,
					hint: "read",
					width,
					hover: focus ?? void 0
				})], {
					press: pressed,
					width
				}));
			},
			gui: async () => stack(els, below, notesBand(guiOf(els, e, pressed), shown))
		});
	});
	on("ui.render", {
		component: "Pane",
		requestId: PANE
	}, async ($, e) => {
		paneSurface = e.surface;
		const isFullNow = e.surface === "terminal" ? e.viewport?.isFullscreen : void 0;
		if (isFullNow !== void 0) isFullscreen = isFullNow;
		seatFull($, e.props.placement);
		const els = $.ui.resolve(e);
		const now = await $.clock.now();
		return forSurface(e, {
			tui: async () => {
				const pad = e.props.placement === "inline" ? 0 : 1;
				const width = Math.max(20, e.props.bodyColumns - pad);
				drawnAt = {
					width,
					height: Math.max(4, e.props.scroll.bodyRows - ROWS_UNDER),
					now,
					isFull: e.props.placement === "full",
					isScrolling: can(ctxOf("claude-terminal"), "scrollBody"),
					isCards: true
				};
				drawnScreen = drawScreen(await screenState($), drawnAt);
				paneEls = els;
				const isScroll = drawnScreen.parts !== void 0;
				if (e.props.placement === "full" && (isScroll || isScrollDrawn)) $.clock.after(20, () => void $.ui.focus({
					requestId: PANE,
					key: SEAT.rest
				}).catch(() => void 0));
				isScrollDrawn = isScroll;
				const held = await read($, keys);
				const isIdle = (key) => isScroll && (key === "j" || key === "k");
				const opts = {
					press: (hit) => act($, {
						do: "press",
						hit
					}),
					width,
					indent: pad
				};
				return stack(els, ring(els, () => act($, { do: "main" }), SCREEN_KEYS.map((key) => ({
					key,
					press: () => isIdle(key) ? void 0 : press($, key)
				})), { isFull: e.props.placement === "full" }), drawnScreen.parts ? scrollPane(els, drawnScreen.parts, opts) : paintLines(els, drawnScreen.lines, opts), keysHint(els, held, false, pad + captionFrameLayout.x) ?? paintLines(els, [blank()], { indent: pad }));
			},
			gui: async () => {
				const s = await screenState($);
				const g = guiOf(els, e, async (hit) => {
					if (hit === "more") await update($, showAll, () => true);
					else await act($, {
						do: "press",
						hit
					});
				});
				return notesPane(g, {
					groups: s.groups,
					place: s.place,
					notice: s.notice,
					reader: s.reader,
					said: s.said,
					isAll: await read($, showAll),
					now
				});
			}
		});
	});
};

export { register };