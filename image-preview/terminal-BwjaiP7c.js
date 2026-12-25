// src/lib/links.ts
const imageExtension = /\.(png|jpe?g|webp|gif)$/i;
const unsafePath = /[\x00-\x1f\x7f\\]/;
/** Accept local Markdown destinations, not network URLs (including file://host). */
function localImagePath(destination) {
	if (/^file:\/\/\//i.test(destination)) destination = destination.slice(7);
	else if (/^[\w+.-]+:|^\/\//.test(destination)) return null;
	try {
		const path = decodeURIComponent(destination);
		return imageExtension.test(path) && !unsafePath.test(path) && !path.startsWith("//") && !/^[\w+.-]+:/.test(path) ? path : null;
	} catch {
		return null;
	}
}
/** Inline Markdown links and image embeds, outside code. Bare paths are not requests to draw. */
function* imageLinks(markdown) {
	let fence = "";
	const visible = [];
	for (const line of markdown.split("\n")) {
		const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
		if (fence) {
			if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2]?.trim()) fence = "";
			continue;
		}
		if (marker) {
			fence = marker[1];
			visible.push("");
		} else visible.push(/^(?: {4}|\t)/.test(line) ? "" : line);
	}
	const tokens = /\\[^\n]|(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|!?\[(?:\\.|[^[\]\\\n])*\]\(\s*(?:<([^<>\n]+)>|((?:\\.|\([^()\n]*\)|[^\s()\\<>])+))(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?\s*\)/g;
	const seen = /* @__PURE__ */ new Set();
	for (const match of visible.join("\n").matchAll(tokens)) {
		const target = match[2] ?? match[3];
		if (!target) continue;
		const path = localImagePath(target.replace(/\\([!-/:-@[-`{-~])/g, "$1"));
		if (path && !seen.has(path)) {
			seen.add(path);
			yield path;
		}
	}
}

// src/lib/images.ts
const MAX_INLINE_BYTES = 2097152;
const MAX_DIMENSION_READ_BYTES = 4194304;
/** The words on the link that opens a file the terminal cannot draw. */
const ORIGINAL_LABEL = "Open original";
/** The media type Read reports for each format, and any other image type the host names. Never an
* inherited key: `constructor` and `toString` are not a format. */
const MIMES = /* @__PURE__ */ new Map([
	["image/png", "png"],
	["image/jpeg", "jpeg"],
	["image/gif", "gif"],
	["image/webp", "webp"]
]);
const IMAGE_MIME = /^image\/[a-z0-9.+-]+$/i;
const mediaFormat = (type) => typeof type === "string" ? MIMES.get(type.toLowerCase()) ?? null : null;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const SIGNATURE = [
	137,
	80,
	78,
	71,
	13,
	10,
	26,
	10
];
/** Decodes only enough of a PNG to validate its signature and read its IHDR dimensions. */
const header = (base64) => {
	const bytes = [];
	let buffer = 0;
	let bits = 0;
	for (const char of base64.slice(0, 44)) {
		const value = ALPHABET.indexOf(char);
		if (value < 0) continue;
		buffer = buffer << 6 | value;
		bits += 6;
		if (bits >= 8) {
			bits -= 8;
			bytes.push(buffer >> bits & 255);
		}
	}
	return new Uint8Array(bytes);
};
const hasSignature = (bytes) => SIGNATURE.every((value, index) => bytes[index] === value);
const size = (width, height) => typeof width === "number" && typeof height === "number" && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? {
	width,
	height
} : null;
/** Returns the dimensions in a PNG header, or null for another format or a malformed header. */
const pngSize = (base64) => {
	const bytes = header(base64);
	if (bytes.length < 24 || !hasSignature(bytes)) return null;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint32(8) !== 13) return null;
	if (String.fromCharCode(...bytes.slice(12, 16)) !== "IHDR") return null;
	return size(view.getUint32(16), view.getUint32(20));
};
/** The decoded byte count of standard padded or unpadded base64, without allocating its bytes. */
const base64ByteLength = (base64) => {
	const clean = base64.replace(/\s/g, "");
	const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
	return Math.max(0, Math.floor(clean.length * 3 / 4) - padding);
};
const imageAlt = (path) => {
	const name = path?.split("/").pop();
	return `[image] ${name && !HIDDEN_CHARS.test(name) ? name : "image"}`;
};
const isJpeg = (base64) => {
	const bytes = header(base64);
	return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
};
const readJpeg = (output) => {
	const read = output;
	const file = read?.file;
	return read?.type === "image" && file?.type === "image/jpeg" && typeof file.base64 === "string" && isJpeg(file.base64) ? file.base64 : null;
};
/**
* Extracts a drawable PNG from a Read result. Large results use their absolute source path when
* one is available, since Image's inline source is capped at 2 MiB.
*/
const readPreview = (output, path, key) => {
	const read = output;
	const file = read?.file;
	if (read?.type !== "image" || file?.type !== "image/png" || typeof file.base64 !== "string") return null;
	const bytes = header(file.base64);
	if (!hasSignature(bytes)) return null;
	const dimensions = file.dimensions;
	const dimensionsSize = size(dimensions?.originalWidth, dimensions?.originalHeight) ?? size(dimensions?.displayWidth, dimensions?.displayHeight);
	const imageSize = pngSize(file.base64) ?? dimensionsSize;
	if (!imageSize) return null;
	const local = path !== void 0 && safeLocalPath(path) ? path : null;
	const source = base64ByteLength(file.base64) <= 2097152 ? { png: file.base64 } : local && typeof file.originalSize === "number" ? {
		file: local,
		format: "png",
		generation: file.originalSize
	} : null;
	if (!source) return null;
	return {
		key: key ?? path ?? file.base64.slice(0, 44),
		source,
		size: imageSize,
		alt: imageAlt(path ?? "image.png"),
		...local ? { path: local } : {}
	};
};
/**
* A Preview of a local file alone, for one the terminal cannot draw: its name, and a link to open
* the original. Only a safe local path: anything else is left to the host.
*/
const originalPreview = (path, key) => safeLocalPath(path) ? {
	key: key ?? path,
	size: null,
	alt: imageAlt(path),
	path,
	linkLabel: ORIGINAL_LABEL
} : null;
/**
* A Read the terminal cannot draw, as the name of its file and a link to open the original. Only a
* Read the host called an image, of a safe local path: anything else is left to the host.
*/
const readOriginal = (output, path, key) => {
	const read = output;
	const type = read?.file?.type;
	if (read?.type !== "image" || typeof type !== "string" || !IMAGE_MIME.test(type)) return null;
	return path === void 0 ? null : originalPreview(path, key);
};
const EXTENSIONS = /* @__PURE__ */ new Map([
	["png", "png"],
	["jpg", "jpeg"],
	["jpeg", "jpeg"],
	["gif", "gif"],
	["webp", "webp"]
]);
/** The image format a path names, drawn or opened, or null for a file we do not know. */
const imageFormat = (path) => EXTENSIONS.get(/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "") ?? null;
/** Join without resolving symlinks or turning a network path into a local path. */
const localAbsolute = (cwd, path) => (path.startsWith("/") ? path : `${cwd.replace(/\/+$/, "")}/${path}`).replace(/(?:\/\.)+(?=\/)/g, "");
/** Controls (C0, DEL, C1), line and paragraph separators and bidi controls: never drawn or opened. */
const HIDDEN_CHARS = /[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const UNSAFE_CHARS = /[\x00-\x1f\x7f\\]/;
const UNSAFE_ROOT = /^\/(?:\.?\/)*(?:dev|proc|sys)(?:\/|$)/;
/**
* An absolute local path a link may point at: no network host, device, kernel file, escape or
* control character.
*/
const safeLocalPath = (path) => path.startsWith("/") && !path.startsWith("//") && !UNSAFE_CHARS.test(path) && !HIDDEN_CHARS.test(path) && !UNSAFE_ROOT.test(path) && !path.split("/").includes("..");
/** Select previews only; Claude still draws every attachment and the caption. */
const attachmentImages = (output) => {
	const send = output;
	if (send?.display === "attach" || !Array.isArray(send?.attachments)) return [];
	return send.attachments.flatMap((file) => {
		if (!file || file.isImage !== true || typeof file.path !== "string" || !safeLocalPath(file.path) || file.pathValidated === false || file.upload_error || file.partial_error) return [];
		const format = mediaFormat(file.media_type) ?? (file.media_type == null ? imageFormat(file.path) : null);
		if (!format) return [];
		let generation;
		if (typeof file.file_uuid === "string" && file.file_uuid) {
			let hash = 0x811c9dc5;
			for (const char of file.file_uuid) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
			generation = hash >>> 0;
		}
		return [{
			path: file.path,
			format,
			generation,
			size: size(file.scaled?.original_width, file.scaled?.original_height)
		}];
	});
};
/** The distinct safe local image files a reply links, absolute, in order, at most `max`. */
function replyLinks(markdown, cwd, max) {
	const paths = /* @__PURE__ */ new Set();
	for (const link of imageLinks(markdown)) {
		if (paths.size >= max) break;
		const path = localAbsolute(cwd, link);
		if (safeLocalPath(path)) paths.add(path);
	}
	return [...paths];
}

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

// src/claude/open.ts
/**
* What the opener is given for a path, so it cannot be read as an option: an absolute path
* already starts with `/`; a relative one is set under `./`, so a leading dash stays a name.
*/
const openTarget = (path) => path.startsWith("/") ? path : `./${path}`;
/**
* Opens a picture's original with the platform's opener, detached, so a viewer the opener waits
* on is not cut off and no second program runs after it. The path is one element of an argv,
* never part of a shell line. It never throws.
*/
async function openOriginal($, path) {
	try {
		const stat = await $.fs.stat(path, { resolve: true });
		const file = stat.realPath;
		if (stat.kind !== "file" || !file || !safeLocalPath(file) || !imageFormat(file)) {
			$.ui.log("image-preview: not opened, the path is no longer a picture file", { to: "debug" });
			return;
		}
		const argv = opener(openTarget(file), await engineHost($).platform() ?? "linux");
		if (!argv) return;
		await $.process.run(argv, { timeoutMs: 5e3 });
	} catch (error) {
		$.ui.log(`image-preview: the opener did not start: ${String(error)}`, { to: "debug" });
	}
}
/** The `hit` of the picture at `index`. */
const hitOf = (index) => `open:${index}`;
/** The images with each drawn picture that has an original made a control. */
function pressable(images) {
	return images.map((image, i) => image.source && image.path ? {
		...image,
		press: hitOf(i)
	} : image);
}
/** What a press on one of `images`' pictures does: opens that picture's original. */
function opening($, images) {
	return (hit) => {
		const image = images[Number(/^open:(\d+)$/.exec(hit)?.[1] ?? NaN)];
		const path = image?.original ?? image?.path;
		if (path) openOriginal($, path);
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
/** Parts of one site under each other: painted lines, the ring, the hint for the keyboard. */
function stack(k, ...parts) {
	const { Box } = k;
	return /* @__PURE__ */ h(Box, { flexDirection: "column" }, parts.filter(Boolean));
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

export { pngSize as A, ORIGINAL_LABEL as C, imageFormat as D, imageAlt as E, safeLocalPath as F, readOriginal as M, readPreview as N, isJpeg as O, replyLinks as P, MAX_INLINE_BYTES as S, base64ByteLength as T, openTarget as _, stack as a, DETACH as b, blank as c, controlStyle as d, line as f, tokens as g, truncateSpans as h, scrollPane as i, readJpeg as j, localAbsolute as k, cellWidth as l, spansWidth as m, notice as n, can as o, span as p, paintLines as r, ctxOf as s, emptyState as t, clamp as u, opening as v, attachmentImages as w, MAX_DIMENSION_READ_BYTES as x, pressable as y };