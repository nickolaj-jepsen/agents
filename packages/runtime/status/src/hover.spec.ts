import { describe, expect, it, vi } from "vitest";
import { HOVER_MS, hoverSetter, type Hovering } from "./hover.ts";

const setup = () => {
  const pending: { fn: () => void; ms: number; cleared: boolean; unref: () => void }[] = [];
  const timers = {
    setTimeout: (fn: () => void, ms: number) => {
      const t = { fn, ms, cleared: false, unref: vi.fn() };
      pending.push(t);
      return t;
    },
    clearTimeout: (t: unknown) => {
      (t as { cleared: boolean }).cleared = true;
    },
  };
  const render = vi.fn();
  const state: Hovering = { hover: undefined, tui: { requestRender: render } };
  return { pending, render, state, setHover: hoverSetter(state, timers) };
};

describe("hoverSetter", () => {
  it("sets the hover, renders once and arms an unref'd lapse of HOVER_MS", () => {
    const { pending, render, state, setHover } = setup();
    setHover("a");
    expect(state.hover).toBe("a");
    expect(render).toHaveBeenCalledTimes(1);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.ms).toBe(HOVER_MS);
    expect(pending[0]?.unref).toHaveBeenCalled();
  });

  it("lapses to no hover and renders again when the timer fires", () => {
    const { pending, render, state, setHover } = setup();
    setHover("a");
    pending[0]?.fn();
    expect(state.hover).toBeUndefined();
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("restarts the timer on every move, and does not render for the same group", () => {
    const { pending, render, setHover } = setup();
    setHover("a");
    setHover("a");
    expect(render).toHaveBeenCalledTimes(1);
    expect(pending[0]?.cleared).toBe(true);
    expect(pending).toHaveLength(2);
  });

  it("clears the timer when the hover is cleared and arms none", () => {
    const { pending, state, setHover } = setup();
    setHover("a");
    setHover(undefined);
    expect(state.hover).toBeUndefined();
    expect(pending[0]?.cleared).toBe(true);
    expect(pending).toHaveLength(1);
  });

  it("copes with no screen yet", () => {
    const state: Hovering = { hover: undefined, tui: undefined };
    const setHover = hoverSetter(state, {
      setTimeout: () => ({}),
      clearTimeout: () => {},
    });
    setHover("a");
    expect(state.hover).toBe("a");
  });
});
