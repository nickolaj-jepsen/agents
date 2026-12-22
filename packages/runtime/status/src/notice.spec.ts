import { describe, expect, it } from "vitest";
import { noticePart } from "./notice.ts";

describe("a plugin's notice in the footer", () => {
  it("is a control of its own, in its role", () => {
    expect(noticePart("docfix", { text: "docs 3", role: "warning" })).toEqual({
      id: "notice:docfix",
      text: "docs 3",
      role: "warning",
      action: "notice:docfix",
    });
  });

  it("is one plain line, and dim in a role it does not know", () => {
    expect(noticePart("x", { text: "a\u001b[31mb\nc", role: "plan" })).toMatchObject({
      text: expect.not.stringMatching(/[\u001b\n]/),
      role: "dim",
    });
  });

  it("is nothing for a value that says nothing", () => {
    for (const value of [undefined, null, "docs 3", {}, { text: 3 }, { text: "", role: "dim" }])
      expect(noticePart("x", value)).toBeUndefined();
  });
});
