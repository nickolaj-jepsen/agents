import { describe, expect, it } from "vitest";
import { cellWidth } from "@agents/kit-core/lines.ts";
import { parseStatus } from "@agents/status/git.ts";
import { footerInput, prRef } from "./parts.ts";
import type { StatusInput } from "./input.ts";

const CLEAN = `# branch.oid 1a2b3c4d5e6f
# branch.head claude-footer
# branch.upstream origin/claude-footer
# branch.ab +0 -0
`;

const input = (over: Partial<StatusInput> = {}): StatusInput => ({
  cwd: "/home/e2e/work/checkout",
  model: { id: "claude-sonnet-5-5", name: "Sonnet 5.5" },
  ...over,
});

describe("the footer's parts from Claude's input", () => {
  it("names the model the way the host spells it, and its short form beside it", () => {
    const footer = footerInput(input(), null, "/home/e2e");
    expect(footer.model.text).toBe("Sonnet 5.5");
    // The catalogue's lab prefix is what a narrow line collapses.
    expect(
      footerInput(input({ model: { name: "Claude Opus 4.5" } }), null, "/home/e2e").model.short,
    ).toBe("Opus 4.5");
    expect(footer.model.bold).toBe(true);
  });

  it("draws nothing but the invocation when the host named no model", () => {
    expect(footerInput({}, null, "/home/e2e").model.text).toBe("no model");
  });

  it("drops a label's control characters and keeps its wide characters", () => {
    const footer = footerInput(
      input({ model: { name: "Sonnet\u001b[2J\u0007 終夜 \u009b" } }),
      null,
      "/home/e2e",
    );
    expect(footer.model.text).toBe("Sonnet 終夜");
    expect(footer.model.short).toBe("Sonnet 終夜");
  });

  it("carries the effort level the session is reasoning at, and nothing when it has none", () => {
    expect(footerInput(input({ effort: "medium" }), null, "/home/e2e").effort?.text).toBe(
      "\uf0e7 medium",
    );
    expect(footerInput(input(), null, "/home/e2e").effort).toBeUndefined();
  });

  it("carries the context reading, absent until the host has measured one", () => {
    expect(
      footerInput(input({ context: { percent: 42.5, window: 1_000_000 } }), null, "/home/e2e")
        .readings?.[0]?.text,
    ).toBe("42% / 1M");
    expect(footerInput(input({ context: { percent: null } }), null, "/home/e2e").readings).toEqual(
      [],
    );
  });

  it("keeps a cost of nothing apart from no cost", () => {
    expect(footerInput(input({ costUsd: 0 }), null, "/home/e2e").cost?.text).toBe("$0.00");
    expect(footerInput(input({ costUsd: 1.234 }), null, "/home/e2e").cost?.text).toBe("$1.23");
    expect(footerInput(input(), null, "/home/e2e").cost).toBeUndefined();
  });

  it("names the checkout, dimmed to its road and bright in its own name", () => {
    const footer = footerInput(input({ cwd: "/home/e2e/work/checkout" }), null, "/home/e2e");
    expect(footer.path?.text).toBe("~/work/checkout");
    expect(footer.path?.short).toBe("checkout");
    expect(footer.path?.spans?.map((s) => [s.text, s.role])).toEqual([
      ["~/work/", "dim"],
      ["checkout", "text"],
    ]);
  });

  it("says the branch and its state, and nothing when the folder is no repository", () => {
    const git = parseStatus(CLEAN);
    expect(footerInput(input(), git, "/home/e2e").git?.("full")?.text).toBe("\uf418 claude-footer");
    expect(footerInput(input(), null, "/home/e2e").git?.("full")).toBeNull();
  });

  it("marks the pull request Claude reports, in the states it reports", () => {
    const git = parseStatus(CLEAN);
    const br = (state: string) =>
      footerInput(
        input({ pr: { number: 42, url: "https://example.invalid/42", reviewState: state } }),
        git,
        "/home/e2e",
      ).git?.("full")?.text;
    expect(br("draft")).toBe("\uf418 claude-footer \uf4dd");
    // An open pull request, whatever the review has reached: Claude's badge says the review state,
    // the glyph says the pull request.
    expect(br("approved")).toBe("\uf418 claude-footer \uf407");
    expect(br("changes_requested")).toBe("\uf418 claude-footer \uf407");
    expect(br("pending")).toBe("\uf418 claude-footer \uf407");
  });

  it("keeps the line's own width in cells, wide characters counted twice", () => {
    const footer = footerInput(input({ model: { name: "終夜終夜終夜" } }), null, "/home/e2e");
    expect(cellWidth(footer.model.text)).toBe(12);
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
