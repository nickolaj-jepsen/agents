// The reader's view of a plan. Its PROGRESS.md opens as a status page: progress, the owner's
// questions, the open steps, then the plan's other notes. Every other file of a plan, its handoff
// and notes, opens as Markdown as before. Everything is read through `planFor` (the Items table and
// `## For the owner`, never prose) and drawn cleaned.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { clean } from "@agents/notes/clean.ts";
import { GROUPS, isProgress, planFor } from "../lists/plans.pure.js";
import * as markdown from "./markdown.js";
import { needleFor } from "./markdown.js";
import { isBusy, pasteFrom, targets } from "../paste.js";
import { answerText } from "../paste.pure.js";
import { outlineOf, perText } from "./outline.pure.js";
import { progressArrange } from "./plan.pure.js";

export const shown = true;

/** What the reader's header calls this kind of note. */
export const label = "Plan";

/** The headings of the file's own words are listed and jumped to; the status page is the first section. */
export const headed = true;

/** A PROGRESS.md is the status page and then its own sections; any other file of a plan is as written. */
export const arrangeFor = (note) => (isProgress(note) ? progressArrange : undefined);

const caption = (t, text) =>
  div().text_size(11).font_semibold().text_color(t.dim).mt(16).mb(4).child(text);

const line = (t, text, color) =>
  div().whitespace_normal().text_size(13).line_height("19px").text_color(color).child(text);

/**
 * Answer, at the right of an owner question that has no answer recorded: it pastes the path of the
 * PROGRESS.md the question is in, its ID and its full text, with an empty line for the reply, into
 * the terminal the reader's paste button names.
 */
export function answerSlot(view, t, question) {
  if (question.state === "answered") return null;
  const { target, reason } = targets();
  const where = { root: view.record?.root, shelf: view.record?.shelf };
  const disabled = !target || isBusy();
  return (
    div()
      .id(`notes-plan-answer-${question.id}`)
      .flex_none()
      .h(24)
      .px(10)
      .flex()
      .items_center()
      .rounded(6)
      .text_size(12)
      // The picture's grey fill: the selected row's, brighter under the pointer.
      .bg(t.selected)
      .text_color(disabled ? t.dim : t.foreground)
      .tooltip(target ? `Paste it into ${target.label}, with room for your reply` : reason)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .when(!disabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.selection ?? t.selected))
          .on_click((_e, cx) =>
            pasteFrom(view, cx, target, (to) => answerText(question, { ...where, cwd: to.cwd })),
          ),
      )
      .child("Answer")
  );
}

/** The reader's body: the status page for a plan's PROGRESS.md, Markdown for the rest. */
export function draw(view, t, reading) {
  if (!isProgress(reading.note)) return markdown.draw(view, t, reading);
  const text = reading.body && "text" in reading.body ? reading.body.text : undefined;
  const textOf = (note) =>
    note.id === reading.note.id && text !== undefined ? text : view.ctl().textOf(note);
  const derive = (note, name, fn) =>
    note.id === reading.note.id && text !== undefined
      ? perText(text, name, fn)
      : view.ctl().derive(note, name, fn);
  const plan = planFor(reading.groups, reading.note, textOf, derive, view.ctl().entry);
  if (!plan) return markdown.draw(view, t, reading);
  const pct = plan.total ? Math.round((plan.done / plan.total) * 100) : 0;
  const stage = GROUPS.find((g) => g.id === plan.group)?.label ?? "";
  const open = plan.steps.filter((s) => !s.done);
  const others = plan.notes.filter((n) => n.id !== plan.progress?.id);
  const page = v_flex()
    .id("notes-plan")
    .max_w(760)
    .child(div().text_size(18).font_semibold().text_color(t.foreground).child(plan.title))
    .child(
      div()
        .text_size(12)
        .text_color(plan.group === "waiting" ? t.accent : t.muted)
        .mt(2)
        .child(stage),
    )
    .when(plan.total > 0, (el) =>
      el.child(
        h_flex()
          .gap(10)
          .items_center()
          .mt(10)
          .child(
            div()
              .flex_1()
              .h(6)
              .rounded(3)
              .bg(t.border)
              .child(div().h(6).rounded(3).w(`${pct}%`).bg(t.muted)),
          )
          .child(
            div()
              .flex_none()
              .text_size(12)
              .text_color(t.muted)
              .child(`${plan.done} of ${plan.total}`),
          ),
      ),
    )
    .when(plan.total === 0, (el) =>
      el.child(line(t, "This plan has no Items table, so there is no progress to show.", t.dim)),
    )
    .when(plan.owner.questions.length > 0, (el) =>
      el
        .child(caption(t, "FOR THE OWNER"))
        .children(plan.owner.questions.map((q) => question(view, t, q))),
    )
    .when(plan.owner.older.length > 0, (el) =>
      el
        .child(caption(t, "OWNER NOTES"))
        .children(plan.owner.older.map((text) => line(t, text, t.muted).mb(6))),
    )
    .when(open.length > 0, (el) =>
      el.child(caption(t, "OPEN STEPS")).children(open.map((step) => stepRow(t, step))),
    )
    .when(others.length > 0, (el) =>
      el.child(caption(t, "NOTES")).children(others.map((note) => noteRow(view, t, note, plan))),
    );
  if (text === undefined) return [page];
  // The rest of the file follows the page, section by section, as Markdown.
  const { sections } = outlineOf(text, progressArrange);
  const needle = needleFor(view, reading.note, sections);
  return sections.map((section, i) =>
    section.page ? page : markdown.sectionView(t, section.text, i, undefined, needle),
  );
}

function question(view, t, q) {
  const state =
    q.state === "open"
      ? ["Open", t.accent]
      : q.state === "answered"
        ? ["Answered", t.dim]
        : ["Unclear", t.dim];
  return h_flex()
    .id(`notes-plan-question-${q.id}`)
    .gap(10)
    .items_start()
    .mb(8)
    .child(div().flex_none().text_size(12).font_semibold().text_color(t.foreground).child(q.id))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .child(line(t, q.label, t.foreground)),
    )
    .child(div().flex_none().text_size(12).text_color(state[1]).child(state[0]))
    .child(answerSlot(view, t, q) ?? div().id(`notes-plan-answer-${q.id}`).flex_none());
}

function stepRow(t, step) {
  return h_flex()
    .gap(10)
    .mb(4)
    .child(div().flex_none().w(36).text_size(12).text_color(t.dim).child(step.id))
    .child(div().flex_1().min_w(0).text_size(13).text_color(t.foreground).child(step.title))
    .child(
      div()
        .flex_none()
        .max_w(220)
        .truncate()
        .text_size(12)
        .text_color(step.waiting ? t.accent : t.muted)
        .child(step.status),
    );
}

function noteRow(view, t, note, plan) {
  const rel = clean(note.path.slice(plan.id.length + 1) || note.name);
  return div()
    .id(`notes-plan-note-${note.id}`)
    .py(3)
    .text_size(13)
    .text_color(t.muted)
    .cursor_pointer()
    .hover((s) => s.text_color(t.foreground))
    .on_click((_e, cx) => view.navigate?.(note, cx))
    .child(rel);
}
