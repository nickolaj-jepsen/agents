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
/** Spaces that bring `spans` to `width` cells, as one unstyled span; none when they are wider. */
const padding = (spans, width) => {
	const room = width - spansWidth(spans);
	return room > 0 ? [span(" ".repeat(room))] : [];
};
/** What a window's marker says of the rows past its edge: `↓ 3 more`. */
const moreText = (glyph, count) => `${glyph} ${count} more`;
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
function view(model, surface) {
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
/** The capability each gated field needs. The rest of the model is for every surface. */
const frameNeeds = {
	width: "cells",
	hostTitle: "cells:false",
	head: "cells:false",
	actions: "cells:false"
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
const GAP = " ".repeat(tokens.gutter);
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
/** Rows the list takes drawn whole at `width`: its lines, and with `space` those between groups. */
const listRows = (l, width) => entriesOf(l, width).length;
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
function list(l, width) {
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
	const text = [up ? moreText(tokens.glyph.more.up, up) : "", down ? moreText(tokens.glyph.more.down, down) : ""].filter(Boolean).join(GAP);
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

// src/lib/screen.ts
/**
* The menu pane's screen, from the kit: the terminal's lines for a width and a height, and the
* rows both surfaces share. A pure function of the menu and where the keyboard is, so the
* reducer and the draw agree on what the window shows, in Claude Code and in pi alike.
*
* The heading is the frame's caption rule: the menu's name, what it acts on, and Close. A short
* pane has no room for the rest of a frame (blank rows, a bottom rule), and the host already
* draws the pane's box, so the rule is the whole of it.
*/
/** What a Button's `hit` is for the rest of a long list on a graphical surface. */
const MORE = "more";
/** The words under the rows while the pane has the keyboard. */
const HINT = "Enter picks · Esc closes";
/** Cells a row's note may take at its right; a longer one goes into the row's own text. */
const ASIDE_MAX = 24;
/** Lines a row's text may take: a long path wraps instead of losing its end. */
const TEXT_LINES = 3;
/** Rows the pane keeps besides the list: the caption rule and, with it, the hint. */
const CHROME = 2;
/** Cells the rows are set in by, under the caption's words. */
const INSET = captionFrameLayout.x;
/** The row's `hit`: the row's id, which is also the Button's address. */
const hitOf = (row) => row.id;
/** What the caption says beside the menu's name: what the rows act on. */
const detailOf = (m) => m.context;
/**
* The menu's rows as the list takes them. A note on a row (a host, a state, why it cannot run)
* is the dim aside when it is short, else part of the row's text, which wraps.
* @param hover The row under the pointer, where the host leaves hover to the drawing (pi).
* @param isCards Each row that can run is one card control (`ListRow.card`), the keyboard's drawn
* as an inverse bar by the list kit: Claude's terminal. A row that cannot run is never a card.
*/
function menuRows(rows, focus, hover, isCards = false) {
	return rows.map((row, i) => {
		const note = row.unavailable ?? row.description;
		const isAside = note !== void 0 && cellWidth(note) <= ASIDE_MAX;
		return {
			text: note !== void 0 && !isAside ? `${row.label} ${note}` : row.label,
			literal: true,
			mark: "none",
			key: i < 9 ? String(i + 1) : void 0,
			aside: isAside ? note : void 0,
			focused: row.id === focus,
			...hover !== void 0 && row.id === hover ? { hovered: true } : {},
			disabled: row.action === void 0,
			hit: row.action ? hitOf(row) : void 0,
			...isCards && row.action ? { card: true } : {},
			action: row.action?.kind === "copy" ? "Copy" : "Open"
		};
	});
}
/** What a menu says while its rows are being found. */
const WAITING = {
	git: "Asking git…",
	folder: "Looking for apps…"
};
/** The menu's list, as a window `height` rows tall when it is given. */
function menuList(rows, look, height) {
	const items = menuRows(rows, look.focus, look.hover, look.isCards);
	const aside = Math.max(0, ...items.map((r) => cellWidth(r.aside ?? "")));
	return {
		groups: [{
			label: "",
			active: look.held,
			rows: items
		}],
		rail: false,
		aside,
		lines: TEXT_LINES,
		height,
		top: look.top
	};
}
/**
* The rows a list has room for in a pane `height` rows tall. The hint takes the last row unless
* the pane holds the keyboard and has no row to spare: its keys are the ones a person guesses,
* and a short pane is better spent on the rows.
*/
function listRoom(rows, held, width, height) {
	const whole = listRows(menuList(rows, {
		held,
		top: 0
	}), width - INSET);
	const isHinted = !held || whole + 2 <= height;
	return Math.max(1, height - (isHinted ? 2 : 1));
}
/** The window's first line once the keyboard is on `look.focus`: it moves only to keep it in view. */
const followTop = (rows, look, width, height) => listFollow(menuList(rows, look, listRoom(rows, look.held, width, height)), width - INSET);
/** The furthest the window's top goes. */
const maxTop = (rows, held, width, height) => listTopMax(menuList(rows, {
	held,
	top: 0
}, listRoom(rows, held, width, height)), width - INSET);
/**
* The caption's words: the menu's name in the accent, what it acts on after a short rule. A frame
* that draws its own top edge, as pi's sheet does, is given them too.
*/
const menuCaption = (m) => captionParts([[span(m.title, {
	role: "accent",
	bold: true
})], m.context ? [span(m.context, { role: "dim" })] : []]);
/**
* The pane as lines `width` cells wide and `height` rows tall, the hint's row included.
* @param m The open menu, or none.
*/
function drawMenu(m, look, width, height) {
	const inner = Math.max(1, width - INSET);
	if (!m) return {
		body: emptyState({
			text: "No menu open.",
			width: inner
		}),
		hint: []
	};
	const head = frameTop({
		width,
		title: m.title,
		caption: menuCaption(m),
		close: {}
	});
	const hint = notice({
		text: HINT,
		width: inner,
		status: "dim"
	});
	if (m.error) return {
		head,
		body: emptyState({
			text: m.error,
			width: inner
		}),
		hint: []
	};
	if (m.rows === null) return {
		head,
		body: emptyState({
			text: WAITING[m.kind],
			width: inner
		}),
		hint: []
	};
	const room = listRoom(m.rows, look.held, width, height);
	const rows = menuList(m.rows, look, room);
	const top = Math.min(look.top, listTopMax(rows, inner));
	const isHinted = room === Math.max(1, height - 2);
	return {
		head,
		body: list({
			...rows,
			top
		}, inner),
		hint: isHinted ? hint : []
	};
}

// ../../packages/ui/components/sheet/src/contract.ts
/** The sheet's contract: its model and what each drawing is given. No host imports. */
/** The capability each gated field needs: a frame's, and the cells `foot` and `isDense` are set in. */
const sheetNeeds = {
	...frameNeeds,
	foot: "cells",
	isDense: "cells"
};
const sheetFields = modelFields()([
	...frameFields.filter((k) => k !== "end"),
	"foot",
	"isDense"
]);

// ../../packages/ui/components/sheet/src/popover.ts
/** Leave two cells on each side where possible, never drawing beyond the viewport. */
function popoverSize(columns, preferred = 56) {
	return Math.min(Math.max(0, columns - 4), Math.max(24, Math.min(56, preferred)));
}

// ../../packages/ui/components/sheet/src/dropdown.ts
/** The footer's dropdown: a title in the top rule, single-line choices and a hint in the foot. */
const oneLine = (s) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");
const widths = (rows) => ({
	label: Math.min(26, Math.max(0, ...rows.map((r) => cellWidth(oneLine(r.label))))),
	note: Math.min(22, Math.max(0, ...rows.map((r) => cellWidth(oneLine(r.note ?? "")))))
});
const caption = (title, context) => [span(` ${oneLine(title)} `, {
	role: "accent",
	bold: true
}), ...context ? [span(` ${oneLine(context)} `, { role: "dim" })] : []];
const edge = (s) => span(s, { role: "border" });
/** Measure the whole menu once, including choices outside the visible window. */
function dropdownWidth(columns, title, rows, context) {
	const { label, note } = widths(rows);
	return popoverSize(columns, Math.max(spansWidth(caption(title, context)) + 3, 5 + label + (note ? note + 2 : 0)));
}
/** Paint the original Pi dropdown as kit lines. Only the interior of a choice is clickable. */
function dropdownLines(d) {
	const { width, rows } = d;
	if (width < 4) return [];
	const { label, note } = widths(rows);
	const room = width - 2;
	const head = truncateSpans(caption(d.title, d.context), room - 1);
	const start = Math.max(0, d.start ?? 0);
	const body = rows.slice(start, start + Math.max(0, d.count ?? rows.length)).map((r) => {
		const selected = r.hit !== void 0 && r.hit === d.selected;
		const lit = selected || r.hit !== void 0 && r.hit === d.hovered;
		const name = truncate(oneLine(r.label), label);
		const parts = [span(selected ? "▸ " : "  ", { role: "accent" }), span(name, {
			role: r.disabled ? "dim" : lit ? "accent" : "text",
			bold: lit
		})];
		if (r.note) parts.push(span(" ".repeat(label - cellWidth(name) + 2)), span(truncate(oneLine(r.note), note), { role: r.disabled ? "warning" : "dim" }));
		const inside = truncateSpans(parts, room);
		inside.push(...padding(inside, room));
		return line([
			edge("│"),
			...r.hit ? hitSpans(inside, r.hit) : inside,
			edge("│")
		]);
	});
	const foot = truncateSpans([span(` ${oneLine(d.hint)} `, {
		role: "dim",
		hit: d.hintHit
	})], room - 1);
	return [
		line([
			edge("╭─"),
			...head,
			edge("─".repeat(room - 1 - spansWidth(head)) + "╮")
		]),
		...body,
		line([
			edge("╰" + "─".repeat(room - 1 - spansWidth(foot))),
			...foot,
			edge("─╯")
		])
	];
}

// src/claude/popover.ts
/**
* The checkout's menu as a dropdown: the footer's own popover, floating over the transcript just
* above the prompt, instead of the pane `/open` takes.
*
* The drawing is the shared one (`@agents/kit-sheet/dropdown.ts`): the pre-sheet pi chrome's
* look — the title in the top rule, one single-line choice per row with its note beside it, and
* the only control it needs in the foot. The room comes from the engine's `BesidePrompt` cell
* (its `ui.render` hook in `claude.tsx`): the columns a floating Box may reach in from the
* terminal's right edge, and the rows above the top of what is stacked on the prompt. A cell of width 0 always fits and takes no
* room, so the dropdown is drawn from an empty one — a plugin beside this one, spellfix's typo
* count say, keeps every column it asked for.
*
* The prompt keeps the keyboard: a `BesidePrompt` cell takes no Button and its `Client` is never
* given Escape. So nothing here advertises a key it cannot honour — the foot says `Close`, which
* is a click, and the rows are clicked, not numbered. A menu longer than the room says so in a row
* of its own (`↓ 3 more`) that a click moves on, so no choice is left unreachable.
*/
/** The cells `popoverSize` keeps free of the columns it is given. */
const MARGIN = 4;
/**
* The room a dropdown has. The engine counts `floatColumns` in from the terminal's right edge, and a
* Box floating from an empty cell starts at the prompt's: what cells beside the prompt take (a pet)
* is out of its reach, and a wider Box is cut on its left. They stand in for the margin.
* @param beside The columns those cells take (`besideColumns`).
*/
const floatRoomOf = (p, beside) => ({
	columns: Math.min(p.floatColumns, p.floatColumns - beside + MARGIN),
	rows: p.floatRows
});
/**
* The narrowest a dropdown is drawn, and the fewest rows it is drawn in: less than this and the
* menu takes the pane instead, which is where it goes on a terminal with no cell at all.
*/
const MIN_COLUMNS = 24;
const MIN_ROWS = 4;
/** The rows the dropdown takes besides its choices: the top rule and the foot. */
const EDGES = 2;
/** The one control the foot carries: Close, taken as a row's own press is (`closeOf`). */
const CLOSE = closeHit("close");
/**
* The control a menu's own last row becomes when choices are left over: `↓ 3 more` shows the next
* page. The prompt keeps the keyboard and a `Client` hears no wheel, so a click is the only way
* down the list; at the last page it starts again at the first.
*/
const PAGE = "page";
/** The plugin whose click opens the dropdown: the footer's checkout, and no other plugin's. */
const FOOTER = "footer";
/**
* The footer's controls whose menus are this mod's, by the keys the footer draws them under
* (`HIT_OPEN` and `HIT_GIT` in `plugins/footer/src/lib/row.ts`). A press on one opens the menu here,
* in the press itself, so no `/open` or `/git` is queued behind a turn or written to the transcript.
*/
const FOOTER_MENUS = {
	path: "folder",
	branch: "git"
};
/** Whether a press on the footer floats its menu: a fullscreen terminal whose cell left room. */
const pressFloats = (isFullscreen, room) => isFullscreen && canFloat(room);
/** Whether the room can hold a dropdown at all; else the pane opens. */
const canFloat = (room) => room !== void 0 && popoverSize(room.columns) >= 24 && room.rows >= 4;
/**
* Whether this run of `/open` asks for the dropdown: the footer's checkout was clicked (a plugin's
* `$.command.run`, named in `origin`), on a terminal in its fullscreen layout, with a cell that
* left room for one. A person typing `/open` never floats, no other plugin's call does, and
* neither does a terminal with no cell. An engine that names no plugin still asks the same way.
*/
const asksForFloat = (e, room) => e.origin.kind === "plugin" && (e.origin.name === void 0 || e.origin.name === "footer") && e.presentation?.isFullscreen === true && canFloat(room);
/** The rows its choices may take: the room less its two rules. */
const bodyRows = (room) => Math.max(1, room.rows - EDGES);
/** Cells one row of a sentence may take: the dropdown's own longest label column (it caps at 26). */
const LABEL_MAX = 26;
/** The word a row says when it cannot run, and what the pane says beside it. */
const noteOf = (row) => row.unavailable ?? row.description;
/**
* The menu's choices as the dropdown takes them, in the menu's own words: the layout measures
* every row and then windows them (`start` and `count`), so the note column stands still while a
* page moves — nothing here pads a label. A row that cannot run keeps its place and is drawn dim,
* and it is still a target: pressing it is how the person learns why, as the pane's keys are.
*/
function choicesOf(m) {
	if (m.error) return wrapText(m.error).map((label) => ({
		label,
		disabled: true
	}));
	if (m.rows === null) return [{
		label: WAITING[m.kind],
		disabled: true
	}];
	return m.rows.map((row) => {
		const note = noteOf(row);
		return {
			label: row.label,
			...note ? { note } : {},
			...row.action === void 0 ? { disabled: true } : {},
			...note || row.action ? { hit: row.id } : {}
		};
	});
}
/** `text` in chunks of a label's width, so a sentence a menu has no rows for still fits one. */
function wrapText(text) {
	const words = text.replace(/\s+/g, " ").trim().split(" ");
	const lines = [];
	let at = "";
	for (const word of words) {
		const next = at ? `${at} ${word}` : word;
		if (cellWidth(next) <= LABEL_MAX || at === "") at = next;
		else {
			lines.push(at);
			at = word;
		}
	}
	if (at) lines.push(at);
	return lines;
}
/** Whether the menu has more choices than one page holds, and so needs a row of its own. */
const needsPage = (m, room) => choicesOf(m).length > bodyRows(room);
/** The choices one page shows: one fewer when the page's own row is needed. */
const pageSize = (m, room) => Math.max(1, bodyRows(room) - (needsPage(m, room) ? 1 : 0));
/** What the page row says: how many are below, or, at the last page, how many are above it. */
function pageLabel(m, room, start) {
	const below = choicesOf(m).length - start - pageSize(m, room);
	return below > 0 ? `↓ ${below} more` : `↑ ${start} above`;
}
/** The page's first choice after a click on that row: the next page, or the first again. */
function nextStart(m, room, start) {
	const total = choicesOf(m).length;
	return start + pageSize(m, room) >= total ? 0 : start + pageSize(m, room);
}
/**
* The dropdown as lines for the room it is given, from `start`, or nothing when the room cannot
* hold one: the title in the top rule, the page's choices, and Close in the foot.
*/
function drawPopover(m, room, start = 0) {
	if (!canFloat(room)) return void 0;
	const size = pageSize(m, room);
	const isPaged = needsPage(m, room);
	const choices = choicesOf(m);
	const rows = isPaged ? [
		...choices.slice(0, start + size),
		{
			label: pageLabel(m, room, start),
			hit: PAGE
		},
		...choices.slice(start + size)
	] : choices;
	return dropdownLines({
		title: m.title,
		...m.context ? { context: m.context } : {},
		width: dropdownWidth(room.columns, m.title, rows, m.context),
		rows,
		start,
		count: isPaged ? size + 1 : void 0,
		hint: "Close",
		hintHit: CLOSE
	});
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
async function loadApps$1(host, times = {}) {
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

// src/lib/menus.ts
const SHORT_SHA = 7;
const FORGES = {
	"github.com": "github",
	"gitlab.com": "gitlab",
	"codeberg.org": "codeberg"
};
const isForge = (name) => name === "github" || name === "gitlab" || name === "codeberg";
/**
* The public forges and the hosts `open.json` adds to them.
* @param named The file's `forges`: a host and the name of the forge it runs.
* @returns The hosts, and what the file named that is no forge.
*/
function forgesOf(named) {
	const forges = { ...FORGES };
	const problems = [];
	for (const [host, forge] of Object.entries(named)) if (isForge(forge)) forges[host] = forge;
	else problems.push(`forges.${host}: "${forge}" is not github, gitlab or codeberg; left out`);
	return {
		forges,
		problems
	};
}
const parseRemote = (name, raw, forges = FORGES) => {
	const trimmed = raw.trim().replace(/\/+$/, "").replace(/\.git$/, "");
	let host;
	let path;
	/** The names `open.json` may know the forge by, most exact first. */
	let keys;
	let web;
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
		let url;
		try {
			url = new URL(trimmed);
		} catch {
			return;
		}
		const isWeb = url.protocol === "http:" || url.protocol === "https:";
		host = isWeb ? url.host : url.hostname;
		keys = isWeb && url.port ? [url.host, url.hostname] : [url.hostname];
		web = isWeb ? `${url.protocol}//${url.host}` : `https://${url.hostname}`;
		path = url.pathname;
	} else {
		const match = /^(?:[^@/]+@)?([^:/]+):(.+)$/.exec(trimmed);
		if (!match?.[1] || !match[2]) return void 0;
		host = match[1];
		keys = [host.toLowerCase()];
		web = `https://${host.toLowerCase()}`;
		path = match[2];
	}
	host = host.toLowerCase();
	const forge = keys.map((key) => forges[key]).find(Boolean);
	if (!forge) return void 0;
	const segments = path.split("/").filter(Boolean);
	if (segments.length < 2) return void 0;
	const repo = segments[segments.length - 1] ?? "";
	const owner = segments.slice(0, -1).join("/");
	return {
		name,
		forge,
		host,
		owner,
		repo,
		web: `${web}/${owner}/${repo}`
	};
};
/** `config` holds `remote.<name>.url <url>` lines, as `git config --get-regexp` prints them. */
const chooseRemote = (config, branchRemote, forges = FORGES) => {
	const remotes = /* @__PURE__ */ new Map();
	for (const line of config.split("\n")) {
		const match = /^remote\.(.+)\.url\s+(.+)$/.exec(line.trim());
		if (!match?.[1] || !match[2] || remotes.has(match[1])) continue;
		const remote = parseRemote(match[1], match[2], forges);
		if (remote) remotes.set(remote.name, remote);
	}
	const supported = [...remotes.values()];
	return (branchRemote && branchRemote !== "." ? remotes.get(branchRemote) : void 0) ?? remotes.get("origin") ?? (supported.length === 1 ? supported[0] : void 0);
};
/** The names of every remote in `remote.<name>.url` lines, supported or not. */
const remoteNames = (config) => {
	const names = /* @__PURE__ */ new Set();
	for (const line of config.split("\n")) {
		const match = /^remote\.(.+)\.url\s+(.+)$/.exec(line.trim());
		if (match?.[1]) names.add(match[1]);
	}
	return [...names];
};
/**
* The branch's name on the remote the links go to, when it tracks one there under another name
* (`wip` on `origin/feature/real-name`); undefined for any other upstream. A remote's name may hold
* a `/`, so the longest configured name the upstream starts with is the remote.
*/
function upstreamBranch(status, remote, names = []) {
	const ref = status.upstreamRef;
	if (!ref) return void 0;
	const owner = [...names, remote.name].filter((name) => ref.startsWith(`${name}/`)).sort((a, b) => b.length - a.length)[0];
	return owner === remote.name && ref.length > owner.length + 1 ? ref.slice(owner.length + 1) : void 0;
}
/** A branch name as URL path segments, so a `#` or a space still links. */
const segment = (text) => text.split("/").map(encodeURIComponent).join("/");
const branchUrl = (remote, branch) => {
	const leaf = segment(branch);
	switch (remote.forge) {
		case "github": return `${remote.web}/tree/${leaf}`;
		case "gitlab": return `${remote.web}/-/tree/${leaf}`;
		case "codeberg": return `${remote.web}/src/branch/${leaf}`;
	}
};
const commitUrl = (remote, sha) => remote.forge === "gitlab" ? `${remote.web}/-/commit/${sha}` : `${remote.web}/commit/${sha}`;
const compareUrl = (remote, base, branch) => `${remote.web}/compare/${segment(base)}...${segment(branch)}?expand=1`;
const gitMenu = ({ status, remote, base, pr, remoteNames: names }) => {
	const { branch } = status;
	const found = typeof pr === "object" ? pr : null;
	const onRemote = branch && remote ? upstreamBranch(status, remote, names) ?? branch : branch;
	const noRemote = "no supported remote";
	const rows = [remote ? {
		id: "repo",
		label: "Open repository",
		description: remote.host,
		action: {
			kind: "url",
			url: remote.web
		}
	} : {
		id: "repo",
		label: "Open repository",
		unavailable: noRemote
	}];
	if (branch) rows.push({
		id: "branch",
		label: "Open branch",
		unavailable: remote ? void 0 : noRemote,
		action: remote ? {
			kind: "url",
			url: branchUrl(remote, onRemote ?? branch)
		} : void 0
	});
	else {
		const sha = status.oid || "HEAD";
		rows.push({
			id: "commit",
			label: `Open commit ${sha.slice(0, SHORT_SHA)}`,
			unavailable: remote ? void 0 : noRemote,
			action: remote ? {
				kind: "url",
				url: commitUrl(remote, sha)
			} : void 0
		});
	}
	if (found) rows.push({
		id: "pr",
		label: `Open pull request #${found.number}`,
		description: found.state,
		action: {
			kind: "url",
			url: found.url
		}
	});
	const create = found && (found.state === "merged" || found.state === "closed") ? "Create new pull request" : "Create pull request";
	const blocked = !remote ? noRemote : remote.forge !== "github" ? "GitHub only" : !branch ? "detached HEAD" : found && (found.state === "open" || found.state === "draft") ? `PR #${found.number} is open` : !status.upstream ? "push the branch first" : pr === "no-gh" ? "gh not installed" : pr === "unknown" ? "gh could not say" : void 0;
	rows.push(blocked || !remote || !branch ? {
		id: "create",
		label: create,
		unavailable: blocked
	} : {
		id: "create",
		label: create,
		description: `into ${base}`,
		action: {
			kind: "url",
			url: compareUrl(remote, base, onRemote ?? branch)
		}
	});
	rows.push(branch ? {
		id: "copy",
		label: "Copy branch name",
		action: {
			kind: "copy",
			text: branch,
			what: "branch name"
		}
	} : {
		id: "copy",
		label: "Copy commit SHA",
		action: {
			kind: "copy",
			text: status.oid,
			what: "commit SHA"
		}
	});
	if (found) rows.push({
		id: "copy-pr",
		label: "Copy PR URL",
		action: {
			kind: "copy",
			text: found.url,
			what: "pull request URL"
		}
	});
	const preferred = found ? "pr" : !remote ? "repo" : branch ? "branch" : "commit";
	return {
		kind: "git",
		title: "Git",
		context: remote ? `${remote.owner}/${remote.repo}` : void 0,
		rows,
		preferred
	};
};
const folderMenu = (cwd, offered) => ({
	kind: "folder",
	title: "Open folder",
	rows: [...offered.map(({ app, argv, cwd: from, unavailable }) => argv ? {
		id: app.id,
		label: app.label,
		action: {
			kind: "launch",
			argv,
			cwd: from
		}
	} : {
		id: app.id,
		label: app.label,
		unavailable: unavailable ?? "not installed"
	}), {
		id: "copy",
		label: "Copy path",
		action: {
			kind: "copy",
			text: cwd,
			what: "path"
		}
	}],
	preferred: offered.find((choice) => choice.argv)?.app.id
});

// src/lib/gather.ts
/**
* What both halves do to fill a menu and to carry a press out, over a `Host` that runs the
* commands, reads `open.json` and talks to the person. Pure: the Claude mod's host is the engine,
* pi's is node, and the commands, their order and the words said are the same in both.
*/
/** How long an app's readiness check may take. */
const READY_TIMEOUT_MS = 1500;
const TITLES = {
	git: "Git",
	folder: "Open folder"
};
/** The two commands: the name typed, the menu it opens, and what the command list says of it. */
const COMMANDS = [{
	name: "git",
	kind: "git",
	description: "Open the git menu: the repository, branch and pull request on the forge"
}, {
	name: "open",
	kind: "folder",
	description: "Open the folder menu: this checkout in an editor, file manager or terminal"
}];
/** The row the keyboard is on: the one it was moved to, else the menu's own pick, else the first. */
const focusOf = (m, at) => m?.rows?.find((r) => r.id === at)?.id ?? m?.preferred ?? m?.rows?.[0]?.id;
/** What `open.json` got wrong as one line: the first problem, and how many more there are. */
function problemsText(problems) {
	if (problems.length === 0) return void 0;
	const rest = problems.length > 1 ? ` (and ${problems.length - 1} more)` : "";
	return `open.json: ${problems[0]}${rest}`;
}
/** One read-only git command; anything it refuses is an empty answer. */
const git = async (host, cwd, args) => {
	const r = await host.run([
		"git",
		"--no-optional-locks",
		"-C",
		cwd,
		...args
	], { timeoutMs: GIT_TIMEOUT_MS });
	return r?.exitCode === 0 ? r.stdout.trim() : "";
};
/**
* Whether `gh` is on the session's `PATH`. The shared `run` answers nothing both for a program
* that cannot start and for one that ran out of time, so a `gh` that said nothing is told apart
* here: one that is installed could not say, one that is not is not installed.
*/
const ghInstalled = async (host) => (await host.run([
	"sh",
	"-c",
	"command -v -- \"$1\" >/dev/null 2>&1",
	"sh",
	"gh"
], { timeoutMs: GIT_TIMEOUT_MS }))?.exitCode === 0;
/** The remote's default branch, then the local main/master refs, then `main`. */
async function defaultBranch(host, cwd, remote) {
	const head = await git(host, cwd, [
		"symbolic-ref",
		"--quiet",
		"--short",
		`refs/remotes/${remote}/HEAD`
	]);
	if (head.startsWith(`${remote}/`)) return head.slice(remote.length + 1);
	for (const candidate of ["main", "master"]) {
		const ref = `refs/remotes/${remote}/${candidate}`;
		if (await git(host, cwd, [
			"rev-parse",
			"--verify",
			"--quiet",
			ref
		])) return candidate;
	}
	return "main";
}
/** The loading `@agents/launch` does, over this host: `open.json` is read through it. */
const loaderOf = (host) => ({
	run: (argv, timeoutMs) => host.run(argv, { timeoutMs }),
	config: () => openConfig(host)
});
/**
* `open.json` read, the session probed and each installed app's `ready` check run: the steps
* `@agents/launch` keeps in order, with the probe getting the time git does and a check less.
*/
const loadApps = (host) => loadApps$1(loaderOf(host), {
	probeMs: GIT_TIMEOUT_MS,
	readyMs: READY_TIMEOUT_MS
});
const report = (host, problems) => {
	if (problems.length) host.report(problems);
};
async function buildGit(host, cwd) {
	const run = (argv, { cwd, timeoutMs }) => host.run(argv, {
		timeoutMs,
		...cwd ? { cwd } : {}
	});
	const reading = await gatherGit(run, cwd, { untracked: false });
	if (reading.kind === "silent") return {
		kind: "git",
		title: TITLES.git,
		rows: [],
		error: "Git did not answer."
	};
	if (reading.kind === "none") return {
		kind: "git",
		title: TITLES.git,
		rows: [],
		error: "Not a git repository."
	};
	const status = reading.state;
	const branch = status.branch;
	const [config, branchRemote, mergeBase, found, apps] = await Promise.all([
		git(host, cwd, [
			"config",
			"--get-regexp",
			"^remote\\..*\\.url$"
		]),
		branch ? git(host, cwd, [
			"config",
			"--get",
			`branch.${branch}.remote`
		]) : "",
		branch ? git(host, cwd, [
			"config",
			"--get",
			`branch.${branch}.gh-merge-base`
		]) : "",
		lookupPr(run, cwd, status),
		loadApps(host)
	]);
	const pr = found.status === "silent" ? await ghInstalled(host) ? "unknown" : "no-gh" : found.status === "failed" ? "unknown" : found.pr;
	const { forges, problems } = forgesOf(apps.config.forges);
	report(host, [...apps.config.problems, ...problems]);
	const remote = chooseRemote(config, branchRemote, forges);
	const base = mergeBase || (remote ? await defaultBranch(host, cwd, remote.name) : "main");
	return gitMenu({
		status,
		remote,
		base,
		pr,
		remoteNames: remoteNames(config)
	});
}
async function buildFolder(host, cwd) {
	const { config, installed } = await loadApps(host);
	report(host, config.problems);
	return folderMenu(cwd, choices(config.apps, installed, {
		kind: "dir",
		dir: cwd
	}));
}
/** A menu's rows, found. */
const buildMenu = (host, kind, cwd) => kind === "git" ? buildGit(host, cwd) : buildFolder(host, cwd);
/** The command that opens a link: the first installed app that takes one. */
async function browse(host, url) {
	const { config, installed } = await loadApps(host);
	return preferred(choices(config.apps, installed, {
		kind: "url",
		url
	}))?.argv;
}
/**
* Carries a row's press out and says how it went.
* @returns Whether the menu closes: it stays for a row that cannot run, so the person reads why.
*/
async function pressRow(host, row) {
	if (!row.action) {
		host.say(`${row.label}: ${row.unavailable ?? "not available"}`, "info");
		return "stay";
	}
	const action = row.action;
	if (action.kind === "command") {
		if (host.runCommand?.(action.command)) return "close";
		host.say(`No /${action.command} plugin is installed`, "warning");
		return "stay";
	}
	if (action.kind === "copy") {
		const r = await host.copy(action.text);
		if (r.isCopied) host.say(`Copied the ${action.what}`, "info");
		else host.say(`Couldn't copy: ${r.reason}`, "warning");
		return "close";
	}
	const argv = action.kind === "url" ? await browse(host, action.url) : action.argv;
	if (!argv) {
		host.say(`No ${BROWSER} app is installed to open the link`, "warning");
		return "stay";
	}
	const cwd = action.kind === "launch" ? action.cwd : void 0;
	if (!await host.start(argv, cwd)) host.say(`Couldn't start ${argv[0]}`, "warning");
	return "close";
}

export { can as A, spansWidth as B, followTop as C, closeOf as D, menuRows as E, cellWidth as F, meaningOf as H, escapeMarkdown as I, inline as L, holds as M, surfaces as N, settle as O, capital as P, literal as R, drawMenu as S, maxTop as T, tokens as U, textOf as V, nextStart as _, pressRow as a, MORE as b, platformOfUname as c, FOOTER as d, FOOTER_MENUS as f, floatRoomOf as g, drawPopover as h, focusOf as i, ctxOf as j, view as k, DETACH as l, asksForFloat as m, TITLES as n, problemsText as o, PAGE as p, buildMenu as r, GIT_TIMEOUT_MS as s, COMMANDS as t, CLOSE as u, pressFloats as v, hitOf as w, detailOf as x, INSET as y, span as z };