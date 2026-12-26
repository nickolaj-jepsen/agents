import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  CombinedAutocompleteProvider,
  type AutocompleteProvider,
  type SlashCommand,
} from "@earendil-works/pi-tui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import completion from "./completion.ts";

const COMMANDS: SlashCommand[] = [
  { name: "model", description: "Select model" },
  { name: "effort", description: "Set thinking effort" },
  { name: "skill:review-api", description: "Review API endpoints" },
  { name: "skill:review-worker", description: "Review background worker" },
  { name: "skill:grill-me", description: "Stress-test a plan" },
];

type EventHandler = (payload: unknown) => void;
type LifecycleHandler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

function createHarness(
  basePath: string,
  options: {
    mode?: string;
    hasUI?: boolean;
    existingEditor?: unknown;
  } = {},
) {
  const eventListeners = new Map<string, EventHandler[]>();
  const handlers = new Map<string, LifecycleHandler>();
  const baseProvider = new CombinedAutocompleteProvider(COMMANDS, basePath);
  let provider: AutocompleteProvider = baseProvider;
  const setEditorComponent = vi.fn();
  const addAutocompleteProvider = vi.fn(
    (wrap: (current: AutocompleteProvider) => AutocompleteProvider) => {
      provider = wrap(provider);
    },
  );

  const pi = {
    on: vi.fn((name: string, handler: LifecycleHandler) => handlers.set(name, handler)),
    events: {
      on: vi.fn((name: string, fn: EventHandler) => {
        const list = eventListeners.get(name) ?? [];
        list.push(fn);
        eventListeners.set(name, list);
      }),
      emit: vi.fn((name: string, payload: unknown) => {
        for (const fn of eventListeners.get(name) ?? []) fn(payload);
      }),
    },
  };

  const ctx = {
    mode: options.mode ?? "tui",
    hasUI: options.hasUI ?? true,
    ui: {
      addAutocompleteProvider,
      getEditorComponent: vi.fn(() => options.existingEditor),
      setEditorComponent,
    },
  };

  completion(pi as unknown as ExtensionAPI);

  return {
    pi,
    ctx,
    baseProvider,
    getProvider: () => provider,
    start: () => handlers.get("session_start")?.({}, ctx as unknown as ExtensionContext),
    addAutocompleteProvider,
    setEditorComponent,
  };
}

function fakeEditor(initialLines: string[], cursor: { line: number; col: number }) {
  let lines = [...initialLines];
  let pos = { ...cursor };
  let showing = false;
  const tryTriggerAutocomplete = vi.fn(() => {
    showing = true;
  });
  return {
    getLines: () => lines,
    getCursor: () => pos,
    isShowingAutocomplete: () => showing,
    tryTriggerAutocomplete,
    setState(nextLines: string[], nextCursor: { line: number; col: number }, isShowing = false) {
      lines = [...nextLines];
      pos = { ...nextCursor };
      showing = isShowing;
    },
  };
}

let tempDir: string;

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), "claude-commands-completion-"));
  writeFileSync(join(tempDir, "notes.txt"), "hello\n");
});

afterEach(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe("inline skill autocomplete provider", () => {
  it("offers matching skills for an inline /prefix and lists only skills for bare /", async () => {
    const h = createHarness(tempDir);
    h.start();
    const signal = new AbortController().signal;

    const rev = await h.getProvider().getSuggestions(["Please /rev"], 0, 11, { signal });
    expect(rev?.prefix).toBe("/rev");
    expect(rev?.items.map((i) => i.value)).toEqual(["/review-api", "/review-worker"]);
    expect(rev?.items.every((i) => "inlineSkill" in i)).toBe(true);

    const all = await h.getProvider().getSuggestions(["Please /"], 0, 8, { signal });
    expect(all?.prefix).toBe("/");
    expect(all?.items.map((i) => i.value).sort()).toEqual([
      "/grill-me",
      "/review-api",
      "/review-worker",
    ]);
  });

  it("leaves leading / commands and ! shell lines to pi's provider", async () => {
    const h = createHarness(tempDir);
    h.start();
    const signal = new AbortController().signal;

    const leading = await h.getProvider().getSuggestions(["/mod"], 0, 4, { signal });
    expect(leading?.items.map((i) => i.value)).toEqual(["model"]);
    expect(leading?.items.every((i) => !("inlineSkill" in i))).toBe(true);

    const shell = await h.getProvider().getSuggestions(["!echo /rev"], 0, 10, { signal });
    expect(shell).toBeNull();

    const multilineCommand = await h
      .getProvider()
      .getSuggestions(["/model foo", "Please /rev"], 1, 11, { signal });
    expect(multilineCommand).toBeNull();
  });

  it("matches before punctuation and on subsequent prose lines, but not mid-word", async () => {
    const h = createHarness(tempDir);
    h.start();
    const signal = new AbortController().signal;

    const beforeComma = await h
      .getProvider()
      .getSuggestions(["Please /rev, check"], 0, 11, { signal });
    expect(beforeComma?.prefix).toBe("/rev");
    expect(beforeComma?.items.map((i) => i.value)).toEqual(["/review-api", "/review-worker"]);

    const secondLine = await h
      .getProvider()
      .getSuggestions(["First line", "Use /grill"], 1, 10, { signal });
    expect(secondLine?.prefix).toBe("/grill");
    expect(secondLine?.items.map((i) => i.value)).toEqual(["/grill-me"]);

    const midWord = await h.getProvider().getSuggestions(["foo/rev"], 0, 7, { signal });
    expect(midWord).toBeNull();

    const insideToken = await h.getProvider().getSuggestions(["Please /review"], 0, 11, { signal });
    expect(insideToken).toBeNull();
  });

  it("does not leak root filesystem completions on unmatched inline /words when force is false", async () => {
    const h = createHarness(tempDir);
    h.start();
    const signal = new AbortController().signal;

    // Confirm the unwrapped provider WOULD leak root filesystem entries for `/etc` / `/tmp`.
    const raw = await h.baseProvider.getSuggestions(["Check /tmp"], 0, 10, {
      signal,
      force: false,
    });
    expect(raw?.items.some((i) => i.value.startsWith("/tmp"))).toBe(true);

    // Wrapped provider suppresses root FS suggestions while typing naturally.
    expect(
      await h.getProvider().getSuggestions(["Check /tmp"], 0, 10, { signal, force: false }),
    ).toBeNull();
    expect(await h.getProvider().getSuggestions(["Check /etc"], 0, 10, { signal })).toBeNull();
    expect(await h.getProvider().getSuggestions(["Please /zzz"], 0, 11, { signal })).toBeNull();
  });

  it("falls through to filesystem completions on forced Tab when no skill matches", async () => {
    const h = createHarness(tempDir);
    h.start();
    const signal = new AbortController().signal;

    const forcedPath = await h.getProvider().getSuggestions(["Check /tmp"], 0, 10, {
      signal,
      force: true,
    });
    expect(forcedPath?.items.some((i) => i.value.startsWith("/tmp"))).toBe(true);

    const forcedSkill = await h.getProvider().getSuggestions(["Please /rev"], 0, 11, {
      signal,
      force: true,
    });
    expect(forcedSkill?.items.map((i) => i.value)).toEqual(["/review-api", "/review-worker"]);
  });

  it("applies inline skill completions with correct spacing, punctuation, and col guard", async () => {
    const h = createHarness(tempDir);
    h.start();
    const signal = new AbortController().signal;

    const menu = await h.getProvider().getSuggestions(["Please /rev"], 0, 11, { signal });
    const item = menu!.items[0]!;

    expect(h.getProvider().applyCompletion(["Please /rev"], 0, 11, item, "/rev")).toEqual({
      lines: ["Please /review-api "],
      cursorLine: 0,
      cursorCol: 19,
    });

    expect(h.getProvider().applyCompletion(["Please /rev now"], 0, 11, item, "/rev")).toEqual({
      lines: ["Please /review-api now"],
      cursorLine: 0,
      cursorCol: 19,
    });

    expect(h.getProvider().applyCompletion(["Please /rev, check"], 0, 11, item, "/rev")).toEqual({
      lines: ["Please /review-api, check"],
      cursorLine: 0,
      cursorCol: 18,
    });

    // Guard when col < prefix.length so slice never wraps around from the end of the row.
    expect(h.getProvider().applyCompletion(["/rev"], 0, 2, item, "/longer-prefix")).toEqual({
      lines: ["/review-apiev"],
      cursorLine: 0,
      cursorCol: 11,
    });

    // Non-inline items still delegate to CombinedAutocompleteProvider.
    const cmdMenu = await h.getProvider().getSuggestions(["/mod"], 0, 4, { signal });
    expect(h.getProvider().applyCompletion(["/mod"], 0, 4, cmdMenu!.items[0]!, "/mod")).toEqual({
      lines: ["/model "],
      cursorLine: 0,
      cursorCol: 7,
    });
  });
});

describe("editor hook tracking and bridge load order", () => {
  it("triggers on text edits, ignores cursor movement, and does not reopen after punctuation acceptance", async () => {
    const h = createHarness(tempDir);
    let hookedEdit: ((editor: ReturnType<typeof fakeEditor>) => void) | undefined;
    const offer = {
      add: vi.fn((hooks: { onEdit: (editor: ReturnType<typeof fakeEditor>) => void }) => {
        hookedEdit = hooks.onEdit;
      }),
    };
    h.pi.events.emit("fireproof:editor-hooks:offer", offer);
    h.start();
    expect(hookedEdit).toBeTypeOf("function");

    const editor = fakeEditor(["Please /rev, check"], { line: 0, col: 11 });
    hookedEdit!(editor);
    expect(editor.tryTriggerAutocomplete).toHaveBeenCalledTimes(1);

    // Accept /review-api right before the comma; editor then calls onEdit after closing menu.
    const signal = new AbortController().signal;
    const menu = await h.getProvider().getSuggestions(editor.getLines(), 0, 11, { signal });
    const applied = h
      .getProvider()
      .applyCompletion(editor.getLines(), 0, 11, menu!.items[0]!, "/rev");
    editor.setState(applied.lines, { line: applied.cursorLine, col: applied.cursorCol }, false);
    hookedEdit!(editor);
    expect(editor.tryTriggerAutocomplete).toHaveBeenCalledTimes(1);

    // Pure cursor movement away and back over `/review-api` must not trigger autocomplete.
    editor.setState(applied.lines, { line: 0, col: applied.lines[0]!.length }, false);
    hookedEdit!(editor);
    editor.setState(applied.lines, { line: 0, col: 18 }, false);
    hookedEdit!(editor);
    expect(editor.tryTriggerAutocomplete).toHaveBeenCalledTimes(1);

    // Editing text back to `/review-ap` DOES trigger autocomplete again.
    editor.setState(["Please /review-ap, check"], { line: 0, col: 17 }, false);
    hookedEdit!(editor);
    expect(editor.tryTriggerAutocomplete).toHaveBeenCalledTimes(2);

    // Already showing autocomplete -> do not trigger again.
    editor.setState(["Please /review-a, check"], { line: 0, col: 16 }, true);
    hookedEdit!(editor);
    expect(editor.tryTriggerAutocomplete).toHaveBeenCalledTimes(2);
  });

  it("handles editor-hooks offer before or during session_start and deduplicates the same bridge", () => {
    const h = createHarness(tempDir);
    const offer = { add: vi.fn() };

    // Simulate prompt-frame answering the session_start request.
    h.pi.events.on("fireproof:editor-hooks:request", () => {
      h.pi.events.emit("fireproof:editor-hooks:offer", offer);
      h.pi.events.emit("fireproof:editor-hooks:offer", offer);
    });
    h.start();

    expect(offer.add).toHaveBeenCalledTimes(1);
    expect(h.addAutocompleteProvider).toHaveBeenCalledTimes(1);
    expect(h.setEditorComponent).not.toHaveBeenCalled();
  });

  it("installs SkillEditor when no bridge or custom editor exists, and preserves an existing editor", () => {
    const standalone = createHarness(tempDir);
    standalone.start();
    expect(standalone.setEditorComponent).toHaveBeenCalledTimes(1);

    const existing = createHarness(tempDir, { existingEditor: {} });
    existing.start();
    expect(existing.addAutocompleteProvider).toHaveBeenCalledTimes(1);
    expect(existing.setEditorComponent).not.toHaveBeenCalled();
  });

  it.each([
    { mode: "print", hasUI: true },
    { mode: "tui", hasUI: false },
  ])("does nothing outside interactive TUI (%o)", ({ mode, hasUI }) => {
    const h = createHarness(tempDir, { mode, hasUI });
    h.start();
    expect(h.addAutocompleteProvider).not.toHaveBeenCalled();
    expect(h.setEditorComponent).not.toHaveBeenCalled();
  });
});
