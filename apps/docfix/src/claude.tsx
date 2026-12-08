/**
 * The Claude Code half of docfix: the tool, the /docfix pane, the status-line count and the read
 * reminder. What a call does to the queue is the core's (`../core/docfix.ts`), the one pi's half
 * runs.
 *
 * While any are open, a band above the prompt counts them; a click on it opens the pane.
 *
 * In the terminal the pane is the screen pi draws too (`../core/screen.ts`), painted by the kit
 * with its own focus: each suggestion is set to apply, dismiss or neither, and the main action
 * carries that out: the dismissed ones are kept as dismissed, and the applied ones are drafted as
 * one prompt in the person's prompt box, never sent. Close asks before it throws the choices away.
 *
 * Desktop and VS Code keep their graphical pane: a row starts folded and opens to its claim and
 * evidence, and closing the pane carries the choices out.
 */
import { atom, read, update } from "claude-code";
import type { EngineInterface, Register, ToolCallResult } from "claude-code";
import {
  applyPrompt,
  byTarget,
  dismiss,
  docTargets,
  fileName,
  INPUT_SCHEMA,
  normalizeTarget,
  openQueue,
  parse,
  plan,
  readReminder,
  readsInCommand,
  serialize,
  STORE_DIR,
  toggleChoice,
  TOOL_DESCRIPTION,
  TOOL_NAME,
  TOOL_SEARCH_HINT,
  TOOL_TITLE,
  TOOL_WHEN_TO_USE,
  type Choice,
  type Input,
  type Suggestion,
} from "./lib/docfix";
import type { Said, View } from "./claude/types.d.ts";
import {
  rowHit,
  drawReaderParts,
  drawScreen,
  isScreenHit,
  keyIntent,
  reduce,
  zoneAt,
  type Intent,
  type ScreenOptions,
  type ScreenState,
  WHEEL_ROWS,
} from "./lib/screen";
import { statusBand } from "@agents/kit-band/terminal.ts";
import { captionFrameLayout } from "@agents/kit-frame/contract.ts";
import { chordKey } from "@agents/kit-core/chords.ts";
import { can, ctxOf } from "@agents/kit-core/surfaces.ts";
import { blank, cellWidth } from "@agents/kit-core/lines.ts";
import { guiOf, isGui, paneOptions } from "@agents/kit-core/paint/host.tsx";
import {
  keysHint,
  paintLines,
  ring,
  ringKey,
  ringLanding,
  scrollPane,
  stack,
} from "@agents/kit-core/paint/claude.tsx";
import { statusBand as statusBandGui } from "@agents/kit-band/gui.tsx";
import { queuePane, readHit, SUBMIT } from "./claude/queue.tsx";

const PANE = "docfix";
/** The control the band above the prompt is: a click on it opens the pane. */
const BAND = "docfix:open";

// Change the tag when a suggestion's fields change: it declines what an earlier version stored.
const queue = atom({ plugin: "docfix", key: "queue" } as const, [] as Suggestion[], {
  shape: "queue-1",
});
const choices = atom({ plugin: "docfix", key: "choices" } as const, {} as Record<string, Choice>, {
  shape: "choices-1",
});
/** The key of the pane element holding the focus ring, on a graphical surface. */
const focused = atom({ plugin: "docfix", key: "focused" } as const, null as string | null);
const expanded = atom({ plugin: "docfix", key: "expanded" } as const, [] as string[], {
  shape: "expanded-3",
});
/** Whether the rest of a long queue is shown: a graphical surface lists the first few. */
const showAll = atom({ plugin: "docfix", key: "showAll" } as const, false);
/** Whether the pane is up: the band above the prompt steps aside while it is. */
const said = atom(
  { plugin: "docfix", key: "notice" } as const,
  { text: "", status: "warning" } as Said,
  { shape: "notice-4" },
);

/** The terminal screen's own state; what is set lives in `choices`, as on a graphical surface. */
const view = atom(
  { plugin: "docfix", key: "view" } as const,
  {
    focus: null,
    reader: null,
    scroll: { list: 0, detail: 0 },
    confirming: false,
    dismissed: 0,
  } as View,
  { shape: "view-1" },
);
/** Whether the pane holds the keyboard, as far as the engine says: it lights the keyboard hint. */
const keys = atom({ plugin: "docfix", key: "keys" } as const, false, { shape: "keys-1" });

const say = ($: EngineInterface, text: string, status: Said["status"] = "warning") =>
  update($, said, () => ({ text, status }));

type Place = { root: string; dir: string };

async function rootOf($: EngineInterface, cwd: string) {
  const top = await $.process
    .run(["git", "rev-parse", "--show-toplevel"], { cwd })
    .catch(() => null);
  return top?.exitCode === 0 ? top.stdout.trim() : "";
}

/** The suggestions folder under the checkout's store; `make` creates it when it is missing. */
async function place($: EngineInterface, make = true): Promise<Place | string> {
  const root = await rootOf($, await $.session.cwd());
  if (!root) return "not inside a git repository, so there are no repo docs to file against";
  const dir = `${root}/.agents/store/${STORE_DIR}`;
  if (make && !(await $.fs.exists(dir))) {
    const made = await $.process.run(["mkdir", "-p", "--", dir]).catch(() => null);
    if (made?.exitCode !== 0) return `cannot create ${dir}`;
  }
  return { root, dir };
}

/** `<session>\0<doc>` for each doc a session was reminded of, so each gets one reminder. */
const reminded = new Set<string>();

/**
 * The reminder for docs this session hasn't read yet, or undefined; only in a checkout with a
 * store (`.agents/store`), so a repository that never kept one is left quiet.
 */
async function reminderFor($: EngineInterface, paths: readonly string[]) {
  if (paths.length === 0) return undefined;
  const cwd = await $.session.cwd();
  const root = await rootOf($, cwd);
  if (!root || !(await $.fs.exists(`${root}/.agents/store`))) return undefined;
  const session = await $.session.id();
  const fresh = docTargets(paths, cwd, root).filter((t) => !reminded.has(`${session}\0${t}`));
  const tracked: string[] = [];
  for (const target of fresh) {
    const ls = await $.process.run(["git", "ls-files", "--error-unmatch", "--", target], {
      cwd: root,
    });
    if (ls.exitCode === 0) tracked.push(target);
  }
  for (const target of tracked) reminded.add(`${session}\0${target}`);
  return tracked.length > 0 ? readReminder(tracked) : undefined;
}

/** `done` with the reminder after it, when the call read a doc for the first time. */
async function withReminder<T extends ToolCallResult>(
  $: EngineInterface,
  done: T,
  paths: readonly string[],
): Promise<T> {
  if (done.deny !== undefined || done.isError) return done;
  const text = await reminderFor($, paths).catch(() => undefined);
  return text ? { ...done, context: [...(done.context ?? []), text] } : done;
}

/**
 * What each suggestion file stood at when it was last read (`$.fs.stat`'s `version`), so a write
 * or a removal lands only while the file still stands there. Another session that changed the
 * file meanwhile makes it a miss, and the later writer's older copy does not overwrite it.
 */
const versions = new Map<string, number>();

async function loadAll($: EngineInterface, dir: string): Promise<Suggestion[]> {
  const entries = await $.fs.list(dir).catch(() => []);
  const loaded = await Promise.all(
    entries
      .filter((entry) => entry.kind === "file" && entry.name.endsWith(".md"))
      .map(async (entry) => {
        const path = `${dir}/${entry.name}`;
        // Stat first, then read: a change between the two is then a miss, not a lost update.
        const at = await $.fs.stat(path).catch(() => undefined);
        if (at?.version !== undefined) versions.set(path, at.version);
        return parse(await $.fs.read(path).catch(() => ""));
      }),
  );
  return loaded.filter((s): s is Suggestion => s !== null);
}

/** False when another session changed the file since it was read: nothing is written then. */
async function save($: EngineInterface, dir: string, s: Suggestion): Promise<boolean> {
  const path = `${dir}/${fileName(s.id)}`;
  const done = await $.fs.write(path, serialize(s), { ifVersion: versions.get(path) ?? 0 });
  if (done.isSet) versions.set(path, done.version);
  return done.isSet;
}

/** False when another session changed the file since it was read: it is left as it is then. */
async function removeFile($: EngineInterface, dir: string, s: Suggestion): Promise<boolean> {
  const path = `${dir}/${fileName(s.id)}`;
  const done = await $.fs.remove(path, { ifVersion: versions.get(path) ?? 0 });
  if (done.isDeleted) versions.delete(path);
  return done.isDeleted;
}

const CHANGED = (s: Suggestion) =>
  `${fileName(s.id)} was changed by another session since it was read; nothing was written, so look again`;

async function refresh($: EngineInterface, where?: Place | string) {
  const at = where ?? (await place($, false));
  const all = typeof at === "string" ? [] : await loadAll($, at.dir);
  const open = openQueue(all);
  await update($, queue, () => open);
  return { open, dismissed: all.length - open.length };
}

/** The width a pane is asked to open at, docked or inline; the surface caps it. */
const WANTED_COLUMNS = 80;
/** Lines of a claim the terminal shows before the reader. */
const FOLDED_LINES = 3;

/**
 * Rows the pane takes with every row folded, a guess at `WANTED_COLUMNS`: what it asks an inline
 * pane to open at, so a short queue is not a box of a few rows to scroll.
 */
function wantedRows(list: readonly Suggestion[]) {
  const text = WANTED_COLUMNS;
  const body = byTarget(list).reduce(
    (n, [, rows]) =>
      n +
      3 +
      rows.reduce(
        (m, s) => m + Math.min(FOLDED_LINES, Math.max(1, Math.ceil(cellWidth(s.claim) / text))) + 2,
        0,
      ),
    0,
  );
  // The title, the line under it, the submit key, and the blank rows between them.
  return 6 + body;
}

/** The pane as `$.ui.open` asks for it, the first time and when it takes the keyboard back. */
const openArgs = (list: readonly Suggestion[]) =>
  paneOptions({
    id: PANE,
    title: "Doc suggestions",
    focus: true as const,
    closeOnEscape: true as const,
    // The terminal's screen fills the pane it is given, so an inline one asks for room.
    rows: Math.max(wantedRows(list), 40),
    columns: WANTED_COLUMNS,
  });

/**
 * Takes the keyboard back for the pane after an Escape it refused to close on: the engine hands
 * the keys to the prompt either way, and asking to open the open pane with focus brings them back
 * while the prompt is empty.
 */
async function reclaim($: EngineInterface) {
  await $.ui.open(openArgs(await read($, queue))).catch(() => undefined);
  await holdIfFocused($);
}

/** Says the pane holds the keyboard once the engine records that it does. */
async function holdIfFocused($: EngineInterface) {
  if (await isPaneFocused($)) await hold($, true);
}

/**
 * How long after an open the pane's focus is read again. The engine can record the focus an open
 * gave a frame or more after the open resolves, later on a busy machine, and no `ui.focus` says so
 * then: read once, the pane says "Keys here" while it holds them.
 */
const REREAD_MS = [100, 300, 1000];

/** Reads the pane's focus again after an open: whatever moved the keyboard since, the engine says. */
function holdOnceFocused($: EngineInterface) {
  for (const ms of REREAD_MS) $.clock.after(ms, () => void holdIfFocused($));
}

/** Whether the pane is drawn, as the engine records it: the band steps aside for it. */
async function isPaneUp($: EngineInterface) {
  const panes = await $.ui.panes().catch(() => []);
  return panes.some((p) => p.id === PANE && p.isPlaced);
}

/** Whether the pane holds the keyboard, as the engine records it. */
async function isPaneFocused($: EngineInterface) {
  const panes = await $.ui.panes().catch(() => []);
  return panes.some((p) => p.id === PANE && p.isFocused);
}

/**
 * Opens the pane on the queue read anew. The pane is asked for first, at the room the queue as it
 * was last read wants (`known`), and the queue is read while it opens: a key's hook has 50 ms to
 * ask, and past that the engine lets the key go on and opens the pane as unasked, which below 144
 * columns is not drawn. Reading the queue runs git and reads every suggestion's file.
 */
async function openPane($: EngineInterface, known?: readonly Suggestion[]) {
  const before = known ?? (await read($, queue));
  const opening = $.ui.open(openArgs(before));
  // A refusal is read below, after the rows are set.
  opening.catch(() => undefined);
  await say($, "");
  await update($, choices, () => ({}));
  await update($, view, (v) => ({
    focus: before[0]?.id ?? null,
    reader: null,
    scroll: { list: 0, detail: 0 },
    confirming: false,
    dismissed: v.dismissed,
  }));
  await update($, keys, () => false);
  await update($, expanded, () => []);
  await update($, showAll, () => false);
  const { open: list, dismissed } = await refresh($);
  // The row the keyboard is on stays where it is unless the queue no longer has it.
  await update($, view, (v) => ({
    ...v,
    focus: list.some((s) => s.id === v.focus) ? v.focus : (list[0]?.id ?? null),
    dismissed,
  }));
  const opened = await opening;
  // Opened with `focus`, the pane takes the keyboard, unless a click left it in the prompt. The
  // engine's record of it can come after the open, so it is read again then.
  if (opened.isPlaced) {
    await hold($, await isPaneFocused($));
    holdOnceFocused($);
    return;
  }
  $.ui.toast(`The doc suggestions pane can't show yet: ${opened.reason}`);
}

/**
 * What `/docfix` and its chord do. A pane that is already up is given the keyboard and left as it
 * is: opening it anew would throw away every row set to apply or dismiss with no question asked,
 * and the chord is one key from the pane's own `d`.
 */
async function showPane($: EngineInterface) {
  // Both asked at once: one wait before the pane is asked for.
  const [isUp, list] = await Promise.all([isPaneUp($), read($, queue)]);
  if (isUp) await reclaim($);
  else await openPane($, list);
}

/**
 * Carries out what the rows are set to, as the pane closes: dismisses the dismissed ones and
 * drafts one prompt for the applied ones in the person's prompt box, after what they typed.
 * False when the draft could not be placed: the pane then stays open, its apply rows still set.
 */
async function settle(
  $: EngineInterface,
  retry = "close again to retry, or set those rows back to skip",
): Promise<boolean> {
  const list = await read($, queue);
  const set = await read($, choices);
  const applied = list.filter((s) => set[s.id] === "apply");
  const dismissed = list.filter((s) => set[s.id] === "dismiss");
  if (dismissed.length > 0) {
    const where = await place($);
    if (typeof where === "string") {
      await say($, where, "error");
      return false;
    }
    const now = new Date(await $.clock.now()).toISOString();
    const refused: Suggestion[] = [];
    for (const s of dismissed) if (!(await save($, where.dir, dismiss(s, now)))) refused.push(s);
    if (refused.length > 0) {
      await refresh($, where);
      await say($, `${CHANGED(refused[0]!)}.`, "error");
      return false;
    }
    await update($, choices, (cur) =>
      toggleChoice(
        cur,
        dismissed.map((s) => s.id),
        undefined,
      ),
    );
    await refresh($, where);
  }
  if (applied.length > 0) {
    const text = applyPrompt(applied);
    const draft = await $.prompt.read();
    const filled = await $.prompt.fill(
      draft.text.trim() ? { text: `\n\n${text}`, mode: "append" } : { text },
    );
    if (!filled.isFilled) {
      await say(
        $,
        `${dismissed.length > 0 ? `Dismissed ${dismissed.length}. ` : ""}The prompt box can't take the apply draft right now: ${retry}.`,
        "error",
      );
      return false;
    }
  }
  await update($, choices, () => ({}));
  const done = [
    dismissed.length > 0 ? `Dismissed ${dismissed.length}.` : "",
    applied.length > 0 ? "The apply prompt is in the prompt box: read it, then Enter to send." : "",
  ].filter(Boolean);
  if (done.length > 0) $.ui.toast(done.join(" "));
  return true;
}

// ---- the terminal's screen

/** Where the pane was last drawn: the graphical surfaces keep their own pane and close. */
let paneSurface = "terminal";
/** The screen's size as last drawn, for a key or a wheel that comes between two draws. */
let drawnAt: ScreenOptions = { width: 80, height: 24, now: 0 };
/** The evidence reader's body is the engine's to scroll, not the wheel hook's. */
let isScrolling = false;
let drawnScreen: ReturnType<typeof drawScreen> = { lines: [], zones: {} };
/** The elements the pane's ring was drawn with last, for its keys. */
let paneEls: object | undefined;

/** The screen's state from the atoms that hold it. */
async function screenState($: EngineInterface): Promise<ScreenState> {
  const v = await read($, view);
  const noted = await read($, said);
  return {
    queue: await read($, queue),
    set: await read($, choices),
    dismissed: v.dismissed,
    focus: v.focus ?? undefined,
    reader: v.reader ?? undefined,
    scroll: v.scroll,
    confirming: v.confirming,
    notice: noted.status === "error" && noted.text ? noted.text : undefined,
  };
}

async function closeScreen($: EngineInterface) {
  await update($, keys, () => false);
  await $.ui.close({ id: PANE });
}

/**
 * A key or a click on the screen: the reducer's next state into the atoms, then what it asks
 * for. The main action settles first, since a close the mod raises skips its own `ui.close`.
 */
async function act($: EngineInterface, intent: Intent | undefined) {
  if (!intent) return;
  const before = await screenState($);
  const { state, effect } = reduce(before, intent, { ...drawnAt, now: await $.clock.now() });
  if (state.set !== before.set) await update($, choices, () => ({ ...state.set }));
  if (state.notice === undefined && before.notice !== undefined) await say($, "");
  await update($, view, (v) => ({
    ...v,
    focus: state.focus ?? null,
    reader: state.reader ?? null,
    scroll: state.scroll,
    confirming: state.confirming ?? false,
  }));
  // Another text in the reader opens at its top. The engine keeps how far the pane's scrolling
  // box is scrolled across the texts drawn in it, whatever the box is keyed by (2.1.337), so
  // the next piece of evidence would open where the last one was left, its own rule out of sight.
  if (
    state.reader !== undefined &&
    (state.reader !== before.reader || state.focus !== before.focus)
  )
    await $.ui.scroll({ in: PANE, to: "start" }).catch(() => undefined);
  if (effect === "close") return closeScreen($);
  if (effect === "submit" && (await settle($, "press Enter to try again"))) await closeScreen($);
}

/** A hotkey of the screen's, read against the state as it is when it lands. */
async function press($: EngineInterface, key: string) {
  await act($, keyIntent(key, await screenState($), drawnAt));
}

async function hold($: EngineInterface, held: boolean) {
  if ((await read($, keys)) !== held) await update($, keys, () => held);
}

/** The keys the screen binds besides Enter and the arrows: one lowercase letter each. */
const SCREEN_KEYS = ["a", "d", "e", "n", "j", "k"] as const;
/**
 * Rows under the screen: the keyboard hint's, and a blank one, which the ring took when it was
 * drawn last; the ring now comes first, where it takes no row of its own.
 */
const ROWS_UNDER = 2;

// ---- what the focus ring stops on (graphical surfaces)

/**
 * The ring stops only on a row's Open button and on Submit; a row's choices are for the mouse,
 * and the focus ring skips them.
 */
const stopsOf = (list: readonly Suggestion[]) => [
  ...byTarget(list).flatMap(([, rows]) => rows.map((s) => rowHit(s.id))),
  SUBMIT,
];

/** The stop an element belongs to: a choice to its row; none for what is not a stop's. */
function ownerOf(element: string): string | undefined {
  const it = readHit(element);
  if (it?.kind === "row") return element;
  if (it?.kind === "submit") return element;
  return it?.kind === "choice" ? rowHit(it.id) : undefined;
}

/**
 * Where a move of the ring onto `element` should land instead, or undefined to let it be: past
 * a row's choices, on to the next stop going down and back to their owner going up.
 */
function landing(stops: readonly string[], from: string | null, element: string) {
  const owner = ownerOf(element);
  if (owner === undefined || owner === element) return undefined;
  const at = stops.indexOf(owner);
  if (at < 0) return undefined;
  const was = from === null ? -1 : stops.indexOf(ownerOf(from) ?? "");
  return was <= at && was >= 0 ? (stops[at + 1] ?? owner) : owner;
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    const started = await next(e);
    // A later `session.start` (an enable, a reload) registers again; the engine replaces the name.
    await $.tool
      .register({
        name: TOOL_NAME,
        description: TOOL_DESCRIPTION,
        inputSchema: structuredClone(INPUT_SCHEMA) as unknown as Record<string, unknown>,
        isDeferred: false,
        // It writes the queue, so it is not read-only; the rest is how Claude lists and finds it.
        title: TOOL_TITLE,
        searchHint: TOOL_SEARCH_HINT,
        whenToUse: TOOL_WHEN_TO_USE,
      })
      .catch((error) => $.ui.log(`docfix: tool not registered: ${String(error)}`, { to: "debug" }));
    await $.command
      .register({
        name: "docfix",
        description: "Review the doc suggestions agents filed for this repo",
      })
      .catch((error) =>
        $.ui.log(`docfix: /docfix not registered: ${String(error)}`, { to: "debug" }),
      );
    await refresh($).catch(() => undefined);
    return started;
  });

  on("turn.complete", async ($, e, next) => {
    const done = await next(e);
    if (e.agentId === undefined) await refresh($).catch(() => undefined);
    return done;
  });

  on("tool.call", { tool: "mcp__docfix__docfix" }, async ($, e) => {
    const input = e as unknown as Input;
    const where = await place($);
    if (typeof where === "string") return { deny: where };
    let target = input.file ? normalizeTarget(input.file, where.root) : undefined;
    if (target?.ok) {
      const tracked = await $.process.run(
        ["git", "ls-files", "--error-unmatch", "--", target.target],
        {
          cwd: where.root,
        },
      );
      if (tracked.exitCode !== 0)
        target = { ok: false, error: `${target.target} is not a file git tracks in this repo` };
    }
    const outcome = plan({
      input,
      existing: await loadAll($, where.dir),
      target,
      now: new Date(await $.clock.now()).toISOString(),
      session: `claude:${await $.session.id()}`,
    });
    if (outcome.kind === "error") return { deny: outcome.text };
    if (outcome.kind === "write" && !(await save($, where.dir, outcome.suggestion)))
      return { deny: CHANGED(outcome.suggestion) };
    if (outcome.kind === "remove" && !(await removeFile($, where.dir, outcome.suggestion)))
      return { deny: CHANGED(outcome.suggestion) };
    await refresh($, where);
    return { result: outcome.text };
  }).catch((_$, _e, next) => ({ deny: `docfix failed: ${String(next.error)}` }));

  // The first time a session reads a doc, the tool is named beside it: an agent that later
  // finds the doc wrong has it in mind. The hooks only add text; the call itself is untouched.
  on("tool.call", { tool: "Read" }, async ($, e, next) =>
    withReminder($, await next(e), [e.file_path]),
  );
  on("tool.call", { tool: "Bash" }, async ($, e, next) =>
    withReminder($, await next(e), readsInCommand(e.command)),
  );

  on("command.run", { command: "docfix" }, async ($) => {
    await showPane($);
    return { text: "Opened the doc suggestions pane." };
  }).catch((_$, _e, next) => ({ text: `docfix: ${String(next.error)}` }));

  // `ctrl+x d` opens what `/docfix` does. No `component` filter: a filter keeps the chord from
  // arriving at the prompt. The `key` matcher keeps every other key from waiting on this hook.
  on("ui.key", { key: chordKey("docfix") }, async ($) => {
    await showPane($);
    return {};
  }).catch((_$, e, next) => next(e));

  // In the terminal, Escape or the close mark is the screen's Escape: it leaves the reader, keeps
  // the choices when Close is asking, asks when something is set, and else closes. On a graphical
  // surface closing is what carries the choices out; a draft the prompt box refuses keeps the pane
  // open, with the notice saying why. An unload closes without asking.
  on("ui.close", { id: PANE }, async ($, e, next) => {
    if (e.origin.kind !== "unload") {
      if (paneSurface === "terminal") {
        const s = await screenState($);
        if (s.reader !== undefined || s.confirming || s.queue.some((q) => s.set[q.id])) {
          await act($, { do: "escape" });
          // After the close is refused, once the engine has moved the keys to the prompt.
          $.clock.after(50, () => void reclaim($));
          return { value: undefined };
        }
      } else if (!(await settle($))) return { value: undefined };
    }
    await update($, keys, () => false);
    return next(e);
  });

  on("ui.focus", { requestId: PANE }, async ($, e, next) => {
    // The terminal's screen draws its own focus: the engine's ring is kept off its rows, which
    // it would invert, and a click on a row puts the screen's focus there. The ring's landing
    // says the pane has the keyboard.
    if (paneSurface === "terminal") {
      // A control drawn twice is told apart by `#n` after its hit.
      const hit = e.element?.replace(/#\d+$/, "");
      // A key read with others, which no `ui.key` hook hears, moves the ring itself.
      const isStep = ringLanding(e.element, await read($, keys), (by) =>
        act($, { do: "move", by }),
      );
      if (!isStep && hit && isScreenHit(hit) && e.origin.kind === "person")
        await act($, { do: "focus", hit });
      await hold($, true);
      return {};
    }
    const element = e.element ?? null;
    const to =
      element && e.origin.kind === "person"
        ? landing(stopsOf(await read($, queue)), await read($, focused), element)
        : undefined;
    await update($, focused, () => to ?? element);
    return next(to ? { ...e, element: to } : e);
  }).catch((_$, e, next) => next(e));

  // The screen's keys move its focus or run its main action (`ring` and `ringKey` in the kit);
  // the letters are the ring's Buttons, and the rest go on.
  on("ui.key", { component: "Pane", requestId: PANE }, async ($, e, next) => {
    if (isScrolling) {
      // The engine scrolls the evidence with these.
      if (["up", "down", "pageup", "pagedown"].includes(e.key)) return next(e);
      // And with these once they are its scroll's: a letter passed on as it is is no key of the
      // pane's, and is typed into the prompt, which takes the keyboard with it.
      if (e.key === "j") return next({ ...e, action: "pane:scrollDown" });
      if (e.key === "k") return next({ ...e, action: "pane:scrollUp" });
    }
    if (!ringKey(e, paneEls, (by) => act($, { do: "move", by }))) return next(e);
    void hold($, true);
    return {};
  }).catch((_$, e, next) => next(e));

  // The wheel over the queue moves its window, over the focused suggestion or the reader their
  // rows; the page keys move those. The screen fits its pane, so the engine has nothing to move.
  on("ui.scroll", { requestId: PANE }, async ($, e, next) => {
    if (paneSurface !== "terminal") return next(e);
    // The engine scrolls the evidence's body itself, and a move the mod asked for is the engine's
    // to make: the reader going back to its top.
    if (isScrolling || e.origin.kind === "plugin") return next(e);
    const reading = (await read($, view)).reader !== null;
    const zone = e.pointer ? zoneAt(drawnScreen.zones, e.pointer.row) : reading ? "detail" : "list";
    const by = e.pointer ? WHEEL_ROWS * Math.sign(e.by) : e.by;
    if (zone) await act($, { do: "scroll", zone, by });
    return {};
  }).catch((_$, e, next) => next(e));

  // What the person types goes to the prompt, which then has the keyboard.
  on("prompt.edit", async ($, e, next) => {
    await hold($, false);
    return next(e);
  });
  on("prompt.change", async ($, e, next) => {
    if (e.origin.kind !== "plugin") await hold($, false);
    return next(e);
  });

  // The open count, above the prompt; a click opens the pane. A survey has the band to itself.
  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e);
    const below = await next(e);
    const n = (await read($, queue)).length;
    if (n === 0 || (await isPaneUp($))) return below;
    const els = $.ui.resolve(e);
    const open = () => openPane($);
    const band = isGui(e)
      ? statusBandGui(guiOf(els, e, open), {
          text: `docfix: docs ${n}`,
          hint: "review",
          hit: BAND,
          status: "warning",
          words: n === 1 ? "1 doc suggestion to review" : `${n} doc suggestions to review`,
        })
      : paintLines(
          els,
          statusBand({
            text: `docfix: docs ${n}`,
            hint: "review",
            hit: BAND,
            status: "warning",
            width: e.props.bodyColumns,
          }),
          { press: open, width: e.props.bodyColumns },
        );
    return stack(els, below as JSX.Element, band);
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    paneSurface = e.surface;
    if (e.surface === "terminal") {
      const els = $.ui.resolve(e);
      // A docked pane keeps a cell from the engine's divider; an inline one has its box's.
      const pad = e.props.placement === "inline" ? 0 : 1;
      const width = Math.max(20, e.props.bodyColumns - pad);
      const now = await $.clock.now();
      drawnAt = {
        width,
        height: Math.max(4, e.props.scroll.bodyRows - ROWS_UNDER),
        now,
        isCards: true,
      };
      const state = await screenState($);
      drawnScreen = drawScreen(state, drawnAt);
      paneEls = els;
      const held = await read($, keys);
      const scroll = can(ctxOf("claude-terminal"), "scrollBody")
        ? drawReaderParts(state, drawnAt)
        : undefined;
      isScrolling = scroll !== undefined;
      const paint = { press: (hit: string) => act($, { do: "press", hit }), width, indent: pad };
      return stack(
        els,
        // First, so a key read with others lands the engine's ring on a key of its own.
        ring(
          els,
          () => act($, { do: "main" }),
          // `j` and `k` stay bound while the engine scrolls the evidence, and do nothing as
          // buttons: `ui.key` hands them to its scroll, and one read with other keys, which
          // reaches no hook, would be typed into the prompt if no button held it.
          SCREEN_KEYS.map((key) => ({
            key,
            press: () => (scroll && (key === "j" || key === "k") ? undefined : press($, key)),
          })),
        ),
        scroll ? scrollPane(els, scroll, paint) : paintLines(els, drawnScreen.lines, paint),
        // Always a row, so the frame keeps its place; set in to the screen's left edge.
        keysHint(els, held, false, pad + captionFrameLayout.x) ??
          paintLines(els, [blank()], { indent: pad }),
      );
    }
    const queued = await read($, queue);
    const view_ = {
      queue: queued,
      set: await read($, choices),
      open: new Set(await read($, expanded)),
      isAll: await read($, showAll),
      now: await $.clock.now(),
      said: await read($, said),
    };
    // Setting a row does nothing until the pane closes: Submit, or the close mark, carries it out.
    const choose = async (id: string, choice: Choice | undefined) => {
      await update($, choices, (cur) => toggleChoice(cur, [id], choice));
      await say($, "");
    };
    const g = guiOf($.ui.resolve(e), e, async (hit) => {
      const it = readHit(hit);
      if (it?.kind === "submit") {
        // Submit settles first: a close the mod raises itself skips the mod's own ui.close hook.
        if (!(await settle($))) return;
        await $.ui.close({ id: PANE });
      } else if (it?.kind === "more") await update($, showAll, () => true);
      else if (it?.kind === "row")
        // Opening a row folds the one that was open.
        await update($, expanded, (cur) => (cur.includes(it.id) ? [] : [it.id]));
      else if (it?.kind === "choice")
        await choose(it.id, it.choice === "skip" ? undefined : it.choice);
    });
    return queuePane(g, view_);
  });
};
