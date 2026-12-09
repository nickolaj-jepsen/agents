import { cellWidth } from "@agents/kit-core/lines.ts";
import { parseStatus } from "@agents/status/git.ts";
import { describe, expect, it } from "vitest";
import { HIT_EFFORT, HIT_GIT, HIT_MODEL, HIT_OPEN, footerRow, footerParts } from "./row.ts";

/** A clean checkout on `footer-row`, as `git status --porcelain=v2 --branch` says it. */
const CLEAN =
  "# branch.oid 1111111111111111111111111111111111111111\n" + "# branch.head footer-row\n";
const host = (over: Partial<Parameters<typeof footerParts>[0]> = {}) => ({
  model: "claude-sonnet-5-5",
  cwd: "/home/me/work/agents",
  home: "/home/me",
  git: parseStatus(CLEAN),
  ...over,
});

/** The same with one unstaged change: the branch's dirty mark, and nothing else new. */
const DIRTY = `${CLEAN}1 .M N... 100644 100644 100644 aaaaaaa bbbbbbb README.md\n`;

/** The row's words, with the branch's glyph left out: a private-use character of the kit's font. */
const words = (spans: readonly { text: string }[]) =>
  spans
    .map((s) => s.text)
    .join("")
    .replace(/[\uE000-\uF8FF]/g, "");

/** The row's cells: the glyph is one cell wide, so a string's length is not its width. */
const width = (spans: readonly { text: string }[]) => cellWidth(spans.map((s) => s.text).join(""));

describe("footerParts", () => {
  it("says the model on the left and the checkout with its branch on the right", () => {
    const parts = footerParts(host());
    expect(parts.model?.text).toBe("claude-sonnet-5-5");
    expect(parts.model?.bold).toBe(true);
    expect(parts.path?.spans?.map((s) => s.text)).toEqual(["~/work/", "agents"]);
    expect(parts.git?.("full")?.text).toContain("footer-row");
  });

  it("makes each control pi's, on the part pi puts it on", () => {
    expect(footerParts(host()).model?.action).toBe(HIT_MODEL);
    expect(footerParts(host()).path?.action).toBe(HIT_OPEN);
    expect(footerParts(host()).git?.("full")?.action).toBe(HIT_GIT);
    expect(footerParts(host({ effort: "medium" })).effort?.action).toBe(HIT_EFFORT);
  });

  it("draws no model at all until the host names one, rather than `no model`", () => {
    const parts = footerParts(host({ model: "" }));
    expect(parts.model).toBeUndefined();
    // The words the row does know are still there: the checkout and its branch.
    expect(parts.path?.text).toBe("~/work/agents");
    expect(parts.git?.("full")?.text).toContain("footer-row");
    // A host's empty answer draws nothing, and a name of only control characters is empty too.
    expect(footerParts(host({ model: "\u001b[2J\u0007" })).model).toBeUndefined();
  });

  it("draws no reading the host has not made: no percent, no cost, no effort", () => {
    const parts = footerParts(host());
    expect(parts.readings).toBeUndefined();
    expect(parts.cost).toBeUndefined();
    expect(parts.effort).toBeUndefined();
    // And nothing pi draws that Claude's mods are not told about.
    expect(parts.provider).toBeUndefined();
    expect(parts.speed).toBeUndefined();
    expect(parts.statuses).toBeUndefined();
  });

  it("draws the context, the cost and the effort once the host reports them", () => {
    const parts = footerParts(
      host({ context: { percent: 42, window: 200_000 }, costUsd: 0.1234, effort: "high" }),
    );
    expect(words(parts.readings ?? [])).toBe("42% / 200k");
    expect(parts.cost?.text).toBe("$0.12");
    expect(words([parts.effort!])).toBe(" high");
  });

  it("leaves a zero cost out, as pi's footer does for a session that spends no dollars", () => {
    expect(footerParts(host({ costUsd: 0 })).cost).toBeUndefined();
  });

  it("marks the branch dirty from the status it was given, and clean otherwise", () => {
    expect(footerParts(host({ git: parseStatus(DIRTY) })).git?.("full")?.text).toContain("*");
    expect(footerParts(host()).git?.("full")?.text).not.toContain("*");
  });

  it("says the checkout alone where the folder is no repository", () => {
    const parts = footerParts(host({ git: undefined }));
    expect(parts.git?.("full")).toBeNull();
    expect(parts.path?.text).toBe("~/work/agents");
  });

  it("leads with the profile a machine configured, and nothing when it configured none", () => {
    const configured = footerParts(host(), {
      profile: "work",
      fast: true,
      limits: { warn: 70 },
    });
    expect(configured.provider?.text).toBe("work");
    expect(configured.provider?.role).toBe("warning");
    // The model is still the row's own word, right after the badge.
    expect(configured.model?.text).toBe("claude-sonnet-5-5");
  });

  it("says `cache cold` among the alarms when the host's prompt cache has expired", () => {
    const parts = footerParts(host({ cacheCold: true }));
    expect(parts.alarms?.map((a) => [a.id, a.text, a.role])).toEqual([
      ["cache", "cache cold", "warning"],
    ]);
    expect(words(footerRow(host({ cacheCold: true }), 156).spans)).toContain("cache cold");
    // A warm cache, and one the host has not reported on, say nothing.
    expect(footerParts(host({ cacheCold: false })).alarms).toBeUndefined();
    expect(footerParts(host()).alarms).toBeUndefined();
  });

  it("leads with a configured badge, then the permission mode in Claude's glyph and colour", () => {
    const badge = { profile: "work", fast: false, limits: undefined };
    const parts = footerParts(host({ mode: "plan" }), badge);
    expect(parts.provider?.text).toBe("work ⏸ plan");
    expect(parts.provider?.spans?.map((s) => [s.text, s.role])).toEqual([
      ["work", "warning"],
      [" ", undefined],
      ["⏸ plan", "plan"],
    ]);
    // A narrow row gives the badge away first and keeps the mode, in its own colour.
    expect(parts.provider?.short).toBe("⏸ plan");
    expect(parts.provider?.role).toBe("plan");
    expect(
      words(footerRow(host({ mode: "plan" }), 156, badge).spans).startsWith("work ⏸ plan"),
    ).toBe(true);
    // Squeezed, the mode stays in its colour wherever it is drawn, and some width keeps it alone.
    let aloneAt: number | undefined;
    for (let width = 156; width >= 20; width--) {
      const spans = footerRow(host({ mode: "plan" }), width, badge).spans;
      for (const s of spans.filter((s) => s.text.includes("⏸"))) expect(s.role).toBe("plan");
      if (aloneAt === undefined && words(spans).startsWith("⏸ plan")) aloneAt = width;
    }
    expect(aloneAt).toBeDefined();
    // Without a badge the mode leads alone, and it is no control: no mods API sets the mode.
    const alone = footerParts(host({ mode: "acceptEdits" }));
    expect(alone.provider?.text).toBe("⏵⏵ accept edits");
    expect(alone.provider?.role).toBe("edits");
    expect(alone.provider?.action).toBeUndefined();
  });

  it("says no mode word in the default mode, or before the host has reported one", () => {
    expect(footerParts(host({ mode: "default" })).provider).toBeUndefined();
    expect(footerParts(host()).provider).toBeUndefined();
    const badge = { profile: "work", fast: false, limits: undefined };
    expect(footerParts(host({ mode: "default" }), badge).provider?.text).toBe("work");
  });

  it("never says fast, because the mods API reports no fast-mode reading", () => {
    const configured = footerParts(host(), {
      profile: "work",
      fast: true,
      limits: undefined,
    });
    expect(configured.statuses).toBeUndefined();
    expect(
      words(footerRow(host(), 156, { profile: undefined, fast: true, limits: undefined }).spans),
    ).not.toContain("fast");
  });

  it("warns about a plan window the machine set a threshold for, and about none otherwise", () => {
    const limits = {
      fiveHour: { percent: 71, resetsAt: 1_796_061_600 },
      sevenDay: { percent: 70 },
    };
    const warned = footerParts(host({ limits }), {
      profile: undefined,
      fast: false,
      limits: { warn: 70 },
    });
    expect(warned.alarms?.map((a) => a.id)).toEqual(["limit-5h", "limit-7d"]);
    expect(warned.alarms?.[0]?.text).toMatch(/^5h 71% ↻\d\d:\d\d$/);
    expect(warned.alarms?.[1]?.text).toBe("7d 70%");
    // The windows are readings the machine has to ask for: no threshold, no alarm.
    expect(footerParts(host({ limits })).alarms).toBeUndefined();
    // And no window under the threshold.
    expect(
      footerParts(host({ limits: { fiveHour: { percent: 69 } } }), {
        profile: undefined,
        fast: false,
        limits: { warn: 70 },
      }).alarms,
    ).toBeUndefined();
  });
});

describe("footerRow", () => {
  it("fills the whole width and carries a hit on every control's cells", () => {
    const row = footerRow(host({ context: { percent: 42, window: 200_000 }, costUsd: 0.5 }), 156);
    const text = words(row.spans);
    expect(width(row.spans)).toBe(156);
    expect(text.startsWith("claude-sonnet-5-5")).toBe(true);
    expect(text.trimEnd().endsWith("footer-row")).toBe(true);
    const hits = new Set(row.spans.map((s) => s.hit));
    expect(hits).toContain(HIT_MODEL);
    expect(hits).toContain(HIT_OPEN);
    expect(hits).toContain(HIT_GIT);
    // The readings are not controls: pi's footer gives them no action, and neither does this row.
    expect(row.spans.find((s) => s.text.includes("42%"))?.hit).toBeUndefined();
  });

  it("fills 156, 66 and 40 cells exactly", () => {
    for (const cells of [156, 66, 40])
      expect(
        width(
          footerRow(host({ context: { percent: 42, window: 200_000 }, costUsd: 0.5 }), cells).spans,
        ),
      ).toBe(cells);
  });

  it("gives up the readings before the checkout when the row is narrow", () => {
    const text = words(
      footerRow(host({ context: { percent: 42, window: 200_000 }, costUsd: 0.5 }), 40).spans,
    );
    expect(text).not.toContain("42%");
    expect(text).not.toContain("$0.50");
    expect(text).toContain("agents");
  });

  it("cuts the branch to its glyph rather than running past a very narrow row", () => {
    const row = footerRow(host({ model: "a-very-long-model-name-from-a-gateway" }), 40);
    expect(width(row.spans)).toBe(40);
    expect(words(row.spans)).not.toContain("footer-row");
  });

  it("draws the checkout and its branch while the host has named no model", () => {
    const row = footerRow(host({ model: "" }), 66);
    const text = words(row.spans);
    expect(width(row.spans)).toBe(66);
    expect(text).toContain("agents");
    expect(text).toContain("footer-row");
    expect(text).not.toMatch(/no model/);
    // Nothing is left clickable where the model's word would have been.
    expect(row.spans.some((s) => s.hit === HIT_MODEL)).toBe(false);
  });
});
