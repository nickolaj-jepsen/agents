import { existsSync, readFileSync } from "node:fs";
import { createLocalBashOperations } from "@earendil-works/pi-coding-agent";
import { execFile, spawn } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import "@earendil-works/pi-tui";

// ../../packages/runtime/actions/src/invoke.ts
/**
* The click waiting for its command: one at a time, since pi runs one command at a time.
*
* It is kept on the process and not in this module, because every plugin bundles its own copy of
* this file: the frame that was clicked and the plugin that owns the action are two bundles, so a
* module-level value would be written in one and looked for in the other. Plain data only, and the
* one key a symbol gives, so two copies cannot disagree about it.
*/
const CLICK = Symbol.for("agents.actions.click");
const waitingFor = globalThis;
/**
* Runs `/<action>` the way its own command does, and returns whether a plugin was there to run it:
* false when none registered it, so the caller can say which part of its frame has nothing behind
* it.
*
* `options.click` says where the control that invoked it was clicked, for an owner that draws its
* menu under that control. Nothing is carried for an action that no plugin owns.
*/
const invokeAction = (host, action, options) => {
	const owned = host.getCommands().some((c) => c.name === action && c.source === "extension");
	waitingFor[CLICK] = owned && options?.click ? {
		action,
		anchor: options.click,
		at: Date.now()
	} : void 0;
	if (!owned) return false;
	host.sendUserMessage(`/${action}`, { expandPromptTemplates: true });
	return true;
};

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
* The editor holding the keyboard, whichever drew it, or undefined when something else has it —
* a picker, a sheet, a dialog: the row's controls stay out of those.
*/
const promptEditor = (state) => {
	const focus = state.tui?.getFocusedComponent?.();
	return focus && typeof focus.actionHandlers?.get === "function" ? focus : void 0;
};
/**
* Runs one of pi's own keybinding actions, or says what to press when the prompt has no handler
* for it: `hint` is pi's default key, or the sentence to print for an action pi binds no key to.
*/
const keyAction = (state, id, hint) => appActionFor((key) => promptEditor(state)?.actionHandlers?.get(key), "footer")(id, hint);
/**
* Invokes the checkout action another plugin owns, through pi's own command path, saying where the
* control was clicked: the owner draws its menu above that control, the folder's above the path and
* the branch's above the branch itself.
*
* A click reaches the owner even while its own menu holds the keyboard, which is how a second click
* on the same control closes that menu and a click on the other control swaps one menu for the
* other. A control pressed while a picker or a dialog holds the keys stands out of it: the
* dispatched command would stack a second overlay on one.
*/
const checkout = (pi, state, action) => (ctx, clicked) => {
	if (state.tui?.getFocusedComponent?.() && !promptEditor(state) && !clicked) return;
	if (!invokeAction(pi, action, clicked ? { click: clicked } : void 0)) ctx.ui.notify(`footer: no /${action} plugin is installed`, "warning");
};
const createActions = (pi, state) => ({
	/** Where the session is: the folder in an editor, a terminal or the file manager, and its path. */
	folder: checkout(pi, state, "open"),
	/** The branch, its repository and its pull request: the git menu, above the branch's own cell. */
	git: checkout(pi, state, "git"),
	model: ((ctx) => {
		const focus = state.tui?.getFocusedComponent?.();
		if (focus && !promptEditor(state)) {
			focus.handleInput?.("\x1B");
			return;
		}
		return keyAction(state, "app.model.select", "press ctrl+l")(ctx);
	}),
	effort: keyAction(state, "app.thinking.cycle", "press shift+tab")
});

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
/** The row as anyone gets it: pi's theme, and no assumption about anyone's account. */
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
/** What the row makes of a parsed configuration file, and what it had to refuse. */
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
/** The variable a host names the configuration file with. */
const CONFIG_ENV = "PI_FOOTER_CONFIG";
/**
* The name the same file had while the row was the frame's footer: read when `CONFIG_ENV` is unset, so
* a machine that names it keeps the row it had.
*/
const LEGACY_CONFIG_ENV = "PI_CHROME_CONFIG";
/**
* The file a host's environment names, and the variable that named it: the row's own first, and the
* one it was configured with before the row moved out of the frame second.
*/
const configFile = (env) => {
	for (const variable of [CONFIG_ENV, LEGACY_CONFIG_ENV]) {
		const file = env[variable];
		if (file) return {
			variable,
			file
		};
	}
};
/** The role a word is painted in; the effort chip's `thinking` is painted by pi's own level colour. */
const roleFor = (config, word) => config.roles[word];
/** A model's short name for a narrow row: the configured one, or the catalogue's own collapsed. */
const nameFor = (config, model, fallback) => config.names[model.id] ?? fallback;

// src/pi/config.ts
/**
* The configuration the host supplies, if it supplies one: `$PI_FOOTER_CONFIG` names a JSON file
* with the person's roles, watched providers, router models and short model names. The palette
* itself stays pi's own theme, and no preferred model is chosen here — which model answers is pi's
* setting. Reading it at the boundary is what keeps a typo a notification rather than a broken
* row: what does not parse falls back to the neutral value.
*
* The line was `plugins/prompt-frame`'s footer, then named `chrome`, before it moved here, so `$PI_CHROME_CONFIG` is still read
* when `$PI_FOOTER_CONFIG` is not set: a machine that names the old variable keeps the row it had.
* A session that sets neither gets the neutral row, so the plugin is installable with no
* configuration at all.
*/
/** The host's configuration, or the neutral one: a file that cannot be read is a problem, not a throw. */
const loadConfig = (env = process.env) => {
	const named = configFile(env);
	if (!named) return {
		config: NEUTRAL,
		problems: []
	};
	const { variable, file } = named;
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
			source: file,
			variable
		};
	}
	return {
		...readConfig(text),
		source: file,
		variable
	};
};
/** Says what of the host's configuration the row refused, and what it used instead. */
const reportConfig = (ctx, loaded) => {
	for (const { where, problem } of loaded.problems) ctx.ui.notify(`footer: ${loaded.source ?? loaded.variable ?? "PI_FOOTER_CONFIG"}${where ? ` ${where}:` : ""} ${problem}`, "warning");
};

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

// ../../packages/runtime/launch/src/apps.ts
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
/**
* The argv that opens `target` with the platform's opener, detached: `xdg-open`, `open` on
* `darwin`/`mac`, or `rundll32.exe` on `win32`/`windows`. The target is one positional argument
* after the opener, never part of the `sh -c` text, so a space, a quote or a `$( )` in it is only
* a character. `undefined` for a target that starts with `-`, which an opener would read as an
* option.
*/
const opener = (target, platform = globalThis.process?.platform ?? "") => {
	if (target.startsWith("-")) return void 0;
	if (platform === "win32" || platform === "windows") return [
		"rundll32.exe",
		"url.dll,FileProtocolHandler",
		target
	];
	const cmd = platform === "darwin" || platform === "mac" ? "open" : "xdg-open";
	return [
		...DETACH,
		cmd,
		target
	];
};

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
		platform: async () => process.platform === "darwin" ? "mac" : process.platform === "win32" ? "windows" : "linux"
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
/**
* The shared checks watch for both Claude and pi: one held `gh pr checks --watch` child, started,
* restarted and ended as `stepWatch` says, and its output counted with `parseChecks`. Each host
* injects its own child starter (`$.process.open` in Claude, `spawn` in pi) and timer, never a
* shell string.
*
* Without `gh`, without a pull request, or when `gh` fails, no check is printed and none is drawn;
* a child that fails is not started again until the branch, a push or a `gh pr` command gives a
* reason to, but for the few tries a push or a command is given while GitHub attaches the new
* commit's checks (`stepWatch`'s own rules), so a failing `gh` is not a loop.
*/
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
/**
* The argv that opens what the checks' mark points at — the first failing check, else the pull
* request's checks page — through the one detached opener, or `undefined` when `checksAddress`
* refuses it. The address is one argument; nothing is a shell string.
*/
const checksOpener = (checks, pr, platform) => {
	const url = checksAddress(checks, pr);
	return url ? opener(url, platform) : void 0;
};

// src/pi/git.ts
/**
* Git branch, status and pull request for the footer, refreshed off the render path:
* `git status` runs (`gatherGit`) asynchronously, so rendering never waits on a subprocess, and it
* is asked again on a timer as well as after pi's own events because other sessions share the
* checkout. The branch's pull request is a linked glyph, looked up with `gh` only when something
* could have changed it: the session starting, the branch moving, a first push, or a command that
* pushes or edits a pull request.
*/
/** The span of the branch block that is the checks' mark, as the row's click finds it. */
const HIT_CHECKS = "checks";
const POLL_MS = 2e3;
/** The files git leaves under `.git`, as this process can reach them. */
const gitFiles = {
	exists: async (path) => existsSync(path),
	read: async (path) => {
		try {
			return readFileSync(path, "utf8");
		} catch {
			return "";
		}
	}
};
/** The shared host: its `run` answers the shared gatherer, its `platform` picks the opener. */
const host = nodeHost();
const defaultSpawnWatch = (argv, cwd) => spawn(argv[0], argv.slice(1), {
	cwd,
	stdio: [
		"ignore",
		"pipe",
		"pipe"
	]
});
const defaultOpenDetached = (argv) => {
	try {
		const opening = spawn(argv[0], argv.slice(1), { stdio: "ignore" });
		opening.on("error", () => {});
		opening.unref();
	} catch {}
};
/** Git branch, status and pull request for the footer, refreshed off the render path. */
const createGit = (footer, overrides = {}) => {
	const deps = {
		run: host.run,
		platform: host.platform,
		gitFiles,
		gatherGit,
		lookupPr,
		spawnWatch: defaultSpawnWatch,
		openDetached: defaultOpenDetached,
		pollMs: POLL_MS,
		...overrides
	};
	let gitState;
	let gitBusy = false;
	let gitQueued = false;
	let gitTimer;
	let pollTimer;
	let polling = false;
	let activeCwd = "";
	let gitDir;
	let currentPr = null;
	let prMemory;
	let prQueue = Promise.resolve();
	let prDirty = false;
	let commandRan = false;
	const watch = createChecksWatch({
		changed: () => footer.tui?.requestRender(),
		start: deps.spawnWatch,
		...deps.later ? { later: deps.later } : {}
	});
	let closed = true;
	const setPr = (pr) => {
		if (currentPr?.url === pr?.url && currentPr?.state === pr?.state) return;
		currentPr = pr;
		footer.tui?.requestRender();
	};
	/**
	* Looks the branch's pull request up when it is due (a new branch, a changed upstream, or `force`
	* for a command); a lookup that got no answer keeps the branch's last one.
	*/
	const refreshPr = (state, force) => {
		if (closed || !activeCwd) return;
		prQueue = prQueue.then(async () => {
			if (closed || !activeCwd) return;
			const cwd = activeCwd;
			const lookup = await deps.lookupPr(deps.run, cwd, state, prMemory, { force });
			if (closed || activeCwd !== cwd) return;
			if (!lookupIsCurrent(lookup, gitState)) return;
			prMemory = lookup;
			setPr(lookup.pr);
		}).catch(() => {});
	};
	/** Serialized state, so a poll that learned nothing new does not repaint the TUI. */
	const stateKey = (state) => state ? JSON.stringify(state) : "";
	const refreshGit = async () => {
		if (closed || !activeCwd) return;
		if (gitBusy) {
			gitQueued = true;
			return;
		}
		gitBusy = true;
		const cwd = activeCwd;
		try {
			const reading = await deps.gatherGit(deps.run, cwd, {
				files: deps.gitFiles,
				...gitDir ? { gitDir } : {}
			});
			if (closed || activeCwd !== cwd) return;
			gitDir = reading.kind === "repo" ? reading.gitDir : void 0;
			if (reading.kind === "silent") return;
			if (reading.kind === "none") {
				const changed = gitState !== null;
				gitState = null;
				prDirty = false;
				commandRan = false;
				prMemory = void 0;
				watch.feed({
					kind: "git",
					branch: null,
					pushed: null
				}, cwd);
				setPr(null);
				if (changed) footer.tui?.requestRender();
				return;
			}
			const previous = gitState;
			const next = reading.state;
			const changed = stateKey(previous) !== stateKey(next);
			gitState = next;
			watch.feed({
				kind: commandRan ? "command" : "git",
				branch: next.detached ? null : next.branch,
				pushed: pushedCommit(next)
			}, cwd);
			commandRan = false;
			const force = prDirty;
			prDirty = false;
			if (previous?.branch !== next.branch) setPr(null);
			refreshPr(next, force);
			if (changed) footer.tui?.requestRender();
		} finally {
			gitBusy = false;
			if (gitQueued) {
				gitQueued = false;
				if (!closed && activeCwd) scheduleGit(50);
			}
		}
	};
	const scheduleGit = (delay = 400) => {
		if (closed || !activeCwd) return;
		if (gitTimer) clearTimeout(gitTimer);
		gitTimer = setTimeout(() => {
			gitTimer = void 0;
			refreshGit().catch(() => {});
		}, delay);
		gitTimer.unref?.();
	};
	const armPoll = () => {
		if (closed || !polling || pollTimer) return;
		pollTimer = setTimeout(() => {
			pollTimer = void 0;
			refreshGit().catch(() => {}).finally(armPoll);
		}, deps.pollMs);
		pollTimer.unref?.();
	};
	return {
		view: (mode) => {
			const hit = watch.checks && checksAddress(watch.checks, currentPr) ? HIT_CHECKS : void 0;
			return branchPart(gitState, currentPr, mode, basename(activeCwd), watch.checks, hit);
		},
		/**
		* Opens what the mark points at with the platform's opener, detached, the address one argument
		* of an argv: only an address `checksAddress` passes is handed over.
		*/
		openChecks: async () => {
			const platform = await deps.platform();
			const argv = checksOpener(watch.checks, currentPr, platform ?? "linux");
			if (!argv) return;
			deps.openDetached(argv);
		},
		schedule: scheduleGit,
		/** Keep asking while the footer is on screen; stops on `dispose`. */
		startPolling: () => {
			if (!activeCwd) return;
			closed = false;
			polling = true;
			armPoll();
		},
		/** Looks the pull request up again with the next status, which sees the command's effect. */
		markPrDirty: () => {
			prDirty = true;
			commandRan = true;
		},
		/** Points this at the session's cwd, which never changes, and asks git once. */
		start: (cwd) => {
			closed = false;
			activeCwd = cwd;
			gitDir = void 0;
			scheduleGit(0);
		},
		dispose: () => {
			closed = true;
			polling = false;
			gitQueued = false;
			if (gitTimer) clearTimeout(gitTimer);
			gitTimer = void 0;
			if (pollTimer) clearTimeout(pollTimer);
			pollTimer = void 0;
			watch.dispose();
		}
	};
};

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
/** The provider squeezed for a narrow line: `OpenCode Go` collapses to its last word. */
const providerShortName = (name) => name.slice(name.lastIndexOf(" ") + 1) || name;
/** The name collapsed for a narrow line; the footer's second tier. */
const modelAlias = (model) => {
	let alias = modelName(model);
	for (const [pattern, replacement] of ALIAS_PATTERNS) alias = alias.replace(pattern, replacement);
	return alias.replace(/\s+/g, " ").trim() || modelName(model);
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

// src/lib/readings.ts
/**
* The readings the row draws: every one a frame's border did not claim. The window comes with the
* share and gives way by the shared ladder, so a `42% / 200k` here and a `42% / 200k` on a border
* are the same reading, and one the host did not measure is absent at either site.
*/
const unclaimedReadings = (measured, claimed) => ({
	context: claimed.has("context") ? void 0 : contextPart(measured.percent, measured.window),
	cost: measured.cost !== void 0 && !claimed.has("cost") ? {
		id: "cost",
		text: measured.cost
	} : void 0,
	speed: measured.speed !== void 0 && !claimed.has("speed") ? {
		id: "speed",
		text: measured.speed
	} : void 0
});

// src/pi/render.ts
/**
* Pure footer part assembly, hit-region carving and line painting for pi's footer.
*/
/**
* The checks' mark is a control of its own at the end of the branch block: its cells leave the
* block's region and become one that opens the address, so a click on the mark and a click on the
* branch each do what they say.
*/
const withChecksRegion = (regions, spans) => {
	let x = 0;
	let start = -1;
	let end = -1;
	for (const span of spans) {
		const width = cellWidth(span.text);
		if (span.hit === "checks") {
			if (start < 0) start = x;
			end = x + width;
		}
		x += width;
	}
	if (start < 0) return regions;
	const block = regions.find((r) => r.action === "git" && r.x0 <= start && r.x1 > start);
	if (!block) return regions;
	return [...regions.map((r) => r === block ? {
		...r,
		x1: start
	} : r), {
		x0: start,
		x1: Math.min(block.x1, end),
		id: HIT_CHECKS,
		action: HIT_CHECKS
	}].sort((a, b) => a.x0 - b.x0);
};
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
/** The provider a router model reached, when the host named the model as a router. */
const routedName = (ctx, model, config) => {
	if (!config.routed.some((entry) => {
		const name = routedModel(entry);
		return name?.provider === model.provider && name.id === model.id;
	})) return void 0;
	const provider = answeringProvider(ctx);
	if (!provider || provider === model.provider) return void 0;
	return providerName(ctx, provider);
};
/** The parts the footer asks the layout for. */
const buildFooterParts = ({ ctx, thinking, footerData, git, stats, config, readings, home = homedir() }) => {
	const model = ctx.model;
	const providerRaw = model ? providerName(ctx, model.provider) : void 0;
	const providerText = providerRaw === void 0 ? "" : sanitizeLabel(providerRaw);
	const path = splitPath(ctx.cwd, home);
	const s = stats.statsFor(ctx, model);
	const cache = cacheWord({ hitPercent: s.cacheHit });
	const alarms = cache ? [cache] : [];
	const claimed = readings.claimed();
	const measured = readings.measure();
	const { context, cost, speed } = unclaimedReadings(measured, claimed);
	const reached = model ? routedName(ctx, model, config) : void 0;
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
		provider: providerText ? {
			id: "model",
			text: providerText,
			short: providerShortName(providerText),
			role: roleFor(config, "provider"),
			action: "model"
		} : void 0,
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
		...context ? { readings: [context] } : {},
		cost,
		speed,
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
/** Lays out, carves hit regions for, and paints one line of pi's footer. */
const renderFooterLine = (width, theme, source, hovered) => {
	const layout = layoutFooter(width, buildFooterParts(source), hovered);
	const regions = withChecksRegion(layout.regions, layout.spans);
	const levelColour = source.config.roles.effort === "thinking" ? thinkingBorderColour(theme, source.thinking) : void 0;
	const paint = (span) => {
		if (span.hit !== "effort") return paintSpan(theme, span);
		if (hovered === "effort") return paintSpan(theme, {
			...span,
			role: span.role ?? "text",
			bold: true
		});
		return levelColour ? levelColour(span.text) : paintSpan(theme, span);
	};
	return {
		line: layout.spans.map(paint).join(""),
		regions
	};
};

// src/pi/footer.ts
/**
* pi's footer: the line under the editor, with the model answering and where the session is
* working. The parts are the row's (`@agents/status/footer.ts`); this mounts the line, follows the
* pointer, sends a click to the action the part names, and keeps it refreshed off the render path.
*
* The meters live on a frame's editor top border while one draws them, and come here when it does
* not: a dialog over the editor takes the border with it, and the context pressure does not stop
* being true because a picker is open. A session with no frame has no border at all, and the row
* carries every reading.
*/
const createFooter = (pi, state, git, stats, config, controls, readings) => {
	let regions = [];
	const renderLine = (width, theme, footerData) => {
		const ctx = state.ctx;
		if (!ctx) {
			regions = [];
			return "";
		}
		const rendered = renderFooterLine(width, theme, {
			ctx,
			thinking: ctx.thinkingLevel ?? pi.getThinkingLevel(),
			footerData,
			git,
			stats,
			config,
			readings
		}, state.hover);
		regions = rendered.regions;
		return rendered.line;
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
			let columns = 0;
			return {
				render: (width) => {
					columns = width;
					return [renderLine(width, theme, footerData)];
				},
				invalidate: () => {},
				handleMouse: (event) => {
					if (event.type === "move") {
						state.setHover(regionAt(regions, event.x)?.id);
						return;
					}
					const region = event.type === "click" && event.button === "left" && !event.alt && !event.shift && !event.ctrl ? regionAt(regions, event.x) : void 0;
					const action = region ? controls[region.action] : void 0;
					if (!action) return void 0;
					const clicked = {
						column: event.x,
						columns: columns || event.width
					};
					Promise.resolve().then(() => action(ctx, clicked)).catch((error) => ctx.ui.notify(`footer: ${String(error)}`, "error"));
					return { handled: true };
				},
				dispose: () => {
					unsubscribe();
					if (state.tui === tui) state.tui = void 0;
					state.setHover(void 0);
					regions = [];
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
		if (!state.live) return;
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
		if (!state.live) return;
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
		state.setHover(void 0);
		git.dispose();
		regions = [];
	});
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
/** No readings drawn: a frame that drew none, and the row's first frame. */
const NONE = /* @__PURE__ */ new Set();
const createReadings = (state, stats) => {
	let claimed;
	/** Cost and speed as text; `undefined` when there is nothing worth showing. */
	const meterTexts = (ctx, model) => {
		const s = stats.statsFor(ctx, model);
		const paid = (model?.cost?.input ?? 0) > 0 || (model?.cost?.output ?? 0) > 0;
		return {
			cost: s.cost > 0 || paid ? formatCost(s.cost) : void 0,
			speed: !ctx.isIdle() && s.speed !== void 0 && Number.isFinite(s.speed) && s.speed > 0 ? `${Math.round(s.speed)} t/s` : void 0
		};
	};
	/**
	* The readings as this session has them. Nothing the host did not measure is invented: a
	* session before its first reply has no context share, and a model that charges nothing no cost.
	*/
	const measure = () => {
		const ctx = state.ctx;
		const model = ctx?.model;
		const usage = ctx ? stats.contextFor(ctx, model) : void 0;
		const { cost, speed } = ctx ? meterTexts(ctx, model) : {
			cost: void 0,
			speed: void 0
		};
		return {
			percent: usage?.percent ?? void 0,
			window: usage?.contextWindow || model?.contextWindow || 0,
			cost,
			speed
		};
	};
	return {
		measure,
		/** What a frame's border drew since the row last rendered, by the readings' ids. */
		claimed: () => {
			const drawn = claimed ?? NONE;
			claimed = void 0;
			return drawn;
		},
		/** What a frame's border draws, and the way it says what of it landed on the screen. */
		border: () => {
			const { percent, window, cost, speed } = measure();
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
				percent,
				window,
				meters,
				drew: (ids) => {
					claimed = new Set(ids);
				}
			};
		},
		/** A new session measures its own, and no border of the old one still speaks for it. */
		reset: () => {
			claimed = void 0;
		}
	};
};
/**
* Offers the readings to a frame, and again whenever one asks: the two plugins load in an order
* neither controls, and an offer a listener was not yet there for would otherwise leave the border
* empty while the row gave its own readings away.
*/
const publishReadings = (pi, readings) => {
	const offer = { border: readings.border };
	pi.events.on(READINGS_REQUEST, () => pi.events.emit(READINGS_OFFER, offer));
	pi.on("session_start", () => {
		readings.reset();
		pi.events.emit(READINGS_OFFER, offer);
	});
	pi.on("session_shutdown", () => readings.reset());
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
		hover: void 0,
		setHover: (group) => setHover(group)
	};
	const setHover = hoverSetter(state);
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

// src/pi.ts
function footer(pi) {
	const loaded = loadConfig();
	const state = createState();
	pi.on("session_start", (_event, ctx) => {
		state.ctx = ctx;
		state.live = ctx.mode === "tui" && ctx.hasUI;
	});
	let reported = false;
	pi.on("session_start", (_event, ctx) => {
		if (!state.live || reported) return;
		reported = true;
		reportConfig(ctx, loaded);
	});
	const git = createGit(state);
	const stats = createStats();
	const readings = createReadings(state, stats);
	publishReadings(pi, readings);
	const actions = createActions(pi, state);
	/** What a control named on the row does, by the name the layout carries. */
	const controls = {
		model: actions.model,
		effort: actions.effort,
		open: actions.folder,
		git: actions.git,
		checks: () => void git.openChecks()
	};
	createFooter(pi, state, git, stats, loaded.config, controls, readings);
	pi.on("session_shutdown", () => {
		state.live = false;
		state.tui = void 0;
	});
}

export { footer as default };