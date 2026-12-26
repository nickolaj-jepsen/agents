// Keeps the feeds quiet while the window is hidden. `every` is the mod's timer
// (`cx.timer.every`), `visible` reads `window()?.visible`, `refresh(kind, cx)` does the work.
// A tick that lands while hidden is remembered per feed and made up once, when the window is
// seen again, by a short poll: nothing else tells a mod the window came back.
export const POLL = 2000;

export function startFeeds<Cx = unknown>({
  every,
  visible,
  intervals,
  refresh,
}: {
  every: (ms: number, fn: (cx: Cx) => void) => void;
  visible: () => boolean;
  intervals: Record<string, number>;
  refresh: (kind: string, cx: Cx | undefined) => void;
}): void {
  const skipped = new Set<string>();
  const attempt = (kind: string, cx: Cx | undefined) => {
    if (visible()) {
      skipped.delete(kind);
      refresh(kind, cx);
    } else skipped.add(kind);
  };
  for (const [kind, ms] of Object.entries(intervals)) {
    attempt(kind, undefined);
    every(ms, (cx) => attempt(kind, cx));
  }
  every(POLL, (cx) => {
    if (!skipped.size || !visible()) return;
    for (const kind of skipped) attempt(kind, cx);
  });
}
