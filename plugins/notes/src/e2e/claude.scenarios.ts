import { region, type Region } from "@agents/testkit/screen.ts";
import { barOn, scenarios, slashCommand } from "@agents/testkit/scenario.ts";
import {
  APPS,
  checkout,
  ENV,
  extreme,
  launched,
  outside,
  tracked,
  withLargeNote,
  withLongNote,
  withMemory,
  WRITTEN,
} from "./fixture.ts";

/**
 * `/notes`, once the menu offers it, then a space: the menu's fuzzy match can still have
 * `/release-notes` lit when Enter lands, and a command typed out whole is run as typed.
 */
const open = [slashCommand("notes", "List and read the notes"), { type: " " }, { press: "Enter" }];

/** The driver has no wheel call: an SGR mouse report, button 65 down, at a cell. */
const wheel = (x: number, y: number, times = 3) => ({
  run: async (s: { term: { write(data: string): unknown } }) => {
    for (let i = 0; i < times; i++) {
      await s.term.write(`\x1b[<65;${x};${y}M`);
      await new Promise((r) => setTimeout(r, 150));
    }
  },
});

/** The pane, beside the transcript or in a box above the prompt. */
const pane: Region = region.any(region.sidebar, region.box());

/** Waits until the list's one focus bar is on the row that reads `text`; with `not`, off it. */
const focusOn = (text: string, o: { not?: boolean } = {}) => barOn(pane, text, o);

/** From the band above the prompt down to the draft typed under it. */
const band: Region = region.rows(/Note written|notes written/, /a draft/);

/** A turn that writes one note under `.agents/store`, then says so. */
const WRITE_TURNS = [
  {
    text: "I'll write the plan down so the next session finds it.",
    toolCall: { name: "Write", arguments: { file_path: WRITTEN.path, content: WRITTEN.text } },
  },
  { text: "The plan is in .agents/store/plans/backoff.md." },
];

export default scenarios({
  plugin: "notes",
  harness: "claude",
  // Hermetic: its own config with this plugin alone, its stores in the run's own folder.
  start: {
    hermetic: true,
    plugins: ["notes"],
    turns: [],
    args: ["--model", "haiku"],
    env: ENV,
    ...APPS,
  },
  // Below 110 columns the pane is a box above the prompt, from 110 a column beside it; a note
  // read in the fullscreen layout has the whole window.
  region: region.any(region.sidebar, region.box(), region.full),
  scenarios: {
    list: {
      about:
        "/notes: notes under their folders, the newest first, ages at the right, artefacts counted beside their folder, a folder of artefacts alone, Claude Code's memory last",
      setup: withMemory,
      steps: [...open, { wait: "Close ×" }],
    },
    chord: {
      about: "ctrl+x n at the prompt opens the same pane /notes does",
      test: "steps",
      setup: withMemory,
      steps: [{ press: "Ctrl+x" }, { press: "n" }, { wait: "Close ×" }],
    },
    chordPane: {
      about: "ctrl+x n with the pane open opens the list again at its first row",
      test: "steps",
      from: "list",
      fresh: true,
      steps: [
        { press: "Down" },
        focusOn("hub/PLAN.md"),
        { press: "Ctrl+x" },
        { press: "n" },
        focusOn("hub/PLAN.md", { not: true }),
        // Gone because the list is back at its first row, not because the pane closed.
        focusOn("retry-after.md"),
      ],
    },
    moved: {
      about: "the arrows and j move the keyboard's row: that note's card is the one inverse bar",
      test: "steps",
      from: "list",
      fresh: true,
      steps: [
        { press: "Down" },
        focusOn("hub/PLAN.md"),
        { press: "j" },
        focusOn("sync-latency.html"),
      ],
    },
    empty: {
      about: "/notes in a checkout whose store holds nothing yet",
      setup: checkout,
      steps: [...open, { wait: "No notes yet" }],
    },
    outside: {
      about: "/notes in a folder in no git repository: no store, and nothing made",
      test: "steps",
      setup: outside,
      steps: [...open, { wait: "no git repository" }],
    },
    tracked: {
      about:
        "a .agents/store that git tracks: left alone, a notice over the list, its notes listed",
      setup: tracked,
      steps: [...open, { wait: "kept.md" }],
    },
    extreme: {
      about:
        "more notes than fit, a long nested path, wide characters, a folder of 40 artefacts; the window counts what it hides",
      setup: extreme,
      steps: [...open, { wait: "Close ×" }],
      extreme: true,
    },
    reader: {
      about:
        "Enter on a long Markdown note: its path, its folder and age on the rule, its text as prose",
      setup: withLongNote,
      steps: [...open, { wait: "retry-after.md" }, { press: "Enter" }, { wait: "Back ↵" }],
    },
    readerScrolled: {
      about: "the arrows scroll the reader, which says how many rows are above and below",
      from: "reader",
      sizes: [[160, 45]],
      fresh: true,
      steps: [{ press: Array(12).fill("Down") }, { wait: "↑ 12 more" }],
    },
    readerLetters: {
      about:
        "j and k scroll a docked reader as the arrows do: handed to the engine's scroll, not typed into the prompt",
      test: "steps",
      setup: withLongNote,
      sizes: [[160, 45]],
      start: { env: { ...ENV, CLAUDE_CODE_NO_FLICKER: "0" } },
      steps: [
        ...open,
        { wait: "retry-after.md" },
        { press: "Enter" },
        { wait: "Back ↵" },
        { press: "j" },
        { press: "j" },
        { wait: "↑ 2 more" },
        { press: "k" },
        { wait: "↑ 1 more" },
      ],
    },
    readerWheel: {
      about: "the wheel over the reader scrolls it",
      from: "reader",
      sizes: [[160, 45]],
      fresh: true,
      steps: [wheel(130, 12), { wait: "↑ 3 more · ↓ 72 more" }],
    },
    readerBack: {
      about: "Escape in the reader goes back to the list at the same row; the pane stays",
      test: "steps",
      from: "list",
      fresh: true,
      steps: [
        { press: "Down" },
        focusOn("hub/PLAN.md"),
        { press: "Enter" },
        { wait: "Back ↵" },
        { press: "Escape" },
        focusOn("hub/PLAN.md"),
        // The pane keeps the keyboard after the refused close: the next key moves its row.
        { wait: "Keys here", gone: true },
        { press: "Down" },
        focusOn("sync-latency.html"),
      ],
    },
    readerFull: {
      about:
        "in the fullscreen layout Enter on a note reads it in the whole window; the docked list was beside the transcript",
      from: "list",
      sizes: [[160, 45]],
      fresh: true,
      steps: [
        { press: "Down" },
        focusOn("hub/PLAN.md"),
        { press: "Enter" },
        // The engine's row over a full pane: the plugin's name and the way out.
        { wait: /notes Notes .*esc to close/i },
        { wait: "Back ↵" },
      ],
    },
    readerDocked: {
      about:
        "outside the fullscreen layout a note read stays in the docked pane, whose Close is its own",
      from: "list",
      sizes: [[160, 45]],
      fresh: true,
      start: { env: { ...ENV, CLAUDE_CODE_NO_FLICKER: "0" } },
      // The classic frame is taller than 45 rows, so how far the banner scrolls depends on how the
      // pane's first frames coalesce; the resize pair forces one full redraw, which settles it.
      steps: [
        { press: "Down" },
        focusOn("hub/PLAN.md"),
        { press: "Enter" },
        { wait: "Back ↵" },
        { resize: [160, 44] },
        { resize: [160, 45] },
        { wait: "Back ↵" },
      ],
    },
    readerFullBack: {
      about:
        "Escape in the full reader docks the list again at the same row, which keeps the keyboard",
      test: "steps",
      from: "readerFull",
      fresh: true,
      steps: [
        { press: "Escape" },
        focusOn("hub/PLAN.md"),
        { wait: "Claude Code v" },
        { wait: "Keys here", gone: true },
        { press: "Down" },
        focusOn("sync-latency.html"),
      ],
    },
    large: {
      about: "a note over 256 KiB is not read in the pane: the reader says so and lights Open",
      setup: withLargeNote,
      steps: [...open, { wait: "sync-run.md" }, { press: "Enter" }, { wait: "too large" }],
    },
    opened: {
      about: "o hands the note to VS Code (a stand-in), and Enter on an HTML note to the browser",
      from: "list",
      sizes: [[160, 45]],
      fresh: true,
      steps: [
        { press: "o" },
        {
          run: (s) =>
            launched(s.runDir, /^code --reuse-window --goto .*\/plans\/retry-after\.md$/m),
        },
        { click: "sync-latency.html" },
        { run: (s) => launched(s.runDir, /^xdg-open file:\/\/.*\/reports\/sync-latency\.html$/m) },
      ],
    },
    clicked: {
      about: "a click on a row reads it",
      from: "list",
      sizes: [[160, 45]],
      fresh: true,
      steps: [{ click: "rate-limits.md" }, { wait: "120 a minute per key" }],
    },
    band: {
      about: "a turn wrote a note: the line above the prompt names it, a draft typed under it",
      setup: checkout,
      start: { turns: WRITE_TURNS },
      region: band,
      steps: [
        { type: "write the plan down" },
        { press: "Enter" },
        // The link leads outside the working folder, so Claude Code asks before the write.
        { wait: "Do you want to create backoff.md?", timeout: 30_000 },
        { press: "Enter" },
        { wait: "Note written: plans/backoff.md", timeout: 30_000 },
        { type: "a draft" },
      ],
    },
    bandKeys: {
      about:
        "into the band and Tab: Dismiss alone is marked, in the band's own bold, with no inverted ring on it",
      from: "band",
      steps: [{ press: "Alt+a" }, { press: "Tab" }, { sleep: 500 }],
    },
    bandAtOnce: {
      about:
        "into the band, then Tab and Enter read at once: Enter presses Dismiss, where the Tab moved the focus",
      from: "band",
      test: "steps",
      steps: [
        { press: "Alt+a" },
        // One write, so Claude Code reads both in one chunk and raises no `ui.key` for either.
        { run: (s) => s.term.write("\t\r") },
        { wait: "Note written", gone: true },
      ],
    },
    bandClicked: {
      about: "a click on the line above the prompt reads the note, and the line steps aside",
      from: "band",
      region: region.any(region.sidebar, region.box()),
      // The note was written moments ago: its age and the rule after it, which keep one width.
      mask: [{ pattern: /(?<=── )(?:now|\d+m) ─+/g, with: "<age>" }],
      steps: [{ click: "Note written" }, { wait: "Back ↵" }],
    },
  },
});
