// What a folder's listing means: the line `host.js` gets per entry, as the walk's `Listed` wants
// it. Kept apart from the host, which asks Herdr for it, so the specs can hold the reading.
// `kind<TAB>second<TAB>name` is one entry; the kind is `d`, `f` or anything else for what a walk
// does not follow (a link).

/** One line's entry: its kind, its time and its name, or its path below a tree's root. */
function entryOf(line) {
  if (!line) return undefined;
  const [kind, at, ...rest] = line.split("\t");
  const name = rest.join("\t");
  if (!name) return undefined;
  return {
    name,
    kind: kind === "d" ? "dir" : kind === "f" ? "file" : "other",
    mtimeMs: Math.round(Number(at) * 1000) || 0,
  };
}

/** One folder's entries, as the walk over a store reads them. */
export function parseListing(stdout) {
  return stdout
    .split("\n")
    .map(entryOf)
    .filter((entry) => entry !== undefined);
}

/**
 * Every folder's entries under `root`, from one listing of the whole tree whose lines name a path
 * below it: folder → its entries, as `parseListing` reads one. A folder `depth` levels down was
 * not gone into and has none here, so a walk lists it itself rather than taking it as empty.
 */
export function parseTree(stdout, root, depth) {
  /** @type {Map<string, NonNullable<ReturnType<typeof entryOf>>[]>} */
  const folders = new Map([[root, []]]);
  for (const line of stdout.split("\n")) {
    const entry = entryOf(line);
    if (!entry) continue;
    const cut = entry.name.lastIndexOf("/");
    const parent = cut < 0 ? root : `${root}/${entry.name.slice(0, cut)}`;
    const path = `${root}/${entry.name}`;
    const level = entry.name.split("/").length;
    if (entry.kind === "dir" && level < depth && !folders.has(path)) folders.set(path, []);
    let into = folders.get(parent);
    if (!into) folders.set(parent, (into = []));
    into.push({ ...entry, name: cut < 0 ? entry.name : entry.name.slice(cut + 1) });
  }
  return folders;
}
