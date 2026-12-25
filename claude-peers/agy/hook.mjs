import { readFileSync, renameSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";

// ../../packages/runtime/agy/src/mcp-core.ts
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// ../../packages/runtime/agy/src/hooks-core.ts
/** Parses hook stdin JSON into a typed HookInput, or null when malformed. */
function parseHookInput(raw) {
	if (!raw.trim()) return null;
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!isRecord(parsed)) return null;
	const toolCall = isRecord(parsed.toolCall) ? {
		...typeof parsed.toolCall.id === "string" ? { id: parsed.toolCall.id } : {},
		...typeof parsed.toolCall.name === "string" ? { name: parsed.toolCall.name } : {},
		...isRecord(parsed.toolCall.args) ? { args: parsed.toolCall.args } : {}
	} : void 0;
	return {
		...typeof parsed.conversationId === "string" ? { conversationId: parsed.conversationId } : {},
		...Array.isArray(parsed.workspacePaths) ? { workspacePaths: parsed.workspacePaths.filter((p) => typeof p === "string") } : {},
		...typeof parsed.transcriptPath === "string" ? { transcriptPath: parsed.transcriptPath } : {},
		...typeof parsed.artifactDirectoryPath === "string" ? { artifactDirectoryPath: parsed.artifactDirectoryPath } : {},
		...typeof parsed.modelName === "string" ? { modelName: parsed.modelName } : {},
		...typeof parsed.lastUserInput === "string" ? { lastUserInput: parsed.lastUserInput } : {},
		...typeof parsed.hookEventName === "string" ? { hookEventName: parsed.hookEventName } : {},
		...typeof parsed.cwd === "string" ? { cwd: parsed.cwd } : {},
		...toolCall ? { toolCall } : {},
		...typeof parsed.stepIdx === "number" ? { stepIdx: parsed.stepIdx } : {},
		...typeof parsed.error === "string" ? { error: parsed.error } : {},
		...typeof parsed.invocationNum === "number" ? { invocationNum: parsed.invocationNum } : {},
		...typeof parsed.initialNumSteps === "number" ? { initialNumSteps: parsed.initialNumSteps } : {},
		...typeof parsed.executionNum === "number" ? { executionNum: parsed.executionNum } : {},
		...typeof parsed.terminationReason === "string" ? { terminationReason: parsed.terminationReason } : {},
		...typeof parsed.fullyIdle === "boolean" ? { fullyIdle: parsed.fullyIdle } : {},
		...typeof parsed.continuationActive === "boolean" ? { continuationActive: parsed.continuationActive } : {}
	};
}
/** Builds a `systemMessage` step for `injectSteps`; `userMarkdown` shows inline to the user only. */
function systemMessageStep(text, userMarkdown) {
	return userMarkdown !== void 0 ? { systemMessage: {
		systemMessage: text,
		metadata: { user_markdown: userMarkdown }
	} } : { systemMessage: { systemMessage: text } };
}

// ../../packages/runtime/agy/src/stdio.ts
/** Reads the whole hook stdin stream and parses it as a `HookInput`. */
async function readHookStdin() {
	const chunks = [];
	for await (const chunk of process.stdin) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
	return parseHookInput(Buffer.concat(chunks).toString("utf8"));
}
/** Writes a JSON response object for an Antigravity lifecycle hook. */
function writeHookStdout(output = {}) {
	process.stdout.write(`${JSON.stringify(output)}\n`);
}
/** Runs a hook entrypoint, emitting `{}` on any uncaught error so the host is never blocked. */
function runHook(fn) {
	fn().catch(() => writeHookStdout({}));
}

// src/lib/agy-inbox.ts
const joinPath = (...parts) => parts.join("/").replace(/\/+/g, "/");
/** Default inbox path inside the conversation's artifact scratch dir, or runtime fallback. */
function inboxPaths(opts) {
	const paths = [];
	if (opts.artifactDirectoryPath) paths.push(joinPath(opts.artifactDirectoryPath, "scratch", ".claude-peers-inbox.jsonl"));
	else if (opts.appDataDir && opts.conversationId) paths.push(joinPath(opts.appDataDir, "brain", opts.conversationId, "scratch", ".claude-peers-inbox.jsonl"));
	const base = opts.runtimeDir || "/tmp";
	const safeId = (opts.conversationId || "default").replace(/[^A-Za-z0-9_-]/g, "_");
	paths.push(joinPath(base, `agy-peers-${safeId}.jsonl`));
	return [...new Set(paths)];
}
/** Parses non-empty JSONL lines into `AgyInboxRecord`s, skipping malformed lines. */
function parseInboxLines(raw) {
	const records = [];
	for (const line of raw.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			const parsed = JSON.parse(trimmed);
			if (typeof parsed.body !== "string") continue;
			records.push({
				at: typeof parsed.at === "number" ? parsed.at : 0,
				...typeof parsed.from === "string" ? { from: parsed.from } : {},
				...typeof parsed.fromName === "string" ? { fromName: parsed.fromName } : {},
				...typeof parsed.fromSession === "string" ? { fromSession: parsed.fromSession } : {},
				body: parsed.body
			});
		} catch {}
	}
	return records;
}
/** Formats drained peer messages for injection into an Antigravity turn. */
function formatInboxInjection(records) {
	return records.map((record) => {
		return `Message from peer (${record.fromName || (record.fromSession ? `session ${record.fromSession.slice(0, 8)}` : "another agent")}):\n${record.body}`;
	}).join("\n\n---\n\n");
}

// src/agy/hook.ts
/**
* Antigravity `PreInvocation` hook for `claude-peers`.
* Drains unread peer messages from the session's JSONL inbox and injects them as a system message.
*/
function drainFile(file) {
	const claimed = `${file}.${process.pid}.draining`;
	try {
		renameSync(file, claimed);
	} catch {
		return [];
	}
	try {
		const raw = readFileSync(claimed, "utf8");
		return parseInboxLines(raw);
	} catch {
		return [];
	} finally {
		try {
			unlinkSync(claimed);
		} catch {}
	}
}
async function main() {
	const input = await readHookStdin();
	if (!input || input.hookEventName !== "PreInvocation") return writeHookStdout({});
	const conversationId = input.conversationId ?? "";
	if (!conversationId) return writeHookStdout({});
	const paths = inboxPaths({
		artifactDirectoryPath: input.artifactDirectoryPath,
		appDataDir: process.env.ANTIGRAVITY_APP_DATA_DIR,
		conversationId,
		runtimeDir: process.env.XDG_RUNTIME_DIR || tmpdir()
	});
	const drained = [];
	for (const file of paths) drained.push(...drainFile(file));
	if (drained.length === 0) return writeHookStdout({});
	return writeHookStdout({ injectSteps: [systemMessageStep(formatInboxInjection(drained))] });
}
runHook(main);

export {  };