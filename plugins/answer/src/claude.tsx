import { atom, read, update } from "claude-code";
import type { EngineInterface, Register, SessionMessage } from "claude-code";

import {
  formId,
  offer,
  hasWork,
  isLeftBehind,
  parse,
  startLines,
  tailOf,
  step as stepForm,
  type Action,
  type Entry,
  type Held,
  type View,
} from "./lib/forms";
import { isReplyOf, ownDraft, placeReply } from "./lib/draft";
import { hasImage, isMentioning, mentions, withImages, withoutImages } from "./lib/files";
import { isHeld } from "./lib/held";
import { keyAction } from "./lib/keys";
import { asideNotice, replacedNotice, type Field } from "./lib/offer";
import {
  aboutWords,
  isAbout,
  isAsFilled,
  isEditOf,
  readTyped,
  type Typed,
  typedReply,
} from "./lib/typed";
import {
  closingRow,
  controlBar,
  roundRows,
  questionCard,
  nativeRound,
  preamble,
  roundPress,
  spacer,
  ROUND_FOCUS,
  viewOf,
  writingBar,
  type Els,
  type RoundActions,
  type Writing,
} from "./claude/transcript";
import { renderForm } from "./claude/form";
import type {
  AsideRound,
  Current,
  Editing,
  KeptRound,
  RoundEditor,
  TranscriptRound,
} from "./claude/types.d.ts";
import { statusBand } from "@agents/kit-band/gui.tsx";
import { chordKey } from "@agents/kit-core/chords.ts";
import { keyAddress, stack } from "@agents/kit-core/paint/claude.tsx";
import { column, type Gui } from "@agents/kit-core/paint/gui.tsx";
import { forSurface, guiOf, onlyOwnRows } from "@agents/kit-core/paint/host.tsx";
import { prose as proseGui } from "@agents/kit-prose/gui.tsx";
import { holds, surfaces } from "@agents/kit-core/surfaces.ts";

const singleLineEditor = (surface: RoundEditor["surface"]) =>
  surface !== "terminal" && holds(surface, "inputRows:1");

const PLUGIN = "answer";
const WRITE = "write";
const NOTE = "note";
const ASK = "ask";
/**
 * A field's address; a key row button is already called `note`. An Input keeps what was typed
 * until it is drawn with another value, so each opening gets an address of its own: one opened
 * after a cancel would otherwise come back holding the cancelled text.
 */
const hitOf = (field: Field) => `${field}-field-${opened}`;
/** The kit keys a field's Input from its hit; the terminal's Input is keyed alike. */
const keyOf = (field: typeof WRITE | typeof NOTE) => `${field}:${hitOf(field)}`;
let opened = 0;

// Bump the tag for incompatible changes: a reload keeps what the old code stored.
const CURRENT_SHAPE = "current-11";
const ASIDE_SHAPE = "aside-1";
const current = atom({ plugin: "answer", key: "current" } as const, null, {
  shape: CURRENT_SHAPE,
});
/** The round a send set aside, for `/answer` to bring back. */
const aside = atom({ plugin: "answer", key: "aside" } as const, null, {
  shape: ASIDE_SHAPE,
});
/**
 * Every round drawn in the transcript, by message. Not kept with the conversation: it grows with
 * each round, and the round to answer carries its own entry (`round`), which a restore puts back.
 */
const transcript = atom(
  { plugin: "answer", key: "transcript" } as const,
  {},
  { shape: "transcript-1" },
);

/**
 * The rounds sent, by message: the last `SENT_KEPT` of them, each only its answers, so that a
 * resumed conversation draws them as it did. Every send writes them all again.
 */
const sentRounds = atom({ plugin: "answer", key: "sent" } as const, {}, { shape: "sent-1" });
const SENT_KEPT = 40;

/** What the prompt holds while it is a card's field, or answers: the cards show it as it is typed. */
const live = atom({ plugin: "answer", key: "live" } as const, "", { shape: "live-1" });

/**
 * Writes the round so that it comes back with the conversation: on a resume or a fork, to what
 * stood at a rewind, past a compaction. Every write says so, as one without it would stop the
 * value coming back; `claude plugin validate` reads the atom at the call, so each has its own.
 */
const keepCurrent = async (
  $: EngineInterface,
  change: (value: Current | null) => Current | null,
) => {
  latest = await update($, current, change, { lasts: "transcript" });
  return latest;
};

/** Writes the round set aside so that it comes back with the conversation, as `keepCurrent`. */
const keepAside = ($: EngineInterface, change: (value: AsideRound | null) => AsideRound | null) =>
  update($, aside, change, { lasts: "transcript" });

/** Sets a round aside for `/answer`, in place of one set aside before. */
const setAside = ($: EngineInterface, c: Current) =>
  keepAside($, () => ({ ...c.held, transcript: c.transcript, round: c.round }));

/** Origins that are the person speaking; a task's notification or a peer's message isn't. */
const PERSON = new Set<string>(["composer", "bridge", "sdk", "slack-ping"]);

/**
 * What a field holds that Enter hasn't saved, null while untouched. A button that leaves
 * the item saves it first: a click must not lose what was typed.
 */
let typed: { field: Field; text: string } | null = null;
/** Whether Escape is the prompt's own key, as in its vim mode: it then never cancels a field. */
let isVim = false;
/** What the prompt's keys asked of a field, one at a time: a key's hook has no time to do it. */
let working: Promise<unknown> = Promise.resolve();
const queue = (work: () => unknown) => {
  working = working.then(work).catch(() => undefined);
};

/** The band's id for `$.ui.focus`, known once it has drawn. */
let band: string | undefined;
/** The band says a question waits below: Enter brings it into view before it does anything else. */
let isBelow = false;
/**
 * `current` as last written, undefined before that. A key at the prompt has 50 ms to be answered:
 * a hook that waits for the state on a busy machine is aborted, and the key goes on as text.
 */
let latest: Current | null | undefined;
/** The round whose keys the prompt hands on to its cards. */
const handedTo = () =>
  latest?.hasKeys === "prompt" && !latest.writer && !isGuideHidden ? latest.transcript : undefined;
/**
 * The last key, if it was handed on: answered past the 50 ms, it reaches the prompt as well, as an
 * edit or a send, which then is no typing.
 */
let handedLast: string | undefined;
/** What the prompt holds while it is a card's field, as last seen, for a key to take at once. */
let fieldText = "";
/**
 * The list of files the prompt may show for a name being typed in it: `"open"` highlights none by
 * itself, `"lit"` has one that Enter takes. None once a file is taken, or for other words.
 */
let fileList: "open" | "lit" | undefined;
/** The guide is off the screen, so the prompt keeps the keys it would hand on to the cards. */
let isGuideHidden = false;

/** When a note was last asked for; the press that picked its answer moves the ring just after. */
let askedAt = 0;
const CLICK_MS = 500;
const transcriptRows = new Map<string, string>();

const complain = ($: EngineInterface, error: unknown) =>
  $.ui.log(`answer: ${String(error)}`, { to: "debug" });

/** What is held over what was shown: the same item keeps its field and mode, the same form stays open. */
const over = (c: Current | null, held: Held): Current => {
  const view = viewOf(held.form, held.draft);
  const isSameForm = c?.view.id === view.id;
  const isSameItem = isSameForm && c?.view.step === view.step;
  return {
    held,
    view,
    editing: isSameItem ? (c?.editing ?? null) : null,
    isOpen: isSameForm ? (c?.isOpen ?? false) : false,
    filled: isSameForm ? (c?.filled ?? null) : null,
    filledRound: isSameForm ? c?.filledRound : undefined,
    isTaken: isSameForm ? c?.isTaken : undefined,
    transcript: isSameForm ? c?.transcript : undefined,
    round: isSameForm ? c?.round : undefined,
    writer: isSameItem ? c?.writer : undefined,
    hasKeys: isSameForm ? (c?.hasKeys ?? false) : false,
  };
};

/**
 * What is held, its view made by this code: a value an earlier version stored, which a reload or
 * a resume brings back, keeps the view that version drew, whose entries carry no letter.
 */
const fresh = (c: Current | null): Current | null =>
  c && { ...c, view: viewOf(c.held.form, c.held.draft) };

const edit = ($: EngineInterface, fn: (c: Current) => Current) =>
  keepCurrent($, (c) => (c ? fn(c) : c));

/** Moves the focus ring; the keyboard is the person's to give, so a band without it is left be. */
const focus = async ($: EngineInterface, key: string) =>
  band ? $.ui.focus({ requestId: band, key }).catch(() => undefined) : undefined;

/** Only a focus that moved into the band says it holds the keyboard; nothing reports it leaving. */
async function keysHeld($: EngineInterface) {
  await edit($, (c) => (c && c.hasKeys !== true ? { ...c, hasKeys: true } : c));
}

/**
 * The answers the prompt's text gives to the round, null for a message. The reply a fill put there
 * is not read while it stands as it was: the cards may have gone on from it.
 */
function typedOn(c: Current, text: string): Pick<Typed, "held" | "rest" | "isAsking"> | null {
  if (c.writer) return null;
  if (!isAsFilled(text, c.filled))
    return readTyped(c.held, text, !c.isTaken && isEditOf(text, c.filled));
  const rest = ownDraft(text, c.filled);
  return c.isTaken ? { held: c.held, rest, isAsking: false } : null;
}

/** The round as its cards show it: with the answers the prompt holds, `text` as `live` has it. */
function withTyped<C extends Current | null>(c: C, text: string): C {
  const answers = c && text ? typedOn(c, text) : null;
  return c && answers
    ? { ...c, held: answers.held, view: viewOf(answers.held.form, answers.held.draft) }
    : c;
}

/** The prompt changed: `live` holds its text while it is answers, and nothing while it is not. */
async function showTyped($: EngineInterface, c: Current, text: string) {
  const answers = typedOn(c, text);
  const now = answers && !answers.isAsking ? text : "";
  if ((await read($, live)) !== now) await update($, live, () => now);
}

/**
 * Moves the answers typed in the prompt onto the cards, for a press on a card: it changes the round,
 * and the prompt's answers would hide what it did. What followed them stays in the prompt.
 *
 * A fill hands the prompt the keyboard, and nothing gives it back to the cards. So a key on the
 * cards has `inPlace`: the answers stay in the prompt too, as `isTaken` says.
 */
async function takeTyped($: EngineInterface, inPlace = false) {
  const c = await read($, current);
  if (!c || c.writer) return;
  const { text } = await $.prompt.read();
  let answers = typedOn(c, text);
  if (!answers || answers.isAsking) return;
  if (!inPlace) {
    const { rest } = answers;
    const said = text.slice(0, text.length - rest.length);
    if (hasImage(said)) {
      answers = typedOn(c, [withoutImages(said), rest].filter(Boolean).join("\n\n"));
      if (!answers) return;
      $.ui.toast(
        "The pasted image was left out of the card: send your answers with Enter to keep one.",
      );
    }
    const { isFilled } = await $.prompt.fill({ text: answers.rest, mode: "replace" });
    if (!isFilled) return;
  }
  const filled = inPlace ? text.slice(0, text.length - answers.rest.length).trimEnd() : null;
  await edit($, (was) =>
    was.view.id === c.view.id && !was.writer
      ? { ...over(was, answers.held), filled, filledRound: undefined, isTaken: inPlace }
      : was,
  );
  if (!inPlace) await update($, live, () => "");
}

/** The prompt, a card's field, holds `text`: the card's row shows it. */
async function showField($: EngineInterface, text: string, cursor = text.length, isTyped = false) {
  fieldText = text;
  // For a path from the root, the home or here the prompt highlights the first by itself.
  fileList =
    isTyped && isMentioning(text, cursor)
      ? /(?:^|\s)@"?[/~.][^\s]*$/.test(text.slice(0, cursor))
        ? "lit"
        : "open"
      : undefined;
  await update($, live, () => text);
}

/** The prompt is a card's field: on a terminal a write-in or a note is typed there. */
const isPromptField = (c: Current | null) => c?.writer?.surface === "terminal";

/**
 * Lends the prompt to a card's field: what the person had in it is kept with the round, and the
 * prompt takes what the field holds. A click on a card leaves the keys with the prompt and a fill
 * hands them to it, so the person can type at once.
 */
async function writeInPrompt(
  $: EngineInterface,
  id: string,
  index: number,
  field: NonNullable<Editing>,
  from: number,
) {
  const draft = await $.prompt.read();
  if (hasImage(draft.text)) {
    $.ui.toast("Send or remove the pasted image in your prompt first: writing here would lose it.");
    return;
  }
  const settings = await $.config.list().catch(() => []);
  isVim = settings.some((row) => row.key === "editor" && row.value === "vim");
  let isOpened = false;
  const c = await keepCurrent($, (was) => {
    isOpened = was?.transcript === id && !was.writer;
    if (!was || !isOpened) return was;
    return {
      ...over(was, stepForm(was.held, { do: "go", step: index })),
      editing: field,
      writer: {
        from,
        surface: "terminal",
        draft: { text: draft.text, cursor: draft.cursor },
        hadKeys: Boolean(was.hasKeys),
      },
      hasKeys: false,
    };
  });
  if (!c || !isOpened) return;
  const saved = savedField(c);
  await showField($, saved);
  const { isFilled } = await $.prompt.fill({ text: saved, mode: "replace" });
  if (!isFilled) {
    await edit($, (was) => ({ ...was, writer: undefined, editing: null }));
    $.ui.toast("The prompt can't take an answer now.");
  }
}

const IMAGE_LOST = "The pasted image was left out: only Enter in the field keeps one.";

/** The files the images pasted in a field are saved to, while its Enter is still being sent. */
async function savedImages(
  $: EngineInterface,
  attachments: readonly { type: string; id?: string }[] = [],
): Promise<(string | undefined)[]> {
  const none = () => undefined;
  const variables = [
    await $.env.get("CLAUDE_CODE_TMPDIR").catch(none),
    await $.env.get("TMPDIR").catch(none),
    await $.env.get("TEMP").catch(none),
  ];
  const root = (variables.find(Boolean) ?? "/tmp").replace(/[\\/]+$/, "");
  const folder = `${root}/claude-answer-${(await $.session.id()).slice(0, 8)}`;
  const stamp = (await $.clock.now()).toString(36);
  const images = attachments.filter((item) => item.type === "image");
  return Promise.all(
    images.map(async ({ id }, i) => {
      try {
        if (!id) return undefined;
        let base64 = "";
        let type = "image/png";
        for (let offset: number | undefined = 0; offset !== undefined;) {
          const part = await $.prompt.media({ id, offset });
          if (part.base64 === undefined) return undefined;
          base64 += part.base64;
          type = part.mediaType;
          offset = part.next;
        }
        const path = `${folder}/${stamp}-${i + 1}.${type.replace(/^image\//, "").replace("jpeg", "jpg")}`;
        await $.fs.write(path, { base64 });
        return path;
      } catch (error) {
        complain($, error);
        return undefined;
      }
    }),
  );
}

/** A field's words with the images pasted in them as mentions of their files. */
async function withPasted(
  $: EngineInterface,
  text: string,
  attachments?: readonly { type: string; id?: string }[],
) {
  if (!hasImage(text) || !attachments?.length) return text;
  const paths = await savedImages($, attachments);
  if (paths.includes(undefined)) $.ui.toast("A pasted image could not be saved with the answer.");
  return withImages(text, paths);
}

/** Whether `text` mentions a file that is there: the engine attaches those for the person alone. */
async function namesFile($: EngineInterface, text: string) {
  for (const path of mentions(text)) {
    const home = path.startsWith("~/") ? await $.env.get("HOME").catch(() => undefined) : undefined;
    const full = home ? `${home}${path.slice(1)}` : path;
    if (await $.fs.exists(full).catch(() => false)) return true;
  }
  return false;
}

/**
 * Ends a field in the prompt: `text` is saved, or with none the answer is left as it was, and the
 * person's draft goes back first. A prompt that can't take it keeps the field open.
 */
async function finishInPrompt($: EngineInterface, id: string, text?: string, isShown = true) {
  const c = await read($, current);
  if (c?.transcript !== id || !isPromptField(c)) return;
  const { text: own, cursor } = c.writer?.draft ?? { text: "", cursor: 0 };
  const { isFilled } = await $.prompt.fill({ text: own, cursor, mode: "replace" });
  if (!isFilled) return;
  if (text !== undefined && hasImage(text)) $.ui.toast(IMAGE_LOST);
  await finishWriting($, id, text && withoutImages(text), isShown);
  await update($, live, () => "");
}

/** Enter in the prompt, or Save: what it holds is the answer, or the question to send. */
async function savePrompt($: EngineInterface, id: string, words?: string) {
  const c = await read($, current);
  const text = words ?? (await $.prompt.read()).text;
  if (c?.editing !== ASK) return finishInPrompt($, id, text);
  await finishInPrompt($, id);
  await sendAsk($, c, text);
}

/** Save, pressed: an image goes along only while the prompt is being sent, which a press cannot do. */
async function pressSave($: EngineInterface, id: string) {
  if (hasImage((await $.prompt.read()).text)) $.ui.toast("Press Enter to keep the pasted image.");
  else await savePrompt($, id);
}

/**
 * Ends the open field for something else, another control or a new round: what was typed is kept,
 * if anything was. A question not sent goes to the prompt, above the person's draft.
 */
async function closeField($: EngineInterface, id: string, isShown = true) {
  const c = await read($, current);
  if (c?.transcript !== id || !c.writer) return;
  let words = typed?.field === c.editing ? typed?.text : undefined;
  if (isPromptField(c)) {
    const { text } = await $.prompt.read();
    words = text === savedField(c) ? undefined : text;
  }
  const kept = c.editing === ASK ? undefined : words;
  if (isPromptField(c)) await finishInPrompt($, id, kept, isShown);
  else await finishWriting($, id, kept, isShown);
  if (c.editing === ASK && words?.trim()) await holdAsk($, c, words);
}

const aboutShown = (c: Current, text: string) => {
  const item = c.held.form.items[c.view.step];
  return item && text.trim() ? aboutWords(item, text) : undefined;
};

/** Puts a question about the shown item in the prompt, for the person to send themselves. */
async function holdAsk($: EngineInterface, c: Current, text: string) {
  const words = aboutShown(c, text);
  if (!words) return;
  const box = await $.prompt.read();
  await $.prompt.fill({ text: placeReply(box.text, words), mode: "replace" });
  // It is for the person to send: Enter must be the prompt's.
  await edit($, (was) => (was.hasKeys === "prompt" ? { ...was, hasKeys: false } : was));
}

const FILES_BY_ENTER = "Press Enter to send it: files go along only from the prompt.";

/** Sends a question about the shown item; the round stays open for its answers. */
async function sendAsk($: EngineInterface, c: Current, text: string) {
  const words = aboutShown(c, text);
  if (!words) return;
  if (await namesFile($, words)) {
    await holdAsk($, c, text);
    $.ui.toast(FILES_BY_ENTER);
    return;
  }
  const isSent = await $.prompt.submit({ text: words, consent: ASKED_BY_PRESS, asUser: true }).then(
    (result) => !("drop" in result),
    (error) => {
      complain($, error);
      return false;
    },
  );
  if (isSent) return;
  await holdAsk($, c, text);
  $.ui.toast("The question didn't send: it is in the prompt.");
}

/** The ring's place on what is shown: the answer or the recommendation, or the review's button. */
/** The Button of an answer: the kit keys a letter's Button from its `hit`. */
const answerKey = (entry: number) => `key:e${entry}`;

const home = (view: View) => (view.item ? answerKey(view.item.start) : "fill");

/** One step of the draft, and what it now shows; null with no form to step. */
async function step($: EngineInterface, action: Action): Promise<View | null> {
  typed = null;
  // Aimed at the form that was showing, so a round that arrived meanwhile is left as it is.
  const shown = (await read($, current))?.view.id;
  const now = await keepCurrent($, (was) =>
    was ? { ...over(was, stepForm(was.held, action, shown)), editing: null } : was,
  );
  return now?.view ?? null;
}

async function move($: EngineInterface, action: Action) {
  const view = await step($, action);
  if (!view) return;
  await focus($, home(view));
}

/** Saves a field's typing as Enter there would; false when it couldn't be saved. */
async function keepTyped($: EngineInterface): Promise<boolean> {
  const held = typed;
  if (!held || held.field === ASK) return true;
  return Boolean(await step($, { do: held.field, text: held.text }));
}

/** Leaves the shown item for another by a button, keeping what a field held. */
async function leave($: EngineInterface, to: (shown: number) => Action) {
  const c = await read($, current);
  if (c && (await keepTyped($))) await move($, to(c.view.step));
}

/** Opens a field and hands it the ring: a note under its answer, or the write-in. */
async function openField($: EngineInterface, editing: typeof WRITE | typeof NOTE) {
  typed = null;
  opened++;
  await edit($, (c) => ({ ...c, editing }));
  if (editing === NOTE) askedAt = await $.clock.now();
  // A click is what gives the band the keys, and it may not have them yet: ask again, briefly.
  for (let tries = 0; tries < 4; tries++) {
    const moved = await focus($, keyOf(editing));
    if (!moved?.deny) return;
    await $.clock.sleep(60);
  }
}

/** Enter in the note: kept, and an answered question goes on to the next one unanswered. */
async function keepNote($: EngineInterface, text: string) {
  const view = await step($, { do: "note", text });
  if (!view) return;
  if (view.item?.entries.some((entry) => entry.isChosen)) await move($, { do: "next" });
  else await focus($, home(view));
}

/**
 * A press on an answer. A new one is taken and opens its note; a press on the answer already
 * taken goes on to the next question, so a second click is the way on and no timer is needed.
 * Where the question takes several, a press adds the option or takes it out and the ring stays on
 * its row: Next is the way on. The write-in opens its field.
 */
async function choose($: EngineInterface, entry: Entry, index: number) {
  if (entry.kind === "write") return openField($, WRITE);
  const c = await read($, current);
  if (!c) return;
  // A note being typed is this question's, so it is kept whichever answer is picked.
  if (typed?.field === NOTE && !(await keepTyped($))) return;
  if (c.view.item?.isSeveral) {
    if (await step($, { do: "pick", entry: index })) await focus($, answerKey(index));
    return;
  }
  if (entry.isChosen) return move($, { do: "next" });
  // Observed, not documented: the note field takes the keys only from a ring below its place, so
  // the ring goes below first.
  await focus($, answerKey(index + 1));
  if (await step($, { do: "pick", entry: index })) await openField($, NOTE);
}

/** Takes the question's recommendation, whatever it names, and goes on. */
async function accept($: EngineInterface) {
  if (await step($, { do: "accept" })) await move($, { do: "next" });
}

/** Opens the graphical form and hands it the ring. */
async function openForm($: EngineInterface) {
  const c = await read($, current);
  if (!c) return;
  await edit($, (was) => ({ ...was, isOpen: true }));
  await focus($, home(c.view));
}

/** Folds the form back to its row, the answers kept. */
async function close($: EngineInterface) {
  typed = null;
  await edit($, (was) => ({ ...was, isOpen: false, editing: null }));
}

/**
 * A round as it comes back with the conversation (a resume, a fork, a rewind): the fields that
 * belonged to the process that wrote it go, as no field, focus or fill of it is there any more.
 * Null for what is no round. A round of an earlier version is one: a release may change the tag on
 * what it keeps, and the answers in it are still the person's.
 */
function restored(was: unknown): Current | null {
  const c = was as Partial<Current> | null;
  if (!isHeld(c?.held)) return null;
  const { held, filled, filledRound, transcript: id, round } = c;
  // What has no value is left out, not set to `undefined`: a restored value is plain data.
  return {
    held,
    // Drawn by this version, whichever one saved the round.
    view: viewOf(held.form, held.draft),
    editing: null,
    hasKeys: false,
    isOpen: false,
    filled: typeof filled === "string" && !c.isTaken ? filled : null,
    ...(isHeld(filledRound) ? { filledRound } : {}),
    ...(typeof id === "string" ? { transcript: id } : {}),
    ...(isKeptRound(round) ? { round } : {}),
  };
}

const isKeptRound = (round: unknown): round is KeptRound => {
  const { source, preamble: lead } = (round ?? {}) as Partial<KeptRound>;
  return typeof source === "string" && typeof lead === "string";
};

/**
 * Puts a restored round's entry back among the transcript's rounds, so its message draws its
 * cards again. Placed rows do not come back with a resume, so the message holds them all.
 */
async function reseat($: EngineInterface, id: string | undefined, round: KeptRound | undefined) {
  if (!id || !round) return;
  await update($, transcript, (rounds) => ({
    ...rounds,
    [id]: { ...rounds[id], ...round, anchors: [id] },
  }));
}

/**
 * `/answer`: on a terminal it brings the shown question's card into view; on a graphical surface
 * it opens the form, or folds it when it is already up. A round set aside comes back.
 */
async function toggle($: EngineInterface, settle = 60) {
  let c = await read($, current);
  if (c?.writer) return;
  if (!c) {
    const was = await read($, aside);
    if (was) {
      const { transcript: id, round, ...held } = was;
      await keepAside($, () => null);
      c = await keepCurrent($, () => ({ ...over(null, held), transcript: id, round }));
    }
  }
  if (!c) {
    $.ui.toast("Nothing to answer: the last turn asked no questions.");
    return;
  }
  const surfaces: readonly string[] = await $.session.surfaces().catch(() => []);
  if (!surfaces.includes("terminal")) await (c.isOpen ? close($) : openForm($));
  else if (!c.transcript) $.ui.toast("The round's message is not in the transcript to answer.");
  else {
    if (settle) await $.clock.sleep(settle);
    await revealRound($, c.transcript, c.view.step, "start").catch(() => undefined);
  }
}

/** Writes the reply into the prompt for the person to send: above their draft, in place of an earlier fill. */
async function fill($: EngineInterface, text: string): Promise<boolean> {
  const c = await read($, current);
  const box = await $.prompt.read();
  const draft = ownDraft(box.text, c?.filled ?? null);
  const { isFilled } = await $.prompt.fill({
    // A caret right after a file's name opens the list of files, which takes the Enter that sends.
    text: draft === "" && isMentioning(text, text.length) ? `${text} ` : placeReply(draft, text),
    mode: "replace",
  });
  if (isFilled) {
    typed = null;
    await update($, live, () => "");
    await edit($, (was) =>
      !c || was.view.id !== c.view.id || was.transcript !== c.transcript
        ? was
        : {
            ...was,
            isOpen: false,
            editing: null,
            filled: text,
            filledRound: c.transcript ? c.held : undefined,
            isTaken: undefined,
            // Filling hands the prompt the keys; the guide must not keep promising them.
            hasKeys: false,
          },
    );
  }
  return isFilled;
}

const ASKED_BY_PRESS = "Sent a question about one of the answer cards";
/** What the person did that sends the reply: the turn it starts is theirs (`isByPerson`). */
const SENT_BY_PRESS = "Pressed Send on the answer card";
const SENT_BY_KEY = "Pressed s on the answer card's review to send the answers";

/**
 * Sends the reply as the person's message, leaving what they had typed in the prompt. The
 * round is answered, so it is dropped as their own send would drop it; a submit the engine
 * refuses puts the round and the box back as they were. Called only from the person's press on
 * Send, or their `s` on the review, whose act `consent` names.
 */
async function send($: EngineInterface, text: string, consent = SENT_BY_PRESS): Promise<boolean> {
  const c = await read($, current);
  if (!c) return false;
  if (await namesFile($, text)) {
    if (await fill($, text)) $.ui.toast(FILES_BY_ENTER);
    return false;
  }
  const box = await $.prompt.read();
  const draft = ownDraft(box.text, c.filled);
  typed = null;
  await keepCurrent($, () => null);
  await $.prompt.fill({ text: "", mode: "replace" }).catch(() => undefined);
  // A refused submit resolves with `{ drop }`; a promise the engine rejects is one it could not
  // take at all. Either way the round the hook dropped is put back.
  const sent = await $.prompt
    .submit({ text, consent, ...(c.transcript ? { asUser: true } : {}) })
    .then(
      (result) => !("drop" in result),
      (error) => {
        complain($, error);
        return false;
      },
    );
  if (!sent) {
    // The hook dropped the round before the engine refused the submit: put back what it had.
    await keepCurrent($, () => c);
    await keepAside($, () => null);
    await $.prompt.fill({ text: box.text, mode: "replace" }).catch(() => undefined);
    $.ui.toast("The message didn't send: the answers are still here.");
    return false;
  }
  if (draft) await $.prompt.fill({ text: draft, mode: "replace" }).catch(() => undefined);
  return true;
}

/** The newest `last` rows, each with its `uuid`; none where the engine refuses the read. */
async function recentMessages(
  $: EngineInterface,
  last: number,
): Promise<(SessionMessage & { uuid?: string })[]> {
  const messages = await $.session.messages({ last });
  return "deny" in messages ? [] : messages;
}

/** What a round's message says around its cards. */
const partsOf = (text: string): Pick<TranscriptRound, "source" | "preamble" | "epilogue"> => ({
  source: text.trim(),
  preamble: text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .slice(0, startLines(text)[0])
    .join("\n")
    .trimEnd(),
  epilogue: tailOf(text),
});

/** Finds the message a turn's round is in and seats its cards; its id and entry. */
async function captureRound(
  $: EngineInterface,
  held: Held,
  answer: string,
  turnId: string,
): Promise<{ id: string; round: KeptRound } | undefined> {
  const message = (await recentMessages($, 24)).findLast(
    (row) => row.role === "assistant" && row.text.trim() === answer.trim(),
  );
  if (!message) return;
  const id = message.uuid ?? turnId;
  const starts = startLines(message.text);
  if (starts.length !== held.form.items.length) return;
  const placed: string[] = [];
  if ((await $.session.surfaces()).includes("terminal")) {
    for (let index = 0; index <= starts.length; index++) {
      const row = await $.ui.place({ id: `round-${id}-${index}` });
      if (!row.isPlaced) break;
      placed.push(row.requestId);
    }
  }
  const anchors = placed.length === starts.length + 1 ? placed : [id];
  const round: KeptRound = { ...partsOf(message.text), matchByText: !message.uuid };
  await update($, transcript, (rounds) => ({ ...rounds, [id]: { ...round, anchors } }));
  return { id, round };
}

async function findRound(
  $: EngineInterface,
  surface: RoundEditor["surface"],
  requestId: string,
  text: string,
) {
  const rounds = await read($, transcript);
  const direct = rounds[requestId];
  if (direct) return { id: requestId, round: direct };
  // Graphical clients and older terminals can identify the row only as they draw it.
  const key = `${surface}:${requestId}`;
  const source = text.trim();
  const known = transcriptRows.get(key);
  if (known && rounds[known]?.source === source) return { id: known, round: rounds[known] };
  const claimed = new Set(
    Array.from(transcriptRows).flatMap(([row, id]) => (row.startsWith(`${surface}:`) ? [id] : [])),
  );
  const match = Object.entries(rounds).findLast(
    ([id, round]) =>
      (surface !== "terminal" || round.matchByText) && !claimed.has(id) && round.source === source,
  );
  if (!match) return sentRound($, surface, requestId, text);
  const [id, round] = match;
  transcriptRows.set(key, id);
  return { id, round };
}

/**
 * A round sent before this process: its answers as they were kept, on the form its message still
 * reads as. One an update reads otherwise stays the message it is.
 */
async function sentRound(
  $: EngineInterface,
  surface: RoundEditor["surface"],
  requestId: string,
  text: string,
): Promise<{ id: string; round: TranscriptRound } | undefined> {
  const all = await read($, sentRounds);
  // A terminal names the row by the message; a graphical client's own ids do not come back.
  const own = all[requestId];
  if (!own && (surface === "terminal" || !Object.keys(all).length)) return;
  const form = parse(text);
  const asked = form && formId(form);
  const [id, kept] = own
    ? [requestId, own]
    : (Object.entries(all).findLast(([, was]) => was.form === asked) ?? []);
  if (!form || !id || !kept || kept.form !== asked) return;
  const frozen = { form, draft: kept.draft };
  if (!isHeld(frozen)) return;
  return { id, round: { ...partsOf(text), anchors: [id], frozen, sent: true } };
}

/** Keeps a sent round's answers with the conversation. */
const keepSent = ($: EngineInterface, id: string, { form, draft }: Held) =>
  update(
    $,
    sentRounds,
    ({ [id]: _was, ...others }) =>
      Object.fromEntries(
        [...Object.entries(others), [id, { form: formId(form), draft }] as const].slice(-SENT_KEPT),
      ),
    { lasts: "transcript" },
  );

async function freezeRound($: EngineInterface, c: Current, submitted?: Held) {
  const id = c.transcript;
  if (!id) return;
  await update($, transcript, (rounds) =>
    rounds[id]
      ? {
          ...rounds,
          [id]: {
            ...rounds[id],
            frozen: submitted ?? c.held,
            sent: submitted ? (true as const) : undefined,
          },
        }
      : rounds,
  );
  if (submitted) await keepSent($, id, submitted);
}

async function revealRound(
  $: EngineInterface,
  id: string,
  index: number,
  block: "start" | "nearest" | "end" = "nearest",
) {
  const round = (await read($, transcript))[id];
  const requestId = round?.anchors[index] ?? round?.anchors[0];
  if (requestId) await $.ui.scroll({ to: { requestId }, block });
}

/** The round's last row at the foot of the view: what a person scrolled up is sent back to. */
async function revealRoundFoot($: EngineInterface, id: string) {
  const requestId = (await read($, transcript))[id]?.anchors.at(-1);
  if (requestId) await $.ui.scroll({ to: { requestId }, block: "end" });
}

async function changeRound(
  $: EngineInterface,
  id: string,
  index: number | ((view: View) => number),
  action?: Action,
) {
  return keepCurrent($, (c) => {
    if (c?.transcript !== id || c.writer) return c;
    const here = over(
      c,
      stepForm(c.held, {
        do: "go",
        step: typeof index === "number" ? index : index(c.view),
      }),
    );
    return action ? over(here, stepForm(here.held, action)) : here;
  });
}

async function moveRound(
  $: EngineInterface,
  id: string,
  surface: RoundEditor["surface"],
  index: number | ((view: View) => number),
) {
  const c = await changeRound($, id, index);
  if (surface === "terminal" && c?.transcript === id && !c.writer)
    await revealRound($, id, c.view.step, c.view.isReview ? "start" : "nearest");
}

async function writeRound(
  $: EngineInterface,
  id: string,
  index: number,
  field: NonNullable<Editing>,
  surface: RoundEditor["surface"],
  from = index,
) {
  if (surface === "terminal") return writeInPrompt($, id, index, field, from);
  await keepCurrent($, (was) => {
    if (was?.transcript !== id || was.writer) return was;
    typed = null;
    opened++;
    return {
      ...over(was, stepForm(was.held, { do: "go", step: index })),
      editing: field,
      writer: { from, surface },
    };
  });
}

function savedField(c: Current) {
  if (c.editing === ASK) return "";
  return c.editing === NOTE ? (c.view.item?.note ?? c.view.note) : (c.view.item?.written ?? "");
}

/** Ends a field: `text` is saved, or with none the answer stays; its card comes into view (`isShown`). */
async function finishWriting($: EngineInterface, id: string, text?: string, isShown = true) {
  const surface = (await read($, current))?.writer?.surface;
  const c = await keepCurrent($, (was) => {
    if (was?.transcript !== id) return was;
    const field = was.editing;
    const from = was.writer?.from;
    if (!field || from === undefined) return was;
    const draft =
      text === undefined || field === ASK ? was.held : stepForm(was.held, { do: field, text });
    const held = stepForm(draft, { do: "go", step: from });
    typed = null;
    return {
      ...over(was, held),
      writer: undefined,
      editing: null,
      // The engine gives a band no keyboard it does not hold, so the prompt hands the keys on.
      hasKeys: was.writer?.hadKeys ? "prompt" : was.hasKeys,
    };
  });
  if (isShown && surface === "terminal" && c?.transcript === id && !c.writer) {
    if (c.view.isReview) await revealReview($, id, c);
    // The answer is saved whether or not its card can be brought into view.
    else await revealRound($, id, c.view.step).catch(() => undefined);
  }
}

async function replyToRound(
  $: EngineInterface,
  id: string,
  surface: RoundEditor["surface"],
  action: "fill" | "send",
  consent?: string,
) {
  const c = await read($, current);
  if (c?.transcript !== id || c.writer || !c.view.reply) return;
  if (action === "fill") await fill($, c.view.reply);
  else {
    await freezeRound($, c);
    const sent = await send($, c.view.reply, consent);
    if (sent) await freezeRound($, c, c.held);
    if (sent && surface === "terminal") {
      // The send can settle before the terminal has drawn a row for it.
      await $.clock.sleep(60);
      const messages = await recentMessages($, 8);
      const sentAt = messages.findLastIndex(
        (row) => row.role === "user" && row.text === c.view.reply,
      );
      if (sentAt < 0) return;
      const requestId = messages.slice(sentAt).findLast((row) => row.uuid)?.uuid;
      if (requestId) await $.ui.scroll({ to: { requestId }, block: "end" });
    }
  }
}

function roundActions(
  $: EngineInterface,
  id: string,
  surface: RoundEditor["surface"],
): RoundActions {
  const press = async (run: () => unknown) => {
    if (surface === "terminal") {
      await closeField($, id);
      await takeTyped($);
      // A press in the transcript gives the prompt the keys.
      await edit($, (was) =>
        was.transcript === id && was.hasKeys ? { ...was, hasKeys: false } : was,
      );
    } else {
      const c = await read($, current);
      if (c?.transcript !== id) return;
      // Keep the controls live. Leaving an editor via another form action keeps
      // what was typed; an untouched field doesn't answer the question.
      await closeField($, id);
      await takeTyped($);
    }
    return run();
  };
  const open = async (question: number, field: NonNullable<Editing>, from?: number) => {
    const c = await read($, current);
    // The row the prompt is already writing.
    if (isPromptField(c) && c?.view.step === question && c.editing === field) return;
    return press(() => writeRound($, id, question, field, surface, from ?? question));
  };
  return {
    go: (index) =>
      press(async () => {
        const c = await read($, current);
        if (c?.transcript !== id) return;
        if (index === c.view.count) return toggleReview($, id, surface);
        await moveRound($, id, surface, index);
        if (c.view.isReview && surface !== "terminal" && holds(surface, "transcriptKeyScroll"))
          await $.ui
            .scroll({ to: { key: `question-${index}-card` }, block: "start" })
            .catch(() => undefined);
      }),
    pick: (question, entry) => press(() => changeRound($, id, question, { do: "pick", entry })),
    edit: open,
    clear: (question) => press(() => changeRound($, id, question, { do: "clear" })),
    accept: (question) => press(() => changeRound($, id, question, { do: "accept" })),
    acceptRest: () => press(() => changeRound($, id, (view) => view.step, { do: "acceptRest" })),
    fill: () => press(() => replyToRound($, id, surface, "fill")),
    send: () => press(() => replyToRound($, id, surface, "send")),
    top: () => press(() => toTop($, id, surface)),
  };
}

/** The first question, scrolled to the top of the round. */
async function toTop($: EngineInterface, id: string, surface: RoundEditor["surface"]) {
  const c = await changeRound($, id, 0);
  // A surface that cannot scroll there still has the question.
  if (surface === "terminal" && c?.transcript === id && !c.writer)
    await revealRound($, id, 0, "start").catch(() => undefined);
}

async function revealReview($: EngineInterface, id: string, c: Current) {
  const round = (await read($, transcript))[id];
  const requestId = round?.anchors[c.view.count] ?? round?.anchors[0];
  if (!requestId) return;
  const closing = await $.ui
    .scroll({ to: { key: "round-closing" }, block: "nearest" })
    .catch(() => undefined);
  if (closing && !closing.deny) return;
  // Some surfaces cannot scroll a fallback AssistantMessage row.
  await $.ui.scroll({ to: { requestId }, block: "start" }).catch(() => undefined);
}

/** A step of the round from where it stands, a move or a flip, with the card it lands on in view. */
async function shiftRound(
  $: EngineInterface,
  id: string,
  action: Action,
  surface: RoundEditor["surface"] = "terminal",
) {
  const c = await keepCurrent($, (was) =>
    was?.transcript !== id || was.writer ? was : over(was, stepForm(was.held, action)),
  );
  if (c?.transcript !== id || c.writer || surface !== "terminal") return;
  if (c.view.isReview) {
    await revealReview($, id, c);
  } else await revealRound($, id, c.view.step);
}

/** The review, or from it back to the question it was opened from. */
const toggleReview = ($: EngineInterface, id: string, surface?: RoundEditor["surface"]) =>
  shiftRound($, id, { do: "flip" }, surface);

/**
 * A key the band took while the cards have its keys, as `keyAction` reads it. What fills the
 * prompt, sends or leaves the review for the top waits until the band is known to have the keys.
 */
async function roundKey($: EngineInterface, id: string, key: string) {
  const c = fresh(await read($, current));
  if (c?.transcript !== id || c.writer) return;
  const action = keyAction(key, withTyped(c, await read($, live)).view);
  const entry = action?.kind === "pick" ? c.view.item?.entries[action.entry] : undefined;
  switch (action?.kind) {
    case "pick":
    case "clear":
    case "accept":
    case "acceptRest":
      await takeTyped($, entry?.kind !== "write");
      break;
    // These hand the prompt the keyboard anyway.
    case "note":
    case "ask":
    case "fill":
    case "send":
      await takeTyped($);
  }
  switch (action?.kind) {
    case "review":
      return toggleReview($, id);
    case "move":
      // The review has nowhere further on to go, and stays where it is drawn.
      if (c.view.isReview && action.delta > 0) return;
      return shiftRound($, id, { do: "move", by: action.delta });
    case "note":
      return writeRound($, id, action.step, NOTE, "terminal");
    case "ask":
      return writeRound($, id, action.step, ASK, "terminal");
    case "pick": {
      if (entry?.kind === "write") return writeRound($, id, action.step, WRITE, "terminal");
      // The chosen answer's key again leaves it chosen; pi's goes on (`choose`).
      return changeRound($, id, action.step, { do: "pick", entry: action.entry });
    }
    case "clear":
    case "accept":
      return changeRound($, id, action.step, { do: action.kind });
    case "fill":
    case "send":
    case "acceptRest":
    case "top":
      if (!c.hasKeys) return;
      if (action.kind === "acceptRest")
        return changeRound($, id, c.view.step, { do: "acceptRest" });
      if (action.kind === "top") return toTop($, id, "terminal");
      return replyToRound($, id, "terminal", action.kind, SENT_BY_KEY);
  }
}

/**
 * The key of the cards that `e` is while the prompt hands them on, as `keyAction` names it; none
 * for a key that stays the prompt's, which takes the keyboard back as it is typed.
 */
function cardKey(e: { key: string; ctrl?: true; shift?: true; meta?: true }): string | undefined {
  if (e.ctrl || e.meta) return undefined;
  if (e.key === "return") return e.shift ? undefined : "enter";
  if (e.key === "escape") return "escape";
  return /^[a-z1-9?]$/i.test(e.key) ? e.key.toLowerCase() : undefined;
}

/** A key the prompt hands on to the cards: Escape gives the prompt its keys back. */
async function handedKey($: EngineInterface, id: string, key: string) {
  const c = await read($, current);
  if (c?.transcript !== id || c.hasKeys !== "prompt" || c.writer) return;
  if (key === "escape") return edit($, (was) => ({ ...was, hasKeys: false }));
  if (key === "enter" && isBelow) return moveRound($, id, "terminal", (view) => view.step);
  return roundKey($, id, key);
}

/** `text` with line `line` replaced: a one-line field's part of a longer text. */
function withLine(text: string, line: number, part: string) {
  const lines = text.split("\n");
  while (lines.length <= line) lines.push("");
  lines[line] = part;
  return lines.join("\n");
}

/**
 * The field a graphical surface has open in the transcript: the field's options (what is typed is
 * kept as it goes), and Save, Add line where the host's field is one line, and Cancel.
 */
function writingOf($: EngineInterface, c: Current): Writing | null {
  const { view, editing, transcript: id, writer } = c;
  if (!id || !writer || !editing || writer.surface === "terminal") return null;
  const note = editing === NOTE;
  const ask = editing === ASK;
  const save = async (text: string) => {
    if (!ask) return finishWriting($, id, text);
    await finishWriting($, id);
    await sendAsk($, c, text);
  };
  const saved = savedField(c);
  const value = () => (typed?.field === editing ? typed.text : saved);
  const isSingleLine = singleLineEditor(writer.surface);
  /** What the field now holds, once `line` of it changed: the text whole. */
  const joined = (text: string, line?: number) =>
    line === undefined ? text : withLine(value(), line, text);
  const lines = isSingleLine ? (writer.lines ?? saved.split("\n").length) : undefined;
  const addLine = () =>
    edit($, (was) =>
      was.transcript === id &&
      was.view.step === view.step &&
      was.editing === editing &&
      was.writer?.surface === writer.surface
        ? {
            ...was,
            writer: { ...was.writer, lines: (was.writer.lines ?? saved.split("\n").length) + 1 },
          }
        : was,
    );
  return {
    question: view.step,
    field: editing,
    value: value(),
    hit: hitOf(editing),
    onInput: (text, line) => {
      typed = { field: editing, text: joined(text, line) };
    },
    onSubmit: (text, line) => save(joined(text, line)),
    props: {
      invitation: ask
        ? "What do you want to know?"
        : note
          ? isSingleLine
            ? "Type a note"
            : "Add a condition or follow-up"
          : "Type an answer",
      autoFocus: !isSingleLine,
      lines,
      rows: isSingleLine ? undefined : 3,
    },
    buttons: [
      { hotkey: "", label: ask ? "Send" : "Save", hit: "keep", isLit: true },
      ...(isSingleLine ? [{ hotkey: "", label: "Add line", hit: "add-line" }] : []),
      { hotkey: "", label: "Cancel", hit: "cancel" },
    ],
    act: {
      keep: () => save(value()),
      "add-line": addLine,
      cancel: () => finishWriting($, id),
    },
  };
}

function roundBody(
  els: Els,
  columns: number,
  held: Held,
  current: Current | null,
  index: number,
  actions?: RoundActions,
  sent = false,
  epilogue = "",
  typing = "",
) {
  if (index !== held.form.items.length)
    return questionCard(els, columns, held, index, current, actions, typing);
  const closing = closingRow(
    els,
    columns,
    viewOf(held.form, held.draft),
    current,
    actions,
    sent,
    typing,
  );
  // What the message said after its questions comes before the row that closes them.
  return epilogue ? stack(els, preamble(els, columns, epilogue), spacer(els), closing) : closing;
}

/** The band's or pane's room in cells, as the event measured it. */
const columnsOf = (e: { viewport?: { columns: number }; props?: object }) =>
  Math.max(
    1,
    Math.floor(
      (e.props as { bodyColumns?: number } | undefined)?.bodyColumns ?? e.viewport?.columns ?? 80,
    ),
  );

/** What each control of the graphical form does, by its `hit`. */
async function pressForm($: EngineInterface, hit: string) {
  await takeTyped($);
  const c = await read($, current);
  if (!c) return;
  const { view } = c;
  const go = (to: (shown: number) => Action) => leave($, to);
  const index = (prefix: string) => Number(hit.slice(prefix.length));
  if (/^q\d+$/.test(hit)) return go(() => ({ do: "go", step: index("q") }));
  if (/^item\d+$/.test(hit)) return go(() => ({ do: "go", step: index("item") }));
  const entry = /^e\d+$/.test(hit) ? view.item?.entries[index("e")] : undefined;
  if (entry) return choose($, entry, index("e"));
  switch (hit) {
    case "answer":
      return openForm($);
    case "quit":
      return close($);
    case "review":
      return go(() => ({ do: "review" }));
    case "next":
      return go((shown) => ({ do: "go", step: shown + 1 }));
    case "accept":
      return accept($);
    case "skip":
      return move($, { do: "skip" });
    case "note":
      return openField($, NOTE);
    case "rest":
      return void (await step($, { do: "acceptRest" }));
    case "fill":
    case "send": {
      const held = typed;
      const kept = held ? await step($, { do: "note", text: held.text }) : view;
      if (!kept?.reply) return kept ? $.ui.toast("Nothing answered yet.") : undefined;
      return hit === "fill" ? fill($, kept.reply) : send($, kept.reply);
    }
  }
}

/**
 * A graphical surface's form: the way out, the steps as tabs, then the question with its answers
 * and note, or the review. A field is always drawn where it belongs, so a click lands in it: a
 * press that reveals one would leave the focus on the press.
 */
function form($: EngineInterface, c: Current, base: Gui): JSX.Element {
  return renderForm(c, base, {
    writeHit: hitOf(WRITE),
    noteHit: hitOf(NOTE),
    onInput: (field, text) => {
      typed = { field, text };
    },
    onSubmitWrite: (text) => move($, { do: "write", text }),
    onSubmitNote: (text) => keepNote($, text),
  });
}

export const register: Register = (on) => {
  on("session.start", async ($, e, next) => {
    await $.command
      .register({
        name: "answer",
        description: "Answer the questions or pick list the last turn ended on, from a form",
        immediate: true,
      })
      .catch((error) => complain($, `/answer not registered: ${String(error)}`));
    return next(e);
  });

  // A round kept with the conversation comes back as the engine's write, ahead of the session's
  // start, on a resume, a fork or a rewind: it comes back folded and unfocused, its cards reseated.
  on("state.set", { plugin: "answer", key: "current" }, async ($, e, next) => {
    const was = next.origin.plugin === "engine" ? restored(e.value?.value) : null;
    if (next.origin.plugin === "engine") latest = was;
    if (!was) return next(e);
    const set = await next({ ...e, value: { ...e.value, shape: CURRENT_SHAPE, value: was } });
    await reseat($, was.transcript, was.round).catch((error) => complain($, error));
    return set;
  });

  on("state.set", { plugin: "answer", key: "aside" }, async ($, e, next) => {
    const was = next.origin.plugin === "engine" && isHeld(e.value?.value) ? e.value.value : null;
    if (!was) return next(e);
    const set = await next({ ...e, value: { ...e.value, shape: ASIDE_SHAPE, value: was } });
    if (isKeptRound(was.round))
      await reseat($, was.transcript, was.round).catch((error) => complain($, error));
    return set;
  });

  // Only a new round replaces the form; the person's send is what drops it. A turn a
  // background task woke ends on that task's news while the round still waits.
  on("turn.complete", async ($, e, next) => {
    if (e.agentId !== undefined || e.reason !== "answer") return next(e);
    const incoming = offer(null, e.answer);
    let previous = await read($, current);
    if (previous?.writer) {
      // Only another round ends a field: what was typed is kept with the round it was typed into.
      const id = previous.transcript;
      if (!incoming || !id || formId(incoming.form) === previous.view.id) return next(e);
      await closeField($, id, false);
      previous = await read($, current);
      // The prompt could not take the person's draft back.
      if (previous?.writer) return next(e);
    } else if (incoming && previous && formId(incoming.form) !== previous.view.id) {
      // Answers typed for the round before are its own, and must not be read onto the new one.
      await takeTyped($);
      previous = await read($, current);
    }
    const seated = incoming
      ? await captureRound($, incoming, e.answer, e.turnId).catch((error) => complain($, error))
      : undefined;
    if (incoming && previous) {
      if (previous.transcript !== seated?.id) await freezeRound($, previous);
      // The questions it asks again keep their answers; the others' go with their round.
      const now = offer(previous.held, e.answer);
      if (now && now !== previous.held && isLeftBehind(previous.held, now)) {
        await setAside($, previous);
        $.ui.toast(replacedNotice(previous.view.answered));
      }
    }
    await keepCurrent($, (c) => {
      const held = offer(c?.held ?? null, e.answer);
      if (!held) return null;
      const now = over(c, held);
      return seated ? { ...now, transcript: seated.id, round: seated.round } : now;
    }).catch((error) => complain($, error));
    return next(e);
  });

  // The person's own message: the round's own reply answers it, a blank one changes nothing,
  // and any other sets the round aside for `/answer`, answered or not. `send`
  // puts the round back if the engine refuses its submit.
  on("prompt.submit", async ($, e, next) => {
    if (e.origin.kind === "composer" && handedLast === "return") {
      handedLast = undefined;
      return { drop: "that Enter was for the question cards" };
    }
    let c = PERSON.has(e.origin.kind) ? await read($, current) : null;
    if (!c) return next(e);
    if (isPromptField(c) && c.transcript) {
      const id = c.transcript;
      // An Enter read with the text before it raises no `ui.key`, so it arrives here as a send.
      // The engine puts a dropped prompt's text back: the draft goes in after that.
      if (e.origin.kind === "composer") {
        const { text } = e;
        const words = c.editing === ASK && !e.command ? aboutShown(c, text) : undefined;
        if (words) {
          // The person's own message, which the round waits through. Its Enter empties the prompt.
          const asked = c;
          const sent = await next({ ...e, text: words });
          $.clock.after(50, () =>
            queue(async () => {
              await finishInPrompt($, id);
              if ("drop" in sent) await holdAsk($, asked, text);
            }),
          );
          return sent;
        }
        const draft = c.writer?.draft;
        const answer = await withPasted($, text, e.attachments);
        $.clock.after(50, () =>
          queue(async () => {
            await savePrompt($, id, answer);
            // Its key saved it already, and the draft went in before the dropped text came back.
            if (draft && (await $.prompt.read()).text === text)
              await $.prompt.fill({ ...draft, mode: "replace" });
          }),
        );
        return { drop: "it is saved on the question card instead" };
      }
      await closeField($, id);
      c = await read($, current);
      if (!c) return next(e);
    }
    // A one-line inline editor does not take focus automatically; the composer stays live.
    if (
      c.transcript &&
      c.writer &&
      singleLineEditor(c.writer.surface) &&
      e.origin.kind === "composer"
    )
      return { drop: "Save or cancel the edit on the question card first" };
    const text = e.text;
    if (!text.trim()) return next(e);
    await update($, live, () => "");
    const own = [c.view.reply, c.filled ?? ""].some((reply) => isReplyOf(text, reply));
    // A question about the round is no answer to it.
    if (!own && isAbout(c.held, text)) return next(e);
    const was = c;
    const answers = e.command ? null : typedOn(c, text);
    if (answers) {
      await keepCurrent($, () => null);
      const sent = await next({ ...e, text: typedReply(answers) });
      if ("drop" in sent) await keepCurrent($, () => was);
      else await freezeRound($, was, answers.held);
      return sent;
    }
    if (c.transcript) await freezeRound($, c);
    if (own) {
      await keepCurrent($, () => null);
    } else {
      await setAside($, c);
      if (hasWork(c.held)) $.ui.toast(asideNotice(c.view.answered));
      await keepCurrent($, () => null);
    }
    const sent = await next(e);
    if (own && !("drop" in sent)) {
      const fromFill = c.filled && isReplyOf(text, c.filled);
      await freezeRound($, c, (fromFill ? c.filledRound : undefined) ?? c.held);
    }
    return sent;
  }).catch((_$, e, next) => (next.called ? undefined : next(e)));

  on("command.run", { command: "answer" }, async ($) => {
    await toggle($);
    return {};
  });

  // `ctrl+x q` does what `/answer` does; `toggle` toasts when there is no round. No `component`
  // filter: a filter keeps the chord from arriving at the prompt. The `key` matcher keeps every
  // other key from waiting on this hook.
  on("ui.key", { key: chordKey("answer") }, async ($) => {
    // No settling wait: a `ui.key` hook unanswered in 50 ms lets the key go on.
    await toggle($, 0);
    return {};
  }).catch((_$, e, next) => next(e));

  on("ui.render", { component: "AssistantMessage" }, async ($, e, next) => {
    const surface = e.surface;
    if (
      surface !== "terminal" &&
      (!Object.hasOwn(surfaces, surface) ||
        surfaces[surface].drawing !== "gui" ||
        !holds(surface, "input"))
    )
      return next(e);
    if (e.props.isSummary) return next(e);
    const match = await findRound($, surface, e.requestId, e.props.text);
    if (!match) return next(e);
    const { id, round } = match;
    const c = await read($, current);
    const active = c?.transcript === id ? withTyped(c, await read($, live)) : null;
    const held = active?.held ?? round.frozen;
    if (!held) return next(e);
    const els = $.ui.resolve(e);
    const actions = active ? roundActions($, id, surface) : undefined;
    const typing = isPromptField(active) ? await read($, live) : "";
    return forSurface(e, {
      tui: () => {
        const columns = columnsOf(e);
        const split = round.anchors.length > 1;
        const cards = split ? [] : held.form.items.map((_, i) => i).concat(held.form.items.length);
        return stack(
          els,
          round.preamble ? preamble(els, columns, round.preamble) : null,
          ...cards.flatMap((index) => [
            round.preamble || index ? spacer(els) : null,
            roundBody(
              els,
              columns,
              held,
              active,
              index,
              actions,
              !active && round.sent,
              round.epilogue,
              typing,
            ),
          ]),
        );
      },
      gui: () => {
        const writing = active?.writer?.surface === surface ? writingOf($, active) : null;
        const g = guiOf(els, e, actions && roundPress(actions, writing, held.form.items.length));
        return column(
          g,
          { gap: "sm", isMeasured: true },
          round.preamble ? proseGui(g, { text: round.preamble }) : null,
          nativeRound(g, held, active, actions, writing, !active && round.sent, round.epilogue),
        );
      },
    });
  });

  on("ui.render", { component: "Placed" }, async ($, e, next) => {
    if (e.surface !== "terminal" || e.props.plugin !== PLUGIN) return next(e);
    const match = Object.entries(await read($, transcript)).find(([, round]) =>
      round.anchors.includes(e.requestId),
    );
    if (!match) return next(e);
    const [id, round] = match;
    const index = round.anchors.indexOf(e.requestId);
    const c = await read($, current);
    const active = c?.transcript === id ? withTyped(c, await read($, live)) : null;
    const held = active?.held ?? round.frozen;
    if (!held) return next(e);
    const actions = active ? roundActions($, id, "terminal") : undefined;
    return (
      roundBody(
        $.ui.resolve(e),
        columnsOf(e),
        held,
        active,
        index,
        actions,
        !active && round.sent,
        round.epilogue,
        isPromptField(active) ? await read($, live) : "",
      ) ?? next(e)
    );
  });

  // Drawn in the band, not a pane: the surface docks every pane beside the transcript once
  // the terminal is wide, and a round of questions reads better over the prompt. This is the
  // plugin's own row of the band; `AbovePromptList` gives it the band to itself while open.
  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    if (e.surface === "terminal") isGuideHidden = e.props.hasSurvey || e.props.isCollapsed;
    if (e.props.hasSurvey) return next(e);
    const typing = await read($, live);
    const c = withTyped(fresh(await read($, current)), typing);
    if (!c) return next(e);
    band = e.requestId;
    const els = $.ui.resolve(e);
    if (e.surface === "terminal") {
      if (!c.transcript) return next(e);
      const columns = columnsOf(e);
      const id = c.transcript;
      isBelow =
        e.props.view?.isScrolledBack === true &&
        e.viewport?.rows !== undefined &&
        roundRows(c.held.form.items, columns) <= e.viewport.rows - 7;
      if (isPromptField(c) && c.editing)
        return writingBar(els, columns, {
          field: c.editing,
          item: c.view.item,
          hasEscape: !isVim,
          save: () => pressSave($, id),
          cancel: () => finishInPrompt($, id),
        });
      return controlBar(
        els,
        c,
        columns,
        () =>
          c.view.isReview && c.hasKeys
            ? roundKey($, id, "enter")
            : moveRound($, id, "terminal", (view) => view.step),
        (key) => roundKey($, id, key),
        isBelow ? () => revealRoundFoot($, id) : undefined,
        typing !== "",
      );
    }
    if (c.transcript && !c.isOpen) return next(e);
    const g = guiOf(els, e, (hit) => pressForm($, hit));
    if (c.isOpen) return form($, c, g);
    const { view } = c;
    // The form's one row: what there is to answer, and the button that opens it.
    return statusBand(g, {
      text: view.title,
      hint: view.kind === "picks" ? "pick" : "answer",
      hit: "answer",
      words: view.answered
        ? `${view.title}, ${view.answered} of ${view.count} answered`
        : view.title,
      mark: "state:question",
    });
  });

  // The open form has the band to itself: the other plugins' rows wait until it folds.
  on("ui.render", { component: "AbovePromptList", plugin: "*" }, async ($, e, next) => {
    const c = await read($, current);
    if (e.props.hasSurvey || !(c?.isOpen || isPromptField(c))) return next(e);
    return next(onlyOwnRows(e, PLUGIN));
  });

  // The person's own moves of the ring over the form.
  on("ui.focus", async ($, e, next) => {
    const inBand = e.component === "AbovePrompt" && e.requestId === band;
    /** Only a move the chain allowed says the band has the keys. */
    const mark = async (moved: { deny?: string }) => {
      if (inBand && !moved.deny) await keysHeld($);
      return moved;
    };
    const c =
      e.component === "AbovePrompt" && e.origin.kind === "person" ? await read($, current) : null;
    if (c?.transcript && !c.writer && e.element?.startsWith(keyAddress("")))
      return mark(await next({ ...e, element: ROUND_FOCUS }));
    if (!c?.isOpen || !c.view.item || !e.element) return mark(await next(e));
    // The press that picked an answer puts the ring on it just after its note took the ring.
    if (
      c.editing === NOTE &&
      /^key:e\d+$/.test(e.element) &&
      (await $.clock.now()) - askedAt < CLICK_MS
    )
      return mark(await next({ ...e, element: keyOf(NOTE) }));
    const moved = await next(e);
    if (moved.deny) return moved;
    // A write-in field left untouched is a row again; only a press opens it.
    if (c.editing === WRITE && e.element !== keyOf(WRITE) && typed === null)
      await edit($, (was) => ({ ...was, editing: null }));
    return mark(moved);
  }).catch((_$, e, next) => (next.called ? undefined : next(e)));

  // A change the person makes in the prompt puts the keys there; the guide must stop claiming them.
  on("prompt.change", async ($, e, next) => {
    if (e.origin.kind !== "plugin") {
      await edit($, (c) => (c?.hasKeys ? { ...c, hasKeys: false } : c));
      const c = await read($, current);
      if (isPromptField(c)) await showField($, e.text, e.cursor);
      else if (c) await showTyped($, c, e.text);
    }
    return next(e);
  });

  // While the prompt is a card's field, the card's row shows what is typed; while it holds answers
  // to the round, its cards show them.
  on("prompt.edit", async ($, e, next) => {
    const isLate = handedLast !== undefined && e.inputText === handedLast;
    handedLast = undefined;
    if (isLate) return { text: e.text, cursor: e.cursor };
    const c = await read($, current);
    if (!c) return next(e);
    if (!isPromptField(c)) {
      // A held key read several times at once is an edit, not keys: still moves.
      const to = handedTo();
      if (to && /^(?:jj+|kk+)$/.test(e.inputText)) {
        for (const key of e.inputText) queue(() => handedKey($, to, key));
        return { text: e.text, cursor: e.cursor };
      }
      const edited = await next(e);
      // What is typed there says the prompt has the keys.
      if (c.hasKeys) await edit($, (was) => ({ ...was, hasKeys: false }));
      await showTyped($, c, edited.text);
      return edited;
    }
    // A `!` typed into an empty prompt would turn on its shell mode and leave the text. One the
    // mod fills in stays a character.
    if (e.text === "" && e.inputText.startsWith("!")) {
      const { inputText } = e;
      $.clock.after(0, () =>
        queue(async () => {
          const { text } = await $.prompt.read();
          await $.prompt.fill({ text: `${inputText}${text}`, mode: "replace" });
          await showField($, `${inputText}${text}`);
        }),
      );
      return { text: "", cursor: 0 };
    }
    const edited = await next(e);
    await showField($, edited.text, edited.cursor, true);
    return edited;
  }).catch((_$, e, next) => (next.called ? undefined : next(e)));

  // Enter on a question. The closing row's is its button's own press: only the key says that a
  // press on a question's position is no click, which brings the card into view.
  on("ui.key", { component: "AbovePrompt", key: "return" }, async ($, e, next) => {
    if (e.plugin !== PLUGIN || e.ctrl || e.meta || e.shift || isBelow) return next(e);
    const c = await read($, current);
    const id = c?.transcript;
    if (!id || !c.hasKeys || c.writer || c.view.isReview) return next(e);
    queue(() => roundKey($, id, "enter"));
    return {};
  }).catch((_$, e, next) => next(e));

  // While the prompt is a field, Enter saves it and Escape cancels it; every other key is the
  // prompt's, so its editing, history and pickers work as ever. After it, the cards' keys go on to
  // the cards if they opened it.
  on("ui.key", { component: "Prompt" }, async ($, e, next) => {
    const to = handedTo();
    const key = to && cardKey(e);
    handedLast = key ? e.key : undefined;
    if (to && key) {
      queue(() => handedKey($, to, key));
      return {};
    }
    // The arrows highlight a file of the list.
    if (fileList && (e.key === "up" || e.key === "down")) fileList = "lit";
    if (e.action !== "chat:submit" && e.action !== "chat:cancel") return next(e);
    const atKey = fieldText;
    const c = latest === undefined ? await read($, current) : latest;
    const id = c?.transcript;
    if (!id || !isPromptField(c)) return next(e);
    if (e.action === "chat:cancel") {
      if (isVim || e.key !== "escape") return next(e);
      queue(() => finishInPrompt($, id));
      return {};
    }
    // The prompt reads a backslash before Enter as a new line.
    if (atKey.includes("\\")) {
      const { text, cursor } = await $.prompt.read();
      if (text[cursor - 1] === "\\") return next(e);
    }
    // Not in what would run as a command, were the key to go on as a send.
    if (!/^\s*[/!]/.test(atKey)) {
      // The list of files highlights nothing by itself, and Enter would leave a name half typed:
      // the first one highlights a file, the next takes it. With no list the key is a send.
      if (fileList === "open") {
        fileList = "lit";
        return next({ ...e, action: "autocomplete:next" });
      }
      // A pasted image can be read only while the prompt is sent: `prompt.submit` saves it.
      if (hasImage(atKey) || fileList === "lit") return next(e);
    }
    // A question is the person's message, which the prompt sends; one that reads as a command isn't.
    if (c.editing === ASK && atKey.trim() && !atKey.startsWith("/")) return next(e);
    // Answered too late the key is a send as well, which has emptied the prompt.
    queue(async () => savePrompt($, id, (await $.prompt.read()).text || atKey));
    return {};
  }).catch((_$, e, next) => next(e));
};
