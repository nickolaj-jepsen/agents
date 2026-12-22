import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findText, gridLines, region, type Pattern, type Region } from "@agents/testkit/screen.ts";
import { scenarios, type Scenario, type Step } from "@agents/testkit/scenario.ts";
import type { Session } from "@agents/testkit/session.ts";
import { RUN_DIR } from "@agents/testkit/setup.ts";
import { fixtureScenarios, says } from "./fixture.ts";

const keys = (...names: string[]): Step[] => names.map((press) => ({ press }));
const ask: Step[] = [{ type: "ask" }, { press: "Enter" }];
const answer: Step[] = [{ type: "/answer" }, { press: "Enter" }];
// `/answer` brings the card with the keyboard into view: wait for its heading, or a tall card is
// snapped while it still scrolls.
const round: Step[] = [...ask, { wait: /(?:^|\s)Q?1\/\d/ }, ...answer, { wait: /▎ ❯ \S+ {2}/ }];
// Claude keeps the transcript pinned to its end until something scrolls it, and the card's own
// scrolls (the mod's, after a pick or a save, and its reveal on `/answer`) let go of it. A card
// that fits at the scenario's size but is taller than the transcript at 70x24 was then snapshotted
// at its start or at its end by whichever scroll came last, which a loaded machine decides. The
// snapshots of the screens whose card fills the narrow screen hold the transcript's end, and their
// steps end there, at 70x24 itself: neither a resize having kept the transcript's place nor the
// moment the start-up hint goes decides the frame.
/** Pins the transcript to its end at 70x24, and again whenever it moves after that. */
const ended: Step[] = [{ resize: [70, 24] }, pinEnd()];

/** The same, once the start-up hint is out of the way: it moves the whole layout when it goes. */
const pinned: Step[] = [{ wait: /\/effort/, gone: true }, ...ended];

/**
 * Waits until the screen's text and `target`'s row have both held still for `quiet` ms; a scroll
 * leaves the text's characters alone while it moves every row of them, so the text alone is not
 * enough. Answers where the target is now.
 */
async function holdStill(session: Session, target: Pattern, quiet: number) {
  const look = async () => {
    const grid = await session.term.grid();
    return { text: gridLines(grid).join("\n"), y: findText(grid, target)[0]?.y };
  };
  const began = Date.now();
  let last = await look();
  let since = Date.now();
  while (Date.now() - since < quiet) {
    if (Date.now() - began > 20_000)
      throw new Error(`${String(target)} never held still; screen:\n${last.text}`);
    await new Promise((done) => setTimeout(done, 200));
    const now = await look();
    if (now.y === undefined || now.y !== last.y || now.text !== last.text) since = Date.now();
    last = now;
  }
  return last.y;
}

/** Pins the transcript to its end, and again if a late scroll lets go of it. */
function pinEnd(quiet = 2500): Step {
  return {
    run: async (session) => {
      for (let attempt = 0; attempt < 8; attempt++) {
        await session.press(["Ctrl+End"], { settle: false });
        const began = Date.now();
        let last = gridLines(await session.term.grid()).join("\n");
        while (Date.now() - began < quiet) {
          await new Promise((done) => setTimeout(done, 200));
          const now = gridLines(await session.term.grid()).join("\n");
          if (now !== last) break;
          last = now;
        }
        if (Date.now() - began >= quiet) return;
      }
      throw new Error("the transcript kept scrolling after Ctrl+End");
    },
  };
}

/**
 * Clicks a card's row, and clicks it again where it has moved to if a scroll came between the
 * click and what it makes. The mouse lands where the text was when the screen was read, and
 * Claude's scroll as a turn's message lands, or the mod's reveal, can arrive after that read: the
 * click then picks the row above. A click that changed nothing, with its row where it was, is the
 * product's: this leaves it to the `wait` that follows, which reports the screen.
 */
const clickCard = (target: Pattern, until: Pattern): Step => ({
  run: async (session) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = await holdStill(session, target, 1500);
      // Not on screen: the `wait` that follows says so with the screen it saw.
      if (before === undefined) return;
      await session.click(target, 1, { settle: false });
      try {
        await session.wait(until, { timeout: 3000 });
        return;
      } catch {
        if ((await findText(await session.term.grid(), target)[0]?.y) === before) return;
      }
    }
  },
});

/** The driver has no wheel call: an SGR mouse report, button 64 (up), at a cell. */
const wheelUp = (x: number, y: number, times: number): Step => ({
  run: async (s) => {
    for (let i = 0; i < times; i++) {
      await s.term.write(`\x1b[<64;${x};${y}M`);
      await new Promise((r) => setTimeout(r, 150));
    }
  },
});

/** Quits Claude as a person does, and starts it again on the same conversation. */
const resume: Step = {
  run: async (session) => {
    await session.type("/exit", { settle: false });
    await session.press(["Enter"]);
    await session.relaunch(["--continue"]);
  },
};

const turn = (fixture: string): Scenario["start"] => ({
  hermetic: true,
  plugins: ["answer"],
  args: ["--model", "haiku"],
  turns: [...says(fixture), { text: "Reply received." }],
});

// One paragraph: continuation rows must come from wrapping, not explicit line breaks.
const longDraft =
  "東京と大阪のデータベースを確認してから切り替えます。 Keep the hosted instance until the migration is finished; " +
  "then rotate its credentials. The editor needs to wrap before the hint, even in a very wide terminal. " +
  "After verifying the restored checksums and confirming that the new read endpoints are stable, switch traffic.";

const expectPrompt = (want: string) => async (session: Session) => {
  const rows = (await session.text()).split("\n");
  const start = rows.map((row) => row.startsWith("❯")).lastIndexOf(true);
  const end = rows.findIndex((row, i) => i > start && /^─+$/.test(row.trimEnd()));
  const got = rows
    .slice(start, end < 0 ? undefined : end)
    .map((row) => row.slice(2).trimEnd())
    .join("\n")
    .trim();
  if (got !== want)
    throw new Error(`Expected prompt ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};

/** Two PNGs of one pixel, a red and a blue one: what each pasted image became is told by its bytes. */
const PIXELS = {
  "red.png":
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "blue.png":
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC",
};

const filesToName: NonNullable<Scenario["setup"]> = (ctx) => {
  ctx.write("notes-file.md", "remember the blue door\n");
  for (const [name, data] of Object.entries(PIXELS))
    writeFileSync(join(ctx.cwd, name), Buffer.from(data, "base64"));
};

/** Pastes an image as a terminal does a file dropped on it: by its path. */
const pasteImage = (name: keyof typeof PIXELS, shown: string): Step[] => [
  { run: (session) => session.paste(join(session.cwd, name)) },
  { wait: shown },
];

/** The images saved with an answer, by name, are these, byte for byte. */
const expectSaved =
  (...names: (keyof typeof PIXELS)[]) =>
  async (session: Session) => {
    const folder = readdirSync(session.runDir).find((name) => name.startsWith("claude-answer-"));
    const files = folder ? readdirSync(join(session.runDir, folder)).sort() : [];
    const got = files.map((file) =>
      readFileSync(join(session.runDir, folder ?? "", file)).toString("base64"),
    );
    if (got.join() !== names.map((name) => PIXELS[name]).join())
      throw new Error(`Expected ${names.join(", ")} saved, got ${files.join(", ") || "none"}`);
  };

/**
 * The cards on screen down to the control bar, from row 1: once the cards fill the screen,
 * Claude Code pins the prompt over row 0 on some runs and not on others.
 */
const CARDS: Region = (grid) => {
  const found = region.rows(
    /[▎│╭]/,
    /^(?:Q?\d+(?:\/\d+)?|Review|Answer to|Note on|Ask about) .*\[-\]/,
  )(grid.slice(1));
  return found && { ...found, y: found.y + 1 };
};

/** Every fixture without a scenario of its own, to look at: `drive live answer <fixture>`. */
const withFixtures = (own: Record<string, Scenario>): Record<string, Scenario> => ({
  ...own,
  ...fixtureScenarios("claude", Object.keys(own), (name) => turn(name)),
});

export default scenarios({
  plugin: "answer",
  harness: "claude",
  region: CARDS,
  scenarios: withFixtures({
    open: {
      about: "/answer brings the first transcript card into view",
      start: turn("two-q"),
      size: [96, 34],
      steps: [...round, { wait: /❯\s+Q1\s+Use SQLite/ }, ...pinned],
    },
    closing: {
      about: "what the message says after its last question is drawn after the cards",
      start: turn("closing"),
      size: [96, 34],
      steps: [
        ...ask,
        { wait: "shared understanding" },
        { wait: "write the plan to the notes" },
        ...ended,
      ],
    },
    menu: {
      about: "a list of alternatives is one card whose rows keep the list's numbers",
      start: turn("menu"),
      size: [96, 34],
      steps: [...ask, { wait: "Which do you want?" }, { wait: /1 ○ Accept it/ }],
    },
    lone: {
      about: "one question with lettered options is one card, not a round",
      start: turn("lone"),
      size: [96, 34],
      steps: [...ask, { wait: "where the cache lives" }, { wait: /B\s+.*On disk/ }],
    },
    revisited: {
      about:
        "a question come back to, an option that is only its letter, and numbered questions under the last one are all cards",
      start: turn("revisited"),
      size: [96, 44],
      steps: [
        ...ask,
        { wait: /Q3\s+Who holds the spare key/ },
        { wait: /2\s+Is the slab still sound/ },
        ...ended,
      ],
    },
    picked: {
      from: "open",
      about: "a click picks in place and the focused bar changes questions with j and k",
      steps: [
        { click: "B ○ Postgres" },
        { wait: "B ● Postgres" },
        ...keys("Alt+a", "j"),
        { wait: /❯\s+Q2\s+Add caching/ },
        { press: "k" },
        { wait: /❯\s+Q1\s+Use SQLite/ },
      ],
    },
    resumed: {
      from: "open",
      about: "quit and resumed, the round is back with its answer, and the keys go to it again",
      fresh: true,
      test: "steps",
      steps: [
        { click: "B ○ Postgres" },
        { wait: "B ● Postgres" },
        resume,
        { wait: "1 of 2 answered" },
        { wait: "Q1/2" },
        ...answer,
        { wait: /❯\s+Q1\s+Use SQLite/ },
        { wait: "B ● Postgres" },
        ...keys("Alt+a", "j"),
        { wait: /❯\s+Q2\s+Add caching/ },
      ],
    },
    "note-kept": {
      from: "picked",
      about: "a note of two lines typed in the prompt is saved on the question it was opened from",
      steps: [
        { press: "n" },
        { wait: "Note on Q1" },
        { type: "Keep the hosted instance." },
        { press: "Shift+Enter" },
        { type: "Rotate its credentials first." },
        { press: "Enter" },
        // The note showed as it was typed: the row's Save going proves the save.
        { wait: "Note on Q1", gone: true },
        { wait: "Q1/2" },
        { wait: "Rotate its credentials first." },
      ],
    },
    "keys-after-write": {
      from: "open",
      about: "after a field opened with a key the cards have the keys again, until Escape",
      test: "steps",
      steps: [
        ...keys("Alt+a", "n"),
        { wait: "Note on Q1" },
        { type: "keep the flag" },
        { press: "Enter" },
        { wait: /^Q1\/2 .*esc prompt/m },
        { press: "j" },
        { wait: /^Q2\/2 .*esc prompt/m },
        { press: "c" },
        { wait: "Answer to Q2" },
        { type: "only on main" },
        // Cancelled, the keys come back too.
        { press: "Escape" },
        { wait: /^Q2\/2 .*esc prompt/m },
        { press: "b" },
        { wait: "B ● No" },
        { run: expectPrompt("") },
        { press: "Escape" },
        { wait: "alt+a for the keys" },
        { type: "just a message" },
        { run: expectPrompt("just a message") },
        { wait: "B ● No" },
      ],
    },
    "typed-after-write": {
      from: "open",
      about: "words typed or pasted in the prompt take the keys back from the cards",
      test: "steps",
      steps: [
        ...keys("Alt+a", "n"),
        { wait: "Note on Q1" },
        { type: "keep the flag" },
        { press: "Enter" },
        { wait: /^Q1\/2 .*esc prompt/m },
        { paste: "We should discuss this first." },
        { wait: "alt+a for the keys" },
        { press: "Enter" },
        { wait: "Reply received." },
        { run: expectPrompt("") },
      ],
    },
    "write-only": {
      about: "Enter opens a question's only row, saves it, and then fills the prompt",
      test: "steps",
      start: turn("numbered"),
      size: [96, 34],
      steps: [
        ...round,
        { press: "Alt+a" },
        { wait: "enter write" },
        { press: "Enter" },
        { wait: /^Answer to 1/m },
        { type: "Yes, one repo" },
        { press: "Enter" },
        { wait: /^1\/2 .*enter fill/m },
        { press: "j" },
        { wait: /^2\/2 .*enter write/m },
        { press: "Enter" },
        { wait: /^Answer to 2/m },
        { type: "MIT" },
        { press: "Enter" },
        { wait: /^2\/2 .*enter fill/m },
        { press: "Enter" },
        { run: expectPrompt("1: Yes, one repo\n2: MIT") },
        { wait: "alt+a for the keys" },
      ],
    },
    files: {
      about: "Enter takes a file from the list, and the reply attaches it, by Send too",
      test: "steps",
      setup: filesToName,
      start: turn("two-q"),
      size: [96, 34],
      steps: [
        ...round,
        ...keys("Alt+a", "n"),
        { wait: "Note on Q1" },
        { type: "see @notes" },
        { wait: "+ notes-file.md" },
        { press: "Enter" },
        { wait: "❯ + notes-file.md" },
        { press: "Enter" },
        { wait: /^❯\s*see @notes-file\.md/m },
        { press: "Enter" },
        { wait: /^Q1\/2 .*esc prompt/m },
        { wait: "Note: see @notes-file.md" },
        ...keys("r", "s"),
        { wait: /^❯\s*Q1: no answer yet/m },
        { press: "Enter" },
        { wait: "Read notes-file.md" },
        { wait: "Reply received." },
      ],
    },
    "pasted-images": {
      about:
        "images pasted in a note are saved as files, each where it was, and sent with the reply",
      test: "steps",
      setup: filesToName,
      start: { ...turn("two-q"), env: { TMPDIR: RUN_DIR } },
      size: [140, 34],
      steps: [
        ...round,
        ...keys("Alt+a", "n"),
        { wait: "Note on Q1" },
        ...pasteImage("red.png", "[Image #1]"),
        // The second goes before the first, which the engine lists first all the same.
        { press: "Home" },
        ...pasteImage("blue.png", "[Image #2]"),
        { press: "End" },
        { type: ", as here" },
        { press: "Enter" },
        { wait: /^Q1\/2 .*esc prompt/m },
        { wait: /Note: @\S+-2\.png\s/ },
        { run: expectSaved("red.png", "blue.png") },
        { press: "Enter" },
        { wait: /^❯\s*Q1: no answer yet/m },
        { press: "Enter" },
        { wait: "Reply received." },
        { wait: /Read \S*-2\.png/ },
        { wait: /Read \S*-1\.png/ },
      ],
    },
    "enter-fill": {
      from: "picked",
      about: "Enter on a question fills the prompt; a click on its position does not",
      test: "steps",
      steps: [
        { click: "Q1/2" },
        { wait: /❯\s+Q1\s+Use SQLite/ },
        { run: expectPrompt("") },
        { press: "Enter" },
        { wait: /^❯\s*Q1: B$/m },
      ],
    },
    review: {
      from: "note-kept",
      about: "r reaches the closing row: the pointer on it, Fill suggested, the band's keys for it",
      // The closing row to the bar: the cards above it sit wherever the transcript scrolled.
      region: region.rows(/▎ ❯ 1 of 2 answered/, /^Review .*\[-\]/),
      steps: [
        ...keys("Alt+a", "r"),
        { wait: /❯ 1 of 2 answered\s+Fill prompt/ },
        { wait: "n note" },
      ],
    },
    "summary-fill": {
      from: "review",
      about: "a click on Fill prompt puts the reply in the prompt",
      region: region.rows(/^❯\s*Q1: B$/, /^─+$/),
      steps: [{ hover: "Fill prompt" }, { click: "Fill prompt" }, { wait: /^❯\s*Q1: B$/m }],
    },
    "fill-click": {
      from: "note-kept",
      about:
        "j reaches the closing row; clicking its Enter hint fills and keeps the composer draft",
      region: region.rows(/^❯\s*Q1: B$/, /^─+$/),
      steps: [
        { click: /^❯\s*$/ },
        { type: "draft to keep" },
        ...keys("Alt+a", "j"),
        { wait: "Q2/2" },
        { press: "j" },
        { wait: "❯ 1 of 2 answered" },
        { press: "k" },
        { wait: "Q2/2" },
        { press: "j" },
        { wait: "❯ 1 of 2 answered" },
        { click: "jk move" },
        { wait: "❯ 1 of 2 answered" },
        { click: "enter fill" },
        { wait: /^❯\s*Q1: B$/m },
        {
          run: expectPrompt(
            "Q1: B\n    Note: Keep the hosted instance.\n          Rotate its credentials first.\n\ndraft to keep",
          ),
        },
      ],
    },
    reopened: {
      from: "note-kept",
      about: "an unrelated message sets aside the draft for /answer",
      region: region.rows(/▎.*❯\s+Q1/, /Rotate its credentials first/),
      steps: [
        { click: /^❯\s*$/ },
        { type: "We should discuss this first." },
        { press: "Enter" },
        { wait: "Reply received." },
        // Let the toast disappear before /answer scrolls the card back into view.
        { wait: "1 answer set aside", gone: true },
        ...answer,
        { wait: /▎.*❯\s+Q1/ },
        { wait: "B ● Postgres" },
        { wait: "Rotate its credentials first." },
      ],
    },
    chord: {
      about: "ctrl+x q brings the first transcript card back into view, as /answer does",
      test: "steps",
      start: turn("two-q"),
      size: [96, 34],
      steps: [
        ...ask,
        { wait: /(?:^|\s)Q?1\/\d/ },
        { wait: /\/effort/, gone: true },
        { resize: [70, 12] },
        pinEnd(),
        { wait: /▎.*❯\s+Q1/, gone: true },
        { press: "Ctrl+x" },
        { press: "q" },
        { wait: /▎.*❯\s+Q1/ },
      ],
    },
    typed: {
      from: "open",
      about: "answers typed in the prompt fill the cards in, and the band says what Enter sends",
      steps: [
        { click: /^❯\s*$/ },
        { type: "1b but host it 2a" },
        { wait: "B ● Postgres" },
        { wait: "Note: but host it" },
        { wait: "Enter sends 2 of 2 answers" },
      ],
    },
    "typed-sent": {
      from: "typed",
      about: "typed answers go out as the reply, and the sent cards are back after a resume",
      fresh: true,
      test: "steps",
      steps: [
        { press: "Enter" },
        { wait: "Reply received." },
        { wait: "2 of 2 answered ✓ Sent" },
        { wait: /Q1: B/ },
        resume,
        { wait: "2 of 2 answered ✓ Sent" },
        // The last card: the first has scrolled off a narrow screen.
        { wait: "A ● Yes" },
      ],
    },
    "typed-keys": {
      from: "typed",
      about: "keys on the cards change the typed answers, and Enter in the prompt sends the cards'",
      fresh: true,
      test: "steps",
      steps: [
        { press: "Alt+a" },
        { wait: "Enter sends", gone: true },
        ...keys("j", "b"),
        { wait: "B ● No" },
        // The keyboard is still the cards'.
        { press: "k" },
        { wait: /❯\s+Q1\s+Use SQLite/ },
        { click: "1b but host it 2a" },
        { press: "Enter" },
        { wait: "2 of 2 answered ✓ Sent" },
        { wait: /^\s+Q2: B/m },
      ],
    },
    asking: {
      from: "picked",
      about: "? lends the prompt to a question about the card, shown on its own row",
      steps: [
        { press: "?" },
        { wait: "Ask about Q1" },
        { type: "what would Postgres cost to run?" },
        { wait: "Ask: what would Postgres cost to run?" },
      ],
    },
    asked: {
      from: "asking",
      about: "the question goes out as a message and the round still waits with its answers",
      test: "steps",
      steps: [
        { press: "Enter" },
        { wait: "About Q1: what would Postgres cost to run?" },
        { wait: "Reply received." },
        { wait: "Ask about Q1", gone: true },
        { wait: "1 of 2 answered" },
        { wait: "set aside", gone: true },
      ],
    },
    untouched: {
      from: "open",
      about: "a round nothing was answered in comes back with /answer after another message",
      test: "steps",
      steps: [
        { click: /^❯\s*$/ },
        { type: "Hold on a moment." },
        { press: "Enter" },
        { wait: "Reply received." },
        ...answer,
        { wait: /▎.*❯\s+Q1/ },
      ],
    },
    "take-rest": {
      about: "on the closing row one press takes every recommendation left",
      start: turn("recommended"),
      size: [96, 34],
      region: region.rows(/▎ ❯ \d of 3 answered/, /^Review .*\[-\]/),
      steps: [
        ...round,
        ...keys("Alt+a", "r"),
        { wait: /❯ 0 of 3 answered\s+Fill prompt\s+Take \d recommended/ },
        { press: "y" },
        { wait: /Take \d recommended/, gone: true },
        { wait: /❯ [1-3] of 3 answered/ },
      ],
    },
    "write-in": {
      from: "open",
      about: "a write-in becomes the active question's answer",
      steps: [
        { click: "C ○ Write your own answer" },
        { wait: /^Answer to Q1 +Save ↵/m },
        { type: "An embedded store" },
        { wait: "❯ C ○ An embedded store" },
        { press: "Enter" },
        { wait: /C ●\s+An embedded store/ },
        { wait: "Q1/2" },
        ...pinned,
      ],
    },
    writing: {
      from: "picked",
      about: "a long note typed in the prompt shows on its card, wrapped, as it is typed",
      extreme: true,
      // The row above the prompt and the prompt under it.
      region: region.rows(/^Note on Q1/, /^ *⏸/),
      steps: [
        { resize: [240, 60] },
        { press: "n" },
        { wait: "Note on Q1" },
        { type: longDraft },
        { wait: /▎ ❯ Note: 東京と大阪/ },
        { wait: /▎ .*switch traffic\./ },
        { resize: [70, 24] },
        { wait: /^Note on Q1 +Save ↵ +Cancel/m },
      ],
    },
    mirrored: {
      from: "open",
      about: "the card's row shows an answer while it is typed in the prompt, whose draft waits",
      steps: [
        { type: "draft to keep" },
        { click: "C ○ Write your own answer" },
        { wait: "Answer to Q1" },
        { type: "An embedded" },
        { wait: "❯ C ○ An embedded" },
        { type: " store" },
        { wait: "❯ C ○ An embedded store" },
        { run: expectPrompt("An embedded store") },
      ],
    },
    "mouse-note": {
      from: "open",
      about: "a click on the note lends it the prompt at once; a pasted note of lines is kept",
      steps: [
        { type: "draft to keep" },
        { click: "Add a note" },
        { wait: "Note on Q1" },
        { run: expectPrompt("") },
        { paste: "First line\nSecond line" },
        { wait: "❯ Note: First line" },
        { press: "Enter" },
        { wait: "Note on Q1", gone: true },
        { wait: "Second line" },
        { run: expectPrompt("draft to keep") },
        ...pinned,
      ],
    },
    "write-commands": {
      from: "open",
      about: "an answer that starts as a command or a shell line is an answer",
      test: "steps",
      steps: [
        { click: "C ○ Write your own answer" },
        { wait: "Answer to Q1" },
        { type: "/clear" },
        { press: "Enter" },
        { wait: "C ● /clear" },
        { click: "C ● /clear" },
        { wait: "Answer to Q1" },
        { press: "Ctrl+u" },
        { type: "!important" },
        { wait: "❯ C ● !important" },
        { press: "Enter" },
        { wait: "Answer to Q1", gone: true },
        { wait: "C ● !important" },
      ],
    },
    "write-burst": {
      from: "open",
      about: "an Enter that arrives in one read with the words saves them and sends nothing",
      test: "steps",
      steps: [
        { type: "draft to keep" },
        { click: "C ○ Write your own answer" },
        { wait: "Answer to Q1" },
        { run: async (session) => session.term.write("DuckDB\r") },
        { wait: "C ● DuckDB" },
        { wait: "Answer to Q1", gone: true },
        { run: expectPrompt("draft to keep") },
      ],
    },
    "write-vim": {
      about: "in vim mode Escape stays the prompt's: it leaves insert mode and keeps the answer",
      test: "steps",
      start: {
        ...turn("two-q"),
        args: ["--model", "haiku", "--settings", '{"editorMode":"vim"}'],
      },
      size: [96, 34],
      steps: [
        ...ask,
        { wait: "INSERT" },
        { click: "C ○ Write your own answer" },
        { wait: /^Answer to Q1 +Save ↵ +Cancel +Use SQLite/m },
        { type: "DuckDB" },
        { press: "Escape" },
        { wait: "INSERT", gone: true },
        { wait: "❯ C ○ DuckDB" },
        { press: "Enter" },
        { wait: "C ● DuckDB" },
      ],
    },
    "write-cancel": {
      from: "write-in",
      about: "Escape and Cancel keep the last saved answer and give the prompt its draft back",
      steps: [
        { click: /^❯\s*$/ },
        { type: "draft to keep" },
        ...keys("Alt+a", "c"),
        { wait: "Answer to Q1" },
        { type: " unsaved addition" },
        { wait: "An embedded store unsaved addition" },
        { press: "Escape" },
        { wait: "unsaved addition", gone: true },
        { wait: /C ●\s+An embedded store/ },
        { run: expectPrompt("draft to keep") },
        // Opened again, the prompt holds the saved answer, not what was cancelled.
        ...keys("Alt+a", "c"),
        { wait: "Answer to Q1" },
        { run: expectPrompt("An embedded store") },
        { click: "Cancel" },
        { wait: "Answer to Q1", gone: true },
        { run: expectPrompt("draft to keep") },
        ...keys("Alt+a", "j"),
        { wait: "Q2/2" },
        ...ended,
      ],
    },
    cleared: {
      from: "note-kept",
      about: "clear removes a picked option in place and leaves its note",
      region: region.rows(/▎.*❯\s+Q1/, /Rotate its credentials first/),
      steps: [
        { click: "B ● Postgres" },
        { wait: "B ○ Postgres" },
        { wait: "Q1/2" },
        { wait: "Rotate its credentials first." },
        // `note-kept`'s snapshots leave the transcript at its end, where a narrow screen has no
        // room for Q1's top; the bar's position brings the question into view.
        { click: "Q1/2" },
        { wait: /❯\s+Q1/ },
      ],
    },
    "long-title": {
      about: "a title longer than the transcript's reading width",
      start: turn("long-title"),
      steps: [...round, ...ended],
      extreme: true,
    },
    "long-body": {
      about: "a tall card remains scrollable with a thin control bar",
      start: turn("long-body"),
      steps: round,
      extreme: true,
    },
    "long-option": {
      about: "long option labels and their detail wrap within the card",
      start: turn("long-option"),
      // Tall enough for the whole card at the narrow width: a card taller than the screen ends
      // up at a different scroll position from run to run once the terminal is resized.
      size: [70, 44],
      sizes: [
        [70, 44],
        [112, 32],
        [160, 45],
        [240, 60],
      ],
      steps: round,
    },
    "inline-markdown": {
      about: "an option's code, bold and link are set, and a click on its last line picks it",
      start: turn("inline-markdown"),
      steps: [...round, { click: "permanentRedirect()" }, { wait: /A ● A 200 response/ }, ...ended],
    },
    "wide-chars": {
      about: "CJK and emoji in titles and options",
      start: turn("wide-chars"),
      steps: round,
    },
    "table-code": {
      about: "a Markdown table and code block in a question body",
      start: turn("table-code"),
      steps: [...round, ...ended],
    },
    many: {
      about: "twelve questions and eight letter keys, including H",
      start: turn("many"),
      size: [96, 30],
      extreme: true,
      steps: [
        ...round,
        ...keys("Alt+a", "j"),
        { wait: "Q2/12" },
        { press: "j" },
        { wait: "Q3/12" },
        { resize: [70, 24] },
        { wait: /A–H pick.*I write.*n note.*r review.*keys here/ },
        { press: "h" },
        // Keep the narrow width but make the option visible when it falls below the fold.
        { resize: [70, 32] },
        { wait: "H ● Option H for 3" },
        { resize: [70, 24] },
        { press: "j" },
        { wait: "Q4/12" },
        { press: "x" },
        { press: "k" },
        { wait: /❯\s+Q3\s+Question number 3/ },
      ],
    },
    "many-review": {
      from: "many",
      about: "the closing row after twelve questions; k goes back to the last one",
      extreme: true,
      steps: [
        { press: "r" },
        { wait: /^Review\s+1\/12 answered.*jk move/m },
        { press: "k" },
        { wait: /❯\s+Q12\s+Question number 12/ },
        { press: "j" },
        { wait: "❯ 1 of 12 answered" },
        { resize: [70, 24] },
        ...ended,
      ],
    },
    "count-click": {
      from: "many-review",
      about: "a click on the closing row's count goes to the first question, at the round's top",
      steps: [
        { hover: "1 of 12 answered" },
        { click: "1 of 12 answered" },
        { wait: /❯\s+Q1\s+Question number 1/ },
        { wait: "Q1/12" },
      ],
    },
    scrolledBack: {
      about:
        "scrolled up the transcript, the band says a question waits below; a click jumps to it",
      start: turn("two-q"),
      size: [96, 30],
      steps: [
        ...round,
        wheelUp(40, 8, 12),
        { wait: "A question waits below" },
        { click: "A question waits below" },
        { wait: "A question waits below", gone: true },
        { wait: /Q1\/2 .*alt\+a for the keys/ },
      ],
    },
    numbered: {
      about: "questions with write-in answers only",
      start: turn("numbered"),
      steps: [...round, ...ended],
    },
    "recommend-no": {
      about: "a recommendation of No is a choice, not an affirmative answer",
      start: turn("recommend-no"),
      steps: [
        ...round,
        { click: "A ○ No. A plain reply is enough." },
        { wait: "A ● No. A plain reply is enough." },
      ],
    },
    several: {
      about:
        "where the recommendation names several, a click or a letter adds a row or takes it out",
      start: turn("several"),
      size: [96, 34],
      steps: [
        ...round,
        clickCard("A □ lint", "A ■ lint"),
        { wait: "A ■ lint" },
        clickCard("C □ tests", "C ■ tests"),
        { wait: "C ■ tests" },
        ...keys("Alt+a", "b", "a"),
        { wait: "B ■ types" },
        { wait: "A □ lint" },
      ],
    },
    recommended: {
      about: "recommendations and their rationale remain visible in the cards",
      start: turn("recommended"),
      steps: [...round, ...ended],
    },
    none: {
      about: "a turn ending without a round leaves nothing to answer",
      start: turn("none"),
      region: region.rows(/Done\. What changed/, /Tests pass/),
      // A toast: it is gone by the narrow size.
      steps: [
        ...ask,
        { wait: "Tests pass" },
        ...answer,
        { wait: "Nothing to answer", narrow: false },
      ],
    },
    picks: {
      about: "a numbered pick list is cards too, answered with the mouse",
      start: turn("picks"),
      size: [96, 34],
      steps: [
        ...ask,
        { wait: /❯\s+1\s+The default bar/ },
        clickCard(/B ○ Route to \/grill-me/, "B ● Route to /grill-me"),
        { wait: "B ● Route to /grill-me" },
        clickCard("C ○ Something else", "Answer to 2"),
        { wait: "Answer to 2" },
        { type: "Fold it into the funnel" },
        { press: "Enter" },
        { wait: /C ●\s+Fold it into the funnel/ },
      ],
    },
  }),
});
