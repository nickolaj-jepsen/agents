import { CustomEditor } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { homedir } from "node:os";

// src/lib/frame.ts
const liveFrame = (mode, hasUI) => mode === "tui" && hasUI;

// ../../packages/runtime/status/src/app-action.ts
/**
* `find` looks the handler of an action up (the editor's own, or the focused component's); `prefix`
* names the plugin in the notice. `hint` is pi's default key, or the sentence to print for an action
* pi binds no key to.
*/
const appActionFor = (find, prefix) => (id, hint) => (ctx) => {
	const handler = find(id);
	if (handler) handler();
	else ctx.ui.notify(`${prefix}: ${hint}`, "info");
};

// src/pi/actions.ts
/**
* Runs one of pi's own keybinding actions, or says what to press when the editor has none: `hint`
* is pi's default key, or the sentence to print for an action pi binds no key to.
*/
const keyAction = (state, id, hint) => appActionFor((key) => state.editor?.actionHandlers.get(key), "prompt-frame")(id, hint);
const createActions = (state) => ({
	tools: ((ctx) => ctx.ui.setToolsExpanded(!ctx.ui.getToolsExpanded())),
	thinking: keyAction(state, "app.thinking.toggle", "press ctrl+t"),
	tree: keyAction(state, "app.session.tree", "pi binds no key to its session tree here")
});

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

// ../../packages/ui/core/src/paint/pi.ts
const ROLE = {
	text: "text",
	dim: "dim",
	accent: "accent",
	success: "success",
	warning: "warning",
	error: "error",
	code: "mdCode",
	link: "mdLink",
	border: "borderMuted",
	plan: "syntaxType",
	edits: "syntaxKeyword"
};
/** One span in the theme: a span with no role keeps the terminal's own colour. */
function paintSpan(theme, s) {
	let out = s.role ? theme.fg(ROLE[s.role], s.text) : s.text;
	if (s.bold) out = theme.bold(out);
	if (s.italic) out = theme.italic(out);
	if (s.underline) out = theme.underline(out);
	if (s.inverse) out = theme.inverse(out);
	return out;
}
const paintSpans = (theme, spans) => spans.map((s) => paintSpan(theme, s)).join("");
/** Cells a painted row takes, by pi's measure. */
const paintedWidth = (text) => visibleWidth(text);

// ../../packages/runtime/status/src/line.ts
/** The spans a part draws, with its own style when it gives no spans of its own. */
const spansOf = (part) => part.spans && part.spans.map((s) => s.text).join("") === part.text ? part.spans : [{
	text: part.text,
	role: part.role,
	bold: part.bold
}];
/** The control at cell `x`, if a row has one there. */
const regionAt = (regions, x) => {
	for (const region of regions) if (x >= region.x0 && x < region.x1) return region;
};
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

// src/pi/border.ts
/**
* The top border of the editor: the session's label, pi's scroll hint, the state word, pi's working
* spinner in front of them, and the measurements on the right. A retry, a compaction or a branch
* summary takes the label's slot, as pi draws them, with the countdown and the key that cancels it.
*
* It is handed the width, the editor's own border painter (pi keys it to the thinking level) and
* pi's status, and answers with one line and where its controls sit, so nothing here reads the
* screen.
*/
const MIN_LABEL_ROOM = 14;
const createBorder = (state, label) => {
	/** One part of the row, painted; the part the pointer is on is lit. */
	const paintPart = (part) => {
		const theme = state.ctx?.ui.theme;
		if (!theme) return part.text;
		const lit = part.action !== void 0 && part.id === state.hover;
		return paintSpans(theme, spansOf(part).map((span) => lit ? {
			...span,
			role: span.role === void 0 || span.role === "dim" ? "text" : span.role,
			bold: true
		} : span));
	};
	/**
	* One continuous line, inset like the footer's text: the leading and trailing dashes stand in
	* for its padding, and the measurements are separated by the same dashes instead of dots, so the
	* row reads as the top of the input box.
	*/
	const drawTop = (width, hidden, border, status, levels) => {
		const ctx = state.ctx;
		if (!ctx || width <= 0) return {
			line: border("─".repeat(Math.max(0, width))),
			regions: [],
			drawn: []
		};
		const theme = ctx.ui.theme;
		const name = label.current()?.text ?? "";
		const stateText = label.stateWord(ctx) || void 0;
		const hint = hidden > 0 ? ` ↑${hidden}` : "";
		const hintPainted = hint ? paintSpans(theme, [{
			text: hint,
			role: "dim"
		}]) : "";
		const statePart = stateText ? [{
			id: "state",
			text: stateText,
			role: stateText === "failed" ? "error" : "warning"
		}] : [];
		const rows = [...levels.map((level) => [...statePart, ...level]), statePart];
		if (statePart.length > 0) rows.push([]);
		const message = status && status.kind !== "working" ? status : void 0;
		const lead = status?.kind === "working" ? `${border("──")} ${status.renderSpinnerInBorder(width)} ` : border("── ");
		const leadWidth = status?.kind === "working" ? 4 + paintedWidth(status.renderSpinnerInBorder(width)) : 3;
		const separator = border(" ── ");
		const SEPARATOR_WIDTH = 4;
		const TAIL_WIDTH = 3;
		const tail = border(" ──");
		for (const row of rows) {
			const parts = row.filter((part) => part.text !== "");
			const right = parts.length > 0 ? ` ${parts.map((part) => paintPart(part)).join(separator)}${tail}` : "";
			const rightWidth = parts.length > 0 ? 1 + parts.reduce((sum, part, i) => sum + (i === 0 ? 0 : SEPARATOR_WIDTH) + cellWidth(part.text), 0) + TAIL_WIDTH : 0;
			const room = width - leadWidth - cellWidth(hint) - 2 - rightWidth;
			if (room < MIN_LABEL_ROOM) continue;
			const controls = [];
			let column = 1;
			parts.forEach((part, index) => {
				if (index > 0) column += SEPARATOR_WIDTH;
				const partWidth = cellWidth(part.text);
				if (part.action) {
					const pad = part.hitPad ?? 0;
					controls.push({
						x0: column - pad,
						x1: column + partWidth + pad,
						id: part.id,
						action: part.action
					});
				}
				column += partWidth;
			});
			const shown = name ? truncate(name, room) : "";
			const left = message ? `${lead}${message.renderInBorder(room)}${hintPainted} ` : `${lead}${border(shown)}${hintPainted}${name ? " " : ""}`;
			const fill = Math.max(0, width - paintedWidth(left) - rightWidth);
			const rightStart = paintedWidth(left) + fill;
			return {
				line: left + (fill > 0 ? border("─".repeat(fill)) : "") + right,
				regions: splitOverlaps(controls.map((control) => ({
					...control,
					x0: rightStart + control.x0,
					x1: rightStart + control.x1
				}))),
				drawn: parts.map((part) => part.id)
			};
		}
		return {
			line: border("─".repeat(width)),
			regions: [],
			drawn: []
		};
	};
	return { drawTop };
};

// src/pi/editor.ts
/**
* pi's editor with the frame's top border and the decorators' styling. It draws plainly once its
* session has ended, and tells the bridge about every edit, so a feature like spellfix can check
* the draft as it is written.
*
* The border is also where the frame's mouse controls are: a click on a chip or the context pill
* is the keystroke that does the same, and everything else on the editor — click-to-place-cursor
* included — stays pi's.
*/
/** pi's editor with the frame's top border and the decorators' styling. */
var PromptEditor = class extends CustomEditor {
	chrome;
	painters;
	hooks;
	controls;
	status;
	topRegions = [];
	constructor(tui, theme, keybindings, chrome, painters, hooks, controls) {
		super(tui, theme, keybindings, { embedWorkingStatus: true });
		this.chrome = chrome;
		this.painters = painters;
		this.hooks = hooks;
		this.controls = controls;
		hooks.attach(this);
	}
	setWorkingStatusIndicator(indicator) {
		this.status = indicator;
		super.setWorkingStatusIndicator(indicator);
	}
	renderTopBorder(width, hidden) {
		if (!this.chrome.live || width <= 0) return super.renderTopBorder(width, hidden);
		const top = this.painters.top(width, hidden, (text) => this.borderColor(text), this.status);
		this.topRegions = top.regions;
		return top.line;
	}
	render(width) {
		const lines = super.render(width);
		if (!this.chrome.live) return lines;
		for (let i = 1; i < lines.length; i++) lines[i] = this.hooks.decorateLine(lines[i]);
		return lines;
	}
	handleInput(data) {
		super.handleInput(data);
		this.hooks.edited(this);
	}
	setText(text) {
		super.setText(text);
		this.hooks.edited(this);
	}
	insertTextAtCursor(text) {
		super.insertTextAtCursor(text);
		this.hooks.edited(this);
	}
	handleMouse(event) {
		if (event.type === "move") {
			this.chrome.setHover(event.y === 0 ? regionAt(this.topRegions, event.x)?.id : void 0);
			return super.handleMouse(event);
		}
		if (event.y === 0) {
			const region = event.button === "left" && !event.alt && !event.shift && !event.ctrl ? regionAt(this.topRegions, event.x) : void 0;
			const ctx = this.chrome.ctx;
			const action = region && ctx ? this.controls[region.action] : void 0;
			if (ctx && action) {
				Promise.resolve().then(() => action(ctx)).catch((error) => ctx.ui.notify(`prompt-frame: ${String(error)}`, "error"));
				return { handled: true };
			}
		}
		return super.handleMouse(event);
	}
	replaceText(text) {
		const self = this;
		const pastes = new Map(self.pastes);
		const counter = self.pasteCounter;
		this.setText(text);
		for (const [id, paste] of pastes) self.pastes.set(id, paste);
		self.pasteCounter = counter;
	}
	requestRender() {
		this.tui.requestRender();
	}
};

// src/pi/editor-hooks.ts
const createEditorHooks = () => {
	const decorators = [];
	let current;
	return {
		add: (decorator) => {
			decorators.push(decorator);
		},
		/**
		* The editor on screen now, or undefined once its session has ended: pi builds a fresh one for
		* every session, and a decorator must not reach through the one that is gone.
		*/
		attach: (draft) => {
			current = draft;
		},
		current: () => current,
		decorateLine: (line) => decorators.reduce((drawn, d) => d.decorateLine?.(drawn) ?? drawn, line),
		edited: (draft) => {
			for (const d of decorators) d.onEdit?.(draft);
		}
	};
};
/** Carries the bridge; a listener is handed the publisher's own object. */
const EDITOR_HOOKS_OFFER = "fireproof:editor-hooks:offer";
/** Emitted at session start by a listener that may have missed the offer. */
const EDITOR_HOOKS_REQUEST = "fireproof:editor-hooks:request";
/**
* Offers the editor's hooks to the other packages, and again whenever one asks: packages load in
* an order neither side controls, and an offer a listener was not yet there for would otherwise
* leave it without the underlines.
*/
const publishEditorHooks = (pi, hooks) => {
	const bridge = {
		add: hooks.add,
		current: hooks.current
	};
	pi.events.on(EDITOR_HOOKS_REQUEST, () => pi.events.emit(EDITOR_HOOKS_OFFER, bridge));
	pi.on("session_start", () => pi.events.emit(EDITOR_HOOKS_OFFER, bridge));
};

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
/** A coarse age: minutes, hours up to two days, then days; `fresh` under a minute. */
const formatAge = (ms, fresh) => {
	const minutes = Math.floor(ms / 6e4);
	if (minutes < 1) return fresh;
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	return hours < 48 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
};
/**
* A path segment as a row may show it. A directory can be called anything — a `\u001b[2J` that clears
* the screen, a newline that breaks the row in two — and this is display only: the path a command
* runs git in, and the folder a branch is compared with, are never this one.
*/
const displaySegment = (segment) => segment.replace(TERMINAL_SEQUENCE, "").replace(CONTROLS, " ").replace(/\s+/g, " ");
/** The parts of `path` below `home`, or undefined when it is not under it. */
const underHome = (path, home) => path === home ? [] : path.startsWith(`${home}/`) ? path.slice(home.length + 1).split("/").filter(Boolean) : void 0;
/** A directory as `~/a/b`, eliding the middle of deep paths; the name cleaned for a terminal. */
const shortPath = (cwd, home) => {
	const below = underHome(cwd, home);
	if (below !== void 0) {
		if (below.length === 0) return "~";
		const parts = below.map(displaySegment);
		return parts.length <= 2 ? `~/${parts.join("/")}` : `~/…/${parts[parts.length - 1]}`;
	}
	const parts = cwd.split("/").filter(Boolean).map(displaySegment);
	return parts.length <= 2 ? `/${parts.join("/")}` : `/${parts[0]}/…/${parts[parts.length - 1]}`;
};

// src/pi/identity.ts
/**
* Registers the identity's handlers. Create it before any feature whose handlers read it on the
* same event.
*/
const createIdentity = (pi, userWait) => {
	let working = false;
	/** Why the run ended on an error, "" when it did not. */
	let failed = "";
	const listeners = /* @__PURE__ */ new Set();
	const paint = () => {
		for (const listener of listeners) listener();
	};
	pi.on("session_start", () => {
		working = false;
		failed = "";
	});
	pi.on("before_agent_start", () => {
		failed = "";
	});
	pi.on("agent_start", () => {
		working = true;
		paint();
	});
	pi.on("message_end", (event) => {
		if (event.message.role !== "assistant") return;
		if (event.message.stopReason === "error") failed = oneLine(event.message.errorMessage ?? "") || "API error";
	});
	pi.on("agent_settled", () => {
		working = false;
		paint();
	});
	return {
		current: () => {
			const name = sanitizeLabel(pi.getSessionName() ?? "");
			return name ? { text: name } : void 0;
		},
		stateWord: (ctx) => {
			if (userWait.waitingOnUser(ctx)) return "waiting";
			if (working) return "";
			return failed ? "failed" : "";
		},
		working: () => working,
		/** Calls `listener` whenever what the label or the state word shows may have changed. */
		onChange: (listener) => {
			listeners.add(listener);
		}
	};
};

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

// src/lib/measurements.ts
/**
* The editor's top border, right of the session's label: the context the session has used and its
* window, then the meters that go with it, and ahead of them the two words that condense the
* transcript. Pure, so a spec can say which reading a 70-column border loses first without a
* terminal.
*
* The context pill opens the session tree, where a full window is navigated; what it says and how it
* is coloured are the two hosts' shared reading (`@agents/status/readings.ts`).
*/
/**
* The border's right-hand readings, fullest first: the meters give way from the right, then the
* window, and the chips stay to the end.
*/
const measurementLevels = (input) => {
	const context = contextPart(input.percent, input.window, "tree");
	const meters = input.meters.map((meter) => ({
		id: meter.id,
		text: meter.text,
		role: "dim",
		...meter.action ? { action: meter.action } : {}
	}));
	const withContext = (part) => [...input.chips, ...part ? [part] : []];
	const levels = [];
	for (let keep = meters.length; keep >= 0; keep--) levels.push([...withContext(context), ...meters.slice(0, keep)]);
	const bare = context && {
		...context,
		text: context.text.split(" / ")[0] ?? context.text,
		spans: context.spans?.slice(0, 1)
	};
	if (bare) levels.push(withContext(bare));
	return levels;
};

// src/pi/measurements.ts
const GLYPH_TOOLS = "";
const GLYPH_THINKING = "";
const CHIP_HIT_PAD = 2;
/** Lit while the content is open, dim while condensing, bright under the pointer. */
const chip = (id, glyph, open) => ({
	id,
	text: glyph,
	action: id,
	hitPad: CHIP_HIT_PAD,
	...open ? {
		role: "accent",
		bold: true
	} : { role: "dim" }
});
const createMeasurements = (pi, state) => {
	/** The toggles, ahead of every level, so a narrow border drops the numbers before them. */
	const chips = (ctx) => [chip("tools", GLYPH_TOOLS, ctx.ui.getToolsExpanded()), chip("thinking", GLYPH_THINKING, !pi.getSettings().hideThinkingBlock)];
	/** The border's right-hand rows, fullest first. Nothing to right-align without a model. */
	const levels = (input) => {
		const ctx = state.ctx;
		if (!ctx?.model) return [];
		return measurementLevels({
			chips: chips(ctx),
			percent: input.percent,
			window: input.window,
			meters: input.meters
		});
	};
	return { levels };
};

// ../../packages/runtime/status/src/channel.ts
/**
* The channel the footer (`plugins/footer`) offers its readings on and the frame's editor border
* (`plugins/prompt-frame`) asks for them over. The two plugins meet only here, so neither imports the
* other: the event names and the shape of the offer are their one contract.
*/
/** Emitted by the footer for a frame that draws its readings, carrying its offer. */
const READINGS_OFFER = "agents:footer:readings:offer";
/** Emitted at session start by a frame that may have missed the offer: answered with another. */
const READINGS_REQUEST = "agents:footer:readings:request";

// src/pi/readings.ts
const createReadings = (pi, state) => {
	let offer;
	pi.events.on(READINGS_OFFER, (event) => {
		const candidate = event;
		if (typeof candidate?.border !== "function") return;
		offer = candidate;
		state.tui?.requestRender();
	});
	pi.on("session_start", () => pi.events.emit(READINGS_REQUEST, void 0));
	pi.on("session_shutdown", () => {
		offer = void 0;
	});
	return { 
	/** What the border draws, and the ask that tells the footer it is drawing it. */
forBorder: () => {
		if (offer) try {
			return offer.border();
		} catch {}
		const ctx = state.ctx;
		const usage = ctx?.getContextUsage();
		return {
			percent: usage?.percent ?? void 0,
			window: usage?.contextWindow || ctx?.model?.contextWindow || 0,
			meters: []
		};
	} };
};

// ../../packages/runtime/status/src/hover.ts
/**
* The hover of a clickable thing: pi never reports the pointer leaving, and a resting pointer
* sends nothing, so a hover lapses on its own after `HOVER_MS`.
*/
const HOVER_MS = 1500;
/**
* The `setHover` for `state`: moves the hover, asks the screen to render when it changed, and
* clears it again after `HOVER_MS`. The timer does not keep the process alive.
*/
const hoverSetter = (state, timers = globalThis) => {
	let timer;
	const setHover = (group) => {
		if (timer) timers.clearTimeout(timer);
		timer = group ? timers.setTimeout(() => setHover(void 0), HOVER_MS) : void 0;
		timer?.unref?.();
		if (state.hover === group) return;
		state.hover = group;
		state.tui?.requestRender();
	};
	return setHover;
};

// src/pi/state.ts
const createState = () => {
	const state = {
		ctx: void 0,
		live: false,
		tui: void 0,
		editor: void 0,
		hover: void 0,
		setHover: (group) => setHover(group)
	};
	const setHover = hoverSetter(state);
	return state;
};

// src/lib/title.ts
/**
* The terminal title's words: the session's label, the folder it works in, how long it has been
* going and the state word when the session wants you. A frozen frame of pi's spinner stands in
* for a running turn, because the title is rewritten by the operating system rather than animated.
*/
const WORK_GLYPH = "⠿";
const titleText = (input) => {
	const lead = input.working ? `${WORK_GLYPH} ` : "";
	const label = input.label ? `${input.label} · ` : "";
	const age = input.age ? ` · ${input.age}` : "";
	const word = input.word ? ` · ${input.word}` : "";
	return `${lead}${label}${shortPath(input.cwd, input.home)}${age}${word}`;
};

// src/pi/title.ts
const TICK_MS = 6e4;
const createTitle = (pi, state, label, userWait) => {
	let timer;
	let repaintTimer;
	let since = Date.now();
	let waited = false;
	let painted = "";
	const render = (ctx) => titleText({
		label: label.current()?.text,
		cwd: ctx.cwd,
		home: homedir(),
		age: formatAge(Date.now() - since, "now"),
		word: label.stateWord(ctx) || void 0,
		working: label.working()
	});
	const paint = () => {
		const ctx = state.ctx;
		if (!ctx || !state.live) return;
		const title = render(ctx);
		if (title !== painted) {
			painted = title;
			ctx.ui.setTitle(title);
		}
		state.tui?.requestRender();
	};
	/**
	* Pi owns the title too (`π - <name> - <cwd>`). It writes it before any extension hears of a
	* rename, but at startup only after session_start.
	*/
	const repaintOver = () => {
		painted = "";
		paint();
	};
	const repaintSoon = () => {
		if (repaintTimer) clearTimeout(repaintTimer);
		repaintTimer = setTimeout(() => {
			repaintTimer = void 0;
			repaintOver();
		}, 250);
		repaintTimer.unref?.();
	};
	label.onChange(paint);
	pi.on("session_start", () => {
		if (!state.live) return;
		timer = setInterval(paint, TICK_MS);
		timer.unref?.();
		paint();
		repaintSoon();
	});
	const restart = () => {
		since = Date.now();
		paint();
	};
	pi.on("agent_start", restart);
	pi.on("agent_settled", restart);
	const promptChanged = (ctx) => {
		const waiting = userWait.waitingOnUser(ctx);
		if (waiting !== waited) {
			waited = waiting;
			since = Date.now();
		}
		paint();
	};
	pi.on("ui_prompt_start", (_event, ctx) => promptChanged(ctx));
	pi.on("ui_prompt_end", (_event, ctx) => promptChanged(ctx));
	pi.on("message_end", paint);
	pi.on("tool_execution_end", paint);
	pi.on("session_compact", paint);
	pi.on("session_info_changed", repaintOver);
	pi.on("session_shutdown", () => {
		if (timer) clearInterval(timer);
		timer = void 0;
		if (repaintTimer) clearTimeout(repaintTimer);
		repaintTimer = void 0;
		if (state.ctx && state.live) state.ctx.ui.setTitle(titleText({
			label: label.current()?.text,
			cwd: state.ctx.cwd,
			home: homedir(),
			age: ""
		}));
	});
};

// src/pi/user-wait.ts
/** `plugins/claude-peers`' notification around an inbound approval; a frame only listens. */
const APPROVAL_STATE = "agents:claude-peers:approval-state";
/** The version of the payload this listens for; another one is ignored rather than misread. */
const APPROVAL_PROTOCOL = 1;
/**
* Registers the handlers that keep the per-session state current; create it before any
* `ui_prompt_start` handler that reads `waitingOnUser`.
*/
const createUserWait = (pi) => {
	const sessions = /* @__PURE__ */ new Map();
	/** The session the approval notification is about: the one pi told us started last. */
	let current;
	const state = (ctx) => {
		const id = ctx.sessionManager.getSessionId();
		let wait = sessions.get(id);
		if (!wait) sessions.set(id, wait = {
			prompting: false,
			tools: /* @__PURE__ */ new Set(),
			approval: false
		});
		return wait;
	};
	pi.on("tool_execution_start", (event, ctx) => {
		state(ctx).tools.add(event.toolCallId);
	});
	pi.on("tool_execution_end", (event, ctx) => {
		state(ctx).tools.delete(event.toolCallId);
	});
	pi.on("agent_settled", (_event, ctx) => {
		state(ctx).tools.clear();
	});
	pi.on("ui_prompt_start", (_event, ctx) => {
		state(ctx).prompting = true;
	});
	pi.on("ui_prompt_end", (_event, ctx) => {
		state(ctx).prompting = false;
	});
	pi.on("session_start", (_event, ctx) => {
		current = ctx;
	});
	pi.on("session_shutdown", (_event, ctx) => {
		sessions.delete(ctx.sessionManager.getSessionId());
		if (current === ctx) current = void 0;
	});
	pi.events.on(APPROVAL_STATE, (event) => {
		const payload = event;
		if (payload?.protocol !== APPROVAL_PROTOCOL || typeof payload.waiting !== "boolean") return;
		if (current) state(current).approval = payload.waiting;
	});
	return { 
	/** True while `ctx`'s session has the agent blocked on the person. */
waitingOnUser(ctx) {
		const wait = sessions.get(ctx.sessionManager.getSessionId());
		return !!wait?.prompting && (wait.tools.size > 0 || wait.approval);
	} };
};

// src/pi.ts
function promptFrame(pi) {
	const state = createState();
	const userWait = createUserWait(pi);
	const identity = createIdentity(pi, userWait);
	const hooks = createEditorHooks();
	publishEditorHooks(pi, hooks);
	pi.on("session_start", (_event, ctx) => {
		state.ctx = ctx;
		state.live = liveFrame(ctx.mode, ctx.hasUI);
	});
	const actions = createActions(state);
	/** What a control on the top border does, by the name its region carries. */
	const controls = {
		tools: actions.tools,
		thinking: actions.thinking,
		tree: actions.tree
	};
	const readings = createReadings(pi, state);
	const measurements = createMeasurements(pi, state);
	createTitle(pi, state, identity, userWait);
	const border = createBorder(state, identity);
	const painters = { top: (width, hidden, paint, status) => {
		const given = readings.forBorder();
		const top = border.drawTop(width, hidden, paint, status, measurements.levels(given));
		given.drew?.(top.drawn);
		return top;
	} };
	const factory = (tui, theme, keybindings) => {
		const editor = new PromptEditor(tui, theme, keybindings, state, painters, hooks, controls);
		state.tui = tui;
		state.editor = editor;
		return editor;
	};
	pi.on("session_start", (_event, ctx) => {
		if (state.live && ctx.ui.getEditorComponent() !== factory) ctx.ui.setEditorComponent(factory);
	});
	pi.on("session_shutdown", () => {
		state.live = false;
		state.tui = void 0;
		state.editor = void 0;
		hooks.attach(void 0);
	});
}

export { promptFrame as default };