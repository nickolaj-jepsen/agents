// How long ago a time was, in the words the views share: "5m", "3h", "2d". `now` has anything
// under a minute read "now" (otherwise it is "1m"); `months` counts from 60 days in "Nmo".
export interface AgoOptions {
  now?: boolean;
  months?: boolean;
}

export function ago(ms: number, { now = false, months = false }: AgoOptions = {}): string {
  const m = Math.floor(ms / 60000);
  if (now && m < 1) return "now";
  if (m < 60) return `${Math.max(m, 1)}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return months && d >= 60 ? `${Math.floor(d / 30)}mo` : `${d}d`;
}
