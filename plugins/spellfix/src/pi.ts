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

import { applyEdits, CHECK, checkPrompt, replyBudget, shift, withExtras } from "./lib/spellfix.ts";
import type { Extra, Miss, Splice, Verdict } from "./lib/spellfix.ts";
import {
  CHECK_DELAY_MS,
  createWordState,
  forgetDraft,
  isShellDraft,
  wordsOver,
  wordsToAdd,
} from "./lib/words.ts";
import type { Words } from "./lib/words.ts";
import {
  ABOVE,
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

/** The widget's key: the empty mark above the prompt the review stands on. While closed, none. */
const WIDGET = "spellfix-review";

const WORD_IN_TEXT = /[\p{L}]+(?:['’][\p{L}]+)*/gu;
// SGR and APC, the only escapes the editor draws with. Text between them is
// safe to style without corrupting a sequence.
const ESCAPE = /\x1b\[[0-9;:?]*[ -/]*[@-~]|\x1b_[^\x07]*\x07/g;

/**
 * Words skipped in the review (forgotten once the draft is submitted or cleared) and auto-added
 * words taken back with `u`: the model's "correct" leaves those flagged for this draft.
 */
const state = createWordState();
const { ignored, unadded } = state;
/** What the last answer added to the personal dictionary, for `/spellfix undo`. */
let lastAdded: string[] = [];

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
let checkId = 0;
/**
 * Bumped on session start and shutdown: a ctx captured before the bump is unusable,
 * so anything holding one across an await checks its gen first.
 */
let sessionGen = 0;
let suspended = false;

/**
 * The last model answer, kept for reopening the review on the same draft
 * without paying for it again; `text` follows the review's own fixes.
 */
let batch: { text: string; verdicts: Map<string, Verdict>; extras: Extra[] } | undefined;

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

/** The addition goes to `lastAdded` once a dictionary took the words, for `/spellfix undo`. */
async function learnWords(gen: number, ctx: ExtensionContext, words: readonly string[]) {
  const isAdded = await wordsOf(gen, ctx).addWords(words);
  if (isAdded) lastAdded = [...new Set([...lastAdded, ...words])];
  return isAdded;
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

/** Hunspell's misses plus the cached model extras, in draft order. */
async function allMisses(
  gen: number,
  ctx: ExtensionContext,
  text: string,
): Promise<(Miss | Extra)[]> {
  return withExtras(await wordsOf(gen, ctx).findMisses(text), cachedExtras(text));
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
  private pendingAll = false;
  private aiError: string | undefined;
  private added = new Set<string>();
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
    this.findings = toFindings(this.flagged, [], new Map());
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

  /** Replaces `before` with `text` in the batch cache, so a reopened review is current. */
  private keepBatch(before: string) {
    if (batch?.text !== before) return;
    batch.text = this.text;
  }

  private repaint() {
    this.tui.requestRender();
  }

  /** The model has answered or failed: a waiting "apply all" can run, and its adds are named. */
  private settle() {
    this.checking = false;
    if (this.added.size) lastAdded = [...new Set([...lastAdded, ...this.added])];
    this.repaint();
    if (this.pendingAll) {
      this.pendingAll = false;
      this.applyChecked();
    }
  }

  /** Acts on a fresh answer, which may add words to the personal dictionary. */
  private async applyFresh(verdicts: ReadonlyMap<string, Verdict>, extras: readonly Extra[]) {
    const correct = wordsToAdd(state, verdicts);
    // Named as added only when a dictionary took them.
    const isAdded = await learnWords(this.gen, this.ctx, correct);
    if (!this.live) return;
    if (isAdded) for (const word of correct) this.added.add(word);
    this.fill(verdicts, extras);
    this.settle();
  }

  /** Rebuilds the findings from the current answer, keeping every row's toggle and focus. */
  private fill(verdicts: ReadonlyMap<string, Verdict>, extras: readonly Extra[]) {
    const checked = new Map(this.findings.map((f) => [f.word, f.checked]));
    const focus = this.findings[this.index]?.word;
    const findings = toFindings(this.flagged, extras, verdicts).filter((f) => {
      if (ignored.has(f.word)) return false;
      // A word the model calls correct is out of the review, unless `u` put it back.
      return !(verdicts.get(f.word)?.kind === "correct" && !unadded.has(f.word));
    });
    for (const finding of findings) {
      const was = checked.get(finding.word);
      if (was !== undefined) finding.checked = was;
    }
    this.findings = findings;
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

  /** Applies a cached answer without adding anything to the personal dictionary again. */
  private restore(result: { verdicts: Map<string, Verdict> }) {
    this.fill(result.verdicts, cachedExtras(this.text));
    this.settle();
  }

  /** The model's batch for the draft at open; fixes found for words already gone are ignored. */
  private async runModel() {
    const sent = this.text;
    const reply = await askModel(this.gen, this.ctx, sent, this.flagged, this.abort.signal);
    if (!this.live) return;
    if (reply === undefined) {
      this.aiError = "no answer";
      this.settle();
      return;
    }
    const { verdicts, extras } = await wordsOf(this.gen, this.ctx).readAnswer(
      reply,
      sent,
      this.flagged,
      false,
    );
    if (!this.live) return;
    batch = { text: sent, verdicts, extras };
    await this.applyFresh(verdicts, extras);
  }

  /** `finding`'s replacement at each of its occurrences. */
  private splices(finding: Finding): Splice[] {
    if (finding.fix === null) return [];
    const fix = finding.fix;
    return finding.offsets.map((o) => ({ start: o.start, end: o.end, text: fix }));
  }

  /** Moves every other finding past an edit at `start`..`end` that changed by `delta`. */
  private shiftOthers(start: number, end: number, delta: number) {
    for (const finding of this.findings) {
      finding.offsets = finding.offsets.flatMap((o) => shift(o, start, end, delta) ?? []);
    }
    this.findings = this.findings.filter((f) => f.offsets.length > 0);
    // A rebuild from `flagged` (undo add) reads these, so they move with it.
    this.flagged = this.flagged.flatMap((m) => shift(m, start, end, delta) ?? []);
  }

  /** Writes one finding into the draft and takes it off the list. */
  private applyOne(finding: Finding) {
    const before = this.text;
    for (const s of this.splices(finding).sort((a, b) => b.start - a.start)) {
      this.text = `${this.text.slice(0, s.start)}${s.text}${this.text.slice(s.end)}`;
      this.shiftOthers(s.start, s.end, s.text.length - (s.end - s.start));
    }
    if (this.text === before) return;
    this.keepBatch(before);
    this.findings = this.findings.filter((f) => f !== finding);
    this.clampIndex();
    writeDraft(this.ui, this.text);
    this.repaint();
    if (this.findings.length === 0) this.close();
  }

  /** Writes every checked finding into the draft and closes. */
  private applyChecked() {
    if (this.checking && this.findings.every((f) => f.fix === null)) {
      // The overlay can wait for the answer, unlike the Claude Code mod's hook.
      this.pendingAll = true;
      this.repaint();
      return;
    }
    const edits = this.findings.filter((f) => f.checked).flatMap((f) => this.splices(f));
    if (edits.length === 0) {
      toast(this.ctx, "No fixes from the model", "info");
      return;
    }
    const before = this.text;
    this.text = applyEdits(before, edits);
    this.keepBatch(before);
    writeDraft(this.ui, this.text);
    this.close();
  }

  private toggle() {
    const finding = this.findings[this.index];
    if (!finding) return;
    finding.checked = !finding.checked;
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
    await learnWords(this.gen, this.ctx, [finding.word]);
    if (!this.live) return;
    this.findings = this.findings.filter((f) => f.word !== finding.word);
    this.clampIndex();
    this.repaint();
    if (this.findings.length === 0) this.close();
  }

  /** Takes this answer's auto-added words back out and puts their rows back. */
  private async undoAdd() {
    if (this.added.size === 0) return;
    const words = [...this.added];
    this.added.clear();
    lastAdded = lastAdded.filter((w) => !words.includes(w));
    await wordsOf(this.gen, this.ctx).removeWords(words);
    if (!this.live) return;
    this.flagged = await wordsOf(this.gen, this.ctx).findMisses(this.text);
    if (!this.live) return;
    this.fill(batch?.verdicts ?? new Map(), cachedExtras(this.text));
    this.repaint();
  }

  private move(by: number) {
    if (this.findings.length === 0) return;
    this.index = (this.index + by + this.findings.length) % this.findings.length;
    this.repaint();
  }

  /** The focused finding's fix, as Enter and a press of Apply take it. */
  private applyFocused() {
    const finding = this.findings[this.index];
    if (finding) this.applyOne(finding);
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
      added: [...this.added],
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
      this.applyFocused();
      return;
    }
    if (matchesKey(data, "a")) {
      this.applyChecked();
      return;
    }
    if (matchesKey(data, "d")) {
      void this.keep();
      return;
    }
    if (matchesKey(data, "u")) {
      void this.undoAdd();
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
    if (hit === REVIEW_HIT.apply) {
      this.applyFocused();
      return;
    }
    if (hit === REVIEW_HIT.applyAll) {
      this.applyChecked();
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
    if (hit === REVIEW_HIT.undo) {
      void this.undoAdd();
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

/** Underlines the draft's misspellings. */
async function refreshUnderlines(gen: number, ctx: ExtensionContext) {
  if (gen !== sessionGen) return;
  const id = ++checkId;
  const text = draftText(ctx);
  if (!text.trim() || isShellDraft(text)) {
    setUnderlined([]);
    return;
  }
  const misses = await allMisses(gen, ctx, text);
  if (id !== checkId || gen !== sessionGen) return;
  setUnderlined(misses);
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

/** `/spellfix undo`: takes the last answer's auto-added words back out of the dictionary. */
async function undoLastAdded(ctx: ExtensionContext) {
  const words = lastAdded;
  if (words.length === 0) {
    toast(ctx, "spellfix: nothing to undo", "info");
    return;
  }
  lastAdded = [];
  await wordsOf(sessionGen, ctx).removeWords(words);
  toast(ctx, `spellfix: removed ${words.join(", ")} from the dictionary`, "info");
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
    description: "Review the draft's spelling, or `undo` the last words it learned",
    handler: async (args, ctx) => {
      if (args.trim() === "undo") return undoLastAdded(ctx);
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
    forgetDraft(state);
    state.warned = false;
    lastAdded = [];
    batch = undefined;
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
    checkId++;
    suspended = false;
    live = undefined;
    editor = undefined;
    editedText = undefined;
    underlined = new Set();
    batch = undefined;
  });

  // A submitted or cleared draft starts with a clean ignore list, as in the Claude Code mod.
  pi.on("input", () => {
    forgetDraft(state);
    lastAdded = [];
  });
}
