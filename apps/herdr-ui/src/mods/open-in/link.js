// Ctrl-click on a file link in a terminal: the file opens at its line in the editor the app table
// picks, as a note is handed to an app. A file on another machine opens in Zed over ssh. Images,
// PDFs and folders are left to Herdr's own opener ("pass"). What is decided is in `link-plan.js`.
import { exec, hc, home, readTextFile, window } from "herdr";
import { configPath, DETACH } from "./launch.js";
import { loadApps } from "./launch-load.js";
import { hostOf, openArgv, target } from "./link-plan.js";

const PROBE_MS = 3000;

async function config() {
  const env = await exec("sh", ["-c", 'printf "%s\\n" "${XDG_CONFIG_HOME-}"']).catch(
    () => undefined,
  );
  const path = configPath({ HOME: home(), XDG_CONFIG_HOME: env?.stdout.trim() || undefined });
  const text = path ? ((await readTextFile(path).catch(() => null)) ?? undefined) : undefined;
  return { text, platform: window()?.platform === "macos" ? "mac" : "linux" };
}

const loader = {
  run: async (argv, timeoutMs) => {
    const [command, ...args] = argv;
    const r = await exec(command, args, { timeout: timeoutMs }).catch(() => undefined);
    return r && { exitCode: r.code, stdout: r.stdout };
  },
  config,
};

export async function handleLink(click) {
  const t = target(click);
  if ("decline" in t) return "pass";
  // Local only: nothing carrying link text runs on a remote machine, as it cannot be checked that
  // herdr-core keeps the arguments apart there. A remote folder is told by its trailing slash,
  // else it opens in Zed over ssh.
  const stat = t.remote
    ? undefined
    : await exec("sh", ["-c", 'test -d "$1"', "sh", t.file], { timeout: PROBE_MS }).catch(
        () => undefined,
      );
  let host;
  if (t.remote) {
    const listed = await hc(["machine", "ls", "--json"]).catch(() => undefined);
    let machines;
    try {
      machines = JSON.parse(listed?.stdout ?? "{}").machines;
    } catch {}
    host = hostOf(machines, click.source.machine);
  }
  const { config: table, installed } = await loadApps(loader, { probeMs: PROBE_MS });
  const open = openArgv(click, table.apps, installed, { host, isDir: stat?.code === 0 });
  if (!open.argv) return "pass";
  // Detached: an editor's launcher can outlive this call, and its output is not ours.
  const ran = await exec(DETACH[0], [...DETACH.slice(1), ...open.argv], {
    cwd: open.cwd,
    timeout: PROBE_MS,
  }).catch(() => undefined);
  return ran?.code === 0 ? "handled" : "pass";
}
