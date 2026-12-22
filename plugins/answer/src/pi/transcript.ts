import type { Theme } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  type Focusable,
  matchesKey,
  ScrollView,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import type { Button } from "@agents/kit-buttons/contract.ts";
import { buttonRow } from "@agents/kit-buttons/terminal.ts";
import { takeLabel } from "@agents/kit-card/contract.ts";
import {
  cellWidth,
  hitSpans,
  line,
  span,
  truncateSpans,
  type Line,
  type Span,
} from "@agents/kit-core/lines.ts";
import { markdownLines, paintLine, paintSpan } from "@agents/kit-core/paint/pi.ts";
import { tokens, widthCap } from "@agents/kit-core/tokens.ts";
import { prose } from "@agents/kit-prose/terminal.ts";
import { CARD_INSET, cardRows, rail, sectionsOf } from "../lib/card.ts";
import { type Held, view, viewOf } from "../lib/forms.ts";
import { isOpenWriteIn, keyAction, type RoundAction } from "../lib/keys.ts";
import { type Field, typedCaption, writingCaption } from "../lib/offer.ts";

export type { RoundAction } from "../lib/keys.ts";
export type Round = Held & { anchor?: string; sent?: boolean };

/** One drawn row of a card; `isWriting` marks the rows that show what the prompt is writing. */
type Row = { line: Line; isWriting?: boolean };
/** A control on a painted row: its cells, and what pressing it does. */
type ActCell<A> = { start: number; end: number; act: A };
type Hit<A> = { text: string; cells: ActCell<A>[] };
/** An open field's address: the form and step it belongs to, and what it is. */
export type Typing = { form: string; kind: Field; step: number };
/** An open field and what is in it: what a reload has to give back, and to which round. */
export type Typed = Typing & { text: string };

/** The control at `x` on a row, if the pointer is over one. */
const cellAt = <A>(cells: readonly ActCell<A>[], x: number) =>
  cells.find((cell) => x >= cell.start && x < cell.end);
const atCell = <A>(cells: readonly ActCell<A>[], x: number) => cellAt(cells, x)?.act;

/** One entry per round. Redraw it from current state rather than appending copies as it changes. */
export class Transcript implements Component {
  private hits = new Map<number, Hit<RoundAction>>();
  private stops: number[] = [];
  private ends: number[] = [];
  /** The control under the mouse. */
  private hovered?: RoundAction;
  /** The rows of the field the prompt is writing. */
  private written?: { step: number; first: number; end: number };

  constructor(
    private readonly theme: Theme,
    private readonly read: () =>
      | {
          round: Round;
          active: boolean;
          writing?: Typed;
        }
      | undefined,
    private readonly onAction: (action: RoundAction) => void,
  ) {}

  invalidate(): void {}

  span(step: number): [number, number] | undefined {
    if (this.written?.step === step) return [this.written.first, this.written.end];
    const start = this.stops[step];
    const end = this.ends[step];
    return start === undefined || end === undefined ? undefined : [start, end];
  }

  render(columns: number): string[] {
    this.hits.clear();
    this.stops = [];
    this.ends = [];
    this.written = undefined;
    const state = this.read();
    if (!state || columns < 20) return [];
    const { round, active, writing } = state;
    const { theme } = this;
    // Match the assistant transcript's left inset and leave room for Pi's scrollbar.
    const width = widthCap("reading", columns - tokens.gutter);
    const inner = Math.min(width - tokens.gutter, tokens.prose);
    const out: string[] = [];
    // A card's own rows stand after the column its parts keep for the pointer.
    const room = inner - cellWidth(CARD_INSET);
    const inset = (spans: Span[]): Line => line([span(CARD_INSET), ...spans]);
    // Every control on this drawing, by the hit its painted cells carry. A row that is one
    // control hands the same hit to all of its words, so the rail and the room after it stay
    // pi's: a click there does nothing, as it did when the rows carried an action whole.
    const actions = new Map<string, RoundAction>();
    let rowHits = 0;
    const asRows = (lines: Line[], act?: RoundAction): Row[] =>
      lines.map((drawn) => {
        if (!act) return { line: drawn };
        const hit = `row:${rowHits++}`;
        actions.set(hit, act);
        return { line: { ...drawn, spans: hitSpans(drawn.spans, hit) } };
      });
    const section = (
      step: number,
      heading: Row[],
      body: Row[],
      state?: { here: boolean; answered: boolean },
    ) => {
      if (out.length) out.push("", "");
      this.stops[step] = out.length;
      const append = (row: Row) => {
        // The rail and its gutter are measured by the painter: only the cells a control was
        // given are read back.
        const painted = paintLine(
          theme,
          rail({ active: state?.here, answered: state?.answered }, row.line),
          inner + 1 + tokens.gutter,
        );
        if (row.isWriting)
          this.written = { step, first: this.written?.first ?? out.length, end: out.length + 1 };
        const cells = painted.cells.flatMap((cell) => {
          const act = actions.get(cell.hit);
          return act ? [{ start: cell.start, end: cell.end, act }] : [];
        });
        if (cells.length) this.hits.set(out.length, { text: painted.text, cells });
        out.push(painted.text);
      };
      sectionsOf<Row>({ line: line([]) }, heading, body).forEach(append);
      this.ends[step] = out.length;
    };
    const current = view(round.form, round.draft);
    // What this half chooses of what a card's rows leave to the half.
    const house = {
      width: inner,
      live: active,
      hovered: this.hovered,
      body: "picks",
      detail: "clamped",
      strip: "key",
      writeMarks: "question",
    } as const;
    for (let step = 0; step < current.count; step++) {
      const shown = view(round.form, { ...round.draft, step });
      const item = shown.item;
      if (!item) continue;
      const here = active && current.step === step;
      const answered = current.review[step]?.isAnswered ?? false;
      const heading: Row[] = [];
      const rows: Row[] = [];
      const more: Row[] = [];
      const field = here && writing?.step === step ? writing : undefined;
      const mark = (drawn: Row[], isWriting: boolean): Row[] =>
        isWriting ? drawn.map((row) => ({ ...row, isWriting })) : drawn;
      for (const row of cardRows(shown, step, {
        ...house,
        here,
        writing: field && { field: field.kind, text: field.text },
        // The note's row holds two controls, so it names them itself.
        hit: (name) => {
          if (name !== "note" && name !== "ask") return undefined;
          const hit = `${name}:${step}`;
          actions.set(hit, { kind: name, step });
          return hit;
        },
      })) {
        if (row.kind === "heading") heading.push(...asRows(row.lines));
        else if (row.kind === "body") {
          // A round's body is not repeated: pi keeps the assistant message above the cards with its
          // own Markdown, so a second copy is either a block cut in half or the whole text twice. A
          // pick list's body is its row's own line (the size, the route), which the row wording
          // does not say.
          const detail = markdownLines(theme, row.text, room);
          rows.push(...asRows(detail.map((text) => inset([span(text)]))));
          rows.push({ line: line([]) });
        } else if (row.kind === "choice") {
          // A click on the one chosen answer takes it back, so no row is kept to clear it.
          const action: RoundAction | undefined = !active
            ? undefined
            : item.entries[row.entry]?.isChosen && !item.isSeveral
              ? { kind: "clear", step }
              : { kind: "pick", step, entry: row.entry };
          rows.push(...mark(asRows(row.lines, action), row.isWrite && field?.kind === "write"));
        } else if (row.kind === "note") {
          // With both, each has its own cells; alone, the note has the row's words.
          const isAlone = row.lines.every((drawn) => drawn.spans.every((s) => !s.hit));
          rows.push(
            ...mark(
              asRows(row.lines, active && isAlone ? { kind: "note", step } : undefined),
              field?.kind === "note",
            ),
          );
        } else if (row.kind === "ask") rows.push(...mark(asRows(row.lines), true));
        else if (row.kind === "recommended")
          more.push(
            ...asRows(
              markdownLines(
                theme,
                `Recommended: ${row.text}`,
                room,
                { color: (text) => paintSpan(theme, span(text, { role: "dim" })) },
                3,
              ).map((text) => inset([span(text)])),
            ),
          );
        else if (row.kind === "take")
          more.push(
            ...asRows(
              prose({ text: row.text, width: room, isDim: true }).map((drawn) =>
                inset(drawn.spans),
              ),
              { kind: "accept", step },
            ),
          );
      }
      section(step, heading, sectionsOf<Row>({ line: line([]) }, rows, more), { here, answered });
    }

    // The row after the last card: the count goes back to the first question, Fill puts the
    // reply in the prompt, one press takes the recommendations left, and the round's note stands
    // under it once it has words.
    const last = active && current.isReview;
    const ends: RoundAction[] = [
      { kind: "top" },
      { kind: "fill" },
      { kind: "note", step: current.count },
      { kind: "acceptRest" },
    ];
    ends.forEach((action, i) => actions.set(String(i), action));
    const roundNote = last && writing?.step === current.count ? writing : undefined;
    const closingRow: Row[] = cardRows(current, current.count, {
      ...house,
      here: last,
      sent: round.sent,
      writing: roundNote && { field: "note", text: roundNote.text },
      hit: (name) =>
        ({ "round-count": "0", "round-fill": "1", "round-note": "2", "round-take": "3" })[name],
    }).flatMap((row) =>
      row.kind === "closing" || row.kind === "note"
        ? row.lines.map((drawn) => ({ line: drawn, isWriting: !!roundNote && row.kind === "note" }))
        : [],
    );
    section(current.count, closingRow, [], {
      here: last,
      // The rail says what a card's does: answered once every question is.
      answered: current.answered === current.count,
    });
    return out;
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const action = atCell(this.hits.get(event.y)?.cells ?? [], event.x);
    if (event.type === "move") {
      const changed = JSON.stringify(this.hovered) !== JSON.stringify(action);
      this.hovered = action;
      // pi drops a result that is not `handled`, and its `render` with it.
      return changed ? { handled: true, render: true } : undefined;
    }
    if (!action || event.button !== "left") return undefined;
    if (event.type === "click") this.onAction(action);
    return event.type === "press" || event.type === "click" ? { handled: true } : undefined;
  }
}

/** The prompt normally owns the keyboard. Alt+a hands it to the guide until Esc or a prompt click. */
export class AnswerGuide implements Component, Focusable {
  private hits = new Map<number, Hit<() => void>>();
  private hover?: { x: number; y: number };
  private isFocused = false;
  private size: string | undefined;

  constructor(
    private readonly tui: TUI,
    private readonly theme: Theme,
    private readonly read: () => Held | null,
    private readonly onAction: (action: RoundAction) => void,
    private readonly onResize: () => void,
    /** The field the prompt is writing, and what ends it. */
    private readonly field: {
      writing(): Typing | undefined;
      /** Whether a field typed into before a reload waits to be opened again. */
      isKept(): boolean;
      save(): void;
      cancel(): void;
    },
    /** Whether the prompt holds answers to the round, which `read` then has on it. */
    private readonly isTyped: () => boolean = () => false,
  ) {}

  get focused(): boolean {
    return this.isFocused;
  }
  set focused(value: boolean) {
    this.isFocused = value;
    this.tui.requestRender();
  }

  invalidate(): void {}

  handleInput(data: string): void {
    const v = viewOf(this.read());
    if (!v) return;
    // Alt+a, which gave the guide the keys, gives them back as Esc does.
    const key =
      matchesKey(data, "escape") || matchesKey(data, "alt+a")
        ? "escape"
        : matchesKey(data, "enter")
          ? "enter"
          : data;
    const action = keyAction(key, v);
    if (action) this.onAction(action);
  }

  render(columns: number): string[] {
    this.hits.clear();
    const v = viewOf(this.read());
    if (!v) return [];
    const label = v.isReview ? "Review" : (v.item?.label ?? "Answer");
    if (columns < 20) return [];
    const size = `${columns}x${this.tui.terminal.rows}`;
    if (this.size && size !== this.size) queueMicrotask(this.onResize);
    this.size = size;
    const gap = " ".repeat(tokens.gutter);
    const writing = this.field.writing();
    if (writing)
      return this.shortcuts(
        columns,
        [
          {
            hotkey: "enter",
            label: writing.kind === "ask" ? "Send" : "Save",
            hit: "key:0",
            isLit: true,
          },
          { hotkey: "esc", label: "Cancel", hit: "key:1" },
          { hotkey: "shift+enter", label: "newline" },
        ],
        [() => this.field.save(), () => this.field.cancel()],
        [span(writingCaption(writing.kind, v.item?.label), { role: "text", bold: true })],
      );
    if (!this.focused && this.isTyped()) {
      const said = v.review
        .filter((row) => row.isAnswered)
        .map((row) => `${v.count === 1 ? "" : `${row.label} `}${row.shown}`)
        .join(" · ");
      return this.offer(columns, "Answer", [
        span(gap),
        span(typedCaption(v.answered, v.count), { role: "text", bold: true }),
        span(gap),
        span(said.replace(/\s+/g, " "), { role: "dim" }),
      ]);
    }
    const progressText = `${label}  ${v.answered}/${v.count} answered`;
    if (!this.focused)
      return this.offer(columns, this.field.isKept() ? "Resume editing" : "Answer", [
        span(gap),
        span(progressText, { role: "dim" }),
      ]);
    const acts: (() => void)[] = [];
    const hint = (hotkey: string, label: string): Button => ({ hotkey, label });
    const action = (hotkey: string, label: string, act: RoundAction): Button => {
      acts.push(() => this.onAction(act));
      return { hotkey, label, hit: `key:${acts.length - 1}` };
    };
    const hints: Button[] = [];
    if (v.item) {
      const item = v.item;
      const letters = item.entries.map((entry) => entry.letter);
      const picks = letters.filter((key, i) => key && item.entries[i]?.kind !== "write");
      const write = letters.find((_, i) => item.entries[i]?.kind === "write");
      const consecutive = picks.every(
        (key, i) => i === 0 || key.charCodeAt(0) === picks[i - 1]!.charCodeAt(0) + 1,
      );
      if (picks.length)
        hints.push(
          hint(
            picks.length > 1 && consecutive ? `${picks[0]}–${picks.at(-1)}` : picks.join("/"),
            "pick",
          ),
        );
      const isOpen = isOpenWriteIn(item);
      if (write)
        hints.push(
          action(isOpen ? "enter" : write, "Write", {
            kind: "pick",
            step: v.step,
            entry: letters.indexOf(write),
          }),
        );
      if (v.reply && !isOpen) hints.push(action("enter", "Fill", { kind: "fill" }));
    } else {
      // The last step offers the reply; with none yet, Enter goes back to the first question.
      hints.push({
        ...(v.reply
          ? action("enter", "Fill", { kind: "fill" })
          : action("enter", "First question", { kind: "top" })),
        isLit: true,
      });
      if (v.reply) hints.push(action("s", "Send", { kind: "send" }));
      if (v.rest) hints.push(action("y", takeLabel(v.rest), { kind: "acceptRest" }));
    }
    hints.push(
      action("n", "Note", { kind: "note", step: v.step }),
      action("r", v.isReview ? "Back" : "Review", { kind: "review" }),
      action("esc", "Prompt", { kind: "release" }),
      hint("jk", "move"),
    );
    if (v.item && v.review[v.step]?.isAnswered)
      hints.push(action("x", "Clear", { kind: "clear", step: v.step }));
    if (v.item?.accepts.includes(","))
      hints.push(action("y", "Take recommendation", { kind: "accept", step: v.step }));
    if (v.item) hints.push(action("?", "Ask", { kind: "ask", step: v.step }));
    const digits = String(v.count).length;
    const stop = `${String(v.step + 1).padStart(digits, "0")}/${v.count}`;
    const role = "text";
    return this.shortcuts(columns, hints, acts, [
      v.isReview
        ? span(progressText, { role, bold: true })
        : span(` ${stop} `, { role, inverse: true }),
    ]);
  }

  /** The buttons as rows, and what each does: `acts` by the number in its `hit`. */
  private shortcuts(
    columns: number,
    keys: Button[],
    acts: (() => void)[],
    lead?: Span[],
  ): string[] {
    return buttonRow(keys, columns - 1, { wrap: true, lead, hover: this.hover }).map((row, y) => {
      const { text, cells } = paintLine(this.theme, row, columns - 1);
      this.hits.set(y, {
        text,
        cells: cells.flatMap((cell) => {
          const act = acts[Number(cell.hit.slice(4))];
          return act ? [{ start: cell.start, end: cell.end, act }] : [];
        }),
      });
      return ` ${text}`;
    });
  }

  /** The one row that offers the keys, with what follows it on the row, cut to the component. */
  private offer(columns: number, label: string, suffix: Span[]): string[] {
    const act = () => this.onAction({ kind: "focus" });
    const [row] = buttonRow(
      [{ hotkey: "alt+a", label, hit: "key:0", essential: true }],
      columns - 1,
      {
        hover: this.hover,
      },
    );
    const painted = paintLine(
      this.theme,
      line(truncateSpans([...(row?.spans ?? []), ...suffix], columns - 1)),
      columns - 1,
    );
    this.hits.set(0, {
      text: painted.text,
      cells: painted.cells.map((cell) => ({ start: cell.start, end: cell.end, act })),
    });
    return [` ${painted.text}`];
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const cell = cellAt(this.hits.get(event.y)?.cells ?? [], event.x - 1);
    if (event.type === "move") {
      const next = cell && { x: cell.start, y: event.y };
      const changed = this.hover?.x !== next?.x || this.hover?.y !== next?.y;
      this.hover = next;
      // pi drops a result that is not `handled`, and its `render` with it.
      return changed ? { handled: true, render: true } : undefined;
    }
    if (!cell || event.button !== "left") return undefined;
    if (event.type === "click") cell.act();
    return event.type === "press" || event.type === "click" ? { handled: true } : undefined;
  }
}

/** Pi has no extension API for scrolling to an entry. If its viewport internals change, the
 * cards are still reachable through ordinary scrollback, and the guide still works. */
export function reveal(
  tui: TUI,
  card: Transcript,
  step: number,
  align: "start" | "end" | "nearest",
): boolean {
  const primary: unknown = Reflect.get(tui, "getPrimaryScrollView");
  if (typeof primary !== "function") return true; // Unsupported viewport; keep manual scrolling.
  tui.renderNow();
  const scroll: unknown = primary.call(tui);
  if (!(scroll instanceof ScrollView)) return true;
  const width = scroll.getContentWidth(tui.terminal.columns);
  function locate(component: Component): number | undefined {
    if (component === card) return 0;
    // pi's `Container` is the tree's node; reached by shape so the plugin need not import it.
    const children = (component as { children?: unknown }).children;
    if (!Array.isArray(children)) return undefined;
    let preceding = 0;
    for (const child of children as Component[]) {
      const found = locate(child);
      if (found !== undefined) return preceding + found;
      preceding += child.render(width).length;
    }
    return undefined;
  }
  const offset = locate(scroll);
  const span = card.span(step);
  if (offset === undefined || !span) return false;
  const start = offset + span[0];
  const end = offset + span[1] - scroll.viewportHeight;
  if (align === "nearest" && end <= start) {
    const top = Math.max(end, Math.min(start, scroll.scrollTop));
    if (top !== scroll.scrollTop) scroll.scrollTo(top);
  } else {
    scroll.scrollTo(align === "end" ? Math.max(start, end) : start);
  }
  return true;
}
