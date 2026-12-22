import { atom, read, update } from "claude-code";
import type { EngineInterface, PluginOptions, PromptBox, Register, Timer } from "claude-code";

import {
  bandPress,
  focusOf,
  focusOrder,
  footerNotice,
  guiBand,
  terminalBand,
} from "./claude/band.tsx";
import type { BandActions, BandView } from "./claude/band.tsx";
import { actionKey, ringKey, ringLanding, seated, stack } from "@agents/kit-core/paint/claude.tsx";
import { forSurface, guiOf } from "@agents/kit-core/paint/host.tsx";
import type { Finding, Report, ReviewState } from "./claude/types.d.ts";
import {
  applyEdits,
  CHECK,
  CHECK_JSON,
  checkPrompt,
  nearest,
  REPLY_SCHEMA,
  replyBudget,
} from "./lib/spellfix";
import type { Extra, Miss, Splice, Verdict } from "./lib/spellfix";
import { applyOverrides, findingKey, toFindings } from "./lib/review.ts";
import {
  CHECK_DELAY_MS,
  createWordState,
  forgetDraft,
  isShellDraft,
  PREFETCH_DELAY_MS,
  wordsOver,
  wordsToAdd,
} from "./lib/words";
import type { Words } from "./lib/words";
import { engineHost } from "@agents/host/engine.ts";
import { FOOTER_PLUGIN, noticeHit, type FooterNotice } from "@agents/status/notice.ts";

// Borrowed: mods can't define keybinding actions, and nothing handles this one
// while the built-in cc-plugin-diff mod is enabled. A key bound to it in
// keybindings.json presses the band's button from the prompt.
const ACTION = "app:toggleDiffNoiseFilter";
const PLUGIN = "spellfix";

const count = atom({ plugin: "spellfix", key: "count" } as const, 0);
const ready = atom({ plugin: "spellfix", key: "ready" } as const, null as number | null, {
  shape: "ready-1",
});
const hasDraft = atom({ plugin: "spellfix", key: "hasDraft" } as const, false);
const review = atom({ plugin: "spellfix", key: "review" } as const, null as ReviewState | null, {
  shape: "review-1",
});
const report = atom({ plugin: "spellfix", key: "report" } as const, null as Report | null, {
  shape: "report-2",
});
// The control the keyboard is on while the band has it, until the person types in the prompt.
const focus = atom({ plugin: "spellfix", key: "focus" } as const, null as string | null);
// True while ctrl+q waits on the batch to find anything hunspell didn't.
const isBusy = atom({ plugin: "spellfix", key: "isBusy" } as const, false);
// The closed band as the footer plugin draws it (`@agents/status/notice.ts`), kept by `publish`.
const footer = atom({ plugin: "spellfix", key: "footer" } as const, null as FooterNotice | null);

type Config = {
  hunspell: string;
  dictionaries: string;
  personal: string;
  isJson: boolean;
  prefetch: boolean;
};

const JSON_REPLIES = true;

let config: Config = {
  hunspell: "hunspell",
  dictionaries: "en_US",
  personal: "",
  isJson: JSON_REPLIES,
  prefetch: true,
};
// Words skipped in the review (forgotten once the draft is submitted or cleared) and words
// taken back via undo (kept flagged for the rest of the draft).
const state = createWordState();
const { ignored, unadded } = state;
// Some hosts (VS Code) raise no prompt events. Until one arrives the band looks at the draft on
// each render instead, and `seen` is the draft it last took in.
let isEventDriven = false;
let seen = "";
// The draft this mod last wrote itself, which still keeps its report.
let written = "";
let timer: Timer | undefined;
let prefetchTimer: Timer | undefined;
let checkId = 0;
let isApplying = false;
// Last applied report, kept even after the report band is dismissed so `/spellfix undo` works.
let lastReport: Report | undefined;

type BatchResult = { verdicts: Map<string, Verdict>; extras: Extra[]; aiError?: string };

/** One Haiku call's answers for a draft. */
type Batch = {
  text: string;
  result?: BatchResult;
};

let batch: Batch | undefined;
/** The elements the band's ring was drawn with last, for its keys. */
let bandEls: object | undefined;
/**
 * Whether the band holds the keyboard: the engine's ring landed on one of its controls, and
 * neither Escape, typing nor a landing on another plugin's control has taken the keys away
 * since.
 */
let hasBandKeys = false;

function readConfig(options: PluginOptions): Config {
  const text = (key: string, fallback: string) => {
    const value = options[key];
    return typeof value === "string" && value !== "" ? value : fallback;
  };
  const flag = (key: string, fallback: boolean) => {
    const value = options[key];
    return typeof value === "boolean" ? value : fallback;
  };
  return {
    hunspell: text("hunspell", "hunspell"),
    dictionaries: text("dictionaries", "en_US"),
    personal: text("personalDictionary", ""),
    isJson: text("replies", JSON_REPLIES ? "json" : "xml") === "json",
    prefetch: flag("prefetch", true),
  };
}

/** The word layer over the engine's processes and files, with this mod's own configuration. */
function wordsOf($: EngineInterface): Words {
  return wordsOver(
    engineHost($),
    {
      hunspell: config.hunspell,
      dictionaries: config.dictionaries,
      personal: config.personal,
      say: (message) => void $.ui.toast(message),
    },
    state,
  );
}

/** Builds visible findings and staged auto-learn words from hunspell misses and a model result. */
function buildFindings(
  flagged: readonly Miss[],
  result: BatchResult | undefined,
  overrides: Readonly<Record<string, boolean>> = {},
): { findings: Finding[]; pendingAdd: string[] } {
  const verdicts = result?.verdicts ?? new Map<string, Verdict>();
  const extras = (result?.extras ?? []).filter((x) => !ignored.has(x.word));
  const findings = toFindings(flagged, extras, verdicts).filter((f) => {
    if (ignored.has(f.word)) return false;
    // Words Haiku calls correct are staged for learning on Apply unless previously undone.
    return !(verdicts.get(f.word)?.kind === "correct" && !unadded.has(f.word));
  });
  applyOverrides(findings, overrides);
  const pendingAdd = config.personal && result ? wordsToAdd(state, verdicts) : [];
  return { findings, pendingAdd };
}

function defaultReadyCount(flagged: readonly Miss[], result: BatchResult): number | null {
  if (result.aiError) return null;
  const { findings } = buildFindings(flagged, result);
  const fixCount = findings.filter((f) => f.checked && f.fix !== null).length;
  if (fixCount > 0) return fixCount;
  // Hide the closed band only when Haiku cleared every word; keep hunspell's count for unsure/malformed/casing-only.
  return findings.length === 0 ? 0 : null;
}

function nearestIndex(findings: readonly Finding[], cursor: number): number {
  if (findings.length === 0) return 0;
  const firstOffsets = findings.flatMap((f) => (f.offsets[0] ? [f.offsets[0]] : []));
  const target = nearest(firstOffsets, cursor);
  if (!target) return 0;
  const idx = findings.findIndex((f) => f.offsets[0]?.start === target.start);
  return Math.max(0, idx);
}

/** Applies splices to `box` while preserving cursor position relative to surrounding text. */
function applyBoxEdits(box: PromptBox, splices: readonly Splice[]): PromptBox {
  const kept: Splice[] = [];
  let end = -1;
  for (const s of [...splices].sort((a, b) => a.start - b.start)) {
    if (s.start < end) continue;
    kept.push(s);
    end = s.end;
  }
  let cursor = box.cursor;
  for (const s of kept) {
    const delta = s.text.length - (s.end - s.start);
    if (cursor >= s.end) cursor += delta;
    else if (cursor > s.start) cursor = Math.min(cursor, s.start + s.text.length);
  }
  return { text: applyEdits(box.text, kept), cursor: Math.max(0, cursor) };
}

function cancelPrefetch() {
  prefetchTimer?.cancel();
  prefetchTimer = undefined;
}

/** Starts the batch for `text` unless one for it is already out or in. */
function ensureBatch($: EngineInterface, text: string): Batch {
  if (batch?.text === text) return batch;
  const b: Batch = { text };
  batch = b;
  void runBatch($, b, text);
  return b;
}

async function runBatch($: EngineInterface, b: Batch, text: string) {
  const words = wordsOf($);
  const flagged = await words.findMisses(text);
  const distinct = new Set(flagged.map((m) => m.word));
  const r = await $.model
    .complete({
      model: "haiku",
      system: config.isJson ? CHECK_JSON : CHECK,
      prompt: checkPrompt(text, flagged),
      effort: "low",
      maxTokens: replyBudget(distinct.size) * (config.isJson ? 2 : 1),
      timeoutMs: 20000,
      ...(config.isJson ? { schema: REPLY_SCHEMA } : {}),
    })
    .catch((error) => ({ isAnswered: false as const, reason: String(error) }));
  if (!r.isAnswered) {
    $.ui.toast(`spellfix: Haiku failed: ${r.reason}`);
    b.result = { verdicts: new Map(), extras: [], aiError: "no answer" };
  } else {
    const answer = await words.readAnswer(r.text, text, flagged, config.isJson);
    b.result = { verdicts: answer.verdicts, extras: answer.extras };
  }
  if (batch === b) await landed($, b, flagged);
}

/** Acts on a batch's answers without writing to the personal dictionary (deferred to Apply). */
async function landed($: EngineInterface, b: Batch, flagged: readonly Miss[]) {
  const { text, cursor } = await $.prompt.read();
  if (text !== b.text) {
    await setBusy($, false);
    return;
  }
  const result = b.result!;
  const readyCount = defaultReadyCount(flagged, result);
  await setReady($, readyCount);

  if (await read($, isBusy)) {
    await setBusy($, false);
    const { findings, pendingAdd } = buildFindings(flagged, result);
    if (findings.length > 0 || pendingAdd.length > 0) {
      await openReview($, text, cursor, findings, pendingAdd, false, result.aiError);
    } else {
      $.ui.toast("No misspellings");
    }
    return;
  }

  const r = await read($, review);
  if (!r || r.text !== text) return;
  const focusWord = r.findings[r.index]?.word;
  const { findings, pendingAdd } = buildFindings(flagged, result, r.overrides);
  if (findings.length === 0 && pendingAdd.length === 0) {
    await closeReview($);
    $.ui.toast("No misspellings");
    return;
  }
  const nextIndex =
    focusWord === undefined
      ? 0
      : Math.max(
          0,
          findings.findIndex((f) => f.word === focusWord),
        );
  const updated: ReviewState = {
    ...r,
    findings,
    pendingAdd,
    index: Math.min(nextIndex, Math.max(0, findings.length - 1)),
    isChecking: false,
    aiError: result.aiError,
  };
  await update($, review, () => updated);
  if (r.isPendingAll) await applyChecked($);
}

/**
 * Brings the footer's notice up to what the closed band says. Run after every write of an atom that
 * `footerNotice` reads: the band is drawn from the same notice, so a frame has one or the other.
 */
async function publish($: EngineInterface) {
  const next = footerNotice(await bandView($));
  const now = await read($, footer);
  if (next?.text !== now?.text || next?.role !== now?.role) await update($, footer, () => next);
}

async function setReady($: EngineInterface, n: number | null) {
  if ((await read($, ready)) === n) return;
  await update($, ready, () => n);
  await publish($);
}

async function setBusy($: EngineInterface, on: boolean) {
  if ((await read($, isBusy)) === on) return;
  await update($, isBusy, () => on);
  await publish($);
}

async function openReview(
  $: EngineInterface,
  text: string,
  cursor: number,
  findings: Finding[],
  pendingAdd: string[],
  isChecking: boolean,
  aiError?: string,
) {
  const shown: ReviewState = {
    text,
    findings,
    index: nearestIndex(findings, cursor),
    top: 0,
    isChecking,
    isPendingAll: false,
    ...(aiError ? { aiError } : {}),
    pendingAdd,
    overrides: {},
  };
  await update($, review, () => shown);
  await publish($);
}

async function closeReview($: EngineInterface) {
  if (!(await read($, review))) return;
  await update($, review, () => null);
  await publish($);
}

async function dismiss($: EngineInterface) {
  if (!(await read($, report))) return;
  await update($, report, () => null);
  await publish($);
}

/**
 * Takes in a draft the host raised no event for: what the edit and change hooks do when it did.
 * A draft this mod filled in itself keeps its report, as a plugin-origin change does.
 */
async function watchDraft($: EngineInterface) {
  if (isEventDriven) return;
  const box = await $.prompt.read();
  if (box.text === seen) return;
  if (box.text === "") forgetDraft(state);
  seen = box.text;
  if (box.text !== written) {
    void $.clock.after(0, async () => {
      await closeReview($);
      await dismiss($);
      await setReady($, null);
    });
  }
  scheduleCheck($, box);
}

function scheduleCheck($: EngineInterface, box: PromptBox) {
  timer?.cancel();
  cancelPrefetch();
  timer = $.clock.after(CHECK_DELAY_MS, () => void refreshCount($, box));
}

async function refreshCount($: EngineInterface, box: PromptBox) {
  const id = ++checkId;
  const misses = (await wordsOf($).findMisses(box.text)).filter((m) => m.end !== box.cursor);
  if (id !== checkId) return;
  const n = misses.length;
  if ((await read($, count)) !== n) {
    await update($, count, () => n);
    await publish($);
  }
  const has = box.text.trim() !== "";
  if ((await read($, hasDraft)) !== has) await update($, hasDraft, () => has);

  if (batch?.text === box.text && batch.result) {
    const readyCount = defaultReadyCount(misses, batch.result);
    await setReady($, readyCount);
    return;
  }
  await setReady($, null);
  if (config.prefetch && n > 0 && !isShellDraft(box.text) && !(await read($, review))) {
    cancelPrefetch();
    const targetText = box.text;
    prefetchTimer = $.clock.after(PREFETCH_DELAY_MS, () => void startPrefetch($, targetText));
  }
}

async function startPrefetch($: EngineInterface, expectedText: string) {
  prefetchTimer = undefined;
  if (!config.prefetch || (await read($, review))) return;
  const { text } = await $.prompt.read();
  if (text !== expectedText || isShellDraft(text) || batch?.text === text) return;
  ensureBatch($, text);
}

/**
 * Opens the batch review (instant when prefetched), or closes it when already open.
 */
async function toggleReview($: EngineInterface) {
  if (await read($, review)) {
    await closeReview($);
    return;
  }
  cancelPrefetch();
  const { text, cursor } = await $.prompt.read();
  if (text.trim() === "") {
    $.ui.toast("No misspellings");
    return;
  }
  if (isShellDraft(text)) {
    $.ui.toast("spellfix: shell commands aren't spellchecked");
    return;
  }
  const b = ensureBatch($, text);
  const flagged = await wordsOf($).findMisses(text);
  const { findings, pendingAdd } = buildFindings(flagged, b.result);
  if (findings.length > 0 || pendingAdd.length > 0) {
    await openReview($, text, cursor, findings, pendingAdd, !b.result, b.result?.aiError);
  } else if (!b.result) {
    await setBusy($, true);
  } else {
    $.ui.toast("No misspellings");
  }
}

async function moveReview($: EngineInterface, by: number) {
  const r = await read($, review);
  if (!r || r.findings.length === 0) return;
  const index = (r.index + by + r.findings.length) % r.findings.length;
  await update($, review, () => ({ ...r, index }));
}

async function focusFinding($: EngineInterface, index: number) {
  const r = await read($, review);
  if (!r || index < 0 || index >= r.findings.length) return;
  await update($, review, () => ({ ...r, index }));
}

async function toggleFinding($: EngineInterface, targetIndex?: number) {
  const r = await read($, review);
  if (!r) return;
  const idx = targetIndex ?? r.index;
  const target = r.findings[idx];
  if (!target) return;
  const checked = !target.checked;
  const key = findingKey(target);
  const findings = r.findings.map((f, i) => (i === idx ? { ...f, checked } : f));
  await update($, review, () => ({
    ...r,
    index: idx,
    findings,
    overrides: { ...r.overrides, [key]: checked },
  }));
}

async function keepFinding($: EngineInterface, targetIndex?: number) {
  if (!config.personal) return;
  const r = await read($, review);
  if (!r) return;
  const idx = targetIndex ?? r.index;
  const target = r.findings[idx];
  if (!target || target.kind === "real word") return;
  const isAdded = await wordsOf($).addWords([target.word]);
  if (isAdded) {
    const prev = lastReport?.fixed === r.text ? lastReport : undefined;
    lastReport = {
      original: prev?.original ?? (await $.prompt.read()),
      fixed: r.text,
      changes: prev?.changes ?? [],
      learned: [...new Set([...(prev?.learned ?? []), target.word])],
    };
  }
  const findings = r.findings.filter((f) => f.word !== target.word);
  const pendingAdd = r.pendingAdd.filter((w) => w !== target.word);
  if (findings.length === 0 && pendingAdd.length === 0) {
    await closeReview($);
  } else {
    const nextIndex = Math.max(0, Math.min(idx, findings.length - 1));
    await update($, review, () => ({ ...r, findings, pendingAdd, index: nextIndex }));
  }
  scheduleCheck($, await $.prompt.read());
}

/**
 * Applies every checked finding (and commits staged auto-learned words), or applies a prefetched
 * batch directly when invoked from the closed GUI band.
 */
async function applyChecked($: EngineInterface) {
  if (isApplying) return;
  const box = await $.prompt.read();
  const r = await read($, review);
  if (!r) {
    // Direct one-click Apply from the closed GUI band when prefetch is ready.
    if (batch?.text !== box.text || !batch.result) return;
    const flagged = await wordsOf($).findMisses(box.text);
    const { findings, pendingAdd } = buildFindings(flagged, batch.result);
    await commitApply($, box, findings, pendingAdd);
    return;
  }
  if (r.text !== box.text) {
    await closeReview($);
    return;
  }
  const hasEdits = r.findings.some((f) => f.checked && f.fix !== null);
  if (r.isChecking && !hasEdits) {
    await update($, review, () => ({ ...r, isPendingAll: true }));
    return;
  }
  if (!hasEdits && r.pendingAdd.length === 0) {
    $.ui.toast("Nothing selected to apply");
    return;
  }
  await commitApply($, box, r.findings, r.pendingAdd);
}

async function commitApply(
  $: EngineInterface,
  box: PromptBox,
  findings: readonly Finding[],
  pendingAdd: readonly string[],
) {
  isApplying = true;
  try {
    const active = findings.filter((f) => f.checked && f.fix !== null);
    const splices: Splice[] = active.flatMap((f) =>
      f.offsets.map((o) => ({ start: o.start, end: o.end, text: f.fix! })),
    );
    const learned: string[] = [];
    if (pendingAdd.length > 0 && config.personal) {
      if (await wordsOf($).addWords(pendingAdd)) learned.push(...pendingAdd);
    }
    const fixedBox = splices.length > 0 ? applyBoxEdits(box, splices) : box;
    const done: Report = {
      original: box,
      fixed: fixedBox.text,
      changes: active.map((f) => `${f.word}→${f.fix}`),
      learned,
    };
    await closeReview($);
    if (fixedBox.text !== box.text || learned.length > 0) {
      lastReport = done;
      await update($, report, () => done);
      await publish($);
    }
    if (fixedBox.text !== box.text) {
      batch = undefined;
      await setReady($, null);
      written = fixedBox.text;
      await $.prompt.fill({ text: fixedBox.text, cursor: fixedBox.cursor, mode: "replace" });
    }
    scheduleCheck($, fixedBox);
  } finally {
    isApplying = false;
  }
}

/** Reverts the last applied draft replacement and removes any words it learned. */
async function undoLast($: EngineInterface): Promise<string> {
  const r = (await read($, report)) ?? lastReport;
  if (!r) return "spellfix: nothing to undo";
  await dismiss($);
  lastReport = undefined;
  const parts: string[] = [];
  if (r.learned.length > 0) {
    await wordsOf($).removeWords(r.learned);
    parts.push(`removed ${r.learned.join(", ")} from the dictionary`);
  }
  const box = await $.prompt.read();
  if (r.fixed !== r.original.text && box.text === r.fixed) {
    written = r.original.text;
    await $.prompt.fill({ text: r.original.text, cursor: r.original.cursor, mode: "replace" });
    scheduleCheck($, r.original);
    parts.unshift("reverted draft");
  }
  return parts.length > 0 ? `spellfix: ${parts.join(" and ")}` : "spellfix: nothing to undo";
}

/** A step of the band's focus through `focusOrder`, from where it is. */
async function stepBand($: EngineInterface, by: -1 | 1) {
  const order = focusOrder(await bandView($));
  if (order.length === 0) return;
  const held = await read($, focus);
  const at = order.indexOf(held ?? "");
  const from = at < 0 ? (by > 0 ? -1 : 0) : at;
  const target = order[(from + by + order.length) % order.length];
  if (target !== undefined && target !== held) await update($, focus, () => target);
}

/** What the band draws from, read from the atoms. */
async function bandView($: EngineInterface): Promise<BandView> {
  return {
    review: await read($, review),
    report: await read($, report),
    isBusy: await read($, isBusy),
    count: await read($, count),
    ready: await read($, ready),
    hasPersonal: Boolean(config.personal),
    focus: await read($, focus),
  };
}

/** The work of prompt keys taken while the review is open, queued in order. */
let answering: Promise<unknown> = Promise.resolve();

export const register: Register = (on, options) => {
  config = readConfig(options);
  isEventDriven = false;
  seen = "";
  written = "";

  on("session.start", async ($, e, next) => {
    const started = await next(e);
    await $.command
      .register({
        name: "spellfix",
        description: "Review draft spelling, or `undo` the last applied fix",
      })
      .catch((error) =>
        $.ui.log(`spellfix: /spellfix not registered: ${String(error)}`, { to: "debug" }),
      );
    return started;
  });

  on("command.run", { command: "spellfix" }, async ($, e) => {
    const args = e.args.trim();
    if (args === "undo") return { text: await undoLast($) };
    if (args !== "") {
      written = args;
      await $.prompt.fill({ text: args, cursor: args.length, mode: "replace" });
      await toggleReview($);
      return { text: "Opened spellfix review." };
    }
    return { text: "Use ctrl+q with a draft in the prompt, or /spellfix undo." };
  });

  on("prompt.edit", async ($, e, next) => {
    isEventDriven = true;
    hasBandKeys = false;
    if (await read($, focus)) await update($, focus, () => null);
    await closeReview($);
    await dismiss($);

    const edited = await next(e);
    await setReady($, null);
    scheduleCheck($, edited);
    return edited;
  });

  on("prompt.change", async ($, e, next) => {
    isEventDriven = true;
    if (e.origin.kind !== "plugin") hasBandKeys = false;
    if (e.origin.kind !== "plugin" && (await read($, focus))) await update($, focus, () => null);
    if (e.origin.kind === "clear") {
      forgetDraft(state);
      batch = undefined;
      await setReady($, null);
    }
    if (!(e.origin.kind === "plugin" && e.origin.name === PLUGIN)) {
      await closeReview($);
      await dismiss($);
      await setReady($, null);
    }
    scheduleCheck($, e);
    return next(e);
  });

  on("ui.focus", { component: "AbovePrompt", plugin: "*" }, async ($, e, next) => {
    if (e.plugin !== undefined && e.plugin !== PLUGIN) {
      hasBandKeys = false;
      if (await read($, focus)) await update($, focus, () => null);
      return next(e);
    }
    const order = focusOrder(await bandView($));
    const held = await read($, focus);
    if (held !== null && ringLanding(e.element, true, (by) => stepBand($, by))) return {};
    const hit = e.element?.replace(/#\d+$/, "");
    if (hit === undefined) return next(e);
    hasBandKeys = true;
    const target = order.includes(hit) ? hit : held && order.includes(held) ? held : order[0];
    if (target !== undefined && target !== held) await update($, focus, () => target ?? null);
    return next(seated(e));
  });

  // Only while the review is open: Enter applies checked, Esc closes, Up/Down move, Space toggles,
  // and `d` adds the focused word (when a personal dictionary is set). Post-fix report keys NEVER
  // hijack the prompt.
  on("ui.key", { component: "Prompt" }, async ($, e, next) => {
    if (e.ctrl || e.meta) return next(e);
    const r = await read($, review);
    if (!r) return next(e);
    let action: (() => unknown) | undefined;
    if (e.key === "return" && !e.shift) action = () => applyChecked($);
    else if (e.key === "escape") action = () => closeReview($);
    else if (e.key === "up") action = () => moveReview($, -1);
    else if (e.key === "down") action = () => moveReview($, 1);
    else if (e.key === " " || e.key === "space") action = () => toggleFinding($);
    else if (e.key === "d" && config.personal) {
      const focused = r.findings[r.index];
      if (focused && focused.kind !== "real word") action = () => keepFinding($);
    }
    if (!action) return next(e);
    hasBandKeys = false;
    if (await read($, focus)) await update($, focus, () => null);
    answering = answering.then(action).catch(() => undefined);
    return {};
  }).catch((_$, e, next) => next(e));

  on("ui.key", { component: "AbovePrompt" }, async ($, e, next) => {
    const isMine = hasBandKeys && (e.plugin ?? PLUGIN) === PLUGIN;
    if (isMine && e.key === "escape") {
      hasBandKeys = false;
      if (await read($, focus)) await update($, focus, () => null);
    }
    if (!isMine || !ringKey(e, bandEls, (by) => stepBand($, by))) return next(e);
    return {};
  }).catch((_$, e, next) => next(e));

  // The notice in the footer's row, pressed: what the band's own line does.
  on("ui.press", { plugin: FOOTER_PLUGIN, element: noticeHit(PLUGIN) }, async ($, e) => {
    await toggleReview($);
    return { element: e.element };
  });

  // The footer leaves this mod's row out of the band while it draws the notice, and a row left out
  // mounts no button: the key bound to ACTION is then this one's. Where the band's row stands too,
  // the engine presses the band's alone.
  on("ui.render", { component: "PromptHint" }, async ($, e, next) => {
    const theirs = await next(e);
    if (e.surface !== "terminal" || !(await read($, footer))) return theirs;
    const els = $.ui.resolve(e);
    return stack(
      els,
      theirs as JSX.Element,
      actionKey(els, ACTION, () => toggleReview($)),
    );
  });

  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e);
    const below = await next(e);
    await watchDraft($);
    const r = await read($, review);
    const done = await read($, report);
    const draft = await read($, hasDraft);
    // Closed, the band draws only while the footer's notice is set: a frame has one or the other.
    const isQuiet = !r && !done && !(await read($, footer));
    if (isQuiet && !draft) return below;

    const els = $.ui.resolve(e);
    bandEls = els;
    const view = await bandView($);
    const actions: BandActions = {
      toggle: () => toggleReview($),
      applyAll: () => applyChecked($),
      toggleFinding: (idx) => toggleFinding($, idx),
      keep: (idx) => keepFinding($, idx),
      focusFinding: (idx) => focusFinding($, idx),
      undo: () => undoLast($),
      dismiss: () => dismiss($),
      enter: async () => {
        const now = await bandView($);
        const held = now.focus === null ? undefined : focusOf(now);
        if (held !== undefined) return bandPress(now, actions)(held);
      },
    };
    const roomRows =
      e.props.scroll.bodyRows > 0
        ? Math.min(e.props.maxRows, e.props.scroll.bodyRows)
        : e.props.maxRows;
    return forSurface(e, {
      tui: () =>
        stack(
          els,
          below,
          isQuiet ? null : terminalBand(els, view, actions, e.props.bodyColumns, roomRows),
          // Kept mounted whenever there's a draft so the key bound to ACTION reaches it.
          actionKey(els, ACTION, actions.toggle),
        ),
      gui: () =>
        isQuiet ? below : stack(els, below, guiBand(guiOf(els, e, bandPress(view, actions)), view)),
    });
  });
};
