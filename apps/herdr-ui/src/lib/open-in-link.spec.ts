import { describe, expect, test } from "vitest";
import { readConfig } from "../mods/open-in/launch.js";
import { hostOf, openArgv } from "../mods/open-in/link-plan.js";

// A Ctrl-click on a file link: the link is text a program printed, so it must end as one argument
// of the app table's command, or as no handling at all.

type Click = Parameters<typeof openArgv>[0];
type Options = { host?: string; isDir?: boolean };
type Result = { argv?: string[]; cwd?: string; decline?: string };
const open = (click: Click, options?: Options) =>
  openArgv(click, apps, installed, options) as Result;

const apps = readConfig(undefined, "linux").apps;
const installed = {
  commands: new Map([
    ["code", "/bin/code"],
    ["zeditor", "/bin/zeditor"],
  ]),
  paths: new Set<string>(),
};
// The person's own table: one editor, with a line.
const mine = readConfig(
  JSON.stringify({ apps: [{ id: "ed", command: "/bin/ed", file: ["--at", "{file}:{line}"] }] }),
  "linux",
).apps;

const local = (path: string | null, extra: Record<string, unknown> = {}, raw = path ?? ""): Click =>
  ({
    link: { kind: "file", raw, path, ...extra },
    source: { terminal: "t", machine: null, cwd: "/work/repo", pane: null, tab: null, space: null },
  }) as Click;
const remote = (raw: string, extra: Record<string, unknown> = {}): Click =>
  ({
    link: { kind: "file", raw, path: null, ...extra },
    source: { terminal: "t", machine: "box", cwd: "/srv/app", pane: null, tab: null, space: null },
  }) as Click;

describe("a local file", () => {
  test("opens at its line in the app the table picks", () => {
    expect(open(local("/work/repo/file.ts", { line: 12 }, "/work/repo/file.ts:12"))).toEqual({
      argv: ["/bin/code", "--reuse-window", "--goto", "/work/repo/file.ts:12"],
      cwd: "/work/repo",
    });
  });

  test("the person's table wins, and no line leaves the path bare", () => {
    const r = openArgv(local("/a/b.ts"), mine, {
      commands: new Map([["/bin/ed", "/bin/ed"]]),
      paths: new Set(),
    });
    expect((r as Result).argv).toEqual(["/bin/ed", "--at", "/a/b.ts"]);
  });

  test("a relative path is taken from the terminal's folder", () => {
    expect(open(local("src/x.ts", { line: 3 })).argv?.at(-1)).toBe("/work/repo/src/x.ts:3");
  });

  test("a url, a picture, a PDF and a folder are left to Herdr", () => {
    expect(
      open({ link: { kind: "url", raw: "http://x", url: "http://x" }, source: local("/x").source }),
    ).toHaveProperty("decline");
    expect(open(local("/a/shot.PNG"))).toHaveProperty("decline");
    expect(open(local("/a/doc.pdf", { line: 2 }))).toHaveProperty("decline");
    expect(open(local("/a/dir"), { isDir: true })).toHaveProperty("decline");
    expect(open(local("/a/dir/"))).toHaveProperty("decline");
  });

  test("no app that takes a file is a decline", () => {
    const r = openArgv(local("/a/b.ts"), apps, { commands: new Map(), paths: new Set() });
    expect(r).toHaveProperty("decline");
  });
});

describe("what a program printed", () => {
  const nasty = [
    "-rf",
    "--goto=evil",
    "-",
    "/a/with space.ts",
    "/a/it's.ts",
    '/a/say "hi".ts',
    "/a/a;rm -rf ~.ts",
    "/a/$(touch pwned).ts",
    "/a/`id`.ts",
    "/a/a|b&c.ts",
    "/a/$(touch x)",
    "/a/it's",
    '/a/"q"',
    "/a/x;y",
    "/a/../../etc/passwd",
    "ssh://evil/x",
    "user@host:/x",
  ];
  test.each(nasty)("%s is one argument of the table's command, or nothing", (path) => {
    const r = open(local(path, { line: 4 }));
    if (r.argv) {
      expect(r.argv[0]).toBe("/bin/code");
      expect(r.argv).toHaveLength(4);
      expect(r.argv.slice(0, 3)).toEqual(["/bin/code", "--reuse-window", "--goto"]);
      // The path is the end of the last argument, which does not start with a dash.
      expect(r.argv[3]).not.toMatch(/^-/);
      expect(r.argv[3]).toBe(`${path.startsWith("/") ? path : `/work/repo/${path}`}:4`);
    } else expect(r).toHaveProperty("decline");
  });

  test("a path in the middle of an argument stays inside that one argument", () => {
    const mid = readConfig(
      JSON.stringify({
        apps: [{ id: "ed", command: "/bin/ed", file: ["--goto={file}:{line}"] }],
      }),
      "linux",
    ).apps;
    const r = openArgv(local("/a/$(touch x);'\" y.ts", { line: 3 }), mid, {
      commands: new Map([["/bin/ed", "/bin/ed"]]),
      paths: new Set(),
    }) as Result;
    expect(r.argv).toEqual(["/bin/ed", "--goto=/a/$(touch x);'\" y.ts:3"]);
  });

  test("a local line that is a string is dropped", () => {
    expect(open(local("/a/b.ts", { line: "12abc" })).argv?.at(-1)).toBe("/a/b.ts");
  });

  test("a path that starts with a dash never reaches an editor as an option", () => {
    const r = open(local("-x.ts", { line: 1 }));
    expect(r.argv?.at(-1)).toBe("/work/repo/-x.ts:1");
    // With no folder to place it in, it is declined.
    const bare = local("-x.ts");
    (bare.source as { cwd: string | null }).cwd = null;
    expect(open(bare)).toHaveProperty("decline");
  });

  test("a newline or another control character is a decline", () => {
    expect(open(local("/a/b\nc.ts"))).toHaveProperty("decline");
    expect(open(local("/a/b\u0000c.ts"))).toHaveProperty("decline");
    expect(open(remote("/a/b\nc.ts"), { host: "box" })).toHaveProperty("decline");
  });

  test("a suffix that is not a number is part of the name, not a line", () => {
    const r = open(remote("/srv/app/f.ts:abc"), { host: "box" });
    expect(r.argv).toEqual(["/bin/zeditor", "ssh://box/srv/app/f.ts:abc"]);
    expect(open(remote("/srv/app/f.ts:0"), { host: "box" }).argv?.at(-1)).toBe(
      "ssh://box/srv/app/f.ts",
    );
    expect(open(remote("/srv/app/f.ts:99999999999"), { host: "box" }).argv).toHaveLength(2);
  });

  test("a line from Herdr that is not a positive whole number is dropped", () => {
    expect(open(local("/a/b.ts", { line: -3 })).argv?.at(-1)).toBe("/a/b.ts");
    expect(open(local("/a/b.ts", { line: 1.5 })).argv?.at(-1)).toBe("/a/b.ts");
  });
});

describe("a file on another machine", () => {
  test("opens in Zed over ssh, at its line", () => {
    expect(open(remote("/srv/app/f.ts:12:3"), { host: "box" })).toEqual({
      argv: ["/bin/zeditor", "ssh://box/srv/app/f.ts:12"],
      cwd: "/",
    });
  });

  test("a relative path and a file: link are made absolute", () => {
    expect(open(remote("src/f.ts:7"), { host: "box" }).argv?.at(-1)).toBe(
      "ssh://box/srv/app/src/f.ts:7",
    );
    expect(open(remote("file:///srv/a%20b.ts"), { host: "box" }).argv?.at(-1)).toBe(
      "ssh://box/srv/a b.ts",
    );
  });

  test("with no ssh name, or no Zed, it is left to Herdr", () => {
    expect(open(remote("/srv/app/f.ts"))).toHaveProperty("decline");
    const r = openArgv(
      remote("/srv/app/f.ts"),
      apps,
      { commands: new Map(), paths: new Set() },
      { host: "box" },
    );
    expect(r).toHaveProperty("decline");
  });

  test("an image and a folder on it are declined too", () => {
    expect(open(remote("/srv/a.pdf"), { host: "box" })).toHaveProperty("decline");
    expect(open(remote("/srv/dir/"), { host: "box" })).toHaveProperty("decline");
    expect(open(remote("/srv/dir"), { host: "box", isDir: true })).toHaveProperty("decline");
  });
});

describe("a remote line and a path a URL would read differently", () => {
  const at = (c: Click) => open(c, { host: "box" });
  test("the line Herdr parsed wins, and its suffix is cut from the path", () => {
    expect(at(remote("/srv/app/f.ts:5-12", { line: 5 })).argv?.at(-1)).toBe(
      "ssh://box/srv/app/f.ts:5",
    );
    expect(at(remote("/srv/app/f.ts#L5", { line: 5 })).argv?.at(-1)).toBe(
      "ssh://box/srv/app/f.ts:5",
    );
  });
  test.each([
    "/srv/a#b.ts",
    "/srv/a?b.ts",
    "/srv/a%2Fb.ts",
    "file:///srv/a%23b.ts",
    "file:///srv/a%3Fb.ts",
    "file:///srv/a%2525b.ts",
  ])("%s is declined", (raw) => expect(at(remote(raw))).toHaveProperty("decline"));
  test("a file: link with an encoded newline is declined", () => {
    expect(at(remote("file:///srv/a%0Ab.ts"))).toHaveProperty("decline");
  });
  test("link text that reads as another host stays in the path", () => {
    expect(at(remote("ssh://evil/x")).argv?.at(-1)).toBe("ssh://box/srv/app/ssh://evil/x");
    expect(at(remote("user@host:/x")).argv?.at(-1)).toBe("ssh://box/srv/app/user@host:/x");
  });
});

describe("the ssh name of a machine", () => {
  const machines = [
    { name: "box", target: "me@box.lan" },
    { name: "odd", host: "-oProxyCommand=x" },
  ];
  test("is its host or target", () => {
    expect(hostOf(machines, "box")).toBe("me@box.lan");
  });
  test("is never an option, and a name with no entry is used as it is", () => {
    expect(hostOf(machines, "odd")).toBeUndefined();
    expect(hostOf([], "plain")).toBe("plain");
    expect(hostOf([], "a b")).toBeUndefined();
    for (const odd of [undefined, null, {}, "box", 3])
      expect(hostOf(odd as never, "box")).toBeUndefined();
    expect(hostOf([null, 1] as never, "box")).toBe("box");
  });
});
