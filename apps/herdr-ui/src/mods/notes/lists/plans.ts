// Plans: a plan is a folder under plans/ (or one file in it), grouped by what it needs of the
// owner or how far it got: Waiting on you, Unfinished, one group per stage of a plan without steps,
// Done, Archive. The first two have large rows with the next step and a progress bar; Done and
// Archive start folded. The list reads nothing: `view.ctl().textOf` is the catalogue's cache, and
// a plan whose PROGRESS.md has not arrived is drawn under its stage until it does.
import { div, type Context, type Element } from "gpui-kit";
import { h_flex } from "gpui-base";
import type { ReadableTheme } from "../colors.pure.ts";
import type { PlansSlice } from "../tabs.ts";
import type { Note, Snapshot } from "../work.ts";
import { FOLDED, plansKept, stepPlans, type Plan, type PlanGroup } from "./plans.pure.ts";
import {
  ageText,
  detailText,
  rowFrame,
  scrollArea,
  titleText,
  withoutStore,
  type ListDrawContext,
  type ListView,
} from "./parts.ts";
import {
  BIG_GAP,
  DETAIL_SIZE,
  HEAD_BOTTOM,
  HEAD_GAP,
  HEAD_SIZE,
  HEAD_TOP,
  ROW_PAD,
} from "../ui.ts";

const slice = (view: ListView): PlansSlice => view.panel.tabs.plans;

/** The groups, worked out again only when the store or what the catalogue knows changed. */
const groupsOf = (view: ListView, shown: Snapshot | null): PlanGroup<Note>[] | undefined => {
  const ctl = view.ctl();
  return plansKept({ ...ctl, shown, entry: ctl.entry })?.groups;
};

const folded = (view: ListView): readonly string[] => slice(view).folded ?? FOLDED;

function toggle(view: ListView, id: string): void {
  const now = folded(view);
  slice(view).folded = now.includes(id) ? now.filter((f) => f !== id) : [...now, id];
}

/** The body of the tab while Plans is shown. */
export function draw(view: ListView, t: ReadableTheme, { shown }: ListDrawContext): Element {
  const without = withoutStore(view, t, shown);
  if (without || !shown) return without ?? view.hint(t, "Reading this repository's store…");
  const groups = groupsOf(view, shown);
  if (!groups) return view.hint(t, "Reading this repository's store…");
  if (!groups.length)
    return scrollArea(view, "notes-plans", [
      view.hint(t, "No plans yet. What an agent writes under plans/ shows up here."),
    ]);
  const entries = groups.flatMap((group) => {
    const closed = folded(view).includes(group.id);
    const head = {
      id: `group:${group.id}`,
      el: heading(view, t, group, closed, slice(view).cursor === `group:${group.id}`),
    };
    if (closed) return [head];
    return [
      head,
      ...group.plans.map((plan) => ({
        id: plan.id,
        el: group.big
          ? bigRow(view, t, plan, slice(view).cursor === plan.id)
          : lineRow(view, t, plan, slice(view).cursor === plan.id),
      })),
    ];
  });
  return scrollArea(view, "notes-plans", entries);
}

/** The keys, while the list has them: a step through headings and plans, Enter to read or fold. */
export function key(view: ListView, key: string, cx: Context): boolean {
  const step = stepPlans(
    groupsOf(view, view.ctl().following().shown) ?? [],
    folded(view),
    slice(view).cursor,
    key,
  );
  if (!step) return false;
  if (step.cursor) {
    slice(view).cursor = step.cursor;
    view.reveal(step.cursor);
  }
  if (step.fold) toggle(view, step.fold);
  if (step.open) view.float(step.open.lead, cx, { keys: "list" });
  return true;
}

function open(view: ListView, plan: Plan<Note>, cx: Context): void {
  slice(view).cursor = plan.id;
  view.float(plan.lead, cx);
  cx.notify();
}

/** A group's heading: its name, a thin line, its count and a fold mark; orange for what needs you. */
function heading(
  view: ListView,
  t: ReadableTheme,
  group: PlanGroup<Note>,
  closed: boolean,
  selected: boolean,
): Element {
  const needs = group.id === "waiting";
  return (
    h_flex()
      .id(`notes-plans-group-${group.id}`)
      .flex_none()
      .gap(HEAD_GAP)
      .items_center()
      .pt(HEAD_TOP)
      .pb(HEAD_BOTTOM)
      .px(ROW_PAD)
      .text_size(HEAD_SIZE)
      .cursor_pointer()
      .on_click((_e, cx) => {
        slice(view).cursor = `group:${group.id}`;
        toggle(view, group.id);
        view.takeKeys();
        cx.notify();
      })
      .child(
        div()
          .flex_none()
          .font_semibold()
          .text_color(needs ? t.accent : selected ? t.foreground : t.muted)
          .child(group.label),
      )
      // The theme's `border` is its canvas colour, which draws no line: `selected` is the faintest that does.
      .child(div().flex_1().h(1).bg(t.selected))
      .child(div().flex_none().text_color(t.dim).child(String(group.plans.length)))
      .child(
        div()
          .flex_none()
          .text_color(t.dim)
          .child(closed ? "›" : "⌄"),
      )
  );
}

/** A plan with steps: title and age, what it needs, its next step, the bar and "21 of 25". */
function bigRow(view: ListView, t: ReadableTheme, plan: Plan<Note>, selected: boolean): Element {
  const asks = plan.owner.open;
  const pct = plan.total ? Math.round((plan.done / plan.total) * 100) : 0;
  return rowFrame(t, {
    id: `notes-plan-${plan.id}`,
    note: plan.lead,
    selected,
    column: true,
    press: (_e, cx) => open(view, plan, cx),
  })
    .py(10)
    .gap(3)
    .mb(BIG_GAP)
    .child(
      h_flex()
        .gap(10)
        .child(titleText(t, plan.title, { semibold: true }))
        .child(ageText(t, { at: plan.at })),
    )
    .when(asks > 0, (el) =>
      el.child(
        div()
          .truncate()
          .text_size(DETAIL_SIZE)
          .text_color(t.accent)
          .child(`${asks} ${asks === 1 ? "question" : "questions"} for you`),
      ),
    )
    .when(Boolean(plan.next), (el) =>
      plan.next ? el.child(detailText(t, `Next: ${plan.next.title} · ${plan.next.status}`)) : el,
    )
    .child(
      h_flex()
        .gap(10)
        .items_center()
        .pt(5)
        .child(
          div()
            .flex_1()
            .h(4)
            .rounded(2)
            // The track is lighter than the row, and the canvas on a row that is filled.
            .bg(selected ? t.canvas : t.selected)
            .child(div().h(4).rounded(2).w(`${pct}%`).bg(t.muted)),
        )
        .child(detailText(t, `${plan.done} of ${plan.total}`).flex_none()),
    );
}

/** A plan in a group of its own: one line, the title and its age. */
function lineRow(view: ListView, t: ReadableTheme, plan: Plan<Note>, selected: boolean): Element {
  return rowFrame(t, {
    id: `notes-plan-${plan.id}`,
    note: plan.lead,
    selected,
    height: 30,
    press: (_e, cx) => open(view, plan, cx),
  })
    .child(titleText(t, plan.title))
    .child(ageText(t, { at: plan.at }));
}
