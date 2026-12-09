// What the notes plugin's lib asks of a harness (`Host` in gather.js), over what Herdr gives a mod:
// `exec` for a command, `readTextFile` for a note, and a listing with each file's time. Notes are
// local, so nothing here names a machine.
import { exec, home, readTextFile, window } from "herdr";
import { configPath } from "@agents/launch/apps.ts";
import { parseListing } from "./listing.js";

// One line per entry: its kind, the second it was written, and its name. GNU find does it in one
// process; a BSD find has no -printf, so the loop asks stat. A name holding a newline is not listed
// (the store's own script keeps such names; this list is for people).
const LIST = `d=$1; tab=$(printf '\\t')
if find "$d" -maxdepth 0 -printf '' >/dev/null 2>&1; then
  find "$d" -mindepth 1 -maxdepth 1 -printf '%y\\t%T@\\t%f\\n' 2>/dev/null
else
  for p in "$d"/* "$d"/.[!.]* "$d"/..?*; do
    [ -e "$p" ] || [ -L "$p" ] || continue
    if [ -L "$p" ]; then k=l; elif [ -d "$p" ]; then k=d; elif [ -f "$p" ]; then k=f; else k=o; fi
    t=$(stat -f '%m' "$p" 2>/dev/null) || t=0
    printf '%s\\t%s\\t%s\\n' "$k" "$t" "\${p##*/}"
  done
fi`;

/** Runs a command, its status and what it printed; nothing when it could not start. */
async function run(argv, o = {}) {
  const [command, ...args] = argv;
  if (!command) return undefined;
  try {
    const r = await exec(command, args, { cwd: o.cwd, timeout: o.timeoutMs });
    return { exitCode: r.code, stdout: r.stdout };
  } catch {
    return undefined;
  }
}

/** What a command printed, without its last newline; nothing when it failed. */
async function printed(argv) {
  const r = await run(argv);
  return r?.exitCode === 0 ? r.stdout.replace(/\n$/, "") : undefined;
}

const shell = (script, args) => ["sh", "-c", script, "sh", ...args];

let env;
/**
 * The environment the notes plugin keeps its files by, which a mod can only ask the shell for:
 * where the stores live and Claude Code's configuration, as Herdr's own environment has them.
 * Asked once.
 */
export const shellEnv = () =>
  (env ??= printed(
    shell(
      `printf '%s\\n' "\${XDG_CONFIG_HOME-}" "\${XDG_DATA_HOME-}" "\${CLAUDE_CONFIG_DIR-}"`,
      [],
    ),
  ).then((out) => {
    const [config, data, claude] = (out ?? "").split("\n");
    return {
      HOME: home(),
      XDG_CONFIG_HOME: config || undefined,
      XDG_DATA_HOME: data || undefined,
      CLAUDE_CONFIG_DIR: claude || undefined,
    };
  }));

/** The host the notes steps run over: this computer's programs and files. */
export function herdrHost() {
  return {
    run,
    async list(dir) {
      const r = await run(shell(LIST, [dir]));
      return r && r.exitCode === 0 ? parseListing(r.stdout) : [];
    },
    async realPath(path) {
      return (await printed(shell('cd "$1" 2>/dev/null && pwd -P', [path]))) || undefined;
    },
    async size(path) {
      const bytes = await printed(shell('wc -c 2>/dev/null < "$1"', [path]));
      const count = Number(bytes?.trim());
      return Number.isFinite(count) ? count : undefined;
    },
    async read(path) {
      const text = await readTextFile(path);
      if (text === null) throw new Error("the file is gone");
      return text;
    },
    async config() {
      const path = configPath(await shellEnv());
      const text = path ? ((await readTextFile(path).catch(() => null)) ?? undefined) : undefined;
      return { text, platform: window()?.platform === "macos" ? "mac" : "linux" };
    },
  };
}
