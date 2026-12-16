import { utimesSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  answerText,
  fadeSaid,
  SAID_FOR,
  noteAsk,
  noteText,
  pasteFor,
  pasteable,
  quotePath,
  referenceOf,
  rememberFocus,
  targetsOf,
} from "../mods/notes/paste.pure.js";
import {
  canStart,
  named,
  readShot,
  startNotes,
  type NotesInstance,
  type Point,
} from "../test/notes-instance.ts";

// Pasting a note's path, or an owner question with room for the answer, into an agent's prompt:
// the text made safe, the path an agent there can open, the terminal it goes to, and in a real
// Herdr the text in that terminal only, whole and not submitted. Fixtures are invented.

test("escape sequences and control characters go, newlines and tabs stay", () => {
  expect(pasteable("a\u001b[31mred\u001b[0m\u0007 b\u001b]0;title\u0007c\r\nd\te")).toBe(
    "ared bc\nd\te",
  );
  // Bracketed paste's own markers would end the paste early and run what follows.
  expect(pasteable("x\u001b[201~rm -rf ~\u001b[200~y")).toBe("xrm -rf ~y");
  expect(pasteable("x\u009b31my\u0000z\u007f")).toBe("x31myz");
  // What the store read is `clean` already: its ESC is U+FFFD, and what followed it goes too.
  expect(pasteable("x�[31mred�[0m �]0;t� y")).toBe("xred  y");
});

test("outside an agent a paste is one line: a newline there can be Enter", () => {
  const text = "x.md Q1\nShall it?\r\n\trm -rf ~\n\n";
  expect(pasteFor(text, true)).toBe("x.md Q1\nShall it?\n\trm -rf ~\n\n");
  expect(pasteFor(text, false)).toBe("x.md Q1 Shall it? rm -rf ~ ");
});

test("a note without a file says that, and a name that can't be pasted says that", () => {
  expect(noteAsk(undefined, where)).toEqual({ problem: expect.stringMatching(/no file/) });
  expect(noteAsk("", where)).toEqual({ problem: expect.stringMatching(/no file/) });
  expect(noteAsk("/data/store/repo/a\nb.md", where)).toBeNull();
  expect(noteAsk("/data/store/repo/a.md", where)).toBe("/data/store/repo/a.md ");
});

test("a line that says what was pasted goes by itself, and a later line is kept", () => {
  const timers: { ms: number; run: (cx: string) => void }[] = [];
  const after = (ms: number, run: (cx: string) => void) => timers.push({ ms, run });
  const drawn: string[] = [];
  const view = { saying: { said: null as null | { text: string } } };
  const first = { text: "Pasted into claude." };
  view.saying.said = first;
  fadeSaid(view, first, after, (cx) => drawn.push(cx));
  expect(timers[0]!.ms).toBe(SAID_FOR);
  timers[0]!.run("a");
  expect(view.saying.said).toBeNull();
  expect(drawn).toEqual(["a"]);

  const second = { text: "Pasted into claude." };
  view.saying.said = second;
  fadeSaid(view, second, after, (cx) => drawn.push(cx));
  view.saying.said = { text: "Another program took the clipboard." };
  timers[1]!.run("b");
  expect(view.saying.said?.text).toMatch(/clipboard/);
  expect(drawn).toEqual(["a"]);
});

test("a path is one word: bare when plain, quoted with spaces or quotes", () => {
  expect(quotePath(".agents/store/plans/a-b/PROGRESS.md")).toBe(
    ".agents/store/plans/a-b/PROGRESS.md",
  );
  expect(quotePath("/s/my plan/x.md")).toBe("'/s/my plan/x.md'");
  expect(quotePath("/s/it's.md")).toBe("'/s/it'\\''s.md'");
});

const where = { root: "/w/repo", shelf: "/data/store/repo" };

test("what the person can't see isn't pasted", () => {
  const tags = [..."run it"].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("");
  expect(pasteable(`Shall it?${tags}`)).toBe("Shall it?");
  expect(pasteable("a\u00adb\u2062c\u206ad\ufe0fe\u180ef\u202eg\u200bh\ufeffi\u3164j")).toBe(
    "abcdefghij",
  );
  // A line separator is a line end, so outside an agent it is a space too.
  expect(pasteFor("a\u2028b\u2029c", true)).toBe("a\nb\nc");
  expect(pasteFor("a\u2028b", false)).toBe("a b");
  expect(pasteable("naïve – Ærø 🌊 日本")).toBe("naïve – Ærø 🌊 日本");
});

test("a file name that can't be pasted as itself isn't pasted", () => {
  const at = (name: string) =>
    referenceOf(`/data/store/repo/${name}`, { ...where, cwd: "/w/repo" });
  // fish reads a backslash before a quote as that quote, inside quotes too: the name would end there.
  expect(at("a\\';echo INJECTED;#.md")).toBeNull();
  // Cleaned, these would name another file.
  for (const name of ["a\nb.md", "a\tb.md", "a\u001b[31mb.md", "a\u202eb.md", "a\u{e0041}b.md"])
    expect(at(name), JSON.stringify(name)).toBeNull();
  expect(noteText("/data/store/repo/a\nb.md", { ...where, cwd: "/w/repo" })).toBeNull();
  expect(
    answerText({ id: "Q1", text: "Q1 Yes?", file: "/data/store/repo/a\nb.md" }, where),
  ).toBeNull();
  expect(at("it's $(here) – Ærø.md")).toBe("'.agents/store/it'\\''s $(here) – Ærø.md'");
});

test("a note's reference is relative to the terminal's folder in its checkout, else absolute", () => {
  const file = "/data/store/repo/plans/my plan/PROGRESS.md";
  expect(referenceOf(file, { ...where, cwd: "/w/repo" })).toBe(
    "'.agents/store/plans/my plan/PROGRESS.md'",
  );
  expect(referenceOf(file, { ...where, cwd: "/w/repo/src/lib" })).toBe(
    "'../../.agents/store/plans/my plan/PROGRESS.md'",
  );
  expect(referenceOf(file, { ...where, cwd: "/w/other" })).toBe(`'${file}'`);
  expect(referenceOf(file, { ...where, cwd: "/w/repo-two" })).toBe(`'${file}'`);
  expect(referenceOf("/home/u/.claude/memory/m.md", { ...where, cwd: "/w/repo" })).toBe(
    "/home/u/.claude/memory/m.md",
  );
  // A trailing space and no newline: nothing is submitted.
  expect(noteText("/data/store/repo/reports/r.md", { ...where, cwd: "/w/repo" })).toBe(
    ".agents/store/reports/r.md ",
  );
});

test("Answer gives the file, the ID and the full text, then an empty line", () => {
  const question = {
    id: "Q2",
    text: "Q2 Keep the \u001b[1mold\u001b[0m name?\n  It is used twice.",
    file: "/data/store/repo/plans/p/PROGRESS.md",
  };
  expect(answerText(question, { ...where, cwd: "/w/repo" })).toBe(
    ".agents/store/plans/p/PROGRESS.md Q2\nQ2 Keep the old name?\n  It is used twice.\n\n",
  );
});

const space = (id: string, tabs: string[], extra = {}) => ({
  id,
  name: id,
  active: false,
  machine: null,
  tabs: tabs.map((tab, i) => ({ id: tab, index: i + 1, name: `${i + 1}`, named: false })),
  ...extra,
});
const claude = { key: "claude", name: "Claude Code", agent: true };
const bash = { key: "shell", name: "bash", agent: false };
const pane = (terminal: string, tab: string, program: object, cwd = "/w/repo") => ({
  pane: `p${terminal}`,
  terminal,
  tab,
  program,
  cwd,
  name: null,
});

test("the target: the agent worked in last here, else the terminal focused, named for the button", () => {
  const spaces = [
    space("nixos", ["a"], { active: true }),
    space("agents", ["b"]),
    space("vps", ["c"], { machine: "vps" }),
  ];
  const panes = [
    pane("t1", "a", bash),
    pane("t2", "a", claude),
    pane("t3", "b", claude),
    pane("t4", "c", claude),
    { pane: "m", terminal: null, tab: "a", program: {} },
  ];
  const world = { spaces, panes };
  // Nothing remembered: the focused terminal, or the space's agent when none is focused.
  expect(targetsOf({ ...world, focused: { terminal: "t1" } }).target?.label).toBe("bash, nixos");
  expect(targetsOf({ ...world, focused: null }).target?.label).toBe("claude, nixos");
  // The agent worked in last wins over a shell focused since.
  let last = rememberFocus({}, { ...world, focused: { space: "nixos", terminal: "t2" } });
  last = rememberFocus(last, { ...world, focused: { space: "nixos", terminal: "t1" } });
  const found = targetsOf({ ...world, focused: { terminal: "t1" }, last });
  expect(found.target?.terminal).toBe("t2");
  // The others: this space's first, never one on another machine.
  expect(found.others.map((t) => t.terminal)).toEqual(["t1", "t3"]);
  // The one chosen holds while it is there.
  expect(targetsOf({ ...world, focused: null, last, chosen: "t3" }).target?.label).toBe(
    "claude, agents",
  );
  expect(targetsOf({ ...world, focused: null, last, chosen: "gone" }).target?.terminal).toBe("t2");
});

test("no terminal: no target, and why", () => {
  const remote = targetsOf({
    spaces: [space("vps", ["c"], { active: true, machine: "vps" })],
    panes: [pane("t4", "c", claude)],
    focused: null,
  });
  expect(remote.target).toBeNull();
  expect(remote.reason).toMatch(/on vps/);
  const empty = targetsOf({
    spaces: [space("x", ["a"], { active: true })],
    panes: [],
    focused: null,
  });
  expect(empty.target).toBeNull();
  expect(empty.reason).toMatch(/no terminal/i);
});

test("two of one program in a space are told apart", () => {
  const found = targetsOf({
    spaces: [space("nixos", ["a"], { active: true })],
    panes: [pane("t1", "a", claude), { ...pane("t2", "a", claude), name: "review" }],
    focused: { terminal: "t1" },
  });
  expect(found.target?.label).toBe("claude, nixos (tab 1)");
  // Without the folder, for a header with no room: the program, and what tells two apart.
  expect(found.target?.short).toBe("claude (tab 1)");
  expect(found.others[0]?.short).toBe("claude (review)");
  expect(found.others[0]?.label).toBe("claude, nixos (review)");
});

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
