// Answers an agent's question from the sidebar (pi's or Claude Code's): the header, the question
// and its lettered options, as the label showed them when the sidebar opened this (props
// {terminal, id, ask, who}). A letter (or its number) or a click sends the key the agent's app picks
// that option with (`answerKey`: a letter to pi, a number to Claude Code) with `hc keys`, after
// reading the terminal again: only while it is still blocked on the same question; else it closes
// and says the question is gone. Esc closes; "Open agent" jumps there.

import { View, div, type Context, type Element, type FocusHandle } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, hc, notify, props, run, terminals } from "herdr";
import {
  answerKey,
  letterIndex,
  questionText,
  type AskQuestion,
  type TerminalLike,
} from "../../shared/answer.ts";
import { colors } from "../../shared/ui.ts";

interface AnswerProps {
  terminal?: string;
  id?: string;
  ask?: AskQuestion;
  who?: string;
  overlay?: string;
}

export default class Answer extends View {
  private handle!: FocusHandle;
  private sent = false;

  init(_props: unknown, cx: Context): void {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.sent = false;
  }

  private dismiss(): void {
    closeOverlay((props() as AnswerProps | null)?.overlay ?? "");
  }

  private answer(index: number, cx: Context): void {
    const p = (props() ?? {}) as AnswerProps;
    if (this.sent || !(index >= 0 && index < (p.ask?.options?.length ?? 0))) return;
    this.sent = true;
    const t = (terminals() as (TerminalLike & { address?: string })[]).find(
      (k) => k.address === p.terminal,
    );
    const key = answerKey(t, p.id ?? "", index, questionText(p.ask));
    if (key === null || !t?.address) {
      notify({ title: "The question is gone", body: "Nothing was sent.", level: "warning" });
      this.dismiss();
      return;
    }
    const addr = t.address;
    cx.spawn(async () => {
      const r = await hc(["keys", addr, key]).catch(() => null);
      if (r?.code !== 0) notify({ title: "The answer was not sent", level: "error" });
      this.dismiss();
    });
  }

  render(): Element {
    const t = colors();
    const p = (props() ?? {}) as AnswerProps;
    const ask: AskQuestion = p.ask ?? { header: "", question: "", options: [], multi: false };
    const option = (o: AskQuestion["options"][number], i: number) =>
      h_flex()
        .id(`option-${i}`)
        .flex_none()
        .px(8)
        .py(6)
        .gap(10)
        .items_start()
        .rounded(6)
        .cursor_pointer()
        .hover((el) => el.bg(t.hover!))
        .on_click((_e, cx) => this.answer(i, cx))
        .child(
          div()
            .flex_none()
            .w(20)
            .h(20)
            .flex()
            .items_center()
            .justify_center()
            .rounded(4)
            .bg(t.raised!)
            .text_size(11)
            .font_semibold()
            .text_color(t.foreground!)
            .child("ABCD"[i] ?? ""),
        )
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(2)
            .child(div().text_size(13).text_color(t.foreground!).child(o.label))
            .when(Boolean(o.description), (el) =>
              el.child(div().text_size(11.5).text_color(t.muted!).child(o.description)),
            ),
        );
    return v_flex()
      .id("answer")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {};
        if (e.key === "escape") this.dismiss();
        else if (!m.control && !m.platform && !m.alt && !m.shift && letterIndex(e.key) >= 0)
          this.answer(letterIndex(e.key), cx);
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .min_h(0)
      .p(14)
      .gap(10)
      .rounded(8)
      .bg(t.popover!)
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(11)
              .font_semibold()
              .text_color(t.dim!)
              .child(p.who || p.terminal || "Question"),
          )
          .child(div().flex_none().text_size(11).text_color(t.dim!).child("Esc")),
      )
      .when(Boolean(ask.header), (el) =>
        el.child(div().truncate().text_size(11).text_color(t.dim!).child(ask.header)),
      )
      .child(
        v_flex()
          .id("answer-body")
          .flex_1()
          .min_h(0)
          .gap(8)
          .overflow_y_scrollbar()
          .child(div().text_size(14).text_color(t.foreground!).child(ask.question))
          .child(v_flex().gap(2).children(ask.options.slice(0, 4).map(option))),
      )
      .child(
        h_flex()
          .justify_end()
          .child(
            h_flex()
              .id("open-agent")
              .h(28)
              .px(12)
              .items_center()
              .rounded(6)
              .bg(t.raised!)
              .text_size(12)
              .text_color(t.foreground!)
              .cursor_pointer()
              .hover((el) => el.opacity(0.88))
              .on_click(() => {
                this.dismiss();
                run("agent.focus", { terminal: p.terminal });
              })
              .child("Open agent"),
          ),
      );
  }
}
