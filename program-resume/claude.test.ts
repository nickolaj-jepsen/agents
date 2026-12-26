import { expect, mock, test } from "claude-code/testing";

// src/claude.test.ts
const TOKEN = "dummy-token-replace-me";
const CWD = "/home/u/src/app";
const PID = 4242;
const FIRST = "6f1c2a9e-3b4d-4c5e-8f70-112233445566";
const SECOND = "0a1b2c3d-4e5f-4a6b-8c7d-99aabbccddee";
const THIRD = "11112222-3333-4444-5555-666677778888";
const transcriptOf = (id) => `/home/u/.claude/projects/-home-u-src-app/${id}.jsonl`;
const RUN = {
	origin: { kind: "composer" },
	presentation: {
		isFullscreen: true,
		columns: 160
	},
	args: ""
};
const hex = (text) => [...text].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join(" ");
const decoded = (part) => atob(part);
/** A report as the terminal reads it: framed, and its fields by name. */
function fields(bytes) {
	const framed = /^\x1b\]7577;(.*)\x1b\\$/.exec(bytes);
	if (!framed) throw new Error(`not a report: ${JSON.stringify(bytes)}`);
	return Object.fromEntries((framed[1] ?? "").split(":").map((pair) => {
		const at = pair.indexOf("=");
		return [pair.slice(0, at), pair.slice(at + 1)];
	}));
}
const argvOf = (report) => report?.argv?.split(",").map(decoded);
/**
* A terminal that resumes programs, and the Claude Code started in it: `claude` and `args`, in
* `CWD`. `env` is what the session's environment holds beside the token.
*/
function world(on, opts = {}) {
	const w = {
		env: {
			OSC7577_TOKEN: TOKEN,
			...opts.env
		},
		reports: [],
		files: /* @__PURE__ */ new Set(),
		handed: [],
		logs: [],
		clock: mock.clock(on, { now: 17955432e5 })
	};
	on("env.get", (_, e) => ({ value: w.env[e.name] }));
	on("env.set", async (_, e) => {
		if (opts.denyUnset && e.value === void 0) return { value: { deny: opts.denyUnset } };
		if (e.value === void 0) delete w.env[e.name];
		else w.env[e.name] = e.value;
		await opts.afterEnvSet?.(e);
		return { value: {} };
	});
	on("fs.exists", (_, e) => ({ value: w.files.has(e.path) }));
	on("command.register", (_, e) => ({ value: { command: e.name } }));
	on("session.id", () => ({ value: FIRST }));
	on("process.run", (_, e) => {
		const answer = (stdout, exitCode = 0, stderr = "") => ({ value: {
			exitCode,
			stdout,
			stderr,
			isStdoutTruncated: false,
			isStderrTruncated: false
		} });
		w.handed.push("OSC7577_TOKEN" in w.env);
		if (e.argv[2] === "cat > /dev/tty") {
			if (w.ttyError) return answer("", 1, w.ttyError);
			w.reports.push(fields(String(e.init?.stdin)));
			return answer("");
		}
		if (opts.probeExitCode !== void 0 || opts.probeStdout !== void 0) return answer(opts.probeStdout ?? "", opts.probeExitCode ?? 0);
		const line = ["/opt/claude/bin/claude", ...opts.args ?? []].map((a) => `${a}\0`).join("");
		return answer(`${PID}\nproc\n ${hex(line)}\n`);
	});
	on("session.start", (_, e) => {
		opts.atStart?.(w);
		return { cwd: e.cwd };
	});
	on("classic.SessionStart", () => {
		opts.atClassicStart?.(w);
		return {};
	});
	on("session.end", (_, e) => {
		opts.atEnd?.(w);
		return { sessionId: e.sessionId };
	});
	on("ui.log", (_, e) => {
		w.logs.push(e.text);
		return { value: void 0 };
	});
	return w;
}
const start = ($, surface = "terminal", isInteractive = true) => $.session.start({
	cwd: CWD,
	surface,
	isInteractive
});
/** A session begins, or takes the place of the one before. */
const begin = ($, id, source = "startup") => $.classic.SessionStart({
	source,
	session_id: id,
	transcript_path: transcriptOf(id),
	cwd: CWD
});
/** The person's prompt is stored, which is what makes the session one a resume can find. */
async function prompt($, w, id) {
	w.files.add(transcriptOf(id));
	await $.session.append({
		message: {
			type: "user",
			role: "user",
			content: [{
				type: "text",
				text: "hello"
			}]
		},
		door: "prompt",
		origin: { kind: "composer" },
		uuid: `row-${w.files.size}-${w.reports.length}`
	});
}
/** The first session ends: the person quit, or cleared, or the terminal went away. */
const end = ($, reason) => $.session.end({
	reason,
	sessionId: FIRST,
	resume: { id: FIRST }
});
const status = async ($) => {
	return (await $.command.run({
		...RUN,
		command: "program-resume"
	}))?.text ?? "";
};
test("nothing is written until the session holds a message; then the resume command is", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	expect(w.reports).toEqual([]);
	expect(await status($)).toBe("Nothing is reported, because the session has no messages yet.");
	await prompt($, w, FIRST);
	expect(w.reports).toHaveLength(1);
	const [report] = w.reports;
	expect(argvOf(report)).toEqual([
		"claude",
		"--resume",
		FIRST
	]);
	expect(decoded(report?.cwd ?? "")).toBe(CWD);
	expect(report?.pid).toBe(String(PID));
	expect(report?.time).toBe("1795543200");
	expect(report?.mac).toMatch(/^[0-9a-f]{64}$/);
	expect(await status($)).toBe(`The terminal was told how to bring this session back.\n  \`claude --resume ${FIRST}\`\n  in \`${CWD}\``);
});
test("events of a start that overlap do not wipe what each other learned", async ($, on) => {
	const w = world(on);
	let release = () => {};
	const held = new Promise((resolve) => release = resolve);
	let looks = 0;
	on("state.get", { plugin: "program-resume" }, async (_, e, next) => {
		const kept = await next(e);
		if (looks++ === 0) await held;
		return kept;
	});
	const asking = status($);
	await start($);
	await begin($, FIRST);
	release();
	await asking;
	await prompt($, w, FIRST);
	expect(w.reports).toHaveLength(1);
	expect(argvOf(w.reports[0])).toEqual([
		"claude",
		"--resume",
		FIRST
	]);
});
test("the report is written once, however many rows follow", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	await prompt($, w, FIRST);
	await begin($, FIRST);
	expect(w.reports).toHaveLength(1);
});
test("a subagent's rows do not make the session resumable", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	w.files.add(transcriptOf(FIRST));
	await $.session.append({
		message: {
			type: "user",
			role: "user",
			content: [{
				type: "text",
				text: "task"
			}]
		},
		door: "prompt",
		origin: { kind: "composer" },
		uuid: "row-agent",
		agentId: "agent-1"
	});
	expect(w.reports).toEqual([]);
});
test("a local system notice (such as /program-resume itself) does not make an empty session resumable", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	w.files.add(transcriptOf(FIRST));
	await $.session.append({
		message: {
			type: "system",
			name: "local_command",
			content: [{
				type: "text",
				text: "<command-name>/program-resume</command-name>"
			}]
		},
		door: "notice",
		origin: { kind: "composer" },
		uuid: "row-local-cmd"
	});
	expect(w.reports).toEqual([]);
	expect(await status($)).toBe("Nothing is reported, because the session has no messages yet.");
});
test("the token leaves the environment before anything else starts, and is not in what the mod runs", async ($, on) => {
	let atStart = "not asked";
	const w = world(on, { atStart: (at) => atStart = at.env.OSC7577_TOKEN });
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(atStart).toBeUndefined();
	expect(w.env.OSC7577_TOKEN).toBeUndefined();
	expect(w.reports).toHaveLength(1);
	expect(w.handed).toEqual([false, false]);
	expect(w.logs).toEqual(["program-resume: report written"]);
});
test("the person's own SessionStart hooks are started without the token", async ($, on) => {
	let hadToken;
	const w = world(on, { atClassicStart: (at) => hadToken = "OSC7577_TOKEN" in at.env });
	await begin($, FIRST);
	expect(hadToken).toBe(false);
	await start($);
	await prompt($, w, FIRST);
	expect(argvOf(w.reports[0])).toEqual([
		"claude",
		"--resume",
		FIRST
	]);
});
test("turned off, the mod puts the token back; turned on again, it takes it again", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	await end($, "unload");
	expect(w.reports[1]).toMatchObject({ clear: "1" });
	expect(w.env.OSC7577_TOKEN).toBe(TOKEN);
	await start($);
	expect(w.env.OSC7577_TOKEN).toBeUndefined();
	expect(argvOf(w.reports[2])).toEqual([
		"claude",
		"--resume",
		FIRST
	]);
});
test("the flags Claude Code was started with are carried, the prompt is not", async ($, on) => {
	const w = world(on, { args: [
		"--permission-mode",
		"plan",
		"explain this repo"
	] });
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(argvOf(w.reports[0])).toEqual([
		"claude",
		"--resume",
		FIRST,
		"--permission-mode",
		"plan"
	]);
});
test("a launcher's statement replaces what the process was started with", async ($, on) => {
	const w = world(on, {
		args: [
			"--settings",
			"/state/injected.json",
			"--model",
			"opus"
		],
		env: {
			CLAUDE_PROGRAM_RESUME_ARGV: "[\"claude-work\",\"--model\",\"opus\"]",
			CLAUDE_CONFIG_DIR: "/home/u/.claude-work"
		}
	});
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(argvOf(w.reports[0])).toEqual([
		"claude-work",
		"--resume",
		FIRST,
		"--model",
		"opus"
	]);
	expect(w.env.CLAUDE_PROGRAM_RESUME_ARGV).toBeUndefined();
	await end($, "other");
	expect(w.env).toMatchObject({
		OSC7577_TOKEN: TOKEN,
		CLAUDE_PROGRAM_RESUME_ARGV: "[\"claude-work\",\"--model\",\"opus\"]"
	});
});
test("another config folder with no launcher to name the command reports nothing", async ($, on) => {
	const w = world(on, { env: { CLAUDE_CONFIG_DIR: "/home/u/.claude-work" } });
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(await status($)).toMatch(/no launcher states the command/);
});
test("a flag the plugin does not know reports nothing, and says which", async ($, on) => {
	const w = world(on, { args: ["--frobnicate", "hard"] });
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(await status($)).toBe("Nothing is reported, because what `--frobnicate` takes is not known to this plugin.");
});
test("/clear takes the report back, and the next message reports the new session", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	await end($, "clear");
	expect(w.reports).toHaveLength(2);
	expect(w.reports[1]).toMatchObject({
		clear: "1",
		pid: String(PID)
	});
	expect(w.reports[1]?.argv).toBeUndefined();
	await begin($, SECOND, "clear");
	expect(w.reports).toHaveLength(2);
	await prompt($, w, SECOND);
	expect(argvOf(w.reports[2])).toEqual([
		"claude",
		"--resume",
		SECOND
	]);
});
test("/resume reports the session it opened at once: that one already holds messages", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	await end($, "resume");
	w.files.add(transcriptOf(SECOND));
	await begin($, SECOND, "resume");
	expect(w.reports).toHaveLength(3);
	expect(w.reports[1]).toMatchObject({ clear: "1" });
	expect(argvOf(w.reports[2])).toEqual([
		"claude",
		"--resume",
		SECOND
	]);
});
test("quitting takes the report back", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	await end($, "prompt_input_exit");
	expect(w.reports).toHaveLength(2);
	expect(w.reports[1]).toMatchObject({ clear: "1" });
	expect(w.env.OSC7577_TOKEN).toBeUndefined();
});
test("quitting a session that reported nothing writes nothing", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	await end($, "prompt_input_exit");
	expect(w.reports).toEqual([]);
});
test("a lost terminal leaves the report, and the token where a restart finds it", async ($, on) => {
	const w = world(on);
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	await end($, "other");
	expect(w.reports).toHaveLength(1);
	expect(w.env.OSC7577_TOKEN).toBe(TOKEN);
});
test("a terminal that offers no program resume: nothing is run or written", async ($, on) => {
	const w = world(on);
	delete w.env.OSC7577_TOKEN;
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.handed).toEqual([]);
	expect(await status($)).toBe("Nothing is reported, because the terminal offers no program resume (`OSC7577_TOKEN` is not set).");
});
test("inside tmux nothing is written, and the token is still taken away", async ($, on) => {
	const w = world(on, { env: { TMUX: "/tmp/tmux-1000/default,4242,0" } });
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(w.env.OSC7577_TOKEN).toBeUndefined();
	expect(await status($)).toMatch(/tmux does not pass the report on/);
});
test("a session that is not a person's terminal reports nothing", async ($, on) => {
	const w = world(on);
	await start($, "terminal", false);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(w.env.OSC7577_TOKEN).toBeUndefined();
	expect(await status($)).toMatch(/not an interactive terminal session/);
});
test("a write the terminal refuses is said, and tried again when the session changes", async ($, on) => {
	const w = world(on);
	w.ttyError = "sh: 1: cannot create /dev/tty: No such device or address";
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(await status($)).toBe("The report could not be written: sh: 1: cannot create /dev/tty: No such device or address");
	await end($, "prompt_input_exit");
	expect(w.reports).toEqual([]);
});
test("a token Claude Code will not unset is said, and the report still written", async ($, on) => {
	const w = world(on, { denyUnset: "held by the organization's settings" });
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toHaveLength(1);
	expect(await status($)).toMatch(/could not be taken out of the environment.*held by the organization's settings$/s);
});
test("overlapping startup hooks taking the token do not lose OSC7577_TOKEN", async ($, on) => {
	let releaseUnset = () => {};
	const heldUnset = new Promise((resolve) => releaseUnset = resolve);
	let paused = false;
	const w = world(on, { afterEnvSet: async (e) => {
		if (!paused && e.name === "OSC7577_TOKEN" && e.value === void 0) {
			paused = true;
			await heldUnset;
		}
	} });
	const first = begin($, FIRST);
	const second = start($);
	releaseUnset();
	await Promise.all([first, second]);
	await prompt($, w, FIRST);
	expect(w.reports).toHaveLength(1);
	expect(argvOf(w.reports[0])).toEqual([
		"claude",
		"--resume",
		FIRST
	]);
});
test("unload persists cleared live state so a reload re-reports cleanly", async ($, on) => {
	const w = world(on);
	let keptLive;
	on("state.set", { plugin: "program-resume" }, async (_, e, next) => {
		if (e.key === "live") keptLive = e.value;
		return next(e);
	});
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(keptLive).toMatchObject({ sent: {
		argv: [
			"claude",
			"--resume",
			FIRST
		],
		cwd: CWD
	} });
	await end($, "unload");
	expect(w.reports[1]).toMatchObject({ clear: "1" });
	expect(keptLive).toMatchObject({
		sent: null,
		failed: null
	});
});
test("downstream SessionEnd hooks do not observe the restored token or launcher argv", async ($, on) => {
	const observed = [];
	const w = world(on, {
		env: { CLAUDE_PROGRAM_RESUME_ARGV: "[\"claude-work\"]" },
		atEnd: (at) => {
			observed.push({
				token: "OSC7577_TOKEN" in at.env,
				argv: "CLAUDE_PROGRAM_RESUME_ARGV" in at.env
			});
		}
	});
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	await end($, "other");
	expect(observed[0]).toEqual({
		token: false,
		argv: false
	});
	expect(w.env.OSC7577_TOKEN).toBe(TOKEN);
	expect(w.env.CLAUDE_PROGRAM_RESUME_ARGV).toBe("[\"claude-work\"]");
	await start($);
	await end($, "unload");
	expect(observed[1]).toEqual({
		token: false,
		argv: false
	});
	expect(w.env.OSC7577_TOKEN).toBe(TOKEN);
	expect(w.env.CLAUDE_PROGRAM_RESUME_ARGV).toBe("[\"claude-work\"]");
});
test("a failed write or failed clear does not leak stale failure text into the next empty session", async ($, on) => {
	const w = world(on);
	w.ttyError = "sh: /dev/tty: No such device";
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(await status($)).toBe("The report could not be written: sh: /dev/tty: No such device");
	w.ttyError = void 0;
	await end($, "clear");
	await begin($, SECOND, "clear");
	expect(await status($)).toBe("Nothing is reported, because the session has no messages yet.");
	await prompt($, w, SECOND);
	expect(w.reports).toHaveLength(1);
	w.ttyError = "transient tty error";
	await end($, "clear");
	expect(w.reports).toHaveLength(1);
	w.ttyError = void 0;
	await begin($, THIRD, "clear");
	expect(w.reports).toHaveLength(2);
	expect(w.reports[1]).toMatchObject({ clear: "1" });
	expect(await status($)).toBe("Nothing is reported, because the session has no messages yet.");
});
test("enabled mid-session without classic.SessionStart reports on the next prompt", async ($, on) => {
	const w = world(on);
	await start($);
	expect(w.reports).toEqual([]);
	await $.session.append({
		message: {
			type: "user",
			role: "user",
			content: [{
				type: "text",
				text: "hello"
			}]
		},
		door: "prompt",
		origin: { kind: "composer" },
		uuid: "row-mid"
	});
	expect(w.reports).toHaveLength(1);
	expect(argvOf(w.reports[0])).toEqual([
		"claude",
		"--resume",
		FIRST
	]);
});
test("inside GNU screen or desktop surface nothing is written and the token is still stripped", async ($, on) => {
	const w = world(on, { env: { STY: "1234.pts-0.host" } });
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(w.env.OSC7577_TOKEN).toBeUndefined();
	expect(await status($)).toMatch(/screen does not pass the report on/);
});
test("desktop surface reports nothing and still strips the token", async ($, on) => {
	const w = world(on);
	await start($, "desktop", true);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(w.env.OSC7577_TOKEN).toBeUndefined();
	expect(await status($)).toMatch(/not an interactive terminal session/);
});
test("a failed process probe reports nothing and explains why", async ($, on) => {
	const w = world(on, {
		probeExitCode: 1,
		probeStdout: ""
	});
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(await status($)).toBe("Nothing is reported, because the pid of Claude Code could not be read.");
});
test("invalid UTF-8 in the process command line is refused at runtime", async ($, on) => {
	const w = world(on, { probeStdout: `${PID}\nproc\n 63 00 ff fe 00\n` });
	await start($);
	await begin($, FIRST);
	await prompt($, w, FIRST);
	expect(w.reports).toEqual([]);
	expect(await status($)).toBe("Nothing is reported, because an argument Claude Code was started with is not valid UTF-8.");
});
