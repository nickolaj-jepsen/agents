/**
 * Files in what a person types for an answer: a mention (`@src/a.ts`), and a pasted image, which the
 * prompt shows as `[Image #1]`. Pure, as the rest of the core.
 */

const IMAGE = /\[Image #\d+\]/g;

export const hasImage = (text: string) => text.search(IMAGE) >= 0;

/** `text` without its pasted images, for one that is kept where they cannot go along. */
export const withoutImages = (text: string) =>
  hasImage(text) ? text.replace(/[ \t]*\[Image #\d+\]/g, "").trim() : text;

/**
 * `text` with its pasted images as mentions of the files they were saved to: `paths` in the order
 * they were pasted, which their numbers tell and their places in the text may not. The same image
 * twice is one file; one that has no file is left out.
 */
export function withImages(text: string, paths: readonly (string | undefined)[]): string {
  const number = (name: string) => Number(name.replace(/\D/g, ""));
  const names = [...new Set(text.match(IMAGE))].sort((a, b) => number(a) - number(b));
  const lost = names.filter((_, i) => !paths[i]);
  const kept = lost.reduce((words, name) => words.replaceAll(name, ""), text);
  // The prompt reads a mention only after a space, and up to the next one unless it is in quotes.
  return kept
    .replace(IMAGE, (name, at: number) => {
      const path = paths[names.indexOf(name)] ?? "";
      const isFollowed = /^(?!\[Image #\d+\])\S/.test(kept.slice(at + name.length));
      const space = at > 0 && /\S/.test(kept.charAt(at - 1)) ? " " : "";
      return `${space}@${isFollowed || /\s/.test(path) ? `"${path}"` : path}`;
    })
    .trimEnd();
}

/** Whether the caret stands in a mention, where the prompt may offer files to take. */
export const isMentioning = (text: string, cursor: number) =>
  /(?:^|\s)@(?:[^\s"]*|"[^"]*)$/.test(text.slice(0, cursor));

/** The paths `text` mentions, less a range of lines and the punctuation after them. */
export const mentions = (text: string): string[] =>
  [...text.matchAll(/(?:^|\s)@(?:"([^"]+)"|([^\s"]+))/g)].map(
    ([, quoted, bare = ""]) => quoted ?? bare.replace(/[.,;:!?)]+$/, "").replace(/#L[\d-]+$/, ""),
  );
