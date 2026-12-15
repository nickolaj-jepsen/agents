import { contentText } from "@earendil-works/pi-ai";

// src/lib/title.ts
/** The custom entry that records the attempt, so a reload, a crash or a failure asks no second time. */
const ATTEMPT = "auto-name/attempt";
/** How much of either side of the exchange the request carries, in characters. */
const EXCERPT = 1200;
/** Keep generated titles short enough to scan in pi's session picker. */
const MAX_TITLE = 40;
/** The most words a title keeps. */
const MAX_WORDS = 6;
/** The request's instructions, beside the exchange and nothing else. */
const SYSTEM = [
	"You name coding sessions. Read the opening exchange and reply with a title of two to five words",
	"that says what the person is working on. Use title case. No quotes, no trailing punctuation,",
	"and reply with the title alone."
].join(" ");
/** Replies the model gives instead of a title, which are no name at all. */
const REFUSED = /^(?:i (?:can't|cannot|won't|am unable)\b|here(?:'s| is)\b|no (?:title|name)\b|untitled$|none$)/i;
/** The text blocks of a message, joined and trimmed. Images, thinking and tool calls are left out. */
function textOf(content) {
	if (typeof content === "string") return content.trim();
	if (!Array.isArray(content)) return "";
	const parts = [];
	for (const block of content) {
		if (!block || typeof block !== "object") continue;
		if (block.type !== "text") continue;
		const text = block.text;
		if (typeof text === "string") parts.push(text);
	}
	return parts.join("\n").trim();
}
/** A user message's words, with a bare slash command left out: a session named after `/clear` says nothing. */
function userWords(text) {
	return /^\/\S+\s*$/.test(text) ? "" : text;
}
/**
* The first exchange: the first prompt with words in it and the first assistant reply with text,
* which is the run's first successful answer when an earlier one only called tools.
*/
function exchangeOf(entries) {
	let user = "";
	for (const entry of entries) {
		if (entry.type !== "message") continue;
		const text = textOf(entry.message?.content);
		if (!text) continue;
		if (entry.message?.role === "user") {
			user ||= userWords(text);
			continue;
		}
		if (entry.message?.role === "assistant") {
			const stop = entry.message.stopReason;
			if (stop === "error" || stop === "aborted") continue;
			if (user) return {
				user,
				assistant: text
			};
		}
	}
}
/** Whether the branch's latest assistant reply arrived: text, and no error or abort. */
function replied(entries) {
	for (let i = entries.length - 1; i >= 0; i -= 1) {
		const entry = entries[i];
		if (!entry || entry.type !== "message" || entry.message?.role !== "assistant") continue;
		const stop = entry.message.stopReason;
		return stop !== "error" && stop !== "aborted" && textOf(entry.message.content) !== "";
	}
	return false;
}
/** How many replies the branch already has: a resumed or forked history is not this exchange. */
function repliesOf(entries) {
	return entries.filter((entry) => entry.type === "message" && entry.message?.role === "assistant").length;
}
/** Whether this session already had a name asked for, whatever came of it. */
function attemptedIn(entries) {
	return entries.some((entry) => entry.type === "custom" && entry.customType === "auto-name/attempt");
}
/** Whether the session wants a name: no name, or one of spaces, which pi keeps no room for. */
function unnamed(name) {
	return !name?.trim();
}
/** The request's words: the exchange, cut, and no instructions of ours beyond the system prompt. */
function promptFor({ user, assistant }) {
	return [
		"Person:",
		excerpt(user),
		"",
		"Assistant:",
		excerpt(assistant)
	].join("\n");
}
/** `text` cut to `limit` at a word's end, so an excerpt does not stop mid-word. */
function excerpt(text, limit = EXCERPT) {
	const squeezed = text.replace(/\s+/g, " ").trim();
	if (squeezed.length <= limit) return squeezed;
	const cut = squeezed.slice(0, limit);
	const space = cut.lastIndexOf(" ");
	return (space > 0 ? cut.slice(0, space) : cut).trimEnd();
}
/** The title as a session name, or nothing when the reply is no title: one line, few words, short. */
function cleanTitle(raw) {
	let title = (raw.split(/\r?\n/).find((part) => part.trim() !== "") ?? "").trim();
	for (let pass = 0; pass < 2; pass += 1) title = title.replace(/^[#>*_"'`“”‘’\s]+/, "").replace(/[#>*_"'`“”‘’\s]+$/, "").replace(/^(?:session\s+)?(?:title|name)\s*[:–—-]\s*/i, "").replace(/[.,;:!?–—-]+$/, "").trim();
	title = title.replace(/\s+/g, " ").trim();
	if (!title || REFUSED.test(title)) return void 0;
	title = words(title, 6);
	title = width(title, 40);
	return title || void 0;
}
/** The first `count` words of a title. */
function words(text, count) {
	const parts = text.split(" ");
	return parts.length <= count ? text : parts.slice(0, count).join(" ");
}
/** `text` cut to `limit` characters, without the half word at the cut. */
function width(text, limit) {
	if (text.length <= limit) return text;
	const cut = text.slice(0, limit);
	const space = cut.lastIndexOf(" ");
	return (space > 0 ? cut.slice(0, space) : cut).replace(/[.,;:!?–—-]+$/, "").trimEnd();
}

// ../../packages/runtime/host/src/pi.ts
/**
* The one-shot model call on pi, for a pi half: one user message in, the reply's text out, and
* never a throw. The caller picks the model and the options; this keeps what every caller
* repeated: the message, the `error` and `aborted` stop reasons, and a call that throws.
*/
/** Asks `model` once; never throws. A call that threw, ended `error` or was `aborted` is an `error`. */
async function oneShot(registry, model, { system, prompt, options }) {
	try {
		const reply = await registry.streamSimple(model, {
			systemPrompt: system,
			messages: [{
				role: "user",
				content: [{
					type: "text",
					text: prompt
				}],
				timestamp: Date.now()
			}]
		}, options).result();
		const cost = reply.usage?.cost?.total ?? 0;
		if (reply.stopReason === "error" || reply.stopReason === "aborted") return {
			error: reply.errorMessage ?? reply.stopReason,
			cost
		};
		return {
			text: contentText(reply.content),
			cost
		};
	} catch (error) {
		return {
			error: error instanceof Error ? error.message : String(error),
			cost: 0
		};
	}
}

// src/pi/ask.ts
/** Leave answer room for models whose output budget also includes mandatory thinking. */
const MAX_TOKENS = 1024;
/** The longest the request may take: a session name is worth seconds, not a minute. */
const TIMEOUT_MS = 8e3;
/** The reply's words, or nothing when the request failed, was aborted or came back empty. Never throws. */
async function askTitle({ registry, model, sessionId, prompt, signal }) {
	const answer = await oneShot(registry, model, {
		system: SYSTEM,
		prompt,
		options: {
			maxTokens: MAX_TOKENS,
			reasoning: model.reasoning ? "minimal" : void 0,
			disableContinuation: true,
			maxRetries: 0,
			timeoutMs: TIMEOUT_MS,
			sessionId,
			signal
		}
	});
	return answer.error === void 0 ? answer.text.trim() || void 0 : void 0;
}

// src/pi.ts
/** The branch's entries, which is the conversation the reply belongs to. */
const entriesOf = (ctx) => ctx.sessionManager.getBranch();
function autoName(pi) {
	/**
	* Which binding of this instance serves which session. Every session start and shutdown bumps it,
	* so a request that outlives the session it was asked for cannot write its answer anywhere.
	*/
	let generation = 0;
	let sessionId;
	/** The replies the session had when this binding started: a resumed or forked history is not named. */
	let repliesAtStart = 0;
	/** A name was asked for in this session, by this binding or one before it. */
	let attempted = false;
	/** Someone else named the session while the request was out: a person, `--name`, or a peer. */
	let named = false;
	/** The request out now, so a session end can drop it. */
	let inFlight;
	/** The session's name as pi has it; a call on an instance pi has invalidated is no answer. */
	const nameOf = () => {
		try {
			return pi.getSessionName();
		} catch {
			return;
		}
	};
	/** The session that is starting is the one this instance serves now. */
	const bind = (ctx) => {
		generation += 1;
		inFlight?.abort();
		inFlight = void 0;
		sessionId = ctx.sessionManager.getSessionId();
		named = false;
		attempted = attemptedIn(ctx.sessionManager.getEntries());
		repliesAtStart = repliesOf(entriesOf(ctx));
	};
	pi.on("session_start", (_event, ctx) => bind(ctx));
	/** The session is gone: drop its request and stop answering for it. */
	pi.on("session_shutdown", () => {
		generation += 1;
		inFlight?.abort();
		inFlight = void 0;
		sessionId = void 0;
		attempted = false;
	});
	/** A name set now, by a person or a peer, is the one the session keeps. */
	pi.on("session_info_changed", (event) => {
		if (event.name) named = true;
	});
	pi.on("agent_settled", (event, ctx) => {
		if (event.aborted) return;
		attemptName(ctx).catch(() => void 0);
	});
	/** Asks once, if this session wants a name and this is its first exchange. */
	async function attemptName(ctx) {
		if (ctx.mode !== "tui") return;
		if (sessionId === void 0 || attempted || named) return;
		if (!unnamed(nameOf())) return;
		if (repliesAtStart > 0) return;
		const entries = entriesOf(ctx);
		if (!replied(entries)) return;
		const exchange = exchangeOf(entries);
		if (!exchange) return;
		const model = ctx.model;
		if (!model) return;
		try {
			pi.appendEntry(ATTEMPT, {
				model: `${model.provider}/${model.id}`,
				at: Date.now()
			});
		} catch {
			return;
		}
		attempted = true;
		const mine = generation;
		const id = sessionId;
		const request = new AbortController();
		inFlight = request;
		const deadline = setTimeout(() => request.abort(), TIMEOUT_MS);
		deadline.unref?.();
		try {
			const answer = await askTitle({
				registry: ctx.modelRegistry,
				model,
				sessionId: id,
				prompt: promptFor(exchange),
				signal: request.signal
			});
			if (request.signal.aborted || mine !== generation || id !== sessionId) return;
			if (!answer) return;
			const title = cleanTitle(answer);
			if (!title || named || !unnamed(nameOf())) return;
			pi.setSessionName(title);
		} finally {
			clearTimeout(deadline);
			if (inFlight === request) inFlight = void 0;
		}
	}
}

export { autoName as default };