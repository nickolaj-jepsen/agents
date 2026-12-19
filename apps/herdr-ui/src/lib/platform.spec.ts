// What differs on Windows: paths, WSL distributions as machines, the URLs files open by, and the
// machine the work is on when it is not this computer.
import { describe, expect, test } from "vitest";
import {
  addDistro,
  baseOf,
  codeUrl,
  dirOf,
  distroOf,
  distrosIn,
  explorerPath,
  newDistros,
  programOf,
  shortHome,
  tilde,
  within,
} from "../shared/platform.js";
import { editOf } from "../mods/notes/edit.pure.js";
import { targetsOf } from "../mods/notes/paste.pure.js";
import { followOf } from "../mods/notes/work.js";
import { liveTunnel, tunnelArgv } from "../mods/open-in/tunnel-plan.js";
import { agentCalls } from "../mods/workqueue/queue.js";

const via = (target: string) => ({ name: "wsl", via: true, target });

describe("paths", () => {
  test("a Windows path is cut at either slash, and a Linux name keeps its backslash", () => {
    expect(baseOf("C:\\Users\\me\\dev\\app\\")).toBe("app");
    expect(baseOf("C:/Users/me/dev/app")).toBe("app");
    expect(baseOf("/home/me/odd\\name")).toBe("odd\\name");
    expect(baseOf(null)).toBe("");
    expect(dirOf("C:\\Users\\me\\app")).toBe("C:\\Users\\me");
    expect(dirOf("/home/me/app")).toBe("/home/me");
  });

  test("within compares whole names, and Windows ones without case or kind of slash", () => {
    expect(within("C:\\Dev\\App\\src", "c:/dev/app")).toBe(true);
    expect(within("C:\\dev\\app2", "C:/dev/app")).toBe(false);
    expect(within("/a/b", "/a/b")).toBe(true);
    expect(within("/a/bc", "/a/b")).toBe(false);
    expect(within("/A/b", "/a")).toBe(false);
    expect(within(undefined, "/a")).toBe(false);
  });

  test("the home folder is a tilde, and one that only starts like it is not", () => {
    expect(tilde("C:\\Users\\me\\dev", "C:\\Users\\me")).toBe("~/dev");
    expect(tilde("/home/me", "/home/me")).toBe("~");
    expect(tilde("/home/me2/x", "/home/me")).toBe("/home/me2/x");
    expect(tilde("/x", null)).toBe("/x");
  });

  test("another machine's home folder is a tilde too, whichever system it has", () => {
    expect(shortHome("/home/me/dev")).toBe("~/dev");
    expect(shortHome("/Users/me")).toBe("~");
    expect(shortHome("C:\\Users\\me\\Documents")).toBe("~/Documents");
    expect(shortHome("/srv/home/me")).toBe("/srv/home/me");
  });

  test("a program is named without its folder and .exe", () => {
    expect(programOf("C:\\Windows\\System32\\OpenSSH\\ssh.exe")).toBe("ssh");
    expect(programOf("ssh.exe")).toBe("ssh");
    expect(programOf("/usr/bin/ssh")).toBe("ssh");
  });
});

describe("WSL", () => {
  test("a machine reached through wsl.exe is its distribution", () => {
    expect(distroOf(via("wsl.exe -d NixOS -e sh -c"))).toBe("NixOS");
    expect(
      distroOf(via('"C:\\Program Files\\WSL\\wsl.exe" --distribution Ubuntu-24.04 -e sh -c')),
    ).toBe("Ubuntu-24.04");
    expect(distroOf(via("C:\\Windows\\System32\\wsl.exe -d Debian -e sh -c"))).toBe("Debian");
  });

  test("no other machine is one", () => {
    expect(distroOf({ name: "box", via: false, target: "wsl.exe -d NixOS" })).toBeUndefined();
    expect(distroOf(via("ssh -p 22 wsl -d NixOS"))).toBeUndefined();
    expect(distroOf(via("notwsl.exe -d NixOS"))).toBeUndefined();
    expect(distroOf(undefined)).toBeUndefined();
  });

  test("the list is read as wsl.exe prints it, without Docker's", () => {
    expect(distrosIn("\uFEFFNixOS\r\nUbuntu-24.04\r\ndocker-desktop\r\n\r\n")).toEqual([
      "NixOS",
      "Ubuntu-24.04",
    ]);
    expect(distrosIn("N\0i\0x\0O\0S\0")).toEqual(["NixOS"]);
    expect(distrosIn("bad name & calc\n")).toEqual([]);
  });

  test("only a distribution that is no machine yet is offered, under a free name", () => {
    const machines = [via("wsl.exe -d nixos -e sh -c")];
    expect(newDistros("NixOS\nUbuntu", machines)).toEqual(["Ubuntu"]);
    expect(addDistro("NixOS", [])).toEqual([
      "machine",
      "add",
      "--json",
      "--via",
      "wsl.exe -d NixOS -e sh -c",
      "--name",
      "wsl",
    ]);
    expect(addDistro("Ubuntu", machines).at(-1)).toBe("wsl-ubuntu");
  });
});

describe("handing a file to Windows", () => {
  test("VS Code gets a URL whose path can't end early", () => {
    expect(codeUrl({ path: "/home/me/a b#1?.ts", distro: "NixOS", line: 12 })).toBe(
      "vscode://vscode-remote/wsl+NixOS/home/me/a%20b%231%3F.ts:12",
    );
    expect(codeUrl({ path: "/srv/app", host: "me@box", folder: true })).toBe(
      "vscode://vscode-remote/ssh-remote+me@box/srv/app",
    );
    expect(codeUrl({ path: "C:\\dev\\x y", folder: true })).toBe("vscode://file/C:/dev/x%20y");
  });

  test("a remote file with no line still reads as a file", () => {
    expect(codeUrl({ path: "/a/Makefile", distro: "NixOS" })).toMatch(/\/a\/Makefile:1$/);
  });

  test("Explorer reaches a distribution through its share", () => {
    expect(explorerPath("/home/me/dev", "NixOS")).toBe("\\\\wsl.localhost\\NixOS\\home\\me\\dev");
    expect(explorerPath("C:/dev/app")).toBe("C:\\dev\\app");
  });
});

describe("an edit sent to another machine", () => {
  const apply = (before: string, after: string) => {
    const edit = editOf(before, after);
    if (!edit) return undefined;
    expect(before.split(edit.old)).toHaveLength(2);
    return before.split(edit.old).join(edit.new);
  };

  test("makes the new text, from one place in the old one", () => {
    for (const [before, after] of [
      ["a\nb\nc\n", "a\nX\nc\n"],
      ["x\nx\nx\n", "x\nx\ny\nx\n"],
      ["a\nb\n", "a\nb\nc\n"],
      ["a\nb\nc", "a\nc"],
      ["same\nsame\n", "same\n"],
    ] as const)
      expect(apply(before, after)).toBe(after);
  });

  test("nothing to change, an empty file, and one too long are no edit", () => {
    expect(editOf("a", "a")).toBeUndefined();
    expect(editOf("", "a")).toBeUndefined();
    expect(editOf("a\n", "b".repeat(30_000))).toBeUndefined();
  });
});

describe("work on a machine that is not this computer", () => {
  const space = (id: string, machine: string | null, active = false) => ({
    id,
    machine,
    active,
    name: id,
    folder: "/w",
    tabs: [{ id: `t-${id}` }],
  });
  const pane = (id: string) => ({
    tab: `t-${id}`,
    pane: `p-${id}`,
    terminal: `k-${id}`,
    cwd: "/w",
  });

  test("a folder there is the notes' own, and this computer's is not", () => {
    const there = { spaces: [space("a", "wsl", true)], notesOn: "wsl" };
    const here = { spaces: [space("a", null, true)], notesOn: "wsl" };
    expect(followOf(there).machine).toBeNull();
    expect(followOf(here).machine).toBe("this computer");
    expect(followOf({ ...there, notesOn: undefined }).machine).toBe("wsl");
  });

  test("a note is pasted into a terminal of that machine only", () => {
    const world = {
      spaces: [space("a", null, true), space("b", "wsl")],
      panes: [pane("a"), pane("b")],
      focused: null,
    };
    expect(targetsOf({ ...world, notesOn: "wsl" }).target).toBeNull();
    expect(targetsOf({ ...world, notesOn: "wsl" }).others.map((t) => t.terminal)).toEqual(["k-b"]);
    expect(targetsOf(world).target?.terminal).toBe("k-a");
  });

  test("a card's agent starts there when it needs a new space", () => {
    const card = { folder: "/w", name: "Claude", argv: ["claude"], task: "go", focus: true };
    expect(agentCalls({ ...card, at: undefined, machine: "wsl" })).toEqual([
      ["space.new", { folder: "/w", argv: ["claude"], task: "go", machine: "wsl" }],
    ]);
  });

  test("a tunnel is found again when Windows names ssh by its path", () => {
    const argv = tunnelArgv(5173, 5173, "box");
    const shown = ["C:\\Windows\\System32\\OpenSSH\\ssh.exe", ...argv.slice(1)];
    const terminals = [{ address: "t1", state: "live", foreground: { argv: shown } }];
    expect(liveTunnel(terminals, "box", 5173)).toEqual({ address: "t1", local: 5173 });
  });
});
