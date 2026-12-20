// The editor bridge enables inline underlines; explicit review also works in stock pi.

import type {
  ExtensionAPI,
  ExtensionContext,
  ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import { Key, matchesKey } from "@earendil-works/pi-tui";
import type { Component, TUI, TuiMouseEvent, TuiMouseEventResult } from "@earendil-works/pi-tui";

import { nodeHost } from "@agents/host/node.ts";
import { buttonRows } from "@agents/kit-buttons/terminal.ts";
import { closeOf } from "@agents/kit-frame/contract.ts";
import { cellAt, paintLines, type Painted } from "@agents/kit-core/paint/pi.ts";
import { promptStand } from "@agents/kit-core/paint/pi-host.ts";
import { sheetRoom } from "@agents/kit-sheet/contract.ts";
import { sheet } from "@agents/kit-sheet/terminal.ts";

import { applyEdits, CHECK, checkPrompt, replyBudget, withExtras } from "./lib/spellfix.ts";
import type { Extra, Miss, Verdict } from "./lib/spellfix.ts";
import {
  CHECK_DELAY_MS,
  PREFETCH_DELAY_MS,
  createWordState,
  forgetDraft,
  isShellDraft,
  wordsOver,
  wordsToAdd,
} from "./lib/words.ts";
import type { Words } from "./lib/words.ts";
import {
  ABOVE,
  applyOverrides,
  findingKey,
  markOfHit,
  reviewBody,
  reviewButtons,
  reviewCaption,
  reviewHeight,
  reviewNotice,
  reviewWindow,
  rowsAbovePrompt,
  REVIEW_HIT,
  reviewWidth,
  rowOfHit,
  toFindings,
  type Finding,
  type ReviewView,
} from "./lib/review.ts";
import { type Bridge, type Draft, followEditor } from "./pi/editor.ts";
import { sideCall } from "./pi/side-call.ts";

const HUNSPELL = process.env.PI_SPELLFIX_HUNSPELL || "hunspell";
const DICTIONARIES = process.env.PI_SPELLFIX_DICTS || "en_US";
const PERSONAL = process.env.PI_SPELLFIX_PERSONAL || "";
// Not DeepSeek Flash: its endpoint spends seconds on reasoning for this prompt, and
// the review waits on the call. Haiku answers every word in about a second.
const MODEL = process.env.PI_SPELLFIX_MODEL || "anthropic/claude-haiku-5-5";
const PREFETCH = !["0", "false", "no"].includes(
  (process.env.PI_SPELLFIX_PREFETCH ?? "1").toLowerCase(),
);

/** The widget's key: the empty mark above the prompt the review stands on. While closed, none. */
const WIDGET = "spellfix-review";

const WORD_IN_TEXT = /[\p{L}]+(?:['’][\p{L}]+)*/gu;
// SGR and APC, the only escapes the editor draws with. Text between them is
// safe to style without corrupting a sequence.
const ESCAPE = /\x1b\[[0-9;:?]*[ -/]*[@-~]|\x1b_[^\x07]*\x07/g;

/**
 * Words skipped in the review (forgotten once the draft is submitted or cleared) and auto-added
 * words taken back: the model's "correct" leaves those flagged for this draft.
 */
const state = createWordState();
const { ignored, unadded } = state;
/** What the last Apply (or manual `d`) changed, for `/spellfix undo`. */
let lastApplied: { before: string; after: string; learned: string[] } | undefined;

/** The live TUI session; the bridge's hooks act only while there is one. */
let live: ExtensionContext | undefined;
/** What records a check's usage in the session, so pi's cost counts it. */
let usage: Pick<ExtensionAPI, "appendUsage"> | undefined;
/** The prompt editor a publisher offered, when one did. */
let bridge: Bridge | undefined;
/** The prompt editor that reported the latest edit. */
let editor: Draft | undefined;
/** The editor on screen: the bridge's, or the one that last reported an edit. */
const promptEditor = () => bridge?.current() ?? editor;
/** Its text at that edit: a cursor move reports an edit too, and needs no check. */
let editedText: string | undefined;
/** The words the editor underlines: by word, not offset, so every occurrence is marked. */
let underlined: ReadonlySet<string> = new Set();
let timer: ReturnType<typeof setTimeout> | undefined;
let prefetchTimer: ReturnType<typeof setTimeout> | undefined;
let prefetchAbort: AbortController | undefined;
let checkId = 0;
/**
 * Bumped on session start and shutdown: a ctx captured before the bump is unusable,
 * so anything holding one across an await checks its gen first.
 */
let sessionGen = 0;
let suspended = false;

/**
 * The last model answer, kept for reopening the review on the same draft
 * without paying for it again.
 */
type BatchResult = { verdicts: Map<string, Verdict>; extras: Extra[] };
let batch: ({ text: string } & BatchResult) | undefined;
/** A model call currently running for a draft, shared between prefetch and an open review. */
let inFlight: { text: string; promise: Promise<BatchResult | undefined> } | undefined;

function toast(
  ctx: ExtensionContext,
  message: string,
  level: "info" | "warning" | "error" = "info",
) {
  ctx.ui.notify(message, level);
}

/** The word layer over this machine's processes and files, with the settings `PI_SPELLFIX_*` give. */
function wordsOf(gen: number, ctx: ExtensionContext): Words {
  return wordsOver(
    nodeHost(),
    {
      hunspell: HUNSPELL,
      dictionaries: DICTIONARIES,
      personal: PERSONAL,
      // hunspell can fail after the session its ctx belongs to is gone.
      say: (message) => {
        if (gen !== sessionGen) return false;
        toast(ctx, message, "error");
      },
    },
    state,
  );
}

/** Writes words to the personal dictionary; answers whether a dictionary took them. */
async function learnWords(gen: number, ctx: ExtensionContext, words: readonly string[]) {
  return wordsOf(gen, ctx).addWords(words);
}

/** Stops any scheduled or running speculative prefetch. */
function cancelPrefetch(nextText?: string) {
  if (prefetchTimer) {
    clearTimeout(prefetchTimer);
    prefetchTimer = undefined;
  }
  if (prefetchAbort && (nextText === undefined || inFlight?.text !== nextText)) {
    prefetchAbort.abort();
    prefetchAbort = undefined;
    inFlight = undefined;
  }
}

/** Asks the model once for `text` and parses the answer; shares the call via `inFlight`. */
function runModelCall(
  gen: number,
  ctx: ExtensionContext,
  text: string,
  flagged: readonly Miss[],
  signal: AbortSignal,
): Promise<BatchResult | undefined> {
  if (inFlight?.text === text) return inFlight.promise;
  const promise = (async (): Promise<BatchResult | undefined> => {
    const reply = await askModel(gen, ctx, text, flagged, signal);
    if (reply === undefined || gen !== sessionGen) return undefined;
    const result = await wordsOf(gen, ctx).readAnswer(reply, text, flagged, false);
    if (gen !== sessionGen) return undefined;
    batch = { text, ...result };
    return result;
  })();
  const entry = { text, promise };
  inFlight = entry;
  void promise.finally(() => {
    if (inFlight === entry) inFlight = undefined;
  });
  return promise;
}

/** The model's reply to a check of `text`, or nothing when it failed or the review was closed. */
async function askModel(
  gen: number,
  ctx: ExtensionContext,
  text: string,
  flagged: readonly Miss[],
  signal: AbortSignal,
): Promise<string | undefined> {
  const distinct = new Set(flagged.map((m) => m.word));
  const reply = await sideCall(ctx, {
    system: CHECK,
    prompt: checkPrompt(text, flagged),
    model: MODEL,
    maxTokens: replyBudget(distinct.size),
    timeoutMs: 20_000,
    signal,
    record: usage && { pi: usage, kind: "spellfix", note: "spelling check" },
  });
  if ("text" in reply) return reply.text;
  // Closing the review aborts the call on purpose; a replaced session has no UI left.
  if (signal.aborted || gen !== sessionGen) return undefined;
  toast(ctx, `spellfix: ${MODEL} failed: ${reply.error}`, "warning");
  return undefined;
}

function setUnderlined(misses: readonly (Miss | Extra)[]) {
  const words = new Set(misses.map((m) => m.word));
  if (words.size === 0 && underlined.size === 0) return;
  underlined = words;
  promptEditor()?.requestRender();
}

/** The cached batch's extras when it is for `text`, skipped words left out. */
function cachedExtras(text: string): Extra[] {
  return batch?.text === text ? batch.extras.filter((x) => !ignored.has(x.word)) : [];
}

/**
 * The draft as the editor holds it, a large paste still its `[paste #n]`
 * marker: the words in a paste are neither checked nor sent to the model.
 */
function draftText(ctx: ExtensionContext): string {
  return promptEditor()?.getText() ?? ctx.ui.getEditorText();
}

/** The cursor as an offset into `getText`, for "nearest misspelling". */
function cursorOffset(draft: Draft): number {
  const { line, col } = draft.getCursor();
  const lines = draft.getLines();
  let offset = 0;
  for (let i = 0; i < line && i < lines.length; i++) offset += lines[i]!.length + 1;
  return offset + col;
}

/** Puts back a draft read with `draftText`, keeping the pastes its markers name. */
function writeDraft(ui: ExtensionUIContext, text: string) {
  const draft = promptEditor();
  if (draft) draft.replaceText(text);
  else ui.setEditorText(text);
}

/* ------------------------------------------------------------------ editor */

function styleWords(
  line: string,
  words: ReadonlySet<string>,
  style: (word: string) => string,
): string {
  let out = "";
  let last = 0;
  for (const m of line.matchAll(ESCAPE)) {
    const index = m.index!;
    out += line
      .slice(last, index)
      .replace(WORD_IN_TEXT, (word) => (words.has(word) ? style(word) : word));
    out += m[0];
    last = index + m[0].length;
  }
  return (
    out + line.slice(last).replace(WORD_IN_TEXT, (word) => (words.has(word) ? style(word) : word))
  );
}

/** The prompt editor's line with the misspelled words underlined. */
function underline(line: string): string {
  if (underlined.size === 0 || !live) return line;
  const theme = live.ui.theme;
  return styleWords(line, underlined, (word) =>
    theme.style(word, { fg: "error", underline: true }),
  );
}

/** Tells spellfix the prompt editor's draft changed; it repaints the editor once a check lands. */
function onEdit(draft: Draft) {
  editor = draft;
  const text = draft.getText();
  if (text === editedText) return;
  editedText = text;
  cancelPrefetch(text);
  if (live) scheduleCheck(sessionGen, live);
}

/* ------------------------------------------------------------------ review */

/**
 * The review overlay. It owns the draft text while open: every applied fix
 * writes the whole editor text, since pi exposes no range replace. The editor
 * is not focused meanwhile, so no edit can land between reads.
 */
class Review implements Component {
  private text: string;
  private findings: Finding[] = [];
  private index = 0;
  private top = 0;
  private checking = true;
  private closed = false;
  private applying = false;
  private pendingAll = false;
  private aiError: string | undefined;
  private pendingAdd: string[] = [];
  private overrides: Record<string, boolean> = {};
  private flagged: Miss[] = [];
  /** Findings the window shows, as the last drawing had room for. */
  private height = 3;
  /** What the last drawing painted, for the controls under the pointer. */
  private drawn: Painted | undefined;
  private hover: string | undefined;
  private readonly abort = new AbortController();

  constructor(
    private readonly tui: TUI,
    private readonly gen: number,
    private readonly ctx: ExtensionContext,
    private readonly ui: ExtensionUIContext,
    text: string,
    private readonly cursor: number,
    /** Rows from the prompt's rule to the bottom: the sheet stands on them. */
    private readonly below: () => number,
    private readonly done: () => void,
  ) {
    this.text = text;
  }

  /** The review outlives its ctx when the session is replaced under it. */
  private get live(): boolean {
    return this.gen === sessionGen && !this.closed;
  }

  async start() {
    this.flagged = await wordsOf(this.gen, this.ctx).findMisses(this.text);
    if (!this.live) return;
    this.findings = applyOverrides(toFindings(this.flagged, [], new Map()), this.overrides);
    this.focusNearest();
    this.tui.requestRender();
    if (batch?.text === this.text) this.restore(batch);
    else void this.runModel();
  }

  private focusNearest() {
    this.index = 0;
    for (let i = 0; i < this.findings.length; i++) {
      const item = this.findings[i]!;
      const at = item.offsets[0]!;
      const best = this.findings[this.index]!.offsets[0]!;
      const distance = (m: Miss) =>
        this.cursor < m.start ? m.start - this.cursor : Math.max(0, this.cursor - m.end);
      if (distance(at) < distance(best)) this.index = i;
    }
  }

  private close() {
    if (this.closed) return;
    this.closed = true;
    this.abort.abort();
    this.done();
  }

  private clampIndex() {
    this.index = Math.max(0, Math.min(this.index, this.findings.length - 1));
  }

  private repaint() {
    this.tui.requestRender();
  }

  /** The model has answered or failed: a waiting Apply can run. */
  private settle() {
    this.checking = false;
    this.repaint();
    if (this.pendingAll) {
      this.pendingAll = false;
      void this.applyChecked();
    }
  }

  /** Rebuilds the findings from the current answer, keeping explicit user toggles and focus. */
  private fill(verdicts: ReadonlyMap<string, Verdict>, extras: readonly Extra[]) {
    const focus = this.findings[this.index]?.word;
    const findings = toFindings(this.flagged, extras, verdicts).filter((f) => {
      if (ignored.has(f.word)) return false;
      // A word the model calls correct is staged for learning on Apply, unless taken back.
      return !(verdicts.get(f.word)?.kind === "correct" && !unadded.has(f.word));
    });
    this.findings = applyOverrides(findings, this.overrides);
    this.index = Math.max(
      0,
      focus === undefined
        ? 0
        : Math.max(
            0,
            findings.findIndex((f) => f.word === focus),
          ),
    );
  }

  /** Applies a cached or freshly received answer without mutating the personal dictionary yet. */
  private restore(result: BatchResult) {
    this.pendingAdd = PERSONAL ? wordsToAdd(state, result.verdicts) : [];
    this.fill(
      result.verdicts,
      result.extras.filter((x) => !ignored.has(x.word)),
    );
    this.settle();
  }

  /** The model's batch for the draft at open; reuses an in-flight prefetch when available. */
  private async runModel() {
    const sent = this.text;
    const result = await runModelCall(this.gen, this.ctx, sent, this.flagged, this.abort.signal);
    if (!this.live) return;
    if (!result) {
      this.aiError = "no answer";
      this.settle();
      return;
    }
    this.restore(result);
  }

  /** Writes every checked finding into the draft, commits auto-learned words, and closes. */
  private async applyChecked() {
    if (this.applying || this.closed) return;
    const edits = this.findings
      .filter((f) => f.checked && f.fix !== null)
      .flatMap((f) => f.offsets.map((o) => ({ start: o.start, end: o.end, text: f.fix! })));
    if (this.checking && edits.length === 0) {
      this.pendingAll = true;
      this.repaint();
      return;
    }
    if (edits.length === 0 && this.pendingAdd.length === 0) {
      toast(this.ctx, "Nothing selected to apply", "info");
      return;
    }
    this.applying = true;
    const before = this.text;
    const after = edits.length > 0 ? applyEdits(before, edits) : before;
    const learned: string[] = [];
    if (this.pendingAdd.length > 0 && PERSONAL) {
      const isAdded = await learnWords(this.gen, this.ctx, this.pendingAdd);
      if (!this.live) return;
      if (isAdded) learned.push(...this.pendingAdd);
    }
    if (after !== before) {
      this.text = after;
      batch = undefined;
      writeDraft(this.ui, after);
    }
    if (after !== before || learned.length > 0) {
      lastApplied = { before, after, learned };
    }
    if (after === before && learned.length > 0) {
      toast(this.ctx, `spellfix: learned ${learned.join(", ")}`, "info");
    }
    this.close();
  }

  private toggle() {
    const finding = this.findings[this.index];
    if (!finding) return;
    finding.checked = !finding.checked;
    this.overrides[findingKey(finding)] = finding.checked;
    this.repaint();
  }

  /** Adds the focused word to the personal dictionary and takes its rows off the list. */
  private async keep() {
    const finding = this.findings[this.index];
    // Extras are typos the model found; none belongs in the dictionary.
    if (!finding || finding.kind === "real word") return;
    if (!PERSONAL) {
      toast(this.ctx, "spellfix: no personal dictionary configured", "warning");
      return;
    }
    const isAdded = await learnWords(this.gen, this.ctx, [finding.word]);
    if (!this.live) return;
    if (isAdded) {
      lastApplied = {
        before: lastApplied?.after === this.text ? lastApplied.before : this.text,
        after: this.text,
        learned: [...new Set([...(lastApplied?.learned ?? []), finding.word])],
      };
    }
    this.findings = this.findings.filter((f) => f.word !== finding.word);
    this.pendingAdd = this.pendingAdd.filter((w) => w !== finding.word);
    this.clampIndex();
    this.repaint();
    if (this.findings.length === 0 && this.pendingAdd.length === 0) this.close();
  }

  private move(by: number) {
    if (this.findings.length === 0) return;
    this.index = (this.index + by + this.findings.length) % this.findings.length;
    this.repaint();
  }

  /** What the drawing reads: the review's state, in the shape the kit's rows take. */
  private view(): ReviewView {
    return {
      text: this.text,
      findings: this.findings,
      index: this.index,
      top: this.top,
      height: this.height,
      isChecking: this.checking,
      isPendingAll: this.pendingAll,
      aiError: this.aiError,
      pendingAdd: this.pendingAdd,
      hasPersonal: Boolean(PERSONAL),
      hover: this.hover,
    };
  }

  invalidate(): void {}

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c"))) {
      this.close();
      return;
    }
    if (matchesKey(data, Key.pageUp)) {
      this.move(-this.height);
      return;
    }
    if (matchesKey(data, Key.pageDown)) {
      this.move(this.height);
      return;
    }
    if (matchesKey(data, Key.home)) {
      this.index = 0;
      this.repaint();
      return;
    }
    if (matchesKey(data, Key.end)) {
      this.index = Math.max(0, this.findings.length - 1);
      this.repaint();
      return;
    }
    if (matchesKey(data, Key.up) || matchesKey(data, "k") || matchesKey(data, "p")) {
      this.move(-1);
      return;
    }
    if (matchesKey(data, Key.down) || matchesKey(data, "j") || matchesKey(data, "n")) {
      this.move(1);
      return;
    }
    if (matchesKey(data, "space")) {
      this.toggle();
      return;
    }
    if (matchesKey(data, Key.enter) || matchesKey(data, Key.return)) {
      void this.applyChecked();
      return;
    }
    if (matchesKey(data, "d")) {
      void this.keep();
      return;
    }
  }

  /**
   * A press of a row, its mark, a button or the frame's Close: the mouse does what the key
   * beside the same control does. Hover bolds the row's label; the pointer stays where it is.
   */
  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (event.type === "wheel") {
      this.move(Math.sign(event.wheelDelta ?? 0));
      return { handled: true };
    }
    const drawn = this.drawn;
    const hit = drawn
      ? (cellAt(drawn.cells[event.y], event.x)?.hit ?? drawn.hits[event.y])
      : undefined;
    if (event.type === "move") {
      if (hit === this.hover) return undefined;
      this.hover = hit;
      this.repaint();
      return { handled: true, render: true };
    }
    if (event.type !== "click" || event.button !== "left") return undefined;
    if (hit !== undefined) this.press(hit);
    return { handled: true };
  }

  private press(hit: string) {
    if (closeOf(hit) === "close") {
      this.close();
      return;
    }
    if (hit === REVIEW_HIT.applyAll) {
      void this.applyChecked();
      return;
    }
    if (hit === REVIEW_HIT.toggle) {
      this.toggle();
      return;
    }
    if (hit === REVIEW_HIT.keep) {
      void this.keep();
      return;
    }
    const mark = markOfHit(hit);
    if (mark !== undefined) {
      this.index = mark;
      this.toggle();
      return;
    }
    const row = rowOfHit(hit);
    if (row !== undefined) {
      this.index = row;
      this.repaint();
    }
  }

  render(width: number): string[] {
    const room = sheetRoom(width);
    const base = this.view();
    const footer = buttonRows({ rows: reviewButtons(base, this.hover), wrap: true }, room);
    const noticeLine = reviewNotice(base, room);
    // Standing on the prompt's rule leaves the draft in sight; a pi that cannot be measured keeps
    // the closed sheet at the bottom edge, as before.
    const below = this.below();
    const foot = below > 0 ? "none" : "edge";
    this.height = reviewHeight(rowsAbovePrompt(this.tui.terminal.rows, below), {
      footer: footer.length,
      notice: noticeLine !== undefined,
      foot,
    });
    this.top = reviewWindow(this.index, this.findings.length, this.height, this.top).top;
    const view = this.view();
    const lines = sheet({
      width,
      title: "spellfix",
      caption: reviewCaption(view),
      close: { hover: closeOf(this.hover) },
      body: reviewBody(view, room),
      ...(noticeLine ? { notice: noticeLine } : {}),
      footer,
      foot,
    });
    this.drawn = paintLines(this.ui.theme, lines, width, { fill: true });
    return this.drawn.lines;
  }
}

/* ------------------------------------------------------------------- wiring */

function scheduleCheck(gen: number, ctx: ExtensionContext) {
  if (suspended || gen !== sessionGen) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void refreshUnderlines(gen, ctx);
  }, CHECK_DELAY_MS);
}

/** Underlines the draft's misspellings and schedules speculative model prefetch when flagged. */
async function refreshUnderlines(gen: number, ctx: ExtensionContext) {
  if (gen !== sessionGen) return;
  const id = ++checkId;
  const text = draftText(ctx);
  if (!text.trim() || isShellDraft(text)) {
    cancelPrefetch();
    setUnderlined([]);
    return;
  }
  const hunspellMisses = await wordsOf(gen, ctx).findMisses(text);
  if (id !== checkId || gen !== sessionGen) return;
  setUnderlined(withExtras(hunspellMisses, cachedExtras(text)));
  if (
    PREFETCH &&
    !suspended &&
    hunspellMisses.length > 0 &&
    batch?.text !== text &&
    inFlight?.text !== text
  ) {
    if (prefetchTimer) clearTimeout(prefetchTimer);
    prefetchTimer = setTimeout(() => {
      prefetchTimer = undefined;
      void startPrefetch(gen, ctx, text, hunspellMisses);
    }, PREFETCH_DELAY_MS);
  }
}

/** Prefetches the model's answer in the background without mutating the personal dictionary. */
async function startPrefetch(
  gen: number,
  ctx: ExtensionContext,
  text: string,
  flagged: readonly Miss[],
) {
  if (!PREFETCH || suspended || gen !== sessionGen || draftText(ctx) !== text) return;
  if (batch?.text === text || inFlight?.text === text) return;
  const abort = new AbortController();
  prefetchAbort = abort;
  const result = await runModelCall(gen, ctx, text, flagged, abort.signal);
  if (prefetchAbort === abort) prefetchAbort = undefined;
  if (result && gen === sessionGen && !suspended && draftText(ctx) === text) {
    setUnderlined(
      withExtras(
        flagged,
        result.extras.filter((x) => !ignored.has(x.word)),
      ),
    );
  }
}

async function openReview(ctx: ExtensionContext) {
  if (ctx.mode !== "tui") {
    toast(ctx, "spellfix: the review needs the interactive UI", "warning");
    return;
  }
  const text = draftText(ctx);
  if (!text.trim()) {
    toast(ctx, "No misspellings", "info");
    return;
  }
  if (isShellDraft(text)) {
    toast(ctx, "spellfix: shell commands aren't spellchecked", "info");
    return;
  }
  const gen = sessionGen;
  const focused = promptEditor();
  const cursor = focused ? cursorOffset(focused) : text.length;
  suspended = true;
  if (timer) clearTimeout(timer);
  // The sheet stands on the prompt's rule, found by a mark above the prompt. The mark is mounted
  // only while open, and draws no row, so a session without the review is unchanged.
  let surface: TUI | undefined;
  const stand = promptStand(() => surface, { width: reviewWidth, above: ABOVE });
  ctx.ui.setWidget(WIDGET, () => stand.mark);
  try {
    await ctx.ui.custom<void>(
      (tui, _theme, _kb, done) => {
        surface = tui;
        const review = new Review(tui, gen, ctx, ctx.ui, text, cursor, stand.below, done);
        void review.start();
        return review;
      },
      { overlay: true, overlayOptions: stand.overlayOptions },
    );
  } finally {
    ctx.ui.setWidget(WIDGET, undefined);
    suspended = false;
    if (gen === sessionGen) scheduleCheck(gen, ctx);
  }
}

/** `/spellfix undo`: reverts the last applied draft fix and removes any words it learned. */
async function undoLast(ctx: ExtensionContext) {
  const last = lastApplied;
  if (!last) {
    toast(ctx, "spellfix: nothing to undo", "info");
    return;
  }
  lastApplied = undefined;
  const parts: string[] = [];
  if (last.before !== last.after && draftText(ctx) === last.after) {
    writeDraft(ctx.ui, last.before);
    parts.push("reverted draft");
  }
  if (last.learned.length > 0) {
    await wordsOf(sessionGen, ctx).removeWords(last.learned);
    parts.push(`removed ${last.learned.join(", ")} from the dictionary`);
  }
  toast(
    ctx,
    parts.length ? `spellfix: ${parts.join(" and ")}` : "spellfix: nothing to undo",
    "info",
  );
}

export default function (pi: ExtensionAPI) {
  usage = pi;
  // Without a publisher the commands and the review still work on pi's own editor text:
  // the underline and the recheck are the only parts that need the editor's hooks.
  followEditor(pi, (offered) => {
    bridge = offered;
    offered.add({ decorateLine: underline, onEdit });
    if (live) scheduleCheck(sessionGen, live);
  });
  pi.registerShortcut("ctrl+q", {
    description: "Review spelling in the prompt draft",
    handler: (ctx) => openReview(ctx),
  });

  pi.registerCommand("spellfix", {
    description: "Review the draft's spelling, or `undo` the last applied fix and learned words",
    handler: async (args, ctx) => {
      if (args.trim() === "undo") return undoLast(ctx);
      return openReview(ctx);
    },
  });

  pi.registerCommand("spellcheck", {
    description: "Review spelling in the prompt draft",
    handler: async (_args, ctx) => openReview(ctx),
  });

  pi.on("session_start", (_event, ctx) => {
    sessionGen++;
    const gen = sessionGen;
    cancelPrefetch();
    forgetDraft(state);
    state.warned = false;
    lastApplied = undefined;
    batch = undefined;
    inFlight = undefined;
    suspended = false;
    if (ctx.mode !== "tui") return;
    live = ctx;
    // hunspell neither creates a missing personal dictionary nor saves into one.
    void wordsOf(gen, ctx).ensurePersonal();
    scheduleCheck(gen, ctx);
  });

  pi.on("session_shutdown", () => {
    sessionGen++;
    if (timer) clearTimeout(timer);
    timer = undefined;
    cancelPrefetch();
    checkId++;
    suspended = false;
    live = undefined;
    editor = undefined;
    editedText = undefined;
    underlined = new Set();
    batch = undefined;
    inFlight = undefined;
  });

  // A submitted or cleared draft starts with a clean ignore list, as in the Claude Code mod.
  pi.on("input", () => {
    forgetDraft(state);
    cancelPrefetch();
  });
}
