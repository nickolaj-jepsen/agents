import { describe, expect, test } from "vitest";
import { readConfig } from "@agents/launch/apps.ts";
import {
  browserArgv,
  liveTunnel,
  localPorts,
  loopback,
  throughTunnel,
  tunnelArgv,
  tunnelCall,
  tunnelName,
  tunnelPlan,
  tunnelState,
  tunnelVerdict,
} from "../mods/open-in/tunnel-plan.js";

// A Ctrl-click on a `localhost` link printed on another machine gets an ssh tunnel from this one.
// The link is text a program printed: only its checked port may reach ssh, and the host is the
// clicked terminal's machine, whatever the link says.

type Click = Parameters<typeof tunnelPlan>[0];
type Plan = { host?: string; port?: number; url?: unknown; decline?: string };

const machines = [
  { name: "box", target: "me@box.lan" },
  { name: "odd", host: "-oProxyCommand=x" },
];
const click = (url: string, machine: string | null = "box"): Click =>
  ({
    link: { kind: "url", raw: url, url },
    source: { terminal: "t", machine, cwd: "/srv", pane: null, tab: null, space: null },
  }) as Click;
const plan = (url: string, machine?: string | null) =>
  tunnelPlan(click(url, machine), machines) as Plan;

describe("which URLs count as localhost", () => {
  test.each([
    ["http://localhost:3000", "http", "localhost", 3000, ""],
    ["http://localhost:3000/", "http", "localhost", 3000, "/"],
    ["https://localhost:8443/app?x=1#top", "https", "localhost", 8443, "/app?x=1#top"],
    ["http://127.0.0.1:5173/src/main.ts", "http", "127.0.0.1", 5173, "/src/main.ts"],
    ["http://[::1]:8080/", "http", "[::1]", 8080, "/"],
    ["HTTP://LOCALHOST:3000/Path", "http", "localhost", 3000, "/Path"],
  ])("%s", (url, scheme, name, port, rest) => {
    expect(loopback(url)).toEqual({ scheme, name, port, rest });
  });

  test.each([
    "http://localhost.evil.com:3000/",
    "http://localhost:3000@evil.com/",
    "http://user@localhost:3000/",
    "http://user:pw@localhost:3000/",
    "http://evil.com:3000/localhost:3000",
    "http://127.0.0.2:3000/",
    "http://127.1:3000/",
    "http://0.0.0.0:3000/",
    "http://[::2]:3000/",
    "http://localhost%2eevil.com:3000/",
    "http://localhost%3A3000/",
    "http://localhost:3000\\@evil.com/",
    "ftp://localhost:21/",
    "file://localhost/etc/passwd",
    "ws://localhost:3000/",
    "http://localhost:3000/ -oProxyCommand=x",
    "http://localhost:3000/\nx",
    " http://localhost:3000/",
    "http://localhost:3000/a\tb",
    "http://localhost:3000/?q=a\rb",
    "http://localhost:3000/a\\b",
  ])("%j is declined", (url) => {
    expect(loopback(url)).toHaveProperty("decline");
  });

  test("a URL with no port is declined: there is no default to guess", () => {
    for (const url of [
      "http://localhost",
      "http://localhost/",
      "https://127.0.0.1/x",
      "http://localhost:/",
    ])
      expect(loopback(url)).toHaveProperty("decline");
  });

  test.each([
    "0",
    "65536",
    "99999",
    "03000",
    "-1",
    "+80",
    "3000.0",
    "1e3",
    " 80",
    "0x50",
    "%33000",
    "-oX",
  ])("port %j is declined", (port) => {
    expect(loopback(`http://localhost:${port}/`)).toHaveProperty("decline");
  });

  test("ports 1 and 65535 are whole numbers in range", () => {
    expect(loopback("http://localhost:1/")).toHaveProperty("port", 1);
    expect(loopback("http://localhost:65535/")).toHaveProperty("port", 65535);
  });
});

describe("whose tunnel it is", () => {
  test("a local terminal's link is declined, so Herdr opens it as before", () => {
    expect(plan("http://localhost:3000/", null)).toHaveProperty("decline");
  });

  test("a file link is not this rule's", () => {
    const file = { ...click("x"), link: { kind: "file", raw: "/x", path: null } } as Click;
    expect(tunnelPlan(file, machines)).toHaveProperty("decline");
  });

  test("the host is the clicked terminal's machine", () => {
    expect(plan("http://localhost:3000/")).toMatchObject({ host: "me@box.lan", port: 3000 });
    expect(tunnelPlan(click("http://localhost:3000/", "vps"), [])).toMatchObject({ host: "vps" });
  });

  test.each([
    "http://localhost:3000/@evil.com",
    "http://localhost:3000/?host=evil.com",
    "http://localhost:3000/#me@evil.com",
    "http://localhost:3000/-oProxyCommand=touch%20x",
    "http://localhost:3000/%40evil.com%20-oProxyCommand=x",
  ])("%s: never from the link", (url) => {
    const p = plan(url);
    expect(p.host).toBe("me@box.lan");
    const argv = tunnelArgv(4000, p.port!, p.host!);
    expect(argv).toEqual([
      "ssh",
      "-N",
      "-o",
      "ExitOnForwardFailure=yes",
      "-L",
      "4000:localhost:3000",
      "me@box.lan",
    ]);
  });

  test("a machine whose ssh name reads as an option, or holds a space, is declined", () => {
    expect(plan("http://localhost:3000/", "odd")).toHaveProperty("decline");
    expect(tunnelPlan(click("http://localhost:3000/", "a b"), [])).toHaveProperty("decline");
  });
});

describe("the tunnel", () => {
  test("is D7's command, each value its own argument, and its tab is named for it", () => {
    expect(tunnelArgv(3000, 3000, "box")).toEqual([
      "ssh",
      "-N",
      "-o",
      "ExitOnForwardFailure=yes",
      "-L",
      "3000:localhost:3000",
      "box",
    ]);
    expect(tunnelName("box", 3000)).toBe("tunnel box:3000");
  });

  test("tries the remote port first, then the ones above, and none below 1024", () => {
    expect(localPorts(3000).slice(0, 3)).toEqual([3000, 3001, 3002]);
    expect(localPorts(80)[0]).toBe(8080);
    expect(localPorts(443)[0]).toBe(8443);
    expect(localPorts(65535)).toEqual([65535]);
    expect(localPorts(3000)).toHaveLength(20);
  });

  test("the space is the one the machine's file names", () => {
    const argv = ["ssh", "-N"];
    const tunnels = { id: "sp9", machine: null, named: true, name: "tunnels" };
    const ports = { id: "sp4", machine: null, named: true, name: "ports" };
    expect(tunnelCall([tunnels, ports], argv, "tunnel box:3000", "/home/me", "ports")).toEqual([
      "tab.new",
      { space: "sp4", name: "tunnel box:3000", folder: "/home/me", argv, focus: false },
    ]);
    expect(tunnelCall([tunnels], argv, "tunnel box:3000", "/home/me", "ports")).toMatchObject([
      "space.new",
      { name: "ports" },
    ]);
  });

  test("starts in the background, in this computer's tunnels space, at home", () => {
    const argv = tunnelArgv(3000, 3000, "box");
    const remote = { id: "box/sp1", machine: "box", named: true, name: "tunnels" };
    expect(tunnelCall([remote], argv, "tunnel box:3000", "/home/me")).toEqual([
      "space.new",
      {
        name: "tunnels",
        machine: "",
        folder: "/home/me",
        tab: "tunnel box:3000",
        argv,
        focus: false,
      },
    ]);
    const mine = { id: "sp9", machine: null, named: true, name: "tunnels" };
    expect(tunnelCall([remote, mine], argv, "tunnel box:3000", "/home/me")).toEqual([
      "tab.new",
      { space: "sp9", name: "tunnel box:3000", folder: "/home/me", argv, focus: false },
    ]);
  });

  test("the browser gets the same URL with this end's port, from the app table", () => {
    const url = loopback("http://localhost:3000/a?b=1#c");
    if ("decline" in url) throw new Error("declined");
    const to = throughTunnel(url, 3001);
    expect(to).toBe("http://localhost:3001/a?b=1#c");
    const apps = readConfig(undefined, "linux").apps;
    const installed = {
      commands: new Map([["xdg-open", "/bin/xdg-open"]]),
      paths: new Set<string>(),
    };
    expect(browserArgv(apps, installed, to)).toEqual(["/bin/xdg-open", to]);
    expect(
      browserArgv(apps, { commands: new Map(), paths: new Set<string>() }, to),
    ).toBeUndefined();
  });
});

describe("a tunnel is opened only while its own ssh runs", () => {
  test.each([
    [true, "running", "open"],
    [true, "ended", "ended"],
    [true, undefined, "wait"],
    [false, "ended", "ended"],
    [false, "running", "wait"],
  ])("port up %s, ssh %s: %s", (up, state, want) => {
    expect(tunnelVerdict(up, state as "running" | "ended" | undefined)).toBe(want);
  });

  test("ports another click is bringing up are skipped", () => {
    expect(localPorts(3000, new Set([3000, 3002])).slice(0, 3)).toEqual([3001, 3003, 3004]);
    expect(localPorts(3000, new Set([3000]))).toHaveLength(20);
  });
});

describe("a tunnel is reused only while its terminal lives", () => {
  const argv = tunnelArgv(3001, 3000, "box");
  const shell = ["/bin/bash", "-ic", '"$@"; exec "$0" -i', "/bin/bash", ...argv];
  const term = (extra: Record<string, unknown> = {}) => ({
    address: "t4",
    state: "live",
    argv: shell,
    foreground: { argv, name: "ssh" },
    ...extra,
  });

  test("while its ssh runs, its local port is reused", () => {
    expect(liveTunnel([term()], "box", 3000)).toEqual({ address: "t4", local: 3001 });
    expect(tunnelState([term()], argv)).toBe("running");
    const full = term({ foreground: { argv: ["/usr/bin/ssh", ...argv.slice(1)] } });
    expect(liveTunnel([full], "box", 3000)).toEqual({ address: "t4", local: 3001 });
  });

  test("not once ssh has ended and the tab holds a shell", () => {
    const after = term({ foreground: { argv: ["/bin/bash", "-i"], name: "bash" } });
    expect(liveTunnel([after], "box", 3000)).toBeUndefined();
    expect(tunnelState([after], argv)).toBe("ended");
  });

  test("not once its terminal has finished, or when it says nothing of its program", () => {
    expect(liveTunnel([term({ state: "finished" })], "box", 3000)).toBeUndefined();
    expect(tunnelState([term({ state: "finished" })], argv)).toBe("ended");
    expect(liveTunnel([term({ foreground: null })], "box", 3000)).toBeUndefined();
  });

  test("a failed tunnel's tab, left with the same argv, is not the new one waited for", () => {
    const old = term({ foreground: { argv: ["/bin/bash", "-i"] } });
    const fresh = term({ address: "t5" });
    expect(tunnelState([old], argv, new Set(["t4"]))).toBeUndefined();
    expect(tunnelState([old, fresh], argv, new Set(["t4"]))).toBe("running");
  });

  test("not when it is gone from the list", () => {
    expect(liveTunnel([], "box", 3000)).toBeUndefined();
    expect(liveTunnel(undefined as never, "box", 3000)).toBeUndefined();
    expect(tunnelState([], argv)).toBeUndefined();
  });

  test("not for another host, another port, or a terminal on another machine", () => {
    expect(liveTunnel([term()], "other", 3000)).toBeUndefined();
    expect(liveTunnel([term()], "box", 3002)).toBeUndefined();
    expect(liveTunnel([term({ address: "box/t4" })], "box", 3000)).toBeUndefined();
  });

  test("not for an ssh of another shape", () => {
    const odd = (fg: string[]) => term({ foreground: { argv: fg } });
    const swap = (i: number, arg: string) =>
      argv.map((x: string, j: number) => (j === i ? arg : x));
    expect(liveTunnel([odd([...argv, "-oProxyCommand=x"])], "box", 3000)).toBeUndefined();
    expect(liveTunnel([odd(["nc", ...argv.slice(1)])], "box", 3000)).toBeUndefined();
    expect(liveTunnel([odd(swap(5, "0:localhost:3000"))], "box", 3000)).toBeUndefined();
    expect(liveTunnel([odd(swap(5, "3001:evil:3000"))], "box", 3000)).toBeUndefined();
    expect(liveTunnel([odd(swap(3, "ExitOnForwardFailure=no"))], "box", 3000)).toBeUndefined();
  });
});
