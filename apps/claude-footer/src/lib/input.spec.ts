import { describe, expect, it } from "vitest";
import { parseInput } from "./input.ts";

/** What Claude 2.1.330 wrote on a session's first status-line refresh, in a fresh checkout. */
const NATIVE = JSON.stringify({
  session_id: "85ed6eff-5ad4-4acb-9657-94102a3936ee",
  cwd: "/tmp/run/cwd",
  effort: { level: "medium" },
  model: { id: "claude-sonnet-5-5", display_name: "Sonnet 5.5" },
  workspace: {
    current_dir: "/tmp/run/cwd",
    project_dir: "/tmp/run/cwd",
    added_dirs: [],
  },
  version: "2.1.330",
  output_style: { name: "default" },
  cost: {
    total_cost_usd: 0,
    total_duration_ms: 1643,
    total_api_duration_ms: 0,
    total_lines_added: 0,
    total_lines_removed: 0,
  },
  context_window: {
    total_input_tokens: 0,
    total_output_tokens: 0,
    context_window_size: 1000000,
    current_usage: null,
    used_percentage: null,
    remaining_percentage: null,
  },
  exceeds_200k_tokens: false,
  fast_mode: false,
  thinking: { enabled: true },
});

describe("the native status-line input", () => {
  it("reads the model, effort, checkout, cost and window Claude writes", () => {
    const input = parseInput(NATIVE);
    expect(input?.model).toEqual({ id: "claude-sonnet-5-5", name: "Sonnet 5.5" });
    expect(input?.effort).toBe("medium");
    expect(input?.cwd).toBe("/tmp/run/cwd");
    expect(input?.costUsd).toBe(0);
    expect(input?.context).toEqual({ percent: null, window: 1_000_000 });
  });

  it("keeps a zero cost apart from no cost at all", () => {
    expect(parseInput(NATIVE)?.costUsd).toBe(0);
    const bare = JSON.parse(NATIVE) as Record<string, unknown>;
    delete bare.cost;
    expect(parseInput(JSON.stringify(bare))?.costUsd).toBeUndefined();
  });

  it("keeps an unmeasured context apart from an empty one", () => {
    expect(parseInput(NATIVE)?.context?.percent).toBeNull();
    const measured = JSON.parse(NATIVE) as { context_window: { used_percentage: unknown } };
    measured.context_window.used_percentage = 42.5;
    expect(parseInput(JSON.stringify(measured))?.context?.percent).toBe(42.5);
  });

  it("reads the pull request when Claude names one", () => {
    const withPr = JSON.parse(NATIVE) as Record<string, unknown>;
    withPr.pr = { number: 42, url: "https://example.invalid/pr/42", review_state: "draft" };
    expect(parseInput(JSON.stringify(withPr))?.pr).toEqual({
      number: 42,
      url: "https://example.invalid/pr/42",
      reviewState: "draft",
    });
  });

  it("falls back to the working directory when the workspace names none", () => {
    const bare = JSON.parse(NATIVE) as Record<string, unknown>;
    delete bare.workspace;
    expect(parseInput(JSON.stringify(bare))?.cwd).toBe("/tmp/run/cwd");
  });

  it("is nothing at all when the input is not JSON", () => {
    expect(parseInput("")).toBeUndefined();
    expect(parseInput("not json")).toBeUndefined();
    expect(parseInput("null")).toBeUndefined();
    expect(parseInput("[]")).toBeUndefined();
    expect(parseInput('"a string"')).toBeUndefined();
  });

  it("ignores a field of the wrong type rather than failing on it", () => {
    const odd = {
      cwd: 7,
      model: "Sonnet",
      effort: { level: 3 },
      cost: { total_cost_usd: "1.20" },
      context_window: { used_percentage: "12", context_window_size: -1 },
      workspace: { current_dir: 3 },
      pr: { number: "42" },
    };
    expect(parseInput(JSON.stringify(odd))).toEqual({});
  });

  it("reads fast mode only when the host says it is on", () => {
    expect(parseInput(NATIVE)?.fast).toBeUndefined();
    const fast = JSON.parse(NATIVE) as Record<string, unknown>;
    fast.fast_mode = true;
    expect(parseInput(JSON.stringify(fast))?.fast).toBe(true);
  });

  it("reads the rate-limit windows Claude reports, with the second they reset at", () => {
    const limited = JSON.parse(NATIVE) as Record<string, unknown>;
    limited.rate_limits = {
      five_hour: { used_percentage: 82.4, resets_at: 1_800_000_000 },
      seven_day: { used_percentage: 74 },
    };
    expect(parseInput(JSON.stringify(limited))?.limits).toEqual({
      fiveHour: { percent: 82.4, resetsAt: 1_800_000_000 },
      sevenDay: { percent: 74 },
    });
  });

  it("has no limits when the host reports none, as an API-key session does", () => {
    expect(parseInput(NATIVE)?.limits).toBeUndefined();
    // A gateway's spend limit is a different question, and is not read as this one.
    const gateway = JSON.parse(NATIVE) as Record<string, unknown>;
    gateway.rate_limits = { spend_limit: { used_percentage: 40, used_usd: 2, limit_usd: 5 } };
    expect(parseInput(JSON.stringify(gateway))?.limits).toBeUndefined();
  });

  it("ignores a window whose own fields do not parse", () => {
    const odd = JSON.parse(NATIVE) as Record<string, unknown>;
    odd.rate_limits = {
      five_hour: { used_percentage: "high" },
      seven_day: { used_percentage: 74 },
    };
    expect(parseInput(JSON.stringify(odd))?.limits).toEqual({ sevenDay: { percent: 74 } });
  });

  it("keeps a session with no effort, no window and no model", () => {
    const bare = { cwd: "/tmp" };
    expect(parseInput(JSON.stringify(bare))).toEqual({ cwd: "/tmp" });
  });
});
