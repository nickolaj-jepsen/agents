import { describe, expect, it } from "vitest";

import { base64, body, mac, sequence, unreportable } from "./report.ts";

// The specification's own examples: each mac is the real hash for its report under this token.
const TOKEN = "dummy-token-replace-me";
const AT = { pid: 74877, time: 1795543200 };

describe("the report's bytes, against the specification's examples", () => {
  it("reports Neovim's session file", async () => {
    const command = {
      argv: ["nvim", "-S", "/home/user/.local/state/nvim/sessions/8f2c1d.vim"],
    };
    expect(body(AT, command)).toBe(
      "pid=74877:time=1795543200:argv=bnZpbQ==,LVM=,L2hvbWUvdXNlci8ubG9jYWwvc3RhdGUvbnZpbS9zZXNzaW9ucy84ZjJjMWQudmlt",
    );
    expect(await sequence(AT, command, TOKEN)).toBe(
      "\x1b]7577;pid=74877:time=1795543200:argv=bnZpbQ==,LVM=,L2hvbWUvdXNlci8ubG9jYWwvc3RhdGUvbnZpbS9zZXNzaW9ucy84ZjJjMWQudmlt:mac=9dbb99bfb856749a87563839d7ce9062818d78cf25909db93f309e0cd3b1909b\x1b\\",
    );
  });

  it("clears the record", async () => {
    expect(body(AT, "clear")).toBe("pid=74877:time=1795543200:clear=1");
    expect(await mac(body(AT, "clear"), TOKEN)).toBe(
      "c30603369f98fef581a4098be889175b0c74f0641e49f8b25f4326cb38f97c93",
    );
  });

  it("reports lazygit with the directory to resume it in", async () => {
    const reportBody = body(AT, { argv: ["lazygit"], cwd: "/home/user/src/project" });
    expect(reportBody).toBe(
      "pid=74877:time=1795543200:argv=bGF6eWdpdA==:cwd=L2hvbWUvdXNlci9zcmMvcHJvamVjdA==",
    );
    expect(await mac(reportBody, TOKEN)).toBe(
      "35cb909805c380336efd3689a125acc774a9dec8422a1d21492ebec06ca758e1",
    );
  });

  it("reports the wrapper's command", async () => {
    const reportBody = body(
      { pid: 90412, time: 1795543200 },
      { argv: ["resume-wrap", "ssh", "devbox"] },
    );
    expect(await mac(reportBody, TOKEN)).toBe(
      "e76149d0ba54a83570ffab0583867dacdfa23928ba9d18604f0badea88b62b65",
    );
  });
});

describe("base64", () => {
  it("pads, and encodes text as UTF-8", () => {
    expect(base64("")).toBe("");
    expect(base64("a")).toBe("YQ==");
    expect(base64("ab")).toBe("YWI=");
    expect(base64("abc")).toBe("YWJj");
    expect(base64("日本語 ✓")).toBe(Buffer.from("日本語 ✓", "utf8").toString("base64"));
  });

  it("keeps an empty argument as an empty element", () => {
    expect(body(AT, { argv: ["claude", "--tools", ""] })).toBe(
      "pid=74877:time=1795543200:argv=Y2xhdWRl,LS10b29scw==,",
    );
  });
});

describe("what the protocol cannot carry", () => {
  it("takes a command name or an absolute path as the program", () => {
    expect(unreportable({ argv: ["claude"] })).toBeUndefined();
    expect(unreportable({ argv: ["/usr/bin/claude"] })).toBeUndefined();
    expect(unreportable({ argv: [] })).toMatch(/no command/);
    expect(unreportable({ argv: ["./claude"] })).toMatch(/neither/);
    expect(unreportable({ argv: ["bin/claude"] })).toMatch(/neither/);
    expect(unreportable({ argv: ["-claude"] })).toMatch(/neither/);
    expect(unreportable({ argv: ["C:claude"] })).toMatch(/neither/);
    expect(unreportable({ argv: [""] })).toMatch(/neither/);
    expect(unreportable({ argv: ["."] })).toMatch(/neither/);
    expect(unreportable({ argv: [".."] })).toMatch(/neither/);
  });

  it("refuses a control character, a lone surrogate and a relative directory", () => {
    expect(unreportable({ argv: ["claude", "two\nlines"] })).toMatch(/control/);
    expect(unreportable({ argv: ["claude", "bell\u0007"] })).toMatch(/control/);
    expect(unreportable({ argv: ["claude", "c1\u0085"] })).toMatch(/control/);
    expect(unreportable({ argv: ["claude", "half\uD83D"] })).toMatch(/control/);
    expect(unreportable({ argv: ["claude", "whole 🙂"] })).toBeUndefined();
    expect(unreportable({ argv: ["claude"], cwd: "project" })).toMatch(/absolute/);
    expect(unreportable({ argv: ["claude"], cwd: "/home/user/project" })).toBeUndefined();
  });

  it("refuses more arguments than every terminal has to take", () => {
    expect(unreportable({ argv: Array<string>(64).fill("a") })).toBeUndefined();
    expect(unreportable({ argv: Array<string>(65).fill("a") })).toMatch(/64/);
  });

  it("refuses a command whose report would pass the length every terminal has to take", async () => {
    const long = { argv: ["claude", "--append-system-prompt", "x".repeat(1500)] };
    expect(unreportable(long)).toMatch(/longer/);
    const short = { argv: ["claude", "--append-system-prompt", "x".repeat(1300)], cwd: "/p" };
    expect(unreportable(short)).toBeUndefined();
    expect(
      (await sequence({ pid: 4_194_304, time: 1795543200 }, short, TOKEN)).length,
    ).toBeLessThanOrEqual(2048);
  });
});
