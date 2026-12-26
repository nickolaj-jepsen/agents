// One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many small events per
// gesture: a short swipe or one smoothed notch (about 25 px) switches one tab, a longer swipe keeps
// going a tab per 60 px, at most one every 100 ms so each shows.
export interface SwipeState {
  acc: number;
  steps: number;
  at: number;
  last: number;
}

export interface WheelEventLike {
  delta_lines?: { y: number } | null;
  delta: { y: number };
  touch_phase?: string | null;
}

export const newSwipe = (): SwipeState => ({ acc: 0, steps: 0, at: 0, last: 0 });

/** The command a wheel event asks for, or null. `s` is the swipe state, changed in place. */
export function wheelStep(
  s: SwipeState,
  e: WheelEventLike,
  now: number,
): "tab.prev" | "tab.next" | null {
  if (e.delta_lines) {
    if (!e.delta_lines.y) return null;
    return e.delta_lines.y > 0 ? "tab.prev" : "tab.next";
  }
  // Phases often arrive only as moves (a macOS touchpad included): a pause or a turn starts a
  // new gesture.
  if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0)
    Object.assign(s, { acc: 0, steps: 0 });
  s.at = now;
  s.acc += e.delta.y;
  const need = s.steps ? 60 : 20;
  if (Math.abs(s.acc) < need || now - s.last < 100) return null;
  s.acc -= Math.sign(s.acc) * need;
  s.steps++;
  s.last = now;
  return e.delta.y > 0 ? "tab.prev" : "tab.next";
}

/** A stored object, or `{}` when the value is missing, broken or not a plain object. */
export function readPanels(raw: string | null | undefined): Record<string, string | null> {
  try {
    const v: unknown = JSON.parse(raw ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, string | null>)
      : {};
  } catch {
    return {};
  }
}
