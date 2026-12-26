// A note on another machine is written with `hc file edit`, which replaces one exact text found
// once. Pure: `host.ts` runs it.

/** The longest command line Windows takes is 32,767 characters, for both texts and the path. */
const MAX = 24_000;

export interface TextEdit {
  old: string;
  new: string;
}

const once = (text: string, part: string): boolean => {
  const at = text.indexOf(part);
  return at >= 0 && text.indexOf(part, at + 1) < 0;
};

/**
 * The smallest edit, in whole lines, that makes `before` into `after`: `{old, new}`, `old` found
 * once in `before`. Nothing when there is none, or it is too long to send.
 */
export function editOf(before: string, after: string): TextEdit | undefined {
  if (before === after || before === "") return undefined;
  const a = before.split(/(?<=\n)/);
  const b = after.split(/(?<=\n)/);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  for (;;) {
    const edit: TextEdit = {
      old: a.slice(head, a.length - tail).join(""),
      new: b.slice(head, b.length - tail).join(""),
    };
    if (edit.old.length + edit.new.length > MAX) return undefined;
    if (edit.old && once(before, edit.old)) return edit;
    if (!head && !tail) return undefined;
    if (head) head--;
    if (tail) tail--;
  }
}
