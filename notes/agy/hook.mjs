import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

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
/** Resolves the agent's cwd from hook input, falling back to the first workspace path or `fallback`. */
function hookCwd(input, fallback = "") {
	return input.cwd || input.workspacePaths?.[0] || fallback;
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

// ../../packages/runtime/notes/src/gather.ts
/**
* How long the link script may run: well over the few seconds it waits on a store another session
* holds, so that wait ends as `busy` (which says so) and not as a run that timed out.
*/
const ENSURE_TIMEOUT_MS = 1e4;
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
/**
* What to tell the person once about a link that is not simply there, ready to draw: its words
* name paths a repository chose, so they have no control character.
*/
const noticeText = (e) => {
	const text = noticeOf(e);
	return text === void 0 ? void 0 : clean(text);
};

// src/agy/hook.ts
/**
* Antigravity `SessionStart` hook for `notes`.
* Links `.agents/store` in the session's checkout and injects `CONTEXT` when shared.
*/
async function main() {
	const input = await readHookStdin();
	if (!input) return writeHookStdout({});
	const cwd = hookCwd(input);
	if (!cwd) return writeHookStdout({});
	const ensured = await ensureAt(nodeHost(), cwd, storeRoot(process.env)).catch(() => void 0);
	if (!ensured) return writeHookStdout({});
	const notice = noticeText(ensured);
	if (isShared(ensured)) return writeHookStdout({ injectSteps: [systemMessageStep(CONTEXT, notice ? `notes: ${notice}` : void 0)] });
	if (notice) return writeHookStdout({ injectSteps: [systemMessageStep("", `notes: ${notice}`)] });
	return writeHookStdout({});
}
runHook(main);

export {  };