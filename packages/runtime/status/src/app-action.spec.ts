import { describe, expect, it, vi } from "vitest";
import { appActionFor } from "./app-action.ts";

const ctx = () => {
  const notify = vi.fn();
  return { notify, ctx: { ui: { notify } } };
};

describe("appActionFor", () => {
  it("runs the handler it finds and says nothing", () => {
    const handler = vi.fn();
    const find = vi.fn((id: string) => (id === "app.x" ? handler : undefined));
    const { notify, ctx: c } = ctx();
    appActionFor(find, "chrome")("app.x", "press ctrl+x")(c);
    expect(find).toHaveBeenCalledWith("app.x");
    expect(handler).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it("says what to press, behind the plugin's prefix, when there is no handler", () => {
    const { notify, ctx: c } = ctx();
    appActionFor(() => undefined, "footer")("app.x", "press ctrl+l")(c);
    expect(notify).toHaveBeenCalledWith("footer: press ctrl+l", "info");
  });
});
