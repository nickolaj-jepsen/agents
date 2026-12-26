import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import stash from "./stash.ts";

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

function git(cwd: string, args: string[]) {
  execFileSync("git", args, { cwd, env: GIT_ENV, stdio: "ignore" });
}

function initRepo(dir: string) {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-b", "main"]);
  writeFileSync(join(dir, "README.md"), "# test\n");
  git(dir, ["add", "README.md"]);
  git(dir, ["commit", "-m", "init"]);
}

type WidgetFactory = ((tui: unknown, theme: Theme) => Component) | undefined;
type EventHandler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;
type ShortcutHandler = (ctx: ExtensionContext) => unknown;

function createSession(
  cwd: string,
  options: { mode?: string; hasUI?: boolean; initialText?: string } = {},
) {
  const handlers = new Map<string, EventHandler>();
  const shortcuts = new Map<string, ShortcutHandler>();
  let editorText = options.initialText ?? "";
  let widget: WidgetFactory;

  const pi = {
    on: vi.fn((name: string, fn: EventHandler) => handlers.set(name, fn)),
    registerShortcut: vi.fn((key: string, spec: { handler: ShortcutHandler }) =>
      shortcuts.set(key, spec.handler),
    ),
  };

  const setWidget = vi.fn((_key: string, factory: WidgetFactory) => {
    widget = factory;
  });

  const ctx = {
    mode: options.mode ?? "tui",
    hasUI: options.hasUI ?? true,
    sessionManager: { getCwd: () => cwd },
    ui: {
      getEditorText: () => editorText,
      setEditorText: vi.fn((next: string) => {
        editorText = next;
      }),
      setWidget,
    },
  };

  stash(pi as unknown as ExtensionAPI);

  const fgCalls: Array<{ color: string; text: string }> = [];
  const plainTheme = {
    fg: (color: string, text: string) => {
      fgCalls.push({ color, text });
      return text;
    },
    bold: (text: string) => text,
  } as unknown as Theme;

  return {
    ctx,
    setWidget,
    fgCalls,
    getEditorText: () => editorText,
    setEditorText: (next: string) => {
      editorText = next;
    },
    start: () => handlers.get("session_start")?.({}, ctx as unknown as ExtensionContext),
    ctrlS: () => shortcuts.get("ctrl+s")?.(ctx as unknown as ExtensionContext),
    input: (source = "interactive") =>
      handlers.get("input")?.({ source }, ctx as unknown as ExtensionContext),
    hasWidget: () => widget !== undefined,
    renderWidget: (width: number) => widget?.({}, plainTheme).render(width),
  };
}

let rootDir: string;
let agentDir: string;
let prevAgentDir: string | undefined;

beforeEach(() => {
  rootDir = mkdtempSync(join(tmpdir(), "claude-commands-stash-"));
  agentDir = join(rootDir, "agent");
  mkdirSync(agentDir, { recursive: true });
  prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
});

afterEach(() => {
  if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
  rmSync(rootDir, { recursive: true, force: true });
});

describe("stash repository and path keying", () => {
  it("shares stash between a git repo, its linked worktree, and a symlink", () => {
    const repo = join(rootDir, "repo");
    const wt = join(rootDir, "wt");
    const link = join(rootDir, "repo-link");
    initRepo(repo);
    git(repo, ["worktree", "add", "-b", "feature", wt]);
    symlinkSync(repo, link);

    const s1 = createSession(repo, { initialText: "shared draft" });
    s1.start();
    s1.ctrlS();

    const sWorktree = createSession(wt);
    sWorktree.start();
    expect(sWorktree.hasWidget()).toBe(true);
    expect(sWorktree.renderWidget(100)?.[0]).toContain("shared draft");

    const sLink = createSession(link);
    sLink.start();
    sLink.ctrlS();
    expect(sLink.getEditorText()).toBe("shared draft");
  });

  it("isolates a submodule from its parent repo and isolates distinct non-git folders", () => {
    const parent = join(rootDir, "parent");
    const subSource = join(rootDir, "sub-source");
    initRepo(parent);
    initRepo(subSource);
    execFileSync(
      "git",
      ["-c", "protocol.file.allow=always", "submodule", "add", subSource, "sub"],
      { cwd: parent, env: GIT_ENV, stdio: "ignore" },
    );
    const sub = join(parent, "sub");

    const sParent = createSession(parent, { initialText: "parent draft" });
    sParent.start();
    sParent.ctrlS();

    const sSub = createSession(sub);
    sSub.start();
    expect(sSub.hasWidget()).toBe(false);

    const dirA = join(rootDir, "dir-a");
    const dirB = join(rootDir, "dir-b");
    mkdirSync(dirA);
    mkdirSync(dirB);
    const sa = createSession(dirA, { initialText: "plain A" });
    sa.start();
    sa.ctrlS();

    const sb = createSession(dirB);
    sb.start();
    expect(sb.hasWidget()).toBe(false);
  });
});

describe("ctrl+s stash, pop, swap, permissions, and input restore", () => {
  it("stashes with 0700 dir and 0600 file permissions, swaps, and pops cleanly", () => {
    const work = join(rootDir, "work");
    mkdirSync(work);
    const s = createSession(work, { initialText: "first draft" });
    s.start();

    s.ctrlS();
    expect(s.getEditorText()).toBe("");
    expect(s.hasWidget()).toBe(true);

    const stashDir = join(agentDir, "prompt-stash");
    expect(statSync(stashDir).mode & 0o777).toBe(0o700);
    const files = readdirSync(stashDir);
    expect(files).toHaveLength(1);
    const stashFile = join(stashDir, files[0]!);
    expect(statSync(stashFile).mode & 0o777).toBe(0o600);

    // Swap: typing a second draft and pressing ctrl+s restores first and stashes second.
    s.setEditorText("second draft");
    s.ctrlS();
    expect(s.getEditorText()).toBe("first draft");
    expect(s.renderWidget(100)?.[0]).toContain("second draft");

    // Pop on empty editor deletes the stash file and clears the widget.
    s.setEditorText("   ");
    s.ctrlS();
    expect(s.getEditorText()).toBe("second draft");
    expect(s.hasWidget()).toBe(false);
    expect(existsSync(stashFile)).toBe(false);
  });

  it("does not drop a draft when ctrl+s is pressed before session_start", () => {
    const work = join(rootDir, "early");
    mkdirSync(work);
    const s = createSession(work, { initialText: "early bird" });

    // No s.start() yet!
    s.ctrlS();
    expect(s.getEditorText()).toBe("");
    expect(s.hasWidget()).toBe(true);

    const files = readdirSync(join(agentDir, "prompt-stash"));
    expect(files).toHaveLength(1);

    // Restore works in the same session and in a fresh one.
    const s2 = createSession(work);
    s2.start();
    s2.ctrlS();
    expect(s2.getEditorText()).toBe("early bird");
  });

  it("auto-restores on interactive input when editor is empty, and ignores non-interactive or non-empty editor", () => {
    const work = join(rootDir, "restore");
    mkdirSync(work);
    const s = createSession(work, { initialText: "parked prompt" });
    s.start();
    s.ctrlS();

    // Non-interactive input leaves stash intact.
    s.input("extension");
    expect(s.getEditorText()).toBe("");
    expect(s.hasWidget()).toBe(true);

    // Interactive input while editor already has newly typed text leaves both intact.
    s.setEditorText("already typing");
    s.input("interactive");
    expect(s.getEditorText()).toBe("already typing");
    expect(s.hasWidget()).toBe(true);

    // Interactive input with empty editor restores the stashed draft.
    s.setEditorText("");
    s.input("interactive");
    expect(s.getEditorText()).toBe("parked prompt");
    expect(s.hasWidget()).toBe(false);
  });

  it.each([
    { mode: "print", hasUI: true },
    { mode: "tui", hasUI: false },
  ])("is a no-op outside interactive TUI (%o)", ({ mode, hasUI }) => {
    const work = join(rootDir, "headless");
    mkdirSync(work);
    const writer = createSession(work, { initialText: "keep me" });
    writer.start();
    writer.ctrlS();

    const headless = createSession(work, { mode, hasUI, initialText: "ignored" });
    headless.start();
    headless.ctrlS();
    headless.setEditorText("");
    headless.input("interactive");
    expect(headless.hasWidget()).toBe(false);

    // Original stash on disk is untouched.
    const check = createSession(work);
    check.start();
    check.ctrlS();
    expect(check.getEditorText()).toBe("keep me");
  });
});

describe("concurrent sessions, corrupted JSON, and unwritable paths", () => {
  it("stays consistent across concurrent sessions on the same repo", () => {
    const repo = join(rootDir, "concurrent");
    const wt = join(rootDir, "concurrent-wt");
    initRepo(repo);
    git(repo, ["worktree", "add", "-b", "wt", wt]);

    const a = createSession(repo);
    const b = createSession(wt);
    a.start();
    b.start();

    // B stashes while A is open -> A swaps without clobbering B's draft.
    b.setEditorText("from B");
    b.ctrlS();
    a.setEditorText("from A");
    a.ctrlS();
    expect(a.getEditorText()).toBe("from B");
    expect(a.renderWidget(100)?.[0]).toContain("from A");

    // B pops A's stash -> A submitting an interactive prompt must NOT resurrect it and clears its stale widget.
    b.ctrlS();
    expect(b.getEditorText()).toBe("from A");
    a.setEditorText("");
    a.input("interactive");
    expect(a.getEditorText()).toBe("");
    expect(a.hasWidget()).toBe(false);

    // B stashes again -> A (which has no in-memory stash) auto-restores it on interactive input.
    b.setEditorText("latest from B");
    b.ctrlS();
    a.input("interactive");
    expect(a.getEditorText()).toBe("latest from B");
    expect(a.hasWidget()).toBe(false);
  });

  it.each(["{not json", "null", '{"at":"2026-01-01"}', '{"text":"   \\n\\t  ","at":"2026-01-01"}'])(
    "ignores invalid or whitespace-only stash JSON (%s)",
    (payload) => {
      const work = join(rootDir, "corrupt");
      mkdirSync(work, { recursive: true });
      // Seed valid file first to locate the exact stash path, then overwrite it.
      const seed = createSession(work, { initialText: "seed" });
      seed.start();
      seed.ctrlS();
      const stashDir = join(agentDir, "prompt-stash");
      const stashFile = join(stashDir, readdirSync(stashDir)[0]!);
      writeFileSync(stashFile, payload);

      const reader = createSession(work);
      reader.start();
      expect(reader.hasWidget()).toBe(false);
      reader.ctrlS();
      expect(reader.getEditorText()).toBe("");
    },
  );

  it("falls back to in-memory stash when disk path is unwritable and cleans up temp files on rename failure", () => {
    // 1. prompt-stash is a regular file -> mkdirSync fails.
    const work = join(rootDir, "unwritable");
    mkdirSync(work);
    writeFileSync(join(agentDir, "prompt-stash"), "blocker");

    const s = createSession(work, { initialText: "in-memory only" });
    s.start();
    s.ctrlS();
    expect(s.getEditorText()).toBe("");
    expect(s.hasWidget()).toBe(true);

    // Restoring must still return the in-memory draft (not wipe it by re-reading missing disk file).
    s.ctrlS();
    expect(s.getEditorText()).toBe("in-memory only");
    expect(s.hasWidget()).toBe(false);

    // 2. Target stash file path is a directory -> writeFileSync(tmp) succeeds, renameSync fails with EISDIR; tmp is cleaned up.
    rmSync(join(agentDir, "prompt-stash"), { force: true });
    const seed = createSession(work, { initialText: "locate" });
    seed.start();
    seed.ctrlS();
    const stashDir = join(agentDir, "prompt-stash");
    const stashFile = join(stashDir, readdirSync(stashDir)[0]!);
    rmSync(stashFile, { force: true });
    mkdirSync(stashFile);

    const s2 = createSession(work, { initialText: "survives rename failure" });
    s2.start();
    s2.ctrlS();
    expect(s2.getEditorText()).toBe("");
    expect(readdirSync(stashDir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    s2.ctrlS();
    expect(s2.getEditorText()).toBe("survives rename failure");
  });
});

describe("StashLine rendering", () => {
  it("strips CRLF line endings cleanly and truncates to preview and terminal widths", () => {
    const work = join(rootDir, "render");
    mkdirSync(work);
    const s = createSession(work, { initialText: "First line with CRLF\r\nSecond line" });
    s.start();
    s.ctrlS();

    const wide = s.renderWidget(120)!;
    expect(wide).toHaveLength(1);
    expect(wide[0]).toBe("stashed (ctrl+s restores): First line with CRLF");
    expect(wide[0]).not.toContain("\r");
    expect(wide[0]).not.toContain("Second line");
    expect(s.fgCalls.at(-1)?.color).toBe("dim");

    // Long first line (>60 chars) gets preview ellipsis, and narrow width truncates cleanly.
    const longDraft = "A".repeat(80);
    s.setEditorText(longDraft);
    s.ctrlS();
    const previewed = s.renderWidget(120)![0]!;
    expect(previewed).toBe(`stashed (ctrl+s restores): ${"A".repeat(60)}…`);

    const narrow = s.renderWidget(35)![0]!;
    expect(narrow.length).toBeLessThanOrEqual(35);
    expect(narrow.endsWith("…")).toBe(true);
  });
});
