// Ctrl-click on a file link in a terminal: the file opens at its line in the editor the app table
// picks, as a note is handed to an app. A file on another machine opens in Zed over ssh. Images,
// PDFs and folders are left to Herdr's own opener ("pass"). What is decided is in `link-plan.ts`.
// A `localhost` URL printed on another machine is reached through an ssh tunnel from this one, and
// the browser is pointed at this end; `tunnel-plan.ts` decides that.
import { exec, hc, home, notify, readTextFile, run, spaces, terminals, window } from "herdr";
import { configPath, DETACH } from "@agents/launch/apps.ts";
import { loadApps } from "@agents/launch/load.ts";
import { xdgConfigHome } from "../../shared/env.ts";
import { loadMachine } from "../../shared/machine-load.ts";
import { codeUrl, distroOf } from "../../shared/platform.ts";
import { openUrl, powershell, windowsHere } from "../../shared/windows.ts";
import { hostOf, openArgv, target, type LinkClick, type MachineEntry } from "./link-plan.ts";
import {
  browserArgv,
  liveTunnel,
  localPorts,
  throughTunnel,
  tunnelArgv,
  tunnelCall,
  tunnelName,
  tunnelPlan,
  tunnelState,
  tunnelVerdict,
  type LoopbackUrl,
  type TerminalLike,
} from "./tunnel-plan.ts";

const PROBE_MS = 3000;
// A handler has 30 s to answer: what is left after this is for asking and for the browser.
const CONNECT_MS = 20_000;

async function config(): Promise<{ text: string | undefined; platform: "mac" | "linux" }> {
  const path = configPath({ HOME: home(), XDG_CONFIG_HOME: await xdgConfigHome() });
  const text = path ? ((await readTextFile(path).catch(() => null)) ?? undefined) : undefined;
  return { text, platform: window()?.platform === "macos" ? "mac" : "linux" };
}

const loader: Parameters<typeof loadApps>[0] = {
  run: async (argv, timeoutMs) => {
    const [command, ...args] = argv;
    if (!command) return undefined;
    const r = await exec(command, args, { timeout: timeoutMs }).catch(() => undefined);
    return r && { exitCode: r.code, stdout: r.stdout };
  },
  config,
};

async function machineList(): Promise<MachineEntry[] | undefined> {
  const listed = await hc(["machine", "ls", "--json"]).catch(() => undefined);
  try {
    return (JSON.parse(listed?.stdout ?? "{}") as { machines?: MachineEntry[] }).machines;
  } catch {
    return undefined;
  }
}

const named = (
  machines: readonly MachineEntry[] | undefined,
  name: string | null | undefined,
): MachineEntry | undefined =>
  (Array.isArray(machines) ? machines : []).find((m) => m?.name === name);

// Windows: a file on another machine opens in VS Code, which reaches a distribution or an ssh host
// itself. A file of Windows' own is left to Herdr's opener.
async function windowsFile(
  t: { file: string; line: number | undefined; remote: boolean },
  name: string | null | undefined,
): Promise<"handled" | "pass"> {
  if (!t.remote) return "pass";
  const machines = await machineList();
  const distro = distroOf(named(machines, name));
  const host = distro ? undefined : hostOf(machines, name);
  if (!distro && !host) return "pass";
  const code = await exec("reg.exe", ["query", "HKCR\\vscode", "/ve"], {
    timeout: PROBE_MS,
  }).catch(() => undefined);
  if (code?.code !== 0) return "pass";
  const ran = await openUrl(codeUrl({ path: t.file, line: t.line, distro, host })).catch(
    () => undefined,
  );
  return ran?.code === 0 ? "handled" : "pass";
}

// Whether something on this computer takes connections on a loopback port, on either address
// family (ssh listens on both); with `wait`, tried for about a second. The port is a number.
const PROBE = `for _ in 1 2 3 4; do
  { : >"/dev/tcp/127.0.0.1/$1"; } 2>/dev/null && exit 0
  { : >"/dev/tcp/::1/$1"; } 2>/dev/null && exit 0
  [ "$2" = wait ] || exit 1
  sleep 0.25
done
exit 1`;
// The same on Windows, which has no bash: its own list of what listens, since a connection to a
// closed port takes it two seconds to refuse.
const windowsProbe = (port: number, tries: number): string => `foreach ($i in 1..${tries}) {
  if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains ${port}) { exit 0 }
  if ($i -lt ${tries}) { Start-Sleep -Milliseconds 250 }
}
exit 1`;
// true, false, or undefined when the probe could not run at all.
const listening = async (port: number, wait = false): Promise<boolean | undefined> => {
  if (windowsHere()) {
    const r = await powershell(windowsProbe(Number(port), wait ? 4 : 1), { timeout: 10000 }).catch(
      () => undefined,
    );
    return r && r.code === 0;
  }
  const r = await exec("bash", ["-c", PROBE, "bash", String(port), wait ? "wait" : "once"], {
    timeout: PROBE_MS,
  }).catch(() => undefined);
  return r && r.code === 0;
};

/** Until the tunnel's port takes connections ("up"), its ssh ends ("ended") or time runs out. */
async function connected(
  argv: readonly string[],
  local: number,
  ignore: ReadonlySet<string>,
): Promise<"up" | "ended" | "timeout"> {
  const until = Date.now() + CONNECT_MS;
  while (Date.now() < until) {
    const up = await listening(local, true);
    if (up === undefined) return "timeout";
    const verdict = tunnelVerdict(
      up,
      tunnelState(terminals() as readonly TerminalLike[], argv, ignore),
    );
    if (verdict === "open") return "up";
    if (verdict === "ended") return "ended";
    // Listening already (the probe returned at once) but not yet known to be this tunnel's ssh.
    if (up && !windowsHere()) await exec("sleep", ["0.25"]).catch(() => undefined);
  }
  return "timeout";
}

// Every way a tunnel does not come up ends as Herdr's own opening of the link, said in a toast so
// the page it opens is not taken for the other machine's.
function gaveUp(plan: { host: string; port: number; url: LoopbackUrl }, why: string): "pass" {
  notify({
    title: `No tunnel to ${plan.host}:${plan.port}`,
    body: `${why}. The link opened on this computer instead.`,
    level: "warning",
  });
  return "pass";
}

// Local ports a click has chosen and is still bringing a tunnel up on: a second click's probe finds
// them free until ssh has bound them.
const claimed = new Set<number>();

async function handleUrl(click: LinkClick): Promise<"handled" | "pass"> {
  const mine = new Set<number>();
  try {
    return await tunnelUrl(click, mine);
  } finally {
    for (const port of mine) claimed.delete(port);
  }
}

async function tunnelUrl(click: LinkClick, mine: Set<number>): Promise<"handled" | "pass"> {
  const machines = click.source.machine ? await machineList() : undefined;
  // WSL forwards a distribution's ports to Windows: the link is good here as it is.
  if (windowsHere() && distroOf(named(machines, click.source.machine))) return "pass";
  const plan = tunnelPlan(click, machines);
  if ("decline" in plan) return "pass";
  const live = liveTunnel(terminals() as readonly TerminalLike[], plan.host, plan.port);
  let local = live?.local;
  // Every terminal but the one waited for: a new tab's, or the live tunnel's.
  const ignore = new Set(
    terminals()
      .map((t) => t?.address)
      .filter((a): a is string => Boolean(a)),
  );
  if (live) ignore.delete(live.address);
  if (local === undefined) {
    for (const port of localPorts(plan.port, claimed)) {
      // Claimed before the probe awaits, so a click that starts meanwhile skips it.
      if (claimed.has(port)) continue;
      claimed.add(port);
      mine.add(port);
      if ((await listening(port)) === false) {
        local = port;
        break;
      }
      claimed.delete(port);
      mine.delete(port);
    }
    if (local === undefined) return gaveUp(plan, "No local port was free");
    const [method, params] = tunnelCall(
      spaces(),
      tunnelArgv(local, plan.port, plan.host),
      tunnelName(plan.host, plan.port),
      home(),
      (await loadMachine()).tunnelSpace,
    );
    try {
      run(method, params);
    } catch {
      return gaveUp(plan, "Herdr did not start its tab");
    }
  }
  // A reused tunnel may still be connecting too.
  const state = await connected(tunnelArgv(local, plan.port, plan.host), local, ignore);
  if (state === "ended") return gaveUp(plan, "ssh ended; its words are in the tunnel's tab");
  if (state === "timeout") return gaveUp(plan, "ssh is still connecting; see the tunnel's tab");
  if (windowsHere()) {
    const ran = await openUrl(throughTunnel(plan.url, local)).catch(() => undefined);
    return ran?.code === 0 ? "handled" : gaveUp(plan, "The browser did not start");
  }
  const { config: table, installed } = await loadApps(loader, { probeMs: PROBE_MS });
  const argv = browserArgv(table.apps, installed, throughTunnel(plan.url, local));
  if (!argv) return gaveUp(plan, "No browser in the app table");
  const ran = await exec(DETACH[0]!, [...DETACH.slice(1), ...argv], { timeout: PROBE_MS }).catch(
    () => undefined,
  );
  return ran?.code === 0 ? "handled" : gaveUp(plan, "The browser did not start");
}

export async function handleLink(click: LinkClick): Promise<"handled" | "pass"> {
  if (click.link.kind === "url") return handleUrl(click).catch(() => "pass");
  const t = target(click);
  if ("decline" in t) return "pass";
  if (windowsHere()) return windowsFile(t, click.source.machine);
  // Local only: nothing carrying link text runs on a remote machine, as it cannot be checked that
  // herdr-core keeps the arguments apart there. A remote folder is told by its trailing slash,
  // else it opens in Zed over ssh.
  const stat = t.remote
    ? undefined
    : await exec("sh", ["-c", 'test -d "$1"', "sh", t.file], { timeout: PROBE_MS }).catch(
        () => undefined,
      );
  const host = t.remote ? hostOf(await machineList(), click.source.machine) : undefined;
  const { config: table, installed } = await loadApps(loader, { probeMs: PROBE_MS });
  const open = openArgv(click, table.apps, installed, { host, isDir: stat?.code === 0 });
  if ("decline" in open) return "pass";
  // Detached: an editor's launcher can outlive this call, and its output is not ours.
  const ran = await exec(DETACH[0]!, [...DETACH.slice(1), ...open.argv], {
    ...(open.cwd ? { cwd: open.cwd } : {}),
    timeout: PROBE_MS,
  }).catch(() => undefined);
  return ran?.code === 0 ? "handled" : "pass";
}
