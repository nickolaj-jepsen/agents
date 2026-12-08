/**
 * Both terminals paint the one drawing: every recorded snapshot of a kit story, in pi and in
 * Claude Code, holds exactly the shared lines at the width it was given, and each client
 * paints a role one way. Reads the kit packages' `e2e/__snapshots__`, so it checks what real sessions
 * drew; a story with no snapshot yet fails, which is the reminder to record it
 * (`pnpm turbo run e2e:update --filter=@agents/kit-<component>`).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { cellWidth, textOf, type Line } from "@agents/kit-core/lines.ts";
import { hasScrollStory, hasTerminalStory, storyId } from "@agents/kit-core/stories.ts";
import { kitStories } from "./registry.ts";

const kits = join(import.meta.dirname, "../../components");
const clients = ["pi", "claude"] as const;
type Client = (typeof clients)[number];

type Snap = { size: string; width: number; text: string[]; styles: string[][] };

function read(client: Client, component: string, state: string): Snap[] {
  // Whichever kit package recorded the component.
  const dir = readdirSync(kits)
    .map((pkg) => join(kits, pkg, "e2e/__snapshots__", client, component))
    .find((d) => existsSync(d));
  if (!dir) return [];
  return readdirSync(dir)
    .filter((f) => f.startsWith(`${state}@`) && f.endsWith(".snap") && !f.includes(".actual."))
    .map((f) => {
      const rows = readFileSync(join(dir, f), "utf8").split("\n");
      const head = /\((\d+)x(\d+)\)$/.exec(rows[0] ?? "");
      const at = rows.indexOf("--- styles");
      const end = rows.indexOf("--- legend");
      return {
        size: f.slice(state.length + 1, -".snap".length),
        width: Number(head?.[1]),
        text: rows.slice(1, at),
        // One style id per cell: `3x4` is four cells of style 3, `.` the default style.
        styles: rows.slice(at + 1, end).map((row) =>
          row === "-"
            ? []
            : row.split(" ").flatMap((run) => {
                const [id, n] = run.split("x");
                return Array.from({ length: Number(n ?? 1) }, () => id as string);
              }),
        ),
      };
    });
}

/** One style key per cell of a line; a space carries none, since painting it shows nothing. */
const cellStyles = (l: Line) =>
  l.spans.flatMap((s) =>
    Array.from(s.text).flatMap((ch) =>
      Array.from({ length: cellWidth(ch) }, () =>
        ch === " "
          ? undefined
          : [s.role ?? "plain", s.bold && "bold", s.italic && "italic", s.underline && "underline"]
              .filter(Boolean)
              .join(" "),
      ),
    ),
  );

describe.each(
  kitStories
    .filter((s) => hasTerminalStory(s) && !hasScrollStory(s))
    .map((s) => ({ id: storyId(s), story: s })),
)("$id", ({ story }) => {
  test.each(clients)("%s holds the shared drawing at every size", (client) => {
    const snaps = read(client, story.component, story.state);
    expect(
      snaps.length,
      "no snapshot: run `pnpm turbo run e2e:update --filter=@agents/kit-<component>`",
    ).toBeGreaterThan(0);
    for (const snap of snaps) {
      const lines = story.lines(snap.width);
      expect(snap.text, `${client} ${snap.size}`).toEqual(lines.map((l) => textOf(l).trimEnd()));
      // Whatever the client's colours are, it paints one style in one way.
      const painted = new Map<string, string>();
      lines.forEach((l, row) =>
        cellStyles(l).forEach((style, cell) => {
          if (!style) return;
          const drawn = snap.styles[row]?.[cell] ?? ".";
          expect(painted.get(style) ?? drawn, `${client} ${snap.size}: ${style}`).toBe(drawn);
          painted.set(style, drawn);
        }),
      );
    }
  });

  test("pi and Claude Code draw the same cells at the same width", () => {
    const [pi, claude] = clients.map((c) => read(c, story.component, story.state));
    const pairs = (pi ?? []).flatMap((a) =>
      (claude ?? []).filter((b) => b.width === a.width).map((b) => [a, b] as const),
    );
    expect(pairs.length, "no size where both clients have the same width").toBeGreaterThan(0);
    for (const [a, b] of pairs) expect(a.text, `${a.size} and ${b.size}`).toEqual(b.text);
  });
});

/** The engine scrolls these on Claude's terminal alone, so pi has no drawing to compare with. */
describe.each(kitStories.filter(hasScrollStory).map((s) => ({ id: storyId(s), story: s })))(
  "$id (scrolled by the engine)",
  ({ story }) => {
    test("claude keeps the head put, and the buttons and the count row in view", () => {
      const snaps = read("claude", story.component, story.state);
      expect(snaps.length, "no snapshot: run the story's `e2e:update`").toBeGreaterThan(0);
      for (const snap of snaps) {
        const parts = story.scroll?.(snap.width);
        const head = parts?.head.map((l) => textOf(l).trimEnd());
        expect(snap.text.slice(0, head?.length), snap.size).toEqual(head);
        const foot = parts?.foot.map((l) => textOf(l).trimEnd());
        expect(snap.text.slice(snap.text.length - (foot?.length ?? 0)), snap.size).toEqual(foot);
        expect(
          snap.text.filter((row) => /↓ \d+ more/.test(row)),
          snap.size,
        ).toHaveLength(1);
      }
    });
    test("pi draws no such story", () => {
      expect(story.surfaces).not.toContain("pi");
    });
  },
);
