// A note as Markdown: the reader's view for every kind that has no view of its own.
import { div } from "gpui-kit";
import { TextView } from "gpui-base";

export const shown = true;

/** What the header calls a note with no kind of its own. */
export const label = "Note";

/** The reader's body: the note's words, selectable. */
export function draw(view, t, { body }) {
  if (!body) return view.hint(t, "Reading…");
  if ("problem" in body) return view.notice(t, body.problem, true);
  if (!body.text.trim()) return view.hint(t, "This note is empty.");
  return div()
    .max_w(760)
    .child(
      TextView.markdown("notes-window-md", body.text)
        .id("notes-window-md")
        .selectable(true)
        .text_size(13)
        .text_color(t.foreground),
    );
}
