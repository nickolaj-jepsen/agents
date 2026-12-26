import { utimesSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { SAID_FOR } from "../mods/notes/paste.pure.js";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
  type Point,
} from "../test/notes-instance.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Reports in the order the list shows them, newest first: each is written a minute after the next. */
const REPORTS = Array.from({ length: 5 }, (_, i) =>
  i === 2 ? "reports/harbour lights.md" : `reports/tide-${i}.md`,
);

const PIERS = ["north", "south", "east", "west", "middle"];
/** Owner questions; the second tries to reach the terminal as escape sequences and control characters. */
const QUESTIONS = PIERS.map(
  (pier, i) =>
    `- Q${i + 1} Shall the ${pier} pier get lights?` +
    (i === 1 ? " \u001b[201~echo pwned\u001b[200~ \u001b]0;title\u0007and \u0007bells" : "") +
    `\n  Second line of Q${i + 1}.`,
);
const PROGRESS = [
  "# Progress: harbour",
  "",
  "## Items",
  "",
  "| ID | Status | Commits | Findings |",
  "|---|---|---|---|",
  "| 1 | parked | | |",
  "",
  "## For the owner",
  "",
  ...QUESTIONS,
  "",
].join("\n");
const PLAN = "plans/harbour plan/PROGRESS.md";

/** The lines an agent's prompt gets for question `i`: its file, its ID and its text, cleaned. */
const answered = (i: number) => [
  `'.agents/store/${PLAN}' Q${i + 1}`,
  `Q${i + 1} Shall the ${PIERS[i]} pier get lights?${i === 1 ? " echo pwned and bells" : ""}`,
  // The list keeps a continued line's words, not its indent.
  `Second line of Q${i + 1}.`,
];

describe.skipIf(!canStart)(named("pasting into a terminal"), () => {
  let h: NotesInstance;

  beforeAll(async () => {
    h = await startNotes({
      notes: {
        ...Object.fromEntries(REPORTS.map((path, i) => [path, `# Tide report ${i}\n\nWords.\n`])),
        [PLAN]: PROGRESS,
      },
    });
    const now = Date.now() / 1000;
    REPORTS.forEach((path, i) => utimesSync(join(h.store, path), now - 60 * i, now - 60 * i));
  }, 900_000);
  afterAll(() => h?.stop(), 60_000);

  /** Runs of more than `min` pixels in row `y`, from `x0` to `x1`, whose brightness passes `on`. */
  function runs(png: string, y: number, x0: number, x1: number, on: (l: number) => boolean) {
    const shot = readShot(png);
    const found: { from: number; to: number }[] = [];
    let start = -1;
    for (let x = x0; x <= x1; x++) {
      const lit = x < x1 && on(shot.light(x, y));
      if (lit && start < 0) start = x;
      if (!lit && start >= 0) {
        found.push({ from: start, to: x });
        start = -1;
      }
    }
    return found;
  }

  /** The reader's paste button: the one filled pill in its header, found in a screenshot. */
  function pasteButton(): Point {
    const mid = h.onTitle(0);
    const png = h.shot("paste-head");
    const pill = runs(png, mid.y - 9, mid.x, h.onTitle(h.window.width).x, (l) => l > 150).filter(
      (r) => r.to - r.from > 60,
    );
    if (pill.length !== 1)
      throw new Error(`no one paste button in ${png}: ${JSON.stringify(pill)}`);
    return { x: (pill[0]!.from + pill[0]!.to) / 2, y: mid.y };
  }

  /** The Answer buttons of a plan's status page, top to bottom: the grey pills right of each question. */
  function answerButtons(): Point[] {
    const png = h.shot("paste-plan");
    const shot = readShot(png);
    const top = h.inWindow(0, 0);
    const right = h.onTitle(h.window.width).x - 4;
    const bg = shot.light(right - 2, top.y + 300);
    const found: Point[] = [];
    for (let y = top.y; y < top.y + 600; y++) {
      const pill = runs(png, y, top.x, right, (l) => Math.abs(l - bg) > 6).find(
        (r) => r.to - r.from >= 40 && r.to - r.from <= 110,
      );
      if (!pill) continue;
      // The pill's top edge: its middle is 11 px below, and its bottom edge is no other pill.
      found.push({ x: (pill.from + pill.to) / 2, y: y + 11 });
      y += 26;
    }
    return found;
  }

  test("ten pastes: each whole in the terminal named, absent from the other, not submitted, while another program owns the clipboard", async () => {
    // A second terminal in the same space, in a tab of its own: the two take turns.
    h.sh("app", "do", "tab.new", JSON.stringify({ folder: h.repo, argv: ["bash"], focus: false }));
    const ids = (): string[] => {
      const listed = JSON.parse(h.sh("run", "hc", "ls", "--json").out || "[]");
      return (Array.isArray(listed) ? listed : (listed.terminals ?? []))
        .map((t: { address?: string; id?: string }) => t.address ?? t.id)
        .filter(Boolean);
    };
    const terminals = await h.until(() => {
      const found = ids();
      return found.length >= 2 ? found : null;
    }, 20_000);
    if (!terminals) throw new Error("the second terminal never started");
    const [one, two] = terminals as [string, string];
    const focus = (terminal: string) =>
      h.sh("app", "do", "pane.focus", JSON.stringify({ terminal }));
    // A terminal's text with its rows joined: a long line wraps.
    const screen = (terminal: string) => h.read(terminal).replace(/\s+$/gm, "");
    // A line longer than the terminal is wide wraps, so what is compared has no white space.
    const squash = (words: string) => words.replace(/\s+/g, "");
    const joined = (terminal: string) => squash(screen(terminal));

    for (let round = 0; round < 10; round++) {
      const into = round % 2 === 0 ? one : two;
      const other = into === one ? two : one;
      focus(into);
      await pause(400);
      h.setClipboard(`someone else's text ${round}`);
      await pause(300);
      let text: string;
      if (round < 5) {
        // A report pressed in its list, then the reader's paste button.
        if (round === 0) expect(await h.showTab("reports")).toBe(true);
        else h.click(h.tab("reports"));
        h.click(h.row(round));
        await pause(1000);
        h.click(pasteButton());
        text = `${REPORTS[round]!.includes(" ") ? `'.agents/store/${REPORTS[round]}'` : `.agents/store/${REPORTS[round]}`}`;
      } else {
        // The plan's status page, and Answer on one question after another.
        if (round === 5) expect(await h.showTab("plans", { plans: 1 })).toBe(true);
        else h.click(h.tab("plans", { plans: 1 }));
        h.click(h.row(0, 2 * 38 + 30));
        await pause(1000);
        focus(into);
        await pause(400);
        const buttons = answerButtons();
        expect(buttons.length, "an Answer button per question").toBe(5);
        h.click(buttons[round - 5]!);
        // These terminals run a shell, no agent: one line, so that nothing in it can be an Enter.
        text = answered(round - 5).join(" ");
      }
      expect(
        await h.until(() => joined(into).includes(squash(text)), 5000),
        `round ${round}: ${text} in ${into}:\n${screen(into)}`,
      ).toBe(true);
      expect(joined(other), `round ${round}: nothing in ${other}`).not.toContain(squash(text));
      expect(screen(into)).not.toMatch(/pwned\n|command not found|Permission denied|No such file/);
      // The clipboard keeps what was pasted.
      expect(h.clipboard()).toContain(text.split("\n")[0]!);
      // The prompt is thrown away, unsubmitted, for the next round.
      h.key("-M", "ctrl", "c", "-m", "ctrl");
      await pause(300);
      h.key("-M", "ctrl", "l", "-m", "ctrl");
      await pause(300);
    }

    // A terminal that reports itself an agent gets the question as it is, in lines.
    const agent =
      "printf '\\033]7501;state=idle:app=claude-code\\033\\\\'; exec bash --norc --noprofile";
    h.sh(
      "app",
      "do",
      "tab.new",
      JSON.stringify({ folder: h.repo, argv: ["sh", "-c", agent], focus: true }),
    );
    await pause(1500);
    const three = ids().find((id) => id !== one && id !== two);
    if (!three) throw new Error("the agent's terminal never started");
    // The last round's "Pasted into" line goes by itself, and the buttons move up when it does.
    await pause(SAID_FOR + 500);
    h.click(answerButtons()[0]!);
    expect(
      await h.until(() => screen(three).includes(answered(0).join("\n")), 5000),
      `in the agent's terminal:\n${screen(three)}`,
    ).toBe(true);
    expect(h.clipboard()).toContain(answered(0).join("\n"));
    expect(h.status().errors).toEqual([]);
  }, 300_000);
});
