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
/** What the table says of one capability on one surface: `undefined` when unverified. */
const factOf = (surface, cap) => {
	const f = surfaces[surface][cap];
	return "unverified" in f ? void 0 : f;
};
/** `undefined` when `surface` has the need, otherwise why not. */
function lackOf(surface, need) {
	const [cap, values] = need.split(":", 2);
	const f = factOf(surface, cap);
	if (!f) {
		const hint = surfaces[surface][cap].hint;
		return {
			cap,
			note: `${cap} has not been checked on ${surface}${hint ? ` (${hint})` : ""}`
		};
	}
	return (values === void 0 ? !(f.value === false || f.value === 0 || f.value === "") : values.split("|").includes(String(f.value))) ? void 0 : {
		cap,
		note: f.note
	};
}
/** Whether `surface` has the need. */
const holds = (surface, need) => lackOf(surface, need) === void 0;
/** Every fact a surface has, by name, for `ctx.caps`. */
function capsOf(surface) {
	const out = {};
	for (const cap of Object.keys(surfaces[surface])) {
		if (cap === "drawing") continue;
		const f = factOf(surface, cap);
		if (f) out[cap] = f.value;
	}
	return out;
}
const nothing = () => void 0;
/** A context for `surface`; events left out do nothing. */
const ctxOf = (surface, events = {}) => ({
	surface,
	caps: capsOf(surface),
	press: events.press ?? nothing,
	input: events.input ?? nothing,
	submit: events.submit ?? nothing
});
/**
* Whether the context's surface has the capability, narrowing it to the surfaces that do.
* A drawing asks this, never which surface it is.
*/
function can(ctx, need) {
	return holds(ctx.surface, need);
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
/** What a name draws as. */
const meaningOf = (name) => meanings[name];

// ../../packages/ui/core/src/lines.ts
const span = (text, style = {}) => ({
	text,
	...style
});
const line = (spans, hit) => hit === void 0 ? { spans } : {
	spans,
	hit
};
/** An empty row. */
const blank = () => ({ spans: [] });
/** A line's characters, without its styles. */
const textOf = (l) => l.spans.map((s) => s.text).join("");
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
/**
* The pieces of a word a line may end between: each wide character is one, as East Asian text
* has no spaces to break at, and a run of narrow ones is one. A mark stays with what it marks.
*/
function units(word) {
	const out = [];
	let run = "";
	for (const ch of word) {
		const w = cellsOf(ch.codePointAt(0) ?? 0);
		if (w === 2) {
			if (run) out.push(run);
			run = "";
			out.push(ch);
		} else if (w === 0 && !run && out.length) out[out.length - 1] += ch;
		else run += ch;
	}
	if (run) out.push(run);
	return out;
}
/**
* Greedy word wrap in cells: a line ends at a space or between wide characters, a narrow word
* longer than the width is broken, and a `\n` ends a line.
*/
function wrap(text, width) {
	const out = [];
	for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
		let line = "";
		let used = 0;
		const words = paragraph.split(/[ \t]+/).filter(Boolean);
		if (words.length === 0) out.push("");
		for (const word of words) {
			let gap = used > 0 ? 1 : 0;
			for (let unit of units(word)) {
				let w = cellWidth(unit);
				if (used > 0 && used + gap + w > width) {
					out.push(line);
					line = "";
					used = 0;
					gap = 0;
				}
				while (w > width) {
					const [head, rest] = split(unit, width);
					out.push(head);
					unit = rest;
					w = cellWidth(unit);
				}
				line += (gap ? " " : "") + unit;
				used += gap + w;
				gap = 0;
			}
		}
		if (words.length > 0) out.push(line);
	}
	return out;
}
/** The glyph a cut text ends in. */
const ELLIPSIS = "…";
/** `text` cut to `width` cells with `…` when it is longer. */
function truncate(text, width) {
	if (cellWidth(text) <= width) return text;
	return split(text, Math.max(0, width - 1))[0] + "…";
}
/**
* Plain text wrapped to `width` cells and bounded in lines: `{min: 1, max: 1}` truncates to one
* line; no options wraps without limit.
*/
function clamp(text, width, options = {}) {
	if (width < 1) return [];
	const { min = 0, max = 1e400 } = options;
	const cap = Math.max(min, max);
	let lines = wrap(text, width);
	if (lines.length > cap) {
		if (cap === 0) return [];
		const rest = lines.slice(cap - 1).join(" ");
		lines = [...lines.slice(0, cap - 1), truncate(rest, width)];
	}
	while (lines.length < min) lines.push("");
	return lines;
}
const INLINE = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|(?<!\w)__([^_\n]+?)__(?!\w)|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])|(?<![\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\w_])|\[([^\]\n]+)\]\([^)\s]+\)/g;
/**
* One paragraph of inline Markdown as spans in `style`: code takes the `code` role, bold and
* italic their faces over the style, and a link keeps its words, underlined. Line ends become
* spaces.
*/
function inline(text, style = {}) {
	const spans = [];
	const flat = text.replace(/\r\n?/g, "\n").split("\n").join(" ");
	let at = 0;
	for (const m of flat.matchAll(INLINE)) {
		const start = m.index ?? 0;
		if (start > at) spans.push({
			...style,
			text: flat.slice(at, start)
		});
		const [, code, bold, underscored, italic, slanted, link] = m;
		if (code !== void 0) spans.push({
			text: code,
			role: "code"
		});
		else if (bold !== void 0 || underscored !== void 0) spans.push({
			...style,
			text: bold ?? underscored ?? "",
			bold: true
		});
		else if (italic !== void 0 || slanted !== void 0) spans.push({
			...style,
			text: italic ?? slanted ?? "",
			italic: true
		});
		else spans.push({
			...style,
			text: link ?? "",
			role: "link",
			underline: true
		});
		at = start + m[0].length;
	}
	if (at < flat.length) spans.push({
		...style,
		text: flat.slice(at)
	});
	return spans;
}
/** Plain text as one span in `style`: what a person typed, which is not Markdown. */
const literal = (text, style = {}) => [{
	...style,
	text
}];
const sameStyle = (a, b) => a.role === b.role && !a.bold === !b.bold && !a.italic === !b.italic && !a.underline === !b.underline && !a.inverse === !b.inverse && a.hit === b.hit;
/** Spans in lines of at most `width` cells: greedy by word, a space at a break dropped. */
function wrapSpans(spans, width) {
	const lines = [[]];
	let used = 0;
	const put = (from, text) => {
		const row = lines[lines.length - 1] ?? [];
		const last = row[row.length - 1];
		if (last && sameStyle(last, from)) last.text += text;
		else row.push({
			...from,
			text
		});
		used += cellWidth(text);
	};
	const end = () => {
		const row = lines[lines.length - 1] ?? [];
		while (row.length) {
			const last = row[row.length - 1];
			if (!last) break;
			last.text = last.text.replace(/ +$/, "");
			if (last.text) break;
			row.pop();
		}
		lines.push([]);
		used = 0;
	};
	for (const from of spans) for (const paragraph of from.text.split("\n").map((p, i) => ({
		p,
		isBreak: i > 0
	}))) {
		if (paragraph.isBreak) end();
		for (const piece of paragraph.p.replace(/[\t ]/g, " ").split(/( +)/)) {
			if (!piece) continue;
			if (piece.startsWith(" ")) {
				if (used > 0) put(from, piece);
				continue;
			}
			for (let unit of units(piece)) {
				if (used > 0 && used + cellWidth(unit) > width) end();
				while (cellWidth(unit) > width) {
					const [head, rest] = split(unit, width);
					put(from, head);
					end();
					unit = rest;
				}
				put(from, unit);
			}
		}
	}
	const last = lines[lines.length - 1] ?? [];
	const tail = last[last.length - 1];
	if (tail) tail.text = tail.text.replace(/ +$/, "");
	return lines;
}
/** Cells a run of spans takes. */
const spansWidth = (spans) => spans.reduce((n, s) => n + cellWidth(s.text), 0);
/**
* Spans as lines of `width` cells: wrapped by word after a `lead`, later lines hanging under
* the first line's text.
*/
function block(spans, width, options = {}) {
	const lead = options.lead ?? [];
	const hang = options.hang ?? (lead.length ? [span(" ".repeat(spansWidth(lead)))] : []);
	const room = Math.max(1, width - spansWidth(lead));
	let rows = wrapSpans(spans, room);
	const max = options.max ?? 1e400;
	if (rows.length > max) {
		rows = rows.slice(0, Math.max(0, max));
		const cut = rows[rows.length - 1];
		const tail = cut?.[cut.length - 1];
		if (cut && tail) {
			const over = spansWidth(cut) + 1 - room;
			if (over > 0) tail.text = split(tail.text, Math.max(0, cellWidth(tail.text) - over))[0];
			cut.push({
				...tail,
				text: "…"
			});
		}
	}
	return rows.map((row, i) => line([...i ? hang : lead, ...row], options.hit));
}
/** A line with each of its spans marked as part of `hit`, where the row holds other things too. */
const hitSpans = (spans, hit) => spans.map((s) => ({
	...s,
	hit
}));
/** `spans` cut to `width` cells, the last ending in `…` when they were longer. */
function truncateSpans(spans, width) {
	if (spansWidth(spans) <= width) return [...spans];
	const out = [];
	let room = Math.max(0, width - 1);
	for (const s of spans) {
		if (room <= 0) break;
		const [head] = split(s.text, room);
		if (head) out.push({
			...s,
			text: head
		});
		room -= cellWidth(head);
		if (head.length < s.text.length) break;
	}
	const last = out[out.length - 1];
	if (width > 0) out.push({
		...last,
		text: "…"
	});
	return out;
}
/** What a window's marker says of the rows past its edge: `↓ 3 more`. */
const moreText = (glyph, count) => `${glyph} ${count} more`;
/**
* The window of `lines` a room `rows` high shows, from `top`. Where lines are cut off, the
* window's first or last row says how many, and steps the window when it is a control. A line
* keeps its row as the window moves from the start.
*/
function scrolled(lines, scroll) {
	const rows = Math.max(0, Math.floor(scroll.rows));
	const marker = (side, count, hit) => {
		const glyph = tokens.glyph.more[side];
		const isHovered = hit !== void 0 && scroll.hovered === side;
		return line([...scroll.inset ? [span(" ".repeat(scroll.inset))] : [], span(moreText(glyph, count), {
			role: isHovered ? "text" : "dim",
			bold: isHovered || void 0
		})], hit);
	};
	if (lines.length <= rows || rows < 1) return {
		rows: lines.slice(0, rows),
		top: 0,
		max: 0
	};
	if (rows === 1) return {
		rows: [marker("down", lines.length, void 0)],
		top: 0,
		max: 0
	};
	if (rows === 2) {
		const at = Math.max(0, Math.min(lines.length - 1, Math.floor(scroll.top ?? 0)));
		const shown = lines.slice(at, at + 1);
		const after = lines.length - at - 1;
		return {
			rows: after ? [...shown, marker("down", after, scroll.hits?.down)] : [marker("up", at, scroll.hits?.up), ...shown],
			top: at,
			max: lines.length - 1
		};
	}
	const max = lines.length - rows;
	const top = Math.max(0, Math.min(max, Math.floor(scroll.top ?? 0)));
	const from = top > 0 ? top + 1 : 0;
	const room = rows - (top > 0 ? 1 : 0);
	const isCut = from + room < lines.length;
	const to = from + room - (isCut ? 1 : 0);
	return {
		rows: [
			...top > 0 ? [marker("up", from, scroll.hits?.up)] : [],
			...lines.slice(from, to),
			...isCut ? [marker("down", lines.length - to, scroll.hits?.down)] : []
		],
		top,
		max
	};
}
/** Cells a panel's rail and its gap take: a row of a panel starts this far in. */
const PANEL_INSET = cellWidth(tokens.glyph.rail) + tokens.gutter;
/**
* What opens in place, set apart as one object: on a terminal, a rail down its left. A row
* with nothing on it keeps the rail, so the panel reads as one.
* @param tone The rail's colour role. @default "dim"
*/
function panelLines(lines, tone = "dim") {
	const rail = span(tokens.glyph.rail, { role: tone });
	const gap = span(" ".repeat(tokens.gutter));
	return lines.map((l) => ({
		...l,
		spans: l.spans.length ? [
			rail,
			gap,
			...l.spans
		] : [rail]
	}));
}
/**
* One style for every label a person can act on. The keyboard's or the pointer's target is
* bold in the text colour; only what is chosen takes the accent, and is underlined when it is
* the target too.
*/
function controlStyle({ primary = false, highlighted = false, rest = "text", primaryRole = "accent" } = {}) {
	return {
		role: primary ? primaryRole : highlighted ? "text" : rest,
		bold: primary || highlighted || void 0,
		underline: primary && highlighted || void 0
	};
}
/**
* The rail's colour: the success colour beside a card that has its answer, else bright beside
* the keyboard's card and quiet beside every other.
*/
const railRole = (state) => state.answered ? "success" : state.active ? "text" : "dim";
/** A line behind a card's rail, which still draws on a blank row. */
const rail = (state, row) => panelLines([row], railRole(state))[0];
/** `word` with its first letter in capitals: a graphical button's label, which has no key beside it. */
const capital = (text) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
/** Markdown's own characters in words that are only words. */
const escapeMarkdown = (text) => text.replace(/([\\`*_{}[\]<>()#+!|~-])/g, "\\$1");

// ../../packages/ui/core/src/paint/keys.ts
const LETTER = /^[a-z]$/;
const DIGIT = /^[0-9]$/;
const MARK = /^[!-/:-@[-`{-~]$/;
/** Whether `key` can be bound in a site: one lowercase letter, a digit or an ASCII mark. */
const isBindable = (key) => LETTER.test(key) || DIGIT.test(key) || MARK.test(key);
/**
* The step `e` is in a site that keeps its own focus, or none. Tab and the arrows step: Left
* and Right as Up and Down, since passed on in a pane Left opens the agents view. Escape, Space,
* a modified key and the rest are no step: Escape closes a pane or leaves the band.
*/
function ringStep(e) {
	if (e.ctrl || e.meta) return void 0;
	switch (e.key) {
		case "tab": return { by: e.shift ? -1 : 1 };
		case "up":
		case "left": return e.shift ? void 0 : { by: -1 };
		case "down":
		case "right": return e.shift ? void 0 : { by: 1 };
		case "return": return e.shift ? void 0 : { enter: true };
		default: return;
	}
}
/** Each site's ring by the elements it was drawn with last. */
const sites = /* @__PURE__ */ new WeakMap();
/** The work of the keys taken so far, one after the other, in the order they came. */
let taken = Promise.resolve();
const queue = (work) => {
	taken = taken.then(work).catch(() => void 0);
};
/**
* Runs `work` behind the keys taken so far and settles once it has: what the rest of a band
* row's seat does with the ring's `enter`, so an Enter read with a Tab acts where that step ends.
*/
const afterKeys = (work) => {
	queue(work);
	return taken;
};
/**
* Records what a site's ring does, for `ringKey`: `ring` calls it as it draws. Answers the keys
* a Button can carry (`isBindable`), the only ones `ringKey` presses.
* @param k The elements the ring is drawn with.
*/
function bindRing(k, enter, keys = []) {
	const bound = keys.filter(({ key }) => isBindable(key));
	sites.set(k, {
		enter,
		keys: bound
	});
	return bound;
}
/** The key the site binds that `e` presses: a mark may come with Shift (`?`), a letter not. */
const boundOf = (e, keys) => e.shift && !MARK.test(e.key) ? void 0 : keys.find(({ key }) => key === e.key);
/**
* For a mod's `ui.key` hook on a site it drew `ring` in: whether the key is the site's. When
* it is, its work (`move`, the ring's `enter`, or a bound key's `press`) is queued behind the
* keys before it and this answers at once, so the hook takes the key (`{}`) within the
* engine's 50 ms. Otherwise the hook passes it on (`next(e)`): a key at the prompt, Escape,
* Space, a modified key, the rest.
* @param k The elements the site's ring was drawn with last; none answers no.
* @param move A step of the kit's focus: -1 back, 1 on.
*/
function ringKey(e, k, move) {
	const site = k && e.component !== "Prompt" ? sites.get(k) : void 0;
	if (!site || e.ctrl || e.meta) return false;
	const step = ringStep(e);
	const work = step ? "by" in step ? () => move(step.by) : site.enter : boundOf(e, site.keys)?.press;
	if (!work) return false;
	queue(work);
	return true;
}
/** The address of a button that carries one key and draws nothing. */
const keyAddress = (key) => `kit-key-${key}`;
/**
* The buttons that draw nothing which a pane seated `full` keeps its ring on, where no `ui.key`
* is raised and the engine moves its own ring: it rests on `rest` (`autoFocus`, Enter presses
* it), and a step lands on `up` or `down` beside it, which `ringLanding` reads as a step of the
* kit's focus while the ring stays at rest. A band row keeps `rest` and `down`, for the keys
* read at once that raise no `ui.key` there either: on nothing, an Enter among them presses
* nothing.
*/
const SEAT = {
	up: "kit-seat-up",
	rest: "kit-seat-rest",
	down: "kit-seat-down"
};
/** Whether the ring is landing on the full seat's rest, which a mod's `ui.focus` hook lets it do. */
const isSeatRest = (element) => element === SEAT.rest;
/**
* For a band row's `ui.focus` hook, when a landing on one of the row's own elements gives it the
* keys: the same landing on the rest of its seat, to pass on (`next(seated(e))`). The band is
* every mod's, and a key there is named for the mod whose element holds the ring: at rest on the
* row that holds the keys, it names that row, and Enter presses what the row's focus is on. A
* resting ring stayed put when another mod's row before it drew more buttons (seen on Claude
* Code 2.1.337), and no mod can put it back on nothing.
*/
const seated = (e) => ({
	...e,
	element: SEAT.rest
});
/**
* For a mod's `ui.focus` hook on a site whose ring rests on nothing, which keeps the ring off the
* site's rows (`{}`): whether the ring's landing on `element` was a step, and if so queues
* `move` behind the keys `ringKey` took. `ui.key` is not raised for keys read at once (a burst of
* arrows, one held down), so the engine moves the ring for those itself: from nothing, Down and
* Tab land on the site's first Button, which is the ring's first key when `ring` is drawn
* first in the site, and Shift+Tab on the engine's own stop, which names no element. Up lands on
* the site's last Button, which is not told apart from a click on it. Seen on Claude Code 2.1.334.
* In a pane seated `full` the ring rests on `SEAT.rest`, and a landing on `SEAT.up` or
* `SEAT.down` is a step whether or not the site was held. A band row asks only while it holds
* the keys: any other landing on one of its own gives it them (`seated`).
* @param isHeld Whether the site held the keys before: a landing that gives it them is a take.
* @param move A step of the kit's focus: -1 back, 1 on.
*/
function ringLanding(element, isHeld, move) {
	const by = element === SEAT.up ? -1 : element === SEAT.down ? 1 : !isHeld ? void 0 : element === void 0 ? -1 : element.startsWith(keyAddress("")) ? 1 : void 0;
	if (!by) return false;
	queue(() => move(by));
	return true;
}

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
/**
* A pane's lines with a middle the engine scrolls: `head` and `foot` stay put and `body` is a
* Box with `overflowY="scroll"`, under which the engine draws its own one count row. One scrolling
* box a tree and no fixed height around it, so call it for the whole pane, and only where
* `can(ctx, "scrollBody")`: give the body all its lines, and cut no window of its own. A control
* has one address space for the whole pane, so a `hit` used again in any of the parts is numbered
* (`#1`) as it would be inside one `paintLines` call.
*/
function scrollPane(k, parts, o = {}) {
	const { Box } = k;
	const { head = [], body, foot = [] } = parts;
	const opts = {
		...o,
		addresses: o.addresses ?? /* @__PURE__ */ new Map()
	};
	return /* @__PURE__ */ h(Box, { flexDirection: "column" }, head.length ? paintLines(k, head, opts) : null, /* @__PURE__ */ h(Box, {
		key: "scroll-body",
		overflowY: "scroll",
		flexDirection: "column"
	}, paintLines(k, body, opts)), foot.length ? paintLines(k, foot, opts) : null);
}
/**
* The keyboard's half of a terminal site where the kit draws its own focus: nothing here is
* drawn. The engine's ring stays on nothing, so it inverts no row, and the mod's `ui.key` hook
* on the site hands each key to `ringKey` with the elements this was drawn with: Tab and the
* arrows move the kit's focus, Enter runs `enter` and a bound key its `press`. The bound keys
* are also Buttons that draw nothing, which the engine presses for a key no `ui.key` hook hears
* (one read with others): a plain Button that shows its own hotkey prints it before its label,
* so the visible rows cannot carry them. Put it first in the site, so a key read with others
* lands the ring on one of its own (see `ringLanding`). A pane seated `full` raises no
* `ui.key`: its keys are the engine's own, so there the ring also draws the seat's buttons
* (`SEAT`): the engine's ring rests on one that runs `enter`, and a step lands beside it. A
* band row draws the seat's rest and `down` first, and keeps the engine's ring at rest while it
* holds the keys (`seated`): an Enter read with other keys presses it, and the Tab or Down
* before it lands on `down`.
* @param enter What Enter does: the action of the focused control.
* @param keys One lowercase letter, digit or ASCII punctuation mark (`/`, `?`) each, as
* `isBindable` in `keys.ts` says; any other is left out.
* @param o `isFull`: the pane is seated `full` (`e.props.placement`). `isBand`: the site is a
* row of the band above the prompt.
*/
function ring(k, enter, keys = [], o = {}) {
	const bound = bindRing(k, enter, keys);
	const { Box, Button } = k;
	return /* @__PURE__ */ h(Box, {
		width: 0,
		height: 0,
		overflow: "hidden"
	}, o.isBand ? [/* @__PURE__ */ h(Button, {
		key: SEAT.rest,
		plain: true,
		label: "enter",
		onPress: () => afterKeys(enter)
	}), /* @__PURE__ */ h(Button, {
		key: SEAT.down,
		plain: true,
		label: "down",
		onPress: () => void 0
	})] : null, bound.map(({ key, press }) => /* @__PURE__ */ h(Button, {
		key: keyAddress(key),
		plain: true,
		hotkey: key,
		label: key,
		onPress: press
	})), o.isFull ? [
		/* @__PURE__ */ h(Button, {
			key: SEAT.up,
			plain: true,
			label: "up",
			onPress: () => void 0
		}),
		/* @__PURE__ */ h(Button, {
			key: SEAT.rest,
			plain: true,
			autoFocus: true,
			label: "enter",
			onPress: enter
		}),
		/* @__PURE__ */ h(Button, {
			key: SEAT.down,
			plain: true,
			label: "down",
			onPress: () => void 0
		})
	] : null);
}
/** Parts of one site under each other: painted lines, the ring, the hint for the keyboard. */
function stack(k, ...parts) {
	const { Box } = k;
	return /* @__PURE__ */ h(Box, { flexDirection: "column" }, parts.filter(Boolean));
}
/**
* One line saying how to move the keyboard between the prompt and the site that draws this,
* for wherever the kit's keys live. A click on a pane or the band gives it the keyboard too,
* so the line is itself somewhere to click.
* @param held Whether the site holds the keyboard, as far as the mod knows. The engine says
* when the ring moves in a site (`ui.focus`), when the person types in the prompt
* (`prompt.edit`, `prompt.change`) and when a transcript row is pressed (`ui.press` on a
* `Placed`), but not when Escape hands the keyboard back, so both ways stay on show and
* `held` only lights one.
* @param canLeave Whether Escape goes back to the prompt: true in the band, false in a pane
* that Escape closes, which then says nothing while it holds the keyboard.
*/
function keysHint(k, held, canLeave = false, indent = 0) {
	const { Box, Text } = k;
	if (held && !canLeave) return null;
	const way = (label, key, isLit) => /* @__PURE__ */ h(Text, { key }, /* @__PURE__ */ h(Text, {
		bold: isLit || void 0,
		dimColor: !isLit || void 0
	}, `${label} `), /* @__PURE__ */ h(Text, {
		backgroundColor: isLit ? HOVER_FILL : void 0,
		bold: isLit || void 0,
		dimColor: !isLit || void 0
	}, isLit ? ` ${key} ` : key));
	return /* @__PURE__ */ h(Box, {
		columnGap: 3,
		paddingLeft: indent
	}, way("Keys here", "ctrl+x tab", !held), canLeave ? way("Back to prompt", "esc", held) : null);
}

// ../../packages/runtime/launch/src/apps.ts
/** The id of the app that opens a shell, which `terminal: true` apps are started in. */
const TERMINAL = "terminal";
/** The id of the app that opens a link. */
const BROWSER = "browser";
const macApp = (id, label, name, withFiles) => ({
	id,
	label,
	command: ["open"],
	requires: `/Applications/${name}.app`,
	dir: [
		"-a",
		name,
		"{dir}"
	],
	...withFiles ? { file: [
		"-a",
		name,
		"{file}"
	] } : {}
});
/** The apps offered with no configuration at all, in the order they are listed. */
const builtinApps = (platform) => platform === "mac" ? [
	macApp("code", "VS Code", "Visual Studio Code", true),
	macApp("zed", "Zed", "Zed", true),
	macApp("smerge", "Sublime Merge", "Sublime Merge", false),
	{
		id: "files",
		label: "Finder",
		command: ["open"],
		dir: ["{dir}"]
	},
	{
		id: TERMINAL,
		label: "Terminal",
		command: ["open"],
		dir: [
			"-a",
			"Terminal",
			"{dir}"
		]
	},
	{
		id: BROWSER,
		label: "Browser",
		command: ["open"],
		url: ["{url}"]
	}
] : [
	{
		id: "code",
		label: "VS Code",
		command: ["code"],
		dir: ["{dir}"],
		file: [
			"--reuse-window",
			"--goto",
			"{file}:{line}"
		]
	},
	{
		id: "zed",
		label: "Zed",
		command: ["zed", "zeditor"],
		dir: ["{dir}"],
		file: ["{file}:{line}"]
	},
	{
		id: "smerge",
		label: "Sublime Merge",
		command: ["smerge"],
		dir: ["{dir}"]
	},
	{
		id: "files",
		label: "Files",
		command: ["nautilus", "xdg-open"],
		dir: ["{dir}"]
	},
	{
		id: TERMINAL,
		label: "Terminal",
		command: ["xdg-terminal-exec"],
		dir: ["--dir={dir}"],
		ready: ["--print-id"]
	},
	{
		id: BROWSER,
		label: "Browser",
		command: ["xdg-open"],
		url: ["{url}"]
	}
];
/**
* Where the person's configuration is: `$XDG_CONFIG_HOME/agents/open.json`. A relative
* `XDG_CONFIG_HOME` is ignored, as the XDG spec says.
*/
const configPath = (env) => {
	const base = (env.XDG_CONFIG_HOME?.startsWith("/") ? env.XDG_CONFIG_HOME : void 0) ?? (env.HOME?.startsWith("/") ? `${env.HOME}/.config` : void 0);
	return base ? `${base}/agents/open.json` : void 0;
};
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === "string") ? value : void 0;
const KINDS = [
	"dir",
	"file",
	"url"
];
/**
* Ids an app of `open.json` may not take: rows and controls of a menu are found by id, so an app
* named like one would take it over. `copy` is the folder menu's Copy path row, `more` the
* graphical list's control for the rest of its rows, and the `frame:` and `kit-` ids are the kit's
* own (the frame's Close and its answers, the terminal's key ring and number keys).
*/
const isReservedId = (id) => id === "copy" || id === "more" || id.startsWith("frame:") || id.startsWith("kit-");
/**
* One entry of the file's `apps`, laid over the built-in app of the same id when there is one.
* @returns The app, `null` for an entry that hides a built-in one, or why it was left out.
*/
function readApp(raw, at, base) {
	if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return `apps[${at}] has no "id"; left out`;
	const where = `apps[${at}] (${raw.id})`;
	if (isReservedId(raw.id)) return `${where}: "${raw.id}" is a reserved id; left out`;
	if (raw.hidden === true) return null;
	const app = base ? { ...base } : {
		id: raw.id,
		label: raw.id,
		command: []
	};
	if (raw.label !== void 0) {
		if (typeof raw.label !== "string") return `${where}: "label" is not a string; left out`;
		app.label = raw.label;
	}
	if (raw.command !== void 0) {
		const command = typeof raw.command === "string" ? [raw.command] : strings(raw.command);
		if (!command?.length || command.some((name) => !name)) return `${where}: "command" is not a name or a list of names; left out`;
		app.command = command;
		delete app.requires;
		delete app.ready;
	}
	if (raw.requires !== void 0) {
		if (typeof raw.requires !== "string") return `${where}: "requires" is not a path; left out`;
		app.requires = raw.requires;
	}
	if (raw.ready !== void 0) {
		if (raw.ready === null) delete app.ready;
		else {
			const ready = strings(raw.ready);
			if (!ready) return `${where}: "ready" is not a list of arguments; left out`;
			app.ready = ready;
		}
	}
	for (const kind of KINDS) {
		if (raw[kind] === void 0) continue;
		if (raw[kind] === null) {
			delete app[kind];
			continue;
		}
		const args = strings(raw[kind]);
		if (!args) return `${where}: "${kind}" is not a list of arguments; left out`;
		app[kind] = args;
	}
	if (raw.terminal !== void 0) {
		if (typeof raw.terminal !== "boolean") return `${where}: "terminal" is not true or false`;
		app.terminal = raw.terminal;
	}
	if (app.command.length === 0) return `${where} has no "command"; left out`;
	if (!KINDS.some((kind) => app[kind])) return `${where} takes no "dir", "file" or "url"; left out`;
	return app;
}
/**
* The apps and forges for a platform: the file's own apps first, in its order, then the built-in
* ones it does not name. A file that is missing or does not parse leaves the built-in table.
* @param text The contents of `open.json`, if it exists.
*/
function readConfig(text, platform) {
	const builtin = builtinApps(platform);
	const config = {
		apps: builtin,
		forges: {},
		problems: []
	};
	if (text === void 0 || text.trim() === "") return config;
	let raw;
	try {
		raw = JSON.parse(text);
	} catch (error) {
		config.problems.push(`open.json is not JSON: ${error instanceof Error ? error.message : error}`);
		return config;
	}
	if (!isRecord(raw)) {
		config.problems.push("open.json is not an object");
		return config;
	}
	if (raw.forges !== void 0) {
		if (!isRecord(raw.forges)) config.problems.push("\"forges\" is not an object; left out");
		else for (const [host, forge] of Object.entries(raw.forges)) if (typeof forge === "string") config.forges[host.toLowerCase()] = forge;
		else config.problems.push(`forges.${host} is not a forge's name; left out`);
	}
	if (raw.apps === void 0) return config;
	if (!Array.isArray(raw.apps)) {
		config.problems.push("\"apps\" is not a list; left out");
		return config;
	}
	const named = [];
	const seen = /* @__PURE__ */ new Set();
	raw.apps.forEach((entry, at) => {
		const id = isRecord(entry) && typeof entry.id === "string" ? entry.id : void 0;
		if (id !== void 0 && seen.has(id)) {
			config.problems.push(`apps[${at}] (${id}) is listed twice; the first one counts`);
			return;
		}
		const app = readApp(entry, at, builtin.find((b) => b.id === id));
		if (typeof app === "string") config.problems.push(app);
		if (id !== void 0) seen.add(id);
		if (app !== null && typeof app !== "string") named.push(app);
	});
	config.apps = [...named, ...builtin.filter((b) => !seen.has(b.id))];
	return config;
}
const PROBE = `mode=c
for a; do
  if [ "$a" = -- ]; then mode=p; continue; fi
  if [ "$mode" = p ]; then [ -e "$a" ] && printf 'p\\t%s\\n' "$a"; continue; fi
  found=$(command -v "$a" 2>/dev/null) && [ -n "$found" ] && printf 'c\\t%s\\t%s\\n' "$a" "$found"
done
exit 0`;
/**
* The command that finds out which of the apps are installed; `readProbe` reads what it prints.
* A command is looked for on the session's `PATH`, so one that is elsewhere is named by its path.
*/
function probeArgv(apps) {
	const commands = [...new Set(apps.flatMap((app) => app.command))];
	const paths = [...new Set(apps.flatMap((app) => app.requires ? [app.requires] : []))];
	return [
		"sh",
		"-c",
		PROBE,
		"sh",
		...commands,
		"--",
		...paths
	];
}
function readProbe(stdout) {
	const commands = /* @__PURE__ */ new Map();
	const paths = /* @__PURE__ */ new Set();
	for (const line of stdout.split("\n")) {
		const [kind, first, second] = line.split("	");
		if (kind === "c" && first && second) commands.set(first, second);
		else if (kind === "p" && first) paths.add(first);
	}
	return {
		commands,
		paths
	};
}
/**
* The checks to run for what is installed: each installed app's `ready` arguments behind its found
* command. Run each one, and pass the ids of those that did not exit 0 as `Installed.unready`.
*/
function readyChecks(apps, installed) {
	return apps.flatMap((app) => {
		if (!app.ready) return [];
		if (app.requires !== void 0 && !installed.paths.has(app.requires)) return [];
		const found = app.command.map((name) => installed.commands.get(name)).find(Boolean);
		return found ? [{
			id: app.id,
			argv: [found, ...app.ready]
		}] : [];
	});
}
const parent = (path) => {
	const cut = path.replace(/\/+$/, "").lastIndexOf("/");
	return cut > 0 ? path.slice(0, cut) : "/";
};
/** The folder a target's app starts in. */
const cwdOf = (target) => target.kind === "dir" ? target.dir : target.kind === "file" ? target.dir ?? parent(target.file) : void 0;
/**
* An app's arguments for a target, its placeholders filled; a file with no line loses `:{line}`.
* Each value goes in through a function, so a `$&` or `$$` in a path or a link stays as it is.
*/
function fill(args, target) {
	const line = target.kind === "file" && target.line !== void 0 ? String(target.line) : void 0;
	const dir = cwdOf(target);
	const put = (text, name, value) => text.replaceAll(name, () => value);
	return args.map((arg) => {
		let out = line === void 0 ? put(put(arg, ":{line}", ""), "{line}", "1") : put(arg, "{line}", line);
		if (dir !== void 0) out = put(out, "{dir}", dir);
		if (target.kind === "file") out = put(out, "{file}", target.file);
		if (target.kind === "url") out = put(out, "{url}", target.url);
		return out;
	});
}
/** `open -a Terminal` and the like: a macOS app takes a folder, and nothing to run in it. */
const runsPrograms = (shell) => !/(^|\/)open$/.test(shell.command[0] ?? "");
/** The app's own command for a target: its first installed executable and the filled arguments. */
function own(app, installed, target) {
	const args = app[target.kind];
	if (!args) return void 0;
	if (app.requires !== void 0 && !installed.paths.has(app.requires)) return void 0;
	const found = app.command.map((name) => installed.commands.get(name)).find(Boolean);
	return found ? [found, ...fill(args, target)] : void 0;
}
/**
* The apps that take a target, in the list's order. One that is not installed keeps its place and
* says why, so the rows never move.
*/
function choices(apps, installed, target) {
	const cwd = cwdOf(target);
	const shell = apps.find((app) => app.id === TERMINAL);
	return apps.filter((app) => app[target.kind]).map((app) => {
		const argv = own(app, installed, target);
		if (!argv) return {
			app,
			unavailable: "not installed"
		};
		if (installed.unready?.has(app.id)) return {
			app,
			unavailable: "not set up"
		};
		if (!app.terminal) return {
			app,
			argv,
			cwd
		};
		const window = shell && cwd !== void 0 && runsPrograms(shell) && !installed.unready?.has(shell.id) ? own(shell, installed, {
			kind: "dir",
			dir: cwd
		}) : void 0;
		return window ? {
			app,
			argv: [...window, ...argv],
			cwd
		} : {
			app,
			unavailable: "no terminal to run it in"
		};
	});
}
/** The app a target goes to when nobody picks: the first one in the list that can run. */
const preferred = (offered) => offered.find((choice) => choice.argv);
/**
* Put before a command, starts it without waiting: its output is closed and, where `setsid` is
* there (Linux, GNU or busybox), it gets a session of its own, so it outlives the call that
* started it. A background child of a shell without job control leads no process group, so
* `setsid` needs no `-f`, which busybox lacks.
*/
const DETACH = [
	"sh",
	"-c",
	"exec >/dev/null 2>&1 </dev/null; if command -v setsid >/dev/null; then setsid \"$@\" & else \"$@\" & fi",
	"sh"
];

export { moreText as A, tokens as B, clamp as C, inline as D, hitSpans as E, textOf as F, ctxOf as H, truncate as I, truncateSpans as L, scrolled as M, span as N, line as O, spansWidth as P, wrapSpans as R, cellWidth as S, escapeMarkdown as T, holds as U, can as V, surfaces as W, ringLanding as _, probeArgv as a, block as b, readyChecks as c, ring as d, scrollPane as f, ringKey as g, isSeatRest as h, preferred as i, rail as j, literal as k, keysHint as l, SEAT as m, choices as n, readConfig as o, stack as p, configPath as r, readProbe as s, DETACH as t, paintLines as u, seated as v, controlStyle as w, capital as x, blank as y, meaningOf as z };