/**
 * The Claude Code half of notes: the link from each checkout to its repository's store, the line
 * that tells the agent where its files go, /notes, and the band above the prompt for notes a turn
 * wrote. What the link, the walk and a hand-off do is `@agents/notes/gather.ts`, the steps pi's
 * half runs too, over a host made of the engine's calls.
 *
 * In the terminal the pane is the screen pi draws too (`lib/screen.ts`), painted by the kit with
 * its own focus: the notes under their folders and the reader. Desktop and VS Code draw the same
 * list and reader with the kit's graphical components (`claude/gui.tsx`).
 */
import { atom, read, update } from "claude-code";
import type { EngineInterface, Register } from "claude-code";
import { captionFrameLayout } from "@agents/kit-frame/contract.ts";
import { chordKey } from "@agents/kit-core/chords.ts";
import { blank } from "@agents/kit-core/lines.ts";
import { forSurface, guiOf, paneOptions } from "@agents/kit-core/paint/host.tsx";
import { can, ctxOf } from "@agents/kit-core/surfaces.ts";
import {
  keysHint,
  paintLines,
  scrollPane,
  isSeatRest,
  ring,
  SEAT,
  seated,
  ringKey,
  ringLanding,
  stack,
} from "@agents/kit-core/paint/claude.tsx";
import type { Platform } from "@agents/launch/apps.ts";
import { configPath } from "@agents/launch/apps.ts";
import {
  createLinks,
  ensureAt,
  handNote,
  linkNotice,
  loadGroups,
  memoryDirOf,
  noticeText,
  placeOf,
  readBody,
  type Host,
} from "@agents/notes/gather.ts";
import {
  BAND,
  bandLine,
  drawScreen,
  isReaderLive,
  isScreenHit,
  keyIntent,
  reduce,
  rowHit,
  TITLE,
  WHEEL_ROWS,
  zoneAt,
  type Effect,
  type Intent,
  type ScreenOptions,
  type ScreenState,
} from "./lib/screen.ts";
import { notesOf } from "@agents/notes/shelf.ts";
import { beginTurn, endTurn, markLooked, news, startSession, type Session } from "./lib/session.ts";
import { CONTEXT, isShared, storeRoot, type Ensured } from "@agents/notes/store.ts";
import type { Listed } from "@agents/notes/walk.ts";
import { MORE, notesBand, notesPane } from "./claude/gui.tsx";
import type { Band, Shelf, View } from "./claude/types.d.ts";

const PANE = "notes";
/** The name of the block that tells the agent where its files go. */
const CONTEXT_BLOCK = "agentsStore";

const shelf = atom(
  { plugin: "notes", key: "shelf" } as const,
  { groups: [], place: "none", notice: null } as Shelf,
  { shape: "shelf-1" },
);
const view = atom(
  { plugin: "notes", key: "view" } as const,
  { focus: null, top: 0, reader: null, said: null } as View,
  { shape: "view-1" },
);
const band = atom({ plugin: "notes", key: "band" } as const, null as Band | null, {
  shape: "band-1",
});
const bandFocus = atom({ plugin: "notes", key: "bandFocus" } as const, null as string | null);
const showAll = atom({ plugin: "notes", key: "showAll" } as const, false);
const keys = atom({ plugin: "notes", key: "keys" } as const, false, { shape: "keys-1" });

// ---- the session's checkouts

/**
 * This session's news: when the person last looked and the turns it worked in (`lib/session.ts`).
 * The store is shared by every worktree, so only a note written during one of these turns is news.
 */
let session: Session = startSession(0);
/** The link of each folder a session ran in: made once, a failed or busy one left alone for a while. */
const links = createLinks();
/** `<root>\0<state>` for each notice told: once a session for each. */
const told = new Set<string>();
/**
 * Whether the last `prompt.context` answer held the store's line; nothing before the first. That
 * answer stands for the conversation, so a change of it is asked for again.
 */
let contextSent: boolean | undefined;
let isMac: Promise<boolean> | undefined;

/** The engine as the lib's host: its processes, files and settings. */
function engineHost($: EngineInterface): Host {
  const run: Host["run"] = async (argv, o = {}) => {
    try {
      const r = await $.process.run(argv, {
        timeoutMs: o.timeoutMs ?? 30_000,
        ...(o.cwd ? { cwd: o.cwd } : {}),
      });
      return { exitCode: r.exitCode, stdout: r.stdout };
    } catch {
      return undefined;
    }
  };
  return {
    run,
    list: async (dir) =>
      (await $.fs.list(dir)).map((entry): Listed => ({
        name: entry.name,
        kind: entry.kind,
        mtimeMs: entry.mtimeMs,
      })),
    realPath: async (path) =>
      (await $.fs.stat(path, { resolve: true }).catch(() => undefined))?.realPath,
    size: async (path) => {
      const at = await $.fs.stat(path).catch(() => undefined);
      return at?.kind === "file" ? at.size : undefined;
    },
    read: (path) => $.fs.read(path),
    config: async () => {
      isMac ??= run(["uname", "-s"]).then((r) => r?.stdout.trim() === "Darwin");
      const platform: Platform = (await isMac) ? "mac" : "linux";
      const path = configPath({
        HOME: await $.env.get("HOME"),
        XDG_CONFIG_HOME: await $.env.get("XDG_CONFIG_HOME"),
      });
      const text =
        path && (await $.fs.exists(path).catch(() => false))
          ? await $.fs.read(path).catch(() => undefined)
          : undefined;
      return { text, platform };
    },
  };
}

/** Tells the person what a link that is not simply there means, once a session for each. */
function tell($: EngineInterface, cwd: string, ensured: Ensured) {
  const text = noticeText(ensured);
  const key = `${ensured.root ?? cwd}\0${ensured.state}`;
  if (!text || told.has(key)) return;
  try {
    $.ui.toast(`notes: ${text}`);
    // Only once it was shown.
    told.add(key);
  } catch {
    // Where no session is bound (a spawn), the list says it when it opens.
  }
}

/**
 * Links the checkout `cwd` is in to its store, once for each folder. A link that failed or was
 * busy is not asked about again for a while (`createLinks`); `fresh`, the person opening /notes,
 * asks at once. Never throws.
 */
function linkFolder($: EngineInterface, cwd: string, fresh = false): Promise<Ensured> {
  return links.get(cwd, {
    fresh,
    clock: () => $.clock.now(),
    ensure: async (folder) => {
      // Read now: a worktree made for the session can be linked before `session.start` ran.
      const stores = storeRoot({
        XDG_DATA_HOME: await $.env.get("XDG_DATA_HOME"),
        HOME: await $.env.get("HOME"),
      });
      const ensured = await ensureAt(engineHost($), folder, stores);
      tell($, folder, ensured);
      return ensured;
    },
  });
}

/**
 * The link of the folder the session runs in now. The line for the agent is answered once a
 * conversation, so when the folder gains or loses the shared store since it was answered, the
 * engine is asked for it again.
 */
async function linkHere($: EngineInterface, fresh = false): Promise<Ensured> {
  const ensured = await linkFolder($, await $.session.cwd(), fresh);
  if (contextSent !== undefined && contextSent !== isShared(ensured)) {
    contextSent = undefined;
    try {
      $.ui.invalidate("prompt.context");
    } catch {
      // Nothing is bound to ask yet; the first answer is not made either.
    }
  }
  return ensured;
}

/** Claude Code's memory of the project: the setting, else the folder named after the main checkout. */
async function memoryDir($: EngineInterface, ensured: Ensured) {
  return memoryDirOf({
    setting: await $.settings.read({ key: "autoMemoryDirectory" }).catch(() => undefined),
    configDir: await $.env.get("CLAUDE_CONFIG_DIR"),
    home: await $.env.get("HOME"),
    main: ensured.main,
  });
}

/**
 * The store's groups and the session's memory, walked now, into `shelf`; a reader on a note that
 * is no longer there is dropped.
 * @param ensured The link, when the hook has asked for it already: no second ask in one event.
 */
async function loadShelf($: EngineInterface, ensured?: Ensured): Promise<Shelf> {
  const linkedNow = ensured ?? (await linkHere($));
  const groups = await loadGroups(engineHost($), linkedNow, await memoryDir($, linkedNow));
  const next: Shelf = {
    groups,
    place: placeOf(linkedNow),
    notice: linkNotice(linkedNow) ?? null,
  };
  await update($, shelf, () => next);
  const reading = (await read($, view)).reader;
  if (reading && !isReaderLive(groups, reading)) {
    await update($, view, (v) => ({ ...v, reader: null }));
    // The list is what shows now: a pane seated full for the note goes back to the dock.
    await reseat($, false);
  }
  return next;
}

/** Shows the band for this session's notes written since the person last looked, or takes it down. */
async function showBand($: EngineInterface, groups: Shelf["groups"]) {
  const next = news(session, groups) ?? null;
  const now = await read($, band);
  if (next?.text !== now?.text || next?.newest !== now?.newest) await update($, band, () => next);
}

/** The person has looked: notes written so far are no news. */
async function looked($: EngineInterface) {
  session = markLooked(session, await $.clock.now());
  await update($, band, () => null);
  await update($, bandFocus, () => null);
}

// ---- the pane

/** The width a pane is asked to open at, docked or inline; the surface caps it. */
const WANTED_COLUMNS = 80;

/**
 * The pane as `$.ui.open` asks for it, the first time and when it takes the keyboard back.
 * @param isFull Whether it asks for the whole window: the reader's, in the fullscreen layout.
 */
const openArgs = (isFull = false) =>
  paneOptions({
    id: PANE,
    title: TITLE,
    focus: true as const,
    closeOnEscape: true as const,
    // The terminal's screen fills the pane it is given, so an inline one asks for room.
    rows: 40,
    columns: WANTED_COLUMNS,
    ...(isFull ? { placement: "full" as const } : {}),
  });

/**
 * Takes the keyboard back for the pane after an Escape it refused to close on: the engine hands
 * the keys to the prompt either way, and opening the open pane with focus brings them back while
 * the prompt is empty.
 */
async function reclaim($: EngineInterface) {
  await $.ui.open(openArgs()).catch(() => undefined);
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
 * Opens /notes: the list, or with `id` the reader on that note. The list's pane is asked for
 * first and the shelf read while it opens: a key's hook has 50 ms to ask, and past that the
 * engine lets the key go on and opens the pane as unasked, which below 144 columns is not drawn.
 * A note's pane waits for the shelf, which says whether the note is there to seat full.
 */
async function openPane($: EngineInterface, id?: string) {
  let opening: ReturnType<EngineInterface["ui"]["open"]> | undefined;
  if (id === undefined) {
    isAskedFull = false;
    isSeatedFull = false;
    opening = $.ui.open(openArgs());
    // A refusal is read below, after the shelf.
    opening.catch(() => undefined);
    // The list from its top, as it was last read, until the shelf is.
    await update($, view, (v) => ({ ...v, top: 0, reader: null, said: null }));
    await update($, keys, () => false);
    await update($, showAll, () => false);
  }
  await looked($);
  // The person asks: a link that was left alone after a failure is asked about now.
  const { groups } = await loadShelf($, await linkHere($, true));
  const first = notesOf(groups)[0]?.id ?? null;
  // A note that is no longer on the shelf (the band's, a moment ago) is the list.
  const wanted = id ? notesOf(groups).find((n) => n.id === id) : undefined;
  await update($, view, () => ({
    focus: wanted?.id ?? first,
    top: 0,
    reader: wanted ? { id: wanted.id, offset: 0 } : null,
    said: null,
  }));
  if (!opening) {
    await update($, keys, () => false);
    await update($, showAll, () => false);
    isAskedFull = !!wanted && canSeatFull();
    isSeatedFull = false;
    opening = $.ui.open(openArgs(isAskedFull));
  }
  const opened = await opening;
  if (!opened.isPlaced) {
    $.ui.toast(`The notes pane can't show yet: ${opened.reason}`);
    return;
  }
  // Opened with `focus`, the pane takes the keyboard, unless a click left it in the prompt. The
  // engine's record of it can come after the open, so it is read again then.
  await hold($, await isPaneFocused($));
  holdOnceFocused($);
  if (wanted)
    await act($, { do: "loaded", id: wanted.id, body: await readBody(engineHost($), wanted) });
}

/** Where the pane was last drawn, unknown before the first drawing: graphical surfaces keep their own pane and close. */
let paneSurface: string | undefined;
/** Whether the terminal draws its fullscreen layout, as the last drawing or command said. */
let isFullscreen = false;
/** Whether the pane last asked for the whole window, which the reader has in that layout. */
let isAskedFull = false;
/** Whether the engine seated the pane full, as its last drawing said (`props.placement`). */
let isSeatedFull = false;
/** Whether the reader may ask for the whole window: only a surface known to be the terminal's fullscreen layout. */
const canSeatFull = () => isFullscreen && paneSurface === "terminal";
/** The screen's size as last drawn, for a key or a wheel that comes between two draws. */
let drawnAt: ScreenOptions = { width: 80, height: 24, now: 0 };
let drawnScreen: ReturnType<typeof drawScreen> = { lines: [], zones: {} };
/** The elements the pane's and the band's rings were drawn with last, for their keys. */
let paneEls: object | undefined;
let bandEls: object | undefined;
/**
 * Whether the band holds the keyboard: the engine's ring landed on one of its controls, and
 * neither Escape, typing nor a landing on another plugin's control has taken the keys away
 * since. The engine's ring then rests on the band's seat, which draws nothing, and a key there
 * names this plugin. One read before the ring is seated names none, and another mod's
 * band hears it too: only the row the ring last landed on takes it.
 */
let hasBandKeys = false;
/** The pane's Enter is being handed to the engine, whose ring is moved for it first. */
let isGivingEnter = false;
/** A hand-off is under way: a second press while it starts is dropped. */
let isHanding = false;

/** The screen's state from the atoms that hold it. */
async function screenState($: EngineInterface): Promise<ScreenState> {
  const s = await read($, shelf);
  const v = await read($, view);
  return {
    groups: s.groups,
    place: s.place,
    notice: s.notice ?? undefined,
    focus: v.focus ?? undefined,
    top: v.top,
    reader: v.reader ?? undefined,
    said: v.said ?? undefined,
  };
}

async function closeScreen($: EngineInterface) {
  await update($, keys, () => false);
  await $.ui.close({ id: PANE });
}

/** What the reducer asks for besides a redraw: closing, reading a note, handing one off. */
async function carryOut($: EngineInterface, effect: Effect) {
  if (effect.do === "close") return closeScreen($);
  const host = engineHost($);
  if (effect.do === "read")
    return act($, { do: "loaded", id: effect.note.id, body: await readBody(host, effect.note) });
  if (isHanding) return;
  isHanding = true;
  try {
    const handed = await handNote(host, effect.note, effect.way);
    if ("problem" in handed) await act($, { do: "say", text: handed.problem });
    else $.ui.toast(`Opened ${effect.note.name} in ${handed.app}`);
  } finally {
    isHanding = false;
  }
}

/**
 * Seats the pane for what it shows: in the terminal's fullscreen layout a note read fills the
 * window, and the list is docked again. Asked only when that changes.
 */
async function reseat($: EngineInterface, isReading: boolean) {
  const isFull = isReading && canSeatFull();
  if (isFull === isAskedFull) return;
  isAskedFull = isFull;
  await $.ui.open(openArgs(isFull)).catch(() => undefined);
  // Full is the engine's to grant (a person's press): `seatFull` records what the drawing says
  // and moves the ring only for a seat it gave.
}

/** Whether the last drawing handed the reader's text to the engine's scrolling box. */
let isScrollDrawn = false;

/** Records the seat the engine drew (`props.placement`) and, for a full one, rests the ring where the kit's keys are read: the engine does not move it there by itself. */
function seatFull($: EngineInterface, placement: string) {
  const isFull = placement === "full";
  const isNew = isFull && !isSeatedFull;
  isSeatedFull = isFull;
  // After the drawing, which is when the engine knows the seat's buttons.
  if (isNew)
    $.clock.after(
      20,
      () => void $.ui.focus({ requestId: PANE, key: SEAT.rest }).catch(() => undefined),
    );
}

/** A key or a click on the screen: the reducer's next state into the atoms, then its effect. */
async function act($: EngineInterface, intent: Intent | undefined) {
  if (!intent) return;
  const before = await screenState($);
  const { state, effect } = reduce(before, intent, { ...drawnAt, now: await $.clock.now() });
  await update($, view, () => ({
    focus: state.focus ?? null,
    top: state.top,
    reader: state.reader ?? null,
    said: state.said ?? null,
  }));
  await reseat($, isReaderLive(before.groups, state.reader));
  if (effect) await carryOut($, effect);
}

/** A hotkey of the screen's, read against the state as it is when it lands. */
async function press($: EngineInterface, key: string) {
  await act($, keyIntent(key, await screenState($), drawnAt));
}

async function hold($: EngineInterface, held: boolean) {
  if ((await read($, keys)) !== held) await update($, keys, () => held);
}

/** The keys the screen binds besides Enter and the arrows: one lowercase letter each. */
const SCREEN_KEYS = ["j", "k", "o"] as const;
/**
 * Rows under the screen: the keyboard hint's. The ring, which draws nothing, is first in the
 * pane, where it takes no row of its own.
 */
const ROWS_UNDER = 1;

// ---- the band

/** The band's controls, in the order the keyboard steps through them. */
const BAND_ORDER = [BAND.read, BAND.dismiss] as const;

/** A step of the band's focus through its controls, round at either end. */
async function stepBand($: EngineInterface, by: -1 | 1) {
  const held = await read($, bandFocus);
  const at = BAND_ORDER.indexOf((held ?? "") as (typeof BAND_ORDER)[number]);
  const from = at < 0 ? (by > 0 ? -1 : 0) : at;
  const target = BAND_ORDER[(from + by + BAND_ORDER.length) % BAND_ORDER.length];
  if (target !== held) await update($, bandFocus, () => target ?? null);
}

/** A press on the band: its way in reads the newest note, Dismiss takes it down. */
async function pressBand($: EngineInterface, hit: string) {
  const shown = await read($, band);
  if (!shown) return;
  if (hit === BAND.dismiss) return looked($);
  if (hit !== BAND.read) return;
  const note = notesOf((await read($, shelf)).groups).find((n) => n.id === shown.newest);
  // An HTML note is read in the browser, as Enter on its row does.
  if (note?.kind === "html") {
    await looked($);
    return carryOut($, { do: "hand", note, way: "browser" });
  }
  return openPane($, shown.newest);
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    const started = await next(e);
    session = startSession(await $.clock.now());
    contextSent = undefined;
    await $.command
      .register({
        name: "notes",
        description: "List and read the notes in this repository's store",
      })
      .catch((error) =>
        $.ui.log(`notes: /notes not registered: ${String(error)}`, { to: "debug" }),
      );
    await linkHere($).catch(() => undefined);
    return started;
  });

  // A worktree made for the session (EnterWorktree, --worktree) or for a subagent: linked as soon
  // as it is there, so what an agent writes in it lands in the store.
  on("vcs.isolate", async ($, e, next) => {
    const made = await next(e);
    // Maybe before `session.start`: the store's folder is read from the environment when linking.
    if ("path" in made && made.path) await linkFolder($, made.path).catch(() => undefined);
    return made;
  });

  // A subagent started in another folder.
  on("agent.spawn", async ($, e, next) => {
    const started = await next(e);
    if (e.cwd) {
      const cwd = e.cwd.startsWith("/") ? e.cwd : `${await $.session.cwd()}/${e.cwd}`;
      await linkFolder($, cwd).catch(() => undefined);
    }
    return started;
  });

  // The session may have moved since the last prompt: the new checkout is linked before the turn.
  on("prompt.submit", async ($, e, next) => {
    // A turn starts here: its notes are the session's.
    session = beginTurn(session, await $.clock.now());
    await linkHere($).catch(() => undefined);
    return next(e);
  });

  // Where the agent's files go, once a conversation, where `.agents/store` is the shared store
  // (not a tracked folder of the repository's own, which git keeps).
  on("prompt.context", async ($, e, next) => {
    const context = await next(e);
    const ensured = await $.session
      .cwd()
      .then((cwd) => linkFolder($, cwd))
      .catch(() => undefined);
    const isTold = ensured !== undefined && isShared(ensured);
    contextSent = isTold;
    if (!isTold) return context;
    return { ...context, blocks: [...context.blocks, { name: CONTEXT_BLOCK, text: CONTEXT }] };
  });

  // After a turn the store is walked again: notes written since the person last looked show
  // above the prompt, and an open list takes them in.
  on("turn.complete", async ($, e, next) => {
    const done = await next(e);
    // A subagent's hooks see its own folder: linked too, in case it moved. Once for the event.
    const ensured = await linkHere($).catch(() => undefined);
    if (e.agentId !== undefined) return done;
    session = endTurn(session, await $.clock.now());
    const loaded = await loadShelf($, ensured).catch(() => undefined);
    if (loaded) await showBand($, loaded.groups);
    return done;
  });

  on("command.run", { command: "notes" }, async ($, e) => {
    isFullscreen = e.presentation.isFullscreen;
    await openPane($);
    return { text: "Opened the notes pane." };
  }).catch((_$, _e, next) => ({ text: `notes: ${String(next.error)}` }));

  // The chord opens what `/notes` opens, at the prompt or in a pane, where it arrives as well.
  // The `key` matcher keeps every other key from waiting on this hook.
  on("ui.key", { key: chordKey("notes") }, async ($) => {
    await openPane($);
    return {};
  }).catch((_$, e, next) => next(e));

  // In the terminal, Escape or the close mark leaves the reader first, and closes the list. On a
  // graphical surface closing closes. An unload closes without asking.
  on("ui.close", { id: PANE }, async ($, e, next) => {
    // Only a reader on a note still on the shelf has anything to go back from: the screen shows
    // the list for one whose note is gone, and refusing the close there would only reopen it.
    const isReading = isReaderLive((await read($, shelf)).groups, (await read($, view)).reader);
    if (e.origin.kind !== "unload" && paneSurface === "terminal" && isReading) {
      await act($, { do: "escape" });
      // After the close is refused, once the engine has moved the keys to the prompt.
      $.clock.after(50, () => void reclaim($));
      return { value: undefined };
    }
    await update($, keys, () => false);
    return next(e);
  });

  on("ui.focus", { requestId: PANE }, async ($, e, next) => {
    // The terminal's screen draws its own focus: the engine's ring is kept off its rows, which
    // it would invert, and a click on a row puts the screen's focus there. The ring's landing
    // says the pane has the keyboard.
    if (paneSurface !== "terminal") return next(e);
    // The ring Enter is handed with, and the full seat's resting place, are the engine's to draw.
    if ((isGivingEnter && e.origin.kind === "plugin") || isSeatRest(e.element)) {
      await hold($, true);
      return next(e);
    }
    // A control drawn twice is told apart by `#n` after its hit.
    const hit = e.element?.replace(/#\d+$/, "");
    // A key read with others, which no `ui.key` hook hears, moves the ring itself.
    const isStep = ringLanding(e.element, await read($, keys), (by) => act($, { do: "move", by }));
    if (!isStep && hit && isScreenHit(hit) && e.origin.kind === "person")
      await act($, { do: "focus", hit });
    await hold($, true);
    return {};
  }).catch((_$, e, next) => next(e));

  // The screen's keys move its focus or run its main action (`ring` and `ringKey` in the kit);
  // the letters are the ring's Buttons, and the rest go on.
  on("ui.key", { component: "Pane", requestId: PANE }, async ($, e, next) => {
    if (paneSurface !== "terminal") return next(e);
    // The window is the person's to give, on a press: Enter on a row whose note opens is
    // handed to the engine with its ring on that row, so the row's Button is what it presses.
    if (isFullscreen && e.key === "return" && !e.shift && !e.ctrl && !e.meta) {
      const s = await screenState($);
      const row = s.reader ? undefined : s.focus;
      const opens = isReaderLive(s.groups, reduce(s, { do: "main" }, drawnAt).state.reader);
      if (row !== undefined && opens) {
        isGivingEnter = true;
        const moved = await $.ui
          .focus({ requestId: PANE, key: rowHit(row) })
          .catch((error: unknown) => ({ deny: String(error) }));
        isGivingEnter = false;
        // Refused, the ring is on nothing to press: Enter reads the note in the pane instead.
        if (moved.deny === undefined) return next(e);
      }
    }
    if (drawnScreen.parts) {
      // The engine scrolls the reader's text with these.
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

  // The band draws its own focus too: the ring landing on one of its controls puts the band's
  // focus there, or keeps the one it had, and the ring goes on to the band's seat, which draws
  // nothing, so the band's own focus is the one mark. Resting there, an Enter read with other
  // keys presses it, and a Tab or Down read so lands beside it: a step. It hears every plugin's
  // landings in the band: one on another's control gives that row the keys.
  on("ui.focus", { component: "AbovePrompt", plugin: "*" }, async ($, e, next) => {
    if (e.plugin !== undefined && e.plugin !== "notes") {
      hasBandKeys = false;
      if (await read($, bandFocus)) await update($, bandFocus, () => null);
      return next(e);
    }
    const hit = e.element?.replace(/#\d+$/, "");
    if (!hit) return next(e);
    if (hasBandKeys && ringLanding(hit, true, (by) => stepBand($, by))) return {};
    const isControl = (BAND_ORDER as readonly string[]).includes(hit);
    if (!isControl && !isSeatRest(hit) && hit !== SEAT.down) return next(e);
    hasBandKeys = true;
    const held = await read($, bandFocus);
    if (held === null) await update($, bandFocus, () => (isControl ? hit : BAND.read));
    return next(seated(e));
  }).catch((_$, e, next) => next(e));

  // Tab and the arrows step between the band's way in and Dismiss, and Enter presses the one it
  // is on, while the band holds the keys; Escape hands them back to the prompt.
  on("ui.key", { component: "AbovePrompt" }, async ($, e, next) => {
    const isMine = hasBandKeys && (e.plugin ?? "notes") === "notes";
    if (isMine && e.key === "escape") hasBandKeys = false;
    if (!isMine) return next(e);
    return ringKey(e, bandEls, (by) => stepBand($, by)) ? {} : next(e);
  }).catch((_$, e, next) => next(e));

  // The wheel over the list moves its window, the page keys too. The reader's text is the
  // engine's to scroll: its wheel and keys never get here.
  on("ui.scroll", { requestId: PANE }, async ($, e, next) => {
    if (paneSurface !== "terminal") return next(e);
    if ((await read($, view)).reader !== null && drawnScreen.parts) return next(e);
    const isReading = (await read($, view)).reader !== null;
    const zone = e.pointer
      ? zoneAt(drawnScreen.zones, e.pointer.row)
      : isReading
        ? "reader"
        : "list";
    const by = e.pointer ? WHEEL_ROWS * Math.sign(e.by) : e.by;
    if (zone) await act($, { do: "scroll", zone, by });
    return {};
  }).catch((_$, e, next) => next(e));

  // What the person types goes to the prompt, which then has the keyboard.
  on("prompt.edit", async ($, e, next) => {
    hasBandKeys = false;
    await hold($, false);
    if (await read($, bandFocus)) await update($, bandFocus, () => null);
    return next(e);
  });
  on("prompt.change", async ($, e, next) => {
    if (e.origin.kind !== "plugin") {
      hasBandKeys = false;
      await hold($, false);
      if (await read($, bandFocus)) await update($, bandFocus, () => null);
    }
    return next(e);
  });

  // Notes written since the person last looked, above the prompt; a survey has the band to itself.
  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e);
    const below = await next(e);
    const shown = await read($, band);
    const isFullNow = e.surface === "terminal" ? e.viewport?.isFullscreen : undefined;
    if (isFullNow !== undefined) isFullscreen = isFullNow;
    if (!shown || (await isPaneUp($))) return below;
    const els = $.ui.resolve(e);
    bandEls = els;
    const pressed = (hit: string) => pressBand($, hit);
    return forSurface(e, {
      tui: async () => {
        const focus = await read($, bandFocus);
        const width = e.props.bodyColumns;
        return stack(
          els,
          below as JSX.Element,
          // First of the band's own, so the ring keeps its place whatever the line draws.
          // Enter presses the focus as it is then: a step just taken may not be drawn yet.
          ring(els, async () => pressed((await read($, bandFocus)) ?? BAND.read), [], {
            isBand: true,
          }),
          paintLines(
            els,
            [bandLine({ text: shown.text, hint: "read", width, hover: focus ?? undefined })],
            { press: pressed, width },
          ),
        );
      },
      gui: async () => stack(els, below as JSX.Element, notesBand(guiOf(els, e, pressed), shown)),
    });
  });

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, e) => {
    paneSurface = e.surface;
    const isFullNow = e.surface === "terminal" ? e.viewport?.isFullscreen : undefined;
    if (isFullNow !== undefined) isFullscreen = isFullNow;
    seatFull($, e.props.placement);
    const els = $.ui.resolve(e);
    const now = await $.clock.now();
    return forSurface(e, {
      tui: async () => {
        // A docked pane keeps a cell from the engine's divider; an inline one has its box's.
        const pad = e.props.placement === "inline" ? 0 : 1;
        const width = Math.max(20, e.props.bodyColumns - pad);
        drawnAt = {
          width,
          height: Math.max(4, e.props.scroll.bodyRows - ROWS_UNDER),
          now,
          isFull: e.props.placement === "full",
          isScrolling: can(ctxOf("claude-terminal"), "scrollBody"),
          isCards: true,
        };
        drawnScreen = drawScreen(await screenState($), drawnAt);
        paneEls = els;
        // A tree that gains or loses its scrolling box is mounted afresh and the engine puts its
        // ring on a button of the screen: the full seat's rest takes it back, as drawn.
        const isScroll = drawnScreen.parts !== undefined;
        if (e.props.placement === "full" && (isScroll || isScrollDrawn))
          $.clock.after(
            20,
            () => void $.ui.focus({ requestId: PANE, key: SEAT.rest }).catch(() => undefined),
          );
        isScrollDrawn = isScroll;
        const held = await read($, keys);
        // `j` and `k` stay bound while the engine scrolls the reader's text, and do nothing as
        // buttons: `ui.key` hands them to its scroll, and one read with other keys or pressed
        // in the full seat, which reach no hook, would be typed into the prompt if no button
        // held it.
        const isIdle = (key: string) => isScroll && (key === "j" || key === "k");
        const opts = {
          press: (hit: string) => act($, { do: "press", hit }),
          width,
          indent: pad,
        };
        return stack(
          els,
          // First, so the ring's take lands on a key of its own rather than a row.
          ring(
            els,
            () => act($, { do: "main" }),
            SCREEN_KEYS.map((key) => ({
              key,
              press: () => (isIdle(key) ? undefined : press($, key)),
            })),
            { isFull: e.props.placement === "full" },
          ),
          drawnScreen.parts
            ? scrollPane(els, drawnScreen.parts, opts)
            : paintLines(els, drawnScreen.lines, opts),
          // Always a row, so the frame keeps its place; set in to the screen's left edge.
          keysHint(els, held, false, pad + captionFrameLayout.x) ??
            paintLines(els, [blank()], { indent: pad }),
        );
      },
      gui: async () => {
        const s = await screenState($);
        const g = guiOf(els, e, async (hit) => {
          if (hit === MORE) await update($, showAll, () => true);
          else await act($, { do: "press", hit });
        });
        return notesPane(g, {
          groups: s.groups,
          place: s.place,
          notice: s.notice,
          reader: s.reader,
          said: s.said,
          isAll: await read($, showAll),
          now,
        });
      },
    });
  });
};
