// Launcher, compositor lifecycle, and CDP attachment for VS Code sessions.
import { options } from "./options.ts";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:net";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import {
  checkoutMods,
  hermeticClaude,
  modWatchEnv,
  sessionPath,
  STUB_KEY,
  writeMcpConfig,
} from "./harness.ts";
import { machineConfigUnset, runEnv, startEnv } from "./setup.ts";
import { endRun } from "./procs.ts";
import { startStub, stopStub } from "./stub.ts";
import type { VscodeStart } from "@agents/testkit/vscode.ts";

export type { VscodeStart } from "@agents/testkit/vscode.ts";

/** What `launchVscode` leaves in the run folder for the next process to find. */
export type VscodeState = {
  port: number;
  stubPort: number;
  cwd: string;
  size?: [number, number];
  /** The start options a window's environment fixed at launch; a reload must match them. */
  fixed?: string;
  /** The process the window ends with, as `VscodeLaunch.owner`; a restarted stub keeps watching it. */
  owner?: number;
};

export type VscodeLaunch = {
  visible?: boolean;
  watchPlugins?: boolean;
  signal?: AbortSignal;
  /**
   * The process the window ends with, even if it is killed: VS Code runs detached, so a test run
   * that dies before its cleanup would leave it running. A parked session has none.
   */
  owner?: number;
};

/** The part of a start that is in the window's environment, which only a new window changes. */
export const fixedOf = (start: VscodeStart) =>
  JSON.stringify({ env: start.env, bin: start.bin, hide: start.hide, plugins: start.plugins });

export const STATE = "vscode.json";
export const CLAUDE_TAB = '.part.editor .tab[data-resource-name^="webview-claudeVSCodePanel-"]';
export const CLAUDE_VIEW = 'iframe.webview[src*="extensionId=Anthropic.claude-code"]';
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** With `--timing`, how long each phase of a start took, on stderr. Reset per launch. */
let born = Date.now();
export const mark = (what: string) => {
  if (options.timing) console.error(`[timing] ${((Date.now() - born) / 1000).toFixed(1)}s ${what}`);
};

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });

/**
 * Where VS Code, its extensions, the compositor and the fonts come from. The site's derivation
 * names its own (`E2E_VSCODE_CODE`, `E2E_VSCODE_EXTENSIONS`, `E2E_VSCODE_CAGE`,
 * `E2E_VSCODE_FONTCONFIG_FILE`): a build has no `code` on PATH, no home, no `nix run` and no
 * /etc/fonts. A person's run takes the machine's `code`, its installed extensions, nixpkgs' cage
 * and the machine's fonts.
 */
function machine() {
  const env = process.env;
  return {
    code: env.E2E_VSCODE_CODE || execFileSync("which", ["code"], { encoding: "utf8" }).trim(),
    extensions: env.E2E_VSCODE_EXTENSIONS || join(env.HOME ?? "", ".vscode", "extensions"),
    cage: env.E2E_VSCODE_CAGE ? [env.E2E_VSCODE_CAGE] : ["nix", "run", "nixpkgs#cage", "--"],
    fonts: env.E2E_VSCODE_FONTCONFIG_FILE,
  };
}

/** What of this process's environment VS Code and the claude it spawns must not inherit. */
const inherited = (name: string) =>
  /^(CLAUDE|ANTHROPIC|VSCODE_|ELECTRON_)/.test(name) || name === "AGENTS_DRIVE_OWNER";

/**
 * The config folder and the project's `.mcp.json` the extension's `claude` reads when it starts:
 * written at launch, and again by a reload, since each new tab's `claude` reads them afresh.
 */
function writeSessionConfig(runDir: string, folder: string, start: VscodeStart) {
  // The extension's `claude` inherits this environment. Without a trust record for the folder it
  // logs "Launching Claude on channel" and never spawns.
  const config = hermeticClaude(
    { runDir, cwd: folder },
    {
      config: {
        projects: {
          [folder]: { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true },
        },
      },
      settings: {
        model: "sonnet",
        skipAutoPermissionPrompt: true,
        ...(start.mcp && { enableAllProjectMcpServers: true }),
        ...start.settings,
      },
    },
  );
  // The extension takes no --mcp-config, so a project's own `.mcp.json` carries the servers, each
  // told where the run's scratch is, as the terminal driver does.
  if (start.mcp) writeMcpConfig(join(folder, ".mcp.json"), runDir, start.mcp);
  return config;
}

/**
 * Starts VS Code on a folder of the run and returns once its workbench answers over CDP. `cwd`
 * is the folder it opens, already filled by the scenario's setup.
 */
export async function launchVscode(
  runDir: string,
  cwd: string,
  start: VscodeStart,
  launch: VscodeLaunch = {},
): Promise<VscodeState> {
  born = Date.now();
  const log = join(runDir, "vscode.log");
  try {
    return await startWorkbench(runDir, cwd, start, launch, log);
  } catch (error) {
    await stopVscode(runDir);
    if (launch.signal?.aborted || !existsSync(log)) throw error;
    // The caller may remove the run folder. Preserve only the log outside it.
    let evidence: string;
    try {
      evidence = join(mkdtempSync(join(tmpdir(), "drive-vscode-failure-")), "vscode.log");
      copyFileSync(log, evidence);
    } catch {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}; startup log: ${evidence}`, { cause: error });
  }
}

async function startWorkbench(
  runDir: string,
  cwd: string,
  start: VscodeStart,
  { visible = false, watchPlugins = false, signal, owner }: VscodeLaunch,
  log: string,
): Promise<VscodeState> {
  if (visible && !process.env.WAYLAND_DISPLAY && !process.env.DISPLAY)
    throw new Error("VS Code live mode needs a desktop display.");
  signal?.throwIfAborted();
  const folder = realpathSync(cwd);
  mark("launch: start");
  const stubPort = await startStub(
    runDir,
    start.turns ?? [],
    owner ? { pid: owner, endsRun: true } : undefined,
  );
  const port = await freePort();
  const config = writeSessionConfig(runDir, folder, start);
  const env: Record<string, string> = {};
  const dropped = machineConfigUnset(start.env);
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && !inherited(k) && !dropped.includes(k)) env[k] = v;
  if (!visible) {
    for (const key of ["DISPLAY", "WAYLAND_DISPLAY", "NIXOS_OZONE_WL"]) delete env[key];
  }
  // VS Code itself starts by the real `code`, found before the session's PATH can shadow it.
  const { code: codeBin, extensions: extensionsDir, cage, fonts } = machine();
  if (start.bin || start.hide) env.PATH = sessionPath(runDir, start.bin ?? {}, start.hide ?? []);
  Object.assign(env, config, {
    ANTHROPIC_API_KEY: STUB_KEY,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${stubPort}`,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    CLAUDE_CODE_PLUGIN_DIRS: checkoutMods(start.plugins).join(":"),
    AGENT_HUB_HIDDEN: "1",
    WT_NO_AUTOCLOSE: "1",
    ...runEnv(runDir),
    ...(!visible && {
      WLR_BACKENDS: "headless",
      WLR_LIBINPUT_NO_DEVICES: "1",
      WLR_RENDERER: "pixman",
      WLR_HEADLESS_OUTPUTS: "1",
    }),
    ...(fonts && { FONTCONFIG_FILE: fonts }),
    ...startEnv(start.env, runDir),
    // The bundled Claude runs non-interactively, where the native mod watcher is off by default.
    ...(watchPlugins && modWatchEnv),
  });
  if (!visible) {
    // Each compositor gets its own Wayland socket namespace. Keep the path short for AF_UNIX.
    const runtime = join(runDir, "wl");
    mkdirSync(runtime, { mode: 0o700 });
    env.XDG_RUNTIME_DIR = runtime;
    env.GTK_USE_PORTAL = "0";
    delete env.WAYLAND_DISPLAY;
    delete env.WAYLAND_SOCKET;
  }
  // The window's own furniture is out of the way: no Copilot chat beside the Claude tab, no
  // welcome page, no update or sign-in nags. The explorer is hidden once the tab is open.
  mkdirSync(join(runDir, "ud", "User"), { recursive: true });
  writeFileSync(
    join(runDir, "ud", "User", "settings.json"),
    JSON.stringify({
      "chat.disableAIFeatures": true,
      "workbench.secondarySideBar.defaultVisibility": "hidden",
      "workbench.startupEditor": "none",
      "workbench.tips.enabled": false,
      "workbench.layoutControl.enabled": false,
      "update.mode": "none",
      "extensions.autoUpdate": false,
      "extensions.autoCheckUpdates": false,
      "telemetry.telemetryLevel": "off",
      "window.titleBarStyle": "custom",
      // A tab's group is not locked, so the tab a reload opens takes the closed one's place
      // instead of a new group beside it.
      "claudeCode.lockEditorGroups": false,
      // No clock or date line in the chat: a picture of a screen is the same on every run.
      "claudeCode.showMessageTimestamps": false,
    }),
  );
  // A reused profile restores the old Claude tab and the new one hangs: always a fresh one.
  // Only the Claude extension runs: another one's toast (direnv's) lands on the panel.
  mark("launch: config written");
  const others = execFileSync(codeBin, ["--list-extensions", "--extensions-dir", extensionsDir], {
    encoding: "utf8",
    env,
  })
    .split("\n")
    .map((e) => e.trim())
    .filter((e) => e && e !== "anthropic.claude-code");
  mark("launch: extensions listed");
  const args = [
    `--ozone-platform=${!visible || env.WAYLAND_DISPLAY ? "wayland" : "x11"}`,
    "--disable-gpu",
    // Chromium can take a new tab's webview for a hidden frame and wake its timers once a second.
    // The extension draws a mod's pictures only after a probe that counts 4 ms ticks, so that tab
    // would show their alt text for good.
    "--disable-background-timer-throttling",
    // A prerender target may never answer. Headless windows also have no desktop portal UI.
    `--disable-features=Prerender2,SpeculationRulesPrerender2${visible ? "" : ",DbusSecretPortal,GlobalShortcutsPortal"}`,
    "--password-store=basic",
    "--user-data-dir",
    join(runDir, "ud"),
    // The person's installed extensions, read only; the profile is the run's own.
    "--extensions-dir",
    extensionsDir,
    ...others.flatMap((e) => ["--disable-extension", e]),
    `--remote-debugging-port=${port}`,
    "--disable-workspace-trust",
    "--skip-welcome",
    "--skip-release-notes",
    "--new-window",
    folder,
  ];
  const log_ = openSync(log, "a");
  const [cageBin, ...cageArgs] = cage;
  // `detached` already starts a session. An extra `setsid` could fork and exit while cage runs.
  const child = spawn(
    visible ? codeBin : cageBin!,
    // Keep the Code CLI attached to cage; a sleeping wrapper hides a Code startup exit.
    visible ? args : [...cageArgs, "--", codeBin, "--wait", ...args],
    {
      env,
      detached: true,
      stdio: ["ignore", log_, log_],
    },
  );
  closeSync(log_);
  let spawnError: Error | undefined;
  child.once("error", (error) => {
    spawnError = error;
  });
  child.unref();
  const state: VscodeState = { port, stubPort, cwd: folder, fixed: fixedOf(start), owner };
  writeFileSync(join(runDir, STATE), JSON.stringify(state));
  mark(visible ? "launch: desktop window spawned" : "launch: cage spawned");
  const until = Date.now() + 120_000;
  for (;;) {
    signal?.throwIfAborted();
    if (spawnError) throw spawnError;
    // The headless launcher must stay alive. The visible CLI can hand off to the desktop app.
    if (!visible && (child.exitCode !== null || child.signalCode !== null)) {
      const status = child.signalCode ? `signal ${child.signalCode}` : `exit ${child.exitCode}`;
      throw new Error(`VS Code headless launcher stopped before startup (${status})`);
    }
    try {
      const targets = await listTargets(port, AbortSignal.timeout(1000));
      if (targets.some((t) => t.type === "page" && t.url.includes("workbench"))) {
        mark("launch: workbench target up");
        return state;
      }
    } catch {
      /* not listening yet */
    }
    if (Date.now() > until) throw new Error("VS Code did not come up in 120s");
    await sleep(500);
  }
}

/**
 * Closes the Claude tab of the window a `launchVscode` left in `runDir`, and with it the tab's
 * `claude`. The next `attach` opens a new tab, whose `claude` reads the mods from disk again.
 * This resets the conversation and fixture, unlike the native mod watcher.
 */
export async function closeClaudeTab(runDir: string, start: VscodeStart) {
  const state = JSON.parse(readFileSync(join(runDir, STATE), "utf8")) as VscodeState;
  if (state.fixed !== undefined && state.fixed !== fixedOf(start))
    throw new Error(
      "this scenario starts with other env, bin, hide or plugins than the window was given: use `goto`",
    );
  const webview = (t: Target_) =>
    t.type === "iframe" && t.url.includes("extensionId=Anthropic.claude-code");
  const { browser, page } = await connect(state.port);
  try {
    // The session title can be anything. Leave unrelated tabs in the visible window alone.
    const actions = JSON.stringify(`${CLAUDE_TAB} .tab-actions .action-label`);
    await page.evaluate(`document.querySelectorAll(${actions}).forEach((a) => a.click())`);
    for (let i = 0; i < 50 && (await listTargets(state.port)).some(webview); i++) await sleep(100);
    if (await page.locator(CLAUDE_TAB).count())
      throw new Error("could not close the Claude tab for replay; close it and save again");
  } finally {
    await browser.close();
  }
}

/**
 * What a new tab's `claude` reads when it starts: the stub, back on the port the window's
 * environment names and serving `start.turns` from the first, and the config folder.
 */
export async function restartSession(runDir: string, start: VscodeStart) {
  const state = JSON.parse(readFileSync(join(runDir, STATE), "utf8")) as VscodeState;
  stopStub(runDir);
  // The old stub lets go of the port a moment after the signal.
  for (let i = 0; ; i++) {
    try {
      await startStub(
        runDir,
        start.turns ?? [],
        state.owner ? { pid: state.owner, endsRun: true } : undefined,
        state.stubPort,
      );
      break;
    } catch (err) {
      if (i >= 20) throw err;
      await sleep(150);
    }
  }
  writeSessionConfig(runDir, state.cwd, start);
}

/** Ends VS Code, cage, the claude the extension started and the stub of one run, and nothing else. */
export async function stopVscode(runDir: string) {
  stopStub(runDir);
  await endRun(runDir);
}

type Target_ = { id: string; type: string; url: string; webSocketDebuggerUrl: string };

export async function waitForVscodeClose(port: number, signal: AbortSignal) {
  while (!signal.aborted) {
    const targets = await listTargets(port).catch(() => []);
    if (!targets.some((t) => t.type === "page" && t.url.includes("workbench"))) return;
    await sleep(400);
  }
}

/** The DevTools port's own list: it answers before any browser is attached and cannot hang. */
export async function listTargets(port: number, signal?: AbortSignal): Promise<Target_[]> {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal });
  return (await res.json()) as Target_[];
}

/**
 * Attaches Playwright to the window and returns its workbench page. Closing the browser only
 * lets go of the connection: VS Code runs on.
 */
export async function connect(port: number): Promise<{ browser: Browser; page: Page }> {
  let browser: Browser;
  try {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 30_000 });
  } catch {
    throw new Error("VS Code is not answering: run `goto` again");
  }
  const page = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().includes("workbench"));
  if (!page) {
    await browser.close();
    throw new Error("VS Code is not answering: run `goto` again");
  }
  return { browser, page };
}
