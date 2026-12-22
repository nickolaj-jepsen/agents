import type { Finding, Report, ReviewState } from "./types.d.ts";
import type { StatusBandTerminal } from "@agents/kit-band/contract.ts";
import { statusBand as statusBandGui } from "@agents/kit-band/gui.tsx";
import { statusBand as statusBandLines } from "@agents/kit-band/terminal.ts";
import type { Button } from "@agents/kit-buttons/contract.ts";
import { buttonRow as buttonRowGui } from "@agents/kit-buttons/gui.tsx";
import { buttonRow as buttonRowLines } from "@agents/kit-buttons/terminal.ts";
import { sections } from "@agents/kit-card/gui.tsx";
import { type Line } from "@agents/kit-core/lines.ts";
import type { ListRow } from "@agents/kit-list/contract.ts";
import { list as listGui } from "@agents/kit-list/gui.tsx";
import type { FooterNotice } from "@agents/status/notice.ts";
import type { NoticeStatus } from "@agents/kit-notice/contract.ts";
import { notice as noticeGui } from "@agents/kit-notice/gui.tsx";
import { notice as noticeLines } from "@agents/kit-notice/terminal.ts";
import type { Gui } from "@agents/kit-core/paint/gui.tsx";
import { paintLines, ring, stack } from "@agents/kit-core/paint/claude.tsx";
import {
  compactReviewBody,
  markHit,
  markOfHit,
  REVIEW_HIT,
  reviewButtons,
  reviewNotice,
  rowOfHit,
  type ReviewView,
} from "../lib/review.ts";

/** What the band draws from: the mod's atoms and whether a personal dictionary is set. */
export type BandView = {
  review: ReviewState | null;
  report: Report | null;
  isBusy: boolean;
  count: number;
  /** Default-checked fixes from the prefetched batch for the current draft, or null. */
  ready: number | null;
  hasPersonal: boolean;
  /** The control the keyboard is on, once the band has it (`ui.focus`); none until then. */
  focus: string | null;
};

/** What a press does on the band. */
export type BandActions = {
  toggle: () => unknown;
  applyAll: () => unknown;
  toggleFinding: (index?: number) => unknown;
  keep: (index?: number) => unknown;
  focusFinding: (index: number) => unknown;
  undo: () => unknown;
  dismiss: () => unknown;
  /** Enter on the band: presses the control the focus is on when the key arrives. */
  enter: () => unknown;
};

/** The elements of a terminal event, which the kit paints its lines with. */
type Els = Parameters<typeof paintLines>[0];

/** What the closed band says while ctrl+q waits on the batch. */
const CHECKING = "Checking spelling";

const arrows = (change: string) => change.replace("→", " → ");

/** The control that opens the review, or closes it. */
const TOGGLE = "spellfix";
const UNDO = "undo";
const DISMISS = "dismiss";
const keepRowHit = (i: number) => `review:keep:${i}`;
const keepRowOfHit = (hit: string): number | undefined => {
  const m = /^review:keep:(\d+)$/.exec(hit);
  return m ? Number(m[1]) : undefined;
};

const toReviewView = (v: BandView, r: ReviewState, height: number, hover?: string): ReviewView => ({
  text: r.text,
  findings: r.findings,
  index: r.index,
  top: r.top,
  height,
  isChecking: r.isChecking,
  isPendingAll: r.isPendingAll,
  aiError: r.aiError,
  pendingAdd: r.pendingAdd,
  hasPersonal: v.hasPersonal,
  hover,
});

const checkedCountOf = (r: ReviewState) =>
  r.findings.filter((f) => f.checked && f.fix !== null).length;

const headerText = (v: BandView): string => {
  const r = v.review;
  if (r) {
    if (r.findings.length === 0) {
      return r.pendingAdd.length > 0
        ? `${r.pendingAdd.length} to learn`
        : r.isChecking
          ? CHECKING
          : "No misspellings";
    }
    return `${checkedCountOf(r)} to apply · ${r.findings.length} found`;
  }
  if (v.ready !== null && v.ready > 0)
    return v.ready === 1 ? "1 fix ready" : `${v.ready} fixes ready`;
  return `${v.count} misspelled`;
};

const hasOpenCount = (v: BandView) =>
  !v.isBusy && ((v.ready !== null && v.ready > 0) || (v.ready === null && v.count > 0));

/**
 * The closed band as the footer plugin draws it: its one line. A review and a report have controls
 * of their own, so while one is up there is no notice and the band stays above the prompt.
 */
export function footerNotice(v: BandView): FooterNotice | null {
  if (v.review || v.report) return null;
  if (v.isBusy) return { text: CHECKING, role: "dim" };
  return hasOpenCount(v) ? { text: headerText(v), role: "warning" } : null;
}

/**
 * The controls the keyboard steps through, in Tab order.
 */
export function focusOrder(v: BandView): string[] {
  const r = v.review;
  if (r) {
    const buttons =
      reviewButtons(toReviewView(v, r, 4), undefined, { toggleKey: "space" })[0] ?? [];
    const hits = buttons.flatMap((b) => (b.hit ? [b.hit] : []));
    return [...hits, TOGGLE];
  }
  const toggle = hasOpenCount(v) ? [TOGGLE] : [];
  const report = v.report ? [UNDO, DISMISS] : [];
  return [...report, ...toggle];
}

/** The control that has the keyboard's focus: the one it moved to, else the first. */
export const focusOf = (v: BandView): string | undefined => {
  const order = focusOrder(v);
  return v.focus !== null && order.includes(v.focus) ? v.focus : order[0];
};

/** What a control of the band does, by its `hit`. */
export function bandPress(_v: BandView, a: BandActions): (hit: string) => unknown {
  return (hit) => {
    if (hit === TOGGLE) return a.toggle();
    if (hit === REVIEW_HIT.applyAll) return a.applyAll();
    if (hit === REVIEW_HIT.toggle) return a.toggleFinding();
    if (hit === REVIEW_HIT.keep) return a.keep();
    if (hit === UNDO) return a.undo();
    if (hit === DISMISS) return a.dismiss();
    const keepIdx = keepRowOfHit(hit);
    if (keepIdx !== undefined) return a.keep(keepIdx);
    const mark = markOfHit(hit);
    if (mark !== undefined) return a.toggleFinding(mark);
    const row = rowOfHit(hit);
    if (row !== undefined) return a.focusFinding(row);
    return undefined;
  };
}

// ---- what the band says and offers

const note = (text: string, status: NoticeStatus) => ({ text, status });
type Note = ReturnType<typeof note>;

const reportActions: Button[] = [
  { hotkey: "", label: "Undo", hit: UNDO },
  { hotkey: "", label: "Dismiss", hit: DISMISS },
];

const reportNotes = (v: BandView): Note[] => {
  const r = v.report;
  if (!r) return [];
  const notes: Note[] = [];
  if (r.changes.length > 0) notes.push(note(`Fixed ${r.changes.map(arrows).join(", ")}`, "text"));
  if (r.learned.length > 0) notes.push(note(`Learned ${r.learned.join(", ")}`, "text"));
  return notes;
};

/** Brief context round a finding for graphical rows (no ellipsis, word-boundary trimmed). */
function guiSnippet(text: string, f: Finding): string {
  const at = f.offsets[0];
  if (!at) return "";
  const reach = 24;
  const flat = (s: string) => s.replace(/\s+/g, " ");
  let lead = flat(text.slice(Math.max(0, at.start - reach), at.start));
  let trail = flat(text.slice(at.end, at.end + reach));
  if (at.start > reach && /\S/.test(text.charAt(at.start - reach - 1))) {
    lead = lead.replace(/^\S*/, "").replace(/^ /, "");
  }
  if (text.length > at.end + reach && /\S/.test(text.charAt(at.end + reach))) {
    trail = trail.replace(/\S*$/, "").replace(/ $/, "");
  }
  return `${lead}${f.word}${trail}`.trim();
}

// ---- the terminal

/**
 * The band in the terminal: the kit's lines painted as one block, every control a plain Button.
 * `ring` is drawn first so the engine's focus ring rests on its seat while the band holds keys.
 */
export function terminalBand(
  els: Els,
  v: BandView,
  a: BandActions,
  width: number,
  maxRows = 10,
): JSX.Element | null {
  const press = bandPress(v, a);
  const focus = v.focus === null ? undefined : focusOf(v);
  const status = (hint: string): StatusBandTerminal => ({
    text: headerText(v),
    hint: `${hint} ctrl+q`,
    hit: TOGGLE,
    status: "warning",
    width,
    hovered: focus === TOGGLE,
  });
  const marked = (buttons: readonly Button[]): Button[] =>
    buttons.map((b) => ({ ...b, hovered: b.hit !== undefined && b.hit === focus }));
  const notes = (list: readonly Note[]): Line[] =>
    list.flatMap((x) => noticeLines({ text: x.text, width, status: x.status }));
  const painted = (lines: Line[], buttons: readonly Button[]) =>
    stack(
      els,
      ring(
        els,
        a.enter,
        buttons.flatMap((b) =>
          b.hotkey && b.hit ? [{ key: b.hotkey, press: () => press(b.hit as string) }] : [],
        ),
        { isBand: true },
      ),
      paintLines(els, lines, { press, width }),
    );

  const r = v.review;
  if (r) {
    const tempView = toReviewView(v, r, 4, focus);
    const noticeLine = reviewNotice(tempView, width);
    const buttons = reviewButtons(tempView, focus, { toggleKey: "space" })[0] ?? [];
    const headerLines = statusBandLines(status("close"));
    const footerLines = buttonRowLines(marked(buttons), width, { wrap: true });
    // Keep header and footer (with Apply N) visible even in very tight AbovePrompt rooms.
    const chrome = headerLines.length + footerLines.length;
    const includeNotice = Boolean(noticeLine && maxRows >= chrome + 2);
    const maxFindingRows = Math.max(0, maxRows - chrome - (includeNotice ? 1 : 0));
    const rv = toReviewView(v, r, Math.max(1, maxFindingRows), focus);
    return painted(
      [
        ...headerLines,
        ...(maxFindingRows > 0 ? compactReviewBody(rv, width, maxFindingRows) : []),
        ...(includeNotice && noticeLine ? [noticeLine] : []),
        ...footerLines,
      ],
      buttons,
    );
  }

  const head = v.isBusy
    ? noticeLines({ text: CHECKING, width, status: "dim" })
    : hasOpenCount(v)
      ? statusBandLines(status("review"))
      : [];
  const hasReport = v.report !== null;
  if (head.length === 0 && !hasReport) return null;
  return painted(
    [
      ...head,
      ...notes(reportNotes(v)),
      ...(hasReport ? buttonRowLines(marked(reportActions), width, { wrap: true }) : []),
    ],
    [],
  );
}

// ---- the desktop app and VS Code

/**
 * The band on the desktop app and VS Code: a status line (with one-click Apply N when prefetched),
 * or a native checklist review using `@agents/kit-list` with one lit Apply button.
 */
export function guiBand(g: Gui, v: BandView): JSX.Element {
  const head = (hint: string, actions?: { hit: string; label: string }[]) =>
    statusBandGui(g, {
      text: headerText(v),
      hint,
      hit: TOGGLE,
      status: "warning",
      ...(actions?.length ? { actions } : {}),
    });
  const notes = (list: readonly Note[]) =>
    list.map((x) => noticeGui(g, { text: x.text, status: x.status }));

  const r = v.review;
  if (r) {
    const rows: ListRow[] = r.findings.map((f, i) => {
      const asideParts: string[] = [];
      if (f.kind !== "typo") asideParts.push(f.kind);
      if (f.offsets.length > 1) asideParts.push(`×${f.offsets.length}`);
      const snippet = guiSnippet(r.text, f);
      const change = f.fix !== null ? `${f.word} → ${f.fix}` : f.word;
      const canKeep = f.fix === null && v.hasPersonal && f.kind !== "real word";
      return {
        mark: f.checked ? "chosen" : "open",
        literal: true,
        text: snippet ? `${change} — ${snippet}` : change,
        ...(asideParts.length ? { aside: asideParts.join(" · ") } : {}),
        ...(canKeep
          ? { hit: keepRowHit(i), action: "Add word" }
          : f.fix !== null
            ? { hit: markHit(i), action: f.checked ? "Skip" : "Include" }
            : {}),
      };
    });
    const checkedCount = checkedCountOf(r);
    const canLearnOnly = checkedCount === 0 && r.pendingAdd.length > 0;
    const guiButtons: Button[] = [];
    const mainLabel = r.isPendingAll
      ? "Waiting"
      : r.isChecking && checkedCount === 0
        ? "Apply when ready"
        : checkedCount > 0
          ? `Apply ${checkedCount}`
          : canLearnOnly
            ? "Learn"
            : undefined;
    if (mainLabel !== undefined) {
      guiButtons.push({
        hotkey: "",
        label: mainLabel,
        hit: REVIEW_HIT.applyAll,
        isLit: true,
        isLiteral: true,
      });
    }
    const statusNotes: JSX.Element[] = [];
    if (r.isChecking) statusNotes.push(noticeGui(g, { text: "Asking Haiku", status: "pending" }));
    if (r.isPendingAll)
      statusNotes.push(noticeGui(g, { text: "Waiting for Haiku", status: "pending" }));
    if (r.aiError)
      statusNotes.push(noticeGui(g, { text: `Haiku failed: ${r.aiError}`, status: "warning" }));
    if (r.pendingAdd.length > 0) {
      statusNotes.push(
        noticeGui(g, { text: `Will learn: ${r.pendingAdd.join(", ")}`, status: "dim" }),
      );
    }
    return sections(
      g,
      head("close"),
      rows.length > 0 ? listGui(g, { groups: [{ label: "", rows }] }) : null,
      ...statusNotes,
      guiButtons.length > 0 ? buttonRowGui(g, { rows: [guiButtons] }) : null,
    );
  }

  const readyActions =
    !v.isBusy && v.ready !== null && v.ready > 0
      ? [{ hit: REVIEW_HIT.applyAll, label: v.ready === 1 ? "Apply 1" : `Apply ${v.ready}` }]
      : undefined;
  return sections(
    g,
    v.isBusy
      ? noticeGui(g, { text: CHECKING, status: "pending" })
      : hasOpenCount(v)
        ? head("review", readyActions)
        : null,
    ...notes(reportNotes(v)),
    v.report ? buttonRowGui(g, { rows: [reportActions] }) : null,
  );
}
