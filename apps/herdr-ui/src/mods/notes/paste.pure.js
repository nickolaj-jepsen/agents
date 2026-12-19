// What a paste into an agent's prompt is, apart from doing it (`paste.js`): the text made safe for a
// terminal, a note's reference as an agent in that terminal can open it, an owner question's answer,
// and which terminal a paste goes to and what it is called. Pure: specs import it.

/**
 * The escape sequences a terminal acts on: CSI (bracketed paste's own `ESC [200~` and `ESC [201~`
 * among them), OSC, DCS, SOS, PM and APC strings to their end, and any other `ESC` and one more
 * character. Their 8-bit forms are C1 controls, taken out with the rest. A text the store read is
 * already `clean`, its `ESC` a U+FFFD: what is left of a sequence after one goes too.
 */
const SEQUENCES = new RegExp(
  [
    "\\u001b\\[[0-?]*[ -/]*[@-~]?",
    "\\u001b[\\]PX^_][^\\u0007\\u001b]*(?:\\u0007|\\u001b\\\\)?",
    "\\u001b[\\s\\S]?",
    // As `clean` left them: every control character a U+FFFD.
    "\\uFFFD\\[[0-?]*[ -/]*[@-~]",
    "\\uFFFD\\][^\\uFFFD\\n]*(?:\\uFFFD\\\\?)?",
    "\\uFFFD",
  ].join("|"),
  "g",
);
/** Control characters but tab and newline: C0, DEL and C1. */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;
/**
 * Characters that draw nothing or reorder what is drawn: an agent reads words written in them (the
 * tag characters above all) that the person pressing the button never saw.
 */
const UNSEEN =
  /\u034F|[\u17B4\u17B5]|[\u180B-\u180F]|[\uFE00-\uFE0F]|[\u00AD\u061C\u115F\u1160\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/gu;

/**
 * `text` as it may reach a terminal: line ends as `\n`, escape sequences, control characters and
 * what can't be seen out, newlines and tabs kept. A note's text is an agent's or the web's, and never ours to trust.
 */
export const pasteable = (text) =>
  String(text ?? "")
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(SEQUENCES, "")
    .replace(CONTROL, "")
    .replace(UNSEEN, "");

/**
 * `text` as `pasteable`, and for a terminal that runs no agent on one line: a program that doesn't
 * know bracketed paste takes each newline for Enter, and would run a note's words as commands.
 */
export const pasteFor = (text, agent) => {
  const safe = pasteable(text);
  return agent ? safe : safe.replace(/\s*[\n\t]\s*/g, " ");
};

/** `path` as one word for a shell or an agent: bare when it is plain, else in single quotes. */
export const quotePath = (path) =>
  /^[\w@%+=:,./~-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;

const LINK = ".agents/store";

/** `to` relative to the folder `from`, both absolute; `..` where it leaves it. */
function relative(from, to) {
  const a = from.split("/").filter(Boolean);
  const b = to.split("/").filter(Boolean);
  let same = 0;
  while (same < a.length && same < b.length && a[same] === b[same]) same++;
  return [...a.slice(same).map(() => ".."), ...b.slice(same)].join("/");
}

const within = (folder, path) => path === folder || path.startsWith(`${folder}/`);

/**
 * The path of `file` that an agent in a terminal standing in `cwd` can open: relative to `cwd` when
 * the file is in the checkout's store (`shelf`, the real folder `root`/.agents/store leads to) and
 * `cwd` is in that checkout, else absolute. Quoted, so that one with spaces survives. Null for a path
 * that can't be pasted as itself: cleaned, it would name another file, and a backslash before a quote
 * ends fish's quoting, though not bash's.
 * @param {string} file The note's whole path on disk.
 * @param {{ root?: string | null, shelf?: string | null, cwd?: string | null }} where
 */
export function referenceOf(file, { root, shelf, cwd } = {}) {
  let path = file;
  const under = shelf && file.startsWith(`${shelf}/`) ? file.slice(shelf.length + 1) : null;
  if (under !== null && root && cwd && within(root, cwd))
    path = relative(cwd, `${root}/${LINK}/${under}`);
  return /[\\\n\t]/.test(path) || pasteable(path) !== path ? null : quotePath(path);
}

/** What is pasted for a note: its reference and a space, no newline, so nothing is submitted. */
export function noteText(file, where) {
  const reference = referenceOf(file, where);
  return reference && `${reference} `;
}

/** How long a line that says what was done ("Pasted into …") stays. */
export const SAID_FOR = 6000;

/**
 * Takes `said` off `view`'s line after `ms`, if it is still the one there: a later word is kept.
 * `after` is `cx.timer.after` (a mod has no `setTimeout`), `notify(cx)` draws again.
 * @param {{ saying?: { said: unknown }, panel?: { said: unknown } }} view
 * @param {unknown} said
 * @param {(ms: number, run: (cx: any) => void) => unknown} after
 * @param {(cx: any) => void} notify
 */
export function fadeSaid(view, said, after, notify, ms = SAID_FOR) {
  after(ms, (cx) => {
    const place = view.saying ?? view.panel;
    if (place?.said !== said) return;
    place.said = null;
    notify(cx);
  });
}

/**
 * What a reader's paste button asks for, for a note with `file` or none: a note that has no file
 * says so, and is not blamed on its name. Null is a name that can't be pasted, `{ problem }` a reason.
 * @param {string | undefined | null} file
 */
export function noteAsk(file, where) {
  if (!file) return { problem: "This note has no file, so there is nothing to paste." };
  return noteText(file, where);
}

/**
 * What Answer pastes for an owner question: the file it is in and its ID, its full text as written
 * on the next lines, then an empty line for the reply.
 * @param {{ file: string, id: string, text: string }} question
 */
export function answerText(question, where) {
  const reference = referenceOf(question.file, where);
  return (
    reference && `${reference} ${pasteable(question.id)}\n${pasteable(question.text).trim()}\n\n`
  );
}

/**
 * @typedef {{ terminal: string, label: string, short: string, space: string, agent: boolean, cwd: string | null }} Target
 * @typedef {{ target: Target | null, others: Target[], reason: string | null }} Targets
 */

/** What a terminal is called on the button: its program and its space ("claude, nixos"). */
const whoOf = (pane) => {
  const program = pane.program ?? {};
  const who = (program.agent ? program.key || program.name : program.name) || "terminal";
  return String(who).toLowerCase();
};
const nameOf = (pane, space) => `${whoOf(pane)}, ${space.name}`;

/**
 * Which terminal a paste goes to, and the others it could go to. The one chosen while it is there;
 * else the agent the person worked in last in the shown space, else the terminal focused (or last
 * focused) there, else its first agent, else its first terminal. Terminals on another machine are
 * left out: they can't read the path. `notesOn` is the notes' machine, null for this computer.
 * @param {{ spaces: any[], panes: any[], focused: any, chosen?: string | null, notesOn?: string | null,
 *   last?: { agent?: Record<string, string>, terminal?: Record<string, string> } }} world
 * @returns {Targets}
 */
export function targetsOf({
  spaces = [],
  panes = [],
  focused = null,
  chosen = null,
  last = {},
  notesOn = null,
}) {
  const elsewhere = (space) => (space.machine ?? null) !== notesOn;
  const shown = spaces.find((s) => s.active) ?? null;
  const spaceOf = new Map();
  for (const space of spaces) for (const tab of space.tabs ?? []) spaceOf.set(tab.id, space);
  const all = [];
  for (const pane of panes) {
    const space = spaceOf.get(pane.tab);
    if (!pane.terminal || !space || elsewhere(space)) continue;
    all.push({
      terminal: pane.terminal,
      label: nameOf(pane, space),
      short: whoOf(pane),
      space: space.id,
      agent: Boolean(pane.program?.agent),
      cwd: pane.cwd ?? null,
      tab: space.tabs.find((t) => t.id === pane.tab),
      name: pane.name,
    });
  }
  // Two of the same program in a space: the pane's or the tab's name tells them apart.
  const count = new Map();
  for (const t of all) count.set(t.label, (count.get(t.label) ?? 0) + 1);
  const targets = all.map(({ tab, name, ...t }) =>
    count.get(t.label) > 1
      ? {
          ...t,
          label: `${t.label} (${name || (tab?.named ? tab.name : `tab ${tab?.index ?? "?"}`)})`,
          short: `${t.short} (${name || (tab?.named ? tab.name : `tab ${tab?.index ?? "?"}`)})`,
        }
      : t,
  );
  // The shown space's first, then the rest in the order Herdr has them.
  targets.sort((a, b) => Number(b.space === shown?.id) - Number(a.space === shown?.id));
  const find = (terminal) => targets.find((t) => t.terminal === terminal) ?? null;
  const here = targets.filter((t) => t.space === shown?.id);
  const target =
    find(chosen) ??
    here.find((t) => t.terminal === last.agent?.[shown?.id]) ??
    here.find((t) => t.terminal === focused?.terminal) ??
    here.find((t) => t.terminal === last.terminal?.[shown?.id]) ??
    here.find((t) => t.agent) ??
    here[0] ??
    null;
  const reason = target
    ? null
    : shown && elsewhere(shown)
      ? `The terminals here are on ${shown.machine ?? "this computer"}, which can't open ${notesOn ?? "this computer"}'s notes.`
      : "There is no terminal in this space to paste into.";
  return { target, others: targets.filter((t) => t !== target), reason };
}

/**
 * The focus to remember: the terminal focused now, by its space, and again as an agent when it is
 * one. Returns the new memory, or `last` itself when nothing changed.
 * @param {{ agent?: Record<string, string>, terminal?: Record<string, string> }} last
 * @param {{ spaces?: any[], panes?: any[], focused?: any }} world
 */
export function rememberFocus(last, { spaces = [], panes = [], focused = null }) {
  const terminal = focused?.terminal;
  if (!terminal) return last;
  const pane = panes.find((p) => p.terminal === terminal);
  const space = spaces.find((s) => s.id === focused.space) ?? spaces.find((s) => s.active);
  if (!pane || !space) return last;
  const agent = pane.program?.agent ? terminal : last.agent?.[space.id];
  if (last.terminal?.[space.id] === terminal && last.agent?.[space.id] === agent) return last;
  return {
    terminal: { ...last.terminal, [space.id]: terminal },
    agent: agent ? { ...last.agent, [space.id]: agent } : { ...last.agent },
  };
}
