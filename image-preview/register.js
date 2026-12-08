import { A as readJpeg, C as attachmentImages, D as isJpeg, E as imageFormat, M as readPreview, N as safeLocalPath, O as localAbsolute, S as ORIGINAL_LABEL, T as imageAlt, _ as opening, a as stack, b as MAX_DIMENSION_READ_BYTES, c as blank, d as line, f as span, h as tokens, i as scrollPane, j as readOriginal, k as pngSize, l as cellWidth, m as truncateSpans, n as notice, o as can, p as spansWidth, r as paintLines, s as ctxOf, t as emptyState, u as clamp, v as pressable, w as base64ByteLength, x as MAX_INLINE_BYTES } from "./terminal-DkUiKtm5.js";

// src/claude/local.ts
function remember(map, key, value, cap) {
	map.delete(key);
	map.set(key, value);
	if (map.size > cap) {
		const oldest = map.keys().next().value;
		if (oldest !== void 0) map.delete(oldest);
	}
}
async function jpegToPng($, bytes, compact = false) {
	if (!isJpeg(bytes) || base64ByteLength(bytes) > 4194304) return null;
	try {
		const result = await $.process.run([
			"sh",
			"-c",
			`base64 -d | magick -limit thread 1 -limit memory 64MiB -limit map 64MiB -limit disk 0 jpeg:- -auto-orient -thumbnail '${compact ? "640x640" : "1600x1600"}>' -strip inline:png:-`
		], {
			stdin: bytes,
			timeoutMs: 2e3
		});
		const png = result.stdout.trim().match(/^data:image\/png;base64,([\s\S]+)$/)?.[1]?.replace(/\s/g, "");
		if (!compact && result.exitCode === 0 && (result.isStdoutTruncated || png && base64ByteLength(png) > 2097152)) return jpegToPng($, bytes, true);
		return result.exitCode === 0 && !result.isStdoutTruncated && png && base64ByteLength(png) <= 2097152 && pngSize(png) ? png : null;
	} catch {
		return null;
	}
}
async function loadLocal($, image, localCache) {
	try {
		const stat = await $.fs.stat(image.path, { resolve: true });
		const file = stat.realPath;
		if (stat.kind !== "file" || !file || !safeLocalPath(file)) return null;
		const generation = image.generation ?? Math.floor(stat.mtimeMs);
		const key = `${image.format}:${file}:${stat.size}:${stat.mtimeMs}:${generation}`;
		let pending = localCache.get(key);
		if (!pending) {
			pending = (async () => {
				const preview = {
					key,
					alt: imageAlt(image.path)
				};
				if (image.format === "png" && stat.size > 4194304) return {
					...preview,
					size: image.size ?? null,
					source: {
						file,
						format: "png",
						generation
					}
				};
				const original = {
					...preview,
					size: image.size ?? null
				};
				if (image.format !== "png" && image.format !== "jpeg") return original;
				if (stat.size <= 0 || stat.size > 4194304) return original;
				const bytes = await $.fs.read(file, { as: "bytes" }).catch(() => null);
				if (!bytes) return original;
				const { base64 } = bytes;
				if (image.format === "png") {
					const size = pngSize(base64);
					if (!size) return original;
					return {
						...preview,
						size,
						source: {
							file,
							format: "png",
							generation
						}
					};
				}
				const png = await jpegToPng($, base64);
				return png ? {
					...preview,
					size: pngSize(png),
					source: { png }
				} : original;
			})().catch(() => null);
			remember(localCache, key, pending, 16);
		}
		const preview = await pending;
		if (!preview && localCache.get(key) === pending) localCache.delete(key);
		return preview ? {
			...preview,
			alt: imageAlt(image.path),
			path: safeLocalPath(image.path) ? image.path : file,
			original: file,
			linkLabel: ORIGINAL_LABEL
		} : null;
	} catch {
		return null;
	}
}
/**
* A preview drawn from a local file, as the png bytes Claude Desktop needs: it draws only the
* `alt` for a file source. A file that is not a PNG, or passes 2 MiB, or cannot be read, keeps
* its preview as it was and so is drawn as its `alt`.
*/
async function withBytes($, preview, cache) {
	const source = preview.source;
	if (!source || !("file" in source)) return preview;
	let pending = cache.get(preview.key);
	if (!pending) {
		pending = (async () => {
			const stat = await $.fs.stat(source.file).catch(() => null);
			if (!stat || stat.size > 2097152) return preview;
			const bytes = await $.fs.read(source.file, { as: "bytes" }).catch(() => null);
			return bytes && base64ByteLength(bytes.base64) <= 2097152 && pngSize(bytes.base64) ? {
				...preview,
				source: { png: bytes.base64 }
			} : preview;
		})();
		remember(cache, preview.key, pending, 16);
	}
	return await pending ?? preview;
}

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

// ../../lib/kits/image/src/internal.ts
/** Fits an image inside a terminal cell box without changing its aspect ratio. */
function fitImage(size, options) {
	const bound = (value, fallback) => Math.max(1, Math.min(255, Math.floor(Number.isFinite(value) ? value : fallback)));
	const columns = bound(options.columns, 1);
	const rows = bound(options.rows ?? 30, 30);
	const ratio = Number.isFinite(options.cellRatio) && (options.cellRatio ?? 0) > 0 ? options.cellRatio : 2;
	const image = size && Number.isFinite(size.width) && Number.isFinite(size.height) && size.width > 0 && size.height > 0 ? size : {
		width: 16,
		height: 10
	};
	const aspect = image.width / image.height;
	let fittedColumns = columns;
	let fittedRows = Math.max(1, Math.round(fittedColumns / aspect / ratio));
	if (fittedRows > rows) {
		fittedRows = rows;
		fittedColumns = Math.max(1, Math.round(fittedRows * ratio * aspect));
	}
	return {
		columns: Math.max(1, Math.min(columns, fittedColumns)),
		rows: Math.max(1, Math.min(rows, fittedRows))
	};
}
/** Encodes an absolute path as a file URL without escaping its slashes. */
const fileUrl = (path) => `file://${path.split("/").map(encodeURIComponent).join("/")}`;

// ../../lib/kits/image/src/terminal.ts
/**
* Images as styled lines, for the terminal only: the graphical clients show images themselves.
* An image is one line with an `image` slot, whose alt text stands in where the client cannot
* draw one (pi, a terminal without images); its path is `link` lines under it. An item with no
* source is a picture the terminal cannot draw: its filename stands in its place.
*/
/** The dim rows a picture's own line is replaced with when there is no picture to draw. */
const words = (text, room) => clamp(text, room).map((row) => line([span(row, { role: "dim" })]));
/**
* An item's path, as a dim link, or as a label over the full path it copies. A bare path is the
* link's own words; a labelled one puts the action first and leaves the path as plain text.
*/
const linkRows = (image, room) => {
	if (!image.path) return [];
	const href = fileUrl(image.path);
	if (!image.linkLabel) {
		const path = clamp(image.path, room);
		return [blank(), ...path.map((row) => ({
			spans: [span(row, { role: "dim" })],
			slot: {
				kind: "link",
				href
			}
		}))];
	}
	return [
		blank(),
		...clamp(image.linkLabel, room).map((row) => ({
			spans: [span(row, {
				role: "link",
				underline: true
			})],
			slot: {
				kind: "link",
				href
			}
		})),
		...words(image.path, room)
	];
};
/**
* Draws images at their aspect ratios, a blank row between parts, each with its path below it.
* `columns` is the room for the lines too.
*/
function imageGallery(gallery) {
	const { images, caption } = gallery;
	const room = Math.max(1, Math.floor(gallery.columns));
	const parts = [];
	if (caption) parts.push(clamp(caption, room).map((row) => line([span(row, { role: "dim" })])));
	for (const image of images) {
		const rows = image.source ? [{
			spans: [span(image.alt, { role: "dim" })],
			...image.press === void 0 ? {} : { hit: image.press },
			slot: {
				kind: "image",
				source: image.source,
				...fitImage(image.size, gallery),
				alt: image.alt
			}
		}] : words(image.alt, room);
		rows.push(...linkRows(image, room));
		parts.push(rows);
	}
	return parts.flatMap((part, i) => i ? [blank(), ...part] : part);
}

// src/claude/replies.tsx
/** The links a reply's row draws before it asks. */
const FIRST = 2;
/** The links a click adds. */
const NEXT = 3;
/**
* The links one reply's row lists. Only the shown ones are ever read, so this is the length of the
* row rather than work on the way in: a reply of more pictures than this leaves the rest to its
* own Markdown links, and eight presses of `Show N more` reach all of these.
*/
const MAX_LINKS = 24;
/** How much of the viewport's height each picture of a pair or more takes, so they fit together. */
const SHARE = .4;
/** The control the row ends with while links are left. */
const MORE = "reply-more";
/** The mod's own name, as a placed row carries it. */
const PLUGIN = "image-preview";
/**
* Registers the reply rows on `on`: the links of a completed answer, the gallery each row draws,
* and the click that adds the next few.
*
* `cache` is the mod's own preview cache, so a row drawn again costs no more than the pictures it
* shows have changed; `layout` is the box one picture is fitted in, so each stays as readable as
* the viewport allows and a row of several is simply taller: the scrollback is where the rest goes.
*/
function registerReplies(on, cache, layout, sheet) {
	const replies = /* @__PURE__ */ new Map();
	on("turn.complete", async ($, e, next) => {
		if (e.agentId || e.reason !== "answer" || !e.answer.includes("](")) return next(e);
		if (!(await $.session.surfaces()).includes("terminal")) return next(e);
		const cwd = await $.session.cwd();
		const links = [];
		const seen = /* @__PURE__ */ new Set();
		for (const path of imageLinks(e.answer)) {
			if (links.length >= MAX_LINKS) break;
			const format = imageFormat(path);
			const at = localAbsolute(cwd, path);
			if (format && safeLocalPath(at) && !seen.has(at)) {
				seen.add(at);
				links.push({
					path: at,
					format
				});
			}
		}
		if (links.length === 0) return next(e);
		const id = `reply-${e.turnId}`;
		replies.set(id, {
			links,
			shown: Math.min(FIRST, links.length)
		});
		if (!(await $.ui.place({ id })).isPlaced) replies.delete(id);
		return next(e);
	}).catch(($, e, next) => next(e));
	on("ui.render", { component: "Placed" }, async ($, e, next) => {
		if (e.surface !== "terminal" || e.props.plugin !== PLUGIN) return next(e);
		const reply = replies.get(e.props.id);
		if (!reply) return next(e);
		const shown = reply.links.slice(0, reply.shown);
		const images = (await Promise.all(shown.map((link) => loadLocal($, link, cache)))).flatMap((image) => image ? [image] : []);
		const left = Math.max(0, reply.links.length - reply.shown);
		if (images.length === 0 && left === 0) return next(e);
		sheet.add(images);
		const els = $.ui.resolve(e);
		const box = layout(e.viewport);
		const rows = images.length > 1 ? Math.max(1, Math.min(box.rows, Math.round((e.viewport?.rows ?? 48) * SHARE))) : box.rows;
		const lines = images.length ? imageGallery({
			images: pressable(images),
			columns: box.columns,
			rows
		}) : [];
		if (left > 0) lines.push(blank(), line([span(`Show ${left} more`, { role: "dim" })], MORE));
		return paintLines(els, lines, {
			width: box.columns,
			press: (hit) => {
				if (hit !== MORE) return opening($, images)(hit);
				reply.shown = Math.min(reply.links.length, reply.shown + NEXT);
				$.ui.invalidate("ui.render");
			}
		});
	});
}

// src/claude/media.tsx
/** The pictures one row draws at most, and the blocks of one result searched at most. */
const MAX_DRAWN = 4;
/** A result's text blocks can come before its pictures, so the search is wider than the drawing. */
const MAX_BLOCKS = 64;
/** The rows whose pasted pictures are held, and the conversions held for their redraws. */
const KEEP_ROWS = 4;
const KEEP_JPEGS = 8;
/** What a terminal that draws no pictures shows in one's place. */
const PASTED_ALT = "[image] pasted image";
const TOOL_ALT = "[image] tool output";
/** The two types the terminal draws. Anything else has no file here to open instead. */
const DRAWN_MIMES = /* @__PURE__ */ new Set(["image/png", "image/jpeg"]);
/** An object field, for payloads that arrive as plain data of several shapes. */
const asRecord = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : null;
/** The first of `keys` that holds a non-empty string. */
const asText = (value, ...keys) => {
	for (const key of keys) {
		const field = value?.[key];
		if (typeof field === "string" && field !== "") return field;
	}
};
/** An image's base64 bytes and MIME type, in the shapes a row's block and an MCP block arrive in. */
function payloadOf(block) {
	const own = asRecord(block);
	const source = asRecord(own?.source);
	const resource = asRecord(own?.resource);
	const kind = asText(own, "type");
	if (kind !== "image" && kind !== "resource") return null;
	const mime = (asText(own, "mediaType", "mimeType", "media_type") ?? asText(source, "media_type", "mimeType") ?? asText(resource, "mimeType"))?.toLowerCase();
	const data = asText(own, "data", "base64") ?? asText(source, "data") ?? asText(resource, "blob");
	return mime && data && DRAWN_MIMES.has(mime) ? {
		data,
		mime
	} : null;
}
/** The blocks of one tool result: an MCP content list, or the result that holds it. */
const blocksOf = (output) => {
	if (Array.isArray(output)) return output;
	const content = asRecord(output)?.content;
	return Array.isArray(content) ? content : [];
};
/** A payload as the gallery draws it, or null for bytes the terminal draws no picture from. */
function itemOf(key, alt, payload) {
	if (payload.mime !== "image/png" || base64ByteLength(payload.data) > 2097152) return null;
	const size = pngSize(payload.data);
	return size ? {
		key,
		source: { png: payload.data },
		size,
		alt
	} : null;
}
/** One payload as the gallery draws it: a PNG as it stands, a JPEG converted, the rest left out. */
async function mediaPicture($, converted, picture) {
	if (picture.mime === "image/png") return itemOf(picture.key, picture.alt, picture);
	if (!isJpeg(picture.data) || base64ByteLength(picture.data) > 4194304) return null;
	const kept = converted.get(picture.key);
	let png;
	if (kept && kept.data === picture.data) png = kept.png;
	else {
		png = jpegToPng($, picture.data);
		remember(converted, picture.key, {
			data: picture.data,
			png
		}, KEEP_JPEGS);
	}
	const bytes = await png;
	return bytes ? itemOf(picture.key, picture.alt, {
		data: bytes,
		mime: "image/png"
	}) : null;
}
/**
* Registers the transcript's own pictures on `on`: the ones a person pastes, drawn under the row of
* the prompt they came with, and the ones a tool result carries, drawn under its row.
*
* `layout` is the box one picture is fitted in, as the mod's other previews take it, so a picture
* is as large as the viewport allows and several of them simply make the row taller.
*/
function registerMedia(on, layout, sheet) {
	/** The payloads of each row's paste, by that row's uuid, newest last. */
	const pasted = /* @__PURE__ */ new Map();
	/** The PNG each JPEG payload converted to, so a redraw converts it no more. */
	const converted = /* @__PURE__ */ new Map();
	on("session.append", async ($, e, next) => {
		if (e.door !== "prompt" || e.agentId || e.message.type !== "user") return next(e);
		const pictures = (Array.isArray(e.message.content) ? e.message.content : []).flatMap((block) => {
			const payload = payloadOf(block);
			return payload ? [payload] : [];
		}).slice(0, MAX_DRAWN).map((payload, index) => ({
			key: `paste:${e.uuid}:${index}`,
			alt: PASTED_ALT,
			...payload
		}));
		if (pictures.length === 0 || !(await $.session.surfaces()).includes("terminal")) return next(e);
		remember(pasted, e.uuid, pictures, KEEP_ROWS);
		return next(e);
	}).catch(($, e, next) => next(e));
	on("ui.render", { component: "UserMessage" }, async ($, e, next) => {
		if (e.surface !== "terminal") return next(e);
		const held = pasted.get(e.requestId);
		if (!held?.length) return next(e);
		const pictures = (await Promise.all(held.map((picture) => mediaPicture($, converted, picture)))).flatMap((picture) => picture ? [picture] : []);
		const native = await next(e);
		if (pictures.length === 0) return native;
		sheet.add(pictures);
		const els = $.ui.resolve(e);
		return stack(els, native, paintLines(els, [blank(), ...imageGallery({
			images: pictures,
			...layout(e.viewport)
		})]));
	});
	on("ui.render", { component: "ToolResult" }, async ($, e, next) => {
		if (e.surface !== "terminal" || e.props.isErrored) return next(e);
		const payloads = blocksOf(e.props.output).slice(0, MAX_BLOCKS).flatMap((block) => {
			const payload = payloadOf(block);
			return payload ? [payload] : [];
		}).map((payload, index) => ({
			...payload,
			key: `${e.props.tool_use_id}:${index}`,
			alt: TOOL_ALT
		}));
		if (payloads.length === 0) return next(e);
		const native = await next(e);
		const shown = payloads.slice(0, MAX_DRAWN);
		const pictures = (await Promise.all(shown.map((picture) => mediaPicture($, converted, picture)))).flatMap((picture) => picture ? [picture] : []);
		if (pictures.length === 0) return native;
		sheet.add(pictures);
		const els = $.ui.resolve(e);
		const box = layout(e.viewport);
		const lines = [blank(), ...imageGallery({
			images: pictures,
			...box
		})];
		const rest = payloads.length - shown.length;
		if (rest > 0) lines.push(...notice({
			text: `+${rest} more`,
			width: box.columns,
			status: "dim"
		}));
		return stack(els, native, paintLines(els, lines));
	});
}

// ../../lib/kits/core/src/manifest.ts
/** A contract's model fields, checked against the model type: a field left out is an error. */
const modelFields = () => (keys) => keys;

// ../../lib/kits/card/src/contract.ts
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

// ../../lib/kits/card/src/terminal.ts
/** The question card's parts as styled lines: the one drawing both terminals paint. */
const GAP = " ".repeat(tokens.gutter);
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
* The column every row of a card keeps for the focus pointer, as blank cells: what a host sets
* before a row of its own, such as an input, to line it up with the card's.
*/
const CARD_INSET = " ".repeat(cellWidth(tokens.glyph.pointer) + 1);

// ../../lib/kits/buttons/src/model.ts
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

// ../../lib/kits/buttons/src/terminal.ts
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

// ../../lib/kits/frame/src/contract.ts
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

// ../../lib/kits/frame/src/terminal.ts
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

// ../../lib/kits/core/src/chords.ts
/**
* The two-key chords of Claude Code's terminal, one per mod, as `ui.key` spells them: the
* whole chord in one `key` (`ctrl+x n`). The engine raises one only when nothing of the
* person's binds it. No host imports, so a spec reads the table as it is.
*/
/** The key every chord starts with. */
const CHORD_PREFIX = "ctrl+x";
/**
* Each mod's chord: the letter after the prefix. A letter belongs to one mod. Claude Code
* 2.1.337 keeps `ctrl+x a` and `ctrl+x r` for itself: neither ever reaches a `ui.key` hook.
* The other letters probed (`d`, `g`, `i`, `l`, `n`, `o`, `q`, `w`) arrive.
*/
const CHORDS = {
	answer: "q",
	docfix: "d",
	linear: "l",
	notes: "n",
	open: "o",
	git: "g",
	images: "i"
};
/**
* The `key` a `ui.key` hook is handed when the person presses `name`'s chord. Give it to the
* hook as its matcher (`on("ui.key", { key: chordKey("notes") }, ...)`): a hook with no `key`
* hears every key typed at the prompt, and each waits for its answer.
*/
const chordKey = (name) => `${CHORD_PREFIX} ${CHORDS[name]}`;

// ../../lib/kits/core/src/paint/host.tsx
/**
* The arguments of `$.ui.open` for a pane: yours, with the house style's (transparent, no fill)
* added. A pane is always opened through this.
* @param extra `id`, `title`, `focus`, `rows` and the rest of what the pane takes.
*/
const paneOptions = (extra) => ({
	...extra,
	backgroundColor: tokens.pane.backgroundColor
});

// src/lib/sheet.ts
/** The pictures the sheet keeps: the newest of a session's, never more. */
const SHEET_PICTURES = 12;
/** The inline bytes (base64, as the pictures carry them) the sheet keeps across all of them. */
const SHEET_BYTES = 8388608;
/** How many pictures' keys are remembered as seen: far more than a session draws. */
const SEEN_KEYS = 4096;
const bytesOf = (shot) => shot.bytes ?? (shot.source && "png" in shot.source ? base64ByteLength(shot.source.png) : 0);
/** A picture's keepsake: only the fields of `Shot`, so no other field of a preview is held. */
const shotOf = (p) => ({
	key: p.key,
	...p.source && "png" in p.source ? { bytes: base64ByteLength(p.source.png) } : {},
	...p.source ? { source: p.source } : {},
	size: p.size,
	alt: p.alt,
	...p.path ? { path: p.path } : {},
	...p.original ? { original: p.original } : {}
});
/**
* The list with `add` kept in it. A picture already there (same key) is replaced where it stands;
* a new one goes last. The oldest then fall out until at most `maxPictures` remain and their
* inline bytes come to at most `maxBytes`; the newest is always kept. A new list is returned.
*/
function keepShots(list, add, maxPictures = 12, maxBytes = SHEET_BYTES) {
	const at = list.findIndex((s) => s.key === add.key);
	const next = at < 0 ? [...list, add] : list.map((s, i) => i === at ? add : s);
	let total = next.reduce((n, s) => n + bytesOf(s), 0);
	while (next.length > 1 && (next.length > maxPictures || total > maxBytes)) total -= bytesOf(next.shift());
	return next;
}
/**
* A session's pictures in the order they were first seen. A transcript row draws its picture
* again whenever it comes back on screen, so the same picture is added many times: one still kept
* is replaced where it stands, and one that fell out stays out. Without that, scrolling back to an
* old picture would bring it back as the newest and push a newer one out.
*/
function createShots(maxPictures = 12, maxBytes = SHEET_BYTES) {
	let list = [];
	const seen = /* @__PURE__ */ new Set();
	return {
		add(shot) {
			if (seen.has(shot.key) && !list.some((s) => s.key === shot.key)) return;
			seen.add(shot.key);
			if (seen.size > SEEN_KEYS) seen.delete(seen.values().next().value);
			list = keepShots(list, shot, maxPictures, maxBytes);
		},
		all: () => list
	};
}

// src/claude/sheet.tsx
const PANE = "images";
const WANTED_COLUMNS = 80;
const EMPTY = "No pictures yet. The ones Claude reads or sends this session are listed here.";
function createSheet() {
	const shots = createShots();
	return {
		add(pictures) {
			for (const p of pictures) if (p.source || p.path) shots.add(shotOf(p));
		},
		all: shots.all
	};
}
/** The hit of the card at `index`: the one `pressable` gives that picture. */
const cardHit = (index) => `open:${index}`;
/** The hit of the seated picture's Open original, and of the picture itself. */
const ORIGINAL_HIT = "original";
/** The picture a card's hit names, if the sheet still holds one there. */
const seatOf = (hit, shots) => {
	return shots[Number(/^open:(\d+)$/.exec(hit)?.[1] ?? NaN)]?.key;
};
/**
* What a press does. On the sheet a card seats its picture (`seat`); on the seated picture, Open
* original opens that one picture's original, by `openOriginal`'s own check.
*/
function pressCard($, shots, seated, seat) {
	return (hit) => {
		const shot = seated === void 0 ? void 0 : shots.find((s) => s.key === seated);
		if (shot) {
			if (hit === "original") opening($, [shot])("open:0");
			return;
		}
		const key = seatOf(hit, shots);
		if (key !== void 0) seat(key);
	};
}
/** The seated picture: as large as the pane allows, one Button, then the actions and the path. */
function seatedBody(shot, columns, rows) {
	const item = {
		key: shot.key,
		size: shot.size,
		alt: shot.alt,
		...shot.source ? { source: shot.source } : {},
		...shot.source && shot.path ? { press: ORIGINAL_HIT } : {}
	};
	return [...imageGallery({
		images: [item],
		columns,
		rows
	}), ...shot.path ? [
		blank(),
		...buttonRow([{
			hotkey: "",
			label: ORIGINAL_LABEL,
			hit: ORIGINAL_HIT,
			isLit: true,
			essential: true
		}], columns),
		line([span(shot.path, { role: "dim" })])
	] : []];
}
/** One card's lines: its picture as a Button above its original's link. */
function card(shot, index, columns, rows) {
	const item = {
		...shot,
		linkLabel: ORIGINAL_LABEL,
		...shot.source ? { press: cardHit(index) } : {}
	};
	return imageGallery({
		images: [item],
		columns,
		rows
	});
}
/** The pane's rows: the cards under each other, parted by a blank row. */
function sheetBody(shots, columns, rows) {
	if (shots.length === 0) return emptyState({
		text: EMPTY,
		width: columns
	});
	return shots.flatMap((s, i) => [
		...i ? [blank()] : [],
		line([span(`${i + 1} of ${shots.length}`, { role: "dim" })]),
		...card(s, i, columns, rows)
	]);
}
/**
* The picture seated full, by its key (`keepShots` keeps one shot a key, so it names one picture
* wherever the list has shifted to); undefined on the sheet itself.
*/
let seated;
/** Counts the closes that went through, so a pending reopen after Escape knows it is stale. */
let closes = 0;
function seat($, at) {
	seated = at;
	$.ui.invalidate("ui.render");
}
const openArgs = () => paneOptions({
	id: PANE,
	title: "Images",
	focus: true,
	closeOnEscape: true,
	rows: 40,
	columns: WANTED_COLUMNS
});
/** What `/images` and its chord do: open the sheet's pane. */
async function openSheet($) {
	if (!(await $.session.surfaces()).includes("terminal")) return { text: "The picture sheet draws in the terminal only." };
	seated = void 0;
	const opened = await $.ui.open(openArgs());
	if (!opened.isPlaced) $.ui.toast(`The images pane can't show yet: ${opened.reason}`);
	return { text: "Opened the images pane." };
}
function registerSheet(on, sheet) {
	on("session.start", async ($, e, next) => {
		const started = await next(e);
		await $.command.register({
			name: "images",
			description: "Show the pictures of this session"
		}).catch((error) => $.ui.log(`image-preview: /images not registered: ${String(error)}`, { to: "debug" }));
		return started;
	});
	on("command.run", { command: "images" }, ($) => openSheet($)).catch((_$, _e, next) => ({ text: `images: ${String(next.error)}` }));
	on("ui.key", { key: chordKey("images") }, async ($) => {
		await openSheet($);
		return {};
	}).catch((_$, e, next) => next(e));
	on("ui.close", { id: PANE }, async ($, e, next) => {
		if (e.origin.kind !== "unload" && seated !== void 0) {
			seat($, void 0);
			const asked = ++closes;
			$.clock.after(50, () => {
				if (asked === closes) $.ui.open(openArgs()).catch(() => void 0);
			});
			return { value: void 0 };
		}
		seated = void 0;
		closes++;
		return next(e);
	});
	on("ui.render", {
		component: "Pane",
		requestId: PANE
	}, async ($, e, next) => {
		if (e.surface !== "terminal") return next(e);
		const els = $.ui.resolve(e);
		const shots = sheet.all();
		const at = seated === void 0 ? -1 : shots.findIndex((s) => s.key === seated);
		const shot = shots[at];
		if (seated !== void 0 && !shot) seated = void 0;
		const pad = e.props.placement === "inline" ? 0 : 1;
		const width = Math.max(20, e.props.bodyColumns - pad);
		const inner = Math.max(10, width - 4);
		const rows = Math.max(4, Math.min(12, Math.floor(e.props.scroll.bodyRows / 3)));
		const parts = captionFrameParts({
			title: "Images",
			caption: (room) => {
				const title = span("Images", {
					role: "accent",
					bold: true
				});
				const count = shot ? `${at + 1} of ${shots.length}` : shots.length ? `${shots.length} ${shots.length === 1 ? "picture" : "pictures"}` : "";
				const both = captionParts([[title], count ? [span(count, { role: "dim" })] : []]);
				return spansWidth(both) <= room ? both : [title];
			},
			close: {},
			width,
			body: shot ? seatedBody(shot, inner, Math.max(6, e.props.scroll.bodyRows - 6)) : sheetBody(shots, inner, rows),
			footer: shot ? line([span("Escape returns to the sheet", { role: "dim" })]) : shots.length ? line([span("Enter shows the picture", { role: "dim" })]) : blank(),
			notice: blank()
		});
		const press = pressCard($, shots, seated, (key) => seat($, key));
		const paint = {
			width,
			indent: pad,
			autoFocus: shot ? shot.path ? ORIGINAL_HIT : void 0 : shots.length ? cardHit(0) : void 0,
			press: (hit) => {
				if (closeOf(hit)) {
					seated = void 0;
					$.ui.close({ id: PANE });
				} else press(hit);
			}
		};
		return can(ctxOf("claude-terminal"), "scrollBody") ? scrollPane(els, parts, paint) : paintLines(els, [
			...parts.head,
			...parts.body,
			...parts.foot
		], paint);
	});
}

// src/lib/desktop.ts
/**
* Previews as Claude Desktop draws them: an `Image` given png bytes, never a file, because Desktop
* draws only the `alt` for a `file` source. It draws at most 2 MiB of picture a tree, so pictures
* that pass that together all fall back to their `alt`, as one that has no bytes does. Nothing
* here opens a file or links one: no path, no press.
*/
function desktopItems(previews) {
	const total = previews.reduce((sum, { source }) => sum + (source && "png" in source ? base64ByteLength(source.png) : 0), 0);
	return previews.map(({ key, source, size, alt }) => ({
		key,
		size,
		alt,
		...source && "png" in source && total <= 2097152 ? { source } : {}
	}));
}

// src/claude.tsx
/** The attachments Desktop looks at: each redraw stats and reads them, so a result's rest is only counted. */
const DESKTOP_ATTACHMENTS = 12;
const fullSize = (viewport) => ({
	columns: Math.max(1, Math.min(255, (viewport?.columns ?? 84) - 4)),
	rows: Math.max(1, Math.min(255, (viewport?.rows ?? 48) - 6))
});
/** The images as the terminal draws them: the kit's lines, painted with the event's elements. */
const gallery = ($, els, images, options) => paintLines(els, imageGallery({
	images: pressable(images.map((image) => ({
		...image,
		linkLabel: ORIGINAL_LABEL
	}))),
	...options
}), { press: opening($, images) });
const foldedSize = (viewport) => ({
	columns: fullSize(viewport).columns,
	rows: Math.max(1, Math.floor((viewport?.rows ?? 48) / 3))
});
const inputPath = (input) => {
	const path = input?.file_path;
	return typeof path === "string" ? path : void 0;
};
async function pathFor($, path) {
	if (!path) return void 0;
	const file = path.startsWith("/") ? path : localAbsolute(await $.session.cwd(), path);
	return safeLocalPath(file) ? file : void 0;
}
async function fromRead($, output, path, key, readJpegCache) {
	const png = readPreview(output, path, key);
	if (png) return png;
	const jpeg = readJpeg(output);
	if (!jpeg) return readOriginal(output, path, key);
	const cached = readJpegCache.get(key);
	if (cached) return cached;
	const pending = jpegToPng($, jpeg).then((png) => png ? {
		key,
		source: { png },
		size: pngSize(png),
		alt: imageAlt(path ?? "image.jpg"),
		path
	} : readOriginal(output, path, key));
	remember(readJpegCache, key, pending, 16);
	return pending;
}
const register = (on) => {
	const readPaths = /* @__PURE__ */ new Map();
	const localCache = /* @__PURE__ */ new Map();
	const sheet = createSheet();
	const readJpegCache = /* @__PURE__ */ new Map();
	const bytesCache = /* @__PURE__ */ new Map();
	on("ui.render", { component: "ToolUse" }, async ($, e, next) => {
		if (e.surface === "terminal" && e.props.tool === "Read" && !readPaths.has(e.props.tool_use_id)) {
			const path = await pathFor($, inputPath(e.props.input));
			if (path) remember(readPaths, e.props.tool_use_id, path, 500);
		}
		return next(e);
	});
	on("tool.call", { tool: "Read" }, async ($, e, next) => {
		const path = await pathFor($, e.file_path);
		if (path) remember(readPaths, e.tool_use_id, path, 500);
		const result = await next(e);
		if (!result.isError && readJpeg(result.result) && (await $.session.surfaces()).includes("terminal")) await fromRead($, result.result, path, e.tool_use_id, readJpegCache);
		return result;
	}).catch(($, e, next) => next(e));
	on("ui.render", { component: "ToolGroup" }, async ($, e, next) => {
		if (e.surface !== "terminal" || e.props.isExpanded) return next(e);
		let first = null;
		let count = 0;
		let tries = 0;
		for (const [index, call] of e.props.calls.entries()) {
			if (call.tool !== "Read" || call.isRunning || call.isErrored || call.isInterrupted) continue;
			const key = call.tool_use_id ?? `${e.requestId}:${index}`;
			const path = readPaths.get(key) ?? await pathFor($, inputPath(call.input));
			if (!(readOriginal(call.output, path, key) || readPreview(call.output, path, key) || readJpeg(call.output))) continue;
			if (tries >= 12) {
				count++;
				continue;
			}
			tries++;
			const preview = await fromRead($, call.output, path, key, readJpegCache);
			if (preview) {
				first ??= preview;
				sheet.add([preview]);
				count++;
			}
		}
		const native = await next(e);
		if (!first) return native;
		const els = $.ui.resolve(e);
		const thumbnail = foldedSize(e.viewport);
		const columns = thumbnail.columns;
		const lines = [...imageGallery({
			images: pressable([{
				...first,
				linkLabel: ORIGINAL_LABEL
			}]),
			...thumbnail
		}), ...count > 1 ? notice({
			text: `+${count - 1} more`,
			width: columns,
			status: "dim"
		}) : []];
		return stack(els, native, paintLines(els, lines, {
			indent: 2,
			press: opening($, [first])
		}));
	});
	on("ui.render", { component: "ToolResult" }, async ($, e, next) => {
		if (e.props.isErrored) return next(e);
		if (e.surface === "desktop") {
			const els = $.ui.resolve(e);
			const box = fullSize(e.viewport);
			if (e.props.tool === "Read") {
				const key = e.props.tool_use_id;
				const image = await fromRead($, e.props.output, readPaths.get(key), key, readJpegCache);
				return image ? paintLines(els, imageGallery({
					images: desktopItems([image]),
					...box
				})) : next(e);
			}
			if (e.props.tool !== "SendUserFile") return next(e);
			const native = await next(e);
			const previews = [];
			const attached = attachmentImages(e.props.output);
			for (const [index, image] of attached.slice(0, DESKTOP_ATTACHMENTS).entries()) {
				const preview = await loadLocal($, image, localCache);
				if (preview) previews.push(await withBytes($, {
					...preview,
					key: `${index}:${preview.key}`
				}, bytesCache));
			}
			const left = attached.length - DESKTOP_ATTACHMENTS;
			return previews.length ? stack(els, native, paintLines(els, [
				blank(),
				...imageGallery({
					images: desktopItems(previews),
					...box
				}),
				...left > 0 ? notice({
					text: `+${left} more`,
					width: box.columns,
					status: "dim"
				}) : []
			])) : native;
		}
		if (e.surface !== "terminal") return next(e);
		const els = $.ui.resolve(e);
		if (e.props.tool === "Read") {
			const key = e.props.tool_use_id;
			const image = await fromRead($, e.props.output, readPaths.get(key), key, readJpegCache);
			if (image) sheet.add([image]);
			return image ? gallery($, els, [image], fullSize(e.viewport)) : next(e);
		}
		if (e.props.tool !== "SendUserFile") return next(e);
		const native = await next(e);
		const images = [];
		for (const [index, image] of attachmentImages(e.props.output).entries()) {
			const preview = await loadLocal($, image, localCache);
			if (preview) images.push({
				...preview,
				key: `${index}:${preview.key}`,
				linkLabel: ORIGINAL_LABEL
			});
		}
		sheet.add(images);
		return images.length ? stack(els, native, paintLines(els, [blank(), ...imageGallery({
			images: pressable(images),
			...fullSize(e.viewport)
		})], { press: opening($, images) })) : native;
	});
	registerReplies(on, localCache, fullSize, sheet);
	registerMedia(on, fullSize, sheet);
	registerSheet(on, sheet);
};

export { register };