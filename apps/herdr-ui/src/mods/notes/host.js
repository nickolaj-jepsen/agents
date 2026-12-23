// What `@agents/notes` asks of a harness (`Host` in `@agents/host/contract.ts`), over what Herdr gives a
// mod: `exec` for a command and for a look at a path, `readTextFile` for a note, a listing with each
// file's time, and the window's platform. Notes are on one machine: this computer, or the
// machine's file's `machines.home`, where every call here then runs.
import { exec, hc, home, readTextFile, window, writeTextFile } from "herdr";
import { loadMachine } from "../../shared/machine-load.js";
import { editOf } from "./edit.pure.js";
import { parseListing, parseTree } from "./listing.js";

// One line per entry: its kind, the second it was written, and its name. GNU find does it in one
// process; a BSD find has no -printf, so it batches BSD stat and formats with awk. A name holding a
// newline is not listed (the store's own script keeps such names; this list is for people).
// A file that goes while find runs is no failure: agents write beside a note and rename.
const BSD_FORMAT = `PFX="\${d%/}/" awk -F '\\t' 'NF >= 3 {
  k = substr($1, 1, 1)
  k = (k == "d" ? "d" : (k == "-" ? "f" : "o"))
  n = substr($0, length($1) + length($2) + 3)
  pfx = ENVIRON["PFX"]
  if (index(n, pfx) == 1) n = substr(n, length(pfx) + 1)
  print k "\\t" $2 "\\t" n
}'`;

const LIST = `d=$1; d=\${d%/}; [ -n "$d" ] || d=/
[ -e "$d" ] || exit 0
[ -d "$d" ] && [ -r "$d" ] && [ -x "$d" ] || exit 1
if find -H "$d" -maxdepth 0 -printf '' >/dev/null 2>&1; then
  find -H "$d" -ignore_readdir_race -mindepth 1 -maxdepth 1 -printf '%y\\t%T@\\t%f\\n' 2>/dev/null
elif stat -f '%m' "$d" >/dev/null 2>&1; then
  tab=$(printf '\\t')
  find -H "$d" -mindepth 1 -maxdepth 1 -exec stat -f "%Sp\${tab}%m\${tab}%N" {} + 2>/dev/null | ${BSD_FORMAT}
else
  for p in "$d"/* "$d"/.[!.]* "$d"/..?*; do
    [ -e "$p" ] || [ -L "$p" ] || continue
    if [ -L "$p" ]; then k=l; elif [ -d "$p" ]; then k=d; elif [ -f "$p" ]; then k=f; else k=o; fi
    t=$(stat -f '%m' "$p" 2>/dev/null || stat -c '%Y' "$p" 2>/dev/null) || t=0
    printf '%s\\t%s\\t%s\\n' "$k" "$t" "\${p##*/}"
  done
fi`;

// The whole tree under a folder in one process, as LIST's lines with a path below it for a name:
// a store of 500 folders was 500 processes, slow enough to be cut off by a view that closed. A
// folder whose name starts with a dot is listed and not gone into, as the walk does. Uses GNU find
// when available, else batched BSD find+stat; status 2 when neither works, and 1 when a folder
// can't be read, leaving the walk to LIST.
const TREE = `d=$1; d=\${d%/}; [ -n "$d" ] || d=/; depth=$2
if find -H "$d" -maxdepth 0 -printf '' >/dev/null 2>&1; then
  find -H "$d" -ignore_readdir_race -mindepth 1 -maxdepth "$depth" \\
    \\( -type d -name '.*' -printf '%y\\t%T@\\t%P\\n' -prune \\) -o -printf '%y\\t%T@\\t%P\\n' 2>/dev/null
else
  stat -f '%m' "$d" >/dev/null 2>&1 || exit 2
  tab=$(printf '\\t')
  out=$(find -H "$d" -mindepth 1 -maxdepth "$depth" \\
    \\( -type d -name '.*' -prune -exec stat -f "%Sp\${tab}%m\${tab}%N" {} + \\) \\
    -o -exec stat -f "%Sp\${tab}%m\${tab}%N" {} + 2>/dev/null) || exit $?
  [ -n "$out" ] || exit 0
  printf '%s\\n' "$out" | ${BSD_FORMAT}
fi`;

// What a path leads to, every link followed: `kind<TAB>bytes<TAB>real path`, the real path empty
// when the system cannot say. A link that leads nowhere is `other`. Status 3 is nothing there: the
// nearest folder above that is there could be searched, or is a file. Any other failure is 4.
// GNU stat, then BSD's; `realpath`, then `readlink -f`, for what is no folder.
const STAT = `p=$1
if [ -e "$p" ]; then
  if [ -d "$p" ]; then
    k=dir; s=0; r=$(cd -P -- "$p" 2>/dev/null && pwd -P) || r=
  else
    k=other; s=0
    if [ -f "$p" ]; then
      k=file; s=$(stat -L -c %s -- "$p" 2>/dev/null || stat -L -f %z -- "$p" 2>/dev/null) || exit 4
    fi
    r=$(realpath -- "$p" 2>/dev/null || readlink -f -- "$p" 2>/dev/null) || r=
  fi
  printf '%s\\t%s\\t%s' "$k" "$s" "$r"
  exit 0
fi
if [ -L "$p" ]; then printf 'other\\t0\\t'; exit 0; fi
q=$p
while :; do
  case $q in */*) q=\${q%/*} ;; *) exit 3 ;; esac
  [ -n "$q" ] || q=/
  if [ -e "$q" ]; then
    if [ -d "$q" ] && ! [ -x "$q" ]; then exit 4; fi
    exit 3
  fi
  [ "$q" != / ] || exit 3
done`;

const KINDS = new Set(["file", "dir", "other"]);

// A file's version is its text: Herdr's `writeTextFile(path, text, expected)` writes only while the
// file still holds `expected`, so the check and the write are one step in Herdr. A file past what
// `readTextFile` returns (1 MiB) has no version, and nothing is written to it.
const versionOf = (text) => `t:${text}`;
const textOfVersion = (version) => version.slice(2);

/** How long the machine's file is taken to say the same. */
const FRESH = 15000;
let on = { machine: null, read: 0, ask: null };
/** The machine the notes are on, as last read; null for this computer. */
export const notesMachine = () => on.machine;
const known = () => on.read > 0 && Date.now() - on.read < FRESH;
/** The same, read again when it is old. */
async function findMachine() {
  if (known()) return on.machine;
  on.ask ??= loadMachine().then(({ homeMachine }) => {
    on = { machine: homeMachine, read: Date.now(), ask: null };
  });
  await on.ask;
  return on.machine;
}
/**
 * Reads it on a copy's timer: a folder on a machine the notes are not known to be on is not
 * loaded, so no load would ever ask.
 * @param {(work: () => Promise<unknown>) => unknown} spawn
 */
export const lookForMachine = (spawn) => {
  if (!known() && !on.ask) spawn(findMachine);
};

const readNote = async (path) => {
  const machine = await findMachine();
  return machine ? readTextFile(path, { on: machine }) : readTextFile(path);
};

/** Writes `text` over `before` on another machine, where Herdr itself only reads. */
async function writeThere(machine, path, before, text) {
  if ((await readTextFile(path, { on: machine })) !== before) return false;
  if (before === text) return true;
  const edit = editOf(before, text);
  if (!edit) return false;
  const change = [`--old=${edit.old}`, `--new=${edit.new}`];
  const r = await hc(["file", "edit", "--json", "--on", machine, ...change, "--", path]);
  return r.code === 0;
}

/** Runs a command to its end, its status and both streams; nothing when it could not start. */
async function run(argv, o = {}) {
  const [command, ...args] = argv;
  if (!command) return undefined;
  try {
    const machine = await findMachine();
    const r = await exec(command, args, {
      cwd: o.cwd,
      timeout: o.timeoutMs,
      ...(machine ? { on: machine } : {}),
    });
    return { exitCode: r.code, stdout: r.stdout, stderr: r.stderr };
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

/** How long the ask for the environment is waited on: past `exec`'s 30 s, it was cancelled. */
const ENV_GONE = 60000;

/** The ask for the environment: its answer, when it began, and whether it ended. */
let env = null;
/**
 * The environment the notes plugin keeps its files by, which a mod can only ask the shell for:
 * where the stores live and Claude Code's configuration, as Herdr's own environment has them.
 * Asked once, unless the ask never ended: Herdr cancels a task with the copy it ran on, and every
 * load would wait on it.
 */
export const shellEnv = () => {
  const machine = notesMachine();
  if (env && env.machine === machine && (env.over || Date.now() - env.since < ENV_GONE))
    return env.answer;
  const ask = { since: Date.now(), over: false, answer: undefined, machine };
  ask.answer = (async () => {
    try {
      const out = await printed(
        shell(
          `printf '%s\\n' "\${XDG_CONFIG_HOME-}" "\${XDG_DATA_HOME-}" "\${CLAUDE_CONFIG_DIR-}" "$HOME"`,
          [],
        ),
      );
      const [config, data, claude, there] = (out ?? "").split("\n");
      ask.machine = notesMachine(); // the ask has read it
      // A machine that was away answers later: what it did not say is not kept.
      if (ask.machine && !there) {
        if (env === ask) env = null;
        throw new Error(`${ask.machine} didn't answer.`);
      }
      return {
        HOME: ask.machine ? there : home(),
        XDG_CONFIG_HOME: config || undefined,
        XDG_DATA_HOME: data || undefined,
        CLAUDE_CONFIG_DIR: claude || undefined,
      };
    } finally {
      ask.over = true;
    }
  })();
  env = ask;
  return ask.answer;
};

/** The host the notes steps run over: this computer's programs and files. */
export function herdrHost() {
  return {
    run,
    async list(dir) {
      const r = await run(shell(LIST, [dir]));
      // A listing that failed or ran out is not an empty folder, which would read as "no notes".
      if (!r || r.exitCode !== 0) throw new Error(`Couldn't list ${dir}.`);
      return parseListing(r.stdout);
    },
    /**
     * Every folder's listing under `dir`, down to `depth` levels below it, in one process: folder
     * → its entries. Nothing when the tree can't be listed whole, and the walk lists each folder.
     */
    async tree(dir, depth) {
      const r = await run(shell(TREE, [dir, String(depth)]));
      return r?.exitCode === 0 ? parseTree(r.stdout, dir, depth) : undefined;
    },
    /** What a path leads to; nothing when nothing is there, a rejection when it can't be told. */
    async stat(path, o) {
      const r = await run(shell(STAT, [path]));
      if (r?.exitCode === 3) return undefined;
      const [kind, size, ...real] = r?.exitCode === 0 ? r.stdout.split("\t") : [];
      if (!KINDS.has(kind)) throw new Error(`Couldn't look at ${path}.`);
      const realPath = real.join("\t");
      const text = o?.version && kind === "file" ? await readNote(path) : null;
      return {
        kind,
        size: Number(size) || 0,
        ...(realPath ? { realPath } : {}),
        ...(text !== null ? { version: versionOf(text) } : {}),
      };
    },
    /** With a version, nothing when the file no longer holds it. */
    async read(path, o) {
      const text = await readNote(path);
      if (text === null) {
        if (o?.version !== undefined) return undefined;
        throw new Error("the file is gone");
      }
      if (o?.version !== undefined && versionOf(text) !== o.version) return undefined;
      return text;
    },
    /** False when the file no longer holds the version, or could not be written; a version is needed. */
    async write(path, text, o) {
      if (typeof o?.version !== "string" || !o.version.startsWith("t:")) return false;
      try {
        const machine = await findMachine();
        if (machine) return await writeThere(machine, path, textOfVersion(o.version), text);
        await writeTextFile(path, text, textOfVersion(o.version));
        return true;
      } catch {
        return false;
      }
    },
    env: async (name) => (await shellEnv())[name],
    /** The window's platform; nothing while there is no window to ask. */
    async platform() {
      const platform = window()?.platform;
      return platform
        ? platform === "macos"
          ? "mac"
          : platform === "windows"
            ? "windows"
            : "linux"
        : undefined;
    },
  };
}
