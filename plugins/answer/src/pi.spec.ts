import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { type Held, view } from "./lib/forms.ts";
import answer from "./pi.ts";
import type { Round } from "./pi/transcript.ts";

/** The turns the scenarios replay: two questions with lettered answers. */
const fixture = (name: string) =>
  readFileSync(new URL(`./e2e/fixtures/${name}.md`, import.meta.url), "utf8").trimEnd();
const TWO_Q = fixture("two-q");
const ONE_Q = fixture("single");

/** The kit's painter reads these; a plain theme keeps every assertion on the words. */
const theme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
  italic: (text: string) => text,
  underline: (text: string) => text,
  inverse: (text: string) => text,
} as unknown as Theme;

const ENTRY = "answer-form";
const CARD = "answer-round";

type Entry = { type: "custom"; customType: string; data: unknown };
type Screen = {
  render(width: number): string[];
  handleInput?(data: string): void;
  focused?: boolean;
};
type HostHandler = (event: never, ctx: ExtensionContext) => unknown;
type CommandHandler = (args: string, ctx: ExtensionContext) => unknown;
type Renderer = (entry: unknown, options: unknown, theme: Theme) => unknown;
type SavedState = {
  held: Round | null;
  aside?: Round | null;
  archived?: Round;
  typing?: unknown;
};

/** A pi session in a box: the entries it has written, and the one widget it draws. */
function host(branch: Entry[] = []) {
  const entries = branch;
  const handlers = new Map<string, HostHandler>();
  const commands = new Map<string, CommandHandler>();
  const renderers = new Map<string, Renderer>();
  const cards = new Map<string, Screen>();
  const sent: string[] = [];
  let notice = "";
  let editor = "";
  let widget: Screen | undefined;
  let focus: unknown;
  let listener: ((data: string) => { consume?: boolean; data?: string } | undefined) | undefined;

  const screen = () => {
    const made = {
      children: [{}],
      terminal: { rows: 40, columns: 100 },
      requestRender() {},
      renderNow() {},
      setFocus(next: { focused?: boolean } | null) {
        if (focus && typeof focus === "object" && "focused" in focus)
          (focus as { focused?: boolean }).focused = false;
        focus = next;
        if (next && typeof next === "object" && "focused" in next) next.focused = true;
      },
      getFocusedComponent: () => focus ?? null,
    };
    return made as unknown as TUI & { children: unknown[] };
  };
  let tui = screen();

  const ctx = {
    mode: "tui",
    hasUI: true,
    model: { provider: "test", id: "test" },
    isIdle: () => true,
    ui: {
      setWidget: (_key: string, content: unknown) => {
        // pi mounts the widget's factory on the TUI of its renderer, every time it redraws.
        tui = screen();
        widget =
          typeof content === "function"
            ? ((content as (surface: TUI, theme: Theme) => Screen)(tui, theme) as Screen)
            : undefined;
      },
      notify: (text: string) => {
        notice = text;
      },
      getEditorText: () => editor,
      setEditorText: (text: string) => {
        editor = text;
      },
      onTerminalInput: (handler: typeof listener) => {
        listener = handler;
        return () => {
          listener = undefined;
        };
      },
    },
    sessionManager: {
      getBranch: () => entries,
      buildContextEntries: () => entries,
    },
  } as unknown as ExtensionContext;

  const api = {
    on: (name: string, handler: HostHandler) => handlers.set(name, handler),
    appendEntry: (customType: string, data: unknown) =>
      entries.push({ type: "custom", customType, data }),
    registerEntryRenderer: (customType: string, renderer: Renderer) =>
      renderers.set(customType, renderer),
    registerShortcut: (_key: string, { handler }: { handler: CommandHandler }) =>
      commands.set("alt+a", handler),
    registerCommand: (name: string, { handler }: { handler: CommandHandler }) =>
      commands.set(name, handler),
    sendUserMessage: (text: string) => sent.push(text),
  } as unknown as ExtensionAPI;

  answer(api);

  const emit = async (name: string, event: unknown = {}) =>
    await handlers.get(name)?.(event as never, ctx);

  /** pi makes a card's component when the entry is drawn; the guide needs it to scroll there. */
  const drawCards = () => {
    for (const entry of entries) {
      if (entry.customType !== CARD || typeof entry.data !== "string") continue;
      if (cards.has(entry.data)) continue;
      const made = renderers.get(CARD)?.(entry, {}, theme) as Screen | undefined;
      if (made) cards.set(entry.data, made);
    }
  };

  /** The state the session last wrote, or nothing before it wrote any. */
  const lastSaved = () => {
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry?.customType !== ENTRY) continue;
      return entry.data as SavedState;
    }
    return undefined;
  };

  return {
    entries,
    ctx,
    commands,
    lastSaved,
    sent,
    drawCards,
    /** The last card, as the transcript draws it. */
    get card() {
      return [...cards.values()].at(-1)?.render(100).join("\n") ?? "";
    },
    /** Whether the cards have the keyboard, and not the prompt. */
    get hasKeys() {
      return widget?.focused === true;
    },
    get widget() {
      return widget;
    },
    get notice() {
      return notice;
    },
    get editor() {
      return editor;
    },
    setEditor: (text: string) => {
      editor = text;
    },
    /** One key as the terminal sends it: to what listens first, then to what has the keyboard. */
    keys: (data: string) => {
      if (listener?.(data)?.consume) return;
      if (widget?.focused) widget.handleInput?.(data);
      else editor = data === "\x15" ? "" : editor + data;
    },
    /** A submit pi took from the prompt by another key than Enter: it empties the prompt first. */
    follow: async (text: string) => {
      editor = "";
      return await emit("input", { text, source: "interactive" });
    },
    open: async () => {
      await commands.get("answer")?.("", ctx);
      await Promise.resolve();
    },
    start: async () => {
      await emit("session_start", { type: "session_start", reason: "startup" });
      drawCards();
    },
    /** The end of a turn whose last word is `text`. */
    turn: async (text: string) => {
      await emit("agent_end", {
        messages: [{ role: "assistant", content: [{ type: "text", text }] }],
      });
      await emit("agent_settled", { aborted: false });
      drawCards();
    },
    /** A prompt the host took as input, then accepted as a user message. */
    submit: async (text: string, source = "interactive") => {
      const taken = (await emit("input", { text, source })) as
        | { action: string; text?: string }
        | undefined;
      if (taken?.action === "handled") return undefined;
      const message = taken?.text ?? text;
      await emit("message_start", { message: { role: "user", content: message } });
      return message;
    },
    /** A prompt the host took as input, then refused: its model or auth check threw instead. */
    refuse: async (text: string, source = "interactive") => {
      await emit("input", { text, source });
    },
    /** A renderer switch, which remounts the widgets on a new TUI without calling their factories. */
    remount: () => {
      tui.children.length = 0;
    },
    shutdown: async (reason = "reload") => await emit("session_shutdown", { reason }),
  };
}

const answered = (round: Held | null | undefined) => (round ? view(round.form, round.draft) : null);
/** What one step of a round says, whichever step the draft was left on. */
const stepOf = (round: Round | null | undefined, step: number) =>
  round ? view(round.form, { ...round.draft, step }).item : null;

async function twoQuestions(h = host()) {
  await h.start();
  await h.turn(TWO_Q);
  await h.open();
  return h;
}

const type = (h: ReturnType<typeof host>, text: string) => {
  for (const key of text) h.keys(key);
};

describe("a write-in or a note typed in the prompt", () => {
  it("shows on its row as it is typed, and Enter saves it and gives the draft and the keys back", async () => {
    const h = await twoQuestions();
    h.setEditor("a draft for later");
    h.keys("c"); // the write-in under Q1
    expect(h.editor).toBe("");
    expect(h.hasKeys).toBe(false);
    expect(h.widget?.render(100).join("\n")).toMatch(/Answer to Q1 +Save ↵ +Cancel/);

    type(h, "Duck");
    expect(h.card).toContain("❯ C ○ Duck");
    type(h, "DB");
    expect(h.card).toContain("❯ C ○ DuckDB");
    expect(stepOf(h.lastSaved()?.held, 0)?.written).toBe("");

    h.keys("\r");
    expect(stepOf(h.lastSaved()?.held, 0)?.written).toBe("DuckDB");
    expect(h.card).toContain("C ● DuckDB");
    expect(h.editor).toBe("a draft for later");
    expect(h.hasKeys).toBe(true);
    expect(h.sent).toEqual([]);
  });

  it("keeps the saved words on Escape", async () => {
    const h = await twoQuestions();
    h.setEditor("a draft for later");
    h.keys("n");
    type(h, "keep");
    h.keys("\r");
    h.keys("n");
    expect(h.editor).toBe("keep");
    type(h, " nothing");
    expect(h.card).toContain("Note: keep nothing");
    h.keys("\x1b");
    expect(stepOf(h.lastSaved()?.held, 0)?.note).toBe("keep");
    expect(h.card).toContain("Note: keep");
    expect(h.card).not.toContain("nothing");
    expect(h.editor).toBe("a draft for later");
  });

  it("takes a command's words as an answer, by whatever key they are sent", async () => {
    const h = await twoQuestions();
    h.keys("c");
    type(h, "/new");
    h.keys("\r");
    expect(stepOf(h.lastSaved()?.held, 0)?.written).toBe("/new");
    h.keys("k");
    h.keys("n");
    expect(await h.follow("by a follow-up")).toEqual({ action: "handled" });
    expect(stepOf(h.lastSaved()?.held, 0)?.note).toBe("by a follow-up");
    expect(h.sent).toEqual([]);
  });

  it("goes on through a redraw", async () => {
    const h = await twoQuestions();
    h.setEditor("a draft for later");
    h.keys("c");
    type(h, "Duck");
    h.remount();
    await h.open();
    type(h, "DB");
    expect(h.card).toContain("C ○ DuckDB");
    h.keys("\r");
    expect(stepOf(h.lastSaved()?.held, 0)?.written).toBe("DuckDB");
    expect(h.editor).toBe("a draft for later");
  });

  it("is written to the session on reload, and opens again with it", async () => {
    const h = await twoQuestions();
    h.setEditor("a draft for later");
    h.keys("c");
    type(h, "DuckDB");
    await h.shutdown();
    expect(h.editor).toBe("a draft for later");

    // A reload loads the extension anew: only what the session kept is there to restore.
    const reloaded = host(h.entries);
    await reloaded.start();
    // The prompt is the person's until they ask for the field.
    expect(reloaded.editor).toBe("");
    expect(reloaded.widget?.render(100).join("\n")).toContain("Resume editing");
    await reloaded.open();
    expect(reloaded.editor).toBe("DuckDB");
    reloaded.keys("\r");
    expect(stepOf(reloaded.lastSaved()?.held, 0)?.written).toBe("DuckDB");
    expect(reloaded.lastSaved()?.typing).toBeNull();
  });

  it("keeps a deliberately emptied field empty after reload", async () => {
    const h = await twoQuestions();
    h.keys("n");
    type(h, "old note");
    h.keys("\r");
    h.keys("n");
    h.keys("\x15");
    expect(h.editor).toBe("");
    await h.shutdown();
    const reloaded = host(h.entries);
    await reloaded.start();
    await reloaded.open();
    expect(reloaded.editor).toBe("");
    reloaded.keys("\r");
    expect(stepOf(reloaded.lastSaved()?.held, 0)?.note).toBe("");
  });

  it("an answer picked after a reload is not replaced by the write-in left unsaved", async () => {
    const h = await twoQuestions();
    h.keys("c");
    type(h, "DuckDB");
    await h.shutdown();
    const reloaded = host(h.entries);
    await reloaded.start();
    await reloaded.open();
    reloaded.keys("\x1b"); // cancel the field, which has the keys go to the cards
    reloaded.keys("b");
    await reloaded.submit("first, do something else");
    expect(answered(reloaded.lastSaved()?.aside)?.reply).toBe("Q1: B");
  });

  it("never hands a replaced round's field to the round that replaced it", async () => {
    const h = await twoQuestions();
    h.setEditor("a draft for later");
    h.keys("c");
    type(h, "Duck");
    const first = h.lastSaved()?.held?.anchor;

    // A background turn ends on another round while the field is open.
    await h.turn(fixture("several"));
    expect(h.editor).toBe("a draft for later");
    const saved = h.lastSaved();
    expect(saved?.held?.anchor).not.toBe(first);
    expect(stepOf(saved?.held, 0)?.written).toBe("");
    // The text went to the round it was typed into, which the new round archived.
    expect(stepOf(saved?.archived, 0)?.written).toBe("Duck");
    // It has an answer, so it comes back once the new round is sent.
    expect(h.notice).toContain("1 answer set aside for the new questions");
    expect(stepOf(saved?.aside, 0)?.written).toBe("Duck");
  });

  it("sets a round nothing was answered in aside too, without a word", async () => {
    const h = await twoQuestions();
    await h.submit("how would Q2 work?");
    expect(h.lastSaved()?.held).toBeNull();
    expect(h.notice).toBe("");
    await h.open();
    expect(answered(h.lastSaved()?.held)?.count).toBe(2);
  });
});

describe("a submit the host refuses", () => {
  it("does not let a later background input dismiss a refused round", async () => {
    const h = await twoQuestions();
    h.keys("b");
    await h.refuse("a prompt with no authentication");
    await h.submit("background news", "extension");
    expect(answered(h.lastSaved()?.held)?.answered).toBe(1);
    expect(h.lastSaved()?.aside).toBeNull();
  });

  it("handles a new user prompt after a direct send was refused", async () => {
    const h = await twoQuestions();
    h.keys("b");
    h.keys("r");
    h.keys("s"); // fake host sends nothing: preflight refused it
    await h.submit("a different prompt");
    expect(h.lastSaved()?.held).toBeNull();
    expect(answered(h.lastSaved()?.aside)?.answered).toBe(1);
  });

  it("sets aside an unconfirmed write-in even without any committed answers", async () => {
    const h = await twoQuestions();
    h.keys("c");
    type(h, "DuckDB");
    // Not the prompt's own send, which would save the field: a message from elsewhere.
    await h.submit("first, do something else", "rpc");
    expect(stepOf(h.lastSaved()?.aside, 0)?.written).toBe("DuckDB");
    await h.open();
    expect(stepOf(h.lastSaved()?.held, 0)?.written).toBe("DuckDB");
  });
  it("keeps the answers and the round open until a user message exists", async () => {
    const h = await twoQuestions();
    h.keys("b"); // Q1: B
    expect(answered(h.lastSaved()?.held)?.answered).toBe(1);

    // pi runs its model and auth checks after `input`; failing them leaves no user message.
    await h.refuse("what now?");
    expect(h.lastSaved()?.held).not.toBeNull();
    expect(h.lastSaved()?.aside).toBeNull();
    expect(answered(h.lastSaved()?.held)?.answered).toBe(1);
    expect(typeof h.widget?.handleInput).toBe("function");

    // The same text as a real user message sets the round aside with its answers.
    await h.submit("what now?");
    expect(h.lastSaved()?.held).toBeNull();
    expect(answered(h.lastSaved()?.aside)?.answered).toBe(1);
    expect(h.notice).toContain("1 answer set aside");

    // /answer brings them back.
    await h.open();
    expect(answered(h.lastSaved()?.held)?.answered).toBe(1);
  });

  it("recognises the reply an earlier fill left in the prompt", async () => {
    const h = await twoQuestions();
    h.keys("b"); // Q1: B
    h.keys("r"); // the review, where Fill lives
    h.setEditor("");
    h.keys("f");
    expect(h.editor).toBe("Q1: B");
    // A fill hands the prompt the keys: take them back for the cards.
    await h.open();

    // Q2 is answered after the fill, so the round's reply is no longer the text in the prompt.
    h.keys("k");
    h.keys("a"); // Q2: A
    expect(answered(h.lastSaved()?.held)?.reply).toBe("Q1: B\nQ2: A");

    await h.submit("Q1: B");
    const saved = h.lastSaved();
    expect(saved?.held).toBeNull();
    expect(saved?.aside).toBeNull();
    expect(saved?.archived?.sent).toBe(true);
    // The round as it was answered when the reply was written, not as it is now.
    expect(answered(saved?.archived)?.answered).toBe(1);
  });
});

describe("filling the prompt again", () => {
  it("keeps the draft exactly, whitespace and all", async () => {
    const h = await twoQuestions();
    h.keys("b"); // Q1: B
    h.keys("r");
    h.setEditor("  keep my spaces  \n");

    h.keys("f");
    const once = h.editor;
    expect(once).toBe("Q1: B\n\n  keep my spaces  \n");

    await h.open();
    h.keys("f");
    expect(h.editor).toBe(once);
  });

  it("writes the reply into the prompt above a draft that is only whitespace", async () => {
    const h = await twoQuestions();
    h.keys("b");
    h.keys("r");
    h.setEditor("  ");

    h.keys("f");
    expect(h.editor).toBe("Q1: B\n\n  ");
    await h.open();
    h.keys("f");
    expect(h.editor).toBe("Q1: B\n\n  ");
  });

  it("sends nothing without a model, and keeps the answers", async () => {
    const h = await twoQuestions();
    h.keys("b");
    (h.ctx as unknown as { model: undefined }).model = undefined;

    h.keys("r");
    h.keys("s");
    expect(h.sent).toEqual([]);
    expect(answered(h.lastSaved()?.held)?.answered).toBe(1);
    expect(h.notice).toContain("still here");
  });
});

describe("the round's own reply", () => {
  it("is sent when the answer sheet says so", async () => {
    const h = await twoQuestions();
    h.keys("b"); // Q1: B
    h.keys("j");
    h.keys("a"); // Q2: A
    h.keys("r");
    h.keys("s");
    expect(h.sent).toEqual(["Q1: B\nQ2: A"]);
    expect(answered(h.lastSaved()?.held)?.answered).toBe(2);
  });
});

describe("a question whose recommendation names several", () => {
  it("adds a letter's option or takes it out, where one answer would go on", async () => {
    const h = host();
    await h.start();
    await h.turn(fixture("several"));
    await h.open();
    h.keys("a");
    h.keys("c");
    expect(answered(h.lastSaved()?.held)?.reply).toBe("Q1: A, C");
    // The chosen letter again takes it out and stays on the question.
    h.keys("a");
    expect(answered(h.lastSaved()?.held)?.reply).toBe("Q1: C");
    expect(answered(h.lastSaved()?.held)?.isReview).toBe(false);
    expect(stepOf(h.lastSaved()?.held, 0)?.isSeveral).toBe(true);
  });
});

describe("answers typed in the prompt", () => {
  const guide = (h: ReturnType<typeof host>) => h.widget?.render(100).join("\n") ?? "";
  async function unfocused() {
    const h = host();
    await h.start();
    await h.turn(TWO_Q);
    return h;
  }

  it("show on the cards as they are typed, and Enter sends them as the reply", async () => {
    const h = await unfocused();
    expect(h.card).toContain("0 of 2 answered");
    type(h, "1b");
    expect(h.card).toMatch(/B ● /);
    expect(h.card).toContain("1 of 2 answered");
    expect(guide(h)).toContain("Enter sends 1 of 2 answers");
    // Nothing is saved of what can still be typed over.
    expect(answered(h.lastSaved()?.held)?.answered).toBe(0);
    type(h, " 2a");
    expect(await h.submit(h.editor)).toBe("Q1: B\nQ2: A");
    expect(h.lastSaved()?.held).toBeNull();
    expect(h.lastSaved()?.aside).toBeNull();
    expect(h.lastSaved()?.archived?.sent).toBe(true);
    expect(answered(h.lastSaved()?.archived)?.reply).toBe("Q1: B\nQ2: A");
  });

  it("a message is left alone", async () => {
    const h = await unfocused();
    type(h, "1 more thing, can you push?");
    expect(h.card).toContain("0 of 2 answered");
    expect(guide(h)).not.toContain("Enter sends");
    expect(await h.submit(h.editor)).toBe("1 more thing, can you push?");
    expect(answered(h.lastSaved()?.aside)?.answered).toBe(0);
  });

  it("a key on the cards takes them there first, and leaves the rest in the prompt", async () => {
    const h = await unfocused();
    h.setEditor("1b\n\nand rename it");
    await h.open();
    h.keys("n");
    type(h, "soon");
    h.keys("\r");
    expect(answered(h.lastSaved()?.held)?.reply).toBe("Q1: B\n    Note: soon");
    expect(h.editor).toBe("and rename it");
  });

  it("never answer the round that replaces theirs", async () => {
    const h = await unfocused();
    type(h, "1b");
    await h.turn(fixture("several"));
    expect(h.editor).toBe("");
    expect(h.card).toContain("0 of 1 answered");
    expect(answered(h.lastSaved()?.aside)?.reply).toBe("Q1: B");
  });

  it("a changed fill is what the cards say", async () => {
    const h = await twoQuestions();
    h.keys("b");
    h.keys("j");
    h.keys("a");
    h.keys("r");
    h.keys("f");
    expect(h.editor).toBe("Q1: B\nQ2: A");
    h.setEditor("Q2: A");
    expect(h.card).toContain("1 of 2 answered");
    expect(await h.submit("Q2: A")).toBe("Q2: A");
    expect(answered(h.lastSaved()?.archived)?.reply).toBe("Q2: A");
  });
});

describe("a question about a question", () => {
  it("is asked in the prompt with ?, and the round stays open", async () => {
    const h = await twoQuestions();
    h.setEditor("a draft for later");
    h.keys("b");
    h.keys("j");
    h.keys("?");
    expect(h.editor).toBe("");
    type(h, "what would it cost?");
    expect(h.card).toContain("Ask: what would it cost?");
    h.keys("\r");
    expect(h.sent).toEqual(["About Q2: what would it cost?"]);
    expect(h.editor).toBe("a draft for later");
    await h.submit("About Q2: what would it cost?", "extension");
    expect(answered(h.lastSaved()?.held)?.answered).toBe(1);
    expect(h.lastSaved()?.aside).toBeNull();
  });

  it("left for another control goes to the prompt, and Escape drops it", async () => {
    const h = await twoQuestions();
    h.keys("?");
    type(h, "why?");
    h.keys("\x1b");
    expect(h.editor).toBe("");
    h.keys("?");
    type(h, "why?");
    await h.turn(fixture("several"));
    expect(h.editor).toBe("About Q1: why?");
    expect(h.sent).toEqual([]);
  });

  it("typed by hand keeps the round too", async () => {
    const h = await twoQuestions();
    h.keys("b");
    expect(await h.submit("Q2: what would it cost?")).toBe("Q2: what would it cost?");
    expect(answered(h.lastSaved()?.held)?.answered).toBe(1);
  });

  it("a filled write-in that ends in a question mark is still the reply", async () => {
    const h = await twoQuestions();
    h.keys("c");
    type(h, "is it needed?");
    h.keys("\r");
    h.keys("r");
    h.keys("f");
    await h.submit(h.editor);
    expect(h.lastSaved()?.held).toBeNull();
    expect(h.lastSaved()?.archived?.sent).toBe(true);
  });
});

describe("the recommendations left", () => {
  it("are taken by y on the review, over nothing already answered", async () => {
    const h = host();
    await h.start();
    await h.turn(
      ["Use SQLite?", "Add caching?"]
        .map(
          (title, i) =>
            `**Q${i + 1}. ${title}**\n\n- **A.** Yes\n- **B.** No\n\n> **Recommended:** A.`,
        )
        .join("\n\n"),
    );
    await h.open();
    h.keys("b");
    h.keys("r");
    expect(h.card).toContain("Take 1 recommended");
    h.keys("y");
    expect(answered(h.lastSaved()?.held)?.answered).toBe(2);
    expect(stepOf(h.lastSaved()?.held, 0)?.entries[1]?.isChosen).toBe(true);
    expect(h.card).not.toContain("recommended");
  });
});

describe("a round that asks some of the same questions again", () => {
  it("keeps their answers, and sets nothing aside where all were kept", async () => {
    const h = await twoQuestions();
    h.keys("b");
    await h.turn(ONE_Q);
    expect(answered(h.lastSaved()?.held)?.answered).toBe(1);
    expect(h.lastSaved()?.aside).toBeNull();
    expect(h.notice).toBe("");
  });
});

describe("a session another version saved", () => {
  it("keeps its answers, whatever else it holds that this one doesn't know", async () => {
    const h = await twoQuestions();
    h.keys("b");
    const saved = h.lastSaved()!;
    const { several: _several, ...item } = saved.held!.form.items[0]!;
    h.entries.push({
      type: "custom",
      customType: ENTRY,
      data: {
        ...saved,
        held: {
          ...saved.held,
          later: true,
          form: { ...saved.held!.form, items: [item, saved.held!.form.items[1]] },
        },
        typing: { form: "x", kind: "drawing", step: 0, text: "?" },
      },
    });
    const later = host(h.entries);
    await later.start();
    await later.open();
    later.keys("j");
    later.keys("a");
    expect(answered(later.lastSaved()?.held)?.reply).toBe("Q1: B\nQ2: A");
  });
});
