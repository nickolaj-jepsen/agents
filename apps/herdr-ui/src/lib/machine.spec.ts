// The machine's file: what a person's `herdr-ui.json` says, and what is used when it says nothing
// or says it wrongly. Pure: no file is read here.
import { describe, expect, test } from "vitest";
import {
  DEFAULTS,
  FLEXOKI,
  checkoutGlob,
  checkoutWords,
  machineColor,
  machineFacts,
  machinePath,
  underHome,
} from "../shared/machine.js";

type Facts = {
  checkouts: string[];
  workOrg: string | null;
  agents: { work: string; personal: string };
  linearKeyFile: string;
  tunnelSpace: string;
  machineColors: Record<string, string>;
  homeMachine: string | null;
  problems: string[];
};
const facts = (value: unknown): Facts =>
  machineFacts(typeof value === "string" ? value : JSON.stringify(value)) as Facts;

const defaults = {
  checkouts: [...DEFAULTS.checkouts],
  workOrg: null,
  agents: { ...DEFAULTS.agents },
  linearKeyFile: DEFAULTS.linearKeyFile,
  tunnelSpace: DEFAULTS.tunnelSpace,
  machineColors: {},
  homeMachine: null,
  problems: [],
};

describe("the machine's file", () => {
  test("no file, and an empty one, are the defaults with nothing to say", () => {
    expect(machineFacts(undefined)).toEqual(defaults);
    expect(machineFacts(null)).toEqual(defaults);
    expect(machineFacts("  \n")).toEqual(defaults);
    expect(facts({})).toEqual(defaults);
  });

  test("a whole file is taken as written", () => {
    expect(
      facts({
        checkouts: ["~/nixos", "dev/*", "dev/mono/projects/*/"],
        workqueue: {
          workOrg: "acme",
          agents: { work: "claude-work", personal: "pi" },
          linearKeyFile: "~/.config/workqueue/key",
        },
        tunnels: { space: "ports" },
        machines: { home: "wsl", colors: { "": "cyan", dev: "#a48e9a" } },
      }),
    ).toEqual({
      checkouts: ["nixos", "dev/*", "dev/mono/projects/*"],
      workOrg: "acme",
      agents: { work: "claude-work", personal: "pi" },
      linearKeyFile: "~/.config/workqueue/key",
      tunnelSpace: "ports",
      homeMachine: "wsl",
      machineColors: { "": FLEXOKI.cyan, dev: "#A48E9A" },
      problems: [],
    });
  });

  test("one agent named leaves the other at its default", () => {
    expect(facts({ workqueue: { agents: { work: "codex" } } }).agents).toEqual({
      work: "codex",
      personal: DEFAULTS.agents.personal,
    });
  });

  test("a wrong key takes its default and is named, and the right ones beside it are kept", () => {
    const got = facts({
      checkouts: ["dev/*", "$(rm -rf ~)"],
      workqueue: {
        workOrg: "acme/evil",
        agents: { work: "a b", personal: "pi" },
        linearKeyFile: "key",
      },
      tunnels: { space: " tunnels " },
    });
    expect(got).toMatchObject({
      checkouts: defaults.checkouts,
      workOrg: null,
      agents: { work: DEFAULTS.agents.work, personal: "pi" },
      linearKeyFile: DEFAULTS.linearKeyFile,
      tunnelSpace: DEFAULTS.tunnelSpace,
    });
    expect(got.problems).toEqual([
      "checkouts is not a list of folders under home, such as dev/*",
      "workqueue.workOrg is not a GitHub organisation's name",
      "workqueue.agents.work is not a program's key",
      "workqueue.linearKeyFile is not an absolute path, or one under ~/",
      "tunnels.space is not a space's name",
    ]);
  });

  test("a machine's color that is not one is named, and the others are kept", () => {
    const got = facts({
      machines: { colors: { dev: "purple", lab: "teal", box: "#abc", "": "#3AA99F", x: 7 } },
    });
    expect(got.machineColors).toEqual({ dev: FLEXOKI.purple, "": "#3AA99F" });
    expect(got.problems).toEqual(
      ["lab", "box", "x"].map(
        (name) =>
          `machines.colors["${name}"] is not a Flexoki color ` +
          "(red, orange, yellow, green, cyan, blue, purple, magenta) or #rrggbb",
      ),
    );
    expect(facts({ machines: [] }).problems).toEqual(["machines is not an object"]);
    expect(facts({ machines: { colors: "cyan" } }).problems).toEqual([
      "machines.colors is not an object",
    ]);
  });

  test("a machine called like an object's own fields is just a name", () => {
    const got = facts('{"machines":{"colors":{"__proto__":"red","constructor":"blue"}}}');
    expect(Object.getPrototypeOf(got.machineColors)).toBe(Object.prototype);
    expect(Object.hasOwn(got.machineColors, "__proto__")).toBe(true);
    expect(got.machineColors.constructor).toBe(FLEXOKI.blue);
  });

  test("a file that is not a JSON object says so and changes nothing", () => {
    expect(facts("{not json")).toEqual({ ...defaults, problems: ["herdr-ui.json is not JSON"] });
    expect(facts([1])).toEqual({ ...defaults, problems: ["herdr-ui.json is not an object"] });
    expect(facts({ workqueue: [], tunnels: "x", checkouts: "dev/*" }).problems).toEqual([
      "checkouts is not a list of folders under home, such as dev/*",
      "workqueue is not an object",
      "tunnels is not an object",
    ]);
  });
});

describe("machine colors", () => {
  test("a Flexoki accent by name, or #rrggbb in capitals; nothing else", () => {
    expect(machineColor("magenta")).toBe("#CE5D97");
    expect(machineColor("#a1b2c3")).toBe("#A1B2C3");
    for (const bad of ["Magenta", "teal", "#abc", "#a1b2c3ff", "toString", "", null, 3])
      expect(machineColor(bad), String(bad)).toBeUndefined();
  });
});

describe("checkout folders", () => {
  test("a glob is plain segments and stars under home", () => {
    expect(checkoutGlob("dev/*")).toBe("dev/*");
    expect(checkoutGlob("~/dev/*/")).toBe("dev/*");
    expect(checkoutGlob("nixos")).toBe("nixos");
    expect(checkoutGlob("work/proj-*")).toBe("work/proj-*");
  });

  test("anything a shell would read as more than a glob is refused", () => {
    for (const bad of [
      "",
      "/etc",
      "..",
      "dev/../..",
      "./dev",
      "dev/$HOME",
      "dev/`id`",
      "dev/a b",
      'dev/"x"',
      "dev/x;id",
      "dev/{a,b}",
      "dev/[ab]",
      "~",
      "~root/x",
      "a/b/c/d/e/f/g/h/i",
      7,
      null,
    ])
      expect(checkoutGlob(bad), String(bad)).toBeUndefined();
  });

  test("the words of the loop are the globs under $HOME, folders only", () => {
    expect(checkoutWords(["nixos", "dev/*"])).toBe('"$HOME"/nixos/ "$HOME"/dev/*/');
  });
});

describe("paths", () => {
  test("the file is in the config folder's agents/, beside the app table", () => {
    expect(machinePath({ HOME: "/home/me", XDG_CONFIG_HOME: undefined })).toBe(
      "/home/me/.config/agents/herdr-ui.json",
    );
    expect(machinePath({ HOME: "/home/me", XDG_CONFIG_HOME: "/cfg" })).toBe(
      "/cfg/agents/herdr-ui.json",
    );
    expect(machinePath({ HOME: undefined, XDG_CONFIG_HOME: undefined })).toBeUndefined();
  });

  test("~ is the home folder, and any other path is itself", () => {
    expect(underHome("~/.config/k", "/home/me")).toBe("/home/me/.config/k");
    expect(underHome("~", "/home/me")).toBe("/home/me");
    expect(underHome("/etc/k", "/home/me")).toBe("/etc/k");
  });
});
