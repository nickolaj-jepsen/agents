import { Key, Markdown, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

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
const cellsOf$1 = (c) => {
	if (c < 32 || c >= 127 && c < 160) return 0;
	if (c < 768) return 1;
	if (c >= 768 && c <= 879 || c >= 8203 && c <= 8207 || c >= 8400 && c <= 8447 || c >= 65024 && c <= 65039 || c === 65279 || c >= 917760 && c <= 917999) return 0;
	return c >= 4352 && c <= 4447 || c === 9001 || c === 9002 || c >= 8986 && c <= 8987 || c >= 9193 && c <= 9196 || c === 9200 || c === 9203 || c >= 9725 && c <= 9726 || c >= 9748 && c <= 9749 || c >= 9800 && c <= 9811 || c === 9855 || c === 9875 || c === 9889 || c >= 9898 && c <= 9899 || c >= 9917 && c <= 9918 || c >= 9924 && c <= 9925 || c === 9934 || c === 9940 || c === 9962 || c >= 9970 && c <= 9971 || c === 9973 || c === 9978 || c === 9981 || c === 9989 || c >= 9994 && c <= 9995 || c === 10024 || c === 10060 || c === 10062 || c >= 10067 && c <= 10069 || c === 10071 || c >= 10133 && c <= 10135 || c === 10160 || c === 10175 || c >= 11035 && c <= 11036 || c === 11088 || c === 11093 || c >= 11904 && c <= 12350 || c >= 12353 && c <= 13311 || c >= 13312 && c <= 19903 || c >= 19968 && c <= 42191 || c >= 43360 && c <= 43391 || c >= 44032 && c <= 55203 || c >= 63744 && c <= 64255 || c >= 65040 && c <= 65049 || c >= 65072 && c <= 65135 || c >= 65280 && c <= 65376 || c >= 65504 && c <= 65510 || c >= 127744 && c <= 128591 || c >= 128640 && c <= 128767 || c >= 129280 && c <= 129535 || c >= 129648 && c <= 129791 || c >= 131072 && c <= 262141 ? 2 : 1;
};
/** Cells `text` takes: wide characters two, marks and joiners none. Never `.length`. */
function cellWidth(text) {
	let n = 0;
	for (const ch of text) n += cellsOf$1(ch.codePointAt(0) ?? 0);
	return n;
}
/** The longest start of `text` that fits `cells`, and the rest. */
function split(text, cells) {
	let used = 0;
	let at = 0;
	for (const ch of text) {
		const w = cellsOf$1(ch.codePointAt(0) ?? 0);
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
		const w = cellsOf$1(ch.codePointAt(0) ?? 0);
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
/** The control at cell `x` of a painted row. */
const cellAt = (cells, x) => cells?.find((cell) => x >= cell.start && x < cell.end);
/** One run of text in a style of the kit. */
const paintText = (theme, text, style = {}) => paintSpan(theme, {
	...style,
	text
});

// ../../packages/ui/core/src/paint/pi-host.ts
/**
* A widget above the prompt that is one line whose parts are pressed with the mouse: it draws the
* line `read` gives, with the control under the pointer as `hover`, and no row while `read` gives
* nothing. A left click on a control calls `press` with its hit. A widget never takes the
* keyboard, so the line names the key that opens it.
*/
var OneLineBand = class {
	theme;
	read;
	press;
	cells = [];
	hover;
	constructor(theme, read, press) {
		this.theme = theme;
		this.read = read;
		this.press = press;
	}
	invalidate() {}
	render(width) {
		const drawn = this.read({
			width,
			hover: this.hover
		});
		if (!drawn) {
			this.cells = [];
			this.hover = void 0;
			return [];
		}
		const painted = paintLines(this.theme, [drawn], width);
		this.cells = painted.cells[0] ?? [];
		return painted.lines;
	}
	handleMouse(event) {
		const hit = event.y === 0 ? cellAt(this.cells, event.x)?.hit : void 0;
		if (event.type === "move") {
			if (hit === this.hover) return void 0;
			this.hover = hit;
			return {
				handled: true,
				render: true
			};
		}
		if (hit === void 0 || event.button !== "left") return void 0;
		if (event.type === "click") this.press(hit);
		return event.type === "press" || event.type === "click" ? { handled: true } : void 0;
	}
};
/** Cells left of the screen: the divider, a blank cell on either side of it. */
const GUTTER = 3;
/** The divider's cell in the gutter. */
const DIVIDER$1 = 1;
/** Rows under the sidebar: the editor between its rules, and the footer. */
const BELOW = 6;
/** The narrowest the screen is, and the least a drag leaves of the transcript beside it. */
const NARROWEST = 44;
const BESIDE = 20;
/**
* The width of one plugin's sidebar. Each plugin makes its own, so a drag in one is not
* remembered by another: it is kept while pi runs.
*/
function sidebarFrame() {
	let dragged;
	/**
	* The screen's width: where a drag of the divider left it, else 64 columns or 45% of the
	* terminal, whichever is smaller; never under 44, nor wider than leaves the transcript 20.
	*/
	const width = (columns) => {
		const widest = Math.max(NARROWEST, columns - GUTTER - BESIDE);
		return Math.max(NARROWEST, Math.min(widest, dragged ?? Math.min(64, Math.floor(columns * .45))));
	};
	return {
		width,
		/** The divider followed to `screenX`; whether the width changed. */
		drag(columns, screenX) {
			const before = width(columns);
			dragged = columns - screenX - 2;
			dragged = width(columns);
			return dragged !== before;
		},
		/**
		* The overlay's options: on the right from the top. Its width is read at each render, so it
		* follows the terminal when it is resized, and the divider while it is dragged.
		*/
		options(columns) {
			return {
				anchor: "top-right",
				get width() {
					return Math.min(columns(), width(columns()) + GUTTER);
				}
			};
		}
	};
}
/** A key as a screen names it: `up`, `enter`, or the character typed. */
function keyName(data) {
	if (matchesKey(data, Key.up)) return "up";
	if (matchesKey(data, Key.down)) return "down";
	if (matchesKey(data, Key.pageUp)) return "pageup";
	if (matchesKey(data, Key.pageDown)) return "pagedown";
	if (matchesKey(data, Key.enter)) return "enter";
	if (matchesKey(data, Key.escape)) return "escape";
	return [...data].length === 1 ? data : void 0;
}
/**
* A screen in an overlay on the right, from the top down to the editor, which stays in view,
* behind a divider that a drag moves. Keys and the mouse go through the screen's reducer; the
* subclass says what an effect of the reducer carries out, and may close with `done`.
*/
var Sidebar = class {
	tui;
	theme;
	frame;
	screen;
	optionsFor;
	close;
	state;
	width = 0;
	cells = [];
	zones = {};
	/** The pointer is on the divider, or dragging it: it is drawn bright. */
	grip;
	constructor(tui, theme, frame, screen, optionsFor, state, close) {
		this.tui = tui;
		this.theme = theme;
		this.frame = frame;
		this.screen = screen;
		this.optionsFor = optionsFor;
		this.close = close;
		this.state = state;
	}
	invalidate() {}
	/** Whether intents are dropped: a main action is under way. */
	isBusy() {
		return false;
	}
	options() {
		return this.optionsFor({
			width: this.width || this.frame.width(this.tui.terminal.columns),
			height: Math.max(12, this.tui.terminal.rows - BELOW)
		});
	}
	act(intent) {
		if (this.isBusy()) return;
		const { state, effect } = this.screen.reduce(this.state, intent, this.options());
		this.state = state;
		if (effect !== void 0) this.carryOut(effect);
		this.tui.requestRender();
	}
	handleInput(data) {
		if (this.state.hover) this.state = {
			...this.state,
			hover: void 0
		};
		if (matchesKey(data, "ctrl+c")) return this.close();
		const key = keyName(data);
		const intent = key === void 0 ? void 0 : this.screen.keyIntent(key, this.state, this.options());
		if (intent) this.act(intent);
		else this.tui.requestRender();
	}
	/** A press on the divider takes the pointer until it is let go; `undefined` for any other event. */
	handleGrip(event) {
		if (this.grip === "dragging") {
			if (event.type === "drag") return {
				handled: true,
				render: this.frame.drag(this.tui.terminal.columns, event.screenX)
			};
			this.grip = "over";
			return {
				handled: true,
				render: true
			};
		}
		const was = this.grip;
		this.grip = event.x >= DIVIDER$1 && event.x < GUTTER ? "over" : void 0;
		if (!this.grip) {
			if (was) this.tui.requestRender();
			return;
		}
		if (this.state.hover) this.act({
			do: "hover",
			hit: void 0
		});
		if (event.type === "press" && event.button === "left") {
			this.grip = "dragging";
			return {
				capture: true,
				focus: true
			};
		}
		return {
			handled: true,
			render: was !== this.grip
		};
	}
	handleMouse(event) {
		const grip = this.handleGrip(event);
		if (grip) return grip;
		const x = event.x - GUTTER;
		const hit = x >= 0 ? cellAt(this.cells[event.y], x)?.hit : void 0;
		if (hit !== this.state.hover) this.act({
			do: "hover",
			hit
		});
		if (event.type === "move") return { handled: true };
		if (event.type === "wheel") {
			const zone = this.screen.zoneAt(this.zones, event.y);
			if (zone && event.wheelDelta) this.act({
				do: "scroll",
				zone,
				by: Math.sign(event.wheelDelta) * this.screen.wheelRows
			});
			return { handled: true };
		}
		if (event.button !== "left") return { handled: true };
		if (event.type === "press") return {
			handled: true,
			focus: true
		};
		if (event.type === "click" && hit) this.act({
			do: "press",
			hit
		});
		return { handled: true };
	}
	render(width) {
		this.width = Math.max(1, width - GUTTER);
		const options = this.options();
		const height = Math.max(12, this.tui.terminal.rows - BELOW);
		const drawn = this.screen.draw(this.state, options);
		const lines = [...drawn.lines, ...Array.from({ length: Math.max(0, height - drawn.lines.length) }, blank)];
		const painted = paintLines(this.theme, lines, this.width, { fill: true });
		this.cells = painted.cells;
		this.zones = drawn.zones;
		const divider = paintText(this.theme, tokens.glyph.rail, {
			role: this.grip ? "text" : "border",
			bold: this.grip === "dragging" || void 0
		});
		const gutter = " ".repeat(DIVIDER$1) + divider + " ".repeat(1);
		return painted.lines.map((row) => gutter + row);
	}
};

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
function statusBand({ text, hint, hit, width, status = "warning", hovered }) {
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
function notice({ text, width, status = "warning", isWrapped = false, isMoving = false }) {
	const role = status === "pending" ? "dim" : status;
	if (isMoving && status === "pending") {
		const [row] = notice({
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
function emptyState({ text, width }) {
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
function prose({ text, width, isDim = false }) {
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
const startState = (groups, place = "store", noticed) => ({
	groups,
	place,
	notice: noticed,
	focus: notesOf(groups)[0]?.id,
	top: 0
});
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
	return [...clamp(s.notice, f.inner, { max }).flatMap((row) => notice({
		text: row,
		width: f.inner,
		status: "warning"
	})), blank()];
}
/** What the last action said, on the row over the buttons' rule. */
const saidRows = (s, f) => s.said ? notice({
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
function footer(s, f, keys) {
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
		...said ? emptyState({
			text: said,
			width: f.inner
		}) : [],
		...s.groups.length ? [blank(), ...list$1(listOf(s, o, f), f.inner)] : []
	];
	while (rows.length && !rows[rows.length - 1]?.spans.length) rows.pop();
	return {
		lines: [
			frameTop({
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
			frameTop({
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
			footer(s, f, keys)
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
		lines: prose({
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
	if ("problem" in body) return notice({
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
	const top = f.mode === "tiny" ? frameTop({
		width: o.width,
		title: TITLE,
		caption: (width) => captionParts([[span(cutLeft(path, Math.max(4, width - cellWidth(old) - tokens.gutter - 2)), {
			role: "accent",
			bold: true
		})], [span(old, { role: "dim" })]]),
		close: o.isFull ? void 0 : close(s)
	}) : frameTop({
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
				footer(s, f, keys)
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
			footer(s, f, keys)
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
	const [way] = statusBand({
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

// ../../packages/runtime/host/src/node.ts
/**
* The host on Node, for a pi half: its own processes and files. A version is the file's SHA-256
* up to `HASHED_MAX` bytes, so a rewrite of as many bytes within one tick of the clock is still a
* change; past that, its device, inode, size and nanosecond times.
*/
/**
* Most a program may print on each stream before it is stopped: the largest any pi caller allowed
* before the host (the footer's `git status --porcelain` of a big dirty tree), not what the engine keeps.
*/
const MAX_OUTPUT = 33554432;
/** The largest file whose version is its content's hash: as much as the engine reads at once. */
const HASHED_MAX = 4194304;
const isMissing = (error) => ["ENOENT", "ENOTDIR"].includes(error?.code);
const hashOf = (bytes) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
/** What a file stands at now: `ABSENT` when there is none. Reads a file up to `HASHED_MAX` whole. */
async function versionAt(path) {
	const at = await stat(path, { bigint: true }).catch((error) => {
		if (isMissing(error)) return void 0;
		throw error;
	});
	if (!at) return "0";
	if (at.isFile() && at.size <= BigInt(4194304)) return hashOf(await readFile(path));
	return `meta:${at.dev}:${at.ino}:${at.size}:${at.mtimeNs}:${at.ctimeNs}`;
}
function runIn(env) {
	return (argv, o = {}) => new Promise((resolve) => {
		const [command, ...args] = argv;
		if (!command) return resolve(void 0);
		try {
			const child = execFile(command, args, {
				cwd: o.cwd,
				env,
				timeout: o.timeoutMs ?? 3e4,
				killSignal: "SIGKILL",
				encoding: "utf8",
				maxBuffer: MAX_OUTPUT
			}, (error, stdout, stderr) => {
				if (!error) return resolve({
					exitCode: 0,
					stdout,
					stderr
				});
				if (typeof error.code !== "number") return resolve(void 0);
				resolve({
					exitCode: error.code,
					stdout,
					stderr
				});
			});
			child.stdin?.on("error", () => void 0);
			child.stdin?.end(o.stdin ?? "");
		} catch {
			resolve(void 0);
		}
	});
}
async function readAt(path, o) {
	if (o?.version === void 0) return readFile(path, "utf8");
	const bytes = await readFile(path).catch((error) => {
		if (isMissing(error)) return void 0;
		throw error;
	});
	if (!bytes) return void 0;
	return (bytes.length <= 4194304 ? hashOf(bytes) : await versionAt(path)) === o.version ? bytes.toString("utf8") : void 0;
}
async function writeAt(path, text, o) {
	if (o?.version !== void 0 && o.version !== "0" && await versionAt(path) !== o.version) return false;
	await mkdir(dirname(path), { recursive: true });
	if (o?.version === "0") return writeFile(path, text, { flag: "wx" }).then(() => true, (error) => {
		if (error?.code === "EEXIST") return false;
		throw error;
	});
	await writeFile(path, text);
	return true;
}
async function removeAt(path, o) {
	if (o?.version !== void 0 && await versionAt(path) !== o.version) return false;
	await rm(path, { force: true });
	return true;
}
async function list(dir) {
	const entries = await readdir(dir, { withFileTypes: true });
	return Promise.all(entries.map(async (entry) => {
		if (entry.isDirectory()) return {
			name: entry.name,
			kind: "dir",
			size: 0,
			mtimeMs: 0
		};
		if (!entry.isFile()) return {
			name: entry.name,
			kind: "other",
			size: 0,
			mtimeMs: 0
		};
		const at = await lstat(join(dir, entry.name)).catch(() => void 0);
		return {
			name: entry.name,
			kind: "file",
			size: at?.size ?? 0,
			mtimeMs: at?.mtimeMs ?? 0
		};
	}));
}
async function statAt(path, o) {
	const at = await stat(path).catch((error) => {
		if (isMissing(error)) return void 0;
		throw error;
	});
	if (!at) return await lstat(path).catch(() => void 0) ? {
		kind: "other",
		size: 0
	} : void 0;
	const kind = at.isFile() ? "file" : at.isDirectory() ? "dir" : "other";
	const realPath = await realpath(path).catch(() => void 0);
	const version = kind === "file" && o?.version ? await versionAt(path).catch(() => void 0) : void 0;
	return {
		kind,
		size: at.size,
		...realPath ? { realPath } : {},
		...version ? { version } : {}
	};
}
/** The host over an environment: the session's own, or a test's. */
function nodeHost(env = process.env) {
	return {
		run: runIn(env),
		read: readAt,
		write: writeAt,
		remove: removeAt,
		list,
		stat: statAt,
		env: async (name) => env[name],
		platform: async () => process.platform === "darwin" ? "mac" : "linux"
	};
}

// src/pi/panel.ts
const frame = sidebarFrame();
const sidebarOptions = frame.options;
const screen = {
	draw: drawScreen,
	reduce,
	keyIntent,
	zoneAt,
	wheelRows: 3
};
var NotesPanel = class extends Sidebar {
	deps;
	/** A hand-off is under way: a second press while it starts is dropped. */
	isHanding = false;
	constructor(tui, theme, deps, state, done) {
		super(tui, theme, frame, screen, (room) => ({
			...room,
			now: Date.now()
		}), state, done);
		this.deps = deps;
	}
	carryOut(effect) {
		if (effect.do === "close") return this.close();
		if (effect.do === "read") {
			const { note } = effect;
			this.deps.read(note).then((body) => this.act({
				do: "loaded",
				id: note.id,
				body
			}));
			return;
		}
		if (this.isHanding) return;
		this.isHanding = true;
		const { note, way } = effect;
		this.deps.hand(note, way).then((handed) => {
			if ("problem" in handed) this.act({
				do: "say",
				text: handed.problem
			});
			else this.deps.opened(note, handed.app);
		}).finally(() => {
			this.isHanding = false;
		});
	}
};

// src/pi.ts
/** The system prompt's section that tells the agent where its files go. */
const SECTION = "agents_store";
const WIDGET = "notes";
/** How /notes is typed: the band's way in for the keyboard. */
const OPEN_KEY = "/notes";
function notes(pi) {
	const host = nodeHost();
	/**
	* This session's news: when the person last looked and the turns it worked in (`lib/session.ts`).
	* The store is shared by every worktree, so only a note written in these turns is news.
	*/
	let session = startSession(Date.now());
	/** The links of the folders the session ran in; one that failed or was busy is left alone for a while. */
	const links = createLinks();
	/** What the widget says, while there is news. */
	let band;
	let widget;
	/** The sidebar, while it is open. */
	let isOpen = false;
	/** `<state>` of each notice told this session. */
	const told = /* @__PURE__ */ new Set();
	/** Links the session's checkout to its store and says once what a link not simply there means. */
	async function link(ctx, fresh = false) {
		const ensured = await links.get(ctx.cwd, {
			fresh,
			clock: Date.now,
			ensure: (cwd) => ensureAt(host, cwd, storeRoot(process.env))
		});
		const text = noticeText(ensured);
		if (text && ctx.hasUI && !told.has(ensured.state)) {
			told.add(ensured.state);
			ctx.ui.notify(`notes: ${text}`, "warning");
		}
		return ensured;
	}
	const redraw = () => widget?.requestRender();
	/** The person has looked: notes written so far are no news. */
	const looked = () => {
		session = markLooked(session, Date.now());
		band = void 0;
		redraw();
	};
	/** Opens the sidebar on the list, or with `id` on the reader for that note. */
	async function show(ctx, id) {
		looked();
		const ensured = await link(ctx, true);
		const groups = await loadGroups(host, ensured);
		const notice = linkNotice(ensured);
		if (!ctx.hasUI || ctx.mode !== "tui") {
			const list = notesOf(groups).map((n) => clean(n.file));
			ctx.ui.notify([notice, list.length ? list.join("\n") : "No notes in this repository's store."].filter(Boolean).join("\n"), "info");
			return;
		}
		if (isOpen) return;
		const listed = startState(groups, placeOf(ensured), notice);
		const note = id ? notesOf(groups).find((n) => n.id === id) : void 0;
		if (note?.kind === "html") {
			const handed = await handNote(host, note, "browser");
			if ("problem" in handed) ctx.ui.notify(handed.problem, "warning");
			else ctx.ui.notify(`Opened ${note.name} in ${handed.app}`, "info");
			return;
		}
		let columns = () => process.stdout.columns || 80;
		isOpen = true;
		try {
			await ctx.ui.custom((tui, theme, _keybindings, done) => {
				columns = () => tui.terminal.columns;
				const panel = new NotesPanel(tui, theme, {
					read: (n) => readBody(host, n),
					hand: (n, way) => handNote(host, n, way),
					opened: (n, app) => ctx.ui.notify(`Opened ${n.name} in ${app}`, "info")
				}, note ? readingState(listed, note.id) : listed, () => done(void 0));
				if (note) readBody(host, note).then((body) => panel.act({
					do: "loaded",
					id: note.id,
					body
				}));
				return panel;
			}, {
				overlay: true,
				overlayOptions: sidebarOptions(() => columns())
			});
		} finally {
			isOpen = false;
		}
	}
	pi.on("session_start", async (_event, ctx) => {
		session = startSession(Date.now());
		band = void 0;
		told.clear();
		await link(ctx).catch(() => void 0);
		if (ctx.mode !== "tui") return;
		ctx.ui.setWidget(WIDGET, (tui, theme) => {
			widget = tui;
			return new OneLineBand(theme, ({ width, hover }) => isOpen || !band ? void 0 : bandLine({
				text: band.text,
				hint: OPEN_KEY,
				width,
				hover
			}), (hit) => {
				if (hit === BAND.dismiss) return looked();
				if (hit !== BAND.read || !band) return;
				show(ctx, band.newest);
			});
		});
	});
	pi.on("before_agent_start", async (event, ctx) => {
		session = beginTurn(session, Date.now());
		const ensured = await link(ctx).catch(() => void 0);
		const sections = event.systemPromptOptions.sections;
		if (ensured && isShared(ensured)) sections[SECTION] = CONTEXT;
		else delete sections[SECTION];
	});
	pi.on("agent_settled", async (_event, ctx) => {
		session = endTurn(session, Date.now());
		const ensured = await link(ctx).catch(() => void 0);
		if (ctx.mode !== "tui" || !ensured || !hasStore(ensured)) return;
		const groups = await loadGroups(host, ensured).catch(() => void 0);
		if (!groups) return;
		band = news(session, groups);
		redraw();
	});
	pi.registerCommand("notes", {
		description: "List and read the notes in this repository's store",
		handler: async (_args, ctx) => show(ctx)
	});
}

export { notes as default };