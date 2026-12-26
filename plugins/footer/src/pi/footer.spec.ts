import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ExtensionAPI,
  ExtensionContext,
  ReadonlyFooterDataProvider,
  Theme,
} from "@earendil-works/pi-coding-agent";
import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import type { Span } from "@agents/kit-core/lines.ts";
import { HOVER_MS } from "@agents/status/hover.ts";
import { NEUTRAL, type FooterConfig } from "../lib/config.ts";
import footer from "../pi.ts";
import { createFooter } from "./footer.ts";
import { HIT_CHECKS, type Git } from "./git.ts";
import {
  answeringProvider,
  buildFooterParts,
  renderFooterLine,
  withChecksRegion,
} from "./render.ts";
import { createState } from "./state.ts";
import type { StatsReader } from "./stats.ts";

const makeTheme = () =>
  ({
    fg: (role: string, text: string) => `<${role}>${text}</${role}>`,
    bold: (text: string) => `<b>${text}</b>`,
    italic: (text: string) => `<i>${text}</i>`,
    underline: (text: string) => `<u>${text}</u>`,
    inverse: (text: string) => `<inv>${text}</inv>`,
    getThinkingBorderColor: (level: string) => (text: string) => `<think:${level}>${text}</think>`,
  }) as unknown as Theme;

const makeCtx = (opts: {
  cwd?: string;
  model?: unknown;
  thinkingLevel?: string;
  providers?: Record<string, string | undefined>;
  branch?: unknown[];
  mode?: string;
  hasUI?: boolean;
}) => {
  const notifications: { text: string; kind: string }[] = [];
  type FooterFactory = NonNullable<Parameters<ExtensionContext["ui"]["setFooter"]>[0]>;
  let mounted: ReturnType<FooterFactory> | undefined;
  const setFooter = vi.fn((factory: Parameters<ExtensionContext["ui"]["setFooter"]>[0]) => {
    const tui = { requestRender: vi.fn() };
    const footerData: ReadonlyFooterDataProvider = {
      getExtensionStatuses: () => new Map(),
      onBranchChange: () => () => {},
      getGitBranch: () => null,
      getAvailableProviderCount: () => 1,
    };
    mounted = factory?.(tui as never, makeTheme(), footerData);
  });
  const ctx = {
    cwd: opts.cwd ?? "/home/reader/work/orders-api",
    model: opts.model,
    thinkingLevel: opts.thinkingLevel,
    mode: opts.mode ?? "tui",
    hasUI: opts.hasUI ?? true,
    isIdle: () => true,
    modelRegistry: {
      getProviderDisplayName: (provider: string) =>
        opts.providers && provider in opts.providers ? opts.providers[provider] : provider,
    },
    sessionManager: {
      getBranch: () => opts.branch ?? [],
      getEntries: () => [],
      getSessionId: () => "s1",
      getLeafId: () => "l1",
    },
    ui: {
      setFooter,
      notify: (text: string, kind: string) => notifications.push({ text, kind }),
    },
  } as unknown as ExtensionContext;
  return { ctx, setFooter, notifications, getMounted: () => mounted };
};

const emptyStats: StatsReader = {
  statsFor: () => ({ cost: 0, cacheHit: undefined, speed: undefined }),
  contextFor: () => undefined,
  reset: () => {},
};

const emptyReadings = {
  claimed: () => new Set<string>(),
  measure: () => ({ percent: undefined, window: 0, cost: undefined, speed: undefined }),
};

const emptyFooterData = (statuses: [string, string][] = []): ReadonlyFooterDataProvider => ({
  getExtensionStatuses: () => new Map(statuses),
  onBranchChange: () => () => {},
  getGitBranch: () => null,
  getAvailableProviderCount: () => 1,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("withChecksRegion", () => {
  it("carves multi-span checks cells out of the git block into a separate checks region", () => {
    const spans: Span[] = [
      { text: "  " },
      { text: "branch" },
      { text: " ✗1", hit: HIT_CHECKS },
      { text: " 2/3", hit: HIT_CHECKS },
      { text: "  " },
    ];
    const regions = [{ x0: 2, x1: 15, id: "branch", action: "git" }];
    expect(withChecksRegion(regions, spans)).toEqual([
      { x0: 2, x1: 8, id: "branch", action: "git" },
      { x0: 8, x1: 15, id: HIT_CHECKS, action: HIT_CHECKS },
    ]);
  });

  it("leaves regions unchanged when no checks spans are present", () => {
    const regions = [{ x0: 2, x1: 10, id: "branch", action: "git" }];
    expect(withChecksRegion(regions, [{ text: "  branch  " }])).toBe(regions);
  });
});

describe("answeringProvider", () => {
  it("returns the latest completed assistant message's provider and skips errored/aborted entries", () => {
    const { ctx } = makeCtx({
      branch: [
        {
          type: "message",
          message: { role: "assistant", provider: "anthropic", stopReason: "stop" },
        },
        { type: "message", message: { role: "user", content: "retry" } },
        {
          type: "message",
          message: { role: "assistant", provider: "bedrock", stopReason: "error" },
        },
        {
          type: "message",
          message: { role: "assistant", provider: "vertex", stopReason: "aborted" },
        },
      ],
    });
    expect(answeringProvider(ctx)).toBe("anthropic");
  });
});

describe("buildFooterParts and renderFooterLine", () => {
  it("appends routed answering provider, sanitizes labels, and omits empty post-sanitization provider", () => {
    const config: FooterConfig = {
      ...NEUTRAL,
      routed: ["openrouter/claude-sonnet"],
    };
    const { ctx } = makeCtx({
      model: {
        provider: "openrouter",
        id: "claude-sonnet",
        name: "Claude\x1b[31m Sonnet",
        reasoning: true,
      },
      providers: {
        // Control-only provider name sanitizes to empty string -> must be omitted completely.
        openrouter: "\x1b[31m\x07",
        anthropic: "Anthropic",
      },
      branch: [
        {
          type: "message",
          message: { role: "assistant", provider: "anthropic", stopReason: "stop" },
        },
      ],
    });

    const parts = buildFooterParts({
      ctx,
      thinking: "high",
      footerData: emptyFooterData([
        ["b", "lint\x1b[2J ok"],
        ["a", "\x1b[0m"],
      ]),
      git: { view: () => null },
      stats: emptyStats,
      config,
      readings: emptyReadings,
      home: "/home/reader",
    });

    expect(parts.provider).toBeUndefined();
    expect(parts.model?.text).toBe("Claude Sonnet (Anthropic)");
    expect(parts.statuses?.map((s) => s.text)).toEqual(["lint ok"]);
  });

  it("preserves a configured non-dim effort role on hover while brightening thinking and dim roles", () => {
    const baseCtx = makeCtx({
      model: { provider: "anthropic", id: "sonnet", name: "Sonnet", reasoning: true },
    }).ctx;
    const renderEffort = (effortRole: FooterConfig["roles"]["effort"], hovered?: string) =>
      renderFooterLine(
        120,
        makeTheme(),
        {
          ctx: baseCtx,
          thinking: "medium",
          footerData: emptyFooterData(),
          git: { view: () => null },
          stats: emptyStats,
          config: { ...NEUTRAL, roles: { ...NEUTRAL.roles, effort: effortRole } },
          readings: emptyReadings,
          home: "/home/reader",
        },
        hovered,
      ).line;

    // Thinking role uses thinking border color at rest, bold text on hover.
    expect(renderEffort("thinking")).toContain("<think:medium>\uf0e7 medium</think>");
    expect(renderEffort("thinking", "effort")).toContain("<b><text>\uf0e7 medium</text></b>");

    // Dim role brightens to bold text on hover.
    expect(renderEffort("dim", "effort")).toContain("<b><text>\uf0e7 medium</text></b>");

    // Non-dim role (e.g. warning) keeps its configured role + bold on hover.
    expect(renderEffort("warning", "effort")).toContain("<b><warning>\uf0e7 medium</warning></b>");
  });
});

describe("createFooter mouse, dispose, and PR_COMMAND lifecycle", () => {
  const makeBus = () => {
    const handlers = new Map<string, ((event: unknown, ctx: ExtensionContext) => unknown)[]>();
    const pi = {
      on: (event: string, fn: (event: unknown, ctx: ExtensionContext) => unknown) => {
        handlers.set(event, [...(handlers.get(event) ?? []), fn]);
      },
      getThinkingLevel: () => "medium",
      events: { on: () => {}, emit: () => {} },
    } as unknown as ExtensionAPI;
    const emit = (event: string, payload: unknown, ctx: ExtensionContext) => {
      for (const fn of handlers.get(event) ?? []) fn(payload, ctx);
    };
    return { pi, emit };
  };

  it("handles mouse hover and clicks, and clears hover timer + regions on unmount dispose()", async () => {
    vi.useFakeTimers();
    const { pi, emit } = makeBus();
    const state = createState();
    const git: Git = {
      view: () => null,
      openChecks: vi.fn(async () => {}),
      schedule: vi.fn(),
      startPolling: vi.fn(),
      markPrDirty: vi.fn(),
      start: vi.fn(),
      dispose: vi.fn(),
    };
    const openModel = vi.fn();
    createFooter(
      pi,
      state,
      git,
      emptyStats,
      NEUTRAL,
      { model: openModel },
      {
        ...emptyReadings,
        border: () => ({ percent: undefined, window: 0, meters: [], drew: () => {} }),
        reset: () => {},
      },
    );

    const { ctx, getMounted } = makeCtx({
      model: { provider: "anthropic", id: "sonnet", name: "Sonnet", reasoning: false },
    });
    state.ctx = ctx;
    state.live = true;
    emit("session_start", {}, ctx);

    const mounted = getMounted()!;
    mounted.render(100);

    // Moving onto the model region lights hover; clicking invokes the action with click anchor.
    mounted.handleMouse!({ type: "move", x: 3, y: 0, button: "none", width: 100 } as TuiMouseEvent);
    expect(state.hover).toBe("model");

    // Modified clicks are ignored.
    expect(
      mounted.handleMouse!({
        type: "click",
        button: "left",
        x: 3,
        y: 0,
        ctrl: true,
        width: 100,
      } as TuiMouseEvent),
    ).toBeUndefined();

    // Plain left click invokes the action.
    expect(
      mounted.handleMouse!({
        type: "click",
        button: "left",
        x: 3,
        y: 0,
        width: 100,
      } as TuiMouseEvent),
    ).toEqual({ handled: true });
    await Promise.resolve();
    expect(openModel).toHaveBeenCalledWith(ctx, { column: 3, columns: 100 });

    // Unmount dispose clears hover immediately (and its timer), resets regions, and disposes git.
    mounted.dispose!();
    expect(state.hover).toBeUndefined();
    expect(git.dispose).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HOVER_MS + 100);
    // Regions were cleared, so clicking where the model was does nothing.
    expect(
      mounted.handleMouse!({
        type: "click",
        button: "left",
        x: 3,
        y: 0,
        width: 100,
      } as TuiMouseEvent),
    ).toBeUndefined();
  });

  it("marks PR dirty on PR_COMMAND tool_result only in live sessions, and never runs git in headless sessions", () => {
    const { pi, emit } = makeBus();
    const state = createState();
    const git: Git = {
      view: () => null,
      openChecks: vi.fn(async () => {}),
      schedule: vi.fn(),
      startPolling: vi.fn(),
      markPrDirty: vi.fn(),
      start: vi.fn(),
      dispose: vi.fn(),
    };
    createFooter(
      pi,
      state,
      git,
      emptyStats,
      NEUTRAL,
      {},
      {
        ...emptyReadings,
        border: () => ({ percent: undefined, window: 0, meters: [], drew: () => {} }),
        reset: () => {},
      },
    );

    const { ctx, setFooter } = makeCtx({ mode: "print", hasUI: false });
    state.ctx = ctx;
    state.live = false;
    emit("session_start", {}, ctx);
    emit("tool_result", { toolName: "bash", input: { command: "git push origin HEAD" } }, ctx);
    emit("tool_execution_end", {}, ctx);
    emit("turn_end", {}, ctx);
    emit("agent_end", {}, ctx);

    expect(setFooter).not.toHaveBeenCalled();
    expect(git.start).not.toHaveBeenCalled();
    expect(git.schedule).not.toHaveBeenCalled();
    expect(git.markPrDirty).not.toHaveBeenCalled();

    // Once live, a PR command marks PR dirty and turn_end schedules git.
    state.live = true;
    emit("tool_result", { toolName: "bash", input: { command: "gh pr create --fill" } }, ctx);
    emit("turn_end", {}, ctx);
    expect(git.markPrDirty).toHaveBeenCalledTimes(1);
    expect(git.schedule).toHaveBeenCalledTimes(1);
  });

  it("wires headless footer(pi) without mounting UI", () => {
    const { pi, emit } = makeBus();
    footer(pi);
    const { ctx, setFooter } = makeCtx({ mode: "rpc", hasUI: false });
    emit("session_start", {}, ctx);
    emit("turn_end", {}, ctx);
    emit("tool_execution_end", {}, ctx);
    emit("tool_result", { toolName: "bash", input: { command: "git push" } }, ctx);
    expect(setFooter).not.toHaveBeenCalled();
  });
});
