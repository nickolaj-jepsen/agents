/**
 * What using a skill is like, written for its page (`src/examples/<skill>.md`). It is the site's
 * text and not the skill's: an agent that loads the skill has no use for it.
 */
const FILES = import.meta.glob<string>("../examples/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Each example's markdown, by its skill's name. */
export const examples = new Map(
  Object.entries(FILES).map(([path, text]) => [path.replace(/^.*\/|\.md$/g, ""), text]),
);
