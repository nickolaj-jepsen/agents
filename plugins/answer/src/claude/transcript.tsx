import { type CardRow, CARD_INSET, cardRows, labelOf, railRole } from "../lib/card";
import { view, type Held, type View } from "../lib/forms";
import type { Current, Editing } from "./types.d.ts";

/** Digits answering the first nine rows of a terminal card by position. */
const POSITIONS = "123456789";
import { isOpenWriteIn } from "../lib/keys";
import { typedCaption, writingCaption } from "../lib/offer";
import type { Button } from "@agents/kit-buttons/contract.ts";
import { buttonRow } from "@agents/kit-buttons/gui.tsx";
import { buttonRow as buttonLines } from "@agents/kit-buttons/terminal.ts";
import {
  choice as choiceGui,
  choices as choicesGui,
  closing as closingGui,
  heading as headingGui,
  note as noteGui,
  summary as summaryGui,
} from "@agents/kit-card/gui.tsx";
import { lineOf, takeLabel, type Choice, type FieldProps } from "@agents/kit-card/contract.ts";
import {
  blank,
  cellWidth,
  inline,
  line,
  slotLine,
  span,
  textOf,
  truncateSpans,
  type Line,
  type Span,
} from "@agents/kit-core/lines.ts";
import { notice as noticeGui } from "@agents/kit-notice/gui.tsx";
import { column, type Gui } from "@agents/kit-core/paint/gui.tsx";
import { hotkeys, paintLines, quoted, stack } from "@agents/kit-core/paint/claude.tsx";
import { prose as proseGui } from "@agents/kit-prose/gui.tsx";
import { can } from "@agents/kit-core/surfaces.ts";
import { widthCap } from "@agents/kit-core/tokens.ts";

/** The elements a terminal event's painter takes. */
export type Els = Parameters<typeof paintLines>[0];

export type RoundActions = {
  go: (index: number) => unknown;
  pick: (question: number, entry: number) => unknown;
  edit: (question: number, field: NonNullable<Editing>, from?: number) => unknown;
  clear: (question: number) => unknown;
  accept: (question: number) => unknown;
  /** Takes the recommendation of every question still unanswered. */
  acceptRest: () => unknown;
  fill: () => unknown;
  send: () => unknown;
  /** Back to the first question, scrolled to the top of the round. */
  top: () => unknown;
};

/**
 * The field a graphical surface has open in the transcript, and what its controls do: drawn in
 * place of the write-in row or the note under `question` (the round's count for its note).
 */
export type Writing = {
  question: number;
  field: NonNullable<Editing>;
  /** What it holds now. */
  value: string;
  /** The field's address; its Input is keyed from it. */
  hit: string;
  /** What the field is given: its invitation, the focus, its lines and rows. */
  props: FieldProps;
  /** What is typed in it, with the line it was typed on where the host's field is one line. */
  onInput(text: string, line?: number): unknown;
  /** What Enter in it submits. */
  onSubmit(text: string, line?: number): unknown;
  /** Save, Cancel and, where the host's field is one line, Add line. */
  buttons: Button[];
  /** What each of those buttons does, by its `hit`. */
  act: Record<string, () => unknown>;
};

/**
 * The drawing context with the events of the fields the kit's card draws: `fields` by their `hit`.
 * A field of one line per line (`lines`) reports the line it was typed on; the others the text whole.
 */
export function fieldEvents(
  g: Gui,
  fields: Record<
    string,
    {
      lines?: number;
      input(text: string, line?: number): unknown;
      submit(text: string, line?: number): unknown;
    }
  >,
): Gui {
  const by = (hit: string) => {
    const at = lineOf(hit);
    const f = fields[at.hit];
    return f ? { f, line: f.lines ? at.line : undefined } : undefined;
  };
  return {
    ...g,
    input: (hit, text) => {
      const w = by(hit);
      return w ? w.f.input(text, w.line) : g.input(hit, text);
    },
    submit: (hit, text) => {
      const w = by(hit);
      return w ? w.f.submit(text, w.line) : g.submit(hit, text);
    },
  };
}

/** A transcript's open field, as `fieldEvents` takes it. */
const eventsOf = (w: Writing) => ({
  [w.hit]: { lines: w.props.lines, input: w.onInput, submit: w.onSubmit },
});

/** What this half chooses of what a card's rows leave to the half. */
const HOUSE = { body: "all", detail: "whole", strip: "any", writeMarks: "single" } as const;

type Item = NonNullable<View["item"]>;

/**
 * What a round draws as here: the core's view, its write-in keyed one past the last key printed
 * (`after`), as this half always has.
 */
export const viewOf = (form: Held["form"], draft: Held["draft"]): View =>
  view(form, draft, "after");

/** The key a row of the card binds: a letter, or the number a list of alternatives printed. */
const isKey = (key: string) => /^[A-H1-9]$/.test(key);

/** The write-in's key. */
const writeKey = (item: Item) => item.entries.find((entry) => entry.kind === "write")?.letter ?? "";

/** Whether a recommendation of several options has its own press: `Take A, B`. */
const takesMany = (item: Item) => item.canAccept && item.accepts.includes(",");

// ---- the terminal

/** A markdown block the engine sets, in the card's room: `indent` cells in, `inner` wide in all. */
const markdown = (text: string, indent: number, inner: number, isDim?: boolean) =>
  slotLine({ kind: "markdown", text, indent, width: Math.max(1, inner - indent), isDim });

/** Blocks as lines with a blank row between them, as the card keeps them. */
const spaced = (blocks: Line[][]) =>
  blocks.filter((rows) => rows.length).flatMap((rows, i) => (i ? [blank(), ...rows] : rows));

/** What the prompt is writing for the shown card, `live` being what it holds. */
const writingIn = (current: Current | null, live: string) =>
  current?.writer?.surface === "terminal" && current.editing
    ? { field: current.editing, text: live }
    : undefined;

/**
 * A question's card in a terminal: the kit's lines behind the engine's quote rail, each control
 * a Button named by its row (`question-<n>-choose-<i>`, `-write`, `-note`, `-ask`, `-activate`).
 * @param columns The band's or pane's room in cells.
 */
export function questionCard(
  els: Els,
  columns: number,
  held: Held,
  index: number,
  current: Current | null,
  actions?: RoundActions,
  live = "",
): JSX.Element | null {
  const v = viewOf(held.form, { ...held.draft, step: index });
  const item = v.item;
  if (!item) return null;
  const isActive = current?.view.step === index;
  const several = item.isSeveral;
  const width = widthCap("reading", columns);
  const room = Math.max(1, width - 4);
  // What the rail (a cell and a space) and the padding leave a markdown block.
  const inner = room;
  const prefix = `question-${index}`;
  const answered = v.review[index]?.isAnswered;
  const inset = cellWidth(CARD_INSET);
  const hit = (name: string) => `${prefix}-${name}`;
  const drawn = cardRows(v, index, {
    ...HOUSE,
    width: room,
    here: isActive,
    live: !!actions,
    writing: isActive ? writingIn(current, live) : undefined,
    hit,
  });
  const lines = (row: CardRow): Line[] => {
    switch (row.kind) {
      case "body":
        return [markdown(row.text, inset, inner)];
      case "detail":
        return [markdown(row.text, 4 + inset, inner, true)];
      case "recommended":
        return [markdown(`**Recommended:** ${row.text}`, inset, inner, true)];
      case "take":
        return [line([span(CARD_INSET), span(row.text, { role: "dim", hit: row.hit })])];
      default:
        return row.lines;
    }
  };
  // The blocks of the card, a blank row between: heading, body, answers and note, then what is said.
  const block = (...kinds: CardRow["kind"][]) =>
    drawn.filter((row) => kinds.includes(row.kind)).flatMap(lines);
  const rows = spaced([
    block("heading"),
    block("body"),
    block("choice", "detail", "note", "ask"),
    block("recommended"),
    block("take"),
  ]);

  const press = (name: string) => {
    if (name === hit("activate")) return actions?.go(index);
    if (name === hit("write")) return actions?.edit(index, "write");
    if (name === hit("note")) return actions?.edit(index, "note");
    if (name === hit("ask")) return actions?.edit(index, "ask");
    if (name === hit("accept")) return actions?.accept(index);
    const at = Number(name.slice(hit("choose-").length));
    // A press on the one chosen answer takes it back: the card keeps no row to clear it.
    return item.entries[at]?.isChosen && !several
      ? actions?.clear(index)
      : actions?.pick(index, at);
  };
  return quoted(els, paintLines(els, rows, { press: actions ? press : undefined, width: room }), {
    key: item.label,
    width,
    // An answered card has a green rail; the keyboard's is bright and the rest are quiet.
    rail: answered ? "answered" : isActive ? "bright" : "quiet",
  });
}

/** The closing row's controls, as the painter names their Buttons. */
export const CLOSING = {
  count: "round-count",
  fill: "round-fill",
  take: "round-take",
  note: "round-note",
} as const;

/**
 * The row after the last card, the kit's: the count goes back to the first question, Fill prompt
 * puts the reply in the prompt, one press takes the recommendations left, and the round's note
 * stands under it once it has words.
 */
export function closingRow(
  els: Els,
  columns: number,
  view: View,
  current: Current | null,
  actions: RoundActions | undefined,
  sent: boolean,
  live = "",
) {
  const width = widthCap("reading", columns);
  const room = Math.max(1, width - 4);
  const isActive = current?.view.isReview === true;
  const press = (name: string) =>
    name === CLOSING.count
      ? actions?.top()
      : name === CLOSING.fill
        ? actions?.fill()
        : name === CLOSING.take
          ? actions?.acceptRest()
          : actions?.edit(view.count, "note");
  const rows = cardRows(view, view.count, {
    ...HOUSE,
    width: room,
    here: isActive,
    live: !!actions,
    // The closing row's controls are named as the painter names their Buttons.
    hit: (name) => name,
    writing: isActive ? writingIn(current, live) : undefined,
    sent,
  }).flatMap((row) => (row.kind === "closing" || row.kind === "note" ? row.lines : []));
  // The rail is a card's: answered once every question is, bright while the keyboard is here.
  const rail = railRole({ active: isActive, answered: view.answered === view.count });
  return quoted(els, paintLines(els, rows, { press: actions ? press : undefined, width: room }), {
    key: "round-closing",
    width,
    rail: rail === "success" ? "answered" : rail === "dim" ? "quiet" : "bright",
  });
}

/** One blank row between the blocks of a terminal reply. */
export const spacer = (els: Els) => paintLines(els, [blank()]);

/** A passage of the reply the engine sets, as wide as the room. */
export const preamble = (els: Els, columns: number, text: string) =>
  paintLines(els, [markdown(text, 0, columns)], { width: columns });

export const ROUND_FOCUS = "round-current";
const shortcuts = "abcdefghijklmnopqrstuvwxyz?";

/**
 * An upper estimate of the rows the whole round takes in the transcript at `columns`, wrapped as
 * the cards wrap, with room for the closing row and the spacers. It only has to be sure of a
 * round that fits: a round it counts too tall is left to the key hints.
 */
export function roundRows(items: Held["form"]["items"], columns: number) {
  const width = Math.max(1, columns - 10);
  const wrapped = (text: string) =>
    text
      .split("\n")
      .reduce((rows, part) => rows + Math.max(1, Math.ceil(cellWidth(part) / width)), 0);
  return (
    items.reduce(
      (rows, item) =>
        rows +
        6 +
        wrapped(item.title) +
        (item.body ? wrapped(item.body) + 1 : 0) +
        item.options.reduce(
          (sum, o) => sum + wrapped(o.text) + (o.detail ? wrapped(o.detail) : 0),
          0,
        ),
      0,
    ) + 4
  );
}

/**
 * The guide above the prompt while the cards have the keys. The host sends unmatched printable
 * keys back to the prompt, so while the band has the keys every letter is bound, and every digit
 * so a row answers by its place on screen.
 */
export function controlBar(
  els: Els,
  current: Current,
  /** The band's room in cells. */
  columns: number,
  home: () => unknown,
  press: (key: string) => unknown,
  /** Set while the transcript is scrolled back: a press on the row's words brings the round into view. */
  jump?: () => unknown,
  /** The prompt holds answers to the round, which `current` has on it: Enter sends them. */
  isTyped = false,
) {
  const { view } = current;
  const item = view.item;
  const letters =
    item?.entries
      .flatMap((entry) => (entry.kind !== "write" && isKey(entry.letter) ? [entry.letter] : []))
      .sort() ?? [];
  const write = item ? writeKey(item) : "";
  const first = letters[0]?.charCodeAt(0) ?? 0;
  const picks =
    letters.length > 1 && letters.every((c, i) => c.charCodeAt(0) === first + i)
      ? `${letters[0]}–${letters.at(-1)}`
      : letters.join("");
  const position = view.isReview
    ? `Review  ${view.answered}/${view.count} answered`
    : `${view.item?.label}/${view.count}`;
  const hint = (hotkey: string, label: string) => [span(`${hotkey} ${label}`, { role: "dim" })];
  /** The parts of one row, a cell apart. */
  const row = (parts: Span[][]) =>
    line(parts.flatMap((part, i) => (i ? [span(" "), ...part] : part)));
  /** A hint the row leaves out where the band has no room for it; the first ones go in first. */
  const spare = new Set<Span[]>();
  const optional = (part: Span[]) => {
    spare.add(part);
    return part;
  };
  const fitted = (parts: Span[][]) => {
    let kept = parts.filter((part) => !spare.has(part));
    for (const part of spare) {
      const wider = parts.filter((one) => one === part || kept.includes(one));
      if (cellWidth(textOf(row(wider))) <= columns) kept = wider;
    }
    return kept;
  };
  const painted = (parts: Span[][]) => drawn(row(fitted(parts)));
  const drawn = (words: Line) =>
    stack(
      els,
      paintLines(els, [words], {
        press: (name) => (name === ROUND_FOCUS ? home() : name === "below" ? jump?.() : undefined),
        autoFocus: ROUND_FOCUS,
      }),
      hotkeys(
        els,
        Array.from(`${shortcuts}${POSITIONS}`, (key) => ({ key, press: () => press(key) })),
      ),
    );
  // The position is where the ring rests, and a press on it goes home; it is as wide as the
  // longest position, so the hints keep their place from one question to the next.
  const here = [
    span(position.padEnd(Math.max(6, cellWidth(`Q${view.count}/${view.count}`))), {
      role: "accent",
      bold: true,
      hit: ROUND_FOCUS,
    }),
  ];
  // The prompt holds answers, and some of their cards may not be on screen: the row says what Enter
  // sends, until the cards are given the keys.
  if (isTyped && !current.hasKeys) {
    const said = view.review
      .filter((row) => row.isAnswered)
      .map((row) => `${view.count === 1 ? "" : `${row.label} `}${row.shown}`)
      .join(" · ");
    const spans = [
      ...here,
      span(" "),
      span(typedCaption(view.answered, view.count), { role: "text", bold: true }),
      span("  "),
      span(said.replace(/\s+/g, " "), { role: "dim" }),
    ];
    return drawn(line(truncateSpans(spans, columns)));
  }
  // Scrolled back, the question is out of sight: the row says so and a press brings it down. It
  // is the same one row, and the guide's keys keep working underneath.
  if (jump)
    return painted([
      here,
      [span("A question waits below", { role: "accent", bold: true, hit: "below" })],
    ]);
  // The guide's keys reach the band only while it has them. A click in the transcript hands them
  // back to the prompt and the host does not say so, and the band takes the keys from `Alt+a` or
  // `ctrl+x tab`, not from a click: until a move into the band proves otherwise, the row names
  // the chord instead of promising keys it cannot hear.
  if (!current.hasKeys) return painted([here, hint("alt+a", "for the keys")]);
  // The band's own keyboard goes with Escape or a click; the keys the prompt hands on, with Escape.
  const holder =
    current.hasKeys === "prompt"
      ? hint("esc", "prompt")
      : [span("keys here", { role: "dim" as const })];
  if (view.isReview)
    // The last step offers the reply; with none yet, Enter goes back to the first question.
    return painted([
      [span(position, { role: "accent", bold: true })],
      hint("jk", "move"),
      [span(`enter ${view.reply ? "fill" : "first question"}`, { hit: ROUND_FOCUS })],
      ...(view.reply ? [optional(hint("s", "send"))] : []),
      ...(view.rest ? [optional(hint("y", `take ${view.rest}`))] : []),
      hint("n", "note"),
      hint("r", "back"),
      holder,
    ]);
  return painted([
    here,
    hint("jk", "move"),
    ...(picks ? [hint(picks, "pick")] : []),
    hint(item && isOpenWriteIn(item) ? "enter" : write, "write"),
    hint("n", "note"),
    ...(view.reply && !(item && isOpenWriteIn(item)) ? [optional(hint("enter", "fill"))] : []),
    ...(view.review[view.step]?.isAnswered ? [optional(hint("x", "clear"))] : []),
    ...(item && takesMany(item) ? [optional(hint("y", "take"))] : []),
    optional(hint("?", "ask")),
    hint("r", "review"),
    holder,
  ]);
}

/**
 * The row above the prompt while the prompt is a card's field: what it is writing, Save and
 * Cancel, and the question, cut to what is left. As tall as the guide, so the prompt stays put.
 */
export function writingBar(
  els: Els,
  columns: number,
  o: {
    field: NonNullable<Editing>;
    item: View["item"];
    /** Escape cancels; false where it is the prompt's own key (vim). */
    hasEscape: boolean;
    save: () => unknown;
    cancel: () => unknown;
  },
) {
  const [row = blank()] = buttonLines(
    [
      { hotkey: "enter", label: o.field === "ask" ? "Send" : "Save", hit: "keep", isLit: true },
      { hotkey: o.hasEscape ? "esc" : "", label: "Cancel", hit: "cancel", essential: true },
    ],
    columns,
    { lead: [span(writingCaption(o.field, o.item?.label), { role: "text", bold: true })] },
  );
  const title = o.item?.title
    ? [span("  "), span(textOf(line(inline(o.item.title))), { role: "dim" })]
    : [];
  return paintLines(els, [line(truncateSpans([...row.spans, ...title], columns))], {
    press: (name) => (name === "keep" ? o.save() : o.cancel()),
    width: columns,
  });
}

// ---- Desktop and VS Code

/** What a press on a transcript card's control does, by its `hit`. */
export function roundPress(
  actions: RoundActions,
  writing: Writing | null | undefined,
  count: number,
) {
  return (name: string) => {
    const own = writing?.act[name];
    if (own) return own();
    if (name === "review") return actions.go(count);
    if (name === "send") return actions.send();
    if (name === "fill") return actions.fill();
    if (name === "take") return actions.acceptRest();
    if (name === "round-note") return actions.edit(count, "note");
    const answer = /^review-answer-(\d+)$/.exec(name);
    if (answer) return actions.go(Number(answer[1]));
    const card = /^question-(\d+)-(choose|write|note|ask|clear|accept)(?:-(\d+))?$/.exec(name);
    if (!card) return undefined;
    const question = Number(card[1]);
    if (card[2] === "choose") return actions.pick(question, Number(card[3]));
    if (card[2] === "write" || card[2] === "note" || card[2] === "ask")
      return actions.edit(question, card[2]);
    return card[2] === "clear" ? actions.clear(question) : actions.accept(question);
  };
}

/** One question of the transcript, as the surface draws it: its heading, answers, field and actions. */
function question(
  g: Gui,
  held: Held,
  index: number,
  actions: RoundActions | undefined,
  writing: Writing | null | undefined,
  sent: boolean,
) {
  const show = viewOf(held.form, { ...held.draft, step: index });
  const item = show.item;
  if (!item) return null;
  const prefix = `question-${index}`;
  const answered = show.review[index]?.isAnswered;
  const mine = writing?.question === index ? writing : undefined;
  const choices: Choice[] = item.entries.flatMap((entry, i) => {
    if (entry.kind === "write") return [];
    const option = {
      tag: entry.letter,
      label: entry.kind === "accept" ? entry.text : labelOf(entry.text),
    };
    return [
      {
        // With no actions (a round already sent) the mark is an icon: nothing is pressed.
        key: actions ? option.tag : "",
        text: option.label,
        aside: entry.isRecommended ? "Recommended" : undefined,
        detail: entry.detail || undefined,
        chosen: entry.isChosen,
        multiple: item.isSeveral,
        answered,
        hit: `${prefix}-choose-${i}`,
      },
    ];
  });
  const written = item.written
    ? noticeGui(g, {
        text: [
          span("Answer: ", { bold: true, role: sent ? "success" : undefined }),
          span(item.written),
        ],
        status: "text",
      })
    : null;
  const write =
    mine?.field === "write"
      ? choiceGui(fieldEvents(g, eventsOf(mine)), {
          key: writeKey(item),
          text: mine.value,
          literal: true,
          chosen: true,
          hit: mine.hit,
          ...mine.props,
        })
      : actions
        ? choiceGui(g, {
            key: writeKey(item),
            text: item.written ? "Edit answer" : "Write your own answer",
            chosen: Boolean(item.written),
            hit: `${prefix}-write`,
          })
        : null;
  const note =
    mine?.field === "note"
      ? noteGui(fieldEvents(g, eventsOf(mine)), { value: mine.value, hit: mine.hit, ...mine.props })
      : item.note
        ? noticeGui(g, { text: `Note: ${item.note}`, status: "dim" })
        : null;
  const ask =
    mine?.field === "ask"
      ? noteGui(fieldEvents(g, eventsOf(mine)), {
          value: mine.value,
          label: "Ask",
          hit: mine.hit,
          ...mine.props,
        })
      : null;
  const controls: Button[] = actions
    ? [
        ...(mine?.field === "note"
          ? []
          : [{ hotkey: "", label: item.note ? "Edit note" : "Add note", hit: `${prefix}-note` }]),
        ...(mine?.field === "ask"
          ? []
          : [{ hotkey: "", label: "Ask about it", hit: `${prefix}-ask` }]),
        ...(answered && mine?.field !== "write"
          ? [{ hotkey: "", label: "Clear answer", hit: `${prefix}-clear` }]
          : []),
        ...(takesMany(item)
          ? [
              {
                hotkey: "",
                label: `Take ${item.accepts}`,
                hit: `${prefix}-accept`,
                isLiteral: true,
              },
            ]
          : []),
      ]
    : [];
  return column(
    g,
    { key: `${prefix}-card` },
    column(
      g,
      { gap: "xs" },
      headingGui(g, { label: item.label, title: item.title, answered }),
      item.body ? proseGui(g, { text: item.body }) : null,
      item.recommended
        ? proseGui(g, { text: `**Recommended:** ${item.recommended}`, isDim: true })
        : null,
    ),
    column(g, { gap: "sm" }, choices.length ? choicesGui(g, choices) : null, write),
    // Save, Cancel and Add line stand right under the field they belong to.
    mine?.field === "write" ? buttonRow(g, { rows: [mine.buttons] }) : written,
    note,
    mine?.field === "note" ? buttonRow(g, { rows: [mine.buttons] }) : null,
    ask,
    ask && mine ? buttonRow(g, { rows: [mine.buttons] }) : null,
    buttonRow(g, { rows: [controls] }),
  );
}

/**
 * The transcript's cards and reply controls. Where the host can jump to a card by key,
 * offer a review with links back to its answers; otherwise end with the count and reply buttons.
 */
export function nativeRound(
  g: Gui,
  held: Held,
  current: Current | null,
  actions: RoundActions | undefined,
  writing: Writing | null | undefined,
  sent = false,
  epilogue = "",
) {
  const view = current?.view ?? viewOf(held.form, held.draft);
  const open = sent || (current ? view.isReview : true);
  const reply: Button[] =
    actions && view.reply
      ? [
          { hotkey: "", label: "Send reply", hit: "send", isLit: true },
          { hotkey: "", label: "Fill prompt", hit: "fill" },
        ]
      : [];
  const take: Button[] =
    actions && view.rest ? [{ hotkey: "", label: takeLabel(view.rest), hit: "take" }] : [];
  const count = closingGui(g, { answered: view.answered, total: view.count, sent });
  const cards = held.form.items.map((_, index) => question(g, held, index, actions, writing, sent));
  const foot = !can(g, "transcriptKeyScroll")
    ? [
        count,
        view.note ? noticeGui(g, { text: `Round note: ${view.note}`, status: "dim" }) : null,
        buttonRow(g, { rows: [[...reply, ...take]] }),
      ]
    : [
        count,
        actions
          ? buttonRow(g, {
              rows: [
                [
                  { hotkey: "", label: open ? "Hide review" : "Review answers", hit: "review" },
                  ...take,
                ],
              ],
            })
          : null,
        ...(open
          ? [
              column(
                g,
                { gap: "sm" },
                ...view.review.map((row, i) =>
                  summaryGui(g, {
                    label: row.label,
                    title: row.title,
                    values: row.isAnswered ? [{ text: row.shown, literal: true }] : [],
                    note: row.note,
                    hit: actions ? `review-answer-${i}` : undefined,
                  }),
                ),
              ),
              writing?.question === view.count
                ? noteGui(fieldEvents(g, eventsOf(writing)), {
                    value: writing.value,
                    hit: writing.hit,
                    ...writing.props,
                  })
                : view.note
                  ? noticeGui(g, { text: `Round note: ${view.note}`, status: "dim" })
                  : null,
              writing?.question === view.count
                ? buttonRow(g, { rows: [writing.buttons] })
                : actions
                  ? buttonRow(g, {
                      rows: [
                        [
                          {
                            hotkey: "",
                            label: view.note ? "Edit round note" : "Add round note",
                            hit: "round-note",
                          },
                          ...reply.toReversed(),
                        ],
                      ],
                    })
                  : null,
            ]
          : []),
      ];
  return column(
    g,
    { gap: "md" },
    ...cards,
    // What the message said after its questions sits between the last card and the count.
    epilogue ? proseGui(g, { text: epilogue }) : null,
    column(g, { key: "round-closing", gap: "sm" }, ...foot),
  );
}
