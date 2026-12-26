// The Notes tab's live-instance states: every tab at the panel's two widths, with a full store, an
// empty one, an unreadable one and none; the keys that reach the tabs and the reader, and none
// acting while the field has the keyboard. Writes screenshots to /tmp/notes-redesign-shots/.
import { afterEach, describe, expect, test } from "vitest";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
} from "../test/notes-instance.ts";
import { HUGE, MEMORY, RICH } from "../test/notes-store.ts";
import { claudeMemoryDir } from "@agents/notes/shelf.ts";

const SHOTS = "/tmp/notes-redesign-shots";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Presses tab `id` and waits until its list holds still: unlike `showTab`, also when the list is the same as before. */
const go = async (h: NotesInstance, id: string, badges = {}) => {
  h.click(h.tab(id, badges));
  return (await h.still(h.list)) !== null;
};
const IDS = ["recent", "plans", "reports", "ideas", "fixes", "files"];

const FIREPROOF: Record<string, string> = {
  accent: "#CF6A4C",
  background: "#1c1b1a",
  blocked: "#DA702C",
  canvas: "#282726",
  dim: "#878580",
  foreground: "#eeeeef",
  hover: "#282726",
  muted: "#B7B5AC",
  selected: "#343331",
};

describe.skipIf(!canStart)(named("the Notes tab, finished"), () => {
  let h: NotesInstance;
  const keep = (name: string) => {
    mkdirSync(SHOTS, { recursive: true });
    copyFileSync(h.shot(name), join(SHOTS, `${name}.png`));
  };
  // Every test starts an instance of its own, and each holds one of the machine's slots until it is stopped.
  afterEach(() => {
    const done = h;
    h = undefined as unknown as NotesInstance;
    done?.stop();
  }, 60_000);

  /** Spreads the files' ages over a few months, so that every group in Recent has rows. */
  const age = () => {
    let i = 0;
    for (const path of Object.keys(RICH)) {
      const at = new Date(Date.now() - (i++ * 36 + 3) * 3600_000);
      utimesSync(join(h.store, path), at, at);
    }
  };

  test("every tab, at 368 and at 280, with the reader floating and docked", async () => {
    h = await startNotes({ notes: RICH });
    const mem = claudeMemoryDir(join(h.base, "home", ".claude"), h.repo);
    mkdirSync(mem, { recursive: true });
    for (const [n, t] of Object.entries(MEMORY)) writeFileSync(join(mem, n), t);
    h.writeNote("huge.md", HUGE);
    age();
    await pause(4000);
    const badges = { recent: "dot" as const, plans: 1, fixes: 3 };
    for (const px of [368, 280]) {
      h.panel(px);
      await pause(1200);
      for (const id of IDS) {
        expect(await go(h, id, badges)).toBe(true);
        keep(`${id}-${px}`);
        expect(h.status().errors).toEqual([]);
      }
    }
    h.panel(368);
    await pause(1000);
    await go(h, "plans", badges);
    h.key("-k", "Down");
    h.key("-k", "Down");
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
    await pause(1500);
    keep("reader-plan-floating");
    h.click(h.dockButton());
    await pause(2500);
    keep("reader-plan-docked");
    h.click(h.dock().close);
    await pause(1000);
    // At the least width the reader's box and the dock are worked out from a narrower panel.
    h.panel(280);
    await pause(1200);
    await go(h, "reports", badges);
    h.key("-k", "j");
    h.key("-k", "Return");
    // The mode used last is the dock's: it opens docked, and Float makes it a window.
    await pause(2500);
    keep("reader-report-docked-280");
    h.click(h.dock(520, 280).float);
    expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
    await pause(1500);
    keep("reader-report-floating-280");
    expect(h.status().errors).toEqual([]);
  }, 400_000);

  test("the keyboard walks the tabs and the reader, and keys typed in the field are the field's", async () => {
    h = await startNotes({ notes: RICH });
    age();
    await pause(4000);
    expect(await go(h, "recent")).toBe(true);
    const seen: Record<string, string> = {};
    for (const id of IDS) {
      await go(h, id);
      seen[id] = (await h.still(h.list)) as string;
    }
    await go(h, "recent");
    // A digit chooses a tab, brackets step; the list is the one a click on that tab draws.
    h.key("-k", "3");
    expect(await h.still(h.list, seen.recent)).toBe(seen.reports);
    h.key("-k", "bracketright");
    expect(await h.still(h.list, seen.reports)).toBe(seen.ideas);
    h.key("-k", "bracketleft");
    h.key("-k", "bracketleft");
    expect(await h.still(h.list, seen.ideas)).toBe(seen.plans);
    // Enter opens the reader and the keyboard stays in the list: `c` hides its contents, Escape closes it.
    h.key("-k", "Down");
    h.key("-k", "Down");
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
    await pause(1200);
    const before = readShot(h.shot("walk-open")).ink({ x: 300, y: 100, width: 700, height: 500 });
    h.key("-k", "c");
    await pause(1200);
    const hidden = readShot(h.shot("walk-hidden")).ink({ x: 300, y: 100, width: 700, height: 500 });
    expect(hidden).not.toBe(before);
    h.key("-k", "Escape");
    expect(await h.until(() => h.status().overlays.length === 0, 10_000)).toBe(true);
    // In the field, digits and brackets are text: the tab stays.
    h.key("-k", "slash");
    h.key("2[]3");
    await pause(1200);
    const still = readShot(h.shot("walk-field")).ink({ x: 1218, y: 140, width: 374, height: 28 });
    h.key("-k", "Escape");
    h.key("-k", "Escape");
    await pause(800);
    expect(still).toBe(
      readShot(h.shot("walk-field-after")).ink({ x: 1218, y: 140, width: 374, height: 28 }),
    );
    expect(h.status().errors).toEqual([]);
  }, 400_000);

  test("every list takes j, k and Enter from the keyboard alone, and Escape closes what Enter opened", async () => {
    h = await startNotes({ notes: RICH });
    age();
    await pause(4000);
    // What each tab draws when a click chooses it: a digit has to land on the same list.
    const seen: Record<string, string> = {};
    for (const id of IDS) {
      await go(h, id);
      seen[id] = (await h.still(h.list)) as string;
    }
    await go(h, "files");
    for (const [digit, id] of [
      ["1", "recent"],
      ["2", "plans"],
      ["3", "reports"],
      ["4", "ideas"],
      ["5", "fixes"],
    ] as [string, string][]) {
      const was = (await h.still(h.list)) as string;
      h.key("-k", digit);
      expect(await h.still(h.list, was), `${digit} draws ${id}'s list`).toBe(seen[id]);
      h.key("-k", "j");
      h.key("-k", "j");
      h.key("-k", "j");
      h.key("-k", "k");
      h.key("-k", "Return");
      expect(
        await h.until(() => h.status().overlays.length === 1, 10_000),
        `${id} opens a reader`,
      ).toBe(true);
      await pause(800);
      h.key("-k", "Escape");
      expect(
        await h.until(() => h.status().overlays.length === 0, 10_000),
        `${id}: Escape closes it`,
      ).toBe(true);
    }
    // Files: l opens the folder the cursor is on, h closes it again.
    h.key("-k", "6");
    const shut = (await h.still(h.list)) as string;
    h.key("-k", "j");
    h.key("-k", "l");
    const open = (await h.still(h.list, shut)) as string;
    expect(open).not.toBe(shut);
    h.key("-k", "h");
    h.key("-k", "h");
    expect(await h.status().errors).toEqual([]);
  }, 400_000);

  test("a note over 256 KB, an HTML note and Claude Code's memory open and say what they are", async () => {
    h = await startNotes({ notes: RICH });
    const mem = claudeMemoryDir(join(h.base, "home", ".claude"), h.repo);
    mkdirSync(mem, { recursive: true });
    for (const [n, t] of Object.entries(MEMORY)) writeFileSync(join(mem, n), t);
    h.writeNote("huge.md", HUGE);
    age();
    await pause(5000);
    await go(h, "recent");
    for (const [word, name] of [
      ["huge", "reader-huge"],
      ["page", "reader-html"],
      ["worktree", "reader-memory"],
    ] as [string, string][]) {
      h.key("-k", "slash");
      h.key(word);
      await pause(1500);
      h.key("-k", "Return");
      expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
      await pause(1500);
      keep(name);
      h.key("-k", "Escape");
      h.key("-k", "Escape");
      h.key("-k", "Escape");
      await pause(1000);
    }
    expect(h.status().errors).toEqual([]);
  }, 300_000);

  test("Escape in the list closes a docked reader, and the terminal has its width back", async () => {
    h = await startNotes({ notes: RICH });
    age();
    await pause(4000);
    await go(h, "plans");
    h.key("-k", "Down");
    h.key("-k", "Down");
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
    await pause(1500);
    h.click(h.dockButton());
    await pause(2500);
    await go(h, "plans");
    const region = { x: 740, y: 100, width: 440, height: 200 };
    const docked = readShot(h.shot("dock-esc-before")).ink(region);
    h.key("-k", "Escape");
    await pause(1500);
    expect(readShot(h.shot("dock-esc-after")).ink(region)).not.toBe(docked);
  }, 300_000);

  test("Escape undoes one thing at a time: the search, then the choice in the list, then the reader", async () => {
    h = await startNotes({ notes: RICH });
    age();
    await pause(4000);
    await go(h, "fixes", { recent: "dot", plans: 1, fixes: 3 });
    h.key("-k", "j");
    h.key("-k", "space");
    h.key("-k", "Return");
    expect(await h.until(() => h.status().overlays.length === 1, 10_000)).toBe(true);
    // A search whose results are drawn, the field no longer typing.
    h.key("-k", "slash");
    h.key("secret");
    await pause(1500);
    h.key("-k", "Return");
    await pause(1500);
    const searching = readShot(h.shot("esc-search")).ink({
      x: 1218,
      y: 180,
      width: 374,
      height: 300,
    });
    // The search is the first thing Escape takes back, as it is the last thing opened over the list.
    h.key("-k", "Escape");
    await pause(1500);
    expect(h.status().overlays.length, "the reader stays while a search is cleared").toBe(1);
    expect(
      readShot(h.shot("esc-cleared")).ink({ x: 1218, y: 180, width: 374, height: 300 }),
    ).not.toBe(searching);
    // Then the list's own choice.
    const chosen = readShot(h.shot("esc-chosen")).ink({ x: 1218, y: 180, width: 374, height: 300 });
    h.key("-k", "Escape");
    await pause(1500);
    expect(h.status().overlays.length, "the reader stays while a choice is cleared").toBe(1);
    expect(
      readShot(h.shot("esc-unchosen")).ink({ x: 1218, y: 180, width: 374, height: 300 }),
    ).not.toBe(chosen);
    // Then the reader.
    h.key("-k", "Escape");
    expect(await h.until(() => h.status().overlays.length === 0, 10_000)).toBe(true);
    expect(h.status().errors).toEqual([]);
  }, 300_000);

  test("a row under the pointer is told apart from the canvas in the owner's theme", async () => {
    h = await startNotes({ notes: RICH });
    age();
    await pause(4000);
    await go(h, "reports");
    const at = h.row(1);
    const canvas = readShot(h.shot("hover-before")).rgb(at.x, at.y);
    h.sh("move", String(at.x), String(at.y));
    await pause(800);
    const under = readShot(h.shot("hover-after")).rgb(at.x, at.y);
    expect(under.join()).not.toBe(canvas.join());
    const copied = join(h.base, "home", ".config", "herdr-app", "themes", "fireproof.json");
    if (existsSync(copied)) {
      const theme = JSON.parse(readFileSync(copied, "utf8")).colors as Record<string, string>;
      for (const key of ["canvas", "muted", "dim", "selected"])
        if (theme[key]) expect(theme[key].toLowerCase()).toBe(FIREPROOF[key]!.toLowerCase());
    }
  }, 200_000);
});

describe.skipIf(!canStart)(named("the Notes tab with a store that fails at its first read"), () => {
  test("every tab says why, and none says there are no notes yet", async () => {
    const h = await startNotes({ notes: {} });
    let repo = "";
    let shut = "";
    try {
      // A checkout whose `.agents` folder can't be entered: the store can't be looked at, and
      // this is the first read of it.
      repo = mkdtempSync(join(tmpdir(), "herdr-shut-"));
      execFileSync("git", ["init", "-q", repo]);
      shut = join(repo, ".agents");
      mkdirSync(shut);
      chmodSync(shut, 0o000);
      h.sh("app", "do", "space.new", "--folder", repo, "--argv", JSON.stringify(["bash"]));
      await pause(1500);
      h.sh("app", "do", "layout.select", JSON.stringify({ stack: "panel-body", child: "notes" }));
      h.sh("app", "do", "layout.show", JSON.stringify({ id: "panel" }));
      await pause(8000);
      const empty = new Set<string>();
      for (const id of IDS) {
        expect(await go(h, id)).toBe(true);
        await pause(600);
        const png = h.shot(`state-first-failed-${id}`);
        mkdirSync(SHOTS, { recursive: true });
        copyFileSync(png, join(SHOTS, `state-first-failed-${id}.png`));
        expect(readShot(png).ink({ x: 1226, y: 180, width: 360, height: 120 })).toContain("1");
        empty.add((await h.still(h.list)) as string);
      }
      // One sentence in every tab: the same words, where the lists' own empty states differ.
      expect(empty.size).toBe(1);
      expect(h.status().errors).toEqual([]);
    } finally {
      if (shut) chmodSync(shut, 0o755);
      h.stop();
      if (repo) rmSync(repo, { recursive: true, force: true });
    }
  }, 300_000);
});

describe.skipIf(!canStart)(named("the Notes tab with an empty, an unreadable and no store"), () => {
  const states = ["empty", "unreadable", "none"] as const;
  for (const state of states) {
    test(`${state}: every tab says something, and nothing fails`, async () => {
      const h = await startNotes({ notes: state === "unreadable" ? RICH : {} });
      try {
        await pause(3000);
        if (state === "unreadable") chmodSync(h.store, 0o000);
        if (state === "none") {
          const bare = mkdtempSync(join(tmpdir(), "herdr-bare-"));
          h.sh("app", "do", "space.new", "--folder", bare, "--argv", JSON.stringify(["bash"]));
          await pause(1500);
          h.sh(
            "app",
            "do",
            "layout.select",
            JSON.stringify({ stack: "panel-body", child: "notes" }),
          );
          h.sh("app", "do", "layout.show", JSON.stringify({ id: "panel" }));
        }
        await pause(state === "unreadable" ? 36_000 : 4000);
        // The tab strip after the first read has the counts of the store that was read.
        const badges = state === "unreadable" ? { recent: "dot" as const, plans: 1, fixes: 3 } : {};
        const drawn: string[] = [];
        for (const id of IDS) {
          expect(await go(h, id, badges)).toBe(true);
          await pause(600);
          if (state === "unreadable") {
            // Each press chose its own tab: no two lists of the full store are the same picture.
            const list = (await h.still(h.list)) as string;
            expect(drawn, `${id} is a list of its own`).not.toContain(list);
            drawn.push(list);
          }
          const png = h.shot(`state-${state}-${id}`);
          mkdirSync(SHOTS, { recursive: true });
          copyFileSync(png, join(SHOTS, `state-${state}-${id}.png`));
          // Something is said under the tab bar: ink where the list would be.
          expect(readShot(png).ink({ x: 1226, y: 180, width: 360, height: 120 })).toContain("1");
          if (state === "unreadable") {
            // The failure is said in the warning colour, not as "No notes yet".
            const shot = readShot(png);
            let warn = 0;
            for (let y = 170; y < 700; y += 1)
              for (let x = 1226; x < 1590; x += 2) {
                const [r, g, b] = shot.rgb(x, y);
                if (r > 150 && r - b > 70 && g < r - 20) warn++;
              }
            expect(warn).toBeGreaterThan(30);
          }
        }
        expect(h.status().errors).toEqual([]);
      } finally {
        if (state === "unreadable") chmodSync(h.store, 0o755);
        h.stop();
      }
    }, 300_000);
  }
});
