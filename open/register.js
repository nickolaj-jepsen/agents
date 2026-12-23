import { atom, read, update } from "claude-code";
import { A as can, C as followTop, D as closeOf, E as menuRows, F as cellWidth, H as meaningOf, I as escapeMarkdown, L as inline, M as holds, N as surfaces, O as settle, P as capital, R as literal, S as drawMenu, T as maxTop, U as tokens, V as textOf, _ as nextStart, a as pressRow, b as MORE, c as platformOfUname, d as FOOTER, f as FOOTER_MENUS, g as floatRoomOf, h as drawPopover, i as focusOf, j as ctxOf, k as view$3, l as DETACH, m as asksForFloat, n as TITLES, o as problemsText, p as PAGE, r as buildMenu, s as GIT_TIMEOUT_MS, t as COMMANDS, v as pressFloats, w as hitOf, x as detailOf, y as INSET, z as span } from "./gather-BS_dN6Ed.js";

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

// ../../packages/ui/components/buttons/src/gui.tsx
/** Before the label of the chosen button. */
const CHECK = tokens.glyph.done;
/**
* The buttons of a screen's footer: a row each, every row starting at the same edge, a Button
* per action. The view model decides what is lit (one only), what is quiet while Close asks, and
* that a keyboard-only hint is not drawn: a surface with a pointer has no use for a key and no
* place to show one. VS Code paints a Button by its `dimColor` alone, so the suggested one is
* `primary` and the rest are dimmed. The host wraps a row, so nothing drops.
* @param props `rows` are the actions; a label is capitalised unless it is `isLiteral`. `lead`
* is drawn as a caption before the first Button of the first row.
* @returns `null` when there is nothing to draw.
*/
function buttonRow(g, props) {
	const { Box, Button } = g.els;
	const drawn = view$3(props, g.surface);
	const lead = props.lead?.length ? spans(g, props.lead, { type: "caption" }) : null;
	if (drawn.rows.length === 0 && !lead) return null;
	const all = drawn.rows.length ? drawn.rows : [[]];
	return rows(g, {}, ...all.map((row, r) => /* @__PURE__ */ h(Box, {
		key: `r${r}`,
		flexDirection: "row",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: tokens.gui.across.xs,
		rowGap: tokens.gui.space.xs,
		paddingX: props.isFlush ? void 0 : tokens.gui.across.inset
	}, r === 0 ? lead : null, row.map((b) => /* @__PURE__ */ h(Button, {
		key: b.hit,
		variant: b.tone === "lit" ? "primary" : void 0,
		dimColor: b.tone !== "lit" || void 0,
		label: b.tone === "chosen" ? `${CHECK} ${b.label}` : b.label,
		onPress: () => g.press(b.hit)
	})))));
}

// ../../packages/ui/components/frame/src/model.ts
/**
* The frame's view model: what its head, its footer and its notice are on a surface. Pure and
* plain: the graphical drawing reads it, and so does the snapshot that holds it across surfaces.
* The footer is decided by the buttons' view model (`@agents/kit-buttons/model.ts`), which
* says what is lit and what goes quiet while Close asks. A frame has one lit button: the head's
* own actions come first, so the footer's lit one is quieted where they have one. No host imports.
*/
const words$1 = (spans) => textOf({ spans: [...spans ?? []] });
function view$2(model, surface) {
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
			question: asks ? view$3({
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
			actions: !isCells && !asks && acts.length ? view$3({ rows: [acts] }, surface) : void 0
		},
		footer: view$3({
			rows: footer,
			confirming: asks
		}, surface),
		notice: words$1(model.notice)
	};
}

// ../../packages/ui/components/frame/src/gui.tsx
/**
* The captioned frame on the graphical surfaces. The host frames a pane and owns its Close, so
* there are no rules and no edges: the frame's top is a toolbar line, its body a column.
*
* The body and the notice are elements and spans here, in the props of `captionFrame`, drawn with
* the kit's own `gui.tsx` functions; the footer is the model's `Button[][]`, which the buttons'
* view model decides: one lit, and every control quiet while Close asks.
*/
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
/** A notice's row: an icon for the state its words are in, then the words. */
function notice(g, words) {
	const { Box } = g.els;
	if (!words?.length) return null;
	const role = words[0]?.role;
	const state = role === "warning" ? "state:warning" : role === "error" ? "state:error" : void 0;
	return /* @__PURE__ */ h(Box, { paddingX: tokens.gui.across.inset }, rowOf(g, {}, state ? meaning(g, state) : null, spans(g, words, { type: state ? "body" : "caption" })));
}
/**
* An inline form: its head, its body, a notice and its footer in a column, a space between. The
* footer's buttons are the model's rows, decided by the buttons' view model.
*/
function captionFrame(g, f) {
	const { Box } = g.els;
	const v = view$2(asModel(f), g.surface);
	const [, ...footer] = settle([f.actions ?? [], ...f.footer ?? []], !!f.close?.confirming);
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		rowGap: tokens.gui.space.md
	}, head(g, f, v), Array.isArray(f.body) ? f.body.filter(Boolean) : f.body, notice(g, f.notice), buttonRow(g, {
		rows: footer,
		confirming: !!f.close?.confirming
	}));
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
function view$1(model, surface) {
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
	const v = view$1(l, g.surface);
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
function view(model, surface) {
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
* What a list says when there is nothing in it: a caption-role line at the inset, wrapped by the
* surface. `words` is the fuller sentence a graphical surface says in its place.
*/
function emptyState(g, e) {
	const { Box } = g.els;
	const v = view({
		...e,
		isEmpty: true
	}, g.surface);
	return /* @__PURE__ */ h(Box, {
		flexDirection: "column",
		paddingX: tokens.gui.across.inset
	}, said(g, v));
}

// src/claude/gui.tsx
/** What the pane says in place of rows, as a graphical surface says it: whole sentences. */
const says = (m) => {
	if (m.error) return m.error;
	if (m.rows === null) return m.kind === "git" ? "Asking git" : "Looking for apps";
};
/**
* The toolbar line under the host's own title, then the rows or what stands in for them.
* @param isAll Whether the rest of a long list is shown.
*/
function guiMenu(g, m, isAll) {
	if (!m) return emptyState(g, { text: "No menu open." });
	const detail = detailOf(m);
	const words = says(m);
	return captionFrame(g, {
		title: m.title,
		caption: detail ? [span(detail, { role: "dim" })] : void 0,
		hostTitle: m.title,
		body: words !== void 0 ? emptyState(g, { text: words }) : list(g, {
			groups: [{
				label: "",
				rows: menuRows(m.rows ?? [])
			}],
			more: {
				isAll,
				hit: MORE
			}
		})
	});
}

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
/** Cells the widest of `lines` takes: the region the float's `Client` is given, and its Box. */
const measuredWidth = (lines) => Math.max(...lines.map((l) => cellWidth(l.spans.map((s) => s.text).join(""))));
/** The props of the float's Box: absolute, anchored above the prompt, flush with the right edge. */
const floatBox = (width, height) => ({
	position: "absolute",
	anchor: "above",
	right: 0,
	width,
	height
});
/**
* A `BesidePrompt` cell: `cell` in the room beside the prompt and `float`, when given, floating
* over the transcript just above the prompt from the right edge. Both are painted by the kit's
* `Client` (`lines.client.tsx`), as the site takes no Button: a click comes back as a
* `ui.message` whose `data` `clientHit` reads. An empty `cell` takes no column at all.
* @param o `float`'s lines are its whole drawing; a sheet closes it on every side.
*/
function besideCell(k, { cell, float }) {
	const { Box, Client } = k;
	const plain = (lines) => JSON.parse(JSON.stringify({ lines }));
	const floatEl = float && float.length > 0 ? /* @__PURE__ */ h(Box, floatBox(measuredWidth(float), float.length), /* @__PURE__ */ h(Client, {
		key: "kit-float",
		module: "./kit-lines.js",
		props: plain(float),
		width: measuredWidth(float),
		height: float.length
	})) : null;
	if (cell.length === 0 && floatEl) return floatEl;
	return /* @__PURE__ */ h(Box, { flexDirection: "column" }, /* @__PURE__ */ h(Client, {
		key: "kit-cell",
		module: "./kit-lines.js",
		props: plain(cell)
	}), floatEl);
}
/** The key of the Client a `ruler` is. */
const RULER = "kit-ruler";
/** Cells the engine keeps at the two ends of the prompt's rows, together. */
const PROMPT_INDENT = 4;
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
/**
* The columns the cells beside the prompt (`BesidePrompt`) take, from what a `ruler` in `PromptHint`
* measured; 0 before it has.
*/
const besideColumns = (columns, measured) => columns === void 0 || measured === void 0 ? 0 : Math.max(0, columns - 4 - measured);
/** The control a kit `Client` says was clicked, from a `ui.message`'s `data`; none for anything else. */
function clientHit(data) {
	if (typeof data !== "object" || data === null) return void 0;
	const hit = data.hit;
	return typeof hit === "string" ? hit : void 0;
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

// src/claude.tsx
const PANE = "open";
const menu = atom({
	plugin: "open",
	key: "menu"
}, null);
/** Whether the rest of a long list is shown: a graphical surface lists the first few. */
const showAll = atom({
	plugin: "open",
	key: "showAll"
}, false);
/** The row the keyboard is on in a terminal, which draws its own focus. */
const focus = atom({
	plugin: "open",
	key: "focus"
}, null);
/** The terminal list's first line. */
const top = atom({
	plugin: "open",
	key: "top"
}, 0);
/** Whether the pane has the keyboard, as far as the mod knows. */
const held = atom({
	plugin: "open",
	key: "held"
}, false);
/** What the terminal drew last: the room the keys move the window in, and the rows that are controls. */
let drawn = {
	width: 60,
	height: 10
};
let hits = /* @__PURE__ */ new Set();
/** The elements the pane's ring was drawn with last, for its keys. */
let paneEls;
let paneSurface;
/** When the rows last came or changed, in the engine's time; a press just after is not taken. */
let changedAt = Number.NEGATIVE_INFINITY;
/** A press is being carried out: another is dropped. */
let isBusy = false;
/**
* The room the engine last gave a `BesidePrompt` cell: the popover's own size. None until the
* terminal has raised the site, which it does only in its fullscreen layout.
*/
let floatRoom;
/** The columns the prompt's hint was last given, as the ruler under it measured them. */
let hintColumns;
/** Whether that cell was drawn on a fullscreen terminal: a footer press floats only there. */
let isCellFullscreen = false;
/**
* The menu floating above the prompt, and the frames that have drawn it. A float no frame has
* drawn by `FLOAT_WAIT_MS` is not a click swallowed: the pane takes the menu instead.
*/
let floating;
/** The wait on a float's first frame, while it is still owed. */
let floatTimer;
/** The line of the list the popover shows first: a click on its last row moves it. */
let floatTop = 0;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
/**
* What the shared gathering (`lib/gather.ts`) asks of the mod: the shared engine host runs the
* commands and reads `open.json`, and a problem in it is a toast, each one in the debug log.
*/
function openHost($) {
	return {
		...engineHost($),
		report(problems) {
			const text = problemsText(problems);
			if (text) $.ui.toast(text, {
				place: "bar",
				key: "open-config",
				priority: "medium"
			});
			for (const problem of problems) $.ui.log(`open: ${problem}`, { to: "debug" });
		}
	};
}
/** What a press asks besides: the clipboard of the surface pressed on, a detached start, a toast. */
function pressHost($, surface) {
	return {
		...openHost($),
		copy: (text) => $.ui.copy({
			text,
			surface
		}),
		async start(argv, cwd) {
			return (await engineHost($).run([...DETACH, ...argv], {
				timeoutMs: GIT_TIMEOUT_MS,
				...cwd ? { cwd } : {}
			}))?.exitCode === 0;
		},
		say: (text, tone) => $.ui.toast(text, {
			place: "bar",
			key: "open",
			priority: tone === "warning" ? "medium" : "low"
		})
	};
}
/**
* How long a popover that was asked for has before the pane takes the menu instead. The engine
* draws the cell on a frame of its own, and the room it has there is what decides.
*/
const FLOAT_WAIT_MS = 500;
/** The pane's keyboard, as the kit's helpers ask for it: whether it holds the keys is `held`. */
function paneKeys($) {
	return {
		id: PANE,
		isHeld: () => read($, held),
		hold: (isHeld) => update($, held, () => isHeld)
	};
}
/**
* The event as a person's: the kit's focus and scroll steps single that origin out, and this
* mod's hooks have always taken the others the same way.
*/
const asPerson = (e) => ({
	...e,
	origin: { kind: "person" }
});
const isOpen = async ($) => (await $.ui.panes()).some((p) => p.id === PANE);
async function reset($) {
	floatTimer?.cancel();
	floatTimer = void 0;
	floating = void 0;
	floatTop = 0;
	await update($, menu, () => null);
	await update($, showAll, () => false);
	await update($, focus, () => null);
	await update($, top, () => 0);
	await update($, held, () => false);
	changedAt = Number.NEGATIVE_INFINITY;
}
async function close($) {
	await reset($);
	await $.ui.close({ id: PANE });
}
/**
* Takes the popover away, leaving the pane alone: the menu is forgotten and the cell redrawn
* empty, while the prompt keeps its draft and its keys.
*/
async function dismissFloat($) {
	if (!floating) return;
	await reset($);
	await $.ui.invalidate("ui.render");
}
/** Takes the menu away, from whichever room it is in. */
async function dismiss($) {
	if (floating) return dismissFloat($);
	await close($);
}
/** Puts the keyboard on a row and keeps it in the window. */
async function focusRow($, id) {
	const m = await read($, menu);
	if (!m?.rows) return;
	await update($, focus, () => id);
	const look = {
		focus: id,
		held: true,
		top: await read($, top),
		isCards: true
	};
	const next = followTop(m.rows, look, drawn.width, drawn.height);
	await update($, top, () => next);
}
async function moveFocus($, by) {
	const m = await read($, menu);
	const rows = m?.rows ?? [];
	const current = focusOf(m, await read($, focus));
	const at = rows.findIndex((r) => r.id === current);
	const to = rows[clamp(at + by, 0, rows.length - 1)];
	if (to) await focusRow($, to.id);
}
/**
* Opens a menu, or closes it when it is already up. The pane opens before git
* answers: one opened after the command hook returned counts as unasked and
* stays hidden on narrower terminals.
*
* `isFloat` is the checkout's own click on a terminal that floats a cell beside the prompt: the
* same menu, drawn above the prompt from an empty cell, with no pane to open. The pane and the
* popover are one menu in two rooms, so neither can be up beside the other.
*/
async function show($, kind, { isFloat = false } = {}) {
	const current = await read($, menu);
	if (isFloat ? floating?.kind === kind : current?.kind === kind && await isOpen($)) return isFloat ? dismissFloat($) : close($);
	if (isFloat) {
		if (await isOpen($)) await $.ui.close({ id: PANE });
	} else if (floating) await dismissFloat($);
	const cwd = await $.session.cwd();
	const title = TITLES[kind];
	await update($, menu, () => ({
		kind,
		title,
		rows: null
	}));
	await update($, showAll, () => false);
	await update($, focus, () => null);
	await update($, top, () => 0);
	await update($, held, () => !isFloat);
	if (isFloat) {
		floating = {
			kind,
			drawn: 0
		};
		floatTop = 0;
		await $.ui.invalidate("ui.render");
		watchFloat($, kind);
	} else {
		const opened = await $.ui.open(paneOptions({
			id: PANE,
			title,
			focus: true,
			closeOnEscape: true,
			rows: 10
		}));
		if (opened.isPlaced) await paneOpened($, paneKeys($));
		else $.ui.toast(`The ${title} menu can't show yet: ${opened.reason}`, {
			place: "bar",
			key: "open",
			priority: "medium"
		});
	}
	const built = await buildMenu(openHost($), kind, cwd);
	await update($, menu, (m) => m?.kind === kind && m.rows === null ? built : m);
	changedAt = await $.clock.now();
	if (isFloat) {
		await $.ui.invalidate("ui.render");
		return;
	}
	const shown = await read($, menu);
	const first = focusOf(shown, null);
	if (shown?.kind === kind && shown.rows !== null && first) await focusRow($, first);
}
/**
* A popover lives in a frame the engine draws after the click, and the room it has there is what
* decides whether it can hold one. A float that frame has not drawn — the site is absent, or too
* small — is not a click swallowed: the pane opens on the same menu.
*/
function watchFloat($, kind) {
	floatTimer?.cancel();
	floatTimer = $.clock.after(FLOAT_WAIT_MS, () => {
		if (floating?.kind !== kind || floating.drawn > 0) return;
		(async () => {
			floating = void 0;
			await show($, kind);
		})();
	});
}
/**
* Carries a row's press out; the menu closes unless the row could not run. Not before the rows
* have stood still for a moment, and not while another press is under way.
*/
async function press($, row, surface, { isPointer = false } = {}) {
	if (isBusy) return;
	isBusy = true;
	try {
		if (!isPointer && await $.clock.now() - changedAt < 600) return;
		if (await pressRow(pressHost($, surface), row) === "close") await dismiss($);
	} finally {
		isBusy = false;
	}
}
const register = (on) => {
	on("session.start", async ($, e, next) => {
		for (const { name, description } of COMMANDS) await $.command.register({
			name,
			description,
			immediate: true
		}).catch((error) => $.ui.log(`open: /${name} not registered: ${String(error)}`, { to: "debug" }));
		return next(e);
	});
	on("command.run", { command: "git" }, async ($, e) => {
		await show($, "git", { isFloat: asksForFloat(e, floatRoom) });
		return { text: "Opened the git menu." };
	});
	for (const [chord, kind] of [["open", "folder"], ["git", "git"]]) on("ui.key", { key: chordKey(chord) }, async ($) => {
		await show($, kind);
		return {};
	}).catch((_$, e, next) => next(e));
	on("command.run", { command: "open" }, async ($, e) => {
		await show($, "folder", { isFloat: asksForFloat(e, floatRoom) });
		return { text: "Opened the folder menu." };
	});
	on("ui.press", { plugin: FOOTER }, async ($, e, next) => {
		const kind = FOOTER_MENUS[e.element];
		if (!kind) return next(e);
		await show($, kind, { isFloat: e.surface === "terminal" && pressFloats(isCellFullscreen, floatRoom) });
		return { element: e.element };
	});
	on("ui.render", {
		component: "PromptHint",
		surface: "terminal"
	}, async ($, e, next) => {
		const theirs = await next(e);
		if (e.viewport?.isFullscreen !== true) return theirs;
		const els = $.ui.resolve(e);
		return stack(els, theirs, ruler(els, hintColumns));
	});
	on("ui.render", { component: "BesidePrompt" }, async ($, e, next) => {
		if (e.surface !== "terminal") return next(e);
		floatRoom = floatRoomOf(e.props, besideColumns(e.viewport?.columns, hintColumns));
		isCellFullscreen = e.viewport?.isFullscreen === true;
		if (!floating) return next(e);
		const m = await read($, menu);
		const lines = m ? drawPopover(m, floatRoom, floatTop) : void 0;
		if (!lines || !floating) return next(e);
		floating.drawn++;
		floatTimer?.cancel();
		floatTimer = void 0;
		return besideCell($.ui.resolve({
			surface: "terminal",
			component: "BesidePrompt"
		}), {
			cell: [],
			float: lines
		});
	});
	on("ui.message", async ($, e, next) => {
		const columns = measuredWidthOf(e);
		if (columns !== void 0) {
			if (columns !== hintColumns) {
				hintColumns = columns;
				await $.ui.invalidate("ui.render");
			}
			return next(e);
		}
		const hit = clientHit(e.data);
		if (hit === void 0 || !floating) return next(e);
		if (closeOf(hit) === "close") {
			await dismissFloat($);
			return next(e);
		}
		if (hit === "page") {
			const m = await read($, menu);
			if (m && floatRoom) floatTop = nextStart(m, floatRoom, floatTop);
			await $.ui.invalidate("ui.render");
			return next(e);
		}
		const row = (await read($, menu))?.rows?.find((r) => hitOf(r) === hit);
		if (row) await press($, row, e.surface, { isPointer: true });
		return next(e);
	});
	on("turn.start", async ($, e, next) => {
		if (floating) await dismissFloat($);
		return next(e);
	});
	on("ui.close", { id: PANE }, async ($, e, next) => {
		await reset($);
		return next(e);
	});
	on("session.end", async ($, e, next) => {
		if (floating) await dismissFloat($);
		return next(e);
	});
	on("ui.focus", { requestId: PANE }, async ($, e, next) => {
		if (paneSurface !== "terminal") return next(e);
		await paneFocus(paneKeys($), asPerson(e), (by) => moveFocus($, by), (hit) => hits.has(hit) && focusRow($, hit));
		return {};
	}).catch((_$, e, next) => next(e));
	on("ui.key", {
		component: "Pane",
		requestId: PANE
	}, async ($, e, next) => {
		const passed = paneKey(paneKeys($), e, paneEls, (by) => moveFocus($, by));
		return passed ? next(passed) : {};
	}).catch((_$, e, next) => next(e));
	on("ui.scroll", { requestId: PANE }, async ($, e, next) => {
		if (paneSurface !== "terminal") return next(e);
		const rows = (await read($, menu))?.rows;
		if (rows) {
			const by = paneScrollBy(asPerson(e), 3) ?? 0;
			const max = maxTop(rows, await read($, held), drawn.width, drawn.height);
			await update($, top, (t) => clamp(t + by, 0, max));
		}
		return {};
	}).catch((_$, e, next) => next(e));
	on("prompt.edit", async ($, e, next) => {
		await holdKeys(paneKeys($), false);
		return next(e);
	});
	on("prompt.change", async ($, e, next) => {
		if (e.origin.kind !== "plugin") await holdKeys(paneKeys($), false);
		return next(e);
	});
	on("ui.render", {
		component: "Pane",
		requestId: PANE
	}, async ($, e) => {
		paneSurface = e.surface;
		const els = $.ui.resolve(e);
		const m = await read($, menu);
		const isAll = await read($, showAll);
		/** A press on a control of the screen: a row, `more`, or the frame's Close. */
		const pressHit = async (hit) => {
			if (closeOf(hit) === "close") return close($);
			if (hit === "more") return update($, showAll, () => true);
			const row = (await read($, menu))?.rows?.find((r) => hitOf(r) === hit);
			if (row) await press($, row, e.surface);
		};
		return forSurface(e, {
			tui: async () => {
				const pad = e.props.placement === "inline" ? 0 : 1;
				const width = Math.max(20, e.props.bodyColumns - pad);
				drawn = {
					width,
					height: Math.max(2 + 1, e.props.scroll.bodyRows)
				};
				hits = new Set(m?.rows?.filter((r) => r.action).map(hitOf));
				const isHeld = await read($, held);
				const look = {
					focus: focusOf(m, await read($, focus)),
					held: isHeld,
					top: await read($, top),
					isCards: true
				};
				const screen = drawMenu(m, look, width, drawn.height);
				const rows = m?.rows ?? [];
				paneEls = els;
				return stack(els, ring(els, async () => {
					const now = await read($, menu);
					const at = focusOf(now, await read($, focus));
					const row = now?.rows?.find((r) => r.id === at);
					if (row) await press($, row, e.surface);
				}, rows.slice(0, 9).map((row, i) => ({
					key: String(i + 1),
					press: () => press($, row, e.surface)
				}))), screen.head ? paintLines(els, [screen.head], {
					press: pressHit,
					width,
					indent: pad
				}) : null, paintLines(els, screen.body, {
					press: pressHit,
					width: width - INSET,
					indent: pad + INSET
				}), isHeld && screen.hint.length === 0 ? null : keysHint(els, isHeld, false, pad + INSET) ?? paintLines(els, screen.hint, {
					width: width - INSET,
					indent: pad + INSET
				}));
			},
			gui: async () => guiMenu(guiOf(els, e, pressHit), m, isAll)
		});
	});
};

export { register };