import { region, type Region } from "@agents/testkit/screen.ts";
import { scenarios, type Scenario, type Step } from "@agents/testkit/scenario.ts";
import { fixtureScenarios, message, says } from "./fixture.ts";

const cards = (fixture: string, ...args: string[]): Scenario["start"] => ({
  hermetic: true,
  plugins: ["answer"],
  args,
  turns: says(fixture),
});
const CARD_ASK: Step[] = [{ type: "ask" }, { press: "Enter" }, { wait: "Answer [alt+a]" }];
// pi's scrollbar appears on the last column, then hides on its own timer.
const withoutScrollbar =
  (area: Region): Region =>
  (grid) => {
    const rect = area(grid);
    return rect && { ...rect, w: rect.w - 1 };
  };
const promptRule = /^─{20,}/;
const CARD = withoutScrollbar(region.rows(/^│\s+(?:❯ )?Q1  /, promptRule));
const REVIEW = withoutScrollbar(region.rows(/^│\s+(?:❯ )?\d+ of \d+ answered/, promptRule));
const FULL_CARD = withoutScrollbar(region.full);

/** Every fixture without a scenario of its own, to look at: `drive live answer <fixture>`. */
const withFixtures = (own: Record<string, Scenario>): Record<string, Scenario> => ({
  ...own,
  ...fixtureScenarios("pi", Object.keys(own), (name) => cards(name)),
});

export default scenarios({
  plugin: "answer",
  harness: "pi",
  region: CARD,
  scenarios: withFixtures({
    // ---- fullscreen transcript cards

    "cards-open": {
      about: "the active card appears without taking the keys from the prompt",
      start: cards("two-q"),
      region: CARD,
      steps: [...CARD_ASK, { wait: "❯ Q1  Use SQLite?" }, { type: "a draft for later" }],
    },
    "cards-menu": {
      about: "a list of alternatives is one card whose rows keep the list's numbers",
      start: cards("menu"),
      region: FULL_CARD,
      steps: [...CARD_ASK, { wait: /1 ○ Accept it/ }],
    },
    "cards-lone": {
      about: "one question with lettered options is one card, not a round",
      start: cards("lone"),
      region: FULL_CARD,
      steps: [...CARD_ASK, { wait: /B .*On disk/ }],
    },
    "cards-revisited": {
      about:
        "a question come back to, an option that is only its letter, and numbered questions under the last one are all cards",
      start: cards("revisited"),
      region: FULL_CARD,
      size: [96, 44],
      steps: [
        ...CARD_ASK,
        { wait: /Q3 +Who holds the spare key/ },
        // The third card: 24 rows end before it.
        { wait: /2 +Is the slab still sound/, narrow: false },
      ],
    },
    "cards-hover": {
      from: "cards-open",
      about: "hover a transcript choice without picking it or touching the prompt draft",
      region: CARD,
      steps: [{ hover: "B ○ Postgres" }, { wait: "a draft for later" }],
    },
    "cards-click": {
      from: "cards-open",
      about: "a click records a choice and leaves that card active",
      region: CARD,
      steps: [{ click: "B ○ Postgres" }, { wait: "B ● Postgres" }, { wait: "a draft for later" }],
    },
    "cards-note": {
      from: "cards-click",
      about: "a multiline note saves without changing the prompt draft",
      region: FULL_CARD,
      steps: [
        { click: "Add a note" },
        { wait: "Save ↵" },
        { type: "keep the flag" },
        { press: "Shift+Enter" },
        { type: "check the results" },
        { press: "Enter" },
        // The note showed as it was typed: the row's Save going proves the save.
        { wait: "Save ↵", gone: true },
        { wait: "check the results" },
        { wait: "a draft for later" },
      ],
    },
    "cards-editing": {
      from: "cards-click",
      about: "a note typed in the prompt shows on its card; Save gives the draft back",
      region: FULL_CARD,
      steps: [
        { click: "Note: Add a note" },
        { wait: "Save ↵" },
        { type: "draft note" },
        { wait: "❯ Note: draft note" },
        { wait: "a draft for later", gone: true },
      ],
    },
    "cards-clear": {
      from: "cards-note",
      about: "clearing the choice keeps its note",
      region: CARD,
      steps: [{ click: "B ● Postgres" }, { wait: "B ○ Postgres" }, { wait: "check the results" }],
    },
    "cards-write-only": {
      about: "Enter opens a question's only row, saves it, and then fills the prompt",
      test: "steps",
      start: cards("numbered"),
      steps: [
        ...CARD_ASK,
        { press: "Alt+a" },
        { wait: "jk move" },
        { press: "Enter" },
        { wait: "Answer to 1" },
        { type: "Yes, one repo" },
        { press: "Enter" },
        // Saved, pi goes on to the next question.
        { wait: "❯ 2  Pick a license?" },
        { press: "Enter" },
        { wait: "Answer to 2" },
        { type: "MIT" },
        { press: "Enter" },
        { wait: "❯ 2 of 2 answered" },
        { press: "Enter" },
        { wait: /^\s*2: MIT/m },
      ],
    },
    "cards-keys": {
      from: "cards-open",
      about: "the guide picks a choice and navigates question cards without losing the prompt",
      region: REVIEW,
      steps: [
        { press: "Alt+a" },
        { wait: "jk move" },
        { press: "2" },
        { wait: "B ● Postgres" },
        { press: "j" },
        { wait: "❯ Q2  Add caching?" },
        { press: "a" },
        { wait: "A ● Yes" },
        { press: "k" },
        { wait: "❯ Q1  Use SQLite?" },
        { press: "r" },
        { wait: "❯ 2 of 2 answered" },
        // From the last step, k goes back to the last question and j comes back.
        { press: "k" },
        { wait: "❯ Q2  Add caching?" },
        { press: "j" },
        { wait: "❯ 2 of 2 answered" },
      ],
    },
    "cards-guide-buttons": {
      from: "cards-open",
      about: "the keyboard-only hint does not navigate; the guide's Note and Save buttons do",
      test: "steps",
      region: CARD,
      steps: [
        { press: "Alt+a" },
        { wait: "jk move" },
        { click: "jk move" },
        { wait: "❯ Q1  Use SQLite?" },
        { click: "Note [n]" },
        { wait: "Save ↵" },
        { type: "Check the migration" },
        { click: "Save ↵" },
        { wait: "Save ↵", gone: true },
        { wait: "Note: Check the migration" },
        { wait: "a draft for later" },
      ],
    },
    "cards-write-editing": {
      from: "cards-open",
      about: "the write-in's row shows the answer as the prompt types it",
      region: FULL_CARD,
      steps: [
        { click: "C ○ Write your own answer" },
        { wait: "Answer to Q1" },
        { type: "DuckDB" },
        { wait: "❯ C ○ DuckDB" },
        { wait: "a draft for later", gone: true },
      ],
    },
    "cards-write": {
      from: "cards-open",
      about: "keyboard write-in cancels without saving, then keeps a multiline answer",
      region: CARD,
      steps: [
        { press: "Alt+a" },
        { wait: "jk move" },
        { click: "C ○ Write your own answer" },
        { wait: /Answer to Q\d/ },
        { type: "not this" },
        { wait: "❯ C ○ not this" },
        { press: "Escape" },
        { wait: "jk move" },
        { press: "c" },
        { wait: /Answer to Q\d/ },
        { paste: "DuckDB\nembedded is fine" },
        { press: "Enter" },
        { wait: "❯ Q2  Add caching?" },
        { press: "k" },
        { wait: "embedded is fine" },
        { press: "Escape" },
        { wait: "a draft for later" },
      ],
    },
    "cards-write-commands": {
      from: "cards-open",
      about: "an answer that starts as a command or a shell line is an answer",
      test: "steps",
      region: CARD,
      steps: [
        { click: "C ○ Write your own answer" },
        { wait: "Answer to Q1" },
        { type: "/new" },
        { press: "Enter" },
        { wait: "C ● /new" },
        { click: "C ● /new" },
        { wait: "C ○ Write your own answer" },
        { click: "C ○ Write your own answer" },
        { wait: "Answer to Q1" },
        { type: "!important" },
        { press: "Enter" },
        { wait: "C ● !important" },
        { wait: "a draft for later" },
      ],
    },
    "cards-recommendation": {
      about:
        "a bundled recommendation can be accepted, and a letter or a click then takes a row out or adds it",
      start: cards("several"),
      region: CARD,
      steps: [
        ...CARD_ASK,
        { press: "Alt+a" },
        { wait: "Take recommendation [y]" },
        { press: "y" },
        { wait: /A ■/ },
        { wait: /C ■/ },
        { press: "b" },
        { wait: /B □/ },
        { click: /A ■ lint/ },
        { wait: /A □/ },
        { wait: /C ■/ },
      ],
    },
    "cards-fill": {
      from: "cards-keys",
      about: "fill places the reply above the draft and returns the keyboard",
      region: FULL_CARD,
      steps: [
        { click: "Fill prompt" },
        { wait: "Q2: A" },
        { wait: "a draft for later" },
        { wait: "Answer [alt+a]" },
      ],
    },
    "cards-send": {
      from: "cards-keys",
      about: "send freezes the submitted round, but leaves the prompt draft alone",
      region: FULL_CARD,
      steps: [
        { press: "s" },
        { wait: "2 of 2 answered ✓ Sent" },
        { wait: "a draft for later" },
        { wait: "Q2: A" },
      ],
    },
    "cards-reopen": {
      from: "cards-click",
      about: "a different message sets the round aside; /answer restores its answers",
      region: CARD,
      steps: [
        { press: "Enter" },
        { wait: "Answer [alt+a]", gone: true },
        { type: "/answer" },
        { press: "Enter" },
        { wait: "jk move" },
        { wait: "B ● Postgres" },
      ],
    },
    "cards-reload": {
      from: "cards-click",
      about: "reloading the extension restores the round without adding another card",
      region: CARD,
      steps: [
        { press: "Ctrl+u" },
        { type: "/reload" },
        { press: "Enter" },
        { wait: "Reloaded" },
        { press: "Alt+a" },
        { wait: "jk move" },
        { wait: "B ● Postgres" },
      ],
    },
    "cards-typed": {
      about: "answers typed in the prompt fill the cards in, and the guide says what Enter sends",
      start: cards("two-q"),
      region: FULL_CARD,
      steps: [
        ...CARD_ASK,
        { type: "1b but host it 2a" },
        { wait: "B ● Postgres" },
        { wait: "Note: but host it" },
        { wait: "Enter sends 2 of 2 answers" },
      ],
    },
    "cards-typed-sent": {
      from: "cards-typed",
      about: "typed answers go out as the reply",
      test: "steps",
      region: CARD,
      steps: [{ press: "Enter" }, { wait: "2 of 2 answered ✓ Sent" }, { wait: "Q1: B" }],
    },
    "cards-asking": {
      from: "cards-click",
      about: "a question about a card, typed in the prompt and shown on the card's own row",
      region: FULL_CARD,
      steps: [
        { click: "Ask about it" },
        { wait: "Ask about Q1" },
        { type: "what would Postgres cost to run?" },
        { wait: "Ask: what would Postgres cost to run?" },
      ],
    },
    "cards-asked": {
      from: "cards-asking",
      about: "the question goes out as a message and the round still waits, the draft given back",
      test: "steps",
      region: CARD,
      steps: [
        { press: "Enter" },
        { wait: "About Q1: what would Postgres cost to run?" },
        { wait: "a draft for later" },
        { wait: "1 of 2 answered" },
      ],
    },
    "cards-take-rest": {
      about: "on the closing row one press takes every recommendation left",
      start: cards("recommended"),
      region: REVIEW,
      steps: [
        ...CARD_ASK,
        { press: "Alt+a" },
        { wait: "jk move" },
        { press: "r" },
        { wait: /❯ 0 of 3 answered +Fill prompt +Take \d recommended/ },
        { press: "y" },
        { wait: /❯ [1-3] of 3 answered/ },
        { wait: /Fill prompt +Take/, gone: true },
      ],
    },
    "cards-long": {
      about: "long options and details in a fullscreen card",
      start: cards("long-option"),
      region: CARD,
      steps: CARD_ASK,
      extreme: true,
    },
    "cards-table": {
      about:
        "a question whose body is a table and a code block: the message keeps them, the card does not repeat them",
      start: cards("table-code"),
      region: FULL_CARD,
      steps: CARD_ASK,
      extreme: true,
    },
    "cards-markdown": {
      about: "an option's code, bold and link are set as the body's are",
      start: cards("inline-markdown"),
      region: CARD,
      steps: CARD_ASK,
    },
    "cards-stress": {
      about: "a long multilingual heading, choice and note in a twelve-question transcript",
      start: {
        ...cards("many"),
        turns: [
          {
            text: message("many")
              .replace(
                "Question number 1: pick a strategy?",
                `Which rollout should we use for ${"東京、大阪、名古屋 and the other regional clusters, ".repeat(3)}given the migration window?`,
              )
              .replace(
                "Option A for 1",
                `Canary: ${"validate the read replicas in 東京 and compare results before promoting. ".repeat(3)}`,
              ),
          },
        ],
      },
      region: CARD,
      extreme: true,
      // Pi's jump hint can leave invisible foreground color in the empty space beside the rail.
      // Keep the rail and the hint itself in the comparison.
      mask: [{ pattern: /(?<=^│) +(?= ↓ Jump to latest message)/, with: "" }],
      steps: [
        ...CARD_ASK,
        { click: "Answer [alt+a]" },
        { wait: "jk move" },
        { press: "a" },
        { wait: "A ● Canary:" },
        { press: "n" },
        { wait: "Save ↵" },
        {
          paste:
            "Keep 東京 on the old routing until the replicas catch up and the dashboards agree.\nCheck 大阪 before widening the rollout.",
        },
        { press: "Enter" },
        // The note showed as it was typed: the row's Save going proves the save.
        { wait: "Save ↵", gone: true },
        { wait: "Check 大阪" },
      ],
    },
    "cards-review-stress": {
      from: "cards-stress",
      about: "the closing row of a twelve-question round, with a long multilingual round note",
      region: REVIEW,
      extreme: true,
      steps: [
        { press: "r" },
        { wait: "❯ 1 of 12 answered" },
        { press: "n" },
        { wait: "Save ↵" },
        {
          paste:
            "Roll 東京 and 大阪 out together once the replicas agree, and keep the old routing a week longer.",
        },
        { press: "Enter" },
        { wait: "Save ↵", gone: true },
        { wait: "Roll 東京" },
      ],
    },
    "cards-count-click": {
      about: "a click on the closing row's count goes to the first question, at the round's top",
      start: cards("many"),
      region: CARD,
      steps: [
        ...CARD_ASK,
        { press: "Ctrl+End" },
        { hover: "0 of 12 answered" },
        { click: "0 of 12 answered" },
        { wait: "❯ Q1  Question number 1" },
      ],
    },
    "cards-reference": {
      about:
        "the reference screen: answered Q1 with a note, active Q2 with a write-in, and Q3 below",
      start: cards("many"),
      size: [62, 38],
      sizes: [[62, 38]],
      region: CARD,
      steps: [
        ...CARD_ASK,
        { press: "Alt+a" },
        { press: "a" },
        { press: "n" },
        { wait: "Save ↵" },
        { type: "test test" },
        { press: "Enter" },
        { wait: "Note: test test" },
        { press: "j" },
        { press: "c" },
        { wait: /Answer to Q\d/ },
        { type: "test est" },
        { press: "Enter" },
        { wait: "03/12" },
        { press: "k" },
        { press: "k" },
        { press: "j" },
        { wait: "❯ Q2" },
        { wait: "C ● test est" },
        { wait: "02/12" },
      ],
    },
    "cards-regular": {
      about: "the regular terminal shows the cards too, and the guide's keys drive them",
      start: cards("two-q", "--tui-mode", "regular"),
      region: region.full,
      steps: [
        ...CARD_ASK,
        { press: "Alt+a" },
        { wait: "jk move" },
        { press: "b" },
        { wait: "B ● Postgres" },
      ],
    },
    none: {
      about: "a turn that asked nothing: no cards, and /answer says so",
      start: cards("none"),
      region: region.full,
      steps: [
        { type: "ask" },
        { press: "Enter" },
        { wait: "Tests pass" },
        { type: "/answer" },
        { press: "Enter" },
        { wait: "Nothing to answer" },
      ],
    },

    // ---- other kinds of round, as cards

    "recommend-no": {
      about: "a recommendation of No is a choice, not an affirmative answer",
      start: cards("recommend-no"),
      steps: [
        ...CARD_ASK,
        { click: "A ○ No. A plain reply is enough." },
        { wait: "A ● No. A plain reply is enough." },
      ],
    },
    recommended: {
      about: "three questions with recommendations",
      start: cards("recommended"),
      region: FULL_CARD,
      steps: [...CARD_ASK, { wait: /❯ Q1  / }],
    },
    numbered: {
      about: "numbered questions with no options",
      start: cards("numbered"),
      region: FULL_CARD,
      steps: [...CARD_ASK, { wait: /❯ \d+  / }],
    },
    picks: {
      about: "a pick list: build it, or route it",
      start: cards("picks"),
      region: FULL_CARD,
      steps: [...CARD_ASK, { wait: /❯ \d+  / }],
    },
  }),
});
