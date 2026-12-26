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

export { opener as n, DETACH as t };