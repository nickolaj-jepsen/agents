// What a folder's listing means: the line `host.js` gets per entry, as the walk's `Listed` wants
// it. Kept apart from the host, which asks Herdr for it, so the specs can hold the reading.
// `kind<TAB>second<TAB>name` is one entry; the kind is `d`, `f` or anything else for what a walk
// does not follow (a link).

/** One folder's entries, as the walk over a store reads them. */
export function parseListing(stdout) {
  const listed = [];
  for (const line of stdout.split("\n")) {
    if (!line) continue;
    const [kind, at, ...rest] = line.split("\t");
    const name = rest.join("\t");
    if (!name) continue;
    listed.push({
      name,
      kind: kind === "d" ? "dir" : kind === "f" ? "file" : "other",
      mtimeMs: Math.round(Number(at) * 1000) || 0,
    });
  }
  return listed;
}
