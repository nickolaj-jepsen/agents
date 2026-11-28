import { describe, expect, it } from "vitest";
import { cellWidth } from "@agents/kit-core/lines.ts";
import { parseStatus } from "@agents/status/git.ts";
import type { FooterConfig } from "./config.ts";
import { NEUTRAL } from "./config.ts";
import { footerInput, prRef } from "./parts.ts";
import type { StatusInput } from "./input.ts";

const CLEAN = `# branch.oid 1a2b3c4d5e6f
# branch.head claude-footer
# branch.upstream origin/claude-footer
# branch.ab +0 -0
`;

const env = (config: FooterConfig = NEUTRAL, configDir?: string) => ({
  home: "/home/e2e",
  configDir,
  config,
});

const input = (over: Partial<StatusInput> = {}): StatusInput => ({
  cwd: "/home/e2e/work/checkout",
  model: { id: "claude-sonnet-5-5", name: "Sonnet 5.5" },
  ...over,
});

describe("the footer's parts from Claude's input", () => {
  it("names the model the way the host spells it, and its short form beside it", () => {
    const footer = footerInput(input(), null, env());
    expect(footer.model.text).toBe("Sonnet 5.5");
    // The catalogue's lab prefix is what a narrow line collapses.
    expect(
      footerInput(input({ model: { name: "Claude Opus 4.5" } }), null, env()).model.short,
    ).toBe("Opus 4.5");
    expect(footer.model.bold).toBe(true);
  });

  it("draws nothing but the invocation when the host named no model", () => {
    expect(footerInput({}, null, env()).model.text).toBe("no model");
  });

  it("drops a label's control characters and keeps its wide characters", () => {
    const footer = footerInput(
      input({ model: { name: "Sonnet\u001b[2J\u0007 終夜 \u009b" } }),
      null,
      env(),
    );
    expect(footer.model.text).toBe("Sonnet 終夜");
    expect(footer.model.short).toBe("Sonnet 終夜");
  });

  it("carries the effort level the session is reasoning at, and nothing when it has none", () => {
    expect(footerInput(input({ effort: "medium" }), null, env()).effort?.text).toBe(
      "\uf0e7 medium",
    );
    expect(footerInput(input(), null, env()).effort).toBeUndefined();
  });

  it("carries the context reading, absent until the host has measured one", () => {
    expect(
      footerInput(input({ context: { percent: 42.5, window: 1_000_000 } }), null, env())
        .readings?.[0]?.text,
    ).toBe("42% / 1M");
    expect(footerInput(input({ context: { percent: null } }), null, env()).readings).toEqual([]);
  });

  it("keeps a cost of nothing apart from no cost", () => {
    expect(footerInput(input({ costUsd: 0 }), null, env()).cost?.text).toBe("$0.00");
    expect(footerInput(input({ costUsd: 1.234 }), null, env()).cost?.text).toBe("$1.23");
    expect(footerInput(input(), null, env()).cost).toBeUndefined();
  });

  it("names the checkout, dimmed to its road and bright in its own name", () => {
    const footer = footerInput(input({ cwd: "/home/e2e/work/checkout" }), null, env());
    expect(footer.path?.text).toBe("~/work/checkout");
    expect(footer.path?.short).toBe("checkout");
    expect(footer.path?.spans?.map((s) => [s.text, s.role])).toEqual([
      ["~/work/", "dim"],
      ["checkout", "text"],
    ]);
  });

  it("says the branch and its state, and nothing when the folder is no repository", () => {
    const git = parseStatus(CLEAN);
    expect(footerInput(input(), git, env()).git?.("full")?.text).toBe("\uf418 claude-footer");
    expect(footerInput(input(), null, env()).git?.("full")).toBeNull();
  });

  it("marks the pull request Claude reports, in the states it reports", () => {
    const git = parseStatus(CLEAN);
    const br = (state: string) =>
      footerInput(
        input({ pr: { number: 42, url: "https://example.invalid/42", reviewState: state } }),
        git,
        env(),
      ).git?.("full")?.text;
    expect(br("draft")).toBe("\uf418 claude-footer \uf4dd");
    // An open pull request, whatever the review has reached: Claude's badge says the review state,
    // the glyph says the pull request.
    expect(br("approved")).toBe("\uf418 claude-footer \uf407");
    expect(br("changes_requested")).toBe("\uf418 claude-footer \uf407");
    expect(br("pending")).toBe("\uf418 claude-footer \uf407");
  });

  it("keeps the line's own width in cells, wide characters counted twice", () => {
    const footer = footerInput(input({ model: { name: "終夜終夜終夜" } }), null, env());
    expect(cellWidth(footer.model.text)).toBe(12);
  });
});

describe("the words a machine adds for itself", () => {
  const configured = (config: Partial<FooterConfig>, configDir?: string) =>
    footerInput(input(), null, env({ ...NEUTRAL, ...config }, configDir));

  it("draws none of them for anyone who has configured none", () => {
    const footer = footerInput(
      input({ fast: true, limits: { fiveHour: { percent: 95 } } }),
      null,
      env(),
    );
    expect(footer.provider).toBeUndefined();
    expect(footer.statuses).toEqual([]);
    expect(footer.alarms).toEqual([]);
  });

  it("leads with the profile a session is on, in the alarm colour", () => {
    const footer = configured({ profile: "work" });
    expect(footer.provider).toEqual({
      id: "profile",
      text: "work",
      short: "work",
      role: "warning",
    });
  });

  it("takes a profile word as text, not as a terminal's command", () => {
    expect(configured({ profile: "wor\x1b[2Jk\u0007" }).provider?.text).toBe("work");
  });

  it("says fast plain, after the effort, when the host is in fast mode and the machine wants it named", () => {
    const footer = footerInput(input({ fast: true }), null, env({ ...NEUTRAL, fast: true }));
    expect(footer.statuses).toEqual([{ id: "fast", text: "fast" }]);
    // Not in fast mode, or not wanted: nothing.
    expect(footerInput(input(), null, env({ ...NEUTRAL, fast: true })).statuses).toEqual([]);
    expect(footerInput(input({ fast: true }), null, env()).statuses).toEqual([]);
  });

  it("warns of a plan's windows from the configured fill, the reset clock on the five-hour one", () => {
    const limits = {
      fiveHour: { percent: 82.4, resetsAt: 1_800_000_000 },
      sevenDay: { percent: 74 },
    };
    const footer = footerInput(input({ limits }), null, env({ ...NEUTRAL, limits: { warn: 70 } }));
    // The clock is the machine's own wall clock; the command's boundary pins it, in UTC.
    expect(footer.alarms?.[0]?.text).toMatch(/^5h 82% ↻\d\d:\d\d$/);
    expect(footer.alarms?.[1]?.text).toBe("7d 74%");
    expect(footer.alarms?.map((a) => a.role)).toEqual(["warning", "warning"]);
  });

  it("says nothing about a window under the threshold, and nothing without a configuration", () => {
    const under = { fiveHour: { percent: 40 }, sevenDay: { percent: 12 } };
    expect(
      footerInput(input({ limits: under }), null, env({ ...NEUTRAL, limits: { warn: 70 } })).alarms,
    ).toEqual([]);
    expect(footerInput(input({ limits: under }), null, env()).alarms).toEqual([]);
    // At the threshold itself the window is worth the word, as it was before.
    expect(
      footerInput(
        input({ limits: { fiveHour: { percent: 70 } } }),
        null,
        env({ ...NEUTRAL, limits: { warn: 70 } }),
      ).alarms?.map((a) => a.text),
    ).toEqual(["5h 70%"]);
  });

  it("leaves the clock off a window that names no reset second", () => {
    const footer = footerInput(
      input({ limits: { fiveHour: { percent: 91 } } }),
      null,
      env({ ...NEUTRAL, limits: { warn: 70 } }),
    );
    expect(footer.alarms?.[0]?.text).toBe("5h 91%");
  });
});

describe("a pull request as the glyph knows it", () => {
  it("is a draft, an open pull request, or nothing", () => {
    expect(prRef({ number: 1, reviewState: "draft" })).toEqual({
      url: "",
      number: 1,
      state: "draft",
    });
    expect(prRef({ number: 2, url: "https://example.invalid/2" })?.state).toBe("open");
    expect(prRef(undefined)).toBeNull();
  });
});
