import { describe, expect, it } from "vitest";
import { cellWidth } from "@agents/kit-core/lines.ts";
import { parseStatus, type GitState } from "@agents/status/git.ts";
import { renderLine, DEFAULT_COLUMNS } from "./render.ts";
import type { StatusInput } from "./input.ts";

// Any CSI or OSC sequence, as our own painter writes them.
const ANSI = /\x1b\[[0-9;]*m|\x1b\][\s\S]*?(?:\x07|\x1b\\)/g;
const plain = (line: string) => line.replace(ANSI, "");

const CLEAN = `# branch.oid 1a2b3c4d5e6f
# branch.head claude-footer
# branch.upstream origin/claude-footer
# branch.ab +0 -0
`;

const input = (over: Partial<StatusInput> = {}): StatusInput => ({
  cwd: "/home/e2e/work/checkout",
  model: { id: "claude-sonnet-5-5", name: "Sonnet 5.5" },
  effort: "medium",
  context: { percent: 42.5, window: 1_000_000 },
  costUsd: 1.234,
  ...over,
});

const line = (
  over: Partial<StatusInput> = {},
  columns = 160,
  git: GitState | null = parseStatus(CLEAN),
) => renderLine(input(over), git, { home: "/home/e2e", columns });

describe("the status line", () => {
  it("says the model, its effort, the window and the cost, then the checkout and its branch", () => {
    const drawn = plain(line());
    expect(drawn).toContain("Sonnet 5.5");
    expect(drawn).toContain("\uf0e7 medium");
    expect(drawn).toContain("42% / 1M");
    expect(drawn).toContain("$1.23");
    expect(drawn).toContain("~/work/checkout");
    expect(drawn).toContain("\uf418 claude-footer");
  });

  it("is one row, and never wider than the terminal after Claude's own indent", () => {
    expect(line()).not.toContain("\n");
    for (const columns of [40, 70, 112, 160, 240])
      for (const over of [{}, { context: { percent: null } as const }, { costUsd: 0 }])
        expect(cellWidth(plain(line(over, columns)))).toBeLessThanOrEqual(columns - 4);
  });

  it("keeps the model, the checkout and the branch when 70 columns squeeze it", () => {
    // A session in a deep run folder, which is where a narrow line has least room.
    const drawn = plain(line({ cwd: "/home/e2e/.local/state/runs/2026-11-27-abc123/cwd" }, 70));
    expect(drawn).toContain("Sonnet 5.5");
    expect(drawn).toContain(" cwd");
    expect(drawn).toContain("claude-footer");
    expect(drawn).not.toContain("42%");
    expect(drawn).not.toContain("$1.23");
  });

  it("draws no control character a label brought, and counts a wide one as two cells", () => {
    const drawn = line({ model: { name: "Sonnet\u001b[2J\u0007 終夜" } }, 70);
    expect(plain(drawn)).toContain("Sonnet 終夜");
    // The label's own escape is gone; only this command's colouring is left.
    expect(drawn).not.toContain("\u0007");
    expect(drawn).not.toContain("\u001b[2J");
    expect(cellWidth(plain(drawn))).toBeLessThanOrEqual(66);
  });

  it("draws nothing the host did not measure", () => {
    const bare = plain(
      line(
        {
          model: undefined,
          effort: undefined,
          costUsd: undefined,
          context: undefined,
          cwd: undefined,
        },
        160,
        null,
      ),
    );
    expect(bare.trim()).toBe("no model");
  });

  it("is drawn to the terminal it was given, and to a plain 100 without one", () => {
    expect(DEFAULT_COLUMNS).toBe(100);
    const drawn = plain(renderLine(input(), null, { home: "/home/e2e" }));
    expect(cellWidth(drawn)).toBeLessThanOrEqual(DEFAULT_COLUMNS - 4);
  });

  it("marks the model in the terminal's own bold, and the quiet parts dim", () => {
    const drawn = line({}, 160);
    expect(drawn).toMatch(/\x1b\[1mSonnet 5\.5\x1b\[0m/);
    expect(drawn).toContain("\x1b[2m~/work/\x1b[0m");
  });
});
