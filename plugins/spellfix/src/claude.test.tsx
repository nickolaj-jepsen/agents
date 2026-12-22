import type { On, PromptBox, PromptEditInput, PromptEditResult } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine, MockClock, Mounted } from "claude-code/testing";
import { notice } from "@agents/kit-notice/terminal.ts";
import { paintLines, SEAT } from "@agents/kit-core/paint/claude.tsx";
import { expectNative } from "@agents/kit-core/paint/checks.tsx";

const BAND = {
  plugin: "spellfix",
  component: "AbovePrompt",
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const;

const OPTIONS = { options: { personalDictionary: "/personal.dic" } };
const NO_PREFETCH = { options: { personalDictionary: "/personal.dic", prefetch: false } };

const usage = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

type World = {
  clock: MockClock;
  box: PromptBox;
  files: Map<string, string>;
  asked: (Record<string, unknown> | undefined)[];
  ring?: string;
};

const DICT: Record<string, string[]> = {
  teh: ["the", "tech"],
  qiuck: ["quick", "quack"],
  recieve: ["receive"],
  Jepsen: ["Jensen"],
  claude: ["clause"],
};

function haikuSays(say: Record<string, string> = {}, extras = "") {
  return (prompt: string) =>
    [...prompt.matchAll(/⟦(.+?)⟧/g)]
      .map(([, w = ""]) => say[w] ?? `<word text="${w}" verdict="fix">${DICT[w]?.[0]}</word>`)
      .join("\n") + extras;
}

const personal = (w: World) =>
  new Set((w.files.get("/personal.dic") ?? "").split("\n").filter(Boolean));

function asJson(said: string): string {
  if (!/^\s*</.test(said)) return said;
  const words = [
    ...said.matchAll(/<word text="([^"]+)" verdict="(\w+)"\s*(?:\/>|>([^<]*)<\/word>)/g),
  ].map(([, text, verdict, fix = ""]) => ({ text, verdict, fix }));
  const extras = [
    ...said.matchAll(
      /<extra word="([^"]+)" nth="(\d+)"(?:\s+context="([^"]*)")?>([^<]+)<\/extra>/g,
    ),
  ].map(([, word, nth, context = "", fix]) => ({ word, nth: Number(nth), context, fix }));
  return JSON.stringify({ words, extras });
}

function world(
  on: On,
  haiku: (prompt: string) => string | Promise<string> = haikuSays(),
  offline = false,
): World {
  const w: World = {
    clock: mock.clock(on),
    box: { text: "", cursor: 0 },
    files: new Map(),
    asked: [],
  };
  const known = (word: string) => !(word in DICT) || personal(w).has(word);

  on("prompt.read", () => ({ value: w.box }));
  on("ui.focus", { plugin: "*" }, (_, e) => {
    w.ring = e.element;
    return {};
  });
  on("prompt.fill", (_, e) => {
    w.box = { text: e.text, cursor: e.cursor ?? e.text.length };
    return { isFilled: true };
  });
  on("prompt.edit", (_, e) => {
    const text = `${e.text.slice(0, e.start)}${e.inputText}${e.text.slice(e.end)}`;
    return { text, cursor: e.start + e.inputText.length };
  });
  on("prompt.change", (_, e) => ({ text: e.text }));

  on("fs.read", (_, e) => {
    const text = w.files.get(e.path);
    if (text === undefined) throw new Error(`ENOENT: ${e.path}`);
    return { value: text };
  });
  on("fs.exists", (_, e) => ({ value: w.files.has(e.path) }));
  const versions = new Map<string, number>();
  on("fs.stat", (_, e) => {
    if (!w.files.has(e.path)) throw new Error(`stat ${e.path} failed: ENOENT`);
    return {
      value: {
        kind: "file",
        size: w.files.get(e.path)!.length,
        mtimeMs: 0,
        isLink: false,
        version: versions.get(e.path) ?? 1,
      },
    };
  });
  on("fs.write", (_, e) => {
    const now = w.files.has(e.path) ? (versions.get(e.path) ?? 1) : 0;
    if (e.ifVersion !== undefined && e.ifVersion !== now) {
      return { value: { isSet: false, version: now } };
    }
    w.files.set(e.path, e.text);
    versions.set(e.path, now + 1);
    return { value: { isSet: true, version: now + 1 } };
  });
  on("process.run", (_, e) => {
    const lines = (e.init?.stdin ?? "").split("\n").filter(Boolean);
    let stdout = "";
    if (e.argv[1] === "-l") {
      stdout = lines.filter((word) => !known(word)).join("\n");
    } else {
      for (const line of lines) {
        if (line.startsWith("*")) {
          w.files.set("/personal.dic", `${w.files.get("/personal.dic") ?? ""}${line.slice(1)}\n`);
        }
      }
    }
    return {
      value: {
        exitCode: 0,
        stdout,
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("model.complete", async (_, e) => {
    w.asked.push(e.schema);
    if (offline) return { deny: "offline" };
    const said = await haiku(e.prompt);
    return { value: { isAnswered: true, text: e.schema ? asJson(said) : said, usage } };
  });
  on("ui.toast", () => ({ value: undefined }));
  on("ui.render", ($, e) =>
    paintLines($.ui.resolve(e), notice({ text: "engine", width: 80, status: "text" })),
  );
  return w;
}

function edit($: Engine, e: Omit<PromptEditInput, "origin">) {
  const prompt = $.prompt as unknown as { edit: (e: PromptEditInput) => Promise<PromptEditResult> };
  return prompt.edit({ origin: { kind: "composer" }, ...e });
}

async function paste($: Engine, w: World, text: string, cursor = text.length, waitMs = 400) {
  await edit($, { text: "", cursor: 0, start: 0, end: 0, inputText: text });
  w.box = { text, cursor };
  await w.clock.advance(waitMs);
}

async function typeChar($: Engine, w: World, k: string) {
  const { text, cursor } = w.box;
  w.box = await edit($, {
    key: { key: k },
    text,
    cursor,
    start: cursor,
    end: cursor,
    inputText: k,
  });
  await w.clock.settle();
}

async function openReview(
  $: Engine,
  w: World,
  surface: "terminal" | "desktop" | "vscode" = "terminal",
) {
  const band = await $.ui.mount({ ...BAND, surface });
  await band.press({ key: (await band.find({ key: "spellfix" })) ? "spellfix" : "kit-action" });
  await w.clock.settle();
  return band;
}

async function shownStatus(band: Pick<Mounted, "findAll">) {
  for (const e of await band.findAll({})) {
    if (e.type === "Button" || e.type === "Text") {
      const m = /\d+ (?:misspelled|fix(?:es)? ready)/.exec(e.text ?? "")?.[0];
      if (m) return m;
    }
  }
  return "";
}

for (const surface of ["terminal", "desktop", "vscode"] as const) {
  test(
    `the band counts misspellings and shows none without them (${surface})`,
    NO_PREFETCH,
    async ($, on) => {
      const w = world(on);

      await paste($, w, "the quick fox");
      const clean = await $.ui.mount({ ...BAND, surface });
      expect(await shownStatus(clean)).toBe("");
      await clean.unmount();

      await paste($, w, "teh qiuck fox");
      const band = await $.ui.mount({ ...BAND, surface });
      expect(await shownStatus(band)).toBe("2 misspelled");
      expect(w.asked).toHaveLength(0);
      await band.unmount();
    },
  );
}

test(
  "speculative prefetch prepares fixes after typing pauses without writing personal.dic",
  OPTIONS,
  async ($, on) => {
    const w = world(on, haikuSays({ Jepsen: `<word text="Jepsen" verdict="correct"/>` }));

    await paste($, w, "ask Jepsen about teh qiuck fox", 0, 2200);
    expect(w.asked).toHaveLength(1);
    expect(personal(w).has("Jepsen")).toBe(false);

    const band = await $.ui.mount({ ...BAND, surface: "terminal" });
    expect(await shownStatus(band)).toBe("2 fixes ready");
    await band.unmount();
  },
);

test(
  "prefetch that calls every flagged word correct leaves the closed band quiet",
  OPTIONS,
  async ($, on) => {
    const w = world(on, haikuSays({ Jepsen: `<word text="Jepsen" verdict="correct"/>` }));

    await paste($, w, "ask Jepsen about it", 0, 2200);
    expect(w.asked).toHaveLength(1);
    expect(personal(w).has("Jepsen")).toBe(false);

    const band = await $.ui.mount({ ...BAND, surface: "terminal" });
    expect(await shownStatus(band)).toBe("");
    await band.unmount();
  },
);

test(
  "failed prefetch keeps the hunspell count visible instead of hiding the band",
  OPTIONS,
  async ($, on) => {
    const w = world(on, haikuSays(), true);

    await paste($, w, "teh qiuck fox", 0, 2200);
    const band = await $.ui.mount({ ...BAND, surface: "terminal" });
    expect(await shownStatus(band)).toBe("2 misspelled");
    await band.unmount();
  },
);

test(
  "malformed or unsure prefetch keeps the hunspell count visible instead of hiding the band",
  OPTIONS,
  async ($, on) => {
    const w = world(on, () => `{"words":[{"text":"teh","verdict":"fix","fix":"th`);

    await paste($, w, "teh qiuck fox", 0, 2200);
    const band = await $.ui.mount({ ...BAND, surface: "terminal" });
    expect(await shownStatus(band)).toBe("2 misspelled");
    await band.unmount();
  },
);

test(
  "code, paths, flags, shell drafts and the word being typed are skipped",
  NO_PREFETCH,
  async ($, on) => {
    const w = world(on);

    await paste($, w, "`teh` /teh --teh @teh teh_x teh.ts teh2 tehQ recieve");
    const band = await $.ui.mount({ ...BAND, surface: "terminal" });
    expect(await shownStatus(band)).toBe("");

    await paste($, w, "!echo teh qiuck");
    expect(await shownStatus(band)).toBe("");
    expect(w.asked).toHaveLength(0);

    await paste($, w, "recieve it");
    expect(await shownStatus(band)).toBe("1 misspelled");
    await band.unmount();
  },
);

test(
  "batch review applies all checked fixes and preserves cursor position",
  NO_PREFETCH,
  async ($, on) => {
    const w = world(on);

    await paste($, w, "the qiuck fox and teh dog", 6);
    const band = await openReview($, w);
    expect(await band.find({ type: "Text", text: /qiuck/ })).toBeDefined();
    expect(await band.find({ type: "Text", text: /teh/ })).toBeDefined();

    await band.press({ key: "review:apply-all" });
    await w.clock.settle();
    expect(w.box).toEqual({ text: "the quick fox and the dog", cursor: 6 });
    expect(await band.find({ type: "Text", text: /Fixed qiuck → quick, teh → the/ })).toBeDefined();
    await band.unmount();
  },
);

test("toggling off a finding excludes it from Apply", NO_PREFETCH, async ($, on) => {
  const w = world(on);

  await paste($, w, "teh qiuck fox");
  const band = await openReview($, w);
  await band.press({ key: "review:mark:0" });
  await w.clock.settle();
  await band.press({ key: "review:apply-all" });
  await w.clock.settle();
  expect(w.box.text).toBe("teh quick fox");
  await band.unmount();
});

test(
  "pure casing fixes default unchecked and are applied only if toggled on",
  NO_PREFETCH,
  async ($, on) => {
    const w = world(on, haikuSays({ claude: `<word text="claude" verdict="correct"/>` }));

    await paste($, w, "ask claude about teh fox");
    const band = await openReview($, w);
    expect(personal(w).has("claude")).toBe(false);
    expect((await band.find({ key: "review:apply-all" }))?.text).toContain("Apply 1");

    // Toggle claude (index 0) on, then apply both.
    await band.press({ key: "review:mark:0" });
    await w.clock.settle();
    expect((await band.find({ key: "review:apply-all" }))?.text).toContain("Apply 2");
    await band.press({ key: "review:apply-all" });
    await w.clock.settle();
    expect(w.box.text).toBe("ask Claude about the fox");
    await band.unmount();
  },
);

test(
  "pressing Apply while Haiku is checking waits and applies once it lands",
  NO_PREFETCH,
  async ($, on) => {
    let clock: MockClock | undefined;
    const w = world(on, async (prompt) => {
      await clock?.sleep(500);
      return haikuSays()(prompt);
    });
    clock = w.clock;

    await paste($, w, "a qiuck fox");
    const band = await openReview($, w);
    await band.press({ key: "review:apply-all" });
    await w.clock.settle();
    expect(w.box.text).toBe("a qiuck fox");
    expect((await band.find({ key: "review:apply-all" }))?.text).toContain("Waiting…");

    await w.clock.advance(600);
    expect(w.box.text).toBe("a quick fox");
    await band.unmount();
  },
);

test(
  "auto-learned words wait until Apply and Undo reverts both draft and dictionary",
  OPTIONS,
  async ($, on) => {
    const w = world(on, haikuSays({ Jepsen: `<word text="Jepsen" verdict="correct"/>` }));

    await paste($, w, "ask Jepsen about teh fox", 0, 400);
    const band = await openReview($, w);
    expect(personal(w).has("Jepsen")).toBe(false);
    expect(await band.find({ type: "Text", text: /will learn: Jepsen/ })).toBeDefined();

    // Closing without applying leaves personal.dic untouched.
    await band.press({ key: "spellfix" });
    await w.clock.settle();
    expect(personal(w).has("Jepsen")).toBe(false);

    // Reopen and apply: commits Jepsen and fixes teh.
    await band.press({ key: "spellfix" });
    await w.clock.settle();
    await band.press({ key: "review:apply-all" });
    await w.clock.settle();
    expect(personal(w).has("Jepsen")).toBe(true);
    expect(w.box.text).toBe("ask Jepsen about the fox");

    // Undo reverts both the draft and the learned word.
    await band.press({ key: "undo" });
    await w.clock.settle();
    expect(w.box.text).toBe("ask Jepsen about teh fox");
    expect(personal(w).has("Jepsen")).toBe(false);
    await band.unmount();
  },
);

test(
  "typing 8 or 9 after Apply types normally instead of triggering undo or dismiss",
  NO_PREFETCH,
  async ($, on) => {
    const w = world(on);

    await paste($, w, "teh qiuck fox ");
    const band = await openReview($, w);
    await band.press({ key: "review:apply-all" });
    await w.clock.settle();
    expect(w.box.text).toBe("the quick fox ");
    expect(await band.find({ key: "kit-key-8" })).toBeUndefined();
    expect(await band.find({ key: "kit-key-9" })).toBeUndefined();

    await typeChar($, w, "8");
    expect(w.box.text).toBe("the quick fox 8");
    expect(await band.find({ key: "undo" })).toBeUndefined();
    await band.unmount();
  },
);

test(
  "an Enter read with a Tab in the band presses the control Tab moved to",
  NO_PREFETCH,
  async ($, on) => {
    const w = world(on);

    await paste($, w, "teh qiuck fox");
    const band = await openReview($, w);
    const land = (element: string) =>
      $.ui.focus({
        component: "AbovePrompt",
        requestId: "band",
        plugin: "spellfix",
        element,
        origin: { kind: "person" },
      });
    await land("review:apply-all");
    expect(w.ring).toBe(SEAT.rest);
    // Step to Toggle (second button), then Enter toggles row 0 instead of applying.
    await land(SEAT.down);
    expect(w.ring).toBe(SEAT.rest);
    await band.press({ key: SEAT.rest });
    await w.clock.settle();
    expect(w.box.text).toBe("teh qiuck fox");
    expect((await band.find({ key: "review:apply-all" }))?.text).toContain("Apply 1");
    await band.unmount();
  },
);

test("add to dictionary keeps the word from being flagged again", NO_PREFETCH, async ($, on) => {
  const w = world(on, haikuSays({ qiuck: `<word text="qiuck" verdict="unsure"/>` }));

  await paste($, w, "a qiuck fox");
  const band = await openReview($, w);
  await band.press({ key: "review:keep" });
  await w.clock.settle();
  expect(personal(w).has("qiuck")).toBe(true);
  expect(w.box.text).toBe("a qiuck fox");

  await paste($, w, "one more qiuck here");
  expect(await shownStatus(band)).toBe("");
  await band.unmount();
});

test("context-anchored JSON extras disambiguate repeated words", NO_PREFETCH, async ($, on) => {
  const w = world(on, () =>
    JSON.stringify({
      words: [],
      extras: [{ word: "form", nth: 1, context: "sent form home", fix: "from" }],
    }),
  );

  await paste($, w, "a form sent form home");
  const band = await openReview($, w);
  await band.press({ key: "review:apply-all" });
  await w.clock.settle();
  expect(w.asked.every((s) => s?.type === "object")).toBe(true);
  expect(w.box.text).toBe("a form sent from home");
  await band.unmount();
});

test(
  "the XML replies stay available by option, and send no schema",
  {
    options: { personalDictionary: "/personal.dic", replies: "xml", prefetch: false },
  },
  async ($, on) => {
    const w = world(on);

    await paste($, w, "teh qiuck fox");
    const band = await openReview($, w);
    await band.press({ key: "review:apply-all" });
    await w.clock.settle();
    expect(w.asked.every((s) => s === undefined)).toBe(true);
    expect(w.box.text).toBe("the quick fox");
    await band.unmount();
  },
);

for (const [name, reply] of [
  ["malformed", () => `{"words":[{"text":"teh","verdict":"fix","fix":"th`],
  ["empty", () => ""],
] as const) {
  test(
    `JSON replies: a ${name} reply fixes nothing and leaves the draft alone`,
    NO_PREFETCH,
    async ($, on) => {
      const w = world(on, reply);

      await paste($, w, "teh qiuck fox");
      const band = await openReview($, w);
      expect(await band.find({ key: "review:apply-all" })).toBeUndefined();
      expect(w.box.text).toBe("teh qiuck fox");
      await band.unmount();
    },
  );
}

for (const surface of ["desktop", "vscode"] as const) {
  const mount = ($: Engine) => $.ui.mount({ ...BAND, surface });

  test(
    `${surface}: ready prefetch state offers one-click Apply N and passes expectNative`,
    OPTIONS,
    async ($, on) => {
      const w = world(on);

      await paste($, w, "teh qiuck fox", 0, 2200);
      const band = await mount($);
      expect(await band.find({ type: "Text", text: /^2 fixes ready$/ })).toBeDefined();
      expect((await band.find({ type: "Button", key: "spellfix" }))?.text).toBe("Review");
      expect((await band.find({ type: "Button", key: "review:apply-all" }))?.text).toBe("Apply 2");
      await expectNative(band);

      await band.press({ key: "review:apply-all" });
      await w.clock.settle();
      expect(w.box.text).toBe("the quick fox");
      expect(
        await band.find({ type: "Text", text: /^Fixed teh → the, qiuck → quick$/ }),
      ).toBeDefined();
      await expectNative(band);
      await band.unmount();
    },
  );

  test(
    `${surface}: open batch review renders native checklist with one lit Apply button`,
    NO_PREFETCH,
    async ($, on) => {
      const w = world(on);

      await paste($, w, "teh qiuck fox");
      const band = await openReview($, w, surface);
      expect((await band.find({ key: "spellfix" }))?.text).toBe("Close");
      expect((await band.find({ key: "review:apply-all" }))?.text).toBe("Apply 2");
      expect((await band.find({ key: "review:apply-all" }))?.props.variant).toBe("primary");
      await expectNative(band);

      await band.press({ key: "review:mark:0" });
      await w.clock.settle();
      expect((await band.find({ key: "review:apply-all" }))?.text).toBe("Apply 1");
      await expectNative(band);

      await band.press({ key: "review:apply-all" });
      await w.clock.settle();
      expect(w.box.text).toBe("teh quick fox");
      await expectNative(band);
      await band.unmount();
    },
  );

  test(
    `${surface}: a host with no prompt events is read on each redraw`,
    NO_PREFETCH,
    async ($, on) => {
      const w = world(on);

      w.box = { text: "teh qiuck fox ", cursor: 14 };
      const band = await mount($);
      await w.clock.advance(400);
      expect(await shownStatus(band)).toBe("2 misspelled");

      await band.press({ key: "spellfix" });
      await w.clock.settle();
      await band.press({ key: "review:apply-all" });
      await w.clock.settle();
      expect(w.box.text).toBe("the quick fox ");
      expect(
        await band.find({ type: "Text", text: /^Fixed teh → the, qiuck → quick$/ }),
      ).toBeDefined();
      await w.clock.advance(400);
      expect(await shownStatus(band)).toBe("");
      await expectNative(band);

      await band.press({ key: "undo" });
      await w.clock.advance(400);
      expect(w.box.text).toBe("teh qiuck fox ");
      expect(await shownStatus(band)).toBe("2 misspelled");
      await band.unmount();
    },
  );
}

/**
 * The footer, as far as this mod meets it: the notice it published, drawn as a control in the
 * footer's own name. An inline mod is loaded without this file's imports, so no kit draws it.
 */
const footerPlugin = {
  name: "footer",
  register(on: On) {
    /* oxlint-disable react/forbid-elements */
    on("ui.render", { component: "PromptHint" }, async ($, e) => {
      const { Box, Button, Text } = $.ui.resolve(e);
      const { value } = await $.state.get({ plugin: "spellfix", key: "footer" });
      return (
        <Box>
          {value ? (
            <Button key="notice:spellfix" label={value.text} onPress={() => undefined}>
              <Text>{`${value.role}: ${value.text}`}</Text>
            </Button>
          ) : null}
        </Box>
      );
    });
    /* oxlint-enable react/forbid-elements */
  },
};

const HINT = {
  plugin: "footer",
  component: "PromptHint",
  requestId: "footer",
  props: { isDraft: false, isWorking: false, hint: "? for shortcuts" },
  surface: "terminal",
  viewport: { columns: 160, rows: 45 },
} as const;

/** What the footer is told to draw, or undefined for nothing. */
async function footerSays($: Engine) {
  const hint = await $.ui.mount(HINT);
  const found = await hint.find({ type: "Button", key: "notice:spellfix" });
  await hint.unmount();
  return found?.text;
}

test(
  "the footer is told what the closed band says, a press on it opens the review, and the review is the band's",
  { plugins: [footerPlugin], options: { personalDictionary: "/personal.dic" } },
  async ($, on) => {
    const w = world(on);
    expect(await footerSays($)).toBeUndefined();
    await paste($, w, "a teh fox", 0, 600);
    expect(await footerSays($)).toBe("warning: 1 misspelled");
    await w.clock.advance(2000);
    expect(await footerSays($)).toBe("warning: 1 fix ready");

    const hint = await $.ui.mount(HINT);
    await hint.press({ key: "notice:spellfix" });
    await hint.unmount();
    expect(await footerSays($)).toBeUndefined();
    const band = await $.ui.mount({ ...BAND, surface: "terminal" });
    expect(await band.find({ text: /1 to apply/ })).toBeDefined();
    // The band's own way out: closed again, the count is the footer's.
    await band.press({ key: "spellfix" });
    await band.unmount();
    expect(await footerSays($)).toBe("warning: 1 fix ready");
  },
);
