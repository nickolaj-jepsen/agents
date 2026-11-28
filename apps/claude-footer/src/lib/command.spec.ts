import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
// The driver's fixture environment: git for a test repo is deaf to the person's hooks, templates
// and signing, whoever runs these specs.
import { FIXTURE_GIT_ENV } from "@agents/drive/lib/setup.ts";

/** The command as Claude runs it: the built file, not the sources a spec happens to import. */
const COMMAND = fileURLToPath(new URL("../../dist/bin.js", import.meta.url));

const roots: string[] = [];

const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "claude-footer-"));
  roots.push(dir);
  return dir;
};

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

/** A home, a checkout inside it (named `name`), and git that runs on it. */
const checkout = (name = "checkout") => {
  const home = scratch();
  const cwd = join(home, "work", name);
  mkdirSync(cwd, { recursive: true });
  const env = { ...process.env, ...FIXTURE_GIT_ENV, HOME: home };
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd,
      env,
      stdio: "ignore",
    });
  return {
    home,
    cwd,
    git,
    repo: (branch = "claude-footer") => {
      git("init", "-q", "-b", branch);
      git("commit", "-q", "--allow-empty", "-m", "init");
    },
  };
};

/** What Claude writes on stdin, as 2.1.330 writes it. */
const native = (cwd: string, over: Record<string, unknown> = {}) => ({
  session_id: "85ed6eff-5ad4-4acb-9657-94102a3936ee",
  cwd,
  effort: { level: "medium" },
  model: { id: "claude-sonnet-5-5", display_name: "Sonnet 5.5" },
  workspace: { current_dir: cwd, project_dir: cwd, added_dirs: [] },
  version: "2.1.330",
  output_style: { name: "default" },
  cost: { total_cost_usd: 0.4321, total_duration_ms: 1643 },
  context_window: {
    total_input_tokens: 0,
    total_output_tokens: 0,
    context_window_size: 200000,
    current_usage: null,
    used_percentage: 12.7,
    remaining_percentage: 87.3,
  },
  exceeds_200k_tokens: false,
  fast_mode: false,
  thinking: { enabled: true },
  ...over,
});

const run = (
  stdin: string,
  options: {
    cwd: string;
    home: string;
    columns?: number;
    /** What `$CLAUDE_FOOTER_CONFIG` names; nothing is the neutral row. */
    config?: string;
    env?: Record<string, string>;
    args?: string[];
  },
): Promise<{ stdout: string; stderr: string; code: number | null }> =>
  new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [COMMAND, ...(options.args ?? [])],
      {
        cwd: options.cwd,
        env: {
          ...process.env,
          ...FIXTURE_GIT_ENV,
          HOME: options.home,
          ...(options.columns === undefined
            ? { COLUMNS: "" }
            : { COLUMNS: String(options.columns) }),
          ...(options.config === undefined ? {} : { CLAUDE_FOOTER_CONFIG: options.config }),
          ...options.env,
        },
        timeout: 20_000,
      },
      (error, stdout, stderr) =>
        resolve({
          stdout,
          stderr,
          code: error ? ((error.code as number | undefined) ?? 1) : 0,
        }),
    );
    child.stdin?.end(stdin);
  });

const ANSI = /\x1b\[[0-9;]*m/g;
const plain = (text: string) => text.replace(ANSI, "");
const cells = (text: string) =>
  [...plain(text)].reduce((sum, ch) => (sum + (ch.codePointAt(0) ?? 0) > 0x1100 ? 2 : 1), 0);

describe("the built command, run as Claude runs it", () => {
  it("answers with one row: the model, the effort, the window, the cost, the checkout and the branch", async () => {
    const repo = checkout();
    repo.repo();
    const { stdout, code } = await run(JSON.stringify(native(repo.cwd)), {
      cwd: repo.cwd,
      home: repo.home,
      columns: 160,
    });
    const line = plain(stdout);
    expect(code).toBe(0);
    expect(line.trimEnd().split("\n")).toHaveLength(1);
    expect(line).toContain("Sonnet 5.5");
    expect(line).toContain("\uf0e7 medium");
    expect(line).toContain("12% / 200k");
    expect(line).toContain("$0.43");
    expect(line).toContain("~/work/checkout");
    expect(line).toContain("\uf418 claude-footer");
  });

  it("still draws a useful line in a folder that is no repository", async () => {
    const bare = checkout();
    const { stdout } = await run(JSON.stringify(native(bare.cwd)), {
      cwd: bare.cwd,
      home: bare.home,
      columns: 160,
    });
    const line = plain(stdout);
    expect(line).toContain("Sonnet 5.5");
    expect(line).toContain("~/work/checkout");
    // No branch, no marks, and no glyph that would stand for one.
    expect(line).not.toContain("\uf418");
    expect(line).not.toContain("*");
  });

  it("marks a dirty checkout, a detached head and a repository in the middle of an operation", async () => {
    const dirty = checkout();
    dirty.repo();
    writeFileSync(join(dirty.cwd, "tracked.txt"), "one\n");
    dirty.git("add", "tracked.txt");
    dirty.git("commit", "-q", "-m", "tracked");
    writeFileSync(join(dirty.cwd, "tracked.txt"), "two\n");
    writeFileSync(join(dirty.cwd, "untracked.txt"), "new\n");
    const dirtyLine = plain(
      (
        await run(JSON.stringify(native(dirty.cwd)), {
          cwd: dirty.cwd,
          home: dirty.home,
          columns: 160,
        })
      ).stdout,
    );
    expect(dirtyLine).toContain("\uf418 claude-footer*");
    expect(dirtyLine).toContain("?");

    const detached = checkout();
    detached.repo();
    detached.git("checkout", "-q", "--detach");
    const oid = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: detached.cwd,
      env: { ...process.env, ...FIXTURE_GIT_ENV },
    })
      .toString()
      .trim();
    const detachedLine = plain(
      (
        await run(JSON.stringify(native(detached.cwd)), {
          cwd: detached.cwd,
          home: detached.home,
          columns: 160,
        })
      ).stdout,
    );
    expect(detachedLine).toContain(`\uf417 ${oid.slice(0, 7)}`);
    expect(detachedLine).not.toContain("claude-footer");

    const merging = checkout();
    merging.repo();
    writeFileSync(join(merging.cwd, ".git", "MERGE_HEAD"), `${oid}\n`);
    const mergingLine = plain(
      (
        await run(JSON.stringify(native(merging.cwd)), {
          cwd: merging.cwd,
          home: merging.home,
          columns: 160,
        })
      ).stdout,
    );
    expect(mergingLine).toContain("merge");
  });

  it("says nothing at all when stdin is not a status-line input", async () => {
    const bare = checkout();
    for (const stdin of ["", "not json", "[]", "null", "{}", '{"cwd": 7}', '{"model": "x"}']) {
      const { stdout, stderr, code } = await run(stdin, {
        cwd: bare.cwd,
        home: bare.home,
        columns: 160,
      });
      expect({ stdin, stdout: stdout.trim(), stderr: stderr.trim(), code }).toEqual({
        stdin,
        stdout: "",
        stderr: "",
        code: 0,
      });
    }
  });

  it("keeps missing fields missing: nothing is reported as a zero", async () => {
    const bare = checkout();
    const { stdout } = await run(
      JSON.stringify({ cwd: bare.cwd, model: { display_name: "Haiku" } }),
      {
        cwd: bare.cwd,
        home: bare.home,
        columns: 160,
      },
    );
    const line = plain(stdout);
    expect(line).toContain("Haiku");
    expect(line).not.toContain("$");
    expect(line).not.toContain("%");
    expect(line).not.toContain("\uf0e7");

    const zero = plain(
      (
        await run(
          JSON.stringify(
            native(bare.cwd, {
              cost: { total_cost_usd: 0, total_duration_ms: 1 },
              context_window: { used_percentage: null, context_window_size: 200000 },
            }),
          ),
          { cwd: bare.cwd, home: bare.home, columns: 160 },
        )
      ).stdout,
    );
    // A cost of nothing is a reading; a window nobody has measured is not.
    expect(zero).toContain("$0.00");
    expect(zero).not.toContain("%");
  });

  it("stays inside the terminal it is told about, and inside a plain 100 without one", async () => {
    const repo = checkout();
    repo.repo("release/2026-11-payments-integration-train-eu-longer-than-the-row");
    const stdin = JSON.stringify(
      native(repo.cwd, { model: { display_name: "Sonnet 5.5 終夜の長い名前", id: "x" } }),
    );
    for (const columns of [40, 70, 112, 160, 240]) {
      const { stdout } = await run(stdin, { cwd: repo.cwd, home: repo.home, columns });
      expect(cells(stdout)).toBeLessThanOrEqual(columns - 4);
    }
    const unnamed = await run(stdin, { cwd: repo.cwd, home: repo.home });
    expect(cells(unnamed.stdout)).toBeLessThanOrEqual(96);
  });

  it("reads a branch git accepted with a C1 control in its name as text, in its own cells", async () => {
    const repo = checkout();
    // Git refuses ASCII controls in a refname and accepts C1 ones, which a terminal can read as a
    // sequence: the row must show the name and not the control.
    repo.repo("feat\u009bwide\u0085narrow");
    const { stdout } = await run(JSON.stringify(native(repo.cwd)), {
      cwd: repo.cwd,
      home: repo.home,
      columns: 160,
    });
    const line = plain(stdout);
    expect(line).toContain("feat wide narrow");
    expect(line).not.toMatch(/[\u007f-\u009f]/);
    expect(cells(stdout)).toBeLessThanOrEqual(156);
  });

  it("reads a checkout whose name would command a terminal, and draws it as one row", async () => {
    // A directory may be called anything: an escape that clears the screen must not reach the
    // terminal, a newline must not break the row in two, and what is left still has to fit.
    for (const name of ["re\x1b[2Jpo", "two\nlines", "bell\u0007here", "終夜の作業場所の名前"]) {
      const odd = checkout(name);
      odd.repo("footer-fixture");
      const { stdout, code } = await run(JSON.stringify(native(odd.cwd)), {
        cwd: odd.cwd,
        home: odd.home,
        columns: 70,
      });
      const line = plain(stdout);
      expect({ name, code }).toEqual({ name, code: 0 });
      expect({ name, newline: line.trimEnd().includes("\n") }).toEqual({ name, newline: false });
      if (name !== "bell\u0007here")
        expect({ name, torn: line.includes("\x1b[2J") }).toEqual({ name, torn: false });
      expect({ name, control: /[\u0000-\u0008\u000b-\u001f\u007f]/.test(line) }).toEqual({
        name,
        control: false,
      });
      expect(cells(stdout)).toBeLessThanOrEqual(66);
      // The git read still used the folder itself: the branch is drawn, with its name.
      expect(line).toContain("footer-fixture");
    }
  });

  it("draws the machine's own words only when it configured them, and never a raw sequence", async () => {
    const repo = checkout();
    repo.repo();
    const config = join(repo.home, "claude-footer.json");
    const withConfig = (value: Record<string, unknown>) => {
      writeFileSync(config, JSON.stringify(value));
      return run(
        JSON.stringify(
          native(repo.cwd, {
            fast_mode: true,
            rate_limits: {
              five_hour: { used_percentage: 82.4, resets_at: 1_800_000_000 },
              seven_day: { used_percentage: 74 },
            },
          }),
        ),
        { cwd: repo.cwd, home: repo.home, columns: 160, config, env: { TZ: "UTC" } },
      );
    };

    // Neutral: none of the three words, though the host reported all of them.
    const neutral = plain((await withConfig({})).stdout);
    expect(neutral.trimStart().startsWith("Sonnet 5.5")).toBe(true);
    expect(neutral).not.toContain("fast");
    expect(neutral).not.toContain("5h ");
    expect(neutral).not.toContain("7d ");
    expect(neutral).not.toContain("↻");

    const line = plain(
      (await withConfig({ profile: "work", fast: true, limits: { warn: 70 } })).stdout,
    );
    // The profile leads, fast follows the effort, and the windows warn beside the cost — with the
    // five-hour reset clock on the wall clock the session runs in.
    expect(line.trimStart()).toMatch(/^work {2}Sonnet 5\.5 {2}\uf0e7 medium {2}fast/);
    expect(line).toContain("5h 82% ↻08:00");
    expect(line).toContain("7d 74%");
    // A profile word that carried a sequence is text on the row, not a command to the terminal.
    const unsafe = plain((await withConfig({ profile: "wor\x1b[2Jk", fast: true })).stdout);
    expect(unsafe).toContain("work");
    expect(unsafe).not.toContain("\x1b[2J");
  });

  it("keeps the model and the checkout last as the row narrows, the machine's words before them", async () => {
    const repo = checkout();
    repo.repo();
    const config = join(repo.home, "claude-footer.json");
    writeFileSync(config, JSON.stringify({ profile: "work", fast: true, limits: { warn: 70 } }));
    const stdin = JSON.stringify(
      native(repo.cwd, {
        fast_mode: true,
        rate_limits: {
          five_hour: { used_percentage: 82.4, resets_at: 1_800_000_000 },
          seven_day: { used_percentage: 74 },
        },
      }),
    );
    const at = async (columns: number) =>
      plain(
        (await run(stdin, { cwd: repo.cwd, home: repo.home, columns, config, env: { TZ: "UTC" } }))
          .stdout,
      );

    // 70 columns: the model and the checkout are whole, the meters and the profile badge are not.
    const narrow = await at(70);
    expect(narrow).toContain("Sonnet 5.5");
    expect(narrow).toContain("checkout");
    expect(narrow).toContain("claude-footer");
    expect(narrow).not.toContain("12%");
    expect(narrow).not.toContain("$0.43");
    expect(narrow).not.toContain("work  ");
    expect(cells(narrow)).toBeLessThanOrEqual(66);

    // 40 columns: everything of the machine's goes, and the model and the checkout's name stay.
    const cramped = await at(40);
    expect(cramped).toContain("Sonnet");
    expect(cramped).toContain("checkout");
    expect(cramped).not.toContain("5h ");
    expect(cramped).not.toContain("7d ");
    expect(cramped).not.toContain("fast");
    expect(cells(cramped)).toBeLessThanOrEqual(36);
  });

  it("says what it made of a configuration, and refuses one it could not read", async () => {
    const bare = checkout();
    const good = join(bare.home, "good.json");
    writeFileSync(good, JSON.stringify({ profile: "work", fast: true, limits: { warn: 75 } }));
    const checked = await run("", {
      cwd: bare.cwd,
      home: bare.home,
      config: good,
      args: ["--check-config"],
    });
    expect(checked.code).toBe(0);
    expect(JSON.parse(checked.stdout)).toEqual({
      config: { profile: "work", fast: true, limits: { warn: 75 } },
      problems: [],
    });

    const neutral = await run("", { cwd: bare.cwd, home: bare.home, args: ["--check-config"] });
    expect(neutral.code).toBe(0);
    expect(JSON.parse(neutral.stdout).config).toEqual({ fast: false });

    const bad = join(bare.home, "bad.json");
    writeFileSync(bad, JSON.stringify({ profile: 7, limits: { warn: "high" } }));
    const refused = await run("", {
      cwd: bare.cwd,
      home: bare.home,
      config: bad,
      args: ["--check-config"],
    });
    expect(refused.code).toBe(1);
    expect(JSON.parse(refused.stdout).problems.map((p: { where: string }) => p.where)).toEqual([
      "profile",
      "limits.warn",
    ]);

    const missing = await run("", {
      cwd: bare.cwd,
      home: bare.home,
      config: join(bare.home, "nowhere.json"),
      args: ["--check-config"],
    });
    expect(missing.code).toBe(1);
    expect(JSON.parse(missing.stdout).problems[0].problem).toContain("cannot read");

    // A row drawn with a configuration that does not parse is still a row.
    const drawn = await run(JSON.stringify(native(bare.cwd)), {
      cwd: bare.cwd,
      home: bare.home,
      columns: 160,
      config: bad,
    });
    expect(drawn.code).toBe(0);
    expect(plain(drawn.stdout)).toContain("Sonnet 5.5");
  });

  it("takes the model and the checkout from the input, not from where it happens to run", async () => {
    const repo = checkout();
    repo.repo();
    const other = checkout();
    const { stdout } = await run(JSON.stringify(native(repo.cwd)), {
      cwd: other.cwd,
      home: repo.home,
      columns: 160,
    });
    expect(plain(stdout)).toContain("~/work/checkout");
  });
});
