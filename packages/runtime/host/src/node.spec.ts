import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ABSENT, openConfig } from "./contract.ts";
import { nodeHost } from "./node.ts";

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "host-")));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const host = () => nodeHost({ PATH: process.env.PATH, HOME: dir });

describe("run", () => {
  it("answers a program's exit status with both streams", async () => {
    expect(await host().run(["sh", "-c", "echo out; echo err >&2; exit 3"])).toEqual({
      exitCode: 3,
      stdout: "out\n",
      stderr: "err\n",
    });
  });
  it("keeps the output of a program that prints past 4 MiB", async () => {
    const ran = await host().run(["head", "-c", String(5 * 1024 * 1024), "/dev/zero"]);
    expect(ran?.exitCode).toBe(0);
    expect(ran?.stdout.length).toBe(5 * 1024 * 1024);
  });
  it("runs in the folder, with the text given on its input", async () => {
    const ran = await host().run(["sh", "-c", "pwd; cat"], { cwd: dir, stdin: "in" });
    expect(ran).toEqual({ exitCode: 0, stdout: `${dir}\nin`, stderr: "" });
  });
  it("closes the input of a program given none", async () => {
    expect((await host().run(["cat"], { timeoutMs: 5000 }))?.exitCode).toBe(0);
  });
  it("answers nothing for a program that cannot start", async () => {
    expect(await host().run([join(dir, "missing")])).toBeUndefined();
    expect(await host().run(["true"], { cwd: join(dir, "missing") })).toBeUndefined();
    expect(await host().run([])).toBeUndefined();
  });
  it("kills a program that ignores the polite signal when its time is up", async () => {
    const started = Date.now();
    expect(
      await host().run(["sh", "-c", 'trap "" TERM; sleep 3'], { timeoutMs: 300 }),
    ).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(2000);
  });
  it("answers nothing for a program that runs out of time", async () => {
    expect(await host().run(["sleep", "5"], { timeoutMs: 100 })).toBeUndefined();
  });
});

describe("files", () => {
  it("writes, making the folders, and reads, stats and lists", async () => {
    const file = join(dir, "a/b/note.md");
    expect(await host().write(file, "hello")).toBe(true);
    expect(await host().read(file)).toBe("hello");
    const at = await host().stat(file);
    expect(at).toMatchObject({ kind: "file", size: 5, realPath: file });
    expect(at?.version).toBeUndefined();
    expect((await host().stat(file, { version: true }))?.version).toMatch(/^sha256:/);
    expect(await host().stat(join(dir, "a"))).toMatchObject({
      kind: "dir",
      realPath: join(dir, "a"),
    });
    expect(await host().list(join(dir, "a/b"))).toEqual([
      { name: "note.md", kind: "file", size: 5, mtimeMs: expect.any(Number) },
    ]);
  });
  it("stats nothing where nothing is, and follows a link to where it lands", async () => {
    expect(await host().stat(join(dir, "missing"))).toBeUndefined();
    writeFileSync(join(dir, "real.md"), "x");
    symlinkSync(join(dir, "real.md"), join(dir, "link.md"));
    expect((await host().stat(join(dir, "link.md")))?.realPath).toBe(join(dir, "real.md"));
    expect((await host().list(dir)).find((e) => e.name === "link.md")?.kind).toBe("other");
  });
  it("stats a link that leads nowhere as other", async () => {
    symlinkSync(join(dir, "gone.md"), join(dir, "dangling.md"));
    expect(await host().stat(join(dir, "dangling.md"))).toEqual({ kind: "other", size: 0 });
  });
  it("creates no folder for a write it refuses", async () => {
    const file = join(dir, "new/sub/f.md");
    expect(await host().write(file, "x", { version: "sha256:other" })).toBe(false);
    expect(existsSync(join(dir, "new"))).toBe(false);
    expect(await host().write(file, "x", { version: ABSENT })).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("x");
  });
  it("removes what is not there as done, with none or the absent version, and refuses another", async () => {
    const file = join(dir, "missing.md");
    expect(await host().remove(file)).toBe(true);
    expect(await host().remove(file, { version: ABSENT })).toBe(true);
    expect(await host().remove(file, { version: "sha256:other" })).toBe(false);
    writeFileSync(file, "x");
    expect(await host().remove(file, { version: ABSENT })).toBe(false);
    expect(existsSync(file)).toBe(true);
  });
  it("rejects a read or a list of nothing", async () => {
    await expect(host().read(join(dir, "missing"))).rejects.toThrow();
    await expect(host().list(join(dir, "missing"))).rejects.toThrow();
  });

  it("refuses a write against a version the file no longer stands at", async () => {
    const file = join(dir, "s.md");
    writeFileSync(file, "aaaa");
    const seen = (await host().stat(file, { version: true }))?.version;
    // Another writer, as many bytes, within the same tick of the clock.
    writeFileSync(file, "bbbb");
    expect(await host().write(file, "mine", { version: seen })).toBe(false);
    expect(readFileSync(file, "utf8")).toBe("bbbb");
    const now = (await host().stat(file, { version: true }))?.version;
    expect(await host().write(file, "mine", { version: now })).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("mine");
  });
  it("refuses a remove against a stale version", async () => {
    const file = join(dir, "s.md");
    writeFileSync(file, "aaaa");
    const seen = (await host().stat(file, { version: true }))?.version;
    writeFileSync(file, "bbbb");
    expect(await host().remove(file, { version: seen })).toBe(false);
    expect(existsSync(file)).toBe(true);
    expect(
      await host().remove(file, { version: (await host().stat(file, { version: true }))?.version }),
    ).toBe(true);
    expect(existsSync(file)).toBe(false);
  });
  it("creates a file with the absent version only while there is none", async () => {
    const file = join(dir, "new.md");
    expect(await host().write(file, "one", { version: ABSENT })).toBe(true);
    expect(await host().write(file, "two", { version: ABSENT })).toBe(false);
    expect(readFileSync(file, "utf8")).toBe("one");
  });
  it("reads with a version only the text that stands at it", async () => {
    const file = join(dir, "s.md");
    writeFileSync(file, "aaaa");
    const seen = (await host().stat(file, { version: true }))?.version;
    expect(seen).toBeDefined();
    expect(await host().read(file, { version: seen })).toBe("aaaa");
    writeFileSync(file, "bbbb");
    expect(await host().read(file, { version: seen })).toBeUndefined();
  });
});

describe("environment", () => {
  it("reads its own environment, and open.json under the home", async () => {
    expect(await host().env("HOME")).toBe(dir);
    expect(await host().env("XDG_DATA_HOME")).toBeUndefined();
    expect(await openConfig(host())).toEqual({
      text: undefined,
      platform: expect.stringMatching(/^(mac|linux|windows)$/),
    });
    await host().write(join(dir, ".config/agents/open.json"), "{}");
    expect((await openConfig(host())).text).toBe("{}");
  });
});
