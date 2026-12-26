// How well a row's lower-cased `fields` match the filter `f` (lower is better), or null. The
// prefix and the in-order match look at the first `lead` fields (all by default); a word start
// and a substring match look at every field.
export function score(fields: readonly string[], f: string, lead = fields.length): number | null {
  const first = fields.slice(0, lead);
  if (first.some((h) => h.startsWith(f))) return 0;
  if (fields.some((h) => h.split(/[^a-z0-9]+/).some((w) => w.startsWith(f)))) return 1;
  if (fields.some((h) => h.includes(f))) return 2;
  const inOrder = (h: string): boolean => {
    let i = 0;
    for (const ch of h) if (ch === f[i]) i++;
    return i === f.length;
  };
  return first.some(inOrder) ? 3 : null;
}
