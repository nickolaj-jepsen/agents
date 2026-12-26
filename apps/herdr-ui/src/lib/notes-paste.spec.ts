import { expect, test } from "vitest";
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
} from "../mods/notes/paste.pure.ts";

// Pasting a note's path, or an owner question with room for the answer, into an agent's prompt:
// the text made safe, the path an agent there can open, and the terminal it goes to. Live Herdr
// checks live in `src/e2e/notes-paste.e2e.ts`.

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
