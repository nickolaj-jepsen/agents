// What the header says for the whole window: the palette key, and how many agents need the person
// (the window title and the Dock badge). formatShortcut is Herdr's own (workspace-status, 0.1.20),
// so a hint reads as the rest of Herdr writes shortcuts.

type ModifierKey = "control" | "alt" | "shift" | "platform" | "function";

export function formatShortcut(keys: string | null | undefined, mac: boolean): string {
  const labels: Record<ModifierKey, string> = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map<string, ModifierKey>([
    ["ctrl", "control"],
    ["alt", "alt"],
    ["shift", "shift"],
    ["fn", "function"],
    ["cmd", "platform"],
    ["super", "platform"],
    ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map<string, string>([
    ...Object.entries(labels),
    ["escape", "Esc"],
    ["pageup", "Page Up"],
    ["pagedown", "Page Down"],
  ]);
  const lowerAscii = (text: string): string =>
    text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

  return (keys ?? "")
    .split(/\p{White_Space}+/u)
    .filter(Boolean)
    .map((stroke) => {
      const parts = stroke.split("-");
      const held = new Set<ModifierKey>();
      let key: string | undefined;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]!;
        const lower = lowerAscii(part);
        const mod = modifier.get(lower);
        const next = parts[i + 1];
        if (mod) {
          held.add(mod);
        } else if (i === parts.length - 1) {
          if (/^[A-Z]$/.test(part)) held.add("shift");
          key = lower;
        } else if (next === "" && stroke.endsWith("-")) {
          key = "-";
          break;
        } else if (next !== undefined && next.length > 1 && next.startsWith(">")) {
          key = part;
          i++;
        } else {
          return stroke;
        }
      }
      // A modifier-only stroke presses the first held key in GPUI's priority order.
      if (key === undefined) {
        const order: ModifierKey[] = ["shift", "control", "alt", "platform", "function"];
        const firstHeld = order.find((mod) => held.has(mod));
        if (firstHeld === undefined) return stroke;
        key = firstHeld;
        held.delete(firstHeld);
      }
      const first = [...key][0] ?? "";
      const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
      const mods = (Object.keys(labels) as ModifierKey[])
        .filter((mod) => held.has(mod))
        .map((mod) => labels[mod]);
      return [...mods, label].join(mac ? "" : " ");
    })
    .join(", ");
}

export const needCount = (n: number): string => `${n} ${n === 1 ? "needs" : "need"} you`;

// The Dock badge: the count of agents that need the person, nothing at 0 or off macOS.
export const badge = (needs: number, platform: string | undefined): string | null =>
  platform === "macos" && needs > 0 ? String(needs) : null;
