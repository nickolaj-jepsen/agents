// The reader's view for each kind of note, one module a kind, keyed on the catalogue's `note.type`.
// A module exports `shown`, `label` (what the header calls the note), `draw(view, t, reading)` for
// the body under the header, and may export `actions(view, t, reading)`: the header's buttons, each
// `{ id, label, icon?, tooltip?, disabled?, run(cx) }`, and `groups(view, reading)`: groups the
// contents panel adds, `[{ title, rows: [{ id, label, current?, run(cx) }] }]` (a report's sources),
// and `headed = true` (or a function of `reading`, for a kind that draws some notes in its own way) when its `draw` returns one child per `outlineOf(text).sections`, so that the
// panel lists the headings and can jump to them. `reading` is `{ note, body, path, groups }` (`groups`: the list the note was opened from). Until a
// module is built (`shown`), its note is read as Markdown.
import type { Context, Element } from "gpui-kit";
import type { ReadableTheme } from "../colors.pure.ts";
import type { Controller, Said, Spawn } from "../controller.ts";
import type { SaidView } from "../paste.pure.ts";
import type { ReaderNote, ReaderRecord } from "../reader-state.ts";
import type { ContentsBaseView, ContentsGroupItem } from "./contents.ts";
import * as fix from "./fix.ts";
import * as ideas from "./ideas.ts";
import * as markdown from "./markdown.ts";
import type {
  MarkdownView,
  ReaderAction,
  ReaderActionButton,
  ReaderActionElement,
  Reading,
  ReadingWhere,
} from "./markdown.ts";
import type { Arrange } from "./outline.pure.ts";
import * as plan from "./plan.ts";
import * as report from "./report.ts";
import * as source from "./source.ts";

export type { ReaderAction, ReaderActionButton, ReaderActionElement, Reading, ReadingWhere };

export interface ReaderView extends ContentsBaseView, MarkdownView, SaidView<Said> {
  record?: Pick<ReaderRecord, "root" | "shelf"> | null;
  ctl: () => Pick<Controller, "entry" | "textOf" | "derive">;
  spawnFor: (cx: Context) => Spawn;
}

export interface ReaderModule {
  readonly shown: boolean;
  readonly label: string;
  readonly headed?: boolean | ((reading: Reading) => boolean);
  readonly arrange?: Arrange;
  readonly arrangeFor?: (note: { path?: string } | null | undefined) => Arrange | undefined;
  readonly prepare?: (drawn: string, raw?: string) => void;
  readonly draw: (view: ReaderView, t: ReadableTheme, reading: Reading) => Element | Element[];
  readonly actions?: (view: ReaderView, t: ReadableTheme, reading: Reading) => ReaderAction[];
  readonly groups?: (view: ReaderView, reading: Reading) => ContentsGroupItem<ReaderNote>[];
}

export type ReaderKey = "plan" | "report" | "idea" | "finding" | "fix" | "source" | "note";

/** By the kind the catalogue gives a note (`note.type`); a kind not here is read as Markdown. */
export const READERS: Readonly<Record<ReaderKey, ReaderModule>> = {
  plan,
  report,
  idea: ideas,
  finding: ideas,
  fix,
  source,
  note: markdown,
};

const byType = (type: string | undefined): ReaderModule | undefined =>
  type !== undefined && Object.hasOwn(READERS, type) ? READERS[type as ReaderKey] : undefined;

/** The view a note is read in. */
export function readerOf(note: { type?: string } | null | undefined): ReaderModule {
  const view = byType(note?.type);
  return view?.shown ? view : markdown;
}

/**
 * How the note's sections are arranged (`outlineOf`'s second argument): its kind's, which a kind
 * may choose per note (`arrangeFor`, a plan's PROGRESS.md); undefined for as written.
 */
export function arrangeOf(
  note: { type?: string; path?: string } | null | undefined,
): Arrange | undefined {
  const view = readerOf(note);
  return view.arrangeFor ? view.arrangeFor(note) : view.arrange;
}

/** What the header calls a note: its kind's name, whether or not its view is built. */
export const labelOf = (note: { type?: string } | null | undefined): string =>
  note?.type === "finding"
    ? "Findings"
    : note?.type === "memory" || note?.type === "artifact"
      ? "Memory, read-only"
      : (byType(note?.type)?.label ?? markdown.label);
