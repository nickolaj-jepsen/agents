/** pi-tui painting for `QuestionsDialog`: frame, question body, preview pane, and review summary. */
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Input } from "@earendil-works/pi-tui";
import { buttonRow } from "@agents/kit-buttons/terminal.ts";
import {
  CARD_INSET,
  choice as choiceRows,
  heading as headingRows,
  note as noteRows,
  NOTE_LABEL,
  sectionsOf,
  steps,
  summary,
} from "@agents/kit-card/terminal.ts";
import { captionFrameLayout } from "@agents/kit-frame/contract.ts";
import { captionFrame } from "@agents/kit-frame/terminal.ts";
import { cellWidth, clamp, span } from "@agents/kit-core/lines.ts";
import {
  cutPainted,
  draw,
  fitPainted,
  markdownLines,
  paintedWidth,
  paintLine,
  paintText,
  type Cell,
} from "@agents/kit-core/paint/pi.ts";
import { widthCap } from "@agents/kit-core/tokens.ts";
import { isAnswered, valuesOf } from "../lib/draft.ts";
import {
  computeFrameLayout,
  GAP,
  INSET,
  letter,
  paginateBlocks,
  sliceReview,
  sliceWindow,
  writeInLead,
  type HitEntry,
  type PreviewBounds,
  type RowRange,
} from "../lib/layout.ts";
import {
  currentQuestion,
  currentQuestionIndex,
  footerSpec,
  headerOf,
  itemsOf,
  type DialogState,
  type FooterIntent,
} from "../lib/state.ts";
import type { ChoiceItem, Item, Question } from "../lib/types.ts";

interface BodyRow {
  text: string;
  hit?: Item;
  hitTo?: number;
}

export interface RenderedFooter {
  row: number;
  cells: Cell[];
  intents: FooterIntent[];
}

export interface RenderOutput {
  lines: string[];
  state: DialogState;
  hits: Map<number, HitEntry>;
  captionCells: Cell[];
  footer?: RenderedFooter;
  questionMaxOffset: number;
  questionRows: RowRange;
  previewMax: number;
  previewCells?: PreviewBounds;
  reviewMaxOffset: number;
}

export interface RenderInputs {
  theme: Theme;
  width: number;
  terminalRows: number;
  input: Input;
  noteInput: Input;
}

function target(text: string, item: Item): BodyRow {
  return { text, hit: item, hitTo: paintedWidth(text.replace(/\s+$/, "")) };
}

export function renderDialog(initialState: DialogState, io: RenderInputs): RenderOutput {
  const hits = new Map<number, HitEntry>();
  let state = initialState;
  let questionMaxOffset = 0;
  let questionRows: RowRange = { start: 0, end: 0 };
  let previewMax = 0;
  let previewCells: PreviewBounds | undefined;
  let reviewMaxOffset = 0;

  const { theme, width, terminalRows } = io;
  const question = currentQuestion(state);
  const hasPreview = question?.options.some((option) => option.preview !== undefined) ?? false;
  const layout = computeFrameLayout(width, terminalRows, hasPreview);
  if (!layout) {
    return {
      lines: [clamp("Question: widen terminal; esc cancel", width)[0] ?? ""],
      state,
      hits,
      captionCells: [],
      questionMaxOffset,
      questionRows,
      previewMax,
      reviewMaxOffset,
    };
  }

  const { inner, budget, split, choiceWidth } = layout;
  let rows: BodyRow[];
  if (question) {
    const rendered = renderQuestionBody(
      state,
      question,
      io,
      inner,
      choiceWidth,
      budget,
      split,
      hasPreview,
    );
    state = rendered.state;
    rows = rendered.rows;
    questionMaxOffset = rendered.questionMaxOffset;
    questionRows = rendered.questionRows;
    previewMax = rendered.previewMax;
    previewCells = rendered.previewCells;
  } else {
    const rendered = renderReviewBody(state, theme, inner, budget);
    state = rendered.state;
    rows = rendered.rows;
    reviewMaxOffset = rendered.reviewMaxOffset;
  }

  rows.forEach((row, index) => {
    // The mouse counts from the frame's inset; a question's rows start before it.
    const shift = question ? INSET : 0;
    if (row.hit) {
      hits.set(index, { item: row.hit, to: (row.hitTo ?? inner + shift) - shift });
    }
  });

  const hover = state.hoverButton === undefined ? undefined : { x: state.hoverButton, y: 0 };
  const spec = footerSpec(state, { previewMax, questionMaxOffset });
  const buttons = spec && buttonRow(spec.buttons, inner, { hover })[0];

  const [top, gap, notice, footerLine, bottom] = captionFrame({
    width,
    title: question?.header.trim() || "Questions",
    caption:
      state.tabs.length > 1
        ? (available) =>
            steps(
              state.tabs.map((tab, index) => ({
                short: tab.kind === "question" ? String(tab.index + 1) : "Review",
                name: tab.kind === "question" ? headerOf(state.questions[tab.index]!) : undefined,
                current: index === state.tab,
                hovered: index === state.hoverTab,
                done: tab.kind === "question" && isAnswered(state.drafts[tab.index]!),
                hit: `step:${index}`,
              })),
              Math.min(widthCap("split", width) - captionFrameLayout.reserved, available),
            )?.spans
        : undefined,
    close: { confirming: state.confirming, hover: state.hoverClose },
    body: [],
    footer: buttons,
    notice: state.warning ? { spans: [span(state.warning, { role: "warning" })] } : undefined,
  }).map((row) => paintLine(theme, row, width));

  const footer: RenderedFooter | undefined =
    spec && footerLine
      ? {
          row: rows.length + 1,
          cells: footerLine.cells.map((cell) => ({
            ...cell,
            start: cell.start - captionFrameLayout.x,
            end: cell.end - captionFrameLayout.x,
          })),
          intents: spec.intents,
        }
      : undefined;

  // A question's rows bring their own pointer column, which stands in the frame's inset.
  const pad = question ? "" : " ".repeat(captionFrameLayout.x);
  const room = width - 2 * captionFrameLayout.x + (question ? captionFrameLayout.x : 0);
  const set = (text: string) => fitPainted(pad + fitPainted(text, room), width);
  return {
    lines: [
      fitPainted(top?.text ?? "", width),
      set(gap?.text ?? ""),
      ...rows.map(({ text }) => set(text)),
      fitPainted(notice?.text ?? "", width),
      fitPainted(footerLine?.text ?? "", width),
      bottom?.text ?? "",
    ],
    state,
    hits,
    captionCells: top?.cells ?? [],
    footer,
    questionMaxOffset,
    questionRows,
    previewMax,
    previewCells,
    reviewMaxOffset,
  };
}

function renderQuestionBody(
  initialState: DialogState,
  question: Question,
  io: RenderInputs,
  inner: number,
  choiceWidth: number,
  budget: number,
  split: boolean,
  hasPreview: boolean,
) {
  let state = initialState;
  const { theme } = io;
  const dim = (line: string) => paintText(theme, line, { role: "dim" });
  const title = draw(
    theme,
    headingRows(
      {
        title: question.question,
        label: state.tabs.length === 1 ? "Q1" : "",
        active: true,
      },
      inner + INSET,
    ),
    inner + INSET,
  );
  const titleRoom = Math.max(2, Math.floor(budget / 4));
  const titleSlice = sliceWindow(title.length, state.questionOffset, titleRoom);
  if (titleSlice.start !== state.questionOffset) {
    state = { ...state, questionOffset: titleSlice.start };
  }
  const shown = title.slice(titleSlice.start, titleSlice.end);
  if (titleSlice.maxOffset > 0) {
    const index = titleSlice.start < titleSlice.maxOffset ? shown.length - 1 : 0;
    shown[index] = cutPainted(shown[index]!, inner + INSET - 2) + dim(" …");
  }

  const questionRows: RowRange = { start: 0, end: shown.length };
  const heading = shown.map((text) => ({ text }));
  const stackedRows = hasPreview && !split ? Math.max(2, Math.min(7, Math.floor(budget / 3))) : 0;
  const room = Math.max(2, budget - heading.length - 1);
  const listRoom = Math.max(2, room - stackedRows);

  const items = itemsOf(question);
  let compact = items.map((item, i) => renderItemBlock(state, item, i, io, choiceWidth, Infinity));
  if (compact.reduce((n, block) => n + block.length, 0) > listRoom) {
    compact = items.map((item, i) => renderItemBlock(state, item, i, io, choiceWidth, 2));
  }

  let list = windowBlocks(theme, compact, state.row, listRoom, choiceWidth);
  let previewMax = 0;
  let previewCells: PreviewBounds | undefined;
  if (hasPreview) {
    const left = split ? choiceWidth + GAP.length : 0;
    const preview = renderPreview(state, question, theme, inner - left, split ? room : stackedRows);
    state = preview.state;
    previewMax = preview.maxOffset;
    const top = heading.length + 1 + (split ? 0 : list.length);
    previewCells = { top, bottom: top + preview.lines.length, left };
    if (split) {
      list = Array.from({ length: Math.max(list.length, preview.lines.length) }, (_, i) => {
        const row = list[i];
        return {
          ...row,
          text: fitPainted(row?.text ?? "", choiceWidth + INSET) + GAP + (preview.lines[i] ?? ""),
        };
      });
    } else {
      list.push(...preview.lines.map((text) => ({ text: CARD_INSET + text })));
    }
  }
  return {
    state,
    rows: sectionsOf<BodyRow>({ text: "" }, heading, list),
    questionMaxOffset: titleSlice.maxOffset,
    questionRows,
    previewMax,
    previewCells,
  };
}

function renderReviewBody(state: DialogState, theme: Theme, width: number, room: number) {
  const blocks = state.questions.map((question, index) => {
    const item = { kind: "review", question: index } as const;
    const draft = state.drafts[index]!;
    const answers = valuesOf(question, draft);
    const hasWriteIn = Boolean(draft.text.trim());
    return draw(
      theme,
      summary(
        {
          label: String(index + 1),
          title: headerOf(question),
          values: answers.map((text, i) => ({
            text,
            literal: hasWriteIn && i === answers.length - 1,
          })),
          note: state.notes[index]?.trim(),
          hovered: index === state.hoverReview,
        },
        width,
      ),
      width,
    ).map((line) => target(line, item));
  });
  const spaced = sectionsOf<BodyRow>({ text: "" }, ...blocks);
  const compact = blocks.flat();
  const slice = sliceReview(spaced.length, compact.length, state.reviewOffset, room);
  if (slice.mode === "spaced") return { state, rows: spaced, reviewMaxOffset: 0 };
  if (slice.mode === "compact") return { state, rows: compact, reviewMaxOffset: 0 };
  const nextState =
    slice.start !== state.reviewOffset ? { ...state, reviewOffset: slice.start } : state;
  return {
    state: nextState,
    reviewMaxOffset: slice.maxOffset,
    rows: [
      ...spaced.slice(slice.start, slice.end),
      {
        text: paintText(theme, `Lines ${slice.start + 1}–${slice.end} of ${slice.total}`, {
          role: "dim",
        }),
      },
    ],
  };
}

function renderItemBlock(
  state: DialogState,
  item: ChoiceItem,
  i: number,
  io: RenderInputs,
  width: number,
  detailLines: number,
): BodyRow[] {
  const { theme, input, noteInput } = io;
  const question = currentQuestion(state);
  const questionIndex = currentQuestionIndex(state) ?? 0;
  const dim = (line: string) => paintText(theme, line, { role: "dim" });
  const at = i === state.row;
  const draft = state.drafts[questionIndex]!;
  const answered = isAnswered(draft);
  const choice = (key: string, text: string, chosen: boolean, literal = false, detail?: string) =>
    draw(
      theme,
      choiceRows(
        {
          key,
          text,
          chosen,
          active: true,
          focused: at,
          hovered: i === state.hoverRow,
          literal,
          multiple: question?.multiSelect,
          detail,
          detailLines,
        },
        width + INSET,
      ),
      width + INSET,
    ).map((line) => target(line, item));

  switch (item.kind) {
    case "option": {
      const option = question!.options[item.index]!;
      return choice(
        letter(item.index),
        option.label,
        draft.picked.includes(item.index),
        false,
        option.description,
      );
    }
    case "custom": {
      if (state.editing === "answer") {
        const lead = writeInLead(i);
        const field = input.render(width + INSET - cellWidth(lead))[0] ?? "";
        return [{ ...target(dim(lead) + field, item), hitTo: width + INSET }];
      }
      return choice(
        letter(i),
        draft.text.trim() || "Write your own answer",
        Boolean(draft.text.trim()),
        true,
      );
    }
    case "note": {
      if (state.editing === "note") {
        return [
          {
            ...target(
              dim(CARD_INSET + NOTE_LABEL) +
                (noteInput.render(width - cellWidth(NOTE_LABEL))[0] ?? ""),
              item,
            ),
            hitTo: width + INSET,
          },
        ];
      }
      return draw(
        theme,
        noteRows(
          {
            value: state.notes[questionIndex]?.trim() ?? "",
            active: true,
            answered,
            max: 3,
            focused: at,
            hovered: i === state.hoverRow,
          },
          width + INSET,
        ),
        width + INSET,
      ).map((line) => target(line, item));
    }
  }
}

/** Keep choices whole when possible and leave the focused block in view. */
function windowBlocks(
  theme: Theme,
  blocks: BodyRow[][],
  focusedRow: number,
  room: number,
  choiceWidth: number,
): BodyRow[] {
  const page = paginateBlocks(
    blocks.map((block) => block.length),
    focusedRow,
    room,
  );
  if (page.fits) return blocks.flat();
  const rows = blocks.slice(page.start, page.end).flat().slice(0, page.limit);
  if (page.overflow) {
    const last = rows.at(-1)!;
    rows[rows.length - 1] = {
      ...last,
      text:
        cutPainted(last.text, choiceWidth + INSET - 2) + paintText(theme, " …", { role: "dim" }),
    };
  }
  while (rows.length < page.limit) rows.push({ text: "" });
  const above = page.above ? `↑ ${page.above} above` : "";
  const below = page.below ? `↓ ${page.below} below` : "";
  rows.push({
    text: paintText(theme, CARD_INSET + ([above, below].filter(Boolean).join(GAP) || "…"), {
      role: "dim",
    }),
  });
  return rows;
}

function renderPreview(
  initialState: DialogState,
  question: Question,
  theme: Theme,
  width: number,
  room: number,
) {
  let state = initialState;
  // The preview follows the mouse while it is on a row, then the keyboard again.
  const shown = state.hoverRow ?? state.row;
  const option = question.options[shown];
  if (state.previewFor !== shown) {
    state = { ...state, previewFor: shown, previewOffset: 0 };
  }
  const content = option?.preview
    ? markdownLines(theme, option.preview, width)
    : [paintText(theme, "No preview available", { role: "dim" })];
  const limit = Math.max(1, room - 1);
  // Hold the preview at one height across choices, even for the placeholder.
  const count = Math.min(
    limit,
    Math.max(
      1,
      ...question.options.map(({ preview }) =>
        preview ? markdownLines(theme, preview, width).length : 1,
      ),
    ),
  );
  const slice = sliceWindow(content.length, state.previewOffset, count);
  if (slice.start !== state.previewOffset) {
    state = { ...state, previewOffset: slice.start };
  }
  const suffix = slice.maxOffset ? `  ${slice.start + 1}–${slice.end} of ${content.length}` : "";
  return {
    state,
    maxOffset: slice.maxOffset,
    lines: [
      paintText(theme, `Preview${suffix}`, { role: "dim", bold: true }),
      ...content.slice(slice.start, slice.end),
      ...Array<string>(count - (slice.end - slice.start)).fill(""),
    ],
  };
}
