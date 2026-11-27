// What a Notes spec needs to drive a real Herdr: `scripts/instance.sh` started in a folder of its
// own on a fixture repository, the Notes tab open, presses at the tab's rows, the status Herdr
// reports, the clipboard and a terminal's text, and `stop()` that ends it all.
//
// Herdr reports no element's position (`app status` has none, and `layout()` gives no rects), so a
// point in the panel is worked out from the layout's sizes and the mod's own (`ui.js`): the panel
// is the right-hand 368 px of the window, under the 58 px of tab bar and inset; within it, every
// size is the mod's (`ui.js`, and the registry's tabs with their badges). The reader's window is
// where Herdr says: `windows.json` records its spot once it was dragged, else it is centred.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { inflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  LABELS_NEED,
  LIST_PAD,
  LIST_TOP as LIST,
  READER,
  READER_HEAD,
  READER_PAD,
  REPORT_ROW,
  SEARCH_MID,
  TAB_BAR,
  tabBar,
  tabWidth,
} from "../mods/notes/ui.js";
import { shownTabs } from "../mods/notes/tabs.js";
import { PANEL_WIDTH, readerBox, windowKey } from "../mods/notes/readers/contents.pure.js";
import { takeSlot } from "./slots.ts";

const script = fileURLToPath(new URL("../../scripts/instance.sh", import.meta.url));

/** The Herdr to start: `HERDR_APP`, or the one on `PATH`. */
export const herdrApp =
  process.env.HERDR_APP ??
  (process.env.PATH ?? "")
    .split(delimiter)
    .map((dir) => join(dir, "herdr-app"))
    .find((file) => existsSync(file));

/** Whether an instance can be started here: a Herdr, and Linux for sway, wtype and grim. */
export const canStart = Boolean(herdrApp) && process.platform === "linux";

/** A describe's name that says why it skipped, when it does. */
export const named = (name: string) =>
  process.platform !== "linux"
    ? `${name} (skipped: the instance is Linux-only)`
    : herdrApp
      ? name
      : `${name} (skipped: no herdr-app on PATH or in HERDR_APP)`;

export type Point = { x: number; y: number };
export type Status = {
  overlays: string[];
  errors: unknown[];
  focused_pane: string | null;
  [key: string]: unknown;
};

/** The layout's sizes the points are worked out from (`layouts/nested.json`). */
const PANEL = 368;
const EDGE = 8; // the root's padding at either side
const PANEL_TOP = 58; // the root's padding, the tab bar and the gap above the workspace
const LIST_TOP = PANEL_TOP + LIST;
/** Herdr's frame around a window: a window opened `at` x, y has its content at x + 1, y + 1. */
const FRAME = 1;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type NotesInstance = Awaited<ReturnType<typeof startNotes>>;

/**
 * Starts an instance of this checkout's build, opens a space on a new git repository with a bash
 * terminal (`t1`), opens the Notes tab, waits for the repository's store and writes `notes` into
 * it (paths relative to the store). Throws when anything of that fails, after stopping it.
 */
export async function startNotes({
  notes = {} as Record<string, string>,
  size = { width: 1600, height: 1000 },
} = {}) {
  if (!canStart) throw new Error("no herdr-app to start, or not Linux");
  const release = await takeSlot();
  const base = mkdtempSync(join(tmpdir(), "herdr-notes-"));
  const env = { ...process.env, HERDR_INSTANCE: base, HERDR_APP: herdrApp };

  function sh(...args: string[]): { status: number; out: string } {
    try {
      const out = execFileSync(script, args, {
        encoding: "utf8",
        stdio: "pipe",
        timeout: 120_000,
        env,
      });
      return { status: 0, out };
    } catch (error) {
      const { status, stdout, stderr } = error as {
        status?: number;
        stdout?: string;
        stderr?: string;
      };
      return { status: status ?? -1, out: `${stdout ?? ""}${stderr ?? ""}` };
    }
  }
  const must = (...args: string[]) => {
    const done = sh(...args);
    if (done.status !== 0) throw new Error(`instance.sh ${args.join(" ")}: ${done.out}`);
    return done.out;
  };

  /** The shot `shot` took, after the guard looked at it. */
  function guarded(file: string) {
    const strip = stripIn(file);
    if (strip)
      throw new Error(
        `Herdr stopped drawing a view (its strip at ${strip.x},${strip.y}, ${strip.width} px wide): ${file}`,
      );
    return file;
  }
  /** What Herdr logged of a script it stopped: a timer's or a task's run that went on too long. */
  const stoppedTasks = () => {
    const log = join(base, "app.log");
    if (!existsSync(log)) return [];
    return readFileSync(log, "utf8")
      .split("\n")
      .filter((line) => line.includes("interrupted"));
  };

  let stopped = false;
  /**
   * Ends every process of the instance and removes its folder. Safe to call twice. First the guard
   * every spec has: it throws, after the instance is gone, when Herdr shows its strip over a view
   * it stopped drawing, or logged a script it stopped (`guard: false` for a spec that made one).
   */
  function stop({ guard = true } = {}) {
    if (stopped) return;
    stopped = true;
    let seen = "";
    if (guard) {
      try {
        guarded(must("shot", "guard").trim());
      } catch (error) {
        seen = String((error as Error).message);
      }
      const tasks = stoppedTasks();
      if (tasks.length) seen += `\nHerdr stopped a script: ${tasks.slice(0, 3).join("\n")}`;
    }
    sh("down");
    release();
    if (seen) throw new Error(seen.trim());
    rmSync(base, { recursive: true, force: true });
  }

  const status = (): Status => JSON.parse(must("app", "status"));

  /** Asks `check` again until it holds, for up to `ms`; its last answer either way. */
  async function until<T>(check: () => T, ms = 10_000): Promise<T> {
    const end = Date.now() + ms;
    let last = check();
    while (!last && Date.now() < end) {
      await sleep(200);
      last = check();
    }
    return last;
  }

  // The panel's width: 368 as the layout has it, or what `panel(px)` made it.
  let panelPx = PANEL;
  let looks = 0;
  /** The panel's list, as bright pixels: the same for the same rows drawn. */
  const list = () =>
    readShot(guarded(must("shot", `list-${++looks}`).trim())).ink({
      x: size.width - EDGE - panelPx + 4,
      y: LIST_TOP,
      width: panelPx - 8,
      height: 240,
    });
  const box = readerBox(size);

  // The pointer's extent is the size the instance started at, whatever the output is changed to
  // after: a press is sent scaled, so that it lands where it is aimed.
  let current = size;
  const at = (p: Point) => [
    String(Math.round((p.x * size.width) / current.width)),
    String(Math.round((p.y * size.height) / current.height)),
  ];

  function spot(): Point | null {
    const file = join(base, "home", ".config", "herdr-app", "windows.json");
    if (!existsSync(file)) return null;
    const place = JSON.parse(readFileSync(file, "utf8"))?.places?.[windowKey(READER.key, size)];
    return Array.isArray(place) ? { x: place[0], y: place[1] } : null;
  }
  const origin = () => spot() ?? { x: box.x + FRAME, y: box.y + FRAME };

  try {
    must("up", "--size", `${size.width}x${size.height}`);
    const repo = join(base, "repo");
    mkdirSync(repo);
    execFileSync("git", ["init", "-q", repo]);
    must("app", "do", "space.new", "--folder", repo, "--argv", JSON.stringify(["bash"]));
    must("app", "do", "layout.select", JSON.stringify({ stack: "panel-body", child: "notes" }));
    must("app", "do", "layout.show", JSON.stringify({ id: "panel" }));
    const link = join(repo, ".agents", "store");
    if (!(await until(() => existsSync(link), 20_000)))
      throw new Error("the Notes tab never linked the repository's store");
    const store = realpathSync(link);

    const writeNote = (path: string, text: string) => {
      mkdirSync(dirname(join(store, path)), { recursive: true });
      writeFileSync(join(store, path), text);
    };
    for (const [path, text] of Object.entries(notes)) writeNote(path, text);

    return {
      base,
      repo,
      store,
      size,
      sh,
      status,
      until,
      stop,
      writeNote,
      removeNote: (path: string) => unlinkSync(join(store, path)),
      /** The left button pressed and released at `p`. */
      click: (p: Point) => must("click", ...at(p)),
      /** A drag: pressed at `from`, moved halfway, then to `to`, and released there. */
      drag(from: Point, to: Point) {
        must("press", ...at(from));
        must("move", ...at({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }));
        must("move", ...at(to));
        must("release", ...at(to));
      },
      /** Keys as wtype takes them: `key("hello")`, `key("-M", "ctrl", "c", "-m", "ctrl")`. */
      key: (...args: string[]) => must("key", ...args),
      /** What the clipboard holds, or "" when it holds nothing. */
      clipboard: () => {
        const got = sh("run", "timeout", "3", "wl-paste", "-n");
        return got.status === 0 ? got.out : "";
      },
      /** Empties the clipboard, so what is read next was copied after this. */
      clearClipboard: () => sh("run", "timeout", "3", "wl-copy", "--clear"),
      /** Puts `text` on the clipboard. wl-copy stays to serve it and never returns: it is left behind. */
      setClipboard: (text: string) =>
        sh("run", "sh", "-c", 'setsid wl-copy -- "$1" </dev/null >/dev/null 2>&1 &', "sh", text),
      /** A terminal's text (`hc read`). */
      read: (terminal = "t1") => must("run", "hc", "read", terminal),
      /** A PNG of the whole output; its path. Throws when Herdr shows a view it stopped drawing. */
      shot: (name: string) => guarded(must("shot", name).trim()),
      /**
       * Makes the draws of one copy of the mod, in this instance's own copy of the build, run
       * 150 ms of clock time over Herdr's limit from its first draw until `span` ms after it;
       * Herdr reloads the changed file. A first draw alone would not do: the feed's next
       * `setShared` draws the panel again, and that draw ends. The guard still stands for every
       * other shot: read these with `rawShot`. "rows" slows the rows of the panel's virtual lists,
       * which are drawn after the draw itself ended, and which leave no strip when stopped.
       */
      slowFirstDraw(copy: "panel" | "window" | "dock" | "rows", span = 800) {
        const file = join(base, "home", ".config", "herdr-app", "mods", "notes", "main.js");
        const marker =
          copy === "rows" ? "view.rowsHeal.begin(Date.now());" : "this.heal.begin(Date.now());";
        const holder = copy === "rows" ? "view" : "this";
        const which = {
          rows: "true",
          panel: "!this.copy && !this.feed",
          window: "this.copy === readerWindow",
          dock: "this.copy === readerDock",
        }[copy];
        const source = readFileSync(file, "utf8");
        if (!source.includes(marker)) throw new Error("the mod's draw watch is not in the build");
        const spin =
          `if (${which}) { ${holder}.slowTill ??= Date.now() + ${span}; ` +
          `if (Date.now() < ${holder}.slowTill) for (const end = Date.now() + 150; Date.now() < end; ); }`;
        writeFileSync(file, source.replace(marker, `${marker} ${spin}`));
      },
      /** The same, without the guard: for a spec that makes Herdr stop a view. */
      rawShot: (name: string) => must("shot", name).trim(),
      /** Herdr's log lines of scripts it stopped. */
      stoppedTasks,
      /** The middle of the tab bar's tab `id`; `badges` are what tabs show after their labels now. */
      tab(id: string, badges: Record<string, null | "dot" | number> = {}): Point {
        const bar = tabBar(panelPx);
        let x = size.width - EDGE - panelPx + bar.inset + bar.pad;
        for (const tab of shownTabs()) {
          const width = tabWidth(tab.label, badges[tab.id] ?? null, panelPx);
          if (tab.id === id) return { x: x + width / 2, y: LIST_TOP - LIST_PAD - TAB_BAR / 2 };
          x += width + bar.gap;
        }
        throw new Error(`no tab ${id} is shown`);
      },
      /** The panel's list, as bright pixels: the same for the same rows drawn. */
      list,
      /**
       * What `look` gives once it holds still (the same twice in a row) and is not `not`, asked
       * again for up to `ms`; null if it never does.
       */
      async still(look: () => string, not?: string, ms = 20_000) {
        let last: string | null = null;
        const seen = await until(() => {
          const now = look();
          const held = now === last && now !== not;
          last = now;
          return held ? now : null;
        }, ms);
        return seen ?? null;
      },
      /**
       * Opens tab `id` (`badges` as for `tab`) and waits, up to `ms`, until its list is drawn: the
       * list differs from before the press and holds still. Whether it did.
       */
      async showTab(id: string, badges: Record<string, null | "dot" | number> = {}, ms = 20_000) {
        const before = list();
        must("click", ...at(this.tab(id, badges)));
        return (await this.still(list, before, ms)) !== null;
      },
      /** A point in the search field, `dx` into it. */
      search: (dx = 60): Point => ({
        x: size.width - EDGE - panelPx + 10 + dx,
        y: PANEL_TOP + SEARCH_MID,
      }),
      /** The middle of row `index` of a list of rows `height` high (a report's, by default). */
      row: (index: number, height = REPORT_ROW): Point => ({
        x: size.width - EDGE - panelPx + 10 + 80,
        y: LIST_TOP + index * height + height / 2,
      }),
      /** Makes the panel `px` wide (the layout's own resize), and the presses follow. */
      panel(px: number) {
        must("app", "do", "layout.resize", JSON.stringify({ id: "panel", px }));
        panelPx = px;
      },
      /** Changes the output's size, as the person shrinking the app's window would; presses follow. */
      resize(to: { width: number; height: number }) {
        must("run", "swaymsg", "output", "HEADLESS-1", "mode", `${to.width}x${to.height}`);
        current = to;
      },
      /** What Herdr keeps for the mods (`shared.json`): the Notes reader's mode lives in it. */
      shared(): Record<string, any> {
        const file = join(base, "home", ".config", "herdr-app", "shared.json");
        return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
      },
      /** The docked reader's places at `width` px wide: its header's buttons, and its body. */
      dock(width = 520, panel = PANEL) {
        const right = size.width - EDGE - panel - 8;
        const left = right - width;
        const head = PANEL_TOP + READER_HEAD / 2 - 1;
        return {
          left,
          width,
          toggle: { x: left + 22, y: head },
          // Icons where the labels don't fit beside the title.
          float: { x: right - (width < LABELS_NEED ? 57 : 109), y: head },
          close: { x: right - (width < LABELS_NEED ? 22 : 40), y: head },
          /** A point in the body, `dx` from its left edge, `dy` below the header. */
          body: (dx: number, dy: number): Point => ({
            x: left + READER_PAD.x + dx,
            y: PANEL_TOP + READER_HEAD + READER_PAD.y + dy,
          }),
          /** The n-th (from 0) entry of the contents panel, lying over the text. */
          entry: (n: number): Point => ({ x: left + 60, y: PANEL_TOP + READER_HEAD + 81 + 29 * n }),
        };
      },
      /** The floating reader's Dock, left of its Close. */
      dockButton(): Point {
        const o = origin();
        return { x: o.x + box.width - 109, y: o.y + READER_HEAD / 2 };
      },
      /** An entry of the floating reader's contents panel (open when it floats). */
      entry(n: number): Point {
        const o = origin();
        return { x: o.x + 60, y: o.y + READER_HEAD + 81 + 29 * n };
      },
      /** Where the floating reader is the first time it opens. */
      window: box,
      /** Where Herdr put the reader after it was dragged (`windows.json`), or null if it never was. */
      spot,
      /** A point in the reader's body: `dx` from its left, `dy` below its header. */
      inWindow(dx: number, dy: number): Point {
        const o = origin();
        // The contents panel is open when the reader floats: the body starts after it.
        return {
          x: o.x + PANEL_WIDTH + READER_PAD.x + dx,
          y: o.y + READER_HEAD + READER_PAD.y + dy,
        };
      },
      /** A point on the reader's title bar, `dx` from its left. */
      onTitle(dx: number): Point {
        const o = origin();
        return { x: o.x + dx, y: o.y + READER_HEAD / 2 };
      },
      /** The reader's Close, at the right of its header. */
      close(): Point {
        const o = origin();
        return { x: o.x + box.width - 44, y: o.y + READER_HEAD / 2 };
      },
    };
  } catch (error) {
    stop({ guard: false });
    throw error;
  }
}

/**
 * Where Herdr shows "This view could not be re-rendered; showing the last version that worked" over
 * a view whose drawing it stopped (Herdr 0.1.21 stops a `render` after about 50 ms, says nothing in
 * `app status` or app.log, and keeps the last picture under the strip): the strip's top edge, a
 * 2 px line of one saturated colour at least 120 px long, on a band of its own that is unlike what
 * lies above the line (a line between two areas of one colour, such as a focus mark, is not it).
 * Null when there is none.
 */
export function stripIn(file: string): (Point & { width: number }) | null {
  const shot = readShot(file);
  const near = (a: readonly number[], b: readonly number[], by = 24) =>
    Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!) < by;
  const vivid = (x: number, y: number) => {
    const [r, g, b] = shot.rgb(x, y);
    return Math.max(r, g, b) - Math.min(r, g, b) > 90;
  };
  /** The band under a line at `x`, `y`: one dark colour for 12 rows, unlike the row above the line. */
  const band = (x: number, y: number) => {
    const under = shot.rgb(x, y + 2);
    if (vivid(x, y + 2) || shot.light(x, y + 2) > 60 || near(under, shot.rgb(x, y - 1), 12))
      return false;
    for (let dy = 3; dy < 14; dy++) if (!near(shot.rgb(x, y + dy), under, 6)) return false;
    return true;
  };
  for (let y = 1; y + 14 < shot.height; y++) {
    let run = 0;
    for (let x = 0; x < shot.width; x++) {
      const line =
        vivid(x, y) &&
        near(shot.rgb(x, y), shot.rgb(x, y + 1)) &&
        (run === 0 || near(shot.rgb(x, y), shot.rgb(x - 1, y)));
      run = line ? run + 1 : 0;
      if (run >= 120 && band(x - run + 3, y)) return { x: x - run + 1, y, width: run };
    }
  }
  return null;
}

/** An RGB screenshot (`instance.sh shot`), decoded: 8-bit RGB or RGBA, not interlaced, as grim writes. */
export function readShot(file: string) {
  const png = readFileSync(file);
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Buffer[] = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const type = png.toString("ascii", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0;
      if (body[8] !== 8 || !channels || body[12] !== 0) throw new Error("not an 8-bit RGB(A) PNG");
    }
    if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x] ?? 0;
      const a = x >= channels ? (out[y * stride + x - channels] ?? 0) : 0;
      const b = y > 0 ? (out[(y - 1) * stride + x] ?? 0) : 0;
      const c = x >= channels && y > 0 ? (out[(y - 1) * stride + x - channels] ?? 0) : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = (value + add) & 0xff;
    }
  }
  /** The brightness, 0 to 255, of the pixel at `x`, `y`. */
  const light = (x: number, y: number) => {
    const i = y * stride + x * channels;
    return ((out[i] ?? 0) + (out[i + 1] ?? 0) + (out[i + 2] ?? 0)) / 3;
  };
  /** The colour of the pixel at `x`, `y`: red, green, blue. */
  const rgb = (x: number, y: number) => {
    const i = y * stride + x * channels;
    return [out[i] ?? 0, out[i + 1] ?? 0, out[i + 2] ?? 0] as const;
  };
  return {
    width,
    height,
    light,
    rgb,
    /** The bright pixels (text on the dark theme) in a box, as one string: equal for equal text. */
    ink(box: { x: number; y: number; width: number; height: number }) {
      let marks = "";
      for (let y = box.y; y < box.y + box.height; y++)
        for (let x = box.x; x < box.x + box.width; x++) marks += light(x, y) > 128 ? "1" : "0";
      return marks;
    },
  };
}
