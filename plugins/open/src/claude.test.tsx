import type { On } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine, MockClock, Mounted } from "claude-code/testing";

import { spansWidth, type Line } from "@agents/kit-core/lines.ts";
import { expectNative } from "@agents/kit-core/paint/checks.tsx";
import { closeOf } from "@agents/kit-frame/contract.ts";
import { DETACH } from "@agents/launch/apps.ts";
import { asksForFloat, CLOSE, drawPopover, nextStart, PAGE } from "./claude/popover.ts";
import { SETTLE_MS } from "./lib/gather.ts";
import type { Menu } from "./lib/menus.ts";

const PANE = {
  plugin: "open",
  component: "Pane",
  requestId: "open",
  props: {
    title: "Git",
    isFocused: true,
    bodyColumns: 60,
    placement: "inline",
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const;

const RUN = {
  origin: { kind: "composer" },
  presentation: { isFullscreen: true, columns: 160 },
  args: "",
} as const;

const PR =
  '{"url":"https://github.com/me/repo/pull/12","number":12,"state":"OPEN","isDraft":false}';

const HOME = "/home/me";
const CONFIG = `${HOME}/.config/agents/open.json`;
const BIN = "/usr/bin";
const XDG = `${BIN}/xdg-terminal-exec`;
const CHECKOUT = "/repo with spaces/作業";

/** What the machine has by default: Code, a file manager and a browser, and no terminal launcher. */
const DEFAULT_INSTALLED = ["code", "nautilus", "xdg-open"];

/** The engine's clock, which a menu's settling time is read from. */
let clock: MockClock;

type World = {
  /** Every argv started through `DETACH`, without it. */
  launched: string[][];
  launchCwds: (string | undefined)[];
  copied: string[];
  /** Every toast. */
  toasts: string[];
  /** The options each toast came with, in step with `toasts`. */
  toastOptions: unknown[];
  /** The panes closed. */
  closed: string[];
  /** The panes opened. */
  opened: string[];
  /** Every argv the mod ran at all. */
  ran: string[][];
};

const ok = (stdout: string, exitCode = 0, stderr = "") => ({
  value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false },
});

const startsWith = (argv: readonly string[], prefix: readonly string[]) =>
  prefix.every((item, i) => argv[i] === item);

function world(
  on: On,
  {
    pr = PR as string | null,
    mac = false,
    cwd = "/repo",
    installed = DEFAULT_INSTALLED,
    /** Paths the probe finds, e.g. a macOS app bundle. */
    paths = [] as string[],
    /** The contents of `open.json`; undefined for no file. */
    config = undefined as string | undefined,
    remote = "git@github.com:me/repo.git",
    /** The `branch.upstream` line `git status` prints. */
    upstream = "origin/feat/x",
    /** What `xdg-terminal-exec --print-id` exits with: non-zero when no terminal is chosen. */
    printId = 0,
    /** What running `gh` does: a result, or a rejection as when the engine's timeout fires. */
    gh = undefined as "timeout" | undefined,
    /** No `gh` on the machine at all. */
    noGh = false,
    /** Holds every detached start until it is called. */
    hold = undefined as { release?: () => void } | undefined,
    /**
     * With a number, the engine keeps a record of the panes it has up, and of the keyboard: the
     * focus an open gave is recorded this long after the open resolved. Without, it lists none.
     */
    focusLateMs = undefined as number | undefined,
  } = {},
): World {
  const w: World = {
    launched: [],
    launchCwds: [],
    copied: [],
    toasts: [],
    toastOptions: [],
    closed: [],
    opened: [],
    ran: [],
  };
  clock = mock.clock(on);
  on("env.get", (_, e) => ({
    value: ({ HOME, USER: "me" } as Record<string, string>)[e.name],
  }));
  // The engine's record of the panes it has up, and of when each took the keyboard.
  const focusFrom = new Map<string, number>();
  on("ui.open", (_, e) => {
    w.opened.push(e.id);
    focusFrom.set(e.id, e.focus ? clock.now() + (focusLateMs ?? 0) : Number.POSITIVE_INFINITY);
    return { value: { isPlaced: true } };
  });
  on("ui.close", (_, e) => {
    w.closed.push(e.id);
    focusFrom.delete(e.id);
    return { value: undefined };
  });
  on("ui.panes", () => ({
    value: (focusLateMs === undefined ? [] : [...focusFrom]).map(([id, from]) => ({
      id,
      title: id,
      isShown: true,
      isFocused: clock.now() >= from,
      isPlaced: true,
    })),
  }));
  on("ui.toast", (_, e) => {
    w.toasts.push(e.text);
    w.toastOptions.push({ place: e.place, key: e.key, priority: e.priority });
    return { value: undefined };
  });
  on("ui.copy", (_, e) => {
    w.copied.push(e.text);
    return { value: { isCopied: true } };
  });
  on("session.cwd", () => ({ value: cwd }));
  on("fs.stat", (_, e) =>
    config !== undefined && e.path === CONFIG
      ? { value: { kind: "file", size: config.length, mtimeMs: 0, isLink: false } }
      : { deny: `ENOENT: ${e.path}` },
  );
  on("fs.read", (_, e) => {
    if (config === undefined || e.path !== CONFIG) throw new Error(`ENOENT: ${e.path}`);
    return { value: config };
  });
  on("process.run", async (_, e) => {
    const argv = [...e.argv];
    const line = argv.join(" ");
    w.ran.push(argv);
    if (argv[0] === "uname") return ok(mac ? "Darwin\n" : "Linux\n");
    if (argv[0] === "gh") {
      if (gh === "timeout") throw new Error("process timed out");
      return pr === null ? ok("", 1, "no pull requests found for branch") : ok(pr);
    }
    if (argv[0] === "git") {
      if (line.includes(" status ")) {
        return ok(`# branch.oid abc1234def\n# branch.head feat/x\n# branch.upstream ${upstream}\n`);
      }
      if (line.includes("--get-regexp")) return ok(`remote.origin.url ${remote}\n`);
      if (line.endsWith("branch.feat/x.remote")) return ok("origin\n");
      if (line.includes("symbolic-ref")) return ok("origin/main\n");
      return ok("", 1);
    }
    // The probe: `sh -c <script> sh <commands...> -- <paths...>`.
    if (argv[0] === "sh" && argv[2]?.startsWith("mode=c")) {
      const rest = argv.slice(4);
      const cut = rest.indexOf("--");
      const commands = rest.slice(0, cut);
      const wanted = rest.slice(cut + 1);
      return ok(
        [
          ...commands
            .filter((c) => installed.includes(c))
            .map((c) => `c\t${c}\t${c.startsWith("/") ? c : `${BIN}/${c}`}\n`),
          ...wanted.filter((p) => paths.includes(p)).map((p) => `p\t${p}\n`),
        ].join(""),
      );
    }
    // Whether a program that made `process.run` reject is there at all.
    if (argv[0] === "sh" && argv[2]?.startsWith("command -v"))
      return ok("", (argv[4] === "gh" && !noGh) || installed.includes(argv[4] ?? "") ? 0 : 1);
    if (argv[0] === XDG && argv[1] === "--print-id") return ok("", printId);
    if (startsWith(argv, DETACH)) {
      if (hold) await new Promise<void>((release) => (hold.release = release));
      w.launched.push(argv.slice(DETACH.length));
      w.launchCwds.push(e.init?.cwd);
      return ok("");
    }
    return ok("", 1);
  });
  return w;
}

type Surface = "terminal" | "desktop" | "vscode";

async function start($: Engine, on: On, surface: Surface = "terminal") {
  on("command.register", (_, e) => ({ value: { command: e.name } }));
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  await $.session.start({ cwd: "/repo", surface, isInteractive: true });
}

/** Everything the pane says. */
async function paneText($: Engine, surface: Surface = "terminal") {
  const pane = await $.ui.mount({ ...PANE, surface });
  const texts = await pane.findAll({ type: "Text" });
  await pane.unmount();
  return texts.map((t) => t.text).join(" ");
}

/** The keys of the pane's buttons. */
async function buttonKeys($: Engine, surface: Surface = "terminal") {
  const pane = await $.ui.mount({ ...PANE, surface });
  const keys = (await pane.findAll({ type: "Button" })).map((b) => String(b.key));
  await pane.unmount();
  return keys;
}

test("/git opens the branch's pull request on the forge", async ($, on) => {
  const w = world(on);
  await start($, on);
  for (const surface of ["terminal", "desktop"] as const) {
    w.launched = [];
    await $.command.run({ ...RUN, command: "git" });
    await clock.advance(SETTLE_MS);
    const pane = await $.ui.mount({ ...PANE, surface });
    await pane.press({ key: "pr" });
    await pane.unmount();
    expect(w.launched).toEqual([[`${BIN}/xdg-open`, "https://github.com/me/repo/pull/12"]]);
  }
});

test("a row that cannot run starts nothing", async ($, on) => {
  const w = world(on);
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);

  // The branch already has an open pull request, so there is none to create: its row is no
  // control, and its number key says why.
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  expect(await pane.find({ type: "Button", key: "create" })).toBeUndefined();
  await pane.press({ key: "kit-key-4" });
  await pane.unmount();
  expect(w.launched).toEqual([]);
  expect(w.toasts).toEqual(["Create pull request: PR #12 is open"]);
});

test("what open says replaces the line before it, and a failure ranks above a notice", async ($, on) => {
  const w = world(on, { installed: ["code", "nautilus"] });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "pr" });
  await pane.unmount();
  const [first] = w.toastOptions as { key?: string; place?: string; priority?: string }[];
  expect(first).toMatchObject({ place: "bar", key: "open", priority: "medium" });
  w.toastOptions.length = 0;
  const again = await $.ui.mount({ ...PANE, surface: "terminal" });
  await again.press({ key: "pr" });
  await again.unmount();
  expect(w.toastOptions).toEqual([first]);
});

test("without a pull request, create links the compare page into the default branch", async ($, on) => {
  const w = world(on, { pr: null });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);

  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "create" });
  await pane.unmount();
  expect(w.launched).toContainEqual([
    `${BIN}/xdg-open`,
    "https://github.com/me/repo/compare/main...feat/x?expand=1",
  ]);
});

test("the copy row puts the branch name on the clipboard", async ($, on) => {
  const w = world(on);
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);

  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "copy" });
  await pane.unmount();
  expect(w.copied).toEqual(["feat/x"]);
  expect(w.launched).toEqual([]);
});

test("a repository on a host nobody named has no forge links", async ($, on) => {
  const w = world(on, { remote: "git@git.example.com:team/repo.git" });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  expect(await pane.find({ type: "Button", key: "repo" })).toBeUndefined();
  await pane.press({ key: "kit-key-1" });
  await pane.unmount();
  expect(w.toasts).toEqual(["Open repository: no supported remote"]);
  expect(w.launched).toEqual([]);
});

test("/open hands the checkout to an installed app and not to a missing one", async ($, on) => {
  const w = world(on);
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);

  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  // Sublime Merge is not installed: its row is no control, and its number key says why.
  expect(await pane.find({ type: "Button", key: "smerge" })).toBeUndefined();
  await pane.press({ key: "kit-key-3" });
  expect(w.launched).toEqual([]);
  expect(w.toasts).toEqual(["Sublime Merge: not installed"]);
  await pane.press({ key: "code" });
  await pane.unmount();
  expect(w.launched).toEqual([[`${BIN}/code`, "/repo"]]);
  expect(w.launchCwds).toEqual(["/repo"]);
});

for (const { label, options, argv } of [
  {
    label: "the desktop's terminal on Linux",
    options: { installed: [...DEFAULT_INSTALLED, "xdg-terminal-exec"] },
    argv: [XDG, `--dir=${CHECKOUT}`],
  },
  {
    label: "Terminal.app on macOS",
    options: {
      mac: true,
      installed: ["open"],
      paths: [],
    },
    argv: [`${BIN}/open`, "-a", "Terminal", CHECKOUT],
  },
]) {
  test(`/open Terminal uses ${label} in the checkout`, async ($, on) => {
    const w = world(on, { ...options, cwd: CHECKOUT });
    await start($, on);
    await $.command.run({ ...RUN, command: "open" });
    await clock.advance(SETTLE_MS);
    const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
    await pane.press({ key: "terminal" });
    await pane.unmount();
    expect(w.launched).toEqual([argv]);
    expect(w.launchCwds).toEqual([CHECKOUT]);
  });
}

test("/open on macOS falls back to the CLI inside an app's bundle", async ($, on) => {
  const cli = "/Applications/Zed.app/Contents/MacOS/cli";
  const w = world(on, { mac: true, installed: ["open", cli] });
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  const keys = await buttonKeys($);
  // Zed's bundle is there with no `zed` on PATH; Visual Studio Code has neither.
  expect(keys).toContain("zed");
  expect(keys).not.toContain("code");
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "zed" });
  await pane.unmount();
  expect(w.launched).toEqual([[cli, "/repo"]]);
});

test("on macOS a link goes to `open`", async ($, on) => {
  const w = world(on, { mac: true, installed: ["open"] });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "pr" });
  await pane.unmount();
  expect(w.launched).toEqual([[`${BIN}/open`, "https://github.com/me/repo/pull/12"]]);
});

test("/open Terminal is unavailable without a launcher", async ($, on) => {
  const w = world(on);
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  expect(await paneText($)).toContain("not installed");
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  expect(await pane.find({ type: "Button", key: "terminal" })).toBeUndefined();
  await pane.press({ key: "kit-key-5" });
  await pane.unmount();
  expect(w.toasts).toEqual(["Terminal: not installed"]);
  expect(w.launched).toEqual([]);
});

type Inked = { type?: string; props?: { inverse?: boolean }; children?: unknown[] };

const inverseIn = (n: unknown): number =>
  typeof n !== "object" || n === null
    ? 0
    : ((n as Inked).props?.inverse ? 1 : 0) +
      ((n as Inked).children ?? []).reduce<number>((sum, c) => sum + inverseIn(c), 0);

/**
 * The row buttons that draw the kit's focus bar. In the terminal each row that can run is one card
 * Button: the list kit draws the keyboard's row inverse, there is no pointer.
 */
const marked = async (ui: Pick<Mounted, "findAll">) =>
  (await ui.findAll({ type: "Button" }))
    .filter((b) => !String(b.key).startsWith("kit-") && b.key !== "frame:close" && inverseIn(b) > 0)
    .map((b) => String(b.key));

test("the terminal pane keeps its rows' keys, the keyboard on the pull request, and Close", async ($, on) => {
  const w = world(on);
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  const said = (await pane.findAll({ type: "Text" })).map((t) => t.text).join("\n");
  // The menu's name and what it acts on in the caption, a number before each row, the pointer on
  // the branch's pull request, and the way to close.
  expect(said).toContain("Git");
  expect(said).toContain("me/repo");
  expect(said).toMatch(/ 3 Open pull request #12/);
  expect(said).not.toContain("❯");
  expect(await marked(pane)).toEqual(["pr"]);
  expect(said).toContain("Close ×");
  for (const key of ["kit-key-1", "kit-key-6"])
    expect(await pane.find({ type: "Button", key })).toBeDefined();
  await pane.press({ key: "frame:close" });
  await pane.unmount();
  expect(w.closed).toEqual(["open"]);
  expect(w.launched).toEqual([]);
});

test("the engine records the pane's focus after the open resolved: the pane still holds the keys", async ($, on) => {
  world(on, { focusLateMs: 200 });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.settle();
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  // Read as the open resolved, the pane does not hold them yet: the hint offers them.
  expect(await pane.find({ type: "Text", text: /Keys here/ })).toBeDefined();
  // No `ui.focus` says so once the engine records it; read again, the pane holds them.
  await clock.advance(1000);
  expect(await pane.find({ type: "Text", text: /Keys here/ })).toBeUndefined();
  await pane.unmount();
});

test("bare /open shows the folder menu, with a row to copy the path", async ($, on) => {
  const w = world(on);
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  const keys = await buttonKeys($);
  expect(await paneText($)).toContain("Open folder");
  // Which apps the machine has decides their rows; Copy path is the menu's own, and there is no
  // row for notes.
  expect(keys).toEqual(expect.arrayContaining(["code", "files", "copy"]));
  expect(keys).not.toContain("notes");
  expect(await paneText($)).not.toContain("Notes");
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "copy" });
  await pane.unmount();
  expect(w.copied).toEqual(["/repo"]);
});

test("/open plan is gone: the folder menu opens as for a bare /open", async ($, on) => {
  world(on);
  await start($, on);
  await $.command.run({ ...RUN, command: "open", args: "plan" });
  await clock.advance(SETTLE_MS);
  expect(await paneText($)).toContain("Open folder");
});

// open.json: the person's own apps, laid over the built-in ones.

/** The row the keyboard starts on, as the terminal draws it. */
const pointed = async ($: Engine) => {
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  const keys = await marked(pane);
  await pane.unmount();
  return keys;
};
test("open.json puts its apps first, and the first installed one is preselected", async ($, on) => {
  const w = world(on, {
    // Zed first, though it is not installed; then the file manager, then Code.
    config: JSON.stringify({ apps: [{ id: "zed" }, { id: "files" }, { id: "code" }] }),
  });
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  const keys = await buttonKeys($);
  // Zed is not installed and has no button, so the buttons run files, code, then the rest.
  expect(keys.filter((k) => !k.startsWith("kit-") && k !== "frame:close")).toEqual([
    "files",
    "code",
    "copy",
  ]);
  const text = await paneText($);
  expect(text.indexOf("Zed")).toBeLessThan(text.indexOf("Files"));
  expect(text.indexOf("Files")).toBeLessThan(text.indexOf("VS Code"));
  expect(text.indexOf("VS Code")).toBeLessThan(text.indexOf("Sublime Merge"));
  expect(await pointed($)).toEqual(["files"]);
  expect(w.toasts).toEqual([]);
});

test("open.json adds an app of its own, started in a terminal", async ($, on) => {
  const w = world(on, {
    installed: [...DEFAULT_INSTALLED, "xdg-terminal-exec", "nvim"],
    config: JSON.stringify({
      apps: [{ id: "nvim", label: "Neovim", command: "nvim", dir: ["{dir}"], terminal: true }],
    }),
  });
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  expect(await paneText($)).toContain("Neovim");
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "nvim" });
  await pane.unmount();
  expect(w.launched).toEqual([[XDG, "--dir=/repo", `${BIN}/nvim`, "/repo"]]);
  expect(w.launchCwds).toEqual(["/repo"]);
  expect(w.toasts).toEqual([]);
});

test("open.json hides a built-in app", async ($, on) => {
  world(on, { config: JSON.stringify({ apps: [{ id: "zed", hidden: true }] }) });
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  const text = await paneText($);
  // Zed would otherwise show as "not installed".
  expect(text).not.toContain("Zed");
  expect(text).toContain("Sublime Merge");
  expect(text).toContain("VS Code");
});

test("open.json names a self-hosted forge, and /git links it", async ($, on) => {
  const w = world(on, {
    remote: "git@git.example.com:team/sub/repo.git",
    pr: null,
    config: JSON.stringify({ forges: { "Git.Example.com": "gitlab" } }),
  });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "repo" });
  await pane.unmount();
  expect(w.launched).toEqual([[`${BIN}/xdg-open`, "https://git.example.com/team/sub/repo"]]);

  await $.command.run({ ...RUN, command: "git" });

  await clock.advance(SETTLE_MS);
  const again = await $.ui.mount({ ...PANE, surface: "terminal" });
  await again.press({ key: "branch" });
  await again.unmount();
  expect(w.launched[1]).toEqual([
    `${BIN}/xdg-open`,
    "https://git.example.com/team/sub/repo/-/tree/feat/x",
  ]);
});

test("a forge that is none of the three is reported", async ($, on) => {
  const w = world(on, { config: JSON.stringify({ forges: { "git.example.com": "gitea" } }) });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  expect(w.toasts).toHaveLength(1);
  expect(w.toasts[0]).toMatch(/^open\.json: .*gitea/);
});

test("a broken open.json is a toast, and the built-in apps still work", async ($, on) => {
  const w = world(on, { config: "{ not json" });
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "code" });
  await pane.unmount();
  expect(w.toasts).toHaveLength(1);
  expect(w.toasts[0]).toMatch(/^open\.json:/);
  expect(w.launched).toEqual([[`${BIN}/code`, "/repo"]]);
});

test("a broken open.json is a toast in /git too", async ($, on) => {
  const w = world(on, { config: "[1, 2]" });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  expect(w.toasts).toHaveLength(1);
  expect(w.toasts[0]).toMatch(/^open\.json:/);
});

test("a link with no browser installed says so and starts nothing", async ($, on) => {
  const w = world(on, { installed: ["code", "nautilus"] });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "pr" });
  await pane.unmount();
  expect(w.launched).toEqual([]);
  expect(w.toasts).toEqual(["No browser app is installed to open the link"]);
});

// On the graphical surfaces a row is text with a quiet button at its end; the checks are the style's
// (`expectNative`), what the pane says, and that a press does what a key does in the terminal.
for (const surface of ["desktop", "vscode"] as const) {
  /** The pane as the host opens it: titled with its menu's name. */
  const mount = ($: Engine, title: string) =>
    $.ui.mount({ ...PANE, props: { ...PANE.props, title }, surface });
  /** What the mounted pane's Text shows, in order; a Text inside a Text is one line, once. */
  const said = async (pane: Pick<Mounted, "findAll">) => [
    ...new Set((await pane.findAll({ type: "Text" })).map((t) => t.text)),
  ];

  test(`${surface}: /git draws a row per action, and a press runs it`, async ($, on) => {
    const w = world(on);
    await start($, on, surface);
    await $.command.run({ ...RUN, command: "git" });
    await clock.advance(SETTLE_MS);
    const pane = await $.ui.mount({ ...PANE, surface });
    await expectNative(pane);
    // The toolbar says which repository the rows act on; the pane's own title is the host's.
    expect(await said(pane)).toEqual(
      expect.arrayContaining(["me/repo", "Open repository", "github.com", "Open pull request #12"]),
    );
    for (const key of ["pr", "copy"])
      expect(await pane.find({ type: "Button", key })).toBeDefined();
    // The branch has a pull request already, so there is none to create: a row with no button.
    expect(await pane.find({ type: "Button", key: "create" })).toBeUndefined();
    expect(await pane.find({ type: "Text", text: "Create pull request" })).toBeDefined();
    await pane.press({ key: "pr" });
    await pane.unmount();
    expect(w.launched).toEqual([[`${BIN}/xdg-open`, "https://github.com/me/repo/pull/12"]]);
    await $.command.run({ ...RUN, command: "git" });
    await clock.advance(SETTLE_MS);
    const again = await $.ui.mount({ ...PANE, surface });
    await again.press({ key: "copy" });
    await again.unmount();
    expect(w.launched).toHaveLength(1);
    expect(w.copied).toEqual(["feat/x"]);
  });

  test(`${surface}: without a pull request, create is a button`, async ($, on) => {
    const w = world(on, { pr: null });
    await start($, on, surface);
    await $.command.run({ ...RUN, command: "git" });
    await clock.advance(SETTLE_MS);
    const pane = await $.ui.mount({ ...PANE, surface });
    await expectNative(pane);
    await pane.press({ key: "create" });
    await pane.unmount();
    expect(w.launched).toContainEqual([
      `${BIN}/xdg-open`,
      "https://github.com/me/repo/compare/main...feat/x?expand=1",
    ]);
  });

  test(`${surface}: /open draws the folder menu, and a press opens the terminal`, async ($, on) => {
    const w = world(on, { installed: [...DEFAULT_INSTALLED, "xdg-terminal-exec"] });
    await start($, on, surface);
    await $.command.run({ ...RUN, command: "open" });
    await clock.advance(SETTLE_MS);
    const pane = await mount($, "Open folder");
    await expectNative(pane);
    const keys = (await pane.findAll({ type: "Button" })).map((b) => b.key);
    expect(keys).toEqual(expect.arrayContaining(["code", "terminal", "copy"]));
    expect(keys).not.toContain("notes");
    // An app that is not installed keeps its row and says so, with no button to press.
    expect(keys).not.toContain("smerge");
    expect(await said(pane)).toEqual(expect.arrayContaining(["Sublime Merge", "not installed"]));
    expect(await said(pane)).toContain("Terminal");
    expect(await said(pane)).not.toContain("Notes");
    await pane.press({ key: "terminal" });
    await pane.unmount();
    expect(w.launched).toEqual([[XDG, "--dir=/repo"]]);
    expect(w.launchCwds).toEqual(["/repo"]);
  });

  test(`${surface}: no row carries a hotkey and no hint is drawn`, async ($, on) => {
    world(on);
    await start($, on, surface);
    await $.command.run({ ...RUN, command: "open" });
    await clock.advance(SETTLE_MS);
    const pane = await mount($, "Open folder");
    for (const b of await pane.findAll({ type: "Button" })) expect(b.props.hotkey).toBeUndefined();
    expect((await said(pane)).join(" ")).not.toMatch(/Enter|Esc/);
    await pane.unmount();
  });

  test(`${surface}: an app from open.json is a row with a button`, async ($, on) => {
    const w = world(on, {
      installed: [...DEFAULT_INSTALLED, "idea"],
      config: JSON.stringify({
        apps: [{ id: "idea", label: "IntelliJ", command: "idea", dir: ["{dir}"] }],
      }),
    });
    await start($, on, surface);
    await $.command.run({ ...RUN, command: "open" });
    await clock.advance(SETTLE_MS);
    const pane = await mount($, "Open folder");
    await expectNative(pane);
    expect(await said(pane)).toContain("IntelliJ");
    await pane.press({ key: "idea" });
    await pane.unmount();
    expect(w.launched).toEqual([[`${BIN}/idea`, "/repo"]]);
  });
}

// A press is taken only once the rows have stood still, and one at a time.

test("a press just after the rows come is ignored, and taken after the settling time", async ($, on) => {
  const w = world(on);
  await start($, on);
  // No settling here: the Enter that ran the command arrives again as the menu opens.
  await $.command.run({ ...RUN, command: "open" });
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "code" });
  await clock.advance(SETTLE_MS - 1);
  await pane.press({ key: "kit-key-1" });
  expect(w.launched).toEqual([]);
  expect(w.closed).toEqual([]);
  await clock.advance(1);
  await pane.press({ key: "code" });
  await pane.unmount();
  expect(w.launched).toEqual([[`${BIN}/code`, "/repo"]]);
});

test("a press while another is under way is dropped", async ($, on) => {
  const hold: { release?: () => void } = {};
  const w = world(on, { hold });
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  const first = pane.press({ key: "code" });
  for (let i = 0; i < 20 && !hold.release; i++) await clock.advance(0);
  expect(hold.release).toBeDefined();
  await pane.press({ key: "files" });
  hold.release?.();
  await first;
  await pane.unmount();
  expect(w.launched).toEqual([[`${BIN}/code`, "/repo"]]);
});

// A command that ran out of time is not a program that is missing.

test("a gh that times out is `gh could not say`, not `gh not installed`", async ($, on) => {
  world(on, { gh: "timeout" });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  const text = await paneText($);
  expect(text).toContain("gh could not say");
  expect(text).not.toContain("gh not installed");
});

test("a gh that is not installed says so", async ($, on) => {
  world(on, { gh: "timeout", installed: ["xdg-open"], noGh: true });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  expect(await paneText($)).toContain("gh not installed");
});

// Where the forge's pages are.

test("a web remote keeps its port and scheme, and open.json names the host with its port", async ($, on) => {
  const w = world(on, {
    remote: "http://git.example.com:8443/team/repo.git",
    config: JSON.stringify({ forges: { "git.example.com:8443": "gitlab" } }),
  });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "repo" });
  await pane.unmount();
  expect(w.launched).toEqual([[`${BIN}/xdg-open`, "http://git.example.com:8443/team/repo"]]);
});

test("a branch that tracks another name links the upstream's", async ($, on) => {
  const w = world(on, { upstream: "origin/feature/real-name", pr: null });
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  await pane.press({ key: "branch" });
  await pane.unmount();
  expect(w.launched).toEqual([
    [`${BIN}/xdg-open`, "https://github.com/me/repo/tree/feature/real-name"],
  ]);
});

// An installed terminal launcher that has no terminal chosen is not a row to press.

test("/open Terminal is `not set up` while the launcher has no terminal chosen", async ($, on) => {
  const w = world(on, { installed: [...DEFAULT_INSTALLED, "xdg-terminal-exec"], printId: 1 });
  await start($, on);
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  expect(await paneText($)).toContain("not set up");
  const pane = await $.ui.mount({ ...PANE, surface: "terminal" });
  expect(await pane.find({ type: "Button", key: "terminal" })).toBeUndefined();
  await pane.press({ key: "kit-key-5" });
  await pane.unmount();
  expect(w.toasts).toEqual(["Terminal: not set up"]);
  expect(w.launched).toEqual([]);
});

// The checkout's click, where the engine floats a cell beside the prompt: the decision, the drawing
// and the cell a `BesidePrompt` render is answered with.

/** The menu a popover is drawn from: the folder menu, as `buildFolder` makes it. */
const FOLDER: Menu = {
  kind: "folder",
  title: "Open folder",
  rows: [
    { id: "code", label: "VS Code", action: { kind: "launch", argv: ["code"] } },
    { id: "zed", label: "Zed", unavailable: "not installed" },
    { id: "files", label: "Files", action: { kind: "launch", argv: ["nautilus"] } },
    { id: "copy", label: "Copy path", action: { kind: "copy", text: "/repo", what: "path" } },
  ],
};

test("only the footer's click on a fullscreen terminal with room floats the menu", () => {
  const room = { columns: 40, rows: 8 };
  const click = {
    origin: { kind: "plugin", name: "footer" },
    presentation: { isFullscreen: true },
  };
  expect(asksForFloat(click, room)).toBe(true);
  // An engine that names no plugin still asks the same way; one that names another plugin does not.
  expect(asksForFloat({ ...click, origin: { kind: "plugin" } }, room)).toBe(true);
  expect(asksForFloat({ ...click, origin: { kind: "plugin", name: "spellfix" } }, room)).toBe(
    false,
  );
  // A person typing `/open`, the main screen, no cell at all, and a cell too small to hold a
  // dropdown: each of them opens the pane instead.
  expect(asksForFloat({ ...click, origin: { kind: "composer" } }, room)).toBe(false);
  expect(asksForFloat({ ...click, presentation: { isFullscreen: false } }, room)).toBe(false);
  expect(asksForFloat(click, undefined)).toBe(false);
  expect(asksForFloat(click, { columns: 20, rows: 8 })).toBe(false);
  expect(asksForFloat(click, { columns: 40, rows: 3 })).toBe(false);
});

test("the popover is the pre-sheet dropdown: padded labels, no numbers, Close in the foot", () => {
  const room = { columns: 40, rows: 8 };
  const lines = drawPopover(FOLDER, room) as Line[];
  const said = (n: number) => (lines[n]?.spans ?? []).map((s) => s.text).join("");
  // The title in the top rule, one row per choice, and the foot: no Close row, no digit before a row.
  expect(lines).toHaveLength(FOLDER.rows!.length + 2);
  expect(said(0)).toContain("Open folder");
  expect(said(1)).toMatch(/^│ {2}VS Code/);
  expect(lines.some((line) => line.spans.some((s) => s.text === "Close"))).toBe(false);
  // The foot carries the one control this drawing has, in the edge itself.
  const foot = lines.at(-1);
  expect(foot?.spans.some((s) => s.hit === CLOSE)).toBe(true);
  expect(foot?.spans.map((s) => s.text).join("")).toMatch(/Close/);
  expect(closeOf(CLOSE)).toBe("close");
  // Rows are targets; a row that cannot run is dim, says why, and explains when pressed.
  const hits = lines.flatMap((line) => line.spans.flatMap((s) => (s.hit ? [s.hit] : [])));
  expect(hits).toContain("code");
  expect(hits).toContain("copy");
  expect(hits).toContain("zed");
  expect(lines.some((line) => line.spans.some((s) => s.text.includes("not installed")))).toBe(true);
  // Every row is the same width, the widest label's note column included.
  expect(new Set(lines.map((l) => spansWidth(l.spans))).size).toBe(1);
});

test("a menu with choices left over pages by a row of its own, and says how many", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    id: `app${i}`,
    label: `App ${i}`,
    action: { kind: "launch" as const, argv: ["app"] },
  }));
  const room = { columns: 40, rows: 8 };
  const menu: Menu = { ...FOLDER, rows };
  const said = (lines: Line[]) => lines.flatMap((l) => l.spans.map((s) => s.text)).join("");
  const first = drawPopover(menu, room, 0) as Line[];
  // The room holds six rows; one is the page's own, so five choices show and none is lost.
  expect(first.some((line) => line.spans.some((s) => s.hit === PAGE))).toBe(true);
  expect(said(first)).toContain("App 4");
  expect(said(first)).not.toContain("App 9");
  const start = nextStart(menu, room, 0);
  expect(start).toBeGreaterThan(0);
  const second = drawPopover(menu, room, start) as Line[];
  expect(said(second)).not.toEqual(said(first));
  // At the last page it starts again at the first: every choice is reachable by pointer.
  expect(nextStart(menu, room, start + start + 1)).toBe(0);
  // The notes stand in one column on both pages: the layout measures every row, not the window.
  const noted: Menu = {
    ...menu,
    rows: menu.rows!.map((row, i) => ({ ...row, description: i % 2 ? `deed ${i}` : undefined })),
  };
  const column = (lines: Line[]) =>
    lines
      .map((l) => l.spans.map((s) => s.text).join(""))
      .map((text) => text.indexOf("deed "))
      .filter((at) => at > 0);
  // Every note starts at the same cell, in both windows of the same menu, however many each shows.
  const windows = [
    column(drawPopover(noted, room, 0) as Line[]),
    column(drawPopover(noted, room, nextStart(noted, room, 0)) as Line[]),
  ];
  expect(windows[0]?.length).toBeGreaterThan(0);
  expect(windows[1]?.length).toBeGreaterThan(0);
  expect(new Set(windows.flat()).size).toBe(1);
  // A menu that fits has no such row, and its choices keep every row of the room.
  const short = drawPopover(FOLDER, room) as Line[];
  expect(short.some((line) => line.spans.some((s) => s.hit === PAGE))).toBe(false);
  expect(short).toHaveLength(FOLDER.rows!.length + 2);
});

test("a room too small for a dropdown draws nothing, so the pane takes the menu", () => {
  expect(drawPopover(FOLDER, { columns: 20, rows: 8 })).toBeUndefined();
  expect(drawPopover(FOLDER, { columns: 40, rows: 3 })).toBeUndefined();
});

/** The git menu, as `buildGit` makes it: a repository in the context, rows that cannot run. */
const GIT: Menu = {
  kind: "git",
  title: "Git",
  context: "me/repo",
  rows: [
    { id: "repo", label: "Open repository", unavailable: "no supported remote" },
    { id: "branch", label: "Open branch", unavailable: "no supported remote" },
    {
      id: "copy",
      label: "Copy branch name",
      action: { kind: "copy", text: "feat/x", what: "branch" },
    },
  ],
};

test("the branch's menu is the same dropdown: its context in the rule, its rows as they are", () => {
  const room = { columns: 40, rows: 8 };
  const lines = drawPopover(GIT, room) as Line[];
  const top = lines[0]?.spans.map((s) => s.text).join("") ?? "";
  // The menu's own name and the repository it acts on, in the top rule, then its rows.
  expect(top).toContain("Git");
  expect(top).toContain("me/repo");
  expect(lines).toHaveLength(GIT.rows!.length + 2);
  const notes = lines.map((l) => l.spans.map((s) => s.text).join(""));
  expect(notes.join("\n")).toContain("no supported");
  expect(notes[0]).toContain("me/repo");
  // A row that cannot run keeps its place and is still a target: the click explains why.
  const hits = lines.flatMap((line) => line.spans.flatMap((s) => (s.hit ? [s.hit] : [])));
  expect(hits).toContain("repo");
  expect(hits).toContain("branch");
  expect(hits).toContain("copy");
});

test("a typed /git is the pane on every terminal, and a footer click with no cell too", async ($, on) => {
  const w = world(on);
  await start($, on);
  await $.command.run({ ...RUN, command: "git" });
  await clock.advance(SETTLE_MS);
  expect(w.opened).toEqual(["open"]);
  // The same command from a control, with no `BesidePrompt` render to report a room.
  await $.command.run({ ...RUN, command: "git", origin: { kind: "plugin", name: "footer" } });
  await clock.advance(SETTLE_MS);
  expect(w.opened).toEqual(["open", "open"]);
  expect(await paneText($)).toContain("Git");
});

test("a click on the checkout with no cell beside the prompt takes the pane, as /open does", async ($, on) => {
  const w = world(on);
  await start($, on);
  // The footer's click runs the canonical command, with `origin` naming the plugin that ran it;
  // with no `BesidePrompt` render there is no room, so the pane is what opens.
  await $.command.run({ ...RUN, command: "open", origin: { kind: "plugin", name: "footer" } });
  await clock.advance(SETTLE_MS);
  expect(w.opened).toEqual(["open"]);
  expect(await paneText($)).toContain("Open folder");
});

test("a click on the checkout floats the menu from the cell that reported a room", async ($, on) => {
  const w = world(on);
  await start($, on);
  const cell = await $.ui.mount({
    plugin: "open",
    surface: "terminal",
    component: "BesidePrompt",
    props: { maxColumns: 20, floatColumns: 60, floatRows: 12, isWorking: false, view: {} },
    viewport: { columns: 160, rows: 45, isFullscreen: true },
  });
  // With no menu up the cell draws nothing of its own; its room is what the click reads.
  expect(await cell.findAll({ type: "Client" })).toEqual([]);
  await $.command.run({ ...RUN, command: "open", origin: { kind: "plugin", name: "footer" } });
  await clock.advance(SETTLE_MS);
  expect(w.opened).toEqual([]);
  expect(await cell.findAll({ type: "Client" })).toHaveLength(1);
  await cell.unmount();
});

test("the menu is drawn no wider than what a cell beside the prompt leaves it", async ($, on) => {
  world(on);
  await start($, on);
  const viewport = { columns: 160, rows: 45, isFullscreen: true };
  const cell = await $.ui.mount({
    plugin: "open",
    surface: "terminal",
    component: "BesidePrompt",
    props: { maxColumns: 53, floatColumns: 40, floatRows: 12, isWorking: false, view: {} },
    viewport,
  });
  const hint = await $.ui.mount({
    plugin: "open",
    component: "PromptHint",
    requestId: "hint",
    props: { isDraft: false, isWorking: false, hint: "? for shortcuts" },
    surface: "terminal",
    viewport,
  });
  await $.command.run({ ...RUN, command: "git", origin: { kind: "plugin", name: "footer" } });
  await clock.advance(SETTLE_MS);
  const width = async () =>
    Number((await cell.find({ type: "Client" }))?.props?.width ?? Number.NaN);
  const whole = await width();
  expect(whole).toBeGreaterThan(28);

  // A pet and the blank before it take 12 columns of the prompt's: the engine cuts what floats at
  // 40 in from the terminal's edge, which is 28 from the prompt's.
  await hint.resize({ columns: 144, rows: 0, in: "kit-ruler" });
  expect(await width()).toBeLessThanOrEqual(28);
  // It goes, and the menu is as wide as it was.
  await hint.resize({ columns: 156, rows: 0, in: "kit-ruler" });
  expect(await width()).toBe(whole);
  await hint.unmount();
  await cell.unmount();
});

/**
 * The footer, as far as a press needs it: its checkout, branch and model, keyed as the real one
 * keys them. Its own `onPress` — the real one runs the command — says it ran with a toast.
 */
const footer = {
  name: "footer",
  register(on: On) {
    // An inline mod is loaded on its own, without this file's imports, so the kit's `paintLines`
    // can't draw it: these are the elements the kit would have drawn.
    /* oxlint-disable react/forbid-elements */
    on("ui.render", { component: "PromptHint" }, async ($, e) => {
      const { Box, Button, Text } = $.ui.resolve(e);
      return (
        <Box flexDirection="row">
          <Button key="path" label="checkout" onPress={() => $.ui.toast("open")}>
            <Text>~/repo</Text>
          </Button>
          <Button key="branch" label="branch" onPress={() => $.ui.toast("git")}>
            <Text>main</Text>
          </Button>
          <Button key="model" label="model" onPress={() => $.ui.toast("model")}>
            <Text>opus</Text>
          </Button>
        </Box>
      );
    });
    /* oxlint-enable react/forbid-elements */
  },
};

test(
  "a press on the footer's checkout or branch opens the menu here, and runs no command",
  { plugins: [footer] },
  async ($, on) => {
    const w = world(on);
    await start($, on);
    const hint = await $.ui.mount({
      plugin: "footer",
      component: "PromptHint",
      requestId: "footer",
      props: { isDraft: false, isWorking: false, hint: "? for shortcuts" },
      surface: "terminal",
      viewport: { columns: 160, rows: 45 },
    });

    // With no `BesidePrompt` render there is no room to float in, so the pane is what opens.
    await hint.press({ key: "path" });
    await clock.advance(SETTLE_MS);
    expect(w.opened).toEqual(["open"]);
    expect(await paneText($)).toContain("Open folder");

    await hint.press({ key: "branch" });
    await clock.advance(SETTLE_MS);
    expect(await paneText($)).toContain("Git");

    // The footer's own `onPress`, which runs `/open` or `/git`, was not reached; a control this
    // mod has no menu for still is.
    await hint.press({ key: "model" });
    expect(w.toasts).toEqual(["model"]);
    await hint.unmount();
  },
);

test("a typed /open is the pane on every terminal", async ($, on) => {
  const w = world(on);
  await start($, on);
  // Fullscreen, but the person typed it: `RUN.origin` is the composer.
  await $.command.run({ ...RUN, command: "open" });
  await clock.advance(SETTLE_MS);
  expect(w.opened).toEqual(["open"]);
});
