import { Type } from "typebox";
import { Input, Key, Markdown, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";

// src/lib/draft.ts
const DRAFT_ENTRY = "questions-draft";
const isAnswered = (draft) => draft.picked.length > 0 || draft.text.trim() !== "";
/** Ignore incompatible session records rather than letting them break the terminal renderer. */
function isQuestionsDraft(value) {
	if (!value || typeof value !== "object") return false;
	const { drafts, notes, tab, row, editing } = value;
	return Array.isArray(drafts) && drafts.every((draft) => Boolean(draft) && typeof draft === "object" && Array.isArray(draft.picked) && draft.picked.every((index) => Number.isInteger(index) && index >= 0) && typeof draft.text === "string") && Array.isArray(notes) && notes.every((note) => typeof note === "string") && Number.isInteger(tab) && tab >= 0 && Number.isInteger(row) && row >= 0 && (editing === void 0 || editing === "answer" || editing === "note");
}
/**
* A previous round's answer as a draft: options it names are picked, anything
* else is what the user typed, which is where those answers came from.
*
* Single-select enforces mutual exclusion between a picked option and a write-in.
*/
function draftFrom(question, values) {
	const picked = [];
	const typed = [];
	for (const value of values) {
		const index = question.options.findIndex((option) => option.label === value);
		if (index >= 0) picked.push(index);
		else typed.push(value);
	}
	const sorted = [...new Set(picked)].sort((left, right) => left - right);
	if (question.multiSelect) return {
		picked: sorted,
		text: typed.join(", ")
	};
	if (sorted.length > 0) return {
		picked: [sorted[0]],
		text: ""
	};
	return {
		picked: [],
		text: typed.join(", ")
	};
}
/**
* Build initial drafts, notes, tab, row, and edit state from previous answers and
* an optional saved session draft. Deduplicates, sorts, bounds, and drops unknown fields.
*/
function restoreDrafts(questions, previous = [], saved) {
	const tabCount = questions.length > 1 ? questions.length + 1 : questions.length;
	if (isQuestionsDraft(saved) && saved.drafts.length === questions.length && saved.notes.length === questions.length) {
		const drafts = saved.drafts.map((draft, index) => {
			const question = questions[index];
			const valid = [...new Set(draft.picked.filter((picked) => picked >= 0 && picked < question.options.length))].sort((left, right) => left - right);
			return {
				picked: question.multiSelect ? valid : draft.text.trim() !== "" ? [] : valid.slice(0, 1),
				text: draft.text
			};
		});
		const notes = [...saved.notes];
		const tab = Math.max(0, Math.min(saved.tab, Math.max(0, tabCount - 1)));
		const question = tab < questions.length ? questions[tab] : void 0;
		const editing = question ? saved.editing : void 0;
		let row = 0;
		if (question) {
			if (editing === "answer") row = question.options.length;
			else if (editing === "note") row = question.options.length + 1;
			else row = Math.max(0, Math.min(saved.row, question.options.length + 1));
		}
		return {
			drafts,
			notes,
			tab,
			row,
			editing
		};
	}
	const was = (question) => previous.find((answer) => answer.header === question.header && answer.question === question.question);
	const drafts = questions.map((question) => {
		const answer = was(question);
		return answer ? draftFrom(question, answer.values) : {
			picked: [],
			text: ""
		};
	});
	const notes = questions.map((question) => was(question)?.note ?? "");
	const firstQuestion = questions[0];
	const firstDraft = drafts[0];
	return {
		drafts,
		notes,
		tab: 0,
		row: firstQuestion ? firstDraft?.picked[0] ?? (firstDraft?.text.trim() ? firstQuestion.options.length : 0) : 0,
		editing: void 0
	};
}
/**
* Stable identity for a questionnaire across retries.
* Property order in model-authored JSON is not part of a questionnaire's identity.
*/
function questionKey(questions) {
	return JSON.stringify(questions.map(({ header, question, options, multiSelect }) => ({
		header,
		question,
		multiSelect: multiSelect ?? false,
		options: options.map(({ label, description, preview }) => ({
			label,
			description,
			preview
		}))
	})));
}
/** Recover the latest pending draft from a session branch's custom entries. */
function restorePendingDraft(entries) {
	let pending = null;
	for (const entry of entries) {
		if (entry.type !== "custom" || entry.customType !== "questions-draft") continue;
		const data = entry.data;
		if (data === null) pending = null;
		else if (typeof data?.key === "string" && isQuestionsDraft(data.draft)) pending = {
			key: data.key,
			draft: data.draft
		};
	}
	return pending;
}
/** The answers one question contributes, options first and a typed one last. */
function valuesOf(question, draft) {
	const text = draft.text.trim();
	return [...draft.picked.flatMap((picked) => {
		const option = question.options[picked];
		return option ? [option.label] : [];
	}), ...text ? [text] : []];
}
/** Flatten all answered questions with trimmed notes for the tool result. */
function collectAnswers(questions, drafts, notes) {
	const answers = [];
	questions.forEach((question, index) => {
		const draft = drafts[index];
		if (!draft) return;
		const values = valuesOf(question, draft);
		if (values.length > 0) {
			const note = notes[index]?.trim() ?? "";
			answers.push({
				header: question.header,
				question: question.question,
				values,
				...note ? { note } : {}
			});
		}
	});
	return answers;
}

// src/lib/types.ts
/**
* The questionnaire's contract with the model and dialog data types.
* Kept apart from `pi.ts` so the limits the model is told about in the tool
* schema and the ones enforced here are the same numbers.
*/
const TOOL_NAME = "ask_user_question";
/** Limits, also stated to the model in the tool schema. */
const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 4;
const MIN_OPTIONS = 2;
const HEADER_MAX = 16;
const LABEL_MAX = 60;
/** The always-present row for an answer the options do not cover. */
const TYPE_SOMETHING = "Type something.";
/**
* Every reason a call cannot be rendered, in one message.
*
* All findings are reported at once: a model that has to fix a header and a
* label should not need two round trips to hear about both.
*/
function validateQuestions(questions) {
	const problems = [];
	if (questions.length === 0) problems.push("ask at least one question");
	if (questions.length > 4) problems.push(`ask at most ${4} questions`);
	questions.forEach((question, index) => {
		const at = `question ${index + 1}`;
		if (question.header.length > 16) problems.push(`${at}: header is ${question.header.length} characters, the limit is ${16}`);
		if (question.options.length < 2 || question.options.length > 4) problems.push(`${at}: give ${2}-${4} options`);
		question.options.forEach((option, optionIndex) => {
			if (option.label.length > 60) problems.push(`${at}, option ${optionIndex + 1}: label is ${option.label.length} characters, the limit is ${60}`);
			if (option.preview !== void 0 && question.multiSelect) problems.push(`${at}, option ${optionIndex + 1}: previews need a single-select question`);
		});
	});
	return problems.length > 0 ? problems.join("; ") : void 0;
}
/** One answer per line, with its note beneath, as every message about answers reads. */
function answerLines(answers) {
	const lines = [];
	for (const answer of answers) {
		lines.push(`- ${answer.header}: ${answer.values.join(", ")}`);
		if (answer.note) lines.push(`  note: ${answer.note}`);
	}
	return lines;
}
/** What the model sees: the answers as a list it can act on, or the refusal. */
function formatResult(result) {
	if (result.interrupted) return "The questions were interrupted, not answered or declined. Do not treat this as a decision.";
	if (result.cancelled) return "The user cancelled the questions without answering. Do not treat this as a decision.";
	return ["The user answered:", ...answerLines(result.answers)].join("\n");
}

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
/**
* The class's cap in columns in a room `columns` wide, or the content width for `auto`.
* @param content The widest line in cells; only `auto` reads it.
*/
function widthCap(cls, columns, content = 0) {
	const cap = (n) => Math.max(1, Math.min(n, columns));
	if (cls === "wide") return cap(columns - tokens.width.wideMargin);
	if (cls === "auto") return cap(Math.min(content, tokens.width.dialog));
	return cap(tokens.width[cls]);
}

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
/** Cells a panel's rail and its gap take: a row of a panel starts this far in. */
const PANEL_INSET = cellWidth(tokens.glyph.rail) + tokens.gutter;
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

// ../../packages/ui/core/src/paint/pi.ts
/** Paints styled lines for pi: theme colours, and where each control is on its row. */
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
function markdownTheme(theme) {
	const color = (role) => (text) => theme.fg(role, text);
	return {
		heading: color("mdHeading"),
		link: color("mdLink"),
		linkUrl: color("mdLinkUrl"),
		code: color("mdCode"),
		codeBlock: color("mdCodeBlock"),
		codeBlockBorder: color("mdCodeBlockBorder"),
		quote: color("mdQuote"),
		quoteBorder: color("mdQuoteBorder"),
		hr: color("mdHr"),
		listBullet: color("mdListBullet"),
		bold: (text) => theme.bold(text),
		italic: (text) => theme.italic(text),
		underline: (text) => theme.underline(text),
		strikethrough: (text) => theme.strikethrough(text),
		highlightCode(code, lang) {
			try {
				return getMarkdownTheme().highlightCode?.(code, lang) ?? code.split("\n").map(color("mdCodeBlock"));
			} catch {
				return code.split("\n").map(color("mdCodeBlock"));
			}
		}
	};
}
/**
* Block Markdown by pi's own renderer, at most `max` lines, the last of a cut one ending in
* `…`. A line in a default style ends with it still open and pi pads every line to the
* terminal's edge, so each is closed here.
*/
function markdownLines(theme, text, width, style, max = 1e400) {
	const lines = new Markdown(text, 0, 0, markdownTheme(theme), style).render(width).map((row) => row.trimEnd());
	if (lines.length > max) {
		lines.length = Math.max(0, max);
		const last = lines.pop();
		if (last !== void 0) lines.push(truncateToWidth(last, Math.max(0, width - 1), "") + (style?.color ?? String)("…"));
	}
	return lines.map((row) => `${row}\x1b[0m`);
}
const slotRows = (theme, slot) => markdownLines(theme, slot.text, slot.width, slot.isDim ? { color: (text) => theme.fg("dim", text) } : void 0, slot.max).map((row) => " ".repeat(slot.indent) + row);
/** The marks a moving state takes in turn, and how long each stays. */
const SPINNER_MARKS = [
	"⠋",
	"⠙",
	"⠹",
	"⠸",
	"⠼",
	"⠴",
	"⠦",
	"⠧",
	"⠇",
	"⠏"
];
/**
* @param width pi's own measure has the last word: a line it counts wider is cut, since pi
* refuses a render with one that does not fit.
*/
function paintLines(theme, lines, width, { fill = false, frame } = {}) {
	const out = {
		lines: [],
		fields: [],
		hits: [],
		cells: []
	};
	const push = (text, hit, cells) => {
		const fit = visibleWidth(text) > width ? truncateToWidth(text, width, "") : text;
		out.lines.push(fill ? fit + " ".repeat(Math.max(0, width - visibleWidth(fit))) : fit);
		out.hits.push(hit);
		out.cells.push(cells);
	};
	for (const l of lines) {
		if (l.slot?.kind === "input") {
			const lead = paintSpans(theme, l.slot.lead);
			const tail = paintSpans(theme, l.slot.tail ?? []);
			const hang = l.slot.hang ? paintSpans(theme, l.slot.hang) : " ".repeat(visibleWidth(lead));
			const rows = l.slot.rows ?? 1;
			out.fields.push({
				row: out.lines.length,
				rows,
				lead,
				hang,
				tail,
				width: l.slot.width
			});
			push(lead + " ".repeat(l.slot.width) + tail, void 0, []);
			const under = hang + " ".repeat(l.slot.width) + tail;
			for (let row = 1; row < rows; row++) push(under, void 0, []);
			continue;
		}
		if (l.slot?.kind === "markdown") {
			for (const row of slotRows(theme, l.slot)) push(row, l.hit, []);
			continue;
		}
		const cells = [];
		let at = 0;
		let text = "";
		let spans = l.spans;
		if (l.slot?.kind === "spinner" && frame !== void 0) {
			const { label } = l.slot;
			const at = spans.findIndex((s) => s.text.trim() !== "" && label.startsWith(s.text));
			const lead = spans[at - 1];
			if (at > 0 && lead && lead.text.length >= 2 && lead.text.trim() === "") spans = [
				...spans.slice(0, at - 1),
				{
					...lead,
					text: lead.text.slice(2)
				},
				{
					text: `${SPINNER_MARKS[Math.abs(frame) % SPINNER_MARKS.length]} `,
					role: "accent"
				},
				...spans.slice(at)
			];
		}
		for (const s of spans) {
			const end = at + visibleWidth(s.text);
			const last = cells[cells.length - 1];
			if (s.hit !== void 0) {
				if (last && last.hit === s.hit && last.end === at) last.end = end;
				else cells.push({
					start: at,
					end,
					hit: s.hit
				});
			}
			text += paintSpan(theme, s);
			at = end;
		}
		if (l.hit !== void 0 && !cells.length) {
			const drawn = visibleWidth(l.spans.map((s) => s.text).join("").trimEnd());
			if (drawn > 0) cells.push({
				start: 0,
				end: drawn,
				hit: l.hit
			});
		}
		push(text, l.hit, cells);
	}
	return out;
}
/** One line painted, for where a caller places rows itself. */
function paintLine(theme, l, width) {
	const painted = paintLines(theme, [l], width);
	return {
		text: painted.lines[0] ?? "",
		cells: painted.cells[0] ?? []
	};
}
/** The control at cell `x` of a painted row. */
const cellAt = (cells, x) => cells?.find((cell) => x >= cell.start && x < cell.end);
/** Lines painted, for where only the rows are wanted. */
const draw = (theme, lines, width) => paintLines(theme, lines, width).lines;
/** One run of text in a style of the kit. */
const paintText = (theme, text, style = {}) => paintSpan(theme, {
	...style,
	text
});
/** Cells a painted row takes, by pi's measure. */
const paintedWidth = (text) => visibleWidth(text);
/** A painted row cut with `…` or padded with spaces to exactly `width` cells. */
const fitPainted = (text, width) => truncateToWidth(text, Math.max(0, width), "…", true);
/** A painted row cut to `width` cells, with nothing to mark the cut. */
const cutPainted = (text, width) => truncateToWidth(text, Math.max(0, width), "");

// ../../packages/ui/components/card/src/contract.ts
/**
* The question card's contract: its model, what each drawing is given, and the intents a list of
* choices sends back. No host imports.
*/
const cardFields = modelFields()([
	"heading",
	"choices",
	"note",
	"steps",
	"summaries",
	"closing",
	"width"
]);
/** A digit picks by a row's place, not by the letter printed on it. */
function digitChoice(key) {
	return /^[1-9]$/.test(key) ? Number(key) - 1 : -1;
}

// src/lib/keys.ts
/** Pure key-intent resolver for the questions dialog. */
/**
* Resolve a normalized key event against the dialog's current mode.
*
* `Ctrl+C` is always an immediate cancel — even while editing a field or
* confirming discard — because it means "stop", not "ask".
*/
function resolveKey(event, ctx) {
	if (event.kind === "named" && event.key === "ctrl+c") return { kind: "cancel" };
	if (ctx.editing) {
		if (event.kind === "named") {
			if (event.key === "escape") return { kind: "stopEditing" };
			if (event.key === "enter") return { kind: "commitText" };
			if (event.key === "tab") return {
				kind: "cycleTab",
				delta: 1
			};
			if (event.key === "shift+tab") return {
				kind: "cycleTab",
				delta: -1
			};
		}
		return { kind: "editInput" };
	}
	if (ctx.confirming) return event.kind === "named" && event.key === "enter" ? { kind: "cancel" } : { kind: "clearConfirming" };
	if (event.kind === "named") {
		switch (event.key) {
			case "escape": return { kind: "askCancel" };
			case "up": return {
				kind: "move",
				delta: -1
			};
			case "down": return {
				kind: "move",
				delta: 1
			};
			case "tab":
			case "right": return {
				kind: "cycleTab",
				delta: 1
			};
			case "shift+tab":
			case "left": return {
				kind: "cycleTab",
				delta: -1
			};
			case "shift+up":
			case "shift+down": {
				const delta = event.key === "shift+down" ? 3 : -3;
				if (ctx.isReview) return {
					kind: "scrollReview",
					delta
				};
				if (ctx.hasPreviewScroll) return {
					kind: "scrollPreview",
					delta
				};
				return {
					kind: "scrollQuestion",
					delta
				};
			}
			case "shift+left":
			case "shift+right": return {
				kind: "scrollQuestion",
				delta: event.key === "shift+right" ? 3 : -3
			};
			case "enter": return ctx.isReview ? { kind: "submit" } : { kind: "activateRow" };
		}
		return;
	}
	const { data } = event;
	if (data === "k") return {
		kind: "move",
		delta: -1
	};
	if (data === "j") return {
		kind: "move",
		delta: 1
	};
	if (data === "n" && !ctx.isReview) return {
		kind: "startEditing",
		field: "note"
	};
	if (data === "s" && ctx.isMultiSelect) return { kind: "submitMultiSelect" };
	if (ctx.isReview) {
		const index = digitChoice(data);
		return index >= 0 && index < ctx.questionCount ? {
			kind: "goTab",
			tab: index
		} : void 0;
	}
	if (data === " ") return { kind: "toggleRow" };
	const slot = /^[a-e]$/i.test(data) ? data.toUpperCase().charCodeAt(0) - 65 : digitChoice(data);
	if (slot >= 0 && slot < ctx.choiceCount) return {
		kind: "pickSlot",
		slot
	};
}

// ../../packages/ui/components/card/src/terminal.ts
/** The question card's parts as styled lines: the one drawing both terminals paint. */
const GAP$1 = " ".repeat(tokens.gutter);
/** What a person can press on a card: in the accent on the keyboard's card, quiet elsewhere. */
const keyRole = (state) => state.active ? "accent" : "dim";
/**
* The column every row of a card keeps for the focus pointer, as blank cells: what a host sets
* before a row of its own, such as an input, to line it up with the card's.
*/
const CARD_INSET = " ".repeat(cellWidth(tokens.glyph.pointer) + 1);
/** The pointer column of one row: the pointer where the keyboard is, else blank. */
const pointerLead = (isFocused = false) => isFocused ? [span(tokens.glyph.pointer, {
	role: "text",
	bold: true
}), span(" ")] : [span(CARD_INSET)];
/**
* The question: the pointer column, its label, then the title hanging from it. That it is
* answered is the rail's to say.
*/
function heading(h, width) {
	return block(inline(h.title, {
		role: "text",
		bold: true
	}), width, { lead: [...pointerLead(h.focused), ...h.label ? [span(h.label + GAP$1, { role: keyRole(h) })] : []] });
}
/**
* One answer: the pointer column, its key, its mark and its words, wrapped to hang under their
* first line. Only a chosen one takes a colour, the accent.
*/
function choice(c, width) {
	const { chosen = false, literal: isLiteral = false, focused = false, hovered = false } = c;
	const marks = c.multiple ? tokens.glyph.multi : tokens.glyph.single;
	const isLit = chosen || focused || hovered;
	const label = controlStyle({
		primary: chosen,
		highlighted: focused || hovered,
		rest: isLiteral ? "dim" : "text"
	});
	const words = [...isLiteral ? literal(c.text, label) : inline(c.text, isLit ? label : {}), ...c.aside ? [span(c.aside, { role: "dim" })] : []];
	const mark = chosen ? {
		role: "accent",
		bold: true
	} : { role: "dim" };
	const lead = [
		...pointerLead(focused),
		span(c.key || " ", { role: keyRole(c) }),
		span(" "),
		span(chosen ? marks.on : marks.off, mark),
		span(" ")
	];
	const hang = [span(" ".repeat(spansWidth(lead)))];
	return [...block(words, width, {
		lead,
		hang,
		hit: c.hit
	}), ...c.detail ? block(inline(c.detail, { role: "dim" }), width, {
		lead: hang,
		hang,
		max: c.detailLines ?? 3,
		hit: c.hit
	}) : []];
}
const NOTE_LABEL = "Note: ";
/**
* The card's note after the pointer column and its label, or the invitation to add one, with the
* card's other control (`aside`) after it where the row has room.
*/
function note(n, width) {
	const isLit = n.focused || n.hovered;
	const style = controlStyle({
		highlighted: isLit,
		rest: "dim"
	});
	const label = n.label ?? "Note: ";
	const room = width - cellWidth(CARD_INSET) - cellWidth(label);
	const words = isLit ? style : { role: n.value ? "text" : "dim" };
	const rows = clamp(n.value || (n.invitation ?? "Add a note"), room, { max: n.max }).map((text, i) => [...i ? [span(CARD_INSET + " ".repeat(cellWidth(label)))] : [...pointerLead(n.focused), span(label, isLit ? style : { role: "dim" })], span(text, words)]);
	const { aside } = n;
	const [first] = rows;
	if (!(aside && !n.value && rows.length === 1 && first && spansWidth(first) + tokens.gutter + cellWidth(aside.text) <= width)) return rows.map((spans) => line(spans, n.hit));
	return [line([
		...n.hit ? hitSpans(first, n.hit) : first,
		span(GAP$1),
		span(aside.text, {
			...controlStyle({
				highlighted: aside.hovered,
				rest: "dim"
			}),
			hit: aside.hit
		})
	])];
}
/**
* The steps of several questions on one row, each a control: the longest name is shortened
* first, and with no room for names only the short labels stay. `undefined` when even those do
* not fit.
*/
function steps(all, width) {
	const rule = tokens.glyph.rule;
	const gaps = Math.max(0, all.length - 1);
	const marked = all.filter(({ name }) => name).length;
	const fixed = all.reduce((n, step) => n + cellWidth(step.short), 0) + 2 * marked;
	const roomy = ` ${rule.repeat(tokens.gutter)} `;
	const tight = ` ${rule} `;
	const gap = width >= fixed + gaps * cellWidth(roomy) + marked * 2 ? roomy : width >= fixed - marked + gaps * cellWidth(tight) ? tight : rule;
	const base = fixed + gaps * cellWidth(gap);
	const widths = all.map((step) => step.name ? cellWidth(step.name) + 1 : 0);
	const isCompact = width < base + widths.filter(Boolean).length * 2;
	if (width < base - marked) return void 0;
	let overflow = base + widths.reduce((n, w) => n + w, 0) - width;
	while (!isCompact && overflow > 0) {
		widths[widths.indexOf(Math.max(...widths))]--;
		overflow--;
	}
	const spans = [];
	all.forEach((step, i) => {
		if (i) spans.push(span(gap, { role: "border" }));
		const mark = step.current ? tokens.glyph.pointer : step.done ? tokens.glyph.done : " ";
		const label = step.short + (!isCompact && step.name ? ` ${truncate(step.name, (widths[i] ?? 1) - 1)}` : "");
		const caption = controlStyle({
			primary: step.current,
			highlighted: step.hovered,
			rest: step.done || !step.name ? "text" : "dim"
		});
		if (step.name) {
			spans.push(span(mark, {
				role: step.current ? "accent" : "dim",
				hit: step.hit
			}));
			if (!isCompact) spans.push(span(" ", { hit: step.hit }));
		}
		spans.push(span(label, {
			...caption,
			hit: step.hit
		}));
	});
	return line(spans);
}
/** A numbered question's answers, one per line, then its note. */
function summary(s, width) {
	const prefix = s.label + GAP$1;
	const indent = span(" ".repeat(cellWidth(prefix)));
	const room = width - cellWidth(prefix);
	if (room < 1) return [];
	const label = controlStyle({ highlighted: s.hovered });
	const head = clamp(s.title, room).map((text, i) => line([i ? indent : span(prefix, { role: "dim" }), span(text, {
		role: "text",
		bold: true
	})], s.hit));
	const bullet = s.values.length > 1 && room > 2 ? `${tokens.glyph.bullet} ` : "";
	const answers = s.values.flatMap(({ text, literal: isLiteral }) => block(isLiteral ? literal(text, s.hovered ? label : {}) : inline(text, s.hovered ? label : {}), width, {
		lead: [indent, ...bullet ? [span(bullet, { role: "dim" })] : []],
		hang: [indent, ...bullet ? [span(" ".repeat(cellWidth(bullet)))] : []],
		hit: s.hit
	}));
	const missing = clamp("Not answered", room).map((text) => line([indent, span(text, s.hovered ? label : { role: "dim" })], s.hit));
	const noted = s.note ? clamp(s.note, room - cellWidth(NOTE_LABEL)).map((text, i) => line([indent, span((i ? " ".repeat(cellWidth(NOTE_LABEL)) : NOTE_LABEL) + text, { role: "dim" })], s.hit)) : [];
	return [
		...head,
		...answers.length ? answers : missing,
		...noted
	];
}
/** The nonempty sections of a card, `gap` between them: for rows that are not lines yet. */
function sectionsOf(gap, ...parts) {
	return parts.filter((part) => part.length > 0).flatMap((part, i) => i ? [gap, ...part] : part);
}

// src/lib/layout.ts
/** Pure frame geometry, windowing, pagination, and mouse hit-testing helpers. */
const MIN_WIDTH = 28;
const RESERVED_ROWS = 10;
const MAX_ROWS = 24;
const GAP = " ".repeat(tokens.gutter);
/** The cells a card's row keeps for the pointer. */
const INSET = cellWidth(CARD_INSET);
function letter(index) {
	return String.fromCharCode(65 + index);
}
function writeInLead(index) {
	return `${GAP}${letter(index)} › `;
}
/** Frame geometry for a terminal size, or `null` when narrower than `MIN_WIDTH`. */
function computeFrameLayout(width, terminalRows, hasPreview) {
	if (width < 28) return null;
	const split = hasPreview && width >= tokens.splitFrom;
	const inset = 2 * captionFrameLayout.x;
	const contentWidth = split ? widthCap("split", width) : Math.min(width, tokens.prose + inset);
	const inner = contentWidth - inset;
	return {
		split,
		inset,
		contentWidth,
		inner,
		budget: Math.max(9, Math.min(24, terminalRows - 10) - captionFrameLayout.chrome),
		choiceWidth: split ? Math.floor((inner - GAP.length) * tokens.splitRatio) : inner
	};
}
/** Clamp a scroll offset and compute the visible `[start, end)` window. */
function sliceWindow(total, offset, room) {
	const safeRoom = Math.max(0, room);
	const maxOffset = Math.max(0, total - safeRoom);
	const start = Math.min(Math.max(0, offset), maxOffset);
	return {
		start,
		end: Math.min(total, start + safeRoom),
		maxOffset
	};
}
/**
* Paginate variable-height choice blocks into stable pages that keep choices
* whole when possible and keep `focusedRow` in view.
*/
function paginateBlocks(blockHeights, focusedRow, room) {
	if (blockHeights.length === 0) return {
		fits: true,
		start: 0,
		end: 0,
		limit: room,
		overflow: false,
		above: 0,
		below: 0
	};
	if (blockHeights.reduce((sum, height) => sum + height, 0) <= room) return {
		fits: true,
		start: 0,
		end: blockHeights.length,
		limit: room,
		overflow: false,
		above: 0,
		below: 0
	};
	const limit = Math.max(1, room - 1);
	const target = Math.max(0, Math.min(focusedRow, blockHeights.length - 1));
	let start = 0;
	let end = 0;
	let used = 0;
	while (end <= target) {
		start = end;
		used = blockHeights[end++];
		while (end < blockHeights.length && used + blockHeights[end] <= limit) used += blockHeights[end++];
	}
	return {
		fits: false,
		start,
		end,
		limit,
		overflow: used > limit,
		above: start,
		below: blockHeights.length - end
	};
}
/** Decide whether review summaries fit spaced, fit compact, or need scrolling. */
function sliceReview(spacedLength, compactLength, offset, room) {
	if (spacedLength <= room) return {
		mode: "spaced",
		maxOffset: 0
	};
	if (compactLength <= room) return {
		mode: "compact",
		maxOffset: 0
	};
	const limit = Math.max(1, room - 1);
	const maxOffset = Math.max(0, spacedLength - limit);
	const start = Math.min(Math.max(0, offset), maxOffset);
	return {
		mode: "scrolled",
		start,
		end: start + limit,
		maxOffset,
		total: spacedLength
	};
}
/** Translate frame-relative mouse coordinates to body-relative coordinates. */
function bodyCoords(eventX, eventY) {
	return {
		x: eventX - captionFrameLayout.x,
		row: eventY - captionFrameLayout.y
	};
}
/** Return the item hit at body `(x, row)` when `x` is over the row's own text. */
function hitAt(hits, x, row) {
	const hit = hits.get(row);
	return hit && x < hit.to ? hit.item : void 0;
}
/** Parse a `step:<n>` caption hit id into its tab index. */
function captionHitStep(hit) {
	if (!hit?.startsWith("step:")) return void 0;
	const index = Number(hit.slice(5));
	return Number.isInteger(index) && index >= 0 ? index : void 0;
}
/** Parse a `key:<n>` footer hit id into its button index. */
function footerHitIndex(hit) {
	if (!hit?.startsWith("key:")) return void 0;
	const index = Number(hit.slice(4));
	return Number.isInteger(index) && index >= 0 ? index : void 0;
}
/** Determine which scrollable region a mouse wheel event targets. */
function wheelTarget(x, row, previewCells, previewMax, questionRows, questionMaxOffset) {
	if (previewMax > 0 && previewCells && row >= previewCells.top && row < previewCells.bottom && x >= previewCells.left) return "preview";
	if (row >= questionRows.start && row < questionRows.end && questionMaxOffset > 0) return "question";
	return "list";
}
/** Compute the x column inside an active `Input` field for a body-relative click x. */
function editInputX(field, rowIndex, x) {
	const prefix = cellWidth(field === "note" ? CARD_INSET + NOTE_LABEL : writeInLead(rowIndex)) - INSET;
	return Math.max(0, x - prefix);
}

// src/lib/state.ts
/** Build the dialog's tabs: one per question, plus Review when there is more than one. */
function tabsOf(questions) {
	const tabs = questions.map((_, index) => ({
		kind: "question",
		index
	}));
	if (questions.length > 1) tabs.push({ kind: "review" });
	return tabs;
}
/** Interactive rows on a question tab: options, the custom write-in, and the note. */
function itemsOf(question) {
	if (!question) return [];
	const items = question.options.map((_, index) => ({
		kind: "option",
		index
	}));
	items.push({ kind: "custom" });
	items.push({ kind: "note" });
	return items;
}
/** Return to the answer already given, or start on the first option. */
function firstChoice(question, draft) {
	if (!question) return 0;
	return draft?.picked[0] ?? (draft?.text.trim() ? question.options.length : 0);
}
/** Two items are the same target when they name the same thing. */
function sameItem(left, right) {
	if (left.kind !== right.kind) return false;
	if (left.kind === "option" && right.kind === "option") return left.index === right.index;
	return true;
}
function headerOf(question) {
	return question.header.trim() || "Question";
}
function currentTab(state) {
	return state.tabs[state.tab] ?? state.tabs[0];
}
function currentQuestionIndex(state) {
	const tab = currentTab(state);
	return tab.kind === "question" ? tab.index : void 0;
}
function currentQuestion(state) {
	const index = currentQuestionIndex(state);
	return index === void 0 ? void 0 : state.questions[index];
}
function createDialogState(questions, previous = [], saved) {
	const restored = restoreDrafts(questions, previous, saved);
	return {
		questions,
		tabs: tabsOf(questions),
		drafts: restored.drafts,
		notes: restored.notes,
		tab: restored.tab,
		row: restored.row,
		editing: restored.editing,
		warning: void 0,
		confirming: false,
		questionOffset: 0,
		previewOffset: 0,
		previewFor: void 0,
		reviewOffset: 0,
		hoverTab: void 0,
		hoverClose: void 0,
		hoverReview: void 0,
		hoverButton: void 0,
		hoverRow: void 0
	};
}
function snapshotOf(state) {
	return {
		drafts: state.drafts.map((draft) => ({
			picked: [...draft.picked],
			text: draft.text
		})),
		notes: [...state.notes],
		tab: state.tab,
		row: state.row,
		...state.editing ? { editing: state.editing } : {}
	};
}
function clampOffset(offset, step, max) {
	if (max <= 0) return 0;
	return Math.max(0, Math.min(max, offset + step));
}
function clearHover(state) {
	if (!(state.hoverTab !== void 0 || state.hoverReview !== void 0 || state.hoverButton !== void 0 || state.hoverRow !== void 0 || state.hoverClose !== void 0)) return {
		state,
		changed: false
	};
	return {
		state: {
			...state,
			hoverTab: void 0,
			hoverClose: void 0,
			hoverReview: void 0,
			hoverButton: void 0,
			hoverRow: void 0
		},
		changed: true
	};
}
function moveRow(state, step, reviewMaxOffset = 0) {
	if (state.editing) return state;
	if (currentTab(state).kind === "review") {
		const next = clampOffset(state.reviewOffset, step, reviewMaxOffset);
		return next === state.reviewOffset ? state : {
			...state,
			reviewOffset: next
		};
	}
	const items = itemsOf(currentQuestion(state));
	if (items.length === 0) return state;
	const row = (state.row + step % items.length + items.length) % items.length;
	return {
		...state,
		row,
		warning: void 0
	};
}
function goTab(state, tab) {
	const clampedTab = Math.max(0, Math.min(tab, Math.max(0, state.tabs.length - 1)));
	const nextTab = state.tabs[clampedTab];
	const question = nextTab?.kind === "question" ? state.questions[nextTab.index] : void 0;
	const draft = nextTab?.kind === "question" ? state.drafts[nextTab.index] : void 0;
	return {
		...clearHover(state).state,
		questionOffset: 0,
		previewOffset: 0,
		previewFor: void 0,
		reviewOffset: 0,
		tab: clampedTab,
		row: firstChoice(question, draft),
		editing: void 0,
		warning: void 0
	};
}
function cycleTab(state, step) {
	if (state.tabs.length < 2) return state;
	return goTab(state, (state.tab + step + state.tabs.length) % state.tabs.length);
}
function startEditing(state, field) {
	const index = currentQuestionIndex(state);
	if (index === void 0) return state;
	if (state.editing === field) return state;
	const row = itemsOf(state.questions[index]).findIndex((item) => item.kind === (field === "note" ? "note" : "custom"));
	return {
		...state,
		editing: field,
		row,
		warning: void 0
	};
}
function stopEditing(state) {
	return {
		...state,
		editing: void 0,
		warning: void 0
	};
}
function saveWriteIn(state, index, text) {
	const draft = state.drafts[index];
	const question = state.questions[index];
	if (!draft || !question) return state;
	const nextDraft = {
		picked: !text.trim() || question.multiSelect ? draft.picked : [],
		text
	};
	const drafts = state.drafts.map((entry, i) => i === index ? nextDraft : entry);
	return {
		...state,
		drafts
	};
}
function saveNote(state, index, text) {
	if (index < 0 || index >= state.notes.length) return state;
	const notes = state.notes.map((entry, i) => i === index ? text : entry);
	return {
		...state,
		notes
	};
}
/**
* Save the active text field and, for a single-select answer, advance.
* A note saves in place without leaving the tab.
*/
function commitText(state, rawText) {
	const index = currentQuestionIndex(state);
	if (index === void 0 || !state.editing) return { state };
	const text = rawText.trim();
	if (state.editing === "note") return { state: {
		...saveNote(state, index, text),
		editing: void 0,
		warning: void 0
	} };
	if (!text) return { state: {
		...state,
		warning: "Type an answer, or press esc to go back"
	} };
	const keepPicks = state.questions[index]?.multiSelect === true;
	const saved = {
		...saveWriteIn(state, index, text),
		editing: void 0
	};
	if (keepPicks) return { state: {
		...saved,
		warning: void 0
	} };
	return advanceOrSubmit(saved);
}
/** Take an option: a single-select answer advances, a multi-select one toggles. */
function chooseOption(state, optionIndex) {
	const at = currentQuestionIndex(state);
	const question = currentQuestion(state);
	if (!question || at === void 0) return { state };
	const draft = state.drafts[at];
	if (question.multiSelect) {
		const picked = draft.picked.includes(optionIndex) ? draft.picked.filter((candidate) => candidate !== optionIndex) : [...draft.picked, optionIndex].sort((left, right) => left - right);
		const drafts = state.drafts.map((entry, i) => i === at ? {
			picked,
			text: draft.text
		} : entry);
		return { state: {
			...state,
			drafts,
			warning: void 0
		} };
	}
	const drafts = state.drafts.map((entry, i) => i === at ? {
		picked: [optionIndex],
		text: ""
	} : entry);
	return advanceOrSubmit({
		...state,
		drafts
	});
}
/** Move on to the next unanswered question, review, or submit a single question. */
function advanceOrSubmit(state) {
	const cleared = {
		...state,
		warning: void 0
	};
	if (cleared.tabs.length === 1) return trySubmit(cleared);
	const open = cleared.drafts.findIndex((draft) => !isAnswered(draft));
	return { state: goTab(cleared, open >= 0 ? open : cleared.tabs.length - 1) };
}
function trySubmit(state) {
	const open = state.drafts.findIndex((draft) => !isAnswered(draft));
	if (open >= 0) return { state: {
		...goTab(state, open),
		warning: `Answer question ${open + 1} first`
	} };
	return {
		state,
		result: {
			answers: collectAnswers(state.questions, state.drafts, state.notes),
			cancelled: false
		}
	};
}
function submitMultiSelect(state) {
	const index = currentQuestionIndex(state);
	const question = currentQuestion(state);
	if (index === void 0 || !question?.multiSelect) return { state };
	if (!isAnswered(state.drafts[index])) return { state: {
		...state,
		warning: "Pick an option or write an answer first"
	} };
	return advanceOrSubmit(state);
}
function askCancel(state) {
	return {
		...clearHover(state.editing ? stopEditing(state) : state).state,
		confirming: true,
		warning: void 0
	};
}
function clearConfirming(state) {
	return state.confirming ? {
		...state,
		confirming: false
	} : state;
}
/** The action a row performs, whichever way it was reached. */
function activateItem(state, item) {
	const targetField = item.kind === "custom" ? "answer" : item.kind;
	const next = state.editing !== void 0 && state.editing !== targetField ? stopEditing(state) : state;
	switch (item.kind) {
		case "option": return chooseOption(next, item.index);
		case "custom": return { state: startEditing(next, "answer") };
		case "note": return { state: startEditing(next, "note") };
		case "review": return { state: goTab(next, item.question) };
	}
}
/** The footer's buttons and typed intents, or `undefined` while confirming discard. */
function footerSpec(state, scroll) {
	if (state.confirming) return void 0;
	const buttons = [];
	const intents = [];
	const action = (label, hotkey, intent, isLit = false) => {
		intents.push(intent);
		buttons.push({
			label,
			hotkey,
			isLit,
			hit: `key:${intents.length - 1}`
		});
	};
	if (state.editing) {
		action("Save", "enter", "save", true);
		action("Back", "esc", "back");
		return {
			buttons,
			intents
		};
	}
	if (currentTab(state).kind === "review") {
		const ready = state.drafts.every(isAnswered);
		action(ready ? "Send" : "Answer first", "enter", "submit", ready);
		return {
			buttons,
			intents
		};
	}
	const question = currentQuestion(state);
	const index = currentQuestionIndex(state);
	const option = itemsOf(question)[state.row]?.kind === "option";
	if (question?.multiSelect && index !== void 0) action(state.tabs.length === 1 ? "Send" : "Continue", "s", "continue", isAnswered(state.drafts[index]));
	else action(option ? "Choose" : "Edit", "enter", "activate", true);
	action("Note", "n", "note");
	if (scroll.previewMax > 0) buttons.push({
		hotkey: "⇧↑↓",
		label: "preview"
	});
	if (scroll.questionMaxOffset > 0) buttons.push({
		hotkey: "⇧←→",
		label: "question"
	});
	if (question?.multiSelect && option) buttons.push({
		hotkey: "space",
		label: "toggle"
	});
	return {
		buttons,
		intents
	};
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
function frameTop(f) {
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
/**
* `captionFrame` cut where a scrolling body goes: the top rule and its blank row, the body, and
* the notice, the buttons and the bottom rule. Where `can(ctx, "scrollBody")`, paint the three
* with `scrollPane` and the engine scrolls the middle; `captionFrame` is the same rows in one.
*/
function captionFrameParts(f) {
	const { width } = f;
	const inner = Math.max(0, width - 2 * captionFrameLayout.x);
	const pad = span(" ".repeat(captionFrameLayout.x));
	const row = (l) => l && (l.spans.length || l.slot) ? {
		...l,
		spans: [pad, ...truncateSpans(l.spans, inner)]
	} : blank();
	return {
		head: [frameTop(f), blank()],
		body: f.body.map(row),
		foot: [
			row(f.notice),
			row(f.footer),
			line([ruleSpan(width)])
		]
	};
}
/** An inline form between two rules: a caption and Close in the top one, the body set in. */
function captionFrame(f) {
	const { head, body, foot } = captionFrameParts(f);
	return [
		...head,
		...body,
		...foot
	];
}

// src/pi/render.ts
function target(text, item) {
	return {
		text,
		hit: item,
		hitTo: paintedWidth(text.replace(/\s+$/, ""))
	};
}
function renderDialog(initialState, io) {
	const hits = /* @__PURE__ */ new Map();
	let state = initialState;
	let questionMaxOffset = 0;
	let questionRows = {
		start: 0,
		end: 0
	};
	let previewMax = 0;
	let previewCells;
	let reviewMaxOffset = 0;
	const { theme, width, terminalRows } = io;
	const question = currentQuestion(state);
	const hasPreview = question?.options.some((option) => option.preview !== void 0) ?? false;
	const layout = computeFrameLayout(width, terminalRows, hasPreview);
	if (!layout) return {
		lines: [clamp("Question: widen terminal; esc cancel", width)[0] ?? ""],
		state,
		hits,
		captionCells: [],
		questionMaxOffset,
		questionRows,
		previewMax,
		reviewMaxOffset
	};
	const { inner, budget, split, choiceWidth } = layout;
	let rows;
	if (question) {
		const rendered = renderQuestionBody(state, question, io, inner, choiceWidth, budget, split, hasPreview);
		state = rendered.state;
		rows = rendered.rows;
		questionMaxOffset = rendered.questionMaxOffset;
		questionRows = rendered.questionRows;
		previewMax = rendered.previewMax;
		previewCells = rendered.previewCells;
	} else {
		const rendered = renderReviewBody(state, theme, inner, budget);
		state = rendered.state;
		rows = rendered.rows;
		reviewMaxOffset = rendered.reviewMaxOffset;
	}
	rows.forEach((row, index) => {
		const shift = question ? INSET : 0;
		if (row.hit) hits.set(index, {
			item: row.hit,
			to: (row.hitTo ?? inner + shift) - shift
		});
	});
	const hover = state.hoverButton === void 0 ? void 0 : {
		x: state.hoverButton,
		y: 0
	};
	const spec = footerSpec(state, {
		previewMax,
		questionMaxOffset
	});
	const buttons = spec && buttonRow(spec.buttons, inner, { hover })[0];
	const [top, gap, notice, footerLine, bottom] = captionFrame({
		width,
		title: question?.header.trim() || "Questions",
		caption: state.tabs.length > 1 ? (available) => steps(state.tabs.map((tab, index) => ({
			short: tab.kind === "question" ? String(tab.index + 1) : "Review",
			name: tab.kind === "question" ? headerOf(state.questions[tab.index]) : void 0,
			current: index === state.tab,
			hovered: index === state.hoverTab,
			done: tab.kind === "question" && isAnswered(state.drafts[tab.index]),
			hit: `step:${index}`
		})), Math.min(widthCap("split", width) - captionFrameLayout.reserved, available))?.spans : void 0,
		close: {
			confirming: state.confirming,
			hover: state.hoverClose
		},
		body: [],
		footer: buttons,
		notice: state.warning ? { spans: [span(state.warning, { role: "warning" })] } : void 0
	}).map((row) => paintLine(theme, row, width));
	const footer = spec && footerLine ? {
		row: rows.length + 1,
		cells: footerLine.cells.map((cell) => ({
			...cell,
			start: cell.start - captionFrameLayout.x,
			end: cell.end - captionFrameLayout.x
		})),
		intents: spec.intents
	} : void 0;
	const pad = question ? "" : " ".repeat(captionFrameLayout.x);
	const room = width - 2 * captionFrameLayout.x + (question ? captionFrameLayout.x : 0);
	const set = (text) => fitPainted(pad + fitPainted(text, room), width);
	return {
		lines: [
			fitPainted(top?.text ?? "", width),
			set(gap?.text ?? ""),
			...rows.map(({ text }) => set(text)),
			fitPainted(notice?.text ?? "", width),
			fitPainted(footerLine?.text ?? "", width),
			bottom?.text ?? ""
		],
		state,
		hits,
		captionCells: top?.cells ?? [],
		footer,
		questionMaxOffset,
		questionRows,
		previewMax,
		previewCells,
		reviewMaxOffset
	};
}
function renderQuestionBody(initialState, question, io, inner, choiceWidth, budget, split, hasPreview) {
	let state = initialState;
	const { theme } = io;
	const dim = (line) => paintText(theme, line, { role: "dim" });
	const title = draw(theme, heading({
		title: question.question,
		label: state.tabs.length === 1 ? "Q1" : "",
		active: true
	}, inner + INSET), inner + INSET);
	const titleRoom = Math.max(2, Math.floor(budget / 4));
	const titleSlice = sliceWindow(title.length, state.questionOffset, titleRoom);
	if (titleSlice.start !== state.questionOffset) state = {
		...state,
		questionOffset: titleSlice.start
	};
	const shown = title.slice(titleSlice.start, titleSlice.end);
	if (titleSlice.maxOffset > 0) {
		const index = titleSlice.start < titleSlice.maxOffset ? shown.length - 1 : 0;
		shown[index] = cutPainted(shown[index], inner + INSET - 2) + dim(" …");
	}
	const questionRows = {
		start: 0,
		end: shown.length
	};
	const heading$1 = shown.map((text) => ({ text }));
	const stackedRows = hasPreview && !split ? Math.max(2, Math.min(7, Math.floor(budget / 3))) : 0;
	const room = Math.max(2, budget - heading$1.length - 1);
	const listRoom = Math.max(2, room - stackedRows);
	const items = itemsOf(question);
	let compact = items.map((item, i) => renderItemBlock(state, item, i, io, choiceWidth, 1e400));
	if (compact.reduce((n, block) => n + block.length, 0) > listRoom) compact = items.map((item, i) => renderItemBlock(state, item, i, io, choiceWidth, 2));
	let list = windowBlocks(theme, compact, state.row, listRoom, choiceWidth);
	let previewMax = 0;
	let previewCells;
	if (hasPreview) {
		const left = split ? choiceWidth + GAP.length : 0;
		const preview = renderPreview(state, question, theme, inner - left, split ? room : stackedRows);
		state = preview.state;
		previewMax = preview.maxOffset;
		const top = heading$1.length + 1 + (split ? 0 : list.length);
		previewCells = {
			top,
			bottom: top + preview.lines.length,
			left
		};
		if (split) list = Array.from({ length: Math.max(list.length, preview.lines.length) }, (_, i) => {
			const row = list[i];
			return {
				...row,
				text: fitPainted(row?.text ?? "", choiceWidth + INSET) + GAP + (preview.lines[i] ?? "")
			};
		});
		else list.push(...preview.lines.map((text) => ({ text: CARD_INSET + text })));
	}
	return {
		state,
		rows: sectionsOf({ text: "" }, heading$1, list),
		questionMaxOffset: titleSlice.maxOffset,
		questionRows,
		previewMax,
		previewCells
	};
}
function renderReviewBody(state, theme, width, room) {
	const blocks = state.questions.map((question, index) => {
		const item = {
			kind: "review",
			question: index
		};
		const draft = state.drafts[index];
		const answers = valuesOf(question, draft);
		const hasWriteIn = Boolean(draft.text.trim());
		return draw(theme, summary({
			label: String(index + 1),
			title: headerOf(question),
			values: answers.map((text, i) => ({
				text,
				literal: hasWriteIn && i === answers.length - 1
			})),
			note: state.notes[index]?.trim(),
			hovered: index === state.hoverReview
		}, width), width).map((line) => target(line, item));
	});
	const spaced = sectionsOf({ text: "" }, ...blocks);
	const compact = blocks.flat();
	const slice = sliceReview(spaced.length, compact.length, state.reviewOffset, room);
	if (slice.mode === "spaced") return {
		state,
		rows: spaced,
		reviewMaxOffset: 0
	};
	if (slice.mode === "compact") return {
		state,
		rows: compact,
		reviewMaxOffset: 0
	};
	return {
		state: slice.start !== state.reviewOffset ? {
			...state,
			reviewOffset: slice.start
		} : state,
		reviewMaxOffset: slice.maxOffset,
		rows: [...spaced.slice(slice.start, slice.end), { text: paintText(theme, `Lines ${slice.start + 1}–${slice.end} of ${slice.total}`, { role: "dim" }) }]
	};
}
function renderItemBlock(state, item, i, io, width, detailLines) {
	const { theme, input, noteInput } = io;
	const question = currentQuestion(state);
	const questionIndex = currentQuestionIndex(state) ?? 0;
	const dim = (line) => paintText(theme, line, { role: "dim" });
	const at = i === state.row;
	const draft = state.drafts[questionIndex];
	const answered = isAnswered(draft);
	const choice$1 = (key, text, chosen, literal = false, detail) => draw(theme, choice({
		key,
		text,
		chosen,
		active: true,
		focused: at,
		hovered: i === state.hoverRow,
		literal,
		multiple: question?.multiSelect,
		detail,
		detailLines
	}, width + INSET), width + INSET).map((line) => target(line, item));
	switch (item.kind) {
		case "option": {
			const option = question.options[item.index];
			return choice$1(letter(item.index), option.label, draft.picked.includes(item.index), false, option.description);
		}
		case "custom":
			if (state.editing === "answer") {
				const lead = writeInLead(i);
				const field = input.render(width + INSET - cellWidth(lead))[0] ?? "";
				return [{
					...target(dim(lead) + field, item),
					hitTo: width + INSET
				}];
			}
			return choice$1(letter(i), draft.text.trim() || "Write your own answer", Boolean(draft.text.trim()), true);
		case "note":
			if (state.editing === "note") return [{
				...target(dim(CARD_INSET + NOTE_LABEL) + (noteInput.render(width - cellWidth("Note: "))[0] ?? ""), item),
				hitTo: width + INSET
			}];
			return draw(theme, note({
				value: state.notes[questionIndex]?.trim() ?? "",
				active: true,
				answered,
				max: 3,
				focused: at,
				hovered: i === state.hoverRow
			}, width + INSET), width + INSET).map((line) => target(line, item));
	}
}
/** Keep choices whole when possible and leave the focused block in view. */
function windowBlocks(theme, blocks, focusedRow, room, choiceWidth) {
	const page = paginateBlocks(blocks.map((block) => block.length), focusedRow, room);
	if (page.fits) return blocks.flat();
	const rows = blocks.slice(page.start, page.end).flat().slice(0, page.limit);
	if (page.overflow) {
		const last = rows.at(-1);
		rows[rows.length - 1] = {
			...last,
			text: cutPainted(last.text, choiceWidth + INSET - 2) + paintText(theme, " …", { role: "dim" })
		};
	}
	while (rows.length < page.limit) rows.push({ text: "" });
	const above = page.above ? `↑ ${page.above} above` : "";
	const below = page.below ? `↓ ${page.below} below` : "";
	rows.push({ text: paintText(theme, CARD_INSET + ([above, below].filter(Boolean).join(GAP) || "…"), { role: "dim" }) });
	return rows;
}
function renderPreview(initialState, question, theme, width, room) {
	let state = initialState;
	const shown = state.hoverRow ?? state.row;
	const option = question.options[shown];
	if (state.previewFor !== shown) state = {
		...state,
		previewFor: shown,
		previewOffset: 0
	};
	const content = option?.preview ? markdownLines(theme, option.preview, width) : [paintText(theme, "No preview available", { role: "dim" })];
	const limit = Math.max(1, room - 1);
	const count = Math.min(limit, Math.max(1, ...question.options.map(({ preview }) => preview ? markdownLines(theme, preview, width).length : 1)));
	const slice = sliceWindow(content.length, state.previewOffset, count);
	if (slice.start !== state.previewOffset) state = {
		...state,
		previewOffset: slice.start
	};
	const suffix = slice.maxOffset ? `  ${slice.start + 1}–${slice.end} of ${content.length}` : "";
	return {
		state,
		maxOffset: slice.maxOffset,
		lines: [
			paintText(theme, `Preview${suffix}`, {
				role: "dim",
				bold: true
			}),
			...content.slice(slice.start, slice.end),
			...Array(count - (slice.end - slice.start)).fill("")
		]
	};
}

// src/pi/dialog.ts
function parseKey(data) {
	if (matchesKey(data, "ctrl+c")) return {
		kind: "named",
		key: "ctrl+c"
	};
	if (matchesKey(data, Key.escape)) return {
		kind: "named",
		key: "escape"
	};
	if (matchesKey(data, Key.enter)) return {
		kind: "named",
		key: "enter"
	};
	if (matchesKey(data, Key.tab)) return {
		kind: "named",
		key: "tab"
	};
	if (matchesKey(data, Key.shift("tab"))) return {
		kind: "named",
		key: "shift+tab"
	};
	if (matchesKey(data, Key.up)) return {
		kind: "named",
		key: "up"
	};
	if (matchesKey(data, Key.down)) return {
		kind: "named",
		key: "down"
	};
	if (matchesKey(data, Key.left)) return {
		kind: "named",
		key: "left"
	};
	if (matchesKey(data, Key.right)) return {
		kind: "named",
		key: "right"
	};
	if (matchesKey(data, Key.shift("up"))) return {
		kind: "named",
		key: "shift+up"
	};
	if (matchesKey(data, Key.shift("down"))) return {
		kind: "named",
		key: "shift+down"
	};
	if (matchesKey(data, Key.shift("left"))) return {
		kind: "named",
		key: "shift+left"
	};
	if (matchesKey(data, Key.shift("right"))) return {
		kind: "named",
		key: "shift+right"
	};
	return {
		kind: "raw",
		data
	};
}
var QuestionsDialog = class {
	tui;
	theme;
	done;
	state;
	/** The answer field and the note field, each with its own cursor, undo and paste. */
	input;
	noteInput;
	questionMaxOffset = 0;
	questionRows = {
		start: 0,
		end: 0
	};
	previewMax = 0;
	previewCells;
	reviewMaxOffset = 0;
	closed = false;
	isFocused = false;
	hits = /* @__PURE__ */ new Map();
	captionCells = [];
	footer;
	constructor(tui, theme, questions, done, previous = [], saved) {
		this.tui = tui;
		this.theme = theme;
		this.done = done;
		this.state = createDialogState(questions, previous, saved);
		this.input = new Input({
			prompt: "",
			placeholder: "Your answer"
		});
		this.noteInput = new Input({
			prompt: "",
			placeholder: "Your note"
		});
		if (this.state.editing) {
			const index = currentQuestionIndex(this.state);
			if (index !== void 0) this.syncEditInput(this.state.editing, index);
		}
	}
	snapshot() {
		this.keepDraft();
		return snapshotOf(this.state);
	}
	/** Inline rather than an overlay: the transcript stays readable behind it. */
	get focused() {
		return this.isFocused;
	}
	set focused(value) {
		this.isFocused = value;
		this.syncFocus();
	}
	invalidate() {}
	get editingInput() {
		return this.state.editing === "note" ? this.noteInput : this.input;
	}
	syncFocus() {
		this.input.focused = this.isFocused && this.state.editing === "answer";
		this.noteInput.focused = this.isFocused && this.state.editing === "note";
	}
	syncEditInput(field, index) {
		this.syncFocus();
		const fieldInput = field === "note" ? this.noteInput : this.input;
		fieldInput.setValue(field === "note" ? this.state.notes[index] : this.state.drafts[index].text);
		fieldInput.handleInput("");
	}
	/** Leaving the field, or the tab, keeps what was typed as a draft on the row. */
	keepDraft() {
		const index = currentQuestionIndex(this.state);
		if (this.state.editing === void 0 || index === void 0) return;
		this.state = this.state.editing === "note" ? saveNote(this.state, index, this.noteInput.getValue()) : saveWriteIn(this.state, index, this.input.getValue());
	}
	applyOutcome(outcome) {
		this.state = outcome.state;
		this.syncFocus();
		if (outcome.result) this.finish(outcome.result);
		else this.tui.requestRender();
	}
	startEdit(field) {
		const index = currentQuestionIndex(this.state);
		if (index === void 0 || this.state.editing === field) return;
		this.keepDraft();
		this.state = startEditing(this.state, field);
		this.syncEditInput(field, index);
		this.tui.requestRender();
	}
	stopEdit() {
		this.keepDraft();
		this.state = stopEditing(this.state);
		this.syncFocus();
		this.tui.requestRender();
	}
	switchTab(tab) {
		this.keepDraft();
		this.state = goTab(this.state, tab);
		this.syncFocus();
		this.tui.requestRender();
	}
	shiftTab(step) {
		if (this.state.tabs.length < 2) return;
		this.keepDraft();
		this.state = cycleTab(this.state, step);
		this.syncFocus();
		this.tui.requestRender();
	}
	scrollOffset(key, step, max) {
		const next = clampOffset(this.state[key], step, max);
		if (next === this.state[key]) return;
		this.state = {
			...this.state,
			[key]: next
		};
		this.tui.requestRender();
	}
	requestCancel() {
		if (this.state.editing) this.keepDraft();
		this.state = askCancel(this.state);
		this.syncFocus();
		this.tui.requestRender();
	}
	finish(result) {
		if (this.closed) return;
		this.closed = true;
		this.focused = false;
		this.done(result);
	}
	activate(item) {
		const targetField = item.kind === "custom" ? "answer" : item.kind;
		if (this.state.editing !== void 0 && this.state.editing !== targetField) this.keepDraft();
		const prevEditing = this.state.editing;
		const outcome = activateItem(this.state, item);
		this.state = outcome.state;
		if (outcome.result) {
			this.syncFocus();
			this.finish(outcome.result);
			return;
		}
		if (this.state.editing && this.state.editing !== prevEditing) {
			const index = currentQuestionIndex(this.state);
			if (index !== void 0) this.syncEditInput(this.state.editing, index);
		} else this.syncFocus();
		this.tui.requestRender();
	}
	runFooterIntent(intent) {
		switch (intent) {
			case "save":
				this.applyOutcome(commitText(this.state, this.editingInput.getValue()));
				return;
			case "back":
				this.stopEdit();
				return;
			case "submit":
				this.applyOutcome(trySubmit(this.state));
				return;
			case "continue":
				this.applyOutcome(submitMultiSelect(this.state));
				return;
			case "activate": {
				const item = itemsOf(currentQuestion(this.state))[this.state.row];
				if (item) this.activate(item);
				return;
			}
			case "note":
				this.startEdit("note");
				return;
		}
	}
	handleInput(data) {
		const cleared = clearHover(this.state);
		if (cleared.changed) {
			this.state = cleared.state;
			this.tui.requestRender();
		}
		const question = currentQuestion(this.state);
		const intent = resolveKey(parseKey(data), {
			editing: this.state.editing,
			confirming: this.state.confirming,
			isReview: currentTab(this.state).kind === "review",
			isMultiSelect: question?.multiSelect === true,
			hasPreviewScroll: this.previewMax > 0,
			questionCount: this.state.questions.length,
			choiceCount: question ? question.options.length + 1 : 0
		});
		if (!intent) return;
		switch (intent.kind) {
			case "cancel":
				this.finish({
					answers: [],
					cancelled: true
				});
				return;
			case "askCancel":
				this.requestCancel();
				return;
			case "clearConfirming":
				this.state = clearConfirming(this.state);
				this.tui.requestRender();
				return;
			case "stopEditing":
				this.stopEdit();
				return;
			case "commitText":
				this.applyOutcome(commitText(this.state, this.editingInput.getValue()));
				return;
			case "editInput":
				this.editingInput.handleInput(data);
				this.tui.requestRender();
				return;
			case "move": {
				const next = moveRow(this.state, intent.delta, this.reviewMaxOffset);
				if (next !== this.state) {
					this.state = next;
					this.tui.requestRender();
				}
				return;
			}
			case "cycleTab":
				this.shiftTab(intent.delta);
				return;
			case "goTab":
				this.switchTab(intent.tab);
				return;
			case "scrollReview":
				this.scrollOffset("reviewOffset", intent.delta, this.reviewMaxOffset);
				return;
			case "scrollPreview":
				this.scrollOffset("previewOffset", intent.delta, this.previewMax);
				return;
			case "scrollQuestion":
				this.scrollOffset("questionOffset", intent.delta, this.questionMaxOffset);
				return;
			case "startEditing":
				this.startEdit(intent.field);
				return;
			case "submitMultiSelect":
				this.applyOutcome(submitMultiSelect(this.state));
				return;
			case "submit":
				this.applyOutcome(trySubmit(this.state));
				return;
			case "activateRow": {
				const item = itemsOf(question)[this.state.row];
				if (item) this.activate(item);
				return;
			}
			case "toggleRow": {
				const item = itemsOf(question)[this.state.row];
				if (item?.kind === "option" && question?.multiSelect) this.applyOutcome(chooseOption(this.state, item.index));
				return;
			}
			case "pickSlot": {
				const item = itemsOf(question)[intent.slot];
				if (item && (item.kind === "option" || item.kind === "custom")) {
					this.state = {
						...this.state,
						row: intent.slot
					};
					this.activate(item);
				}
				return;
			}
		}
	}
	handleMouse(event) {
		const { x, row } = bodyCoords(event.x, event.y);
		const onCaption = event.y === 0 ? cellAt(this.captionCells, event.x)?.hit : void 0;
		const tab = !this.state.confirming ? captionHitStep(onCaption) : void 0;
		const pressed = this.footer?.row === row ? cellAt(this.footer.cells, x) : void 0;
		const buttonIndex = pressed ? footerHitIndex(pressed.hit) : void 0;
		const buttonIntent = buttonIndex !== void 0 ? this.footer?.intents[buttonIndex] : void 0;
		const close = closeOf(onCaption);
		const items = itemsOf(currentQuestion(this.state));
		if (event.type === "move") {
			const item = !this.state.confirming && x >= 0 ? hitAt(this.hits, x, row) : void 0;
			const hoverReview = item?.kind === "review" ? item.question : void 0;
			const over = item && !this.state.editing ? items.findIndex((other) => sameItem(other, item)) : -1;
			const hoverRow = over < 0 ? void 0 : over;
			const hoverButton = pressed?.start;
			if (this.state.hoverTab !== tab || this.state.hoverButton !== hoverButton || this.state.hoverReview !== hoverReview || this.state.hoverRow !== hoverRow || this.state.hoverClose !== close) {
				this.state = {
					...this.state,
					hoverClose: close,
					hoverTab: tab,
					hoverButton,
					hoverReview,
					hoverRow
				};
				this.tui.requestRender();
			}
		}
		if (event.button === "left" && (tab !== void 0 || pressed || close)) {
			if (event.type === "press") return {
				handled: true,
				focus: true
			};
			if (event.type === "click") {
				if (close === "close") this.requestCancel();
				else if (close === "discard") this.finish({
					answers: [],
					cancelled: true
				});
				else if (close === "keep") {
					this.state = clearConfirming(this.state);
					this.tui.requestRender();
				} else if (tab !== void 0) this.switchTab(tab);
				else if (buttonIntent) this.runFooterIntent(buttonIntent);
				return { handled: true };
			}
		}
		if (x < 0 || row < 0 || this.state.confirming) return void 0;
		if (event.type === "wheel" && event.wheelDelta) {
			const step = event.wheelDelta < 0 ? -1 : 1;
			const region = wheelTarget(x, row, this.previewCells, this.previewMax, this.questionRows, this.questionMaxOffset);
			if (region === "preview") this.scrollOffset("previewOffset", step, this.previewMax);
			else if (region === "question") this.scrollOffset("questionOffset", step, this.questionMaxOffset);
			else {
				const next = moveRow(this.state, step, this.reviewMaxOffset);
				if (next !== this.state) {
					this.state = next;
					this.tui.requestRender();
				}
			}
			return { handled: true };
		}
		const item = hitAt(this.hits, x, row);
		if (!item) return void 0;
		if (event.type === "move") return { handled: true };
		if (event.button !== "left" || event.type !== "press" && event.type !== "click") return;
		const index = items.findIndex((candidate) => sameItem(candidate, item));
		if (item.kind === "custom" || item.kind === "note") {
			const field = item.kind === "note" ? "note" : "answer";
			if (event.type === "press") {
				if (index >= 0 && !this.state.editing) {
					this.state = {
						...this.state,
						row: index
					};
					this.tui.requestRender();
				}
				return {
					handled: true,
					focus: true
				};
			}
			if (this.state.editing !== field) {
				this.startEdit(field);
				return { handled: true };
			}
			return this.editingInput.handleMouse?.({
				...event,
				x: editInputX(field, index, x),
				y: 0
			}) ?? { handled: true };
		}
		if (event.type === "press") {
			if (index >= 0 && !this.state.editing) {
				this.state = {
					...this.state,
					row: index,
					warning: void 0
				};
				this.tui.requestRender();
			}
			return {
				handled: true,
				focus: true
			};
		}
		if (index >= 0) this.state = {
			...this.state,
			row: index
		};
		this.activate(item);
		return { handled: true };
	}
	render(width) {
		const rendered = renderDialog(this.state, {
			theme: this.theme,
			width,
			terminalRows: this.tui.terminal.rows,
			input: this.input,
			noteInput: this.noteInput
		});
		this.state = rendered.state;
		this.hits = rendered.hits;
		this.captionCells = rendered.captionCells;
		this.footer = rendered.footer;
		this.questionMaxOffset = rendered.questionMaxOffset;
		this.questionRows = rendered.questionRows;
		this.previewMax = rendered.previewMax;
		this.previewCells = rendered.previewCells;
		this.reviewMaxOffset = rendered.reviewMaxOffset;
		return rendered.lines;
	}
};

// src/pi.ts
/**
* `ask_user_question`: put one to four structured questions to the user and
* wait for the answers, so a decision the model cannot make alone comes back
* as data rather than a conversation.
*
* The dialog lives in `./pi/dialog.ts` and the pure state/layout in `./lib/`.
* This file owns the contract: the schema the model fills in, with its limits,
* and the non-TUI path.
*
* Sequential on purpose. Two questionnaires in the editor slot would replace
* each other, and pi resolves that by running this tool's calls one at a time.
*/
const DESCRIPTION = `Ask the user multiple-choice questions and wait for the answers. Use it when you can't proceed without the user's decision, with every question in one call. Each question already gets a "Type something." row and Esc, so don't write "Other" or "Type something." options. Put a recommended option first, its label ending in "(Recommended)". Give options a \`preview\` only to compare concrete artifacts such as mockups, code, diagrams or configs.`;
const OptionSchema = Type.Object({
	label: Type.String({
		maxLength: 60,
		description: "1-5 words; the row the user picks."
	}),
	description: Type.Optional(Type.String({ description: "One line of context under the label." })),
	preview: Type.Optional(Type.String({ description: "Markdown shown while this option is highlighted." }))
});
const QuestionSchema = Type.Object({
	question: Type.String({ description: "The complete question, ending in a question mark." }),
	header: Type.String({
		maxLength: 16,
		description: "Short chip naming the question, e.g. \"Storage\"."
	}),
	options: Type.Array(OptionSchema, {
		minItems: 2,
		maxItems: 4
	}),
	multiSelect: Type.Optional(Type.Boolean({ description: "Let the user pick several options instead of one." }))
});
/**
* The questionnaire a call asked for; elsewhere a sequential walk of the host's
* own dialogs. `previous` pre-selects its answers in the terminal dialog only,
* which is where re-answering happens.
*/
async function askQuestions(ctx, questions, signal, previous, lifecycle) {
	if (ctx.mode !== "tui") return askSequentially(ctx, questions);
	const interrupted = {
		answers: [],
		cancelled: true,
		interrupted: true
	};
	if (signal?.aborted) return interrupted;
	const persist = (action) => {
		try {
			action();
		} catch {
			try {
				ctx.ui.notify("Could not save the question draft to this session.", "warning");
			} catch {}
		}
	};
	let cleanup = () => {};
	try {
		return await ctx.ui.custom((tui, theme, _keys, done) => {
			let closed = false;
			const dialog = new QuestionsDialog(tui, theme, questions, (result) => {
				if (closed) return;
				closed = true;
				persist(() => lifecycle?.complete());
				cleanup();
				done(result);
			}, previous, lifecycle?.saved);
			const suspend = () => {
				if (closed) return;
				closed = true;
				persist(() => lifecycle?.suspend(dialog.snapshot()));
			};
			const abort = () => {
				if (closed) return;
				suspend();
				cleanup();
				done(interrupted);
			};
			cleanup = () => {
				signal?.removeEventListener("abort", abort);
				lifecycle?.interrupt(void 0);
			};
			lifecycle?.interrupt(abort);
			signal?.addEventListener("abort", abort, { once: true });
			if (signal?.aborted) queueMicrotask(abort);
			return Object.assign(dialog, { dispose() {
				suspend();
				cleanup();
			} });
		}, {
			overlay: false,
			blocked: {
				kind: "question",
				message: questions[0]?.question ?? "Answer questions"
			}
		});
	} finally {
		cleanup();
	}
}
/**
* RPC, JSON and print hosts get the same answers through their own prompt
* primitives. A multi-select question is asked repeatedly until the user says
* Done, which is the only shape those dialogs offer.
*/
async function askSequentially(ctx, questions) {
	const answers = [];
	for (const question of questions) {
		const values = question.multiSelect ? await askMultiSelect(ctx, question) : await askSingle(ctx, question);
		if (values === void 0) return {
			answers: [],
			cancelled: true
		};
		if (values.length > 0) answers.push({
			header: question.header,
			question: question.question,
			values
		});
	}
	return {
		answers,
		cancelled: false
	};
}
const prompt = (question) => `${question.header}: ${question.question}`;
async function askSingle(ctx, question) {
	const choice = await ctx.ui.select(prompt(question), [...question.options.map((option) => option.label), TYPE_SOMETHING]);
	if (choice === void 0) return void 0;
	if (choice !== "Type something.") return [choice];
	const text = await ctx.ui.input(prompt(question), "Your answer");
	if (text === void 0) return void 0;
	return text.trim() ? [text.trim()] : [];
}
async function askMultiSelect(ctx, question) {
	const picked = /* @__PURE__ */ new Set();
	for (;;) {
		const byDisplay = /* @__PURE__ */ new Map();
		const entries = question.options.map((option) => {
			const display = picked.has(option.label) ? `✓ ${option.label}` : option.label;
			byDisplay.set(display, option.label);
			return display;
		});
		if (picked.size > 0) entries.push("Done");
		entries.push(TYPE_SOMETHING);
		const choice = await ctx.ui.select(prompt(question), entries);
		if (choice === void 0) return void 0;
		if (choice === "Done") return [...picked];
		if (choice === "Type something.") {
			const text = await ctx.ui.input(prompt(question), "Your answer");
			if (text?.trim()) picked.add(text.trim());
			continue;
		}
		const label = byDisplay.get(choice) ?? choice;
		if (picked.has(label)) picked.delete(label);
		else picked.add(label);
	}
}
function pi_default(pi) {
	let pending = null;
	let interrupt;
	const restore = (ctx) => {
		pending = restorePendingDraft(ctx.sessionManager.getBranch());
	};
	pi.on("session_start", (_event, ctx) => restore(ctx));
	pi.on("session_tree", (_event, ctx) => restore(ctx));
	pi.on("session_shutdown", () => interrupt?.());
	pi.registerTool({
		name: TOOL_NAME,
		label: "Ask",
		description: DESCRIPTION,
		promptSnippet: "Ask the user multiple-choice questions.",
		parameters: Type.Object({ questions: Type.Array(QuestionSchema, {
			minItems: 1,
			maxItems: 4
		}) }),
		executionMode: "sequential",
		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			const invalid = validateQuestions(params.questions);
			if (invalid) throw new Error(`ask_user_question: ${invalid}`);
			const key = questionKey(params.questions);
			const result = await askQuestions(ctx, params.questions, signal, void 0, {
				saved: pending?.key === key ? pending.draft : void 0,
				suspend(draft) {
					pending = {
						key,
						draft
					};
					pi.appendEntry(DRAFT_ENTRY, pending);
				},
				complete() {
					if (pending && pending.key !== key) return;
					pending = null;
					pi.appendEntry(DRAFT_ENTRY, null);
				},
				interrupt(close) {
					interrupt = close;
				}
			});
			return {
				content: [{
					type: "text",
					text: formatResult(result)
				}],
				details: result
			};
		}
	});
}

export { answerLines, askQuestions, pi_default as default, formatResult };