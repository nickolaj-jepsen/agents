/**
 * A round of questions or a pick list lives in the transcript as cards, with its keys in a guide
 * above the prompt. In pi's regular mode the terminal owns the scrollback: the cards and the
 * keys work there, but pi reports no mouse and cannot scroll to a card.
 */
import { randomUUID } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { contentText } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Component, getKeybindings, matchesKey, type TUI } from "@earendil-works/pi-tui";
import { isReplyOf, ownDraft, placeReply } from "./lib/draft.ts";
import {
  type Action,
  formId,
  hasWork,
  isLeftBehind,
  offer,
  step as stepForm,
  type View,
  viewOf,
} from "./lib/forms.ts";
import { isHeld } from "./lib/held.ts";
import { asideNotice, offerNote, replacedNotice } from "./lib/offer.ts";
import { aboutWords, isAbout, isAsFilled, isEditOf, readTyped, typedReply } from "./lib/typed.ts";
import { AnswerOffer } from "./pi/offer.ts";
import {
  AnswerGuide,
  type Round,
  type RoundAction,
  type Typed,
  type Typing,
  Transcript,
  reveal,
} from "./pi/transcript.ts";

const WIDGET_KEY = "answer";
const SHORTCUT = "alt+a";
const ENTRY = "answer-form";
const CARD = "answer-round";

/** Only the card entry is visible. State entries update that same card by its anchor. */
type Saved = {
  held: Round | null;
  aside?: Round | null;
  archived?: Round;
  typing?: Typed | null;
};

/** What has the keys now: the prompt, as the guide takes them. The TUI class has it; its interface doesn't. */
const focusedOf = (tui: TUI): Component | null =>
  "getFocusedComponent" in tui && typeof tui.getFocusedComponent === "function"
    ? ((tui.getFocusedComponent() as Component | null) ?? null)
    : null;

/** What pi's prompt editor has beyond a component's, where the one in use has it. */
type Prompt = {
  isShowingAutocomplete?: () => boolean;
  getLines?: () => string[];
  getCursor?: () => { line: number; col: number };
};

/** Whether the prompt reads Enter as a new line: a backslash stands before the cursor. */
function isContinued(prompt: Prompt): boolean {
  const at = prompt.getCursor?.();
  return !!at && prompt.getLines?.()[at.line]?.[at.col - 1] === "\\";
}

/** A card's field while the prompt writes it: what the person had in the prompt goes back after. */
type Borrowed = Typing & {
  draft: string;
  /** What the field held when it opened: with that still in it, nothing was typed. */
  initial: string;
  prompt: Component | null;
  /** The cards had the keys, and get them back. */
  hadKeys: boolean;
};

const hasEditor = (ctx: ExtensionContext) => ctx.mode === "tui" && ctx.hasUI;

function lastAssistantText(messages: AgentMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "assistant") continue;
    const text = contentText(m.content, "\n").trim();
    if (text) return text;
  }
  return "";
}

/** Everything the widget draws of a view, so a step that changes none of it costs no redraw. */
const signature = (view: View | null) => (view ? `${view.id}|${view.answered}` : "");

/** A round as the branch stored it, or none. */
const isRound = (value: unknown) => value === null || isHeld(value);

/** A field another version wrote, or a corrupt one, is skipped rather than believed. */
const isTyped = (value: unknown): value is Typed => {
  if (typeof value !== "object" || value === null) return false;
  const { form, kind, step, text } = value as Partial<Record<keyof Typed, unknown>>;
  return (
    typeof form === "string" &&
    (kind === "write" || kind === "note" || kind === "ask") &&
    typeof step === "number" &&
    Number.isInteger(step) &&
    step >= 0 &&
    typeof text === "string"
  );
};

/** A record another version wrote, or a corrupt one, is skipped rather than believed. */
const isSaved = (data: unknown): data is Omit<Saved, "typing"> & { typing?: unknown } => {
  if (typeof data !== "object" || data === null || !("held" in data)) return false;
  const { held, aside, archived } = data as {
    held: unknown;
    aside?: unknown;
    archived?: unknown;
  };
  return (
    isRound(held) &&
    (aside === undefined || isRound(aside)) &&
    (archived === undefined || isRound(archived))
  );
};

export default function (pi: ExtensionAPI) {
  let held: Round | null = null;
  let aside: Round | null = null;
  const rounds = new Map<string, Round>();
  let ctxOf: ExtensionContext | undefined;
  let tui: TUI | undefined;
  let guide: AnswerGuide | undefined;
  let promptFocus: Component | null = null;
  let filled: { reply: string; round: Round } | undefined;
  let sending: { round: Round; reply: string } | undefined;
  /** The field the prompt is writing. */
  let borrowed: Borrowed | undefined;
  /** The text of a field a reload took away, with the form and step it was typed into. */
  let typing: Typed | undefined;
  let stopKeys: (() => void) | undefined;
  /** What a submit was, until the user message that proves it went in exists. */
  let pending:
    | { round: Round; sent: Round | undefined; interactive: boolean; text: string }
    | undefined;
  const visibleCards = new Set<string>();

  /** The signature the widget last drew. */
  let shown = "";
  /** The last state entry saved, so one that repeats it writes nothing. */
  let saved = "";
  let lastText = "";

  const isTranscript = () => !!held?.anchor && visibleCards.has(held.anchor);

  const release = () => {
    if (guide?.focused) tui?.setFocus(promptFocus);
  };

  const formOf = (round: Round) => formId(round.form);

  /** The answers `text` gives to the held round, null for a message. A reply as filled is not read. */
  const typedOn = (text: string) =>
    !held || borrowed || isAsFilled(text, filled?.reply)
      ? null
      : readTyped(held, text, isEditOf(text, filled?.reply));

  /** The held round as its cards show it: with the answers the prompt holds. */
  let overlay: { held: Round; text: string; round: Round; isTyped: boolean } | undefined;
  const shownRound = (): { round: Round | null; isTyped: boolean } => {
    const text = held && ctxOf && !borrowed ? ctxOf.ui.getEditorText() : "";
    if (!held || !text) return { round: held, isTyped: false };
    if (overlay?.held !== held || overlay.text !== text) {
      const typed = typedOn(text);
      const isTyped = !!typed && !typed.isAsking;
      overlay = {
        held,
        text,
        isTyped,
        round: isTyped ? { ...held, draft: typed.held.draft } : held,
      };
    }
    return overlay;
  };

  /**
   * Moves the answers typed in the prompt onto the cards, for a press that changes the round: the
   * prompt's would hide what it did. What followed them stays in the prompt.
   */
  const takeTyped = (ctx: ExtensionContext) => {
    const typed = typedOn(ctx.ui.getEditorText());
    if (!held || !typed || typed.isAsking) return;
    ctx.ui.setEditorText(typed.rest);
    filled = undefined;
    hold(ctx, { ...held, draft: typed.held.draft });
  };

  /** A question about the item at `step`, as it is sent; none without words. */
  const aboutAt = (round: Round, step: number, text: string) => {
    const item = round.form.items[step];
    return item && text.trim() ? aboutWords(item, text) : undefined;
  };

  /** Puts a question about an item in the prompt, above the draft, for the person to send. */
  const holdAsk = (ctx: ExtensionContext, words: string | undefined) => {
    if (words) ctx.ui.setEditorText(placeReply(ctx.ui.getEditorText(), words));
  };

  /** Sends a question about an item; the round stays open for its answers. */
  const sendAsk = (ctx: ExtensionContext, words: string | undefined) => {
    if (!words) return;
    if (!ctx.model) {
      holdAsk(ctx, words);
      ctx.ui.notify("No model is selected: the question is in the prompt.", "info");
      return;
    }
    if (ctx.isIdle()) pi.sendUserMessage(words);
    else pi.sendUserMessage(words, { deliverAs: "followUp" });
  };

  /** What a field at `kind` and `step` of `round` held when a reload took it away. */
  const keptAt = (round: Round, kind: Typing["kind"], step: number) =>
    typing && typing.form === formOf(round) && typing.kind === kind && typing.step === step
      ? typing.text
      : undefined;

  /** Ends the field, the person's draft back in the prompt; what was typed, if anything was. */
  const returnPrompt = (ctx: ExtensionContext): Typed | undefined => {
    if (!borrowed) return undefined;
    const { form, kind, step, draft, initial } = borrowed;
    const text = ctx.ui.getEditorText();
    borrowed = undefined;
    ctx.ui.setEditorText(draft);
    return text === initial ? undefined : { form, kind, step, text };
  };

  /**
   * Gives an open field's text back to the round it was typed into, as an answer or a note. The
   * field ends with it, so a round that replaces this one can never take its text.
   */
  const commitTyping = (ctx: ExtensionContext, round: Round): Round => {
    const field = returnPrompt(ctx) ?? typing;
    typing = undefined;
    if (!field || field.form !== formOf(round)) return round;
    if (field.kind === "ask") {
      holdAsk(ctx, aboutAt(round, field.step, field.text));
      return round;
    }
    const written = stepForm(at(round, field.step), { do: field.kind, text: field.text });
    return stepForm(written, { do: "go", step: field.step });
  };

  const draw = (ctx: ExtensionContext) => {
    const view = viewOf(held);
    // Changing pi's renderer remounts the widgets on a new TUI without calling their factories.
    if (tui?.children.length === 0) tui = undefined;
    const next = isTranscript() ? `round:${held?.anchor}` : signature(view);
    if (tui && guide && shown === next) {
      tui?.requestRender();
      return;
    }
    if (shown === next && tui) return;
    release();
    guide = undefined;
    shown = next;
    // The factory also tells us the renderer mode; ctx.mode only distinguishes TUI from RPC.
    ctx.ui.setWidget(WIDGET_KEY, (surface, theme) => {
      tui = surface;
      if (isTranscript()) {
        shown = `round:${held?.anchor}`;
        const made = new AnswerGuide(
          surface,
          theme,
          () => shownRound().round,
          (action) => act(ctx, action),
          () => {
            if (made === guide && held) locate(held.draft.step, borrowed ? "nearest" : "start");
          },
          {
            writing: () => borrowed,
            isKept: () => !!held && typing?.form === formOf(held),
            save: () => finish(ctx, ctx.ui.getEditorText()),
            cancel: () => finish(ctx),
          },
          () => shownRound().isTyped,
        );
        guide = made;
        return guide;
      }
      shown = signature(view);
      if (!view) return { render: () => [], invalidate() {} };
      const { answered, title } = view;
      const note = offerNote(answered, SHORTCUT);
      return new AnswerOffer(theme, title, note, () => void open(ctx));
    });
  };

  const remember = (round: Round | null | undefined) => {
    if (round?.anchor) rounds.set(round.anchor, round);
  };
  const save = (archived?: Round) => {
    remember(held);
    remember(aside);
    remember(archived);
    const data: Saved = {
      held,
      aside,
      typing: typing ?? null,
      ...(archived ? { archived } : {}),
    };
    const key = JSON.stringify(data);
    if (key === saved) return;
    saved = key;
    pi.appendEntry<Saved>(ENTRY, data);
  };

  const hold = (ctx: ExtensionContext, round: Round | null, archived?: Round) => {
    const isSame = round === held;
    let next = round;
    // Any way onto the review from an item is where `r` goes back to, not only a move or a flip.
    const isToLast = next?.draft.step === next?.form.items.length;
    if (
      next &&
      isToLast &&
      next.form === held?.form &&
      held.draft.step !== next.draft.step &&
      next.draft.from !== held.draft.step
    )
      next = { ...next, draft: { ...next.draft, from: held.draft.step } };
    // A submit described the round that was held then; a different round is not what it said.
    if (next !== held) pending = undefined;
    held = next;
    if (!isSame || archived) save(archived);
    draw(ctx);
  };

  const adopt = (ctx: ExtensionContext) => {
    if (held || !aside) return;
    held = aside;
    aside = null;
    save();
    draw(ctx);
  };

  const restore = (ctx: ExtensionContext) => {
    if (!hasEditor(ctx)) return;
    returnPrompt(ctx);
    release();
    stopKeys?.();
    stopKeys = ctx.ui.onTerminalInput((data) => promptKey(ctx, data));
    held = null;
    aside = null;
    filled = undefined;
    sending = undefined;
    pending = undefined;
    typing = undefined;
    guide = undefined;
    lastText = "";
    saved = "";
    ctxOf = ctx;
    rounds.clear();
    cards.clear();
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type !== "custom" || entry.customType !== ENTRY || !isSaved(entry.data)) continue;
      held = entry.data.held;
      aside = entry.data.aside ?? null;
      // A field this version does not know costs only its text, never the round's answers.
      typing = isTyped(entry.data.typing) ? entry.data.typing : undefined;
      remember(held);
      remember(aside);
      remember(entry.data.archived);
    }
    shown = "";
    tui = undefined;
    refreshProjection(ctx);
  };

  function refreshProjection(ctx: ExtensionContext) {
    if (!hasEditor(ctx)) return;
    // A compacted card is still in the branch, but no longer in the visible transcript.
    visibleCards.clear();
    for (const entry of ctx.sessionManager.buildContextEntries()) {
      if (entry.type === "custom" && entry.customType === CARD && typeof entry.data === "string")
        visibleCards.add(entry.data);
    }
    draw(ctx);
  }

  pi.on("session_start", (_event, ctx) => restore(ctx));
  pi.on("session_compact", (_event, ctx) => refreshProjection(ctx));
  pi.on("session_tree", (_event, ctx) => restore(ctx));
  pi.on("session_shutdown", (_event, ctx) => {
    if (!ctxOf) return;
    // A reload or a quit ends the field: its text goes to the session, the draft to the prompt.
    const field = returnPrompt(ctx);
    if (field) typing = field;
    save();
    stopKeys?.();
    stopKeys = undefined;
    ctxOf = undefined;
  });

  const locate = (step: number, align: "start" | "end" | "nearest" = "start") => {
    if (!tui || !held?.anchor) return false;
    const card = cards.get(held.anchor);
    return !!card && reveal(tui, card, step, align);
  };
  const cards = new Map<string, Transcript>();
  pi.registerEntryRenderer<string>(CARD, (entry, _options, theme) => {
    const id = entry.data;
    if (typeof id !== "string") return undefined;
    const made = new Transcript(
      theme,
      () => {
        const round = held?.anchor === id ? shownRound().round : rounds.get(id);
        return round && tui?.children.length
          ? {
              round,
              active: held?.anchor === id,
              writing:
                held?.anchor === id && borrowed && ctxOf
                  ? { ...borrowed, text: ctxOf.ui.getEditorText() }
                  : undefined,
            }
          : undefined;
      },
      (action) => {
        if (ctxOf && held?.anchor === id) act(ctxOf, action);
      },
    );
    cards.set(id, made);
    return made;
  });

  pi.on("agent_end", (event) => {
    lastText = lastAssistantText(event.messages);
  });

  // A turn that asks nothing leaves the round: a background task's turn ends on that task's news.
  pi.on("agent_settled", (event, ctx) => {
    if (!hasEditor(ctx) || event.aborted) return;
    const asked = offer(held, lastText);
    if (!asked || asked === held) return;
    // A round that a new one replaces keeps what was typed for it, in its open field or as answers.
    takeTyped(ctx);
    const previous = held ? commitTyping(ctx, held) : null;
    // The questions it asks again keep their answers; the others' go with their round.
    const incoming = offer(previous, lastText) ?? asked;
    if (previous && isLeftBehind(previous, incoming)) {
      aside = previous;
      ctx.ui.notify(replacedNotice(viewOf(previous)?.answered ?? 0), "info");
    }
    const anchor = place();
    filled = undefined;
    hold(ctx, { ...incoming, anchor }, previous ?? undefined);
    if (isTranscript()) locate(0);
  });

  // Extension-authored background input must not dismiss someone else's draft.
  pi.on("input", (event, ctx) => {
    if (event.source === "extension") {
      pending = undefined;
      return;
    }
    // A submit that didn't come by the Enter `promptKey` takes, such as a follow-up's key.
    if (borrowed && event.source === "interactive") {
      finish(ctx, event.text);
      return { action: "handled" as const };
    }
    // A new user attempt supersedes a direct send that failed before becoming a message.
    sending = undefined;
    if (!held || !event.text.trim()) return;
    // A question about the round is no answer to it: the round stays open.
    const answering = held;
    // The prompt carries the reply of an earlier fill, which answers the round as it was then.
    const replied = filled && isReplyOf(event.text, filled.reply) ? filled.round : undefined;
    const own = isReplyOf(event.text, viewOf(answering)?.reply ?? "") ? answering : undefined;
    if (!replied && !own && isAbout(held, event.text)) {
      pending = undefined;
      return;
    }
    const typed = typedOn(event.text);
    if (typed) {
      const text = typedReply(typed);
      const round = { ...held, draft: typed.held.draft };
      pending = { round, sent: round, interactive: event.source === "interactive", text };
      return { action: "transform" as const, text };
    }
    // The host emits input before its model and auth checks, and a refused prompt leaves no user
    // message behind: hold what the submit was, and let message_start say that it went in.
    pending = {
      round: answering,
      sent: replied ?? own,
      interactive: event.source === "interactive",
      text: event.text,
    };
  });

  pi.on("message_start", (event, ctx) => {
    if (event.message.role !== "user") return;
    const content = event.message.content;
    const text = typeof content === "string" ? content : contentText(content, "\n");
    const direct = sending;
    sending = undefined;
    if (direct) {
      // Only a real user message marks a direct submission as sent; if pi refuses it, the round
      // stays open with its answers.
      if (text === direct.reply && held?.form === direct.round.form) {
        filled = undefined;
        hold(ctx, null, { ...direct.round, sent: true });
        return;
      }
    }
    const submitted = pending;
    pending = undefined;
    if (!submitted || submitted.text !== text) return;
    filled = undefined;
    const round = submitted.sent ? submitted.round : commitTyping(ctx, submitted.round);
    const answered = viewOf(round)?.answered ?? 0;
    if (!submitted.sent) {
      aside = round;
      if (submitted.interactive && hasWork(round)) ctx.ui.notify(asideNotice(answered), "info");
    }
    hold(ctx, null, submitted.sent ? { ...submitted.sent, sent: true } : round);
  });

  /** A new card for a round at the end of the transcript; its anchor. */
  function place(): string {
    const anchor = randomUUID();
    visibleCards.add(anchor);
    pi.appendEntry(CARD, anchor);
    return anchor;
  }

  const open = async (ctx: ExtensionContext) => {
    if (!hasEditor(ctx)) return;
    if (tui?.children.length === 0) draw(ctx);
    if (borrowed) return;
    // A round a send set aside comes back when none is held, so alt+a works as /answer does.
    adopt(ctx);
    if (!held || !viewOf(held)) {
      ctx.ui.notify("Nothing to answer: the last turn asked no questions.", "info");
      return;
    }
    // A round whose card is gone from the transcript (compacted away, or stored before every
    // round had one) gets a new card at the end.
    if (!held.anchor || !visibleCards.has(held.anchor)) {
      hold(ctx, { ...held, anchor: place() });
      locate(held.draft.step);
    }
    if (!isTranscript() || !guide) return;
    const kept = typing;
    if (!kept || kept.form !== formOf(held)) return void focusGuide();
    // A field typed into before a reload opens again with its text.
    hold(ctx, at(held, kept.step));
    focusGuide();
    editText(ctx, kept.kind);
  };

  function advance(ctx: ExtensionContext, round: Round, action: Action, id?: string) {
    const next = stepForm(round, action, id);
    if (next !== round) hold(ctx, { ...round, ...next });
  }

  function at(round: Round, step: number): Round {
    return round.draft.step === step ? round : { ...round, ...stepForm(round, { do: "go", step }) };
  }

  function focusGuide() {
    if (!tui || !guide || !held) return false;
    if (!locate(held.draft.step, "nearest")) return false;
    if (!guide.focused) {
      promptFocus = focusedOf(tui);
      tui.setFocus(guide);
    }
    return true;
  }

  /** Ends the field: `text` is saved, or with none the answer is left as it was. */
  function finish(ctx: ExtensionContext, text?: string) {
    const field = borrowed;
    if (!field) return;
    returnPrompt(ctx);
    typing = undefined;
    if (text !== undefined && held && formOf(held) === field.form) {
      if (field.kind === "ask") sendAsk(ctx, aboutAt(held, field.step, text));
      else advance(ctx, at(held, field.step), { do: field.kind, text });
    }
    if (field.hadKeys) focusGuide();
    locate(held?.draft.step ?? field.step, "nearest");
    tui?.requestRender();
  }

  /**
   * Enter saves the field the prompt writes and Escape cancels it, before pi reads either: its own
   * Enter would run a `/command` or a `!command`. Every other key is the prompt's.
   */
  function promptKey(ctx: ExtensionContext, data: string) {
    const field = borrowed;
    // A changed renderer has a TUI of its own, which `draw` finds.
    if (field && tui?.children.length === 0) draw(ctx);
    // A dialog or a picker over the prompt has its own Enter and Escape.
    if (!field || !tui || focusedOf(tui) !== field.prompt) return undefined;
    const prompt = (field.prompt ?? {}) as Prompt;
    const isListing = prompt.isShowingAutocomplete?.() ?? false;
    const text = ctx.ui.getEditorText();
    if (getKeybindings().matches(data, "tui.input.submit") && !isContinued(prompt)) {
      // Enter takes the row of a file list. A list of commands is no part of an answer.
      if (isListing && !text.startsWith("/")) return { data: "\t" };
      finish(ctx, text);
      return { consume: true };
    }
    if (matchesKey(data, "escape") && !isListing) {
      finish(ctx);
      return { consume: true };
    }
    // The card's row grows with what is typed: keep it in view.
    queueMicrotask(() => {
      if (borrowed === field && ctx.ui.getEditorText() !== text) locate(field.step, "nearest");
    });
    return undefined;
  }

  /** Lends the prompt to a card's field: the person types where they always do. */
  function editText(ctx: ExtensionContext, kind: Typing["kind"]) {
    // Another field a reload left unsaved keeps its text before this one opens.
    if (held && typing && (typing.kind !== kind || typing.step !== held.draft.step)) {
      const { step } = held.draft;
      hold(ctx, at(commitTyping(ctx, held), step));
    }
    const round = held;
    const v = viewOf(round);
    if (!round || !v || !guide || !tui) return;
    const saved =
      kind === "ask" ? "" : kind === "write" ? (v.item?.written ?? "") : (v.item?.note ?? v.note);
    const hadKeys = guide.focused;
    release();
    const draft = ctx.ui.getEditorText();
    borrowed = {
      form: formOf(round),
      kind,
      step: v.step,
      draft,
      initial: saved,
      prompt: focusedOf(tui),
      hadKeys,
    };
    ctx.ui.setEditorText(keptAt(round, kind, v.step) ?? saved);
    typing = undefined;
    locate(v.step, "nearest");
    tui.requestRender();
  }

  function submit(ctx: ExtensionContext, send: boolean) {
    const round = held;
    const reply = viewOf(round)?.reply;
    if (!round || !reply) return;
    if (!send) {
      // The reply above the person's own draft, in place of an earlier fill of the same round.
      ctx.ui.setEditorText(
        placeReply(ownDraft(ctx.ui.getEditorText(), filled?.reply ?? null), reply),
      );
      filled = { reply, round };
      release();
      return;
    }
    if (!ctx.isIdle()) {
      ctx.ui.notify("Wait for the current turn to finish before sending answers.", "info");
      return;
    }
    if (!ctx.model) {
      ctx.ui.notify("No model is selected: the answers are still here.", "info");
      return;
    }
    release();
    pending = undefined;
    sending = { round, reply };
    pi.sendUserMessage(reply);
  }

  function act(ctx: ExtensionContext, action: RoundAction) {
    if (borrowed) {
      const { kind, step } = borrowed;
      const entry =
        action.kind === "pick" && held
          ? viewOf(at(held, action.step))?.item?.entries[action.entry]?.kind
          : undefined;
      const isSameField =
        action.kind === kind || (kind === "write" && action.kind === "pick" && entry === "write");
      // The row the prompt is already writing.
      if (action.kind === "focus" || (isSameField && "step" in action && action.step === step))
        return;
      // Any other control keeps what was typed, if anything was.
      const text = ctx.ui.getEditorText();
      const isAsk = kind === "ask";
      finish(ctx, isAsk || text === borrowed.initial ? undefined : text);
      // A question not sent goes to the prompt, for the person to send.
      if (isAsk && held) holdAsk(ctx, aboutAt(held, step, text));
    }
    if (!held) return;
    if (action.kind !== "focus" && action.kind !== "release") takeTyped(ctx);
    // An answer given to the question replaces a write-in a reload left unsaved.
    if (
      typing?.kind === "write" &&
      (action.kind === "pick" || action.kind === "clear" || action.kind === "accept") &&
      typing.step === action.step
    )
      typing = undefined;
    const go = (step: number) => {
      if (held) hold(ctx, at(held, step));
    };
    const v = viewOf(held);
    if (!v) return;
    switch (action.kind) {
      case "focus":
        return void open(ctx);
      case "release":
        return release();
      case "fill":
        return submit(ctx, false);
      case "send":
        return submit(ctx, true);
      case "top":
        go(0);
        locate(0, "start");
        return;
      case "review":
        advance(ctx, held, { do: "flip" });
        break;
      case "move":
        // From the last step, k goes back to the last question; j has nowhere further to go.
        advance(ctx, held, { do: "move", by: action.delta });
        break;
      case "go":
        go(action.step);
        break;
      case "note":
      case "ask":
        go(action.step);
        editText(ctx, action.kind);
        return;
      case "acceptRest":
        advance(ctx, held, { do: "acceptRest" });
        break;
      case "clear":
      case "accept":
        advance(ctx, at(held, action.step), { do: action.kind });
        break;
      case "pick": {
        const target = at(held, action.step);
        const entry = viewOf(target)?.item?.entries[action.entry];
        if (!entry) return;
        if (entry.kind === "write") {
          hold(ctx, target);
          editText(ctx, "write");
          return;
        }
        // The chosen answer again is the way on; where the question takes several it is taken out.
        advance(ctx, target, { do: "choose", entry: action.entry });
        // A pick doesn't move away: its note and every other card remain clickable.
        if (held?.draft.step === action.step) return;
        break;
      }
    }
    if (held)
      locate(held.draft.step, !v.isReview && held.draft.step === v.count ? "end" : "nearest");
  }

  pi.registerShortcut(SHORTCUT, {
    description: "Take the keys for the questions or pick list the last turn ended on",
    handler: (ctx) => open(ctx),
  });

  pi.registerCommand("answer", {
    description: "Take the keys for the question round or numbered pick list",
    handler: async (_args, ctx) => open(ctx),
  });
}
