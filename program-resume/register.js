import { atom, read, update } from "claude-code";

// src/lib/host.ts
/**
* What the mod has to learn about the process it runs in, which the mods API does not say: Claude
* Code's pid, and the command it was started with.
*
* A launcher that starts Claude Code with flags of its own, or under another name, states the
* command as typed in `CLAUDE_PROGRAM_RESUME_ARGV`; without one it is read back from the process.
*/
/** A launcher's own name and the words typed after it, as a JSON array of strings. */
const ARGV_ENV = "CLAUDE_PROGRAM_RESUME_ARGV";
/** Where Claude Code keeps its sessions when it is not `~/.claude`: the terminal resumes without it. */
const CONFIG_ENV = "CLAUDE_CONFIG_DIR";
/**
* One `sh` run by the mod, whose parent is Claude Code itself: its pid, then its command line.
* Linux keeps the arguments apart (`/proc/<pid>/cmdline`, NUL between them, read as hex so no byte
* is lost); elsewhere `ps` joins them with spaces.
*/
const PROBE = [
	"sh",
	"-c",
	"echo \"$PPID\"; if [ -r \"/proc/$PPID/cmdline\" ]; then echo proc; od -An -v -tx1 \"/proc/$PPID/cmdline\"; else echo ps; ps -o args= -p \"$PPID\"; fi"
];
/** The probe's output as a host, or undefined when it is not the probe's. */
function parseProbe(stdout) {
	const [first = "", kind, ...rest] = stdout.split("\n");
	if (!/^[1-9][0-9]*$/.test(first)) return void 0;
	const pid = Number(first);
	if (kind === "proc") {
		const hex = rest.join(" ").trim();
		const pairs = hex === "" ? [] : hex.split(/\s+/);
		if (pairs.some((pair) => !/^[0-9a-f]{2}$/i.test(pair))) return void 0;
		const bytes = pairs.map((pair) => Number.parseInt(pair, 16));
		if (bytes.length === 0) return {
			pid,
			args: { unknown: "the command line of Claude Code is empty" }
		};
		if (bytes.at(-1) !== 0) return void 0;
		let text;
		try {
			text = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
		} catch {
			return {
				pid,
				args: { unknown: "an argument Claude Code was started with is not valid UTF-8" }
			};
		}
		const argv = text.split("\0").slice(0, -1);
		if (argv.length === 0) return {
			pid,
			args: { unknown: "the command line of Claude Code is empty" }
		};
		return {
			pid,
			args: argv.slice(1)
		};
	}
	if (kind === "ps") {
		const line = rest.join("\n").trim();
		if (line === "") return {
			pid,
			args: { unknown: "the command line of Claude Code could not be read" }
		};
		return /\s/.test(line) ? {
			pid,
			args: { unknown: `the flags Claude Code was started with cannot be read back on this system (a launcher can state them in \`${ARGV_ENV}\`)` }
		} : {
			pid,
			args: []
		};
	}
}
/**
* The command Claude Code was started with, as typed: a launcher's statement first, else `claude`
* and the process's own arguments.
*/
function launchOf(env, host) {
	if (env.argv) {
		let stated;
		try {
			stated = JSON.parse(env.argv);
		} catch {
			stated = void 0;
		}
		if (!Array.isArray(stated) || stated.length === 0 || !stated.every((word) => typeof word === "string")) return { refused: `\`${ARGV_ENV}\` is not a JSON array of strings` };
		return { launch: stated };
	}
	if (env.configDir) return { refused: `\`${CONFIG_ENV}\` is set, and no launcher states the command in \`${ARGV_ENV}\`` };
	if (!Array.isArray(host.args)) return { refused: host.args.unknown };
	return { launch: ["claude", ...host.args] };
}
/** The folder Claude Code files a directory's sessions under: every other character a dash. */
const projectFolder = (dir) => dir.replace(/[^A-Za-z0-9]/g, "-");
/**
* The directory to resume a session in: the one its transcript is filed under, of the one it
* started in and the one Claude Code was started in. A session that moved into a worktree is
* still filed where it began.
*/
function resumeDir(session, startDir) {
	const folder = session.transcript?.split("/").at(-2);
	if (folder === void 0) return session.cwd;
	return [session.cwd, startDir].find((dir) => projectFolder(dir) === folder) ?? session.cwd;
}

// src/lib/command.ts
const table = (arity, keep, names) => names.map((name) => [name, {
	arity,
	keep
}]);
const FLAGS = new Map([
	...table("flag", true, [
		"--allow-account-switch",
		"--allow-dangerously-skip-permissions",
		"--ax-screen-reader",
		"--bare",
		"--brief",
		"--chrome",
		"--dangerously-skip-permissions",
		"--disable-slash-commands",
		"--exclude-dynamic-system-prompt-sections",
		"--ide",
		"--no-chrome",
		"--restricted",
		"--safe-mode",
		"--strict-mcp-config",
		"--verbose"
	]),
	...table("value", true, [
		"--agent",
		"--agents",
		"--append-system-prompt",
		"--append-system-prompt-file",
		"--autocompact",
		"--debug-file",
		"--effort",
		"--fallback-model",
		"--model",
		"--permission-mode",
		"--plugin-dir",
		"--plugin-url",
		"--remote-control-session-name-prefix",
		"--setting-sources",
		"--settings",
		"--system-prompt",
		"--system-prompt-file",
		"--system-prompt-snapshot"
	]),
	...table("optional", true, [
		"-d",
		"--debug",
		"--prompt-suggestions",
		"--remote-control"
	]),
	...table("many", true, [
		"--add-dir",
		"--allowedTools",
		"--allowed-tools",
		"--betas",
		"--disallowedTools",
		"--disallowed-tools",
		"--mcp-config",
		"--tools"
	]),
	...table("flag", false, [
		"-c",
		"--continue",
		"--fork-session"
	]),
	...table("value", false, [
		"--session-id",
		"-n",
		"--name"
	]),
	...table("optional", false, [
		"-r",
		"--resume",
		"--from-pr"
	])
]);
/**
* Flags that start something a resume cannot repeat: another place to run (a worktree, the cloud,
* the background, Desktop) or a run with no person at it.
*/
const ELSEWHERE = /* @__PURE__ */ new Set([
	"--bg",
	"--background",
	"--cloud",
	"--desktop",
	"--environment",
	"--file",
	"--teleport",
	"--tmux",
	"-w",
	"--worktree",
	"-p",
	"--print"
]);
const isFlag = (word) => word !== void 0 && word.startsWith("-") && word !== "-";
/**
* The resume command for a session, from the launch as typed: the program's name, then its words.
*/
function resumeCommand(launch, sessionId) {
	const [program, ...words] = launch;
	if (program === void 0) return { refused: "the command Claude Code was started with is empty" };
	const kept = [];
	for (let i = 0; i < words.length; i++) {
		const word = words[i];
		if (word === "--") break;
		if (!isFlag(word)) continue;
		const eq = word.startsWith("--") ? word.indexOf("=") : -1;
		const name = eq < 0 ? word : word.slice(0, eq);
		if (ELSEWHERE.has(name)) return { refused: `Claude Code was started with \`${name}\`, which a resume cannot repeat` };
		const flag = FLAGS.get(name);
		if (!flag) return { refused: `what \`${name}\` takes is not known to this plugin` };
		const taken = [word];
		const next = words[i + 1];
		if (eq >= 0) {
			if (flag.arity === "flag") return { refused: `\`${name}\` was given a value` };
			if (flag.arity === "many" && next !== void 0 && !isFlag(next) && next !== "--") return { refused: `what follows \`${word}\` cannot be told from a prompt` };
		} else if (flag.arity === "value") {
			if (next === void 0) return { refused: `\`${name}\` has no value` };
			taken.push(next);
		} else if (flag.arity === "optional") {
			if (next !== void 0 && !isFlag(next) && next !== "--") taken.push(next);
		} else if (flag.arity === "many") {
			for (let j = i + 1; j < words.length; j++) {
				const value = words[j];
				if (isFlag(value) || value === "--") break;
				taken.push(value);
			}
			if (taken.length === 1) return { refused: `\`${name}\` has no value` };
		}
		i += taken.length - 1;
		if (flag.keep) kept.push(...taken);
	}
	return {
		argv: [
			program,
			"--resume",
			sessionId,
			...kept
		],
		carried: kept.length
	};
}
/** One word as a shell would need it typed, for showing a command to a person. */
const quoted = (word) => /^[A-Za-z0-9_/.:=@%+,-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
/** A command as one line a person can read, and paste. */
const shown = (argv) => argv.map(quoted).join(" ");

// src/lib/report.ts
/** What every terminal accepts: a longer report, or one with more arguments, may be ignored. */
const MAX_BYTES = 2048;
const MAX_ARGV = 64;
/** What a sequence holds beside its body: `ESC ] 7577 ;`, `:mac=` and its 64 characters, `ESC \`. */
const FRAME = 78;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Standard base64 of the text's UTF-8 bytes, padded. */
function base64(text) {
	const bytes = new TextEncoder().encode(text);
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		const a = bytes[i] ?? 0;
		const b = bytes[i + 1];
		const c = bytes[i + 2];
		out += BASE64[a >> 2];
		out += BASE64[(a & 3) << 4 | (b ?? 0) >> 4];
		out += b === void 0 ? "=" : BASE64[(b & 15) << 2 | (c ?? 0) >> 6];
		out += c === void 0 ? "=" : BASE64[c & 63];
	}
	return out;
}
const isText = (s) => !CONTROL.test(s) && !LONE_SURROGATE.test(s);
/** A command name the terminal looks up on `PATH`: no path separator, no drive, no leading dash. */
const isBareName = (s) => s !== "" && s !== "." && s !== ".." && !/[/\\]/.test(s) && !/^[A-Za-z]:/.test(s) && s[0] !== "-";
/**
* Why the protocol cannot carry this command, if it cannot: a program then says nothing, or
* clears, so an earlier command is not resumed in its place.
*/
function unreportable(command) {
	const [program] = command.argv;
	if (program === void 0) return "there is no command";
	if (!isBareName(program) && !program.startsWith("/")) return `\`${program}\` is neither a command name nor an absolute path`;
	if (command.argv.length > MAX_ARGV) return `the command has more than ${MAX_ARGV} arguments`;
	if (!command.argv.every(isText)) return "an argument holds a control character or text that is not valid Unicode";
	if (command.cwd !== void 0 && (!command.cwd.startsWith("/") || !isText(command.cwd))) return `\`${command.cwd}\` is not an absolute path the report can carry`;
	if (body({
		pid: 0xffffffff,
		time: 9999999999
	}, command).length + FRAME > MAX_BYTES) return "the command is longer than every terminal has to accept";
}
/** Everything of a report before its mac: what the terminal hashes with the token. */
function body(owner, what) {
	const head = `pid=${owner.pid}:time=${owner.time}`;
	if (what === "clear") return `${head}:clear=1`;
	const cwd = what.cwd === void 0 ? "" : `:cwd=${base64(what.cwd)}`;
	return `${head}:argv=${what.argv.map(base64).join(",")}${cwd}`;
}
/** The mac of a body: SHA-256 of the body, a colon and the token, as 64 hex characters. */
async function mac(reportBody, token) {
	const bytes = new TextEncoder().encode(`${reportBody}:${token}`);
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
	return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}
/** The whole sequence for the terminal. Its body is ASCII: a character is a byte. */
async function sequence(owner, what, token) {
	const reportBody = body(owner, what);
	return `\x1b]7577;${reportBody}:mac=${await mac(reportBody, token)}\x1b\\`;
}

// src/lib/plan.ts
/**
* What the terminal should hold for a session, and what `/program-resume` says about it.
*
* Every reason reads after "because": it is what the command prints when nothing is reported.
*/
/** The command the terminal should hold for this session, or why it should hold none. */
function want(process, session) {
	if (process.silent) return { nothing: process.silent };
	if ("refused" in process.launch) return { nothing: process.launch.refused };
	if (!session) return { nothing: "the session is not known yet" };
	if (!session.hasMessages) return { nothing: "the session has no messages yet" };
	const resume = resumeCommand(process.launch.launch, session.id);
	if ("refused" in resume) return { nothing: resume.refused };
	const cwd = resumeDir(session, process.startDir);
	if (cwd !== process.startDir && resume.carried > 0) return { nothing: `the session belongs to ${cwd}, and the flags Claude Code was started with were typed in ${process.startDir}` };
	const command = {
		argv: resume.argv,
		cwd
	};
	const why = unreportable(command);
	return why ? { nothing: why } : { command };
}
function sameCommand(a, b) {
	if (a === b) return true;
	if (!a || !b) return false;
	if (a.cwd !== b.cwd) return false;
	if (a.argv.length !== b.argv.length) return false;
	return a.argv.every((word, i) => word === b.argv[i]);
}
/**
* Text as a markdown code span, which the transcript sets as it was typed: a `*` in a flag stays a
* `*`. The fence is one backtick longer than any run of them inside.
*/
function code(text) {
	const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
	const fence = "`".repeat(longest + 1);
	const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
	return `${fence}${pad}${text}${pad}${fence}`;
}
/**
* What `/program-resume` prints, as the markdown the transcript renders: the command the terminal
* holds, or why it holds none. Claude Code puts the plugin's name before it.
*/
function describe(state) {
	const warning = state.exposed ? `\n\nThe terminal's token could not be taken out of the environment, so what Claude Code starts can report a command of its own: ${state.exposed}` : "";
	if (state.failed) return `The report could not be written: ${state.failed}${warning}`;
	if (state.sent) {
		const where = state.sent.cwd === void 0 ? "" : `\n  in ${code(state.sent.cwd)}`;
		return `The terminal was told how to bring this session back.\n  ${code(shown(state.sent.argv))}${where}${warning}`;
	}
	return `Nothing is reported, because ${state.nothing ?? "the session is not known yet"}.${warning}`;
}

// src/claude.ts
/**
* The Claude Code mod of program-resume: it tells the terminal which command brings the session
* back (the Program Resume Protocol, OSC 7577), and takes that back when the session is over.
*
* A terminal that resumes programs puts a token in `OSC7577_TOKEN`. The mod takes it out of the
* environment at its first event (an MCP server about to start, a session starting), so nothing
* Claude Code starts can register a command of its own, and signs each report with it. A report is
* written once the session holds a message, again when the session changes (`/clear`, `/resume`,
* `/branch`), and cleared when the person quits. When the terminal goes away, or Claude Code is
* told to stop, the record is left: that is when it is needed.
*
* What to report, and why not, is `lib/`'s; this file learns the facts and does the writing.
*/
const COMMAND = "program-resume";
const memoAtom = atom({
	plugin: "program-resume",
	key: "memo"
}, null);
const liveAtom = atom({
	plugin: "program-resume",
	key: "live"
}, null);
let memo;
let live;
/**
* Whether the session is still to get its first message. Only then does a kept row cost a look at
* the transcript: `session.append` fires for every row of every conversation.
*/
let isWaiting = false;
/** The sync under way, and whether something changed since it read the session. */
let syncing;
let isStale = false;
/** The env-take under way, so overlapping startup hooks share one read-and-unset. */
let taking;
/** What was taken out of the environment, until the process is learned. Held nowhere else. */
let taken;
const NO_SESSION = {
	session: null,
	sent: null,
	failed: null
};
/**
* Fills in what a reload dropped. The events of a start overlap, and another may have learned the
* process or the session while this one read: each is set only if it is still missing then.
* `x ??= await y` looks before it waits, and would put nothing over what the other learned.
*/
async function recallState($) {
	if (memo && live) return;
	const [keptMemo, keptLive] = [await read($, memoAtom), await read($, liveAtom)];
	memo ??= keptMemo ?? void 0;
	live ??= keptLive ?? void 0;
}
async function keepState($) {
	const kept = {
		memo,
		live
	};
	if (kept.memo) await update($, memoAtom, () => kept.memo ?? null);
	if (kept.live) await update($, liveAtom, () => kept.live ?? null);
}
const wantOf = (m, l) => want({
	silent: m.silent ?? void 0,
	launch: m.launch,
	startDir: m.startDir
}, l?.session ?? void 0);
/** Why this process reports nothing whatever its session, if so. */
async function silenceOf($, e, token) {
	if (!e.isInteractive || e.surface !== "terminal") return "this is not an interactive terminal session";
	if (token === null) return "the terminal offers no program resume (`OSC7577_TOKEN` is not set)";
	if (await $.env.get("TMUX")) return "tmux does not pass the report on to the terminal";
	if (await $.env.get("STY")) return "screen does not pass the report on to the terminal";
	return null;
}
/**
* Takes out of the environment what is about this process alone, wherever it is found there: at
* the start, and after the mod put it back for a restart that did not come. Whatever Claude Code
* starts from here on (a Bash command, a hook, an MCP server) inherits neither.
*
* The terminal's token: a child that kept it could register a command the terminal later runs with
* the person's full rights. The launcher's statement: a Claude Code started further down, in a
* terminal of its own, would report this one's command.
*/
async function takeFromEnvOnce($) {
	await recallState($);
	const token = await $.env.get("OSC7577_TOKEN") || null;
	const stated = await $.env.get("CLAUDE_PROGRAM_RESUME_ARGV") || null;
	if (!memo) taken = {
		token: token ?? taken?.token ?? null,
		exposed: taken?.exposed ?? null,
		stated: stated ?? taken?.stated ?? null
	};
	let exposed = null;
	if (token !== null) exposed = (await $.env.set("OSC7577_TOKEN", void 0).catch((error) => ({ deny: String(error) }))).deny ?? null;
	if (stated !== null) await $.env.set("CLAUDE_PROGRAM_RESUME_ARGV", void 0).catch(() => void 0);
	if (memo) {
		if (token !== null) memo = {
			...memo,
			exposed
		};
		return;
	}
	taken = {
		token: token ?? taken?.token ?? null,
		exposed: token === null ? taken?.exposed ?? null : exposed,
		stated: stated ?? taken?.stated ?? null
	};
}
function takeFromEnv($) {
	if (taking) return taking;
	const run = takeFromEnvOnce($).finally(() => {
		if (taking === run) taking = void 0;
	});
	taking = run;
	return run;
}
/** Puts back what the mod took: for a Claude Code that starts itself again, and a mod turned off. */
async function putBackEnv($) {
	if (memo?.token) await $.env.set("OSC7577_TOKEN", memo.token).catch(() => void 0);
	if (memo?.stated) await $.env.set("CLAUDE_PROGRAM_RESUME_ARGV", memo.stated).catch(() => void 0);
}
/** What the process is: learned once, since none of it changes while Claude Code runs. */
async function learnProcess($, e) {
	await takeFromEnv($);
	if (memo) return;
	const { token, exposed, stated } = taken ?? {
		token: null,
		exposed: null,
		stated: null
	};
	const silent = await silenceOf($, e, token);
	let pid = null;
	let launch = { refused: "the pid of Claude Code could not be read" };
	if (silent === null) {
		const probe = await $.process.run([...PROBE], { timeoutMs: 5e3 }).catch(() => void 0);
		const host = probe?.exitCode === 0 ? parseProbe(probe.stdout) : void 0;
		if (host) {
			pid = host.pid;
			launch = launchOf({
				argv: stated ?? void 0,
				configDir: await $.env.get("CLAUDE_CONFIG_DIR")
			}, host);
		}
	}
	memo = {
		token,
		exposed,
		stated,
		silent,
		pid,
		launch,
		startDir: e.cwd
	};
	taken = void 0;
}
/** Writes one report to the terminal Claude Code runs in, and remembers what it now holds. */
async function writeReport($, what) {
	if (!memo || memo.token === null || memo.pid === null) return;
	const time = Math.floor(await $.clock.now() / 1e3);
	const bytes = await sequence({
		pid: memo.pid,
		time
	}, what, memo.token);
	const run = await $.process.run([
		"sh",
		"-c",
		"cat > /dev/tty"
	], {
		stdin: bytes,
		timeoutMs: 1e3
	}).catch((error) => ({
		exitCode: -1,
		stderr: String(error)
	}));
	const sent = what === "clear" ? null : {
		argv: [...what.argv],
		cwd: what.cwd
	};
	live = run.exitCode === 0 ? {
		...live ?? NO_SESSION,
		sent,
		failed: null
	} : {
		...live ?? NO_SESSION,
		failed: run.stderr.trim() || `sh exited with ${run.exitCode}`
	};
	$.ui.log(`program-resume: ${what === "clear" ? "clear" : "report"} ${run.exitCode === 0 ? "written" : `failed: ${live.failed}`}`, { to: "debug" });
}
/** Brings the terminal's record in line with the session: a report when it changed, a clear when it ended. */
async function syncOnce($) {
	if (!memo || !live) return;
	const wanted = wantOf(memo, live);
	if ("command" in wanted) {
		if (!sameCommand(live.sent, wanted.command)) await writeReport($, wanted.command);
	} else if (live.sent) await writeReport($, "clear");
	isWaiting = memo.silent === null && live.session !== null && !live.session.hasMessages;
	await keepState($);
}
async function syncUntilSettled($) {
	try {
		do {
			isStale = false;
			await syncOnce($);
		} while (isStale);
	} finally {
		syncing = void 0;
	}
}
/**
* One sync at a time. Two events that meet (a session starting, and the process learning what it
* is) would each find nothing sent and write the same report; the second joins the first, which
* goes round once more for what changed meanwhile.
*/
function syncRecord($) {
	if (syncing) isStale = true;
	else syncing = syncUntilSettled($);
	return syncing;
}
/** A session started, or took the place of another: which one, and whether it can be resumed yet. */
async function noteSession($, e) {
	await recallState($);
	const before = live?.session;
	const isSame = before?.id === e.session_id;
	const hasMessages = isSame && before.hasMessages || await $.fs.exists(e.transcript_path).catch(() => false);
	live = {
		...live ?? NO_SESSION,
		failed: isSame ? live?.failed ?? null : null,
		session: {
			id: e.session_id,
			cwd: isSame ? before.cwd : e.cwd,
			transcript: e.transcript_path,
			hasMessages
		}
	};
	await syncRecord($);
}
/** A row was kept while the session had no message: it may be the one that makes it resumable. */
async function noteRow($, door) {
	const session = live?.session;
	if (!live || !session || session.hasMessages) {
		isWaiting = false;
		return;
	}
	if (!(session.transcript ? await $.fs.exists(session.transcript).catch(() => false) : door === "prompt" || door === "command")) return;
	live = {
		...live,
		session: {
			...session,
			hasMessages: true
		}
	};
	await syncRecord($);
}
const register = (on) => {
	on("session.start", async ($, e, next) => {
		await learnProcess($, e);
		const started = await next(e);
		await $.command.register({
			name: COMMAND,
			description: "Show the command the terminal was given to bring this session back",
			immediate: true,
			isTerminalOnly: true
		}).catch((error) => $.ui.log(`program-resume: /${COMMAND} not registered: ${String(error)}`, { to: "debug" }));
		if (!live) {
			const id = await $.session.id();
			live ??= {
				...NO_SESSION,
				session: {
					id,
					cwd: e.cwd,
					hasMessages: false
				}
			};
		}
		await syncRecord($);
		return started;
	});
	on("classic.SessionStart", async ($, e, next) => {
		await takeFromEnv($);
		const result = await next(e);
		await noteSession($, e);
		return result;
	});
	on("mcp.connect", async ($, e, next) => {
		await takeFromEnv($);
		return next(e);
	});
	on("session.append", async ($, e, next) => {
		const stored = await next(e);
		if (isWaiting && e.agentId === void 0 && (e.message.type === "user" || e.message.type === "assistant")) await noteRow($, e.door);
		return stored;
	});
	on("session.end", async ($, e, next) => {
		await taking?.catch(() => void 0);
		await recallState($);
		await syncing?.catch(() => void 0);
		const shouldPutBack = e.reason === "other" || e.reason === "unload";
		if (e.reason !== "other") {
			if (live?.sent) await writeReport($, "clear");
			if (e.reason === "clear" || e.reason === "resume") {
				live = {
					...NO_SESSION,
					sent: live?.sent ?? null
				};
				isWaiting = false;
			}
			await keepState($);
		}
		const result = await next(e);
		if (shouldPutBack) await putBackEnv($);
		return result;
	});
	on("command.run", { command: COMMAND }, async ($) => {
		await recallState($);
		const wanted = memo ? wantOf(memo, live) : void 0;
		return {
			text: describe({
				sent: live?.sent ?? null,
				nothing: wanted && "nothing" in wanted ? wanted.nothing : void 0,
				failed: live?.failed ?? void 0,
				exposed: memo?.exposed ?? void 0
			}),
			isTextDisplayOnly: true
		};
	}).catch((_$, _e, next) => ({ text: `program-resume: ${String(next.error)}` }));
};

export { register };