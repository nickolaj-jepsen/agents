import { a as clamp, i as blank, n as paintLines, o as line, r as stack, s as span, t as notice } from "./terminal-B8tVOYX2.js";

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
const imageAlt = (path) => `[image] ${path?.split("/").pop() || "image"}`;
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
const UNSAFE_CHARS = /[\x00-\x1f\x7f\\]/;
const UNSAFE_ROOT = /^\/(?:\.?\/)*(?:dev|proc|sys)(?:\/|$)/;
/**
* An absolute local path a link may point at: no network host, device, kernel file, escape or
* control character.
*/
const safeLocalPath = (path) => path.startsWith("/") && !path.startsWith("//") && !UNSAFE_CHARS.test(path) && !UNSAFE_ROOT.test(path) && !path.split("/").includes("..");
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
			linkLabel: ORIGINAL_LABEL
		} : null;
	} catch {
		return null;
	}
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
function registerReplies(on, cache, layout) {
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
		const els = $.ui.resolve(e);
		const box = layout(e.viewport);
		const rows = images.length > 1 ? Math.max(1, Math.min(box.rows, Math.round((e.viewport?.rows ?? 48) * SHARE))) : box.rows;
		const lines = images.length ? imageGallery({
			images,
			columns: box.columns,
			rows
		}) : [];
		if (left > 0) lines.push(blank(), line([span(`Show ${left} more`, { role: "dim" })], MORE));
		return paintLines(els, lines, {
			width: box.columns,
			press: (hit) => {
				if (hit !== MORE) return;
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
function registerMedia(on, layout) {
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

// src/claude.tsx
const fullSize = (viewport) => ({
	columns: Math.max(1, Math.min(255, (viewport?.columns ?? 84) - 4)),
	rows: Math.max(1, Math.min(255, (viewport?.rows ?? 48) - 6))
});
/** The images as the terminal draws them: the kit's lines, painted with the event's elements. */
const gallery = (els, images, options) => paintLines(els, imageGallery({
	images: images.map((image) => ({
		...image,
		linkLabel: ORIGINAL_LABEL
	})),
	...options
}));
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
	const readJpegCache = /* @__PURE__ */ new Map();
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
		for (const [index, call] of e.props.calls.entries()) {
			if (call.tool !== "Read" || call.isRunning || call.isErrored || call.isInterrupted) continue;
			const key = call.tool_use_id ?? `${e.requestId}:${index}`;
			const path = readPaths.get(key) ?? await pathFor($, inputPath(call.input));
			if (!first) {
				first = await fromRead($, call.output, path, key, readJpegCache);
				if (first) count++;
			} else if (readOriginal(call.output, path, key) || readPreview(call.output, path, key) || readJpeg(call.output)) count++;
		}
		const native = await next(e);
		if (!first) return native;
		const els = $.ui.resolve(e);
		const thumbnail = foldedSize(e.viewport);
		const columns = thumbnail.columns;
		const lines = [...imageGallery({
			images: [{
				...first,
				linkLabel: ORIGINAL_LABEL
			}],
			...thumbnail
		}), ...count > 1 ? notice({
			text: `+${count - 1} more`,
			width: columns,
			status: "dim"
		}) : []];
		return stack(els, native, paintLines(els, lines, { indent: 2 }));
	});
	on("ui.render", { component: "ToolResult" }, async ($, e, next) => {
		if (e.surface !== "terminal" || e.props.isErrored) return next(e);
		const els = $.ui.resolve(e);
		if (e.props.tool === "Read") {
			const key = e.props.tool_use_id;
			const image = await fromRead($, e.props.output, readPaths.get(key), key, readJpegCache);
			return image ? gallery(els, [image], fullSize(e.viewport)) : next(e);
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
		return images.length ? stack(els, native, paintLines(els, [blank(), ...imageGallery({
			images,
			...fullSize(e.viewport)
		})])) : native;
	});
	registerReplies(on, localCache, fullSize);
	registerMedia(on, fullSize);
};

export { register };