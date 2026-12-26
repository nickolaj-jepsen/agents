import { n as opener } from "./apps-BiOfB3jX.js";

// ../../packages/runtime/host/src/contract.ts
/** The platform `uname -s` names; nothing for an answer that is no name. */
function platformOfUname(ran) {
	if (ran?.exitCode !== 0) return void 0;
	const name = ran.stdout.trim();
	if (name === "Darwin") return "mac";
	if (/^(?:MINGW|MSYS|CYGWIN)/i.test(name)) return "windows";
	return name ? "linux" : void 0;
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

// ../../packages/ui/core/src/tokens.ts
/** The style's numbers and glyphs, shared by every client; one edit here restyles them all. No host imports. */
const tokens = {
	/** Width classes: caps in columns, never targets. `wide` is the room less `wideMargin`. */
	width: {
		reading: 96,
		split: 124,
		dialog: 72,
		wideMargin: 2
	},
	/** Prose is wrapped at this measure even in a wider room. */
	prose: 80,
	/** What a Claude Code pane is opened with: `"transparent"` is no fill under the body. */
	pane: { backgroundColor: "transparent" },
	/** Cells between the keys of a button row, and between a band's divider and what stands in it. */
	keyGap: 3,
	/** Cells between two things on a row: a label and its text, two buttons, two columns. */
	gutter: 2,
	/** From this many columns a list with detail is two panes; below it stacks. */
	splitFrom: 110,
	/** The list pane's share of a split's content width. */
	splitRatio: .55,
	glyph: {
		pointer: "❯",
		single: {
			off: "○",
			on: "●"
		},
		multi: {
			off: "□",
			on: "■"
		},
		/** The mark of an answer the person writes themselves, while it is empty. */
		ellipsis: "…",
		more: {
			up: "↑",
			down: "↓"
		},
		rule: "─",
		done: "✓",
		times: "×",
		/** The mark of a state that needs a look, beside `done` and `times`. */
		status: { warning: "⚠" },
		enter: "↵",
		bullet: "•",
		/** The rail down the left of a card in a transcript. */
		rail: "│",
		/** The mark of a row set aside: it stays in the list, left out of what is carried out. */
		dropped: "–"
	},
	/**
	* The type roles of a graphical surface: what a line of text is, never a size. A drawing picks
	* a role (`typed`, `typeProps`) and the host's scale supplies the size, so the hierarchy
	* is one edit here. The terminal has one size: `terminalStyle` keeps its look, bold for a
	* semibold or bold weight and dim for a role that is dim, as the drawings always had it.
	* - `title`: a screen's own name, where the host draws none.
	* - `heading`: one record's title, or a group's.
	* - `section`: a small semibold heading over a part of a record (`Evidence`).
	* - `body`: the words of a screen.
	* - `caption`: meta: a count, an age, a hint.
	* Digits that line up or change (a count, a time) ask for `tabular` where they are drawn.
	*/
	type: {
		title: {
			size: "title",
			weight: "semibold"
		},
		heading: {
			size: "heading",
			weight: "semibold"
		},
		section: {
			size: "footnote",
			weight: "semibold"
		},
		body: {
			size: "body",
			weight: "regular"
		},
		caption: {
			size: "caption",
			weight: "regular",
			role: "dim"
		}
	},
	/** The graphical surfaces' numbers: none of them is a cell. */
	gui: {
		/** A long list shows this many rows, then an `N more` row. */
		maxItems: 12,
		/**
		* The widest a Button's label may be, in cells: a Button never wraps and runs off a 420-pixel
		* pane. A longer field value is set as text, and a longer step's name is left out.
		*/
		maxLabel: 34,
		/**
		* Icon colours. The host's theme cannot be read from a mod and an image cannot follow it, so
		* the neutral is one mid-grey that reads on light and dark; colour marks a state only.
		*/
		tone: {
			neutral: "#7f838c",
			/** The accent: what is chosen. */
			accent: "#d97757",
			error: "#e5534b",
			warning: "#d4962a",
			success: "#3fa65b"
		},
		/** An icon's side, in CSS pixels. */
		icon: 16,
		/**
		* The column, in cells, that leads each row of a choice drawn as rows: its key's Button (`A`)
		* or an icon, centred, so every row's text starts at one edge.
		*/
		lead: 4.6,
		/**
		* A passage longer than this, in cells, or of more than one line, is cut to one line with a
		* `More` beside it (`excerpt`): about what one line of a 420-pixel band holds beside the button.
		*/
		excerptCells: 40,
		/**
		* The vertical rhythm, in lines of body text. A step name is a whole line or none on VS Code,
		* too coarse for a short pane, so the kit spaces with these numbers. `xs` sits between the
		* lines of one part (a label and its text), `sm` between the parts of one item (claim, meta,
		* evidence, keys), `md` between items that stand alone (groups, the pane's regions).
		*/
		space: {
			xs: .2,
			sm: .5,
			md: .9
		},
		/**
		* Horizontal room, in cells: `xs` between the buttons of a row, `sm` after an icon, `md`
		* between a line's text and its control, and `inset` on each side of a row, which is where
		* an opened row's fill reaches.
		*/
		across: {
			xs: .6,
			sm: .8,
			md: 1.2,
			inset: 1
		},
		/**
		* The fill of an opened row: the theme's own second background, a well the row's body sits
		* in, which a quiet button's outline still reads on.
		*/
		fill: "userMessageBackground",
		/** Behind a code span in a Text, which has no code face: the theme's code background. */
		chip: "bashMessageBackgroundColor",
		/**
		* One row of a list or a form: its line with `pad` lines of space above and below, whether or
		* not it holds a Button, so a column of them keeps one beat. A Box may carry no height
		* (`expectNative` says so), so the beat is padding. `gap` is the space between two rows
		* (`rows` and `rowOf` in `paint/gui.tsx`).
		*/
		row: {
			pad: .25,
			gap: .15
		},
		/**
		* A panel, what opens in place: the fill, set in by `x` cells and `y` lines of its own, so
		* the words stay a step inside the fill and a control beside them stays on it.
		*/
		panel: {
			x: 1,
			y: .5
		},
		/** A thin rule's colour: one grey at low alpha, which reads on a light theme and a dark one. */
		rule: "#8b8f9866",
		/**
		* The least a form's label column takes, in cells, so its controls start at one edge: a
		* label longer than this pushes only its own control.
		*/
		labelColumn: 7
	}
};

// ../../packages/ui/core/src/icons.ts
const g = tokens.glyph;
/**
* Every meaning the kit draws. Seeded from what `main`'s designs marked: a tracker's status and
* priority, a doc suggestion's kind and what it is set to, and the states a notice has.
*/
const meanings = {
	"state:success": {
		shape: "success",
		tone: "success",
		glyph: g.done,
		role: "success",
		alt: "Done"
	},
	"state:error": {
		shape: "error",
		tone: "error",
		glyph: g.times,
		role: "error",
		alt: "Failed"
	},
	"state:warning": {
		shape: "warning",
		tone: "warning",
		glyph: g.status.warning,
		role: "warning",
		alt: "Needs a look"
	},
	"state:pending": {
		shape: "pending",
		tone: "neutral",
		glyph: g.single.off,
		role: "dim",
		alt: "Pending"
	},
	"state:question": {
		shape: "question",
		tone: "neutral",
		glyph: "?",
		role: "dim",
		alt: "Waiting for an answer"
	},
	"kind:wrong": {
		shape: "wrong",
		tone: "error",
		glyph: "!",
		role: "error",
		alt: "Wrong"
	},
	"kind:stale": {
		shape: "stale",
		tone: "warning",
		glyph: "↻",
		role: "warning",
		alt: "Stale"
	},
	"kind:missing": {
		shape: "missing",
		tone: "neutral",
		glyph: "+",
		role: "text",
		alt: "Missing"
	},
	"decision:open": {
		shape: "open",
		tone: "neutral",
		glyph: g.single.off,
		role: "text",
		alt: "Not decided"
	},
	"decision:apply": {
		shape: "success",
		tone: "success",
		glyph: g.single.on,
		role: "accent",
		alt: "Set to apply"
	},
	"decision:dismiss": {
		shape: "dropped",
		tone: "neutral",
		glyph: g.dropped,
		role: "dim",
		alt: "Set to dismiss"
	},
	"choice:open": {
		shape: "open",
		tone: "neutral",
		glyph: g.single.off,
		role: "text",
		alt: "Not chosen"
	},
	"choice:chosen": {
		shape: "chosen",
		tone: "accent",
		glyph: g.single.on,
		role: "accent",
		alt: "Chosen"
	},
	"priority:none": {
		shape: "priorityNone",
		tone: "neutral",
		glyph: "-",
		role: "dim",
		alt: "No priority"
	},
	"priority:low": {
		shape: "priorityLow",
		tone: "neutral",
		glyph: "!",
		role: "dim",
		alt: "Low priority"
	},
	"priority:medium": {
		shape: "priorityMedium",
		tone: "neutral",
		glyph: "!!",
		role: "dim",
		alt: "Medium priority"
	},
	"priority:high": {
		shape: "priorityHigh",
		tone: "neutral",
		glyph: "!!!",
		role: "text",
		alt: "High priority"
	},
	"priority:urgent": {
		shape: "priorityUrgent",
		tone: "warning",
		glyph: g.status.warning,
		role: "warning",
		alt: "Urgent"
	},
	"field:status": {
		shape: "status",
		tone: "neutral",
		glyph: g.single.off,
		role: "dim",
		alt: "Status"
	},
	"field:project": {
		shape: "project",
		tone: "neutral",
		glyph: g.multi.off,
		role: "dim",
		alt: "Project"
	},
	"field:label": {
		shape: "label",
		tone: "neutral",
		glyph: g.single.on,
		role: "dim",
		alt: "Label"
	},
	"field:draft": {
		shape: "draft",
		tone: "neutral",
		glyph: "✎",
		role: "dim",
		alt: "Draft"
	}
};

// ../../packages/ui/core/src/lines.ts
/** Cells a code point takes: 0 for marks and joiners, 2 for East Asian wide and emoji. */
const cellsOf = (c) => {
	if (c < 32 || c >= 127 && c < 160) return 0;
	if (c < 768) return 1;
	if (c >= 768 && c <= 879 || c >= 8203 && c <= 8207 || c >= 8400 && c <= 8447 || c >= 65024 && c <= 65039 || c === 65279 || c >= 917760 && c <= 917999) return 0;
	return c >= 4352 && c <= 4447 || c === 9001 || c === 9002 || c >= 8986 && c <= 8987 || c >= 9193 && c <= 9196 || c === 9200 || c === 9203 || c >= 9725 && c <= 9726 || c >= 9748 && c <= 9749 || c >= 9800 && c <= 9811 || c === 9855 || c === 9875 || c === 9889 || c >= 9898 && c <= 9899 || c >= 9917 && c <= 9918 || c >= 9924 && c <= 9925 || c === 9934 || c === 9940 || c === 9962 || c >= 9970 && c <= 9971 || c === 9973 || c === 9978 || c === 9981 || c === 9989 || c >= 9994 && c <= 9995 || c === 10024 || c === 10060 || c === 10062 || c >= 10067 && c <= 10069 || c === 10071 || c >= 10133 && c <= 10135 || c === 10160 || c === 10175 || c >= 11035 && c <= 11036 || c === 11088 || c === 11093 || c >= 11904 && c <= 12350 || c >= 12353 && c <= 13311 || c >= 13312 && c <= 19903 || c >= 19968 && c <= 42191 || c >= 43360 && c <= 43391 || c >= 44032 && c <= 55203 || c >= 63744 && c <= 64255 || c >= 65040 && c <= 65049 || c >= 65072 && c <= 65135 || c >= 65280 && c <= 65376 || c >= 65504 && c <= 65510 || c >= 127744 && c <= 128591 || c >= 128640 && c <= 128767 || c >= 129280 && c <= 129535 || c >= 129648 && c <= 129791 || c >= 131072 && c <= 262141 ? 2 : 1;
};
/** Cells `text` takes: wide characters two, marks and joiners none. Never `.length`. */
function cellWidth(text) {
	let n = 0;
	for (const ch of text) n += cellsOf(ch.codePointAt(0) ?? 0);
	return n;
}
/** The longest start of `text` that fits `cells`, and the rest. */
function split(text, cells) {
	let used = 0;
	let at = 0;
	for (const ch of text) {
		const w = cellsOf(ch.codePointAt(0) ?? 0);
		if (used + w > cells) break;
		used += w;
		at += ch.length;
	}
	return [text.slice(0, at), text.slice(at)];
}
/** The glyph a cut text ends in. */
const ELLIPSIS = "…";
/** `text` cut to `width` cells with `…` when it is longer. */
function truncate(text, width) {
	if (cellWidth(text) <= width) return text;
	return split(text, Math.max(0, width - 1))[0] + "…";
}
/** Cells a panel's rail and its gap take: a row of a panel starts this far in. */
const PANEL_INSET = cellWidth(tokens.glyph.rail) + tokens.gutter;

// ../../packages/ui/core/src/surfaces.ts
const fact = (value, note, source) => ({
	value,
	note,
	source
});
const unverified = (hint) => ({
	unverified: true,
	hint
});
const README = "packages/ui/README.md, What still differs between the clients";
const CLAUDE_MD = "49167447:skills/agent-plugin-dev/references/claude.md, Graphical surfaces (extension 2.1.327)";
const TYPES = "claude-code types, Elements (plugins/*/.claude-types/claude-code/index.d.ts, `pnpm drive types <app>`)";
/**
* The table. Surfaces are the rows, capabilities the columns; each column's value type is
* `CapValues`, which the `satisfies` clause checks, and the literals stay for the types below.
*/
const surfaces = {
	pi: {
		drawing: "terminal",
		keyFocus: fact("kit", "the extension owns every key and draws its own pointer", README),
		hover: fact("kit", "pi reports the pointer; the kit bolds the label", README),
		hotkeys: fact(true, "the caller owns the binding; the key is drawn dim after the label", "packages/ui/components/buttons/src/manifest.ts, feature `bind`"),
		window: fact(true, "the kit draws ↑/↓ more and moves `top`", "packages/ui/components/list/src/manifest.ts, feature `window`"),
		framesPane: fact(false, "the kit draws a sheet's edges", "packages/ui/components/sheet/src/manifest.ts, feature `edges`"),
		scrollBody: fact(false, "pi draws cells and has no scrolling box: the kit cuts a window and draws ↑/↓ more", "packages/ui/components/list/src/manifest.ts, feature `window`"),
		inputRows: fact(1, "pi's field is one row and follows the cursor", README + ", Blocks"),
		input: fact(true, "pi's own field, in the row an `input` slot keeps", README + ", Blocks"),
		select: unverified("pi draws cells and the kit has no pi Select widget; settled when a story needs one: probe in `pnpm drive goto <pkg> <scenario> --harness pi`"),
		progress: unverified("pi draws cells and the kit has no pi Progress widget; probe in `pnpm drive goto <pkg> <scenario> --harness pi` when a story needs one"),
		spinner: fact(true, "the painter draws a frame of a braille mark and the extension redraws on a timer while the work runs", "packages/ui/core/src/paint/pi.ts, `spinnerFrame`"),
		svg: fact(false, "pi draws cells; there is no vector element", "pi-tui has no vector component"),
		textSize: fact(false, "the terminal has one size", TYPES + ", TextProps.size"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: unverified("a pi row is cut to its room (`cells`), so a label cannot wrap; not probed with a label longer than the pane"),
		transcriptKeyScroll: unverified("pi has no mod-addressable transcript elements; not probed"),
		images: fact(true, "pi-tui's `Image` draws a PNG in the Kitty and iTerm protocols, in cells; the driver's terminal shows only blank cells, so the stream was checked, not a picture", "plugins/image-preview/src/pi.ts (`new Image(...)`); S1 probe: an overlay of five `Image`s emitted `a=T` per picture, `a=p` after a scroll and `a=d` on close"),
		cells: fact(true, "the kit lays out every line in cells: a row is cut to its room, and there is no toolbar line or element for a host to draw", README)
	},
	"claude-terminal": {
		drawing: "terminal",
		keyFocus: fact("ring", "a ring on nothing plus `ui.key` and `ui.focus` hooks put the kit's pointer on the row", README),
		hover: fact("painter", "the engine inverts a Button under the pointer; the painter swaps the row's colours first", README),
		hotkeys: fact(true, "a Button's `hotkey` presses it while the plugin's site holds the focus", TYPES + ", ButtonProps.hotkey"),
		window: fact(true, "the wheel reaches the mod as `ui.scroll`; the kit moves `top`", "packages/ui/components/list/src/manifest.ts, feature `window`"),
		framesPane: fact(true, "a pane or box has the engine's frame and Close; a mod draws `sheetHead` and the body", README + ", A panel over the screen"),
		scrollBody: fact(true, "a Box with `overflowY=\"scroll\"` in a pane: the engine scrolls it between the head and the foot and draws its own one count row (`↑ 38 more · ↓ 10 more`) under it; probed in 2.1.337, one per tree, no fixed height around it, and no count row when the pane is too short", TYPES + ", BoxProps.overflowY (terminal only)"),
		inputRows: fact("many", "the engine's field wraps, and stands alone on its rows", README + ", Blocks"),
		input: fact(true, "the engine's `Input`", TYPES + ", Elements.terminal"),
		select: fact(true, "the engine's `Select`", TYPES + ", Elements.terminal"),
		progress: fact(true, "the engine's `Progress`", TYPES + ", Elements.terminal"),
		spinner: fact(true, "a `Progress` with no `value` spins in a terminal pane; probed in 2.1.337", TYPES + ", ProgressProps.value"),
		svg: fact(false, "the terminal's table has no `Svg`", TYPES + ", Elements.terminal"),
		textSize: fact(false, "the terminal has one size and ignores `size`", TYPES + ", TextProps.size"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: unverified("a terminal row is cut to its room (`cells`), so a label cannot wrap; not probed with a label longer than the pane"),
		transcriptKeyScroll: unverified("the terminal wheel reaches a mod as `ui.scroll`; scrolling the transcript to an element key was not probed"),
		images: fact(true, "the terminal's table has an `Image`", TYPES + ", Elements.terminal"),
		cells: fact(true, "the kit lays out every line in cells: a row is cut to its room, and there is no toolbar line or element for a host to draw", README)
	},
	vscode: {
		drawing: "gui",
		keyFocus: fact("host", "the host draws a Button's focus itself", "packages/ui/components/band/src/manifest.ts, feature `focus`"),
		hover: fact("host", "the host draws a Button's hover state itself", "packages/ui/components/buttons/src/manifest.ts, feature `hover`"),
		hotkeys: fact(false, "the webview does not act on a Button's `hotkey` (checked live)", "packages/ui/components/buttons/src/manifest.ts, feature `bind`; VS Code extension 2.1.327; re-read in extension 2.1.334 webview/index.js: its one `hotkey` is the Button's style variant (`plain` with none is bare), and no key handler reads it"),
		window: fact(false, "the surface scrolls the pane, so there is no window for the kit to move", "packages/ui/components/list/src/manifest.ts, feature `window`"),
		framesPane: fact(true, "the host frames the pane and owns its Close", "packages/ui/components/sheet/src/manifest.ts, feature `edges`"),
		scrollBody: unverified("the types say `overflowY: 'scroll'` is the terminal's only"),
		inputRows: fact(1, "an `Input` is one line", CLAUDE_MD),
		input: fact(true, "the extension's table has an `Input`", TYPES + ", Elements.vscode"),
		select: fact(true, "the extension's table has a `Select`", TYPES + ", Elements.vscode"),
		progress: fact(true, "the extension's table has a `Progress`", TYPES + ", Elements.vscode"),
		spinner: unverified("the table has a `Progress`; whether one with no `value` moves was not looked at"),
		svg: fact(true, "drawn as an image, so it cannot take theme colours: check a light theme", TYPES + ", SvgProps (the editor draws an image)"),
		textSize: fact(false, "the webview draws a Text's colour, dimColor, bold, italic and underline, and no `size`: every Text is the body's size. A Markdown heading has real sizes", "extension 2.1.334 webview/index.js, the Text style function (read); probed live on 2.1.334 with `textSize` set true for this surface: title, heading, section, body and caption all drew 13px (title, heading and section bold, the others 400), `drive eval` getComputedStyle"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: fact(false, "a Button's label never wraps; a long one overflows a narrow pane", CLAUDE_MD),
		transcriptKeyScroll: fact(false, "scrolling to a key inside a mod's AssistantMessage is denied or does nothing", CLAUDE_MD),
		images: fact(false, "the table has an `Image` since 2.1.337, drawn as its `alt` alone: the host shows an image itself", TYPES + ", Elements.vscode, ImageProps (VS Code and the mobile apps always draw the `alt`)"),
		cells: fact(false, "the host lays out and wraps; the kit sets no width in cells", README + ", Draw on Claude Desktop and VS Code")
	},
	desktop: {
		drawing: "gui",
		keyFocus: unverified(),
		hover: unverified(),
		hotkeys: unverified(),
		window: unverified(),
		framesPane: unverified(),
		scrollBody: unverified("the types say `overflowY: 'scroll'` is the terminal's only"),
		inputRows: unverified(),
		input: fact(true, "the extension's table has an `Input`, as VS Code's does; never driven", TYPES + ", Elements.desktop"),
		select: fact(true, "the extension's table has a `Select`, as VS Code's does; never driven", TYPES + ", Elements.desktop"),
		progress: unverified("the table has a `Progress`"),
		spinner: unverified("the table has a `Progress`; whether one with no `value` moves was not looked at"),
		svg: fact(true, "drawn as an image, or in a sandboxed frame when `isInteractive`", TYPES + ", SvgProps; never driven"),
		textSize: fact(true, "`size` maps to the surface's type sizes", TYPES + ", TextProps.size"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: unverified(),
		transcriptKeyScroll: fact(true, "the engine supports targeting element keys; Answer already relies on it for Desktop review, not verified live", TYPES + ", ui.scroll; plugins/answer/src/claude.tsx, roundActions"),
		images: unverified("the table has an `Image` since 2.1.337: `png` and `rgba` bytes as a still picture, the `alt` for a `file` or `shm` source"),
		cells: fact(false, "the host lays out and wraps; the kit sets no width in cells", README + ", Draw on Claude Desktop and VS Code")
	},
	mobile: {
		drawing: "gui",
		keyFocus: unverified(),
		hover: unverified(),
		hotkeys: unverified(),
		window: unverified(),
		framesPane: unverified(),
		scrollBody: unverified("the types say `overflowY: 'scroll'` is the terminal's only"),
		inputRows: unverified(),
		input: fact(false, "an app is sent an `Input` only if it named it in `draws` on its `ui_attach`; the kit's apps name none", TYPES + ", Elements.mobile"),
		select: fact(false, "an app is sent a `Select` only if it named it in `draws` on its `ui_attach`; the kit's apps name none", TYPES + ", Elements.mobile"),
		progress: fact(false, "an app is sent a `Progress` only if it named it in `draws`; its Box and Text otherwise", TYPES + ", Elements.mobile"),
		spinner: fact(false, "an app is sent a `Progress` only if it named it in `draws`", TYPES + ", Elements.mobile"),
		svg: fact(true, "drawn in a web view", TYPES + ", SvgProps"),
		textSize: fact(true, "`size` maps to the surface's type sizes", TYPES + ", TextProps.size"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: unverified(),
		transcriptKeyScroll: unverified(),
		images: fact(false, "the table has an `Image` since 2.1.337, drawn as its `alt` alone: the host shows an image itself", TYPES + ", Elements.mobile, ImageProps (VS Code and the mobile apps always draw the `alt`)"),
		cells: fact(false, "the host lays out and wraps; the kit sets no width in cells", README + ", Draw on Claude Desktop and VS Code")
	}
};

// ../../packages/ui/core/src/paint/keys.ts
/** The work of the keys taken so far, one after the other, in the order they came. */
let taken = Promise.resolve();

// ../../packages/ui/core/src/paint/claude.tsx
/** The engine colour each role paints in; none is the text colour. */
const COLOR = {
	text: void 0,
	dim: void 0,
	accent: "claude",
	success: "success",
	warning: "warning",
	error: "error",
	code: "permission",
	link: void 0,
	border: void 0,
	plan: "planMode",
	edits: "autoAccept"
};
const isDim = (role) => role === "dim" || role === "border";
/**
* The engine inverts a Button under the pointer and offers no way to turn that off. Inverting
* swaps a cell's two colours, so while a control is hovered each run is given them the other
* way round: its own colour as the background and this fill as the text. Swapped back by the
* engine, the words keep their colour and the row sits on the fill: the theme's second
* background, the well a user message is drawn in.
*/
const HOVER_FILL = "userMessageBackground";
/** Consecutive lines of one row-wide control, or one line of none. */
const groups = (lines) => {
	const out = [];
	for (const l of lines) {
		const last = out.at(-1);
		if (last && l.hit !== void 0 && last.hit === l.hit && !l.slot) last.lines.push(l);
		else out.push({
			hit: l.slot ? void 0 : l.hit,
			lines: [l]
		});
	}
	return out;
};
/** The spans of a row cut where the control they belong to changes. */
const runsOf = (spans) => {
	const out = [];
	for (const s of spans) {
		const last = out.at(-1);
		if (last && last.hit === s.hit) last.spans.push(s);
		else out.push({
			hit: s.hit,
			spans: [s]
		});
	}
	return out;
};
function paintLines(k, lines, { press: pressed, ctx, width = 0, input, indent: setIn, autoFocus, addresses } = {}) {
	const press = pressed ?? ctx?.press;
	const { Box, Text, Button, Markdown, Image, Link, Progress } = k;
	const run = (s, key, isControl) => /* @__PURE__ */ h(Text, {
		key,
		color: s.role ? COLOR[s.role] : void 0,
		dimColor: isDim(s.role) || void 0,
		bold: s.bold || void 0,
		italic: s.italic || void 0,
		underline: s.underline || void 0,
		inverse: s.inverse || void 0,
		hover: isControl ? {
			color: HOVER_FILL,
			backgroundColor: isDim(s.role) ? "inactive" : (s.role && COLOR[s.role]) ?? "text",
			dimColor: false
		} : void 0
	}, s.text);
	const seen = addresses ?? /* @__PURE__ */ new Map();
	const address = (hit) => {
		const n = seen.get(hit) ?? 0;
		seen.set(hit, n + 1);
		return n ? `${hit}#${n}` : hit;
	};
	const control = (hit, label, body) => {
		const key = address(hit);
		return /* @__PURE__ */ h(Box, { key: `hover-${key}` }, /* @__PURE__ */ h(Button, {
			key,
			plain: true,
			autoFocus: key === autoFocus ? true : void 0,
			label,
			onPress: () => press?.(hit)
		}, body));
	};
	const wordsOf = (spans) => spans.map((s) => s.text).join("");
	const block = (rows, at, isControl = false) => /* @__PURE__ */ h(Text, { key: `rows${at}` }, rows.flatMap((l, r) => {
		const drawn = l.spans.length ? cellWidth(wordsOf(l.spans)) : 1;
		const room = isControl ? width - drawn : 0;
		return [
			...r ? ["\n"] : [],
			...l.spans.length ? [] : [" "],
			...l.spans.map((s, i) => run(s, `${at}-${r}-${i}`, isControl)),
			...room > 0 ? [run({ text: " ".repeat(room) }, `${at}-${r}-pad`, isControl)] : []
		];
	}));
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		paddingLeft: setIn || void 0
	}, groups(lines).map((g, at) => {
		const [first] = g.lines;
		if (first?.slot?.kind === "input") {
			const blankLead = first.slot.lead.findIndex((s) => s.text.trim() !== "");
			const indent = first.slot.lead.slice(0, blankLead < 0 ? void 0 : blankLead).reduce((n, s) => n + cellWidth(s.text), 0);
			return /* @__PURE__ */ h(Box, {
				key: `field${at}`,
				flexDirection: "column",
				paddingLeft: indent
			}, input);
		}
		if (first?.slot?.kind === "image") {
			const { source, columns, rows, alt } = first.slot;
			if (!Image) return block(g.lines, at);
			const picture = (key) => /* @__PURE__ */ h(Image, {
				key,
				source,
				columns,
				rows,
				alt
			});
			return first.hit !== void 0 && press ? control(first.hit, alt, picture(`picture${at}`)) : picture(`image${at}`);
		}
		if (first?.slot?.kind === "spinner" && Progress) {
			let indent = -2;
			for (const s of first.spans) {
				if (s.text.trim() !== "") break;
				indent += cellWidth(s.text);
			}
			return /* @__PURE__ */ h(Box, {
				key: `spinner${at}`,
				paddingLeft: indent > 0 ? indent : void 0
			}, /* @__PURE__ */ h(Progress, { label: first.slot.label }));
		}
		if (first?.slot?.kind === "link") {
			const { href } = first.slot;
			return /* @__PURE__ */ h(Text, {
				key: `link${at}`,
				dimColor: true,
				wrap: "wrap"
			}, g.lines.flatMap((l, r) => [...r ? ["\n"] : [], Link ? /* @__PURE__ */ h(Link, {
				key: `${r}`,
				href,
				label: wordsOf(l.spans)
			}) : wordsOf(l.spans)]));
		}
		if (first?.slot?.kind === "markdown") return /* @__PURE__ */ h(Box, {
			key: `slot${at}`,
			paddingLeft: first.slot.indent,
			width: first.slot.indent + first.slot.width
		}, /* @__PURE__ */ h(Markdown, {
			text: first.slot.text,
			dimColor: first.slot.isDim || void 0
		}));
		if (g.hit !== void 0 && press) return control(g.hit, g.lines.map((l) => wordsOf(l.spans)).join(" "), block(g.lines, at, true));
		const parts = first ? runsOf(first.spans) : [];
		if (!press || parts.every((part) => part.hit === void 0)) return block(g.lines, at);
		return /* @__PURE__ */ h(Box, {
			key: `row${at}`,
			flexDirection: "row"
		}, parts.map((part, p) => part.hit === void 0 ? /* @__PURE__ */ h(Text, { key: `gap${at}-${p}` }, part.spans.map((s, i) => run(s, `${at}-${p}-${i}`, false))) : control(part.hit, wordsOf(part.spans), /* @__PURE__ */ h(Text, { key: `part${at}-${p}` }, part.spans.map((s, i) => run(s, `${at}-${p}-${i}`, true))))));
	}));
}
/** Parts of one site under each other: painted lines, the ring, the hint for the keyboard. */
function stack(k, ...parts) {
	const { Box } = k;
	return /* @__PURE__ */ h(Box, { flexDirection: "column" }, parts.filter(Boolean));
}
/** The key of the Client a `ruler` is. */
const RULER = "kit-ruler";
/**
* A ruler: it draws nothing, takes no row and posts the columns its site was given
* (`ruler.client.tsx`), for a site whose event does not say them, as `PromptHint`'s. Stack it under
* the engine's own drawing (`stack`): the engine refuses that drawing inside a Box with a width, as
* this one is.
* @param known The width last measured, as `measuredWidthOf` read it.
* @param row One row to draw over it, as wide as the site. It is one row even in the frame before a
* new width is measured: cut, never wrapped.
*/
function ruler(k, known, row) {
	const { Box, Client } = k;
	return /* @__PURE__ */ h(Box, {
		key: "kit-measured",
		flexDirection: "column",
		width: "100%"
	}, row ? /* @__PURE__ */ h(Box, {
		height: 1,
		flexShrink: 0,
		overflow: "hidden"
	}, row) : null, /* @__PURE__ */ h(Client, {
		key: RULER,
		module: "./kit-ruler.js",
		props: { known: known ?? 0 },
		width: "100%",
		height: 0
	}));
}
/** The columns a `ruler` posted, from a `ui.message`; none for any other message. */
function measuredWidthOf(e) {
	if (e.element !== RULER || typeof e.data !== "object" || e.data === null) return void 0;
	const columns = e.data.columns;
	return typeof columns === "number" && columns > 0 ? Math.floor(columns) : void 0;
}

// ../../packages/ui/core/src/paint/host.tsx
/**
* Leaves out the rows of `plugins` in an `AbovePromptList` event, for what they say is drawn
* somewhere else. A row left out mounts none of its Buttons, so a key it binds is dead meanwhile.
* @param e The event's input, with `props.rows`.
*/
function withoutRowsOf(e, plugins) {
	const rows = e.props.rows.filter((r) => !plugins.has(r.plugin));
	return {
		...e,
		props: {
			...e.props,
			rows
		}
	};
}

// ../../packages/runtime/status/src/format.ts
/**
* What a status line says in words: a path as `~/a/b`, a coarse age, a token count, a cost, and a
* line of text flattened. Pure, so a host's own tests can ask for a string instead of reading a
* screen.
*
* `home` is handed in rather than read: a lib has no Node, and the session's own `$HOME` is what
* decides whether a path is shown from `~`. Paths are the shell's, split on `/`.
*/
/** `text` on one line, whitespace collapsed. */
const oneLine = (text) => text.replace(/\s+/g, " ").trim();
const TERMINAL_SEQUENCE = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b[\]P^_][\s\S]*?(?:\x07|\x1b\\)/g;
const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/g;
/**
* A label another extension, a repository, a model catalogue or a directory's own name supplied, as
* one plain line: terminal sequences and every C0, DEL and C1 control gone, runs of spaces squeezed.
* It is drawn in a row, so nothing it carries may move the cursor, clear a row or break the line.
*/
const sanitizeLabel = (text) => oneLine(text.replace(TERMINAL_SEQUENCE, "").replace(CONTROLS, " "));
/**
* A token count as a person reads it: `840`, `12.5k`, `200k`, `1.5M`. The window and the meters
* share it, so two readings on the same row are set the same way.
*/
const formatTokens = (count) => {
	if (count < 1e3) return `${Math.round(count)}`;
	if (count < 1e4) return `${(count / 1e3).toFixed(1)}k`;
	if (count < 1e6) return `${Math.round(count / 1e3)}k`;
	if (count < 1e7) {
		const millions = count / 1e6;
		return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
	}
	return `${Math.round(count / 1e6)}M`;
};
/**
* What a host reports the session has cost, as dollars. It is the host's estimate from the model's
* own prices, not a bill; below a tenth of a cent a rounded figure would read as nothing.
*/
const formatCost = (cost) => {
	if (cost === 0) return "$0.00";
	if (cost < .001) return "<$0.001";
	if (cost < .01) return `$${cost.toFixed(3)}`;
	return `$${cost.toFixed(2)}`;
};
/**
* A path segment as a row may show it. A directory can be called anything — a `\u001b[2J` that clears
* the screen, a newline that breaks the row in two — and this is display only: the path a command
* runs git in, and the folder a branch is compared with, are never this one.
*/
const displaySegment = (segment) => segment.replace(TERMINAL_SEQUENCE, "").replace(CONTROLS, " ").replace(/\s+/g, " ");
/** The parts of `path` below `home`, or undefined when it is not under it. */
const underHome = (path, home) => path === home ? [] : path.startsWith(`${home}/`) ? path.slice(home.length + 1).split("/").filter(Boolean) : void 0;
/** The name the folder really has, for comparing it with a branch's name; not for drawing. */
const folderName = (path) => path.split("/").filter(Boolean).at(-1) ?? "";
/**
* A directory as its parent prefix and final name, so a footer can dim the road and light the
* place: the last segment is the worktree or checkout the session is on, the one part that has to
* read. What it reads is the name cleaned for a terminal, never the path itself.
*/
const splitPath = (cwd, home) => {
	const below = underHome(cwd, home);
	if (below !== void 0) {
		const parts = below.map(displaySegment);
		if (parts.length === 0) return {
			parent: "",
			name: "~"
		};
		return {
			parent: parts.length > 1 ? `~/${parts.slice(0, -1).join("/")}/` : "~/",
			name: parts[parts.length - 1] ?? ""
		};
	}
	const parts = cwd.split("/").filter(Boolean).map(displaySegment);
	if (parts.length === 0) return {
		parent: "/",
		name: ""
	};
	return {
		parent: `/${parts.slice(0, -1).join("/")}${parts.length > 1 ? "/" : ""}`,
		name: parts[parts.length - 1] ?? ""
	};
};

// ../../packages/runtime/status/src/git.ts
const trim = (text) => text.trim();
const step = (files, numFile, endFile) => {
	const num = trim(files.read(numFile));
	const end = trim(files.read(endFile));
	return num && end ? `${num}/${end}` : void 0;
};
/**
* The operation the repository is in the middle of, from the files git leaves under its dir: a
* rebase's step, an `am`, a merge, a cherry-pick or a revert, named the way git's own prompts do.
*/
const detectOperation = (files, gitDir) => {
	const rebaseMerge = `${gitDir}/rebase-merge`;
	if (files.exists(rebaseMerge)) {
		const at = step(files, `${rebaseMerge}/msgnum`, `${rebaseMerge}/end`);
		return at ? `rebase ${at}` : "rebase";
	}
	const rebaseApply = `${gitDir}/rebase-apply`;
	if (files.exists(rebaseApply)) {
		const op = files.exists(`${rebaseApply}/applying`) ? "am" : "rebase";
		const at = step(files, `${rebaseApply}/next`, `${rebaseApply}/last`);
		return at ? `${op} ${at}` : op;
	}
	if (files.exists(`${gitDir}/MERGE_HEAD`)) return "merge";
	if (files.exists(`${gitDir}/CHERRY_PICK_HEAD`)) return "cherry-pick";
	if (files.exists(`${gitDir}/REVERT_HEAD`)) return "revert";
	const next = trim(files.read(`${gitDir}/sequencer/todo`)).split("\n").find((line) => {
		const trimmed = line.trim();
		return trimmed !== "" && !trimmed.startsWith("#");
	});
	if (next?.startsWith("pick ") || next?.startsWith("p ")) return "cherry-pick";
	if (next?.startsWith("revert ")) return "revert";
};
/**
* `gh pr view --json url,number,state,isDraft` as the branch's pull request; `undefined` for output
* that is not that document.
*/
const parsePrView = (stdout) => {
	try {
		const data = JSON.parse(stdout);
		if (typeof data.url !== "string" || typeof data.number !== "number") return void 0;
		const state = data.isDraft ? "draft" : data.state === "MERGED" ? "merged" : data.state === "CLOSED" ? "closed" : "open";
		return {
			url: data.url,
			number: data.number,
			state
		};
	} catch {
		return;
	}
};
/** The states `gh pr checks` prints in its second column, and what each counts as. */
const CHECK_STATES = {
	pending: "pending",
	pass: "passed",
	skipping: "passed",
	fail: "failed",
	cancel: "failed"
};
/**
* `gh pr checks` output, `--watch` or not, as counts. Each line is `name<TAB>state<TAB>duration
* <TAB>url`. A piped `gh` prints a job's bare name, so two workflows with a job of the same name
* (or one workflow's `push` and `pull_request` runs) are two lines with one name: a check is known
* by its name and its address together, and neither line hides the other.
*
* `--watch` prints the whole table again on every interval, with nothing between the last two
* tables, so a check seen a second time is where the next table starts. What is counted is the
* last whole table with the lines of the one being printed laid over it: the latest state of each
* check, and a check that left the table (a job run again has a new address) is gone a table
* later. A line that is not a check (an unknown state, no tab, a line cut short) is skipped. Names
* and addresses are written by whoever opened the pull request, so what is kept of them has every
* terminal sequence and control removed.
*/
const parseChecks = (text) => {
	let whole = /* @__PURE__ */ new Map();
	let table = /* @__PURE__ */ new Map();
	for (const line of text.split("\n")) {
		const fields = line.replace(/\r$/, "").split("	");
		if (fields.length < 2) continue;
		const state = CHECK_STATES[fields[1].trim()];
		const name = sanitizeLabel(fields[0]);
		if (!state || !name) continue;
		const url = sanitizeLabel(fields[3] ?? "").replace(/\s/g, "");
		const key = `${name}\t${url}`;
		if (table.has(key)) {
			whole = table;
			table = /* @__PURE__ */ new Map();
		}
		table.set(key, {
			state,
			url
		});
	}
	const all = [...new Map([...whole, ...table]).values()];
	const failing = all.find((check) => check.state === "failed" && check.url);
	return {
		total: all.length,
		done: all.filter((check) => check.state !== "pending").length,
		failed: all.filter((check) => check.state === "failed").length,
		...failing ? { url: failing.url } : {}
	};
};
/**
* The checks' mark, as the spans it is drawn in: done over total while any runs, led by a cross and
* the failed count when one has already failed; a check mark once all passed; a cross and the count
* once all finished with failures. Nothing for a pull request with no checks.
*/
const checksSpans = (checks) => {
	if (!checks || checks.total === 0) return [];
	if (checks.done < checks.total) {
		const count = after(`${checks.done}/${checks.total}`, "warning");
		return checks.failed > 0 ? [after(`✗${checks.failed}`, "error"), count] : [count];
	}
	if (checks.failed > 0) return [after(`✗${checks.failed}`, "error")];
	return [after("✓", "success")];
};
const BRANCH_GLYPH = "";
const DETACHED_GLYPH = "";
const PR_GLYPHS = {
	open: "",
	draft: "",
	merged: "",
	closed: ""
};
/**
* `git status --porcelain=v2 --branch` as the footer's state. `operation` is what the repository is
* in the middle of, which only the filesystem under `.git` says.
*/
const parseStatus = (output, operation) => {
	let branch = null;
	let detached = false;
	let oid = "";
	let upstream = false;
	let upstreamRef;
	let compared = false;
	let ahead = 0;
	let behind = 0;
	let staged = 0;
	let unstaged = 0;
	let untracked = 0;
	let conflicts = 0;
	for (const line of output.split("\n")) if (line.startsWith("# branch.head ")) {
		const head = line.slice(14);
		if (head === "(detached)") detached = true;
		else branch = head;
	} else if (line.startsWith("# branch.oid ")) oid = line.slice(13);
	else if (line.startsWith("# branch.upstream ")) {
		upstream = true;
		upstreamRef = line.slice(18).trim() || void 0;
	} else if (line.startsWith("# branch.ab ")) {
		const match = /\+(\d+) -(\d+)/.exec(line);
		if (match) {
			compared = true;
			ahead = Number(match[1]);
			behind = Number(match[2]);
		}
	} else if (line.startsWith("? ")) untracked++;
	else if (line.startsWith("u ")) conflicts++;
	else if (line.startsWith("1 ") || line.startsWith("2 ")) {
		const xy = line.slice(2, 4);
		if (xy[0] !== ".") staged++;
		if (xy[1] !== ".") unstaged++;
	}
	return {
		branch,
		detached,
		oid,
		upstream,
		...upstreamRef ? { upstreamRef } : {},
		compared,
		staged,
		unstaged,
		untracked,
		conflicts,
		ahead,
		behind,
		operation
	};
};
/**
* The commit the branch's upstream holds, or null: the branch's own once git counted nothing ahead
* of an upstream that is there. A push is what changes it. An upstream that is gone counts nothing,
* which is not nothing ahead: every commit made there would read as pushed.
*/
const pushedCommit = (state) => state.upstream && state.compared && state.ahead === 0 && state.oid ? state.oid : null;
/** A span that follows another on the same block: a space parts the two. */
const after = (text, role, attached = false) => ({
	text: `${attached ? "" : " "}${text}`,
	role
});
/**
* The branch block: its glyph, the name when it says something the folder does not, the dirty
* mark attached to it, and the parts that only sometimes exist. `null` when there is no branch to
* show, which is a directory that is not a repository yet.
*/
const branchPart = (state, pr, mode, folder, checks, checksHit) => {
	if (mode === "none" || !state) return null;
	const raw = state.detached ? state.oid.slice(0, 7) : state.branch ?? "";
	const name = sanitizeLabel(raw);
	const glyph = state.detached ? DETACHED_GLYPH : BRANCH_GLYPH;
	const stateRole = state.operation ? "accent" : state.unstaged > 0 || state.conflicts > 0 ? "error" : state.staged > 0 ? "warning" : "success";
	const dirtyRole = state.unstaged > 0 ? "error" : state.staged > 0 ? "warning" : void 0;
	const prRole = !pr ? void 0 : pr.state === "draft" ? "dim" : pr.state === "merged" ? "success" : pr.state === "closed" ? "error" : "accent";
	const spans = [{
		text: glyph,
		role: stateRole
	}];
	if (mode === "full" && name && raw !== folder) spans.push(after(name, "dim"));
	if (dirtyRole) spans.push(after("*", dirtyRole, true));
	if (pr) spans.push(after(PR_GLYPHS[pr.state], prRole ?? "dim"));
	if (state.operation) spans.push(after(state.operation, "accent"));
	if (state.untracked > 0) spans.push(after("?", "warning"));
	if (state.conflicts > 0) spans.push(after(`~${state.conflicts}`, "error"));
	if (state.ahead > 0 || state.behind > 0) spans.push(after(`${state.ahead > 0 ? `⇡${state.ahead}` : ""}${state.behind > 0 ? `⇣${state.behind}` : ""}`, "dim"));
	for (const mark of checksSpans(checks)) spans.push(checksHit ? {
		...mark,
		hit: checksHit
	} : mark);
	return {
		id: "branch",
		text: spans.map((s) => s.text).join(""),
		spans
	};
};

// ../../packages/runtime/status/src/gather.ts
/**
* Asking git and `gh` for the checkout's state: the one gatherer the footer's two halves and open
* share. Pure: a host hands in `run`, which starts a program and answers with how it ended, and the
* files under `.git` as it can read them. The arguments, the timeouts and what each answer means
* are here, so a spec with a fake `run` is the whole test.
*
* `run` answers `undefined` when the program could not be started or ran out of time. That is not
* an answer: git is then reported apart from a folder that is no repository, and `gh` leaves the
* last pull request in place.
*/
/** How long git may take, and `gh`, which asks the network. */
const GIT_TIMEOUT_MS = 3e3;
const GH_TIMEOUT_MS = 5e3;
const MARKERS = [
	"rebase-merge",
	"rebase-apply",
	"MERGE_HEAD",
	"CHERRY_PICK_HEAD",
	"REVERT_HEAD"
];
/** The operation under `gitDir`: the files `detectOperation` looks at, read first. */
async function operationIn(files, gitDir) {
	const safe = async (read, fallback) => {
		try {
			return await read();
		} catch {
			return fallback;
		}
	};
	const present = /* @__PURE__ */ new Set();
	const text = /* @__PURE__ */ new Map();
	const has = async (name) => {
		const path = `${gitDir}/${name}`;
		if (await safe(() => files.exists(path), false)) present.add(path);
		return present.has(path);
	};
	const load = async (name) => {
		const path = `${gitDir}/${name}`;
		text.set(path, await safe(() => files.read(path), ""));
	};
	const found = await Promise.all(MARKERS.map(has));
	const [merging, applying] = found;
	await Promise.all([
		merging ? Promise.all([load("rebase-merge/msgnum"), load("rebase-merge/end")]) : void 0,
		applying ? Promise.all([
			has("rebase-apply/applying"),
			load("rebase-apply/next"),
			load("rebase-apply/last")
		]) : void 0,
		found.some(Boolean) ? void 0 : load("sequencer/todo")
	]);
	return detectOperation({
		exists: (path) => present.has(path),
		read: (path) => text.get(path) ?? ""
	}, gitDir);
}
/**
* The checkout's git state in `cwd`. With `files`, a rebase, merge or cherry-pick in progress is
* the state's `operation`; without, there is none. `untracked: false` leaves untracked files out of
* the count, which costs a big tree less. `gitDir` is the last reading's git directory: with it,
* git is not asked for it again.
*
* A failing `status` is "no repository" only when `rev-parse --git-dir` also fails; the answer
* never rests on git's words, which are translated.
*/
async function gatherGit(run, cwd, options = {}) {
	const git = (...args) => run([
		"git",
		"--no-optional-locks",
		"-C",
		cwd,
		...args
	], { timeoutMs: GIT_TIMEOUT_MS });
	const gitDirOf = (...flags) => git("rev-parse", ...flags, "--git-dir");
	const status = await git("status", "--porcelain=v2", "--branch", ...options.untracked === false ? ["--untracked-files=no"] : []);
	if (!status) return { kind: "silent" };
	if (status.exitCode !== 0) {
		const probe = await gitDirOf();
		return probe && probe.exitCode !== 0 ? { kind: "none" } : { kind: "silent" };
	}
	if (!status.stdout.trim()) return { kind: "silent" };
	if (!options.files) return {
		kind: "repo",
		state: parseStatus(status.stdout)
	};
	let gitDir = options.gitDir;
	if (!gitDir) {
		const dir = await gitDirOf("--path-format=absolute");
		gitDir = dir?.exitCode === 0 ? dir.stdout.trim() : "";
		if (!gitDir) return { kind: "silent" };
	}
	const operation = await operationIn(options.files, gitDir);
	return {
		kind: "repo",
		state: parseStatus(status.stdout, operation),
		gitDir
	};
}
/** What a lookup is made for: the branch, and the upstream it is made against. */
const prKey = (state) => ({
	branch: state.detached ? null : state.branch,
	upstreamRef: state.upstreamRef ?? (state.upstream ? "" : void 0)
});
/**
* Whether `lookup` is still for the checkout's `current` state: the same branch and upstream, and
* the folder still a repository (`current` is null or undefined when it is not). An answer that
* comes back after the branch moved is dropped, not shown and not remembered.
*/
function lookupIsCurrent(lookup, current) {
	if (!current) return false;
	const key = prKey(current);
	return lookup.branch === key.branch && lookup.upstreamRef === key.upstreamRef;
}
/** The two answers `gh pr view` gives for a branch that has no pull request: they are answers. */
const NO_PR = /no pull requests found|no git remotes found/;
/**
* The branch's pull request. A branch with no upstream has none and gh is not asked. With
* `previous`, nothing is asked again for the same branch and upstream unless `force` (a `gh pr`
* command or a push ran); a new branch drops the old one's pull request, a changed upstream does
* not.
*/
async function lookupPr(run, cwd, state, previous, options = {}) {
	const { branch, upstreamRef } = prKey(state);
	const base = {
		branch,
		upstreamRef
	};
	if (!branch || !state.upstream) return {
		...base,
		pr: null,
		status: "answered"
	};
	const same = previous?.branch === branch;
	if (previous && same && previous.upstreamRef === upstreamRef && !options.force) return previous;
	const kept = same ? previous?.pr ?? null : null;
	const ran = await run([
		"gh",
		"pr",
		"view",
		"--json",
		"url,number,state,isDraft"
	], {
		cwd,
		timeoutMs: GH_TIMEOUT_MS
	});
	if (!ran) return {
		...base,
		pr: kept,
		status: "silent"
	};
	if (ran.exitCode !== 0) return NO_PR.test(ran.stderr) ? {
		...base,
		pr: null,
		status: "answered"
	} : {
		...base,
		pr: kept,
		status: "failed"
	};
	const pr = parsePrView(ran.stdout);
	return pr ? {
		...base,
		pr,
		status: "answered"
	} : {
		...base,
		pr: kept,
		status: "failed"
	};
}

// ../../packages/runtime/status/src/plan.ts
/**
* The words a machine adds to a session's line, and nothing else: the profile badge a session's
* account is known by, fast mode, and a plan's rate-limit windows with the fill at which one is
* worth warning about. They are figures a host reports that mean something only to a person with
* more than one account or a limit to watch, so the row draws none of them unless a configuration
* asks for it — the neutral document is the row everyone gets.
*
* The document is read from the file the machine names, because the choice belongs to the machine
* and not to the row. Its one host is `plugins/footer` (Claude's prompt hint row), whose mods API
* reports the account and the windows and no fast-mode reading at all. A host that has no reading
* for a word leaves it out however the document reads; nothing is invented to fill the gap, which is
* why the mod draws the badge and the windows and never `fast`.
*
* ```json
* { "profile": "work", "fast": true, "limits": { "warn": 70 } }
* ```
*/
/** A limit is worth a word from this much of the window used, unless a machine says otherwise. */
const DEFAULT_LIMIT_WARN = 70;
/** The line everyone gets: none of the three words. */
const NEUTRAL_PLAN = {
	profile: void 0,
	fast: false,
	limits: void 0
};
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
/** A percentage, as a host reports one. */
const percent = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : void 0;
/** What the row makes of a parsed configuration document, and what it had to refuse. */
const parsePlanConfig = (value) => {
	const config = { ...NEUTRAL_PLAN };
	const problems = [];
	if (value === void 0) return {
		config,
		problems
	};
	if (!isRecord(value)) return {
		config,
		problems: [{
			where: "",
			problem: "expected an object"
		}]
	};
	for (const key of Object.keys(value)) if (![
		"profile",
		"fast",
		"limits"
	].includes(key)) problems.push({
		where: key,
		problem: "unknown setting, ignored"
	});
	if (value.profile !== void 0) {
		if (typeof value.profile !== "string" || value.profile.trim() === "") problems.push({
			where: "profile",
			problem: "expected a word"
		});
		else config.profile = value.profile.trim();
	}
	if (value.fast !== void 0) {
		if (typeof value.fast !== "boolean") problems.push({
			where: "fast",
			problem: "expected true or false"
		});
		else config.fast = value.fast;
	}
	if (value.limits !== void 0) {
		if (!isRecord(value.limits)) problems.push({
			where: "limits",
			problem: "expected an object"
		});
		else {
			const warn = value.limits.warn === void 0 ? 70 : percent(value.limits.warn);
			if (warn === void 0) problems.push({
				where: "limits.warn",
				problem: "expected a number from 0 to 100"
			});
			else config.limits = { warn };
			for (const key of Object.keys(value.limits)) if (key !== "warn") problems.push({
				where: `limits.${key}`,
				problem: "unknown setting, ignored"
			});
		}
	}
	return {
		config,
		problems
	};
};
/** The configuration file's text, parsed and validated; absent text is the neutral document. */
const readPlanConfig = (text) => {
	if (text === void 0) return {
		config: NEUTRAL_PLAN,
		problems: []
	};
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return {
			config: NEUTRAL_PLAN,
			problems: [{
				where: "",
				problem: `not JSON: ${error.message}`
			}]
		};
	}
	return parsePlanConfig(parsed);
};
/** An epoch second as the local wall clock a person reads, `HH:MM`. */
const wallClock = (epochSeconds) => {
	const date = /* @__PURE__ */ new Date(epochSeconds * 1e3);
	const pad = (n) => String(n).padStart(2, "0");
	return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
/**
* The five-hour and weekly windows, from the fill the machine calls worth a word. The five-hour one
* carries the wall clock it resets at, which is when a person can spend again; the weekly one does
* not, since a week away is not a time of day. A window the host did not report draws nothing, and
* a window under the threshold draws nothing however low the threshold is set.
*/
const limitAlarms = (windows, config) => {
	const warn = config.limits?.warn;
	if (warn === void 0 || windows === void 0) return [];
	const part = (id, label, window, clock) => window === void 0 || window.percent < warn ? [] : [{
		id,
		text: `${label} ${Math.floor(window.percent)}%${clock && window.resetsAt !== void 0 ? ` ↻${wallClock(window.resetsAt)}` : ""}`,
		role: "warning"
	}];
	return [...part("limit-5h", "5h", windows.fiveHour, true), ...part("limit-7d", "7d", windows.sevenDay, false)];
};
/**
* The badge: the word a machine calls the account this session is on. It is somebody else's text,
* so it is cleaned before it lands on the row.
*/
const profilePart = (config) => {
	const text = sanitizeLabel(config.profile ?? "");
	return text ? {
		id: "profile",
		text,
		short: text,
		role: "warning"
	} : void 0;
};
/** Fast mode, named plain after the effort, only when the host is in it and the machine asks. */
const fastPart = (config, fast) => config.fast && fast ? {
	id: "fast",
	text: "fast"
} : void 0;
/**
* What the document draws from what the host measured. A host clears a word it cannot read by
* passing no reading for it, which is how the mod leaves `fast` out.
*/
const planParts = (config, readings = {}) => {
	const profile = profilePart(config);
	const fast = fastPart(config, readings.fast);
	return {
		profile,
		statuses: fast ? [fast] : [],
		alarms: limitAlarms(readings.limits, config)
	};
};

// src/lib/ci.ts
/**
* The checks watch's life, as one pure step: from what the watch knows and what just happened, the
* next state and what to do with the held `gh pr checks --watch` child. Both footers drive it — the
* Claude mod from its clock tick and hooks, pi's from its own — so neither decides on its own when a
* child is started, closed or left alone.
*
* `--watch` exits once nothing is pending, so new checks after a push need a new child; a branch
* switch makes the old child's answers another branch's; a `gh pr` command can make a pull request
* where there was none. A `gh` that fails at once (no pull request, signed out, offline) is not
* started again until one of those happens: the poll's own readings of the same branch never start a
* child, so a failing `gh` is never a loop.
*
* One failure is worth asking about again: right after a push or a `gh pr` command GitHub has not
* yet attached the new commit's checks, and `gh` exits with `no checks reported`. A watch started
* for either is started again after `RETRY_DELAYS`, a few times and no more.
*/
/**
* How long after a failure a watch that a push or a command started is tried again, in
* milliseconds: one entry a try. GitHub attaches a pushed commit's checks within seconds, a slow
* workflow within the minute.
*/
const RETRY_DELAYS = [
	5e3,
	15e3,
	3e4
];
/** The state before the first reading: a reload starts here too, since a mod's module state is gone. */
const WATCH_IDLE = {
	pushed: null,
	generation: 0,
	running: false,
	retries: 0
};
/** Commands that can change which pull request a branch carries, its state or its checks. */
const PR_COMMAND = /\bgit\s+push\b|\bgh\s+pr\s+(create|merge|close|reopen|edit|ready)\b/;
const still = (state) => ({
	state,
	close: false,
	clear: false,
	view: false,
	start: false
});
/**
* Ends what is held and, on a branch, starts again. The generation moves either way, so whatever
* the closed child still says is known to be another watch's. `retries` is how often a child that
* fails is started again: none for a branch that was only switched to, where a failing `gh` most
* often means no pull request.
*/
const restart = (state, view, retries = 0) => {
	const generation = state.generation + 1;
	const start = Boolean(state.branch);
	return {
		state: {
			...state,
			generation,
			running: start,
			retries: start ? retries : 0
		},
		close: state.running,
		clear: true,
		view,
		start
	};
};
/** One event's step. */
const stepWatch = (state, event) => {
	switch (event.kind) {
		case "git": {
			const next = {
				...state,
				branch: event.branch,
				pushed: event.pushed
			};
			if (state.branch === void 0 || state.branch !== event.branch) return restart(next, true);
			if (event.pushed !== null && event.pushed !== state.pushed) return restart(next, false, RETRY_DELAYS.length);
			return still(next);
		}
		case "command": return restart(event.branch === void 0 ? state : {
			...state,
			branch: event.branch,
			pushed: event.pushed ?? null
		}, true, RETRY_DELAYS.length);
		case "exited": return event.generation === state.generation ? {
			...still({
				...state,
				running: false
			}),
			close: true
		} : still(state);
		case "failed": {
			if (event.generation !== state.generation) return still(state);
			const retries = Math.max(0, state.retries - 1);
			const retryMs = state.retries > 0 ? RETRY_DELAYS.at(-state.retries) : void 0;
			return {
				...still({
					...state,
					running: false,
					retries
				}),
				close: true,
				clear: true,
				...retryMs === void 0 ? {} : { retryMs }
			};
		}
		case "retry":
			if (event.generation !== state.generation || state.running || !state.branch) return still(state);
			return {
				...still({
					...state,
					generation: state.generation + 1,
					running: true
				}),
				start: true
			};
	}
};
/**
* The address a press on the checks' mark opens: the first failing check's, else the pull
* request's checks page, and only one that is safe to hand an opener — `https:`, parsed by `URL`,
* plain printable ASCII. A check's name and address are written by whoever opened the pull request,
* and `parseChecks` keeps what a terminal cannot act on but a reader can be fooled by (a bidi
* override, a zero-width character), so anything outside printable ASCII is refused here.
*/
const checksAddress = (checks, pr) => {
	if (checks && checks.failed > 0 && checks.url) return safeAddress(checks.url);
	return pr ? safeAddress(`${pr.url.replace(/\/+$/, "")}/checks`) : void 0;
};
/** `url` when it may be opened: printable ASCII, parsed by `URL`, on `https:`. */
const safeAddress = (url) => {
	if (!/^[\x21-\x7e]+$/.test(url)) return void 0;
	try {
		return new URL(url).protocol === "https:" ? url : void 0;
	} catch {
		return;
	}
};

// src/lib/checks-watch.ts
/** How much of the output is kept, in characters: `--watch` prints the whole table each interval. */
const KEEP = 65536;
/** The process's own timer, which does not keep the process alive for a try. */
const timeout = (ms, fn) => {
	const { setTimeout, clearTimeout } = globalThis;
	const timer = setTimeout(fn, ms);
	timer.unref?.();
	return () => clearTimeout(timer);
};
const createChecksWatch = (options) => {
	const { start, later = timeout } = options;
	let state = WATCH_IDLE;
	let child;
	let checks;
	/** The checkout the last event came from: a try starts its child there. */
	let folder = "";
	/** Stops the wait for the next try, when one is pending. */
	let cancelRetry;
	const closeChild = () => {
		const held = child;
		child = void 0;
		try {
			held?.kill();
		} catch {}
	};
	const clear = () => {
		if (!checks) return;
		checks = void 0;
		options.changed();
	};
	const read = (held, generation) => {
		const current = () => state.generation === generation && child === held;
		let text = "";
		let printed = false;
		let ended = false;
		const end = (kind) => {
			if (ended) return;
			ended = true;
			if (current()) feed({
				kind,
				generation
			});
		};
		held.stdout?.on("data", (chunk) => {
			if (!current()) return;
			text += String(chunk);
			if (text.length > KEEP) {
				const cut = text.indexOf("\n", text.length - KEEP);
				text = cut < 0 ? "" : text.slice(cut + 1);
			}
			const read = parseChecks(text.slice(0, text.lastIndexOf("\n") + 1));
			if (read.total === 0) return;
			printed = true;
			if (JSON.stringify(read) === JSON.stringify(checks)) return;
			checks = read;
			options.changed();
		});
		held.stderr?.resume();
		held.on("error", (error) => {
			options.log?.(`gh pr checks refused: ${String(error)}`);
			if (current()) state = {
				...state,
				retries: 0
			};
			end("failed");
		});
		held.on("close", () => end(printed ? "exited" : "failed"));
	};
	/**
	* Hands the watch one event and does what it answers, in its order: close, clear, start, and the
	* wait for another try. `cwd` is the checkout; left out, the last one given.
	*/
	const feed = (event, cwd = folder) => {
		folder = cwd;
		const step = stepWatch(state, event);
		state = step.state;
		if (step.close) closeChild();
		if (step.clear) clear();
		options.onStep?.(step, event);
		if (step.close || step.start) {
			cancelRetry?.();
			cancelRetry = void 0;
		}
		if (step.start) try {
			const held = start([
				"gh",
				"pr",
				"checks",
				"--watch"
			], cwd);
			child = held;
			held.unref?.();
			read(held, state.generation);
		} catch (error) {
			options.log?.(`gh pr checks refused: ${String(error)}`);
			state = {
				...state,
				running: false,
				retries: 0
			};
		}
		if (step.retryMs !== void 0) {
			const generation = state.generation;
			cancelRetry = later(step.retryMs, () => {
				cancelRetry = void 0;
				feed({
					kind: "retry",
					generation
				});
			});
		}
	};
	return {
		feed,
		get checks() {
			return checks;
		},
		/** Ends the child. What follows starts afresh. */
		dispose: () => {
			cancelRetry?.();
			cancelRetry = void 0;
			closeChild();
			state = WATCH_IDLE;
			checks = void 0;
		},
		/** Whether a child is held now. */
		get running() {
			return child !== void 0;
		}
	};
};

// src/claude/child.ts
/** The child closes asked for and not yet done: the next child opens after them. */
let closing = Promise.resolve();
/**
* Starts one held `$.process` child and serialises each close ahead of subsequent opens, so a new
* `gh pr checks --watch` child never starts before the old one finishes closing.
*/
function engineChild($, argv, cwd) {
	const data = [];
	const errors = [];
	const closes = [];
	let killed = false;
	let token;
	const fail = (error) => {
		if (!killed) errors.forEach((fn) => fn(error instanceof Error ? error : new Error(String(error))));
	};
	const pump = async (held) => {
		for (;;) {
			const piece = await $.process.read({ token: held });
			if (killed) return;
			if ("exit" in piece) return closes.forEach((fn) => fn());
			if (piece.stream === "stdout" && "text" in piece) data.forEach((fn) => fn(piece.text));
		}
	};
	const opened = (async () => {
		await closing;
		if (killed) return;
		try {
			token = (await $.process.open({
				argv: [...argv],
				cwd
			})).token;
		} catch (error) {
			fail(error);
		}
	})();
	opened.then(() => token && !killed ? pump(token).catch(fail) : void 0);
	return {
		stdout: { on: (_event, listener) => void data.push(listener) },
		stderr: { resume: () => void 0 },
		on: ((event, listener) => {
			if (event === "error") errors.push(listener);
			else closes.push(listener);
		}),
		kill: () => {
			killed = true;
			closing = Promise.all([closing, opened.then(() => token ? $.process.close({ token }).catch(() => void 0) : void 0)]).then(() => void 0);
		}
	};
}

// src/lib/plan.ts
/** The plan's two windows, or nothing where the host reported neither. */
const planWindows = (limits) => {
	if (!limits || limits.length === 0) return void 0;
	const window = (kind) => {
		const found = limits.find((entry) => entry.kind === kind);
		if (!found) return void 0;
		const { percentUsed } = found;
		if (typeof percentUsed !== "number" || !Number.isFinite(percentUsed) || percentUsed < 0) return void 0;
		const resetsAt = typeof found.resetsAt === "string" ? Date.parse(found.resetsAt) : NaN;
		return {
			percent: percentUsed,
			...Number.isFinite(resetsAt) ? { resetsAt: resetsAt / 1e3 } : {}
		};
	};
	const fiveHour = window("five_hour");
	const sevenDay = window("seven_day");
	if (!fiveHour && !sevenDay) return void 0;
	return {
		...fiveHour ? { fiveHour } : {},
		...sevenDay ? { sevenDay } : {}
	};
};
/** How much of a configuration file is read: more than a document of these words can need. */
const PLAN_MAX_BYTES = 65536;

// ../../packages/runtime/status/src/line.ts
/**
* The vocabulary the frame's two lines share: one part of a row, and where on the row a control
* sits. The footer and the editor's top border are both a row of parts painted into a width, with
* the regions a pointer and a click are read against, so the words and the hit-testing live here
* once instead of in each row.
*/
/** The spans a part draws, with its own style when it gives no spans of its own. */
const spansOf = (part) => part.spans && part.spans.map((s) => s.text).join("") === part.text ? part.spans : [{
	text: part.text,
	role: part.role,
	bold: part.bold
}];
/** What a part reads as when the row is squeezed, and whether that is a shorter form. */
const shownText = (part, short) => short ? part.short ?? part.text : part.text;
/**
* A padded target must not swallow its neighbour: two that overlap split the gap between them, so
* a click near the edge of a row still picks the control it is closest to.
*/
const splitOverlaps = (regions) => {
	for (let i = 1; i < regions.length; i++) {
		const left = regions[i - 1];
		const right = regions[i];
		if (left && right && left.x1 > right.x0) {
			const middle = Math.floor((left.x1 + right.x0) / 2);
			left.x1 = middle;
			right.x0 = middle;
		}
	}
	return regions;
};
/** Cells `parts` take, with the gap between each two. */
const partsWidth = (parts, gap = 2) => parts.reduce((sum, part, i) => sum + (i === 0 ? 0 : gap) + cellWidth(part.text), 0);

// ../../packages/runtime/status/src/footer.ts
/**
* The line under the editor: what is answering on the left, where the session is on the right, and
* git after it. Pure: it is given the parts and a width and says which spans to paint and where the
* pointer may click, so a spec can ask what fits at 70 columns without a terminal.
*
* The model and the checkout it is working in, with the branch, are what the line is for, so a
* narrow terminal keeps them and gives up everything else first: the extension's own statuses and
* the steady meters go before the path is shortened, and the checkout keeps its own name after the
* branch has collapsed to a glyph. The ladder is the two hosts' one list: pi's footer gives it
* clicks and a hover, Claude's status line paints its spans and names no control.
*/
/** The line's own inset, left and right, where the host draws it to the edge. */
const PAD = 2;
/** Between the left zone and the right one. */
const ZONE_GAP = 2;
/** Git follows the path as one phrase (`~/nixos  branch`); the branch glyph is the separator. */
const PATH_GIT_GAP = 1;
const GIT_GAP = 3;
/** The model keeps at least this many columns when it is the last thing to truncate. */
const MODEL_MIN = 8;
/** A part as the squeezed form reads, dropping spans painted for the longer text. */
const squeezed = (part) => {
	const text = shownText(part, true);
	return {
		...part,
		text,
		spans: text === part.text ? part.spans : void 0
	};
};
/**
* The line: words on the left, the path before git on the right, right-aligned as one block. When
* it does not fit, parts give way in the order of `steps`: model and checkout last.
*/
const layoutFooter = (width, input, hovered, inset = PAD) => {
	if (width <= inset * 2) return {
		spans: [],
		regions: []
	};
	const inner = width - inset * 2;
	let provider = true;
	let providerShort = false;
	let statuses = true;
	let notices = true;
	let speed = true;
	let cost = true;
	let readings = true;
	let effort = true;
	let alarms = true;
	let path = true;
	let pathShort = false;
	let shortModel = false;
	let modelText = input.model?.text ?? "";
	let branch = "full";
	const compose = () => {
		const left = [
			provider && input.provider ? providerShort ? squeezed(input.provider) : input.provider : void 0,
			input.model && {
				...input.model,
				text: modelText,
				spans: modelText === input.model.text ? input.model.spans : void 0
			},
			effort ? input.effort : void 0,
			...notices ? input.notices ?? [] : [],
			...statuses ? input.statuses ?? [] : []
		].filter((part) => part !== void 0);
		const right = [
			...alarms ? input.alarms ?? [] : [],
			...readings ? input.readings ?? [] : [],
			cost ? input.cost : void 0,
			speed ? input.speed : void 0,
			path && input.path ? pathShort ? squeezed(input.path) : input.path : void 0
		].filter((part) => part !== void 0);
		const git = input.git?.(branch) ?? null;
		const leftWidth = partsWidth(left, ZONE_GAP);
		const rightWidth = partsWidth(right, ZONE_GAP);
		const gitWidth = git ? cellWidth(git.text) : 0;
		const gitGap = path && input.path ? PATH_GIT_GAP : GIT_GAP;
		return {
			left,
			right,
			git,
			leftWidth,
			rightWidth,
			gitWidth,
			gitGap,
			used: leftWidth + (rightWidth > 0 ? ZONE_GAP + rightWidth : 0) + (git ? gitGap + gitWidth : 0)
		};
	};
	let layout = compose();
	const steps = [
		() => providerShort = true,
		() => statuses = false,
		() => speed = false,
		() => cost = false,
		() => readings = false,
		() => effort = false,
		() => provider = false,
		() => {
			if (!input.model) return;
			shortModel = true;
			modelText = input.model.short ?? input.model.text;
		},
		() => pathShort = true,
		() => notices = false,
		() => branch = "glyph",
		() => alarms = false,
		() => {
			if (!input.model) return;
			const room = inner - (layout.used - cellWidth(modelText));
			modelText = truncate(shortModel ? input.model.short ?? input.model.text : input.model.text, Math.max(MODEL_MIN, room));
		},
		() => branch = "none",
		() => path = false
	];
	for (const step of steps) {
		if (layout.used <= inner) break;
		step();
		layout = compose();
	}
	if (layout.used > inner) {
		const spans = [];
		let used = 0;
		for (const part of layout.left) {
			const gap = spans.length > 0 ? ZONE_GAP : 0;
			if (width - inset - used - gap <= 0) break;
			if (spans.length > 0) spans.push({ text: " ".repeat(gap) });
			used += gap;
			for (const s of spansOf(part)) {
				const w = cellWidth(s.text);
				if (used + w <= width) {
					spans.push({
						...s,
						hit: part.action ? part.id : s.hit
					});
					used += w;
					continue;
				}
				const left = width - used;
				if (left > 0) spans.push({
					...s,
					text: truncate(s.text, left),
					hit: void 0
				});
				used = width;
				break;
			}
			if (used >= width) break;
		}
		return {
			spans: [{ text: " ".repeat(inset) }, ...spans],
			regions: []
		};
	}
	const spans = [{ text: " ".repeat(inset) }];
	const regions = [];
	const place = (parts, at) => {
		let x = at;
		parts.forEach((part, index) => {
			if (index > 0) {
				spans.push({ text: " ".repeat(ZONE_GAP) });
				x += ZONE_GAP;
			}
			const partWidth = cellWidth(part.text);
			const lit = part.action !== void 0 && part.id === hovered;
			for (const s of spansOf(part)) spans.push({
				...s,
				role: lit && s.role === "dim" ? "text" : s.role,
				bold: lit ? true : s.bold,
				hit: part.action ? part.id : s.hit
			});
			if (part.action) {
				const pad = part.hitPad ?? 0;
				regions.push({
					x0: x - pad,
					x1: x + partWidth + pad,
					id: part.id,
					action: part.action
				});
			}
			x += partWidth;
		});
		return x;
	};
	const leftEnd = place(layout.left, inset);
	const fill = Math.max(0, inner - layout.leftWidth - layout.rightWidth - (layout.git ? layout.gitGap + layout.gitWidth : 0));
	const rightStart = leftEnd + fill;
	if (fill > 0) spans.push({ text: " ".repeat(fill) });
	const rightEnd = place(layout.right, rightStart);
	if (layout.git) {
		const start = rightEnd + layout.gitGap;
		spans.push({ text: " ".repeat(layout.gitGap) });
		for (const s of spansOf(layout.git)) {
			const hit = s.hit ?? (layout.git.action ? layout.git.id : void 0);
			const lit = hit !== void 0 && hit === hovered;
			spans.push({
				...s,
				role: lit && s.role === "dim" ? "text" : s.role,
				bold: lit ? true : s.bold,
				hit
			});
		}
		if (layout.git.action) regions.push({
			x0: start,
			x1: start + layout.gitWidth,
			id: layout.git.id,
			action: layout.git.action
		});
	}
	spans.push({ text: " ".repeat(inset) });
	return {
		spans,
		regions: splitOverlaps(regions)
	};
};

// ../../packages/runtime/status/src/model-names.ts
/**
* Long, well-known lab names only; Qwen, GLM, Kimi, Nemotron and LongCat keep their catalogue
* names. Claude is redundant next to the spelled-out provider.
*/
const ALIAS_PATTERNS = [
	[/\bDeepSeek\b/gi, "DS"],
	[/\bMiniMax\b/gi, "MM"],
	[/\bClaude\s+/gi, ""]
];
/** The name as the catalogue spells it, e.g. `DeepSeek V4.1 Flash`. */
const modelName = (model) => (model.name || model.id).trim();
/** The name collapsed for a narrow line; the footer's second tier. */
const modelAlias = (model) => {
	let alias = modelName(model);
	for (const [pattern, replacement] of ALIAS_PATTERNS) alias = alias.replace(pattern, replacement);
	return alias.replace(/\s+/g, " ").trim() || modelName(model);
};

// ../../packages/runtime/status/src/notice.ts
/**
* What another plugin has to say in the footer's row: `docs 3`, `2 fixes ready`. In Claude Code the
* plugin publishes it as its own `footer` value in `$.state`, null while it has nothing to say, and
* goes on drawing its row above the prompt. The footer (`plugins/footer`) reads the value, draws it
* as a control and leaves that row out while it does, so without the footer, or on a surface or a
* width where it has no room, the row above the prompt stands. The two meet only here.
*/
/**
* The control `plugin`'s notice is, by the key the footer draws it under. That plugin answers a
* press on it (`ui.press`, matched to `FOOTER_PLUGIN`), so nothing is queued as a command.
*/
const noticeHit = (plugin) => `notice:${plugin}`;
const ROLES = [
	"dim",
	"success",
	"warning",
	"error"
];
/** The part a published value draws; none for null, no words, or a shape this does not know. */
function noticePart(plugin, value) {
	if (typeof value !== "object" || value === null) return void 0;
	const { text, role } = value;
	const words = typeof text === "string" ? sanitizeLabel(text) : "";
	if (!words) return void 0;
	const id = noticeHit(plugin);
	return {
		id,
		text: words,
		role: ROLES.includes(role) ? role : "dim",
		action: id
	};
}

// ../../packages/runtime/status/src/readings.ts
/** A fill at or above these is worth looking at. */
const WARN_PCT = 60;
const ERROR_PCT = 85;
/** Only a context fill worth acting on leaves the neutral colour. */
const contextRole = (percent) => percent !== void 0 && percent >= 85 ? "error" : percent !== void 0 && percent >= 60 ? "warning" : "dim";
/**
* The context reading: its share of the window, and the window itself dimmed after it. Absent when
* the host reports no percentage, since a `?` would read as a measurement that went wrong; the
* window is left out when the model declares none. `action` names what a click does, where the host
* has a control there.
*/
const contextPart = (percent, window = 0, action) => {
	if (percent === void 0 || percent === null || !Number.isFinite(percent)) return void 0;
	const share = Math.max(0, Math.min(100, percent));
	const pct = `${Math.floor(share)}%`;
	const rest = window > 0 ? ` / ${formatTokens(window)}` : "";
	return {
		id: "context",
		...action ? { action } : {},
		text: `${pct}${rest}`,
		spans: [{
			text: pct,
			role: contextRole(share)
		}, ...rest ? [{
			text: rest,
			role: "dim"
		}] : []]
	};
};
const EFFORT_GLYPH = "";
/** The effort level the session is reasoning at, as the chip both hosts draw it. */
const effortPart = (level, style = {}) => {
	const text = (level ?? "").trim();
	if (!text) return void 0;
	return {
		id: "effort",
		text: `${""} ${text}`,
		...style
	};
};

// ../../packages/runtime/status/src/words.ts
/** A hit rate under these is worth a word, and under the second an alarm. */
const CACHE_WARN_PCT = 90;
const CACHE_ERROR_PCT = 50;
/** `cache cold` or `cache N%`, only when the cache is no longer holding; otherwise nothing. */
const cacheWord = (reading) => {
	if (reading.isCold) return {
		id: "cache",
		text: "cache cold",
		role: "warning"
	};
	const hit = reading.hitPercent;
	if (hit === void 0 || !Number.isFinite(hit) || hit >= 90) return void 0;
	return {
		id: "cache",
		text: `cache ${Math.round(hit)}%`,
		role: hit < 50 ? "error" : "warning"
	};
};

// src/lib/row.ts
/**
* The row this mod draws where Claude puts its hint under the prompt: pi's footer, part for part,
* over the data a Claude mod is actually given.
*
* What pi's footer has, and what this row draws from the same shared code:
*
* | pi | here | from |
* | --- | --- | --- |
* | provider | the machine's profile badge, when one is configured | `$CLAUDE_FOOTER_CONFIG` |
* | model (bold, dim) | the same, and nothing when the host has not said yet | `$.session.model()`, and `turn.step`'s `e.model` |
* | effort chip (`⚡ medium`) | the same | `turn.step`'s `e.effort`; no other API reports it |
* | extension statuses | the notices of docfix, spellfix and notes, each a control | the `footer` value each publishes in `$.state` |
* | cache alarm | `cache cold` when the prompt cache has expired, and the plan's rate-limit windows, when a machine configures a threshold | `$.session.usage().promptCache` and `.rateLimits`, `session.measure`'s |
* | context (`42% / 200k`) | the same | `$.session.usage().context` |
* | cost | the same, once something is spent | `$.session.usage().cost`, an estimate |
* | speed | absent | no reading is exposed |
* | path, dimmed to its last segment | the same | `$.session.cwd()` and `$HOME` |
* | branch: its glyph, dirty mark, operation, conflicts and upstream | the same | `gatherGit` (`git status`) |
* | pull-request glyph | the same | one `gh pr view` per branch, again when its upstream changes, and after a `gh pr` command |
* | pull-request checks: done over total (led by `✗` and the failed count once one failed), then `✓`, or `✗` and the count, a control of its own | the same | one held `gh pr checks --watch` at a time, restarted after a push, a branch switch or a `gh pr` command |
*
* Nothing is filled in for a gap: a reading the host did not report is left out, never drawn as a
* zero, and a model the host has not named yet is left out too rather than drawn as `no model` — the
* first frame of a session arrives before the host has answered. Fast mode is a figure the mods API
* does not report at all, so the row never says it, whatever a configuration asks for; the owner
* chose that over a second row built to carry it (see `./plan.ts` for the rest of the machine's
* words, which are the plan's windows and the profile badge). The words, the colours and the order
* in which a narrow row gives them away are the shared ones (`@agents/status`), so a Claude row and
* pi's footer say the same thing at the same width.
*
* The controls are pi's too, each on the part pi puts it on, and each one the canonical command
* rather than a copy of a menu: the model on the model picker, the effort on the effort picker, the
* checkout on `/open`, the branch on `/git`.
*/
/**
* The address of each control. The layout carries a part's `id` as the hit (`hit: part.action ?
* part.id : …`), so these are the parts' own ids — which is also what pi's footer presses by.
*/
const HIT_MODEL = "model";
const HIT_EFFORT = "effort";
const HIT_OPEN = "path";
const HIT_GIT = "branch";
/** The checks' mark, a control of its own inside the branch block when it has an address to open. */
const HIT_CHECKS = "checks";
/** The plugins whose notice `row` has room for: their own rows above the prompt are left out. */
const drawnNotices = (row, notices) => new Set(Object.keys(notices).filter((plugin) => row.regions.some((r) => r.id === noticeHit(plugin))));
/**
* The parts, in pi's order: what is answering on the left, then the readings, the checkout and its
* branch on the right. The model keeps pi's own emphasis — bold, in the neutral role — and the
* effort chip wears the neutral one too, since Claude has no colour of its own for a level.
*
* `config` is the machine's own document, and adds the profile badge where a provider would lead and
* the plan's windows among the alarms; the neutral document adds neither, which is the row everyone
* gets. No reading is passed for fast mode, because the mods API reports none: the shared words draw
* it only where a host says the session is in it.
*/
function footerParts(host, config = NEUTRAL_PLAN, published = {}) {
	const notices = Object.entries(published).flatMap(([plugin, value]) => noticePart(plugin, value) ?? []);
	const folder = host.cwd ? splitPath(host.cwd, host.home) : void 0;
	const git = host.git ?? null;
	const name = sanitizeLabel(host.model);
	const effort = effortPart(host.effort, {
		role: "dim",
		action: HIT_EFFORT
	});
	const context = contextPart(host.context?.percent, host.context?.window ?? 0);
	const plan = planParts(config, { limits: host.limits });
	const cache = cacheWord({ isCold: host.cacheCold });
	const path = folder ? {
		id: "path",
		text: folder.parent + folder.name,
		short: folder.name,
		role: "text",
		spans: [{
			text: folder.parent,
			role: "dim"
		}, {
			text: folder.name,
			role: "text"
		}],
		action: HIT_OPEN
	} : void 0;
	return {
		...plan.profile ? { provider: plan.profile } : {},
		...name ? { model: {
			id: "model",
			text: name,
			short: sanitizeLabel(modelAlias({ id: host.model })),
			role: "dim",
			bold: true,
			action: HIT_MODEL
		} } : {},
		...effort ? { effort } : {},
		...notices.length > 0 ? { notices } : {},
		...plan.statuses.length > 0 ? { statuses: plan.statuses } : {},
		...cache || plan.alarms.length > 0 ? { alarms: [...cache ? [cache] : [], ...plan.alarms] } : {},
		...context ? { readings: [context] } : {},
		...host.costUsd !== void 0 && host.costUsd > 0 ? { cost: {
			id: "cost",
			text: formatCost(host.costUsd)
		} } : {},
		...path ? { path } : {},
		git: (mode) => {
			const hit = checksAddress(host.checks, host.pr) !== void 0 ? HIT_CHECKS : void 0;
			const part = host.cwd ? branchPart(git, host.pr ?? null, mode, folderName(host.cwd), host.checks, hit) : null;
			return part ? {
				...part,
				action: HIT_GIT
			} : null;
		}
	};
}
/** The row at `width` cells: its spans, and the cells each control sits on. */
const footerRow = (host, width, config = NEUTRAL_PLAN, notices = {}) => layoutFooter(Math.max(1, width), footerParts(host, config, notices), void 0, 0);

// src/claude.tsx
/** How often the row's own readings are read again, in milliseconds: a branch moves without a turn. */
const POLL_MS = 2e3;
/**
* How long before a reading the host refused is asked for again, in milliseconds. A frame comes
* often (a keystroke in the prompt is one), and none of them may become a request of its own.
*/
const RETRY_MS = 1e3;
/** The command each control runs, by the part id the layout carries: pi's own map, Claude's names. */
const COMMAND_OF = {
	[HIT_MODEL]: "model",
	[HIT_EFFORT]: "effort",
	[HIT_OPEN]: "open",
	[HIT_GIT]: "git"
};
/** What the row says. The model and the home do not change with a turn; the readings do. */
let host = {
	model: "",
	cwd: "",
	home: ""
};
/** Replaces `host` through `mutate` and reports whether its serialized snapshot changed. */
function updateHost(mutate) {
	const before = JSON.stringify(host);
	host = mutate(host);
	return JSON.stringify(host) !== before;
}
/** The machine's own words: neutral until its document has been read. */
let plan = NEUTRAL_PLAN;
let timer;
/** Whether the model and the checkout have answered: before that a row is worth asking again for. */
let ready = false;
/** The one load in flight, shared by every caller, so a frame never starts a second. */
let loading;
/**
* When the model and the checkout were last asked for, to keep a redrawing row from asking again;
* undefined until the first ask, which is never throttled.
*/
let askedAt;
/** Whether a periodic poll tick is already in flight. */
let polling = false;
/** Incremented when a conversation ends, so an in-flight usage read cannot restore stale figures. */
let conversationGen = 0;
/** The session's one `gh pr checks --watch`, made by `watching` at the first event. */
let watch;
/** What the last pull request lookup was made for and said, handed back so a branch is asked once. */
let prMemory;
/** The lookups, one at a time, so a second sees what the first learned and asks nothing twice. */
let prQueue = Promise.resolve();
/** The git directory the last reading found, and the folder it was for; handed back to spare asking. */
let gitDirOf;
/** The readings the host has refused, so one failure is one line in the debug log, not a stream. */
const refused = /* @__PURE__ */ new Set();
/** One reading, and whether the host answered: a refusal keeps what was known and is not a value. */
async function ask($, what, read, kept) {
	try {
		const value = await read();
		refused.delete(what);
		return {
			value,
			read: true
		};
	} catch (error) {
		if (!refused.has(what)) {
			refused.add(what);
			$.ui.log(`footer: ${what} refused: ${String(error)}`, { to: "debug" });
		}
		return {
			value: kept,
			read: false
		};
	}
}
/** The context window's share and its window, from either of the host's two readings of them. */
const contextOf = (context) => {
	if (context.percent === void 0) return context.window > 0 ? { window: context.window } : void 0;
	return {
		percent: context.percent,
		window: context.window
	};
};
/**
* What the plugins that publish a notice say now (`@agents/status/notice.ts`). Read while a site
* draws, each read draws that site again when its plugin writes another. One entry per plugin,
* spelled out: `claude plugin validate` lists what a mod reads by its literals, which `types.d.ts`
* declares.
*/
async function readNotices($) {
	const [docfix, spellfix, notes] = await Promise.all([
		$.state.get({
			plugin: "docfix",
			key: "footer"
		}),
		$.state.get({
			plugin: "spellfix",
			key: "footer"
		}),
		$.state.get({
			plugin: "notes",
			key: "footer"
		})
	]);
	return {
		docfix: docfix.value,
		spellfix: spellfix.value,
		notes: notes.value
	};
}
/** The columns the engine last gave the row, as the ruler under it measured them. */
let measured;
/**
* The cells the row has: what the window an event measured leaves, or fewer where something beside
* the prompt took some. Only the terminal takes them from the footer.
*/
const rowColumns = (surface, viewport) => {
	const room = Math.max(20, (viewport?.columns ?? 120) - 4);
	return surface === "terminal" && measured !== void 0 ? Math.min(room, measured) : room;
};
/** Whether the prompt cache has lapsed; undefined (not false) before the first response. */
const cacheCold = (cache) => cache === void 0 ? void 0 : !cache.isWarm;
/**
* The model, the checkout and the person's home: what the row needs before it says anything it
* would have to take back. `seed` is the session's own directory, which the `session.start` event
* carries and the call answers, so the first frame after startup has a checkout to draw.
*/
async function loadEssentials($, seed) {
	if (seed !== void 0 && seed !== "" && host.cwd === "") updateHost((prev) => ({
		...prev,
		cwd: seed
	}));
	const [model, cwd, home] = await Promise.all([
		ask($, "session.model", () => $.session.model(), host.model),
		ask($, "session.cwd", () => $.session.cwd(), host.cwd),
		ask($, "env.get(HOME)", () => $.env.get("HOME").then((value) => value ?? host.home), host.home)
	]);
	const moved = cwd.read && cwd.value !== "" && host.cwd !== "" && cwd.value !== host.cwd;
	if (moved) {
		watch?.dispose();
		prMemory = void 0;
		gitDirOf = void 0;
	}
	updateHost((prev) => {
		const base = moved ? withoutChecks(withoutPr(prev)) : { ...prev };
		if (moved) delete base.git;
		return {
			...base,
			model: model.value,
			cwd: cwd.value,
			home: home.value
		};
	});
	ready = model.read && cwd.read;
}
/**
* The session's directory, asked again: EnterWorktree, ExitWorktree and `/cd` move it without a
* `session.start`. A new checkout drops the old one's branch, pull request, checks and watch, so
* moving to another checkout (even on the same branch name) starts fresh. Only from the timer or a
* main-loop hook: in a subagent's hook the call answers the subagent's own directory.
*/
async function loadCwd($) {
	const cwd = await ask($, "session.cwd", () => $.session.cwd(), host.cwd);
	if (!cwd.read || cwd.value === "" || cwd.value === host.cwd) return;
	watch?.dispose();
	updateHost((prev) => {
		const moved = withoutChecks(withoutPr({
			...prev,
			cwd: cwd.value
		}));
		delete moved.git;
		return moved;
	});
	prMemory = void 0;
	gitDirOf = void 0;
}
/**
* The checkout read again after the session may have moved, and the row redrawn if it did. It never
* throws: the tool's own result is not the row's to hold up.
*/
async function followSession($) {
	try {
		await redrawIfChanged($, async () => {
			await loadCwd($);
			await loadGit($);
		});
		sendWatch($, {
			kind: "git",
			...gitReading()
		});
		refreshPr($);
	} catch (error) {
		$.ui.log(`footer: following the session: ${String(error)}`, { to: "debug" });
	}
}
/** Writes a usage report into `host`, clearing stale `costUsd` when no cost ledger is present. */
function applyUsage(value) {
	const context = contextOf(value.context);
	const limits = planWindows(value.rateLimits);
	return updateHost((prev) => {
		const next = {
			...prev,
			context,
			limits,
			cacheCold: cacheCold(value.promptCache)
		};
		if (value.cost) next.costUsd = value.cost.usd;
		else delete next.costUsd;
		return next;
	});
}
/**
* The context window's share, what the session has spent, and the plan's windows, as `/cost` totals
* them and the status line has them.
*/
async function loadReadings($) {
	const gen = conversationGen;
	const usage = await ask($, "session.usage", () => $.session.usage(), void 0);
	if (!usage.read || usage.value === void 0 || gen !== conversationGen) return;
	applyUsage(usage.value);
}
/** The files under `.git`, as the engine reads them; one it refuses is a file that is not there. */
const engineFiles = ($) => ({
	exists: (path) => $.fs.exists(path).catch(() => false),
	read: (path) => $.fs.read(path).catch(() => "")
});
/**
* The checkout's git state, as pi's footer polls it: branch, dirty mark, operation. A git that did
* not answer leaves the last state; a folder that is no repository has none.
*/
async function loadGit($) {
	if (!host.cwd) return;
	const cwd = host.cwd;
	const known = gitDirOf?.cwd === cwd ? gitDirOf.dir : void 0;
	const reading = await gatherGit(engineHost($).run, cwd, {
		files: engineFiles($),
		...known ? { gitDir: known } : {}
	});
	if (host.cwd !== cwd) return;
	gitDirOf = reading.kind === "repo" && reading.gitDir ? {
		cwd,
		dir: reading.gitDir
	} : void 0;
	if (reading.kind === "silent") return;
	if (reading.kind === "repo") updateHost((prev) => ({
		...prev,
		git: reading.state
	}));
	else updateHost((prev) => {
		const rest = { ...prev };
		delete rest.git;
		return rest;
	});
}
/**
* The checkout as the watch reads it: its branch, and the commit its upstream holds once nothing is
* ahead of it, which is what a push changes.
*/
function gitReading() {
	const state = host.git;
	if (!state) return {
		branch: null,
		pushed: null
	};
	return {
		branch: state.detached ? null : state.branch,
		pushed: pushedCommit(state)
	};
}
/**
* Hands the watch one event, from a hook or the clock tick, never from a frame. `createChecksWatch`
* (`lib/checks-watch.ts`) does what `stepWatch` answers in its order: the held child closed, the
* old branch's checks forgotten, a child started, and the wait set for another try of one that
* failed. What it leaves to this half (`watchStep`) is the pull request: a new branch's is not the
* old one's, and a command's is looked up again.
*/
function sendWatch($, event) {
	if (!host.cwd) return;
	watching($).feed(event, host.cwd);
}
/** The session's one watch, made at the first event: a reload starts afresh, as the engine ended the old child. */
function watching($) {
	watch ??= createChecksWatch({
		changed: () => void showChecks($),
		start: (argv, cwd) => engineChild($, argv, cwd),
		log: (message) => $.ui.log(`footer: ${message}`, { to: "debug" }),
		later: (ms, fn) => {
			const wait = $.clock.after(ms, fn);
			return () => wait.cancel();
		},
		onStep: (step, event) => watchStep($, step, event)
	});
	return watch;
}
/** What a step of the watch means for the pull request. */
function watchStep($, step, event) {
	if (step.view && event.kind === "git") {
		host = withoutPr(host);
		$.ui.invalidate("ui.render");
	}
	if (step.view && event.kind === "command") refreshPr($, true);
}
/** Puts the watch's checks in the row's readings, and asks for the frame when they differ. */
async function showChecks($) {
	if (updateHost((prev) => watch?.checks ? {
		...prev,
		checks: watch.checks
	} : withoutChecks(prev))) await $.ui.invalidate("ui.render");
}
/** The snapshot without one of its readings: absent, not undefined, so a comparison sees no change. */
const without = (snapshot, key) => {
	const rest = { ...snapshot };
	delete rest[key];
	return rest;
};
const withoutChecks = (snapshot) => without(snapshot, "checks");
const withoutPr = (snapshot) => without(snapshot, "pr");
/**
* The branch's pull request, for its glyph and for the checks page a press opens: one `gh pr view`
* per branch, again when its upstream changes (a first push from another terminal), and after each
* `gh pr` command (`force`). A `gh` that is missing or fails leaves the glyph as it was.
*/
function refreshPr($, force = false) {
	prQueue = prQueue.then(async () => {
		const state = host.git;
		const cwd = host.cwd;
		if (!state || !cwd) {
			prMemory = void 0;
			if (host.pr) {
				host = withoutPr(host);
				await $.ui.invalidate("ui.render");
			}
			return;
		}
		const lookup = await lookupPr(engineHost($).run, cwd, state, prMemory, { force });
		if (host.cwd !== cwd || !lookupIsCurrent(lookup, host.git)) return;
		prMemory = lookup;
		if (JSON.stringify(lookup.pr ?? void 0) === JSON.stringify(host.pr)) return;
		host = lookup.pr ? {
			...host,
			pr: lookup.pr
		} : withoutPr(host);
		await $.ui.invalidate("ui.render");
	}).catch((error) => {
		$.ui.log(`footer: gh pr view: ${String(error)}`, { to: "debug" });
	});
	return prQueue;
}
/**
* Opens what the checks' mark points at — the first failing check, else the pull request's checks
* page — with the one detached opener `@agents/launch` builds, so the mod never waits on a browser
* and no second program runs after one fails. The address is one argument and no shell is used.
* Only an address `checksAddress` passes (`https:`, plain printable ASCII) is ever handed over.
*/
function openChecks($) {
	const url = checksAddress(host.checks, host.pr);
	if (!url) return;
	(async () => {
		try {
			const platform = await engineHost($).platform();
			if (!platform) throw new Error("the platform could not be asked");
			const argv = opener(url, platform);
			if (argv) await $.process.run(argv, { timeoutMs: 5e3 });
		} catch (error) {
			$.ui.log(`footer: could not open ${url}: ${String(error)}`, { to: "debug" });
		}
	})();
}
/**
* What the row is drawn from, asked for once and shared: a session's first frame comes before
* `session.start` has read anything (probed on 2.1.335, see the header), so the drawing asks too, and waits
* for the answer it asked for — a few mods API calls, which the engine does not count against a
* hook's time. Every frame after the first draws from what is kept.
*
* This never runs git: a frame cannot start a process, so the checkout's branch is left to
* `session.start`, the timer and the turns. A refused reading is asked for again, but not more
* often than once `RETRY_MS`.
*/
async function ensureHost($, opts = {}) {
	if (ready && !opts.force) return;
	if (loading) return loading;
	if (!opts.force) {
		const now = await $.clock.now().catch(() => void 0);
		if (now !== void 0 && askedAt !== void 0 && now - askedAt < RETRY_MS) return;
		if (now !== void 0) askedAt = now;
	}
	loading = loadEssentials($, opts.seed).finally(() => {
		loading = void 0;
	});
	return loading;
}
/** Runs one reading, and asks for the frame again when what the row says has changed. */
async function redrawIfChanged($, load) {
	const before = JSON.stringify(host);
	await load();
	if (JSON.stringify(host) !== before) await $.ui.invalidate("ui.render");
}
/**
* One poll of everything that moves without a turn: the readings, the checkout, and a retry. An
* empty answer for the model or the checkout is asked for again from here: a host can answer
* before it knows either, and a row that kept the first empty word would say nothing until a turn.
* The directory is asked every poll, and before git, which reads in it.
*/
async function refresh($) {
	await (!ready || host.model === "" || host.cwd === "" ? loadEssentials($) : loadCwd($));
	await Promise.all([loadReadings($), loadGit($)]);
	sendWatch($, {
		kind: "git",
		...gitReading()
	});
	refreshPr($);
}
/**
* The machine's own words, from the file `$CLAUDE_FOOTER_CONFIG` names. Read once a
* session and never in a frame; a document that does not parse costs the word it configures, and
* the debug log says what was refused.
*/
async function loadPlan($) {
	const file = await $.env.get("CLAUDE_FOOTER_CONFIG").then((value) => value ? value : void 0).catch(() => void 0);
	if (!file) return;
	const text = await $.fs.read(file, { length: PLAN_MAX_BYTES }).catch((error) => {
		$.ui.log(`footer: cannot read ${file}: ${String(error)}`, { to: "debug" });
	});
	if (text === void 0) return;
	const read = readPlanConfig(text);
	plan = read.config;
	for (const problem of read.problems) $.ui.log(`footer: ${file} ${problem.where || "document"}: ${problem.problem}`, { to: "debug" });
}
/**
* Forgets what belonged to the conversation that just ended. `/clear`, `/resume` and `/branch` end
* one and start another without a `session.start`, and only a turn reports the effort it asks for,
* so a level kept here would be the last conversation's until the new one sends its first request.
* The checkout and the model are the process's, not the conversation's, and stay — but the host is
* asked for them again, since a resumed conversation can be another checkout. The plan is the
* account's and stays too.
*/
async function forgetConversation($) {
	conversationGen += 1;
	host = {
		model: host.model,
		cwd: host.cwd,
		home: host.home,
		...host.git ? { git: host.git } : {},
		...host.checks ? { checks: host.checks } : {},
		...host.pr ? { pr: host.pr } : {},
		...host.limits ? { limits: host.limits } : {}
	};
	ready = false;
	await $.ui.invalidate("ui.render");
}
/**
* Runs one canonical command, as pi's controls invoke the plugin that owns the experience.
*
* Not awaited: a picker stays open until the person answers it, which is past the press's own
* budget, and `$.command.run` resolves when the command finishes. The engine keeps the prompt's
* draft across both a picker and a pane (measured), so nothing is saved or put back around it.
*/
function runCanonical($, hit) {
	if (hit === "checks") return openChecks($);
	const command = COMMAND_OF[hit];
	if (!command) return;
	$.command.run({ command }).catch((error) => {
		$.ui.log(`footer: /${command} refused: ${String(error)}`, { to: "debug" });
	});
}
const register = (on) => {
	on("session.end", async ($, e, next) => {
		await forgetConversation($);
		return next(e);
	});
	on("session.start", async ($, e, next) => {
		await loadPlan($);
		await ensureHost($, {
			seed: e.cwd,
			force: true
		});
		await Promise.all([loadReadings($), loadGit($)]);
		sendWatch($, {
			kind: "git",
			...gitReading()
		});
		refreshPr($);
		await $.ui.invalidate("ui.render");
		timer?.cancel();
		const every = Number(await $.env.get("CLAUDE_FOOTER_POLL_MS").catch(() => void 0));
		const interval = Number.isFinite(every) && every > 0 ? every : POLL_MS;
		timer = $.clock.every(interval, async () => {
			if (polling) return;
			polling = true;
			try {
				await redrawIfChanged($, () => refresh($));
			} finally {
				polling = false;
			}
		});
		return next(e);
	});
	on("turn.start", async ($, e, next) => {
		await redrawIfChanged($, () => loadReadings($));
		return next(e);
	});
	on("turn.step", async function* ($, e, next) {
		if (e.agentId) return yield* next(e);
		const gen = conversationGen;
		const model = e.model;
		const effort = e.effort;
		const result = yield* next(e);
		if (gen !== conversationGen) return result;
		host = {
			...host,
			...model ? { model } : {},
			...typeof effort === "string" && effort ? { effort } : {}
		};
		ready = true;
		await loadReadings($);
		await $.ui.invalidate("ui.render");
		return result;
	});
	on("tool.call", { tool: "Bash" }, async ($, e, next) => {
		const result = await next(e);
		if (typeof e.command === "string" && PR_COMMAND.test(e.command)) {
			await loadGit($);
			sendWatch($, {
				kind: "command",
				...gitReading()
			});
		}
		return result;
	});
	on("tool.call", { tool: "EnterWorktree" }, async ($, e, next) => {
		const result = await next(e);
		if (!e.agentId) await followSession($);
		return result;
	});
	on("tool.call", { tool: "ExitWorktree" }, async ($, e, next) => {
		const result = await next(e);
		if (!e.agentId) await followSession($);
		return result;
	});
	on("turn.complete", async ($, e, next) => {
		await Promise.all([loadReadings($), loadGit($)]);
		await $.ui.invalidate("ui.render");
		return next(e);
	});
	on("session.measure", async ($, e, next) => {
		if (applyUsage(e)) await $.ui.invalidate("ui.render");
		return next(e);
	});
	on("config.set", async ($, e, next) => {
		const written = await next(e);
		if (e.key === "model") await ensureHost($, { force: true });
		await $.ui.invalidate("ui.render");
		return written;
	});
	on("ui.render", {
		component: "AbovePromptList",
		plugin: "*"
	}, async ($, e, next) => {
		if (e.surface === "vscode" || e.props.hasSurvey) return next(e);
		const notices = await readNotices($);
		const row = footerRow(host, rowColumns(e.surface, e.viewport), plan, notices);
		return next(withoutRowsOf(e, drawnNotices(row, notices)));
	});
	on("ui.message", async ($, e, next) => {
		const columns = measuredWidthOf(e);
		if (columns !== void 0 && columns !== measured) {
			measured = columns;
			await $.ui.invalidate("ui.render");
		}
		return next(e);
	});
	on("ui.render", { component: "PromptHint" }, async ($, e, next) => {
		if (!ready) await ensureHost($);
		const columns = rowColumns(e.surface, e.viewport);
		const row = footerRow(host, columns, plan, await readNotices($));
		const theirs = await next(e);
		const paintOpts = {
			press: (hit) => runCanonical($, hit),
			width: columns
		};
		if (e.surface === "terminal") {
			const els = $.ui.resolve(e);
			const line = paintLines(els, [{ spans: row.spans }], paintOpts);
			return stack(els, theirs, ruler(els, measured, line));
		}
		const els = $.ui.resolve(e);
		const line = paintLines(els, [{ spans: row.spans }], paintOpts);
		return stack(els, theirs, line);
	});
};

export { register };