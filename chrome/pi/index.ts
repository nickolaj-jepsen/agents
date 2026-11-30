import { CustomEditor, createLocalBashOperations } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { execFile } from "node:child_process";
import { basename } from "node:path";

// src/lib/frame.ts
const liveFrame = (mode, hasUI) => mode === "tui" && hasUI;

// ../../lib/shared/actions/src/invoke.ts
/**
* Runs `/<action>` the way its own command does, and returns whether a plugin was there to run it:
* false when none registered it, so the caller can say which part of its frame has nothing behind
* it.
*/
const invokeAction = (host, action) => {
	if (!host.getCommands().some((c) => c.name === action && c.source === "extension")) return false;
	host.sendUserMessage(`/${action}`, { expandPromptTemplates: true });
	return true;
};

// src/pi/actions.ts
/**
* Runs one of pi's own keybinding actions, or says what to press when the editor has none: `hint`
* is pi's default key, or the sentence to print for an action pi binds no key to.
*/
const appAction = (state, id, hint) => (ctx) => {
	const handler = state.editor?.actionHandlers.get(id);
	if (handler) handler();
	else ctx.ui.notify(`chrome: ${hint}`, "info");
};
/**
* Invokes the checkout action another plugin owns, through pi's own command path. Ignored while
* another overlay has the keyboard: the dispatched command would stack a second one on it.
*/
const checkout = (pi, state, action) => (ctx) => {
	const focus = state.tui?.getFocusedComponent?.();
	if (focus && focus !== state.editor) return;
	if (!invokeAction(pi, action)) ctx.ui.notify(`chrome: no /${action} plugin is installed`, "warning");
};
const createActions = (pi, state) => ({
	/** Where the session is: the folder in an editor, a terminal or the file manager, and its path. */
	folder: checkout(pi, state, "open"),
	/** The branch, its repository and its pull request: the git menu. */
	git: checkout(pi, state, "git"),
	model: ((ctx) => {
		const focus = state.tui?.getFocusedComponent?.();
		if (focus && focus !== state.editor) {
			focus.handleInput?.("\x1B");
			return;
		}
		return appAction(state, "app.model.select", "press ctrl+l")(ctx);
	}),
	effort: appAction(state, "app.thinking.cycle", "press shift+tab"),
	tools: ((ctx) => ctx.ui.setToolsExpanded(!ctx.ui.getToolsExpanded())),
	thinking: appAction(state, "app.thinking.toggle", "press ctrl+t"),
	tree: appAction(state, "app.session.tree", "pi binds no key to its session tree here")
});

// ../../lib/kits/core/src/tokens.ts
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
		* The widest a choice's label may be, in cells, before a graphical surface sets it as text
		* under a Button of its `short` word: a Button never wraps and runs off a 420-pixel pane.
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

// ../../lib/kits/core/src/icons.ts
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

// ../../lib/kits/core/src/lines.ts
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

// ../../lib/kits/core/src/surfaces.ts
const fact = (value, note, source) => ({
	value,
	note,
	source
});
const unverified = (hint) => ({
	unverified: true,
	hint
});
const README = "lib/kits/README.md, What still differs between the clients";
const CLAUDE_MD = "49167447:skills/agent-plugin-dev/references/claude.md, Graphical surfaces (extension 2.1.327)";
const TYPES = "claude-code types, Elements (apps/*/.claude-types/claude-code/index.d.ts, `pnpm drive types <app>`)";
/**
* The table. Surfaces are the rows, capabilities the columns; each column's value type is
* `CapValues`, which the `satisfies` clause checks, and the literals stay for the types below.
*/
const surfaces = {
	pi: {
		drawing: "terminal",
		keyFocus: fact("kit", "the extension owns every key and draws its own pointer", README),
		hover: fact("kit", "pi reports the pointer; the kit bolds the label", README),
		hotkeys: fact(true, "the caller owns the binding; the key is drawn dim after the label", "lib/kits/buttons/src/manifest.ts, feature `bind`"),
		window: fact(true, "the kit draws ↑/↓ more and moves `top`", "lib/kits/list/src/manifest.ts, feature `window`"),
		framesPane: fact(false, "the kit draws a sheet's edges", "lib/kits/sheet/src/manifest.ts, feature `edges`"),
		inputRows: fact(1, "pi's field is one row and follows the cursor", README + ", Blocks"),
		input: fact(true, "pi's own field, in the row an `input` slot keeps", README + ", Blocks"),
		select: unverified(),
		progress: unverified(),
		svg: fact(false, "pi draws cells; there is no vector element", "pi-tui has no image or vector component"),
		textSize: fact(false, "the terminal has one size", TYPES + ", TextProps.size"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: unverified(),
		transcriptKeyScroll: unverified(),
		images: fact(false, "pi-tui has no image component", "pi-tui exports (no Image)"),
		cells: fact(true, "the kit lays out every line in cells: a row is cut to its room, and there is no toolbar line or element for a host to draw", README)
	},
	"claude-terminal": {
		drawing: "terminal",
		keyFocus: fact("ring", "a parked ring plus a `ui.focus` hook put the kit's pointer on the row", README),
		hover: fact("painter", "the engine inverts a Button under the pointer; the painter swaps the row's colours first", README),
		hotkeys: fact(true, "a Button's `hotkey` presses it while the plugin's site holds the focus", TYPES + ", ButtonProps.hotkey"),
		window: fact(true, "the wheel reaches the mod as `ui.scroll`; the kit moves `top`", "lib/kits/list/src/manifest.ts, feature `window`"),
		framesPane: fact(true, "a pane or box has the engine's frame and Close; a mod draws `sheetHead` and the body", README + ", A panel over the screen"),
		inputRows: fact("many", "the engine's field wraps, and stands alone on its rows", README + ", Blocks"),
		input: fact(true, "the engine's `Input`", TYPES + ", Elements.terminal"),
		select: fact(true, "the engine's `Select`", TYPES + ", Elements.terminal"),
		progress: fact(true, "the engine's `Progress`", TYPES + ", Elements.terminal"),
		svg: fact(false, "the terminal's table has no `Svg`", TYPES + ", Elements.terminal"),
		textSize: fact(false, "the terminal has one size and ignores `size`", TYPES + ", TextProps.size"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: unverified(),
		transcriptKeyScroll: unverified(),
		images: fact(true, "the terminal's table has an `Image`", TYPES + ", Elements.terminal"),
		cells: fact(true, "the kit lays out every line in cells: a row is cut to its room, and there is no toolbar line or element for a host to draw", README)
	},
	vscode: {
		drawing: "gui",
		keyFocus: fact("host", "the host draws a Button's focus itself", "lib/kits/band/src/manifest.ts, feature `focus`"),
		hover: fact("host", "the host draws a Button's hover state itself", "lib/kits/buttons/src/manifest.ts, feature `hover`"),
		hotkeys: fact(false, "the webview does not act on a Button's `hotkey` (checked live)", "lib/kits/buttons/src/manifest.ts, feature `bind`; VS Code extension 2.1.327"),
		window: fact(false, "the surface scrolls the pane, so there is no window for the kit to move", "lib/kits/list/src/manifest.ts, feature `window`"),
		framesPane: fact(true, "the host frames the pane and owns its Close", "lib/kits/sheet/src/manifest.ts, feature `edges`"),
		inputRows: fact(1, "an `Input` is one line", CLAUDE_MD),
		input: fact(true, "the extension's table has an `Input`", TYPES + ", Elements.vscode"),
		select: fact(true, "the extension's table has a `Select`", TYPES + ", Elements.vscode"),
		progress: fact(true, "the extension's table has a `Progress`", TYPES + ", Elements.vscode"),
		svg: fact(true, "drawn as an image, so it cannot take theme colours: check a light theme", TYPES + ", SvgProps (the editor draws an image)"),
		textSize: fact(false, "the webview draws a Text's colour, dimColor, bold, italic and underline, and no `size`: every Text is the body's size. A Markdown heading has real sizes", "extension 2.1.330 webview/index.js, the Text style function (read; probed live: every role drew 13px)"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: fact(false, "a Button's label never wraps; a long one overflows a narrow pane", CLAUDE_MD),
		transcriptKeyScroll: fact(false, "scrolling to a key inside a mod's AssistantMessage is denied or does nothing", CLAUDE_MD),
		images: fact(false, "the table has no `Image`: the host shows an image itself, and a mod draws nothing there", TYPES + ", Elements.vscode (`Image` is the terminal's alone)"),
		cells: fact(false, "the host lays out and wraps; the kit sets no width in cells", README + ", Draw on Claude Desktop and VS Code")
	},
	desktop: {
		drawing: "gui",
		keyFocus: unverified(),
		hover: unverified(),
		hotkeys: unverified(),
		window: unverified(),
		framesPane: unverified(),
		inputRows: unverified(),
		input: fact(true, "the extension's table has an `Input`, as VS Code's does; never driven", TYPES + ", Elements.desktop"),
		select: fact(true, "the extension's table has a `Select`, as VS Code's does; never driven", TYPES + ", Elements.desktop"),
		progress: unverified("the table has a `Progress`"),
		svg: fact(true, "drawn as an image, or in a sandboxed frame when `isInteractive`", TYPES + ", SvgProps; never driven"),
		textSize: fact(true, "`size` maps to the surface's type sizes", TYPES + ", TextProps.size"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: unverified(),
		transcriptKeyScroll: fact(true, "the engine supports targeting element keys; Answer already relies on it for Desktop review, not verified live", TYPES + ", ui.scroll; apps/answer/src/claude.tsx, roundActions"),
		images: fact(false, "the table has no `Image`: the host shows an image itself, and a mod draws nothing there", TYPES + ", Elements.desktop (`Image` is the terminal's alone)"),
		cells: fact(false, "the host lays out and wraps; the kit sets no width in cells", README + ", Draw on Claude Desktop and VS Code")
	},
	mobile: {
		drawing: "gui",
		keyFocus: unverified(),
		hover: unverified(),
		hotkeys: unverified(),
		window: unverified(),
		framesPane: unverified(),
		inputRows: unverified(),
		input: fact(false, "an app is sent an `Input` only if it named it in `draws` on its `ui_attach`; the kit's apps name none", TYPES + ", Elements.mobile"),
		select: fact(false, "an app is sent a `Select` only if it named it in `draws` on its `ui_attach`; the kit's apps name none", TYPES + ", Elements.mobile"),
		progress: fact(false, "an app is sent a `Progress` only if it named it in `draws`; its Box and Text otherwise", TYPES + ", Elements.mobile"),
		svg: fact(true, "drawn in a web view", TYPES + ", SvgProps"),
		textSize: fact(true, "`size` maps to the surface's type sizes", TYPES + ", TextProps.size"),
		boxPress: fact(false, "a Box has no press handler", TYPES + ", BoxProps"),
		labelWraps: unverified(),
		transcriptKeyScroll: unverified(),
		images: fact(false, "the table has no `Image`: the host shows an image itself, and a mod draws nothing there", TYPES + ", Elements.mobile (`Image` is the terminal's alone)"),
		cells: fact(false, "the host lays out and wraps; the kit sets no width in cells", README + ", Draw on Claude Desktop and VS Code")
	}
};

// ../../lib/kits/core/src/paint/pi.ts
const ROLE = {
	text: "text",
	dim: "dim",
	accent: "accent",
	success: "success",
	warning: "warning",
	error: "error",
	code: "mdCode",
	link: "mdLink",
	border: "borderMuted"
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

// ../../lib/shared/status/src/line.ts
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
/** Cells `parts` take, with the gap between each two. */
const partsWidth = (parts, gap = 2) => parts.reduce((sum, part, i) => sum + (i === 0 ? 0 : gap) + cellWidth(part.text), 0);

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
			regions: []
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
				})))
			};
		}
		return {
			line: border("─".repeat(width)),
			regions: []
		};
	};
	return { drawTop };
};

// src/lib/config.ts
const ROLES = [
	"text",
	"dim",
	"accent",
	"success",
	"warning",
	"error",
	"code",
	"link",
	"border"
];
/** Every value `roles.effort` takes. */
const EFFORT_ROLES = [...ROLES, "thinking"];
/** The frame as anyone gets it: pi's theme, and no assumption about anyone's account. */
const NEUTRAL = {
	roles: {
		provider: "dim",
		model: "dim",
		effort: "thinking",
		path: "dim"
	},
	watched: [],
	routed: [],
	names: {}
};
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isRole = (value) => ROLES.includes(value);
/** `provider/id`, split at the first slash; undefined when it is not one. */
const routedModel = (entry) => {
	const cut = entry.indexOf("/");
	if (cut <= 0 || cut === entry.length - 1) return void 0;
	return {
		provider: entry.slice(0, cut),
		id: entry.slice(cut + 1)
	};
};
const strings = (value, where, problems) => {
	if (!Array.isArray(value)) {
		problems.push({
			where,
			problem: "expected a list of words"
		});
		return;
	}
	const kept = [];
	value.forEach((entry, i) => {
		if (typeof entry === "string" && entry.trim() !== "") kept.push(entry.trim());
		else problems.push({
			where: `${where}[${i}]`,
			problem: "expected a word"
		});
	});
	return kept;
};
/** What the frame makes of a parsed configuration file, and what it had to refuse. */
const parseConfig = (value) => {
	const problems = [];
	const config = {
		roles: { ...NEUTRAL.roles },
		watched: [],
		routed: [],
		names: {}
	};
	if (value === void 0) return {
		config,
		problems
	};
	if (!isRecord(value)) {
		problems.push({
			where: "",
			problem: "expected an object"
		});
		return {
			config,
			problems
		};
	}
	for (const key of Object.keys(value)) if (![
		"roles",
		"watched",
		"routed",
		"names"
	].includes(key)) problems.push({
		where: key,
		problem: "unknown setting, ignored"
	});
	if (value.roles !== void 0) {
		if (!isRecord(value.roles)) problems.push({
			where: "roles",
			problem: "expected an object"
		});
		else for (const [key, role] of Object.entries(value.roles)) {
			if (!(key in NEUTRAL.roles)) {
				problems.push({
					where: `roles.${key}`,
					problem: "unknown word, ignored"
				});
				continue;
			}
			if (key === "effort" ? !EFFORT_ROLES.includes(role) : !isRole(role)) {
				problems.push({
					where: `roles.${key}`,
					problem: `expected one of ${(key === "effort" ? EFFORT_ROLES : ROLES).join(", ")}`
				});
				continue;
			}
			if (key === "effort") config.roles.effort = role;
			else config.roles[key] = role;
		}
	}
	if (value.watched !== void 0) {
		const watched = strings(value.watched, "watched", problems);
		if (watched) config.watched = watched;
	}
	if (value.routed !== void 0) {
		const routed = strings(value.routed, "routed", problems);
		if (routed) config.routed = routed.filter((entry) => {
			if (routedModel(entry)) return true;
			problems.push({
				where: "routed",
				problem: `"${entry}" is not provider/id`
			});
			return false;
		});
	}
	if (value.names !== void 0) {
		if (!isRecord(value.names)) problems.push({
			where: "names",
			problem: "expected an object"
		});
		else {
			const names = {};
			for (const [id, name] of Object.entries(value.names)) {
				if (typeof name !== "string" || name.trim() === "") {
					problems.push({
						where: `names.${id}`,
						problem: "expected a word"
					});
					continue;
				}
				names[id] = name.trim();
			}
			config.names = names;
		}
	}
	return {
		config,
		problems
	};
};
/** The configuration file's text, parsed and validated; absent text is the neutral configuration. */
const readConfig = (text) => {
	if (text === void 0) return {
		config: NEUTRAL,
		problems: []
	};
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return {
			config: NEUTRAL,
			problems: [{
				where: "",
				problem: `not JSON: ${error.message}`
			}]
		};
	}
	return parseConfig(parsed);
};
/** The role a word is painted in; the effort chip's `thinking` is painted by pi's own level colour. */
const roleFor = (config, word) => config.roles[word];
/** A model's short name for a narrow row: the configured one, or the catalogue's own collapsed. */
const nameFor = (config, model, fallback) => config.names[model.id] ?? fallback;

// src/pi/config.ts
/**
* The configuration the host supplies, if it supplies one: `$PI_CHROME_CONFIG` names a JSON file
* with the person's roles, watched providers, router models and short model names. The palette
* itself stays pi's own theme, and no preferred model is chosen here — which model answers is pi's
* setting. Reading it at the boundary is what keeps a typo a notification rather than a broken
* frame: what does not parse falls back to the neutral value.
*
* A session that never sets the variable gets the neutral frame, so the plugin is installable with
* no configuration at all.
*/
/** The variable that names the configuration file, as a host writes it. */
const CONFIG_ENV = "PI_CHROME_CONFIG";
/** The host's configuration, or the neutral one: a file that cannot be read is a problem, not a throw. */
const loadConfig = (env = process.env) => {
	const file = env[CONFIG_ENV];
	if (!file) return {
		config: NEUTRAL,
		problems: []
	};
	let text;
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		return {
			config: NEUTRAL,
			problems: [{
				where: "",
				problem: `cannot be read: ${error.message}`
			}],
			source: file
		};
	}
	return {
		...readConfig(text),
		source: file
	};
};
/** Says what of the host's configuration the frame refused, and what it used instead. */
const reportConfig = (ctx, loaded) => {
	for (const { where, problem } of loaded.problems) ctx.ui.notify(`chrome: ${loaded.source ?? "PI_CHROME_CONFIG"}${where ? ` ${where}:` : ""} ${problem}`, "warning");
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
		this.chrome.borderDrawn = true;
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
				Promise.resolve().then(() => action(ctx)).catch((error) => ctx.ui.notify(`chrome: ${String(error)}`, "error"));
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

// ../../lib/shared/status/src/format.ts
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

// ../../lib/shared/status/src/footer.ts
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
	let speed = true;
	let cost = true;
	let readings = true;
	let effort = true;
	let alarms = true;
	let path = true;
	let pathShort = false;
	let shortModel = false;
	let modelText = input.model.text;
	let branch = "full";
	const compose = () => {
		const left = [
			provider && input.provider ? providerShort ? squeezed(input.provider) : input.provider : void 0,
			{
				...input.model,
				text: modelText,
				spans: modelText === input.model.text ? input.model.spans : void 0
			},
			effort ? input.effort : void 0,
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
			shortModel = true;
			modelText = input.model.short ?? input.model.text;
		},
		() => pathShort = true,
		() => branch = "glyph",
		() => alarms = false,
		() => {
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
		const lit = layout.git.action !== void 0 && layout.git.id === hovered;
		for (const s of spansOf(layout.git)) spans.push({
			...s,
			role: lit && s.role === "dim" ? "text" : s.role,
			bold: lit ? true : s.bold,
			hit: layout.git.action ? layout.git.id : s.hit
		});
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

// ../../lib/shared/status/src/readings.ts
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

// ../../lib/shared/status/src/model-names.ts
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
/** The provider squeezed for a narrow line: `OpenCode Go` collapses to its last word. */
const providerShortName = (name) => name.slice(name.lastIndexOf(" ") + 1) || name;
/** The name collapsed for a narrow line; the footer's second tier. */
const modelAlias = (model) => {
	let alias = modelName(model);
	for (const [pattern, replacement] of ALIAS_PATTERNS) alias = alias.replace(pattern, replacement);
	return alias.replace(/\s+/g, " ").trim() || modelName(model);
};

// ../../lib/shared/status/src/git.ts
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
	else if (line.startsWith("# branch.upstream ")) upstream = true;
	else if (line.startsWith("# branch.ab ")) {
		const match = /\+(\d+) -(\d+)/.exec(line);
		if (match) {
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
		staged,
		unstaged,
		untracked,
		conflicts,
		ahead,
		behind,
		operation
	};
};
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
const branchPart = (state, pr, mode, folder) => {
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
	return {
		id: "branch",
		text: spans.map((s) => s.text).join(""),
		spans
	};
};

// src/pi/git.ts
/**
* Git branch, status and pull request for the footer, refreshed off the render path:
* `git status --porcelain=v2` runs asynchronously, so rendering never waits on a subprocess, and it
* is asked again on a timer as well as after pi's own events because other sessions share the
* checkout. The branch's pull request is a linked glyph, looked up with `gh` only when something
* could have changed it: the session starting, the branch moving, a first push, or a command that
* pushes or edits a pull request.
*/
const PR_TIMEOUT_MS = 5e3;
const PR_COMMAND = /\bgit\s+push\b|\bgh\s+pr\s+(create|merge|close|reopen|edit|ready)\b/;
const POLL_MS = 2e3;
/** The files git leaves under `.git`, as this process can reach them. */
const gitFiles = {
	exists: (path) => existsSync(path),
	read: (path) => {
		try {
			return readFileSync(path, "utf8");
		} catch {
			return "";
		}
	}
};
/** Git branch, status and pull request for the footer, refreshed off the render path. */
const createGit = (chrome) => {
	let gitState;
	let gitDir;
	let gitBusy = false;
	let gitQueued = false;
	let gitTimer;
	let pollTimer;
	let polling = false;
	let activeCwd = "";
	let currentPr = null;
	let prLookup = 0;
	let prDirty = false;
	let ghMissing = false;
	const runGit = (cwd, args) => new Promise((resolve) => {
		execFile("git", [
			"--no-optional-locks",
			"-C",
			cwd,
			...args
		], {
			timeout: 3e3,
			maxBuffer: 32 << 20
		}, (error, stdout) => resolve(error ? null : stdout));
	});
	/** The branch's pull request, `null` for none, `undefined` when gh could not say. */
	const fetchPr = (cwd) => new Promise((resolve) => {
		execFile("gh", [
			"pr",
			"view",
			"--json",
			"url,number,state,isDraft"
		], {
			cwd,
			timeout: PR_TIMEOUT_MS,
			maxBuffer: 65536
		}, (error, stdout, stderr) => {
			if (error) {
				if (error.code === "ENOENT") ghMissing = true;
				resolve(/no pull requests found|no git remotes found/.test(stderr) ? null : void 0);
				return;
			}
			try {
				const data = JSON.parse(stdout);
				const state = data.isDraft ? "draft" : data.state === "MERGED" ? "merged" : data.state === "CLOSED" ? "closed" : "open";
				resolve({
					url: data.url,
					number: data.number,
					state
				});
			} catch {
				resolve(void 0);
			}
		});
	});
	const setPr = (pr) => {
		if (currentPr?.url === pr?.url && currentPr?.state === pr?.state) return;
		currentPr = pr;
		chrome.tui?.requestRender();
	};
	/** Looks the branch's pull request up again; a failed lookup keeps the branch's last answer. */
	const refreshPr = async (state) => {
		const lookup = ++prLookup;
		if (!state.branch || !state.upstream) {
			setPr(null);
			return;
		}
		if (ghMissing) return;
		const pr = await fetchPr(activeCwd);
		if (lookup !== prLookup || pr === void 0) return;
		setPr(pr);
	};
	const resolveGitDir = async (cwd) => {
		if (gitDir) return gitDir;
		gitDir = (await runGit(cwd, [
			"rev-parse",
			"--path-format=absolute",
			"--git-dir"
		]))?.trim() || void 0;
		return gitDir ?? null;
	};
	/** Serialized state, so a poll that learned nothing new does not repaint the TUI. */
	const stateKey = (state) => state ? JSON.stringify(state) : "";
	const refreshGit = async () => {
		if (gitBusy) {
			gitQueued = true;
			return;
		}
		gitBusy = true;
		const cwd = activeCwd;
		try {
			const dir = await resolveGitDir(cwd);
			if (!dir) {
				const changed = gitState !== null;
				gitState = null;
				prDirty = false;
				prLookup++;
				setPr(null);
				if (changed) chrome.tui?.requestRender();
				return;
			}
			const status = await runGit(cwd, [
				"status",
				"--porcelain=v2",
				"--branch"
			]);
			if (!status) {
				gitDir = void 0;
				return;
			}
			const previous = gitState;
			const next = parseStatus(status, detectOperation(gitFiles, dir));
			const changed = stateKey(previous) !== stateKey(next);
			gitState = next;
			const lookup = prDirty || previous == null || previous.branch !== next.branch || previous.upstream !== next.upstream;
			prDirty = false;
			if (previous?.branch !== next.branch) setPr(null);
			if (lookup) refreshPr(next);
			if (changed) chrome.tui?.requestRender();
		} finally {
			gitBusy = false;
			if (gitQueued) {
				gitQueued = false;
				scheduleGit(50);
			}
		}
	};
	const scheduleGit = (delay = 400) => {
		if (gitTimer) clearTimeout(gitTimer);
		gitTimer = setTimeout(() => {
			gitTimer = void 0;
			refreshGit().catch(() => {});
		}, delay);
		gitTimer.unref?.();
	};
	const armPoll = () => {
		if (!polling || pollTimer) return;
		pollTimer = setTimeout(() => {
			pollTimer = void 0;
			refreshGit().catch(() => {}).finally(armPoll);
		}, POLL_MS);
		pollTimer.unref?.();
	};
	return {
		view: (mode) => branchPart(gitState, currentPr, mode, basename(activeCwd)),
		schedule: scheduleGit,
		/** Keep asking while the footer is on screen; stops on `dispose`. */
		startPolling: () => {
			polling = true;
			armPoll();
		},
		/** Looks the pull request up again with the next status, which sees the command's effect. */
		markPrDirty: () => {
			prDirty = true;
		},
		/** Points this at the session's cwd, which never changes, and asks git once. */
		start: (cwd) => {
			activeCwd = cwd;
			scheduleGit(0);
		},
		dispose: () => {
			polling = false;
			if (gitTimer) clearTimeout(gitTimer);
			if (pollTimer) clearTimeout(pollTimer);
			pollTimer = void 0;
		}
	};
};

// src/pi/footer.ts
/**
* The line under the editor: the model answering, and where the session is working. The parts are
* the footer's (`../lib/footer.ts`); this finds the words and paints them, follows the pointer and
* sends a click to the action the part names.
*
* The meters live on the editor's top border while it is drawn, and come here when it is not: a
* dialog over the editor takes the border with it, and the context pressure does not stop being
* true because a picker is open.
*/
const CACHE_WARN_PCT = 90;
const CACHE_ERROR_PCT = 50;
/** pi's colour for a thinking level, as its editor border paints it; the text is left uncoloured on error. */
const thinkingBorderColour = (theme, level) => {
	try {
		return theme.getThinkingBorderColor(level);
	} catch {
		return;
	}
};
const providerName = (ctx, provider) => {
	try {
		return ctx.modelRegistry.getProviderDisplayName(provider);
	} catch {
		return;
	}
};
/** The physical provider behind the session's last reply, which a router's own name hides. */
const answeringProvider = (ctx) => {
	const branch = ctx.sessionManager.getBranch();
	for (let i = branch.length - 1; i >= 0; i--) {
		const entry = branch[i];
		if (entry?.type !== "message" || entry.message.role !== "assistant") continue;
		if (entry.message.stopReason === "error" || entry.message.stopReason === "aborted") continue;
		return entry.message.provider;
	}
};
const createFooter = (pi, state, git, stats, config, controls) => {
	let regions = [];
	/** Cost and speed as text; `undefined` when there is nothing worth showing. */
	const meterTexts = (ctx, model) => {
		const s = stats.statsFor(ctx, model);
		const paid = (model?.cost.input ?? 0) > 0 || (model?.cost.output ?? 0) > 0;
		return {
			cost: s.cost > 0 || paid ? formatCost(s.cost) : void 0,
			speed: !ctx.isIdle() && s.speed !== void 0 && Number.isFinite(s.speed) && s.speed > 0 ? `${Math.round(s.speed)} t/s` : void 0
		};
	};
	/** What the editor's top border shows: the context, then the meters. */
	const measurements = () => {
		const ctx = state.ctx;
		if (!ctx) return {
			percent: void 0,
			window: 0,
			meters: []
		};
		const model = ctx.model;
		const usage = stats.contextFor(ctx, model);
		const { cost, speed } = meterTexts(ctx, model);
		const meters = [];
		if (cost !== void 0) meters.push({
			id: "cost",
			text: cost
		});
		if (speed !== void 0) meters.push({
			id: "speed",
			text: speed
		});
		return {
			percent: usage?.percent ?? void 0,
			window: usage?.contextWindow || model?.contextWindow || 0,
			meters
		};
	};
	/** The provider a router model reached, when the host named the model as a router. */
	const routedName = (ctx, model) => {
		if (!config.routed.some((entry) => {
			const name = routedModel(entry);
			return name?.provider === model.provider && name.id === model.id;
		})) return void 0;
		const provider = answeringProvider(ctx);
		if (!provider || provider === model.provider) return void 0;
		return providerName(ctx, provider);
	};
	/** The parts the footer asks the layout for. */
	const partsFor = (ctx, footerData) => {
		const model = ctx.model;
		const thinking = ctx.thinkingLevel ?? pi.getThinkingLevel();
		const provider = model ? providerName(ctx, model.provider) : void 0;
		const path = splitPath(ctx.cwd, homedir());
		const s = stats.statsFor(ctx, model);
		const alarms = [];
		if (s.cacheHit !== void 0 && s.cacheHit < CACHE_WARN_PCT) alarms.push({
			id: "cache",
			text: `cache ${Math.round(s.cacheHit)}%`,
			role: s.cacheHit < CACHE_ERROR_PCT ? "error" : "warning"
		});
		const bordered = state.borderDrawn;
		state.borderDrawn = false;
		const percent = bordered ? void 0 : stats.contextFor(ctx, model)?.percent;
		if (percent != null) alarms.push({
			id: "context",
			text: `ctx ${Math.floor(percent)}%`,
			role: contextRole(percent)
		});
		const { cost, speed } = meterTexts(ctx, model);
		const reached = model ? routedName(ctx, model) : void 0;
		const modelText = model ? sanitizeLabel(`${model.name || model.id}${reached ? ` (${reached})` : ""}`) : "no model";
		const statuses = [...footerData.getExtensionStatuses()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([, text], index) => {
			const plain = sanitizeLabel(text);
			return plain ? [{
				id: `status-${index}`,
				text: plain,
				role: "dim"
			}] : [];
		});
		return {
			provider: provider === void 0 ? void 0 : {
				id: "model",
				text: sanitizeLabel(provider),
				short: providerShortName(sanitizeLabel(provider)),
				role: roleFor(config, "provider"),
				action: "model"
			},
			model: {
				id: "model",
				text: modelText,
				...model ? { short: sanitizeLabel(nameFor(config, { id: model.id }, modelAlias(model))) } : {},
				role: model && config.watched.includes(model.provider) ? "error" : roleFor(config, "model"),
				bold: true,
				action: "model"
			},
			effort: model?.reasoning && thinking ? effortPart(thinking, {
				...roleFor(config, "effort") === "thinking" ? {} : { role: roleFor(config, "effort") },
				action: "effort"
			}) : void 0,
			statuses,
			alarms,
			cost: cost !== void 0 && !bordered ? {
				id: "cost",
				text: cost
			} : void 0,
			speed: speed !== void 0 && !bordered ? {
				id: "speed",
				text: speed
			} : void 0,
			path: {
				id: "path",
				text: path.parent + path.name,
				short: path.name,
				role: "text",
				spans: [{
					text: path.parent,
					role: roleFor(config, "path")
				}, {
					text: path.name,
					role: "text"
				}],
				action: "open"
			},
			git: (mode) => {
				const part = git.view(mode);
				return part ? {
					...part,
					action: "git"
				} : null;
			}
		};
	};
	const renderLine = (width, theme, footerData) => {
		const ctx = state.ctx;
		if (!ctx) {
			regions = [];
			return "";
		}
		const layout = layoutFooter(width, partsFor(ctx, footerData), state.hover);
		regions = layout.regions;
		const thinking = ctx.thinkingLevel ?? pi.getThinkingLevel();
		const levelColour = config.roles.effort === "thinking" ? thinkingBorderColour(theme, thinking) : void 0;
		const paint = (span) => {
			if (span.hit !== "effort") return paintSpan(theme, span);
			if (state.hover === "effort") return paintSpan(theme, {
				text: span.text,
				role: "text",
				bold: true
			});
			return levelColour ? levelColour(span.text) : paintSpan(theme, span);
		};
		return layout.spans.map(paint).join("");
	};
	const mount = (ctx) => {
		ctx.ui.setFooter((tui, theme, footerData) => {
			state.tui = tui;
			const unsubscribe = footerData.onBranchChange(() => {
				git.schedule(0);
				tui.requestRender();
			});
			git.schedule(0);
			git.startPolling();
			return {
				render: (width) => [renderLine(width, theme, footerData)],
				invalidate: () => {},
				handleMouse: (event) => {
					if (event.type === "move") {
						state.setHover(regionAt(regions, event.x)?.id);
						return;
					}
					const region = event.type === "click" && event.button === "left" && !event.alt && !event.shift && !event.ctrl ? regionAt(regions, event.x) : void 0;
					const action = region ? controls[region.action] : void 0;
					if (!action) return void 0;
					Promise.resolve().then(() => action(ctx)).catch((error) => ctx.ui.notify(`chrome: ${String(error)}`, "error"));
					return { handled: true };
				},
				dispose: () => {
					unsubscribe();
					git.dispose();
				}
			};
		});
	};
	pi.on("session_start", (_event, ctx) => {
		if (!state.live) return;
		git.start(ctx.cwd);
		mount(ctx);
	});
	const repaint = () => {
		if (!state.live) return;
		state.tui?.requestRender();
	};
	const repaintAndGit = () => {
		repaint();
		git.schedule();
	};
	const rescan = () => {
		stats.reset();
		repaint();
	};
	pi.on("model_select", repaint);
	pi.on("thinking_level_select", repaint);
	pi.on("message_start", repaint);
	pi.on("message_end", repaint);
	pi.on("agent_start", repaint);
	pi.on("session_info_changed", repaint);
	pi.on("turn_end", repaintAndGit);
	pi.on("agent_end", repaintAndGit);
	pi.on("session_compact", rescan);
	pi.on("session_tree", rescan);
	pi.on("tool_result", (event) => {
		const input = event.input;
		if (event.toolName === "bash" && typeof input?.command === "string") {
			if (PR_COMMAND.test(input.command)) git.markPrDirty();
		}
	});
	pi.on("tool_execution_end", repaintAndGit);
	const bash = createLocalBashOperations();
	pi.on("user_bash", (event) => {
		if (!state.live) return;
		const prCommand = PR_COMMAND.test(event.command);
		return { operations: { exec: async (command, cwd, options) => {
			try {
				return await bash.exec(command, cwd, options);
			} finally {
				if (prCommand) git.markPrDirty();
				repaint();
				git.schedule(0);
			}
		} } };
	});
	pi.on("session_shutdown", () => {
		git.dispose();
		regions = [];
	});
	return { measurements };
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

// src/pi/state.ts
const HOVER_MS = 1500;
const createState = () => {
	let timer;
	const state = {
		ctx: void 0,
		live: false,
		tui: void 0,
		editor: void 0,
		borderDrawn: false,
		hover: void 0,
		setHover: (group) => {
			if (timer) clearTimeout(timer);
			timer = group ? setTimeout(() => state.setHover(void 0), HOVER_MS) : void 0;
			timer?.unref?.();
			if (state.hover === group) return;
			state.hover = group;
			state.tui?.requestRender();
		}
	};
	return state;
};

// src/lib/stats.ts
/** What a session entry cost, by pi's own accounting across every branch the session took. */
const entryCost = (entry) => {
	const usd = (usage) => usage?.cost?.total ?? 0;
	switch (entry.type) {
		case "message": return entry.message?.role === "assistant" || entry.message?.role === "toolResult" ? usd(entry.message.usage) : 0;
		case "usage":
		case "compaction":
		case "branch_summary": return usd(entry.usage);
		default: return 0;
	}
};
const MIN_SPEED_OUTPUT_TOKENS = 100;
const MIN_CACHE_PROMPT_TOKENS = 2e3;
const MIN_SPEED_MS = 500;
/**
* Cost, cache health and speed over the session's entries. `model` is the one answering now, so a
* speed measured for another model is not passed off as this one's.
*/
const collectStats = (entries, model) => {
	let cost = 0;
	let cacheHit;
	let lastSpeed;
	let warmModel;
	const caching = /* @__PURE__ */ new Set();
	for (const entry of entries) {
		cost += entryCost(entry);
		if (entry.type === "compaction" || entry.type === "branch_summary") {
			warmModel = void 0;
			cacheHit = void 0;
			continue;
		}
		const message = entry.type === "message" ? entry.message : void 0;
		if (!message || message.role !== "assistant" || !message.usage) continue;
		const usage = message.usage;
		const key = `${message.provider}/${message.model}`;
		const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
		if (usage.cacheRead + usage.cacheWrite > 0) caching.add(key);
		if (key !== warmModel) {
			warmModel = key;
			cacheHit = void 0;
		} else if (prompt >= 2e3) cacheHit = usage.cacheRead / prompt * 100;
		if (message.durationMs !== void 0 && message.durationMs >= 500 && usage.output >= 100 && message.stopReason !== "error" && message.stopReason !== "aborted" && message.provider !== void 0 && message.model !== void 0) lastSpeed = {
			provider: message.provider,
			model: message.model,
			value: usage.output / (message.durationMs / 1e3)
		};
	}
	const speed = model && lastSpeed?.provider === model.provider && lastSpeed.model === model.id ? lastSpeed.value : void 0;
	return {
		cost,
		cacheHit: warmModel && caching.has(warmModel) ? cacheHit : void 0,
		speed
	};
};

// src/pi/stats.ts
const modelKey = (model) => model ? `${model.provider}/${model.id}` : "";
const memoizeOnSession = (compute) => {
	let cache;
	const get = (ctx, ...args) => {
		const session = ctx.sessionManager;
		const key = [
			session.getSessionId(),
			session.getLeafId(),
			modelKey(args[0])
		].join("\n");
		if (cache?.key === key) return cache.value;
		const value = compute(ctx, ...args);
		cache = {
			key,
			value
		};
		return value;
	};
	return {
		get,
		reset: () => cache = void 0
	};
};
/** Cost, cache health, speed and context usage for the session, recomputed when either moves. */
const createStats = () => {
	const stats = memoizeOnSession((ctx, model) => collectStats(ctx.sessionManager.getEntries(), model));
	const context = memoizeOnSession((ctx) => ctx.getContextUsage());
	return {
		statsFor: (ctx, model) => stats.get(ctx, model),
		contextFor: (ctx, model) => context.get(ctx, model),
		/** After a compaction or a move through the session tree, which rewrite or rewind the leaf. */
		reset: () => {
			stats.reset();
			context.reset();
		}
	};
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
/** `apps/claude-peers`' notification around an inbound approval; a frame only listens. */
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
function chrome(pi) {
	const loaded = loadConfig();
	const state = createState();
	const userWait = createUserWait(pi);
	const identity = createIdentity(pi, userWait);
	const hooks = createEditorHooks();
	publishEditorHooks(pi, hooks);
	pi.on("session_start", (_event, ctx) => {
		state.ctx = ctx;
		state.live = liveFrame(ctx.mode, ctx.hasUI);
	});
	let reported = false;
	pi.on("session_start", (_event, ctx) => {
		if (!state.live || reported) return;
		reported = true;
		reportConfig(ctx, loaded);
	});
	const git = createGit(state);
	const actions = createActions(pi, state);
	const stats = createStats();
	/** What a control named on either row does; the footer and the border share one map. */
	const controls = {
		model: actions.model,
		effort: actions.effort,
		open: actions.folder,
		git: actions.git,
		tools: actions.tools,
		thinking: actions.thinking,
		tree: actions.tree
	};
	const footer = createFooter(pi, state, git, stats, loaded.config, controls);
	const measurements = createMeasurements(pi, state);
	createTitle(pi, state, identity, userWait);
	const border = createBorder(state, identity);
	const painters = { top: (width, hidden, paint, status) => border.drawTop(width, hidden, paint, status, measurements.levels(footer.measurements())) };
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

export { chrome as default };