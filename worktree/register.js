// src/lib/wt.ts
/** How long `wt new` may take: it may fetch origin and copy `.worktreeinclude` paths. */
const WT_TIMEOUT = 12e4;
/** The folder `wt new` printed: its last line on stdout (its progress goes to stderr), absolute. */
const printedPath = (stdout) => {
	const path = stdout.trim().split("\n").at(-1)?.trim();
	return path && path.startsWith("/") ? path : void 0;
};
/**
* Opens the worktree `name` with `wt new <name> [base]` in `cwd`, then reads the branch the printed
* folder holds. The branch is compared with `name` as asked: `wt new feat/x` makes the folder
* `feat-x` on branch `feat/x`, which matches.
*/
async function newWorktree(run, { name, base, cwd }) {
	const init = (at) => ({
		...at ? { cwd: at } : {},
		timeoutMs: WT_TIMEOUT
	});
	const made = await run([
		"wt",
		"new",
		name,
		...base ? [base] : []
	], init(cwd));
	if (!made) return { failed: { stderr: "" } };
	if (made.exitCode !== 0) return { failed: {
		stderr: made.stderr.trim(),
		exitCode: made.exitCode
	} };
	const path = printedPath(made.stdout);
	if (!path) return { failed: { stderr: `wt printed no absolute path: ${made.stdout.trim() || "(nothing)"}` } };
	const head = await run([
		"git",
		"symbolic-ref",
		"--short",
		"HEAD"
	], init(path));
	const branch = head?.exitCode === 0 ? head.stdout.trim() : void 0;
	return branch === name ? { path } : { mismatch: {
		path,
		branch: branch || void 0
	} };
}
/**
* The repositories `wt list --json` printed, or undefined for output that is not that. A
* repository `wt` could not find (a `.wt-repo` naming one that was deleted) has no `main` and is
* left out.
*/
function parseList(stdout) {
	try {
		const repos = JSON.parse(stdout).repos;
		if (!Array.isArray(repos)) return void 0;
		return repos.filter((r) => typeof r?.main === "string" && Array.isArray(r.worktrees) && r.worktrees.every(Boolean));
	} catch {
		return;
	}
}
/** Nothing a release could lose: no uncommitted change, no wip commit, no commit outside the default branch. */
const holdsNothing = (r) => r.dirty === false && r.wip === false && (r.ahead === 0 || r.landed === true);
/**
* `git status --porcelain -z` as changes. A record is `XY path`, and a rename or a copy is
* followed by the name it came from: a rename is that name deleted and the new one added.
*/
function parseChanges(stdout) {
	const changes = [];
	const records = stdout.split("\0");
	for (let i = 0; i < records.length; i++) {
		const record = records[i];
		if (record.length < 4) continue;
		const x = record[0];
		const y = record[1];
		const path = record.slice(3);
		const moved = x === "R" || y === "R";
		const from = moved || x === "C" || y === "C" ? records[++i] : void 0;
		if (x === "?") changes.push({
			path,
			state: "untracked"
		});
		else if (x === "U" || y === "U" || x === y && (x === "A" || x === "D")) changes.push({
			path,
			state: "conflict"
		});
		else if (from !== void 0) {
			if (moved && from) changes.push({
				path: from,
				state: "deleted"
			});
			changes.push({
				path,
				state: "added"
			});
		} else if (x === "D" || y === "D") changes.push({
			path,
			state: "deleted"
		});
		else if (x === "A") changes.push({
			path,
			state: "added"
		});
		else changes.push({
			path,
			state: "modified"
		});
	}
	return changes;
}

// src/claude.ts
/**
* Whether a name can reach `wt` as its `name` argument and mean only that: every `/`-separated part
* made of letters, digits, `.`, `_` and `-`, none empty, `.` or `..`, and none starting with `-`.
* The engine promises the same of the names it hands a hook; this holds without that promise, so
* a name the model shaped is never read as an option (`--help`, `-h`) or split into a second
* argument (a space or a newline: the argv has no shell, but `wt` would still get a name that
* names no branch).
*/
const isPlainName = (name) => name.length > 0 && name.split("/").every((part) => /^[A-Za-z0-9._][A-Za-z0-9._-]*$/.test(part) && part !== "." && part !== "..");
/** Runs a program with an argv and no shell; a missing program or a timeout is a failure, not a throw. */
async function run($, argv, cwd) {
	try {
		const ran = await $.process.run(argv, {
			...cwd ? { cwd } : {},
			timeoutMs: WT_TIMEOUT
		});
		return ran.exitCode === 0 ? {
			ok: true,
			stdout: ran.stdout
		} : {
			ok: false,
			stderr: ran.stderr,
			exitCode: ran.exitCode
		};
	} catch {
		return {
			ok: false,
			stderr: ""
		};
	}
}
/** `run` in the shape the shared `wt` helper takes. */
const runOf = ($) => async (argv, init) => {
	try {
		return await $.process.run(argv, {
			...init,
			timeoutMs: init?.timeoutMs ?? 12e4
		});
	} catch {
		return;
	}
};
/** A whole commit id (SHA-1 or SHA-256), the only kind remembered or handed to `update-ref`. */
const isCommit = (id) => typeof id === "string" && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(id);
/**
* Opens the copy `name` with `wt new`, or the one already open under it. `head` starts a new branch
* from the commit `from` has checked out (`wt` resolves a base in the primary checkout, so `HEAD`
* would name that one's); `fresh` takes `wt`'s own default, the latest default branch. `wt` takes a
* base only for a new branch and refuses it for one already open or already there, which is the
* same copy asked for again: that copy is opened without one.
*
* `start` is the commit a branch `wt` made just now starts at, and only then: a branch that was
* already there may hold commits of its own, so a copy opened again has none.
*/
async function wtNew($, e) {
	let base;
	if (e.base === "head") {
		const head = await run($, [
			"git",
			"rev-parse",
			"--verify",
			"HEAD"
		], e.from);
		if (!head.ok) return void 0;
		base = head.stdout.trim();
		if (!/^[0-9a-f]{7,64}$/.test(base)) return void 0;
	}
	const ask = (withBase) => newWorktree(runOf($), {
		name: e.name,
		base: withBase,
		cwd: e.from
	});
	const made = await ask(base);
	if ("path" in made) return {
		path: made.path,
		start: isCommit(base) ? base : void 0
	};
	if (!base || !("failed" in made) || !made.failed.stderr.includes("a base applies only to a new branch")) return void 0;
	const opened = await ask();
	return "path" in opened ? {
		path: opened.path,
		start: void 0
	} : void 0;
}
/**
* Where the plugin's store keeps the commit a copy started at: under the copy's folder, links
* resolved, which one repository's copy holds at a time. The entry also names the branch, so a
* folder reused for another name (`feat/x` and `feat-x` share one) reads nothing.
*/
const startKey = (folder) => `start:${folder}`;
/** The commit the copy at `folder` on branch `name` started at, if this plugin made its branch. */
async function startOf($, folder, name) {
	try {
		const kept = await $.store.get(startKey(folder));
		return kept?.name === name && isCommit(kept.commit) ? kept.commit : void 0;
	} catch {
		return;
	}
}
/** Forgets a copy's start; a store that cannot be written leaves an entry the tip check still guards. */
async function forget($, folder) {
	try {
		await $.store.delete(startKey(folder));
	} catch {}
}
/**
* Reads `refs/heads/<name>` in the primary checkout: the commit it points at, `missing` only where
* git says there is no such branch (`--verify --quiet` exits 1), and undefined where it cannot tell.
*/
async function tipOf($, main, name) {
	const tip = await run($, [
		"git",
		"rev-parse",
		"--verify",
		"--quiet",
		`refs/heads/${name}`
	], main);
	if (!tip.ok) return tip.exitCode === 1 ? "missing" : void 0;
	const id = tip.stdout.trim();
	return isCommit(id) ? id : void 0;
}
/**
* Whether the branch never moved since it was made at `start`: its reflog is that one entry. A
* commit made and reset away leaves the tip at `start` again, and the reflog is its only way back.
*/
async function neverMoved($, main, name, start) {
	const log = await run($, [
		"git",
		"reflog",
		"show",
		"--format=%H",
		`refs/heads/${name}`
	], main);
	if (!log.ok) return false;
	const entries = log.stdout.split("\n").filter((line) => line.trim() !== "");
	return entries.length === 1 && entries[0].trim() === start;
}
/**
* Whether the copy on branch `name` holds nothing of its own though `wt` counts it ahead: it was
* made from a commit outside the default branch (a feature branch's HEAD), it is clean, it has no
* wip commit, its branch never moved from the commit it started at, and another local branch holds
* that commit, so deleting this one loses nothing.
*/
async function holdsOnlyItsStart($, main, row, start) {
	if (!start || row.dirty !== false || row.wip !== false || !row.branch) return false;
	if (await tipOf($, main, row.branch) !== start) return false;
	if (!await neverMoved($, main, row.branch, start)) return false;
	const holders = await run($, [
		"git",
		"for-each-ref",
		"--contains",
		start,
		"--format=%(refname)",
		"refs/heads"
	], main);
	return holders.ok && holders.stdout.split("\n").some((ref) => ref.trim() !== "" && ref.trim() !== `refs/heads/${row.branch}`);
}
/**
* What `wt list --json` printed, whatever it exited with: it prints every row it could read and
* then exits 1 when anything could not be inspected, which one stale repository under the root is
* enough for. A value it could not read is null in its row, and null is never read as safe to
* close. Undefined where `wt` is missing or printed no list (outside a repository).
*/
async function wtList($, flags, cwd) {
	try {
		const ran = await $.process.run([
			"wt",
			"list",
			"--json",
			...flags
		], {
			...cwd ? { cwd } : {},
			timeoutMs: WT_TIMEOUT
		});
		return parseList(ran.stdout);
	} catch {
		return;
	}
}
/** Where a path lands, links resolved; the path as spelled when it cannot be resolved. */
async function resolved($, path) {
	try {
		return (await $.fs.stat(path, { resolve: true })).realPath ?? path;
	} catch {
		return path;
	}
}
/**
* The copy Claude asked to release: the open row on the branch `name` (the row's own `name` is its
* folder's, `feat-login` for `feat/login`) whose folder is `path`, both resolved, as `wt` may spell
* the row's through a link. Never the primary checkout, never another repository's worktree or a
* person's own on the same branch name.
*/
async function findCopy($, repos, name, path) {
	const here = await resolved($, path);
	for (const repo of repos) for (const row of repo.worktrees) {
		if (!row.open || row.branch !== name || !row.path || row.path === repo.main) continue;
		if (await resolved($, row.path) === here) return {
			repo,
			row: {
				...row,
				path: row.path
			}
		};
	}
}
async function release($, e) {
	const repos = await wtList($, ["--all"]);
	if (!repos) return void 0;
	const folder = await resolved($, e.path);
	const found = await findCopy($, repos, e.name, e.path);
	if (!found) {
		if ((await run($, [
			"test",
			"-e",
			e.path
		])).ok) return void 0;
		await forget($, folder);
		return { isReleased: true };
	}
	const answer = await releaseRow($, e, found.repo, found.row, folder);
	if (answer.isReleased) await forget($, folder);
	return answer;
}
async function releaseRow($, e, repo, row, folder) {
	const start = holdsNothing(row) ? void 0 : await startOf($, folder, e.name);
	if (start && await holdsOnlyItsStart($, repo.main, row, start)) {
		const closed = await run($, [
			"wt",
			"close",
			"--",
			row.path
		], repo.main);
		if (!closed.ok) return { kept: `wt could not close ${e.name}: ${closed.stderr.trim() || "it failed"}` };
		if ((await run($, [
			"git",
			"update-ref",
			"--no-deref",
			"-d",
			`refs/heads/${e.name}`,
			start
		], repo.main)).ok || await tipOf($, repo.main, e.name) === "missing") return { isReleased: true };
		return {
			isReleased: true,
			note: `the branch ${e.name} is kept: wt new ${e.name} reopens it`
		};
	}
	if (holdsNothing(row)) {
		const closed = await run($, [
			"wt",
			"close",
			"--",
			row.path
		], repo.main);
		return closed.ok ? { isReleased: true } : { kept: `wt could not close ${e.name}: ${closed.stderr.trim() || "it failed"}` };
	}
	if (!e.isDiscard) return { kept: `${e.name} holds changes that were not discarded` };
	const closed = await run($, [
		"wt",
		"close",
		"--",
		row.path
	], repo.main);
	return closed.ok ? {
		isReleased: true,
		note: `wt new ${e.name} brings its changes back`
	} : { kept: `wt could not close ${e.name}: ${closed.stderr.trim() || "it failed"}` };
}
/**
* What a copy `wt` made holds, or undefined where the folder is not one (Claude's own worktree,
* a copy of another repository's `wt`): the uncommitted changes as git lists them, and the commits
* `wt` counts outside the default branch. It reads as holding nothing exactly where `release`
* closes it without a discard, so a copy that read clean is not then kept: nothing ahead or all
* of it landed, or still at the commit of the feature branch it started from. Anything `wt` or git
* could not read is unknown, which keeps the copy.
*/
async function status($, e) {
	const repos = await wtList($, ["."], e.path);
	const found = repos && await findCopy($, repos, e.name, e.path);
	if (!found) return void 0;
	const { repo, row } = found;
	const read = await run($, [
		"git",
		"status",
		"--porcelain",
		"-z",
		"--untracked-files=all"
	], row.path);
	if (!read.ok) return { unknown: `git could not read ${e.name}` };
	const changes = parseChanges(read.stdout);
	if (row.dirty === null || row.wip === null || row.ahead === null && row.landed !== true) return { unknown: `wt could not read ${e.name}` };
	if (holdsNothing(row)) return {
		changes,
		unpublished: 0
	};
	const start = await startOf($, await resolved($, e.path), e.name);
	if (await holdsOnlyItsStart($, repo.main, row, start)) return {
		changes,
		unpublished: 0
	};
	const ahead = row.landed === true ? 0 : row.ahead ?? 0;
	const unpublished = Math.max(ahead, row.wip ? 1 : 0);
	if (changes.length === 0 && unpublished === 0) return { unknown: `${e.name} is changing` };
	return {
		changes,
		unpublished
	};
}
const register = (on) => {
	on("vcs.isolate", async ($, e, next) => {
		if (!isPlainName(e.name)) return next(e);
		const made = await wtNew($, e);
		if (!made) return next(e);
		const { path, start } = made;
		if (start) {
			const entry = {
				name: e.name,
				commit: start
			};
			try {
				await $.store.set(startKey(await resolved($, path)), entry);
			} catch {}
		}
		return {
			path,
			vcs: "git",
			branch: e.name
		};
	});
	on("vcs.list", async ($, e, next) => {
		const theirs = await next(e);
		const repos = await wtList($, [], e.path);
		if (!repos) return theirs;
		const listed = new Set(theirs.map((copy) => copy.path));
		const ours = repos.flatMap((repo) => repo.worktrees.flatMap((r) => r.open && r.path && r.branch && !listed.has(r.path) ? [{
			path: r.path,
			vcs: "git",
			branch: r.branch
		}] : []));
		return [...theirs, ...ours];
	});
	on("vcs.status", async ($, e, next) => {
		const { name } = e;
		if (e.vcs !== "git" || !name || !isPlainName(name)) return next(e);
		return await status($, {
			...e,
			name
		}) ?? next(e);
	});
	on("vcs.release", async ($, e, next) => {
		if (e.vcs !== "git" || !isPlainName(e.name)) return next(e);
		return await release($, e) ?? next(e);
	});
};

export { register };