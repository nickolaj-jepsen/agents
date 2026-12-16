// `scripts/instance.sh` against the installed Herdr: an instance of its own, started on this
// checkout's mods, that the owner's Herdr and credentials never reach, and that `down` ends whole.
// The header mod's window title is the proof that it runs these mods.
//
// Without a `herdr-app` (on `PATH`, or named by `HERDR_APP`), or off Linux (the instance is sway,
// wtype and grim), there is nothing to start: the specs skip, and the describe's name says so.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { takeSlot } from "../test/slots.ts";

const script = fileURLToPath(new URL("../../scripts/instance.sh", import.meta.url));

const app =
  process.env.HERDR_APP ??
  (process.env.PATH ?? "")
    .split(delimiter)
    .map((dir) => join(dir, "herdr-app"))
    .find((file) => existsSync(file));

const linux = process.platform === "linux";
const base = app && linux ? mkdtempSync(join(tmpdir(), "herdr-instance-")) : "";

function instance(...args: string[]): { status: number; out: string } {
  try {
    const out = execFileSync(script, args, {
      encoding: "utf8",
      stdio: "pipe",
      timeout: 120_000,
      env: { ...process.env, HERDR_INSTANCE: base, HERDR_APP: app },
    });
    return { status: 0, out };
  } catch (error) {
    const { status, stdout, stderr } = error as {
      status?: number;
      stdout?: string;
      stderr?: string;
    };
    return { status: status ?? -1, out: `${stdout ?? ""}${stderr ?? ""}` };
  }
}

/** The processes whose environment names the instance's runtime folder. */
function inInstance(): string[] {
  const marker = `XDG_RUNTIME_DIR=${join(base, "run")}`;
  return readdirSync("/proc").filter((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    try {
      return readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").includes(marker);
    } catch {
      return false;
    }
  });
}

/** Every window title the compositor knows. */
function titles(): string[] {
  const names: string[] = [];
  const walk = (node: { name?: string; nodes?: unknown[]; floating_nodes?: unknown[] }) => {
    if (node.name) names.push(node.name);
    for (const child of [...(node.nodes ?? []), ...(node.floating_nodes ?? [])])
      walk(child as never);
  };
  walk(JSON.parse(instance("run", "swaymsg", "-t", "get_tree").out));
  return names;
}

/** A terminal that reports itself blocked on a question, then waits. */
function blocked(agent: string): string {
  return JSON.stringify([
    "sh",
    "-c",
    `printf '\\033]7501;state=blocked:kind=question:app=${agent}:msg=aGk=\\033\\\\'; read x`,
  ]);
}

let release = () => {};
afterAll(() => {
  if (!base) return;
  instance("down");
  release();
  rmSync(base, { recursive: true, force: true });
}, 60_000);

// No Herdr needed: the script refuses before it starts or stops anything.
describe.skipIf(!linux)("instance.sh and its folder's name", () => {
  // `down` matches processes by a line of their environment, so a second line in the name would
  // be a second pattern. This one names a folder nothing runs in.
  test.each(["up", "down", "run"])("%s refuses a name that holds a newline", (command) => {
    let status = 0;
    let out = "";
    try {
      execFileSync(script, [command, "true"], {
        encoding: "utf8",
        stdio: "pipe",
        timeout: 20_000,
        env: { ...process.env, HERDR_INSTANCE: "/tmp/herdr-instance-nobody\nrun" },
      });
    } catch (error) {
      const failed = error as { status?: number; stderr?: string };
      status = failed.status ?? -1;
      out = failed.stderr ?? "";
    }
    expect(status).toBe(1);
    expect(out).toMatch(/must not hold a newline/);
  });
});

describe.skipIf(!app || !linux)(
  !linux
    ? "instance (skipped: sway, wtype and grim are Linux-only)"
    : app
      ? "instance"
      : "instance (skipped: no herdr-app on PATH or in HERDR_APP)",
  () => {
    beforeAll(async () => {
      release = await takeSlot();
      const up = instance("up");
      expect(up.status, up.out).toBe(0);
    }, 900_000);

    test("runs this checkout's nested layout, without errors", () => {
      const status = JSON.parse(instance("app", "status").out);
      expect(status.layout).toBe("nested");
      expect(status.errors).toEqual([]);
    });

    test("titles the window with how many agents need you", async () => {
      expect(
        instance("app", "do", "space.new", "--folder", base, "--argv", blocked("pi")).status,
      ).toBe(0);
      expect(instance("app", "do", "tab.new", "--argv", blocked("codex")).status).toBe(0);
      // The space is named after its folder, and the folder is no repository: no branch.
      const whole = `${basename(base)} — 2 need you`;
      let seen: string[] = [];
      for (let i = 0; i < 40; i++) {
        seen = titles();
        if (seen.includes(whole)) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      expect(seen, seen.join("\n")).toContain(whole);
    });

    test("carries none of your credentials", async () => {
      const secret = /token|secret|passw|key|auth|credential/i;
      // Not yours: herdr-core hands each terminal its socket, id and a token for it, and the
      // shell the terminal starts through /etc/profile sets LESSKEYIN_SYSTEM (a less(1) key file).
      const ownName = /^(HC_|OSC7577_|LESSKEYIN_SYSTEM$)/;
      const gh = instance("run", "sh", "-c", "command -v gh");
      if (gh.status === 0) {
        const auth = instance("run", "gh", "auth", "status");
        expect(auth.status, auth.out).toBe(1);
        expect(auth.out).toMatch(/not logged in/i);
      }
      const names = (text: string) =>
        text
          .split("\n")
          .filter((line) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(line))
          .map((line) => line.split("=", 1).join(""));
      expect(names(instance("run", "env").out)).toContain("XDG_RUNTIME_DIR");
      expect(names(instance("run", "env").out).filter((name) => secret.test(name))).toEqual([]);

      // What a terminal in the instance really inherited.
      const dump = join(base, "terminal-env");
      const write = JSON.stringify(["sh", "-c", `env >${dump}; read x`]);
      expect(instance("app", "do", "tab.new", "--argv", write).status).toBe(0);
      for (let i = 0; i < 40 && !existsSync(dump); i++)
        await new Promise((resolve) => setTimeout(resolve, 250));
      await new Promise((resolve) => setTimeout(resolve, 250));
      const seen = readFileSync(dump, "utf8");
      const inherited = names(seen);
      expect(inherited).toContain("XDG_RUNTIME_DIR");
      expect(inherited.filter((name) => secret.test(name) && !ownName.test(name))).toEqual([]);
      for (const line of seen.split("\n")) {
        const [name = "", ...rest] = line.split("=");
        const value = rest.join("=");
        if (name.startsWith("HC_") && value.startsWith("/"))
          expect(value.startsWith(base)).toBe(true);
      }
    });

    test("down ends every process it started", () => {
      expect(inInstance()).not.toEqual([]);
      expect(instance("down").status).toBe(0);
      expect(inInstance()).toEqual([]);
      // Nothing of it stays usable.
      expect(instance("run", "true").out).toMatch(/no instance/);
    });
  },
);
