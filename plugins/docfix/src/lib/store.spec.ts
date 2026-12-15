import { describe, expect, test } from "vitest";
import { ABSENT, type Host, type Ran } from "@agents/host/contract.ts";
import { serialize, type Input, type Suggestion } from "@agents/docfix/docfix.ts";
import {
  CHANGED,
  confineTarget,
  hasStore,
  isTracked,
  loadAll,
  newVersions,
  placeStore,
  removeSuggestion,
  repoRoot,
  saveSuggestion,
} from "@agents/docfix/store.ts";
import { reminderFor, runTool } from "./tool.ts";

const ROOT = "/repo";
const DIR = `${ROOT}/.agents/store/docfix`;
const NOW = "2026-11-15T10:00:00.000Z";

/** A host over a map of files, with links, a git that tracks `tracked`, and a hook for a rival writer. */
function fake(opts: { tracked?: string[]; root?: string | null } = {}) {
  const files = new Map<string, { text: string; n: number }>();
  const links = new Map<string, string>();
  const dirs = new Set<string>([ROOT, "/outside"]);
  const tracked = new Set(opts.tracked ?? ["AGENTS.md", "docs/a.md"]);
  const root = opts.root === undefined ? ROOT : opts.root;
  const ran: string[][] = [];
  let tick = 0;
  const real = (path: string): string => {
    for (const [from, to] of links) {
      if (path === from) return real(to);
      if (path.startsWith(`${from}/`)) return real(to + path.slice(from.length));
    }
    return path;
  };
  const exists = (path: string) =>
    files.has(real(path)) ||
    dirs.has(real(path)) ||
    [...files.keys()].some((f) => f.startsWith(`${real(path)}/`));
  const host: Host = {
    async run(argv): Promise<Ran | undefined> {
      ran.push([...argv]);
      const [cmd, ...args] = argv;
      if (cmd === "git" && args[0] === "rev-parse")
        return root === null
          ? { exitCode: 128, stdout: "", stderr: "not a git repository" }
          : { exitCode: 0, stdout: `${root}\n`, stderr: "" };
      if (cmd === "git" && args.includes("ls-files")) {
        // Git reads a bare name as a pathspec; only the literal form names one file.
        const literal = args[0] === "--literal-pathspecs";
        return {
          exitCode: literal && tracked.has(args.at(-1) ?? "") ? 0 : 1,
          stdout: "",
          stderr: "",
        };
      }
      if (cmd === "mkdir") {
        for (let at = real(argv.at(-1) ?? ""); at.length > 1; at = at.slice(0, at.lastIndexOf("/")))
          dirs.add(at);
        return { exitCode: 0, stdout: "", stderr: "" };
      }
      return undefined;
    },
    read: (async (path: string, o?: { version?: string }) => {
      const at = files.get(real(path));
      if (!at) throw new Error(`ENOENT ${path}`);
      return o?.version === undefined || o.version === `v${at.n}` ? at.text : undefined;
    }) as Host["read"],
    async write(path, text, o) {
      const at = files.get(real(path));
      if (o?.version !== undefined && o.version !== (at ? `v${at.n}` : ABSENT)) return false;
      files.set(real(path), { text, n: ++tick });
      return true;
    },
    async remove(path, o) {
      const at = files.get(real(path));
      if (!at) return o?.version === undefined || o.version === ABSENT;
      if (o?.version !== undefined && o.version !== `v${at.n}`) return false;
      files.delete(real(path));
      return true;
    },
    async list(dir) {
      return [...files]
        .filter(
          ([p]) => p.startsWith(`${real(dir)}/`) && !p.slice(real(dir).length + 1).includes("/"),
        )
        .map(([p, f]) => ({
          name: p.slice(real(dir).length + 1),
          kind: "file" as const,
          size: f.text.length,
          mtimeMs: 0,
        }));
    },
    async stat(path, o) {
      const at = files.get(real(path));
      if (at)
        return {
          kind: "file",
          size: at.text.length,
          realPath: real(path),
          ...(o?.version ? { version: `v${at.n}` } : {}),
        };
      return exists(path) ? { kind: "dir", size: 0, realPath: real(path) } : undefined;
    },
    env: async () => undefined,
    platform: async () => "linux",
  };
  return {
    host,
    files,
    links,
    dirs,
    ran,
    /** Another session writes the file. */
    elsewhere: (path: string, text: string) => files.set(path, { text, n: ++tick }),
  };
}

const suggestion = (over: Partial<Suggestion> = {}): Suggestion => ({
  id: "agents-md--a-gap",
  target: "AGENTS.md",
  kind: "missing",
  claim: "A gap",
  status: "open",
  created: NOW,
  updated: NOW,
  dismissed: "",
  sessions: ["claude:1"],
  evidence: [{ at: NOW, session: "claude:1", text: "it says nothing" }],
  ...over,
});

const SUGGEST: Input = {
  action: "suggest",
  file: "AGENTS.md",
  kind: "missing",
  claim: "A gap",
  evidence: "AGENTS.md:3 says nothing about it",
};

async function call(
  world: ReturnType<typeof fake>,
  versions: ReturnType<typeof newVersions>,
  input: Input,
) {
  return runTool(world.host, versions, { cwd: ROOT, now: NOW, session: "pi:1", input });
}

describe("the store", () => {
  test("a checkout's top level is what git says, and nothing outside git", async () => {
    expect(await repoRoot(fake().host, "/repo/sub")).toBe(ROOT);
    expect(await repoRoot(fake({ root: null }).host, "/x")).toBeUndefined();
  });

  test("placing makes the folder when asked and answers a refusal in words", async () => {
    const world = fake();
    expect(await placeStore(world.host, ROOT, false)).toEqual({ root: ROOT, dir: DIR });
    expect(world.dirs.has(DIR)).toBe(false);
    expect(await placeStore(world.host, ROOT, true)).toEqual({ root: ROOT, dir: DIR });
    expect(world.dirs.has(DIR)).toBe(true);
    expect(await placeStore(fake({ root: null }).host, "/x")).toMatch(
      /not inside a git repository/,
    );
  });

  test("a docfix folder that is a link elsewhere is refused and nothing lands there", async () => {
    const world = fake();
    world.dirs.add(`${ROOT}/.agents/store`);
    world.dirs.add("/outside/elsewhere");
    world.links.set(DIR, "/outside/elsewhere");
    expect(typeof (await placeStore(world.host, ROOT))).toBe("string");
    expect(typeof (await placeStore(world.host, ROOT, false))).toBe("string");
    world.elsewhere(`${ROOT}/AGENTS.md`, "x");
    const answer = await call(world, newVersions(), SUGGEST);
    expect(answer.ok).toBe(false);
    expect([...world.files.keys()].filter((p) => p.startsWith("/outside"))).toEqual([]);
  });

  test("a store that is itself a link still works", async () => {
    const world = fake();
    world.dirs.add("/shared/store");
    world.links.set(`${ROOT}/.agents/store`, "/shared/store");
    expect(await placeStore(world.host, ROOT)).toEqual({ root: ROOT, dir: DIR });
    world.elsewhere(`${ROOT}/AGENTS.md`, "x");
    expect((await call(world, newVersions(), SUGGEST)).ok).toBe(true);
    expect(world.files.has("/shared/store/docfix/agents--a-gap.md")).toBe(true);
  });

  test("a host that cannot say where the folder lands is refused", async () => {
    const world = fake();
    world.dirs.add(`${ROOT}/.agents/store`);
    const blind: Host = {
      ...world.host,
      stat: async (path, o) => {
        const at = await world.host.stat(path, o);
        return at && path.endsWith("/docfix") ? { kind: at.kind, size: 0 } : at;
      },
    };
    expect(typeof (await placeStore(blind, ROOT))).toBe("string");
  });

  test("a checkout has a store when .agents/store is there", async () => {
    const world = fake();
    expect(await hasStore(world.host, ROOT)).toBe(false);
    world.dirs.add(`${ROOT}/.agents/store`);
    expect(await hasStore(world.host, ROOT)).toBe(true);
  });

  test("a doc is tracked when git lists it", async () => {
    const world = fake();
    expect(await isTracked(world.host, ROOT, "AGENTS.md")).toBe(true);
    expect(await isTracked(world.host, ROOT, "x.md")).toBe(false);
  });

  test("loading reads the suggestions and leaves what is no suggestion", async () => {
    const world = fake();
    world.elsewhere(`${DIR}/agents-md--a-gap.md`, serialize(suggestion()));
    world.elsewhere(`${DIR}/notes.md`, "no front matter");
    world.elsewhere(`${DIR}/other.txt`, "x");
    const all = await loadAll(world.host, newVersions(), DIR);
    expect(all.map((s) => s.id)).toEqual(["agents-md--a-gap"]);
  });

  test("a suggestion whose id is no file name is not loaded, so it cannot be addressed", async () => {
    const world = fake();
    world.elsewhere(`${DIR}/x.md`, serialize(suggestion({ id: "../../../etc/x" })));
    expect(await loadAll(world.host, newVersions(), DIR)).toEqual([]);
    await expect(
      saveSuggestion(world.host, newVersions(), DIR, suggestion({ id: "../x" })),
    ).rejects.toThrow(/id/);
    await expect(
      removeSuggestion(world.host, newVersions(), DIR, suggestion({ id: "a/b" })),
    ).rejects.toThrow(/id/);
  });

  test("a save of a new suggestion lands, and again over what it read", async () => {
    const world = fake();
    const versions = newVersions();
    const s = suggestion();
    expect(await saveSuggestion(world.host, versions, DIR, s)).toBe(true);
    expect(await saveSuggestion(world.host, versions, DIR, { ...s, claim: "Again" })).toBe(true);
    expect(world.files.get(`${DIR}/${s.id}.md`)?.text).toContain("Again");
  });

  test("a save over a file that was never read is refused: it is not there to be overwritten", async () => {
    const world = fake();
    world.elsewhere(`${DIR}/agents-md--a-gap.md`, "theirs");
    expect(await saveSuggestion(world.host, newVersions(), DIR, suggestion())).toBe(false);
    expect(world.files.get(`${DIR}/agents-md--a-gap.md`)?.text).toBe("theirs");
  });

  test("a save against a file changed since it was read is refused and writes nothing", async () => {
    const world = fake();
    const versions = newVersions();
    const path = `${DIR}/agents-md--a-gap.md`;
    world.elsewhere(path, serialize(suggestion()));
    const [read] = await loadAll(world.host, versions, DIR);
    world.elsewhere(path, serialize(suggestion({ claim: "Theirs" })));
    expect(await saveSuggestion(world.host, versions, DIR, { ...read!, claim: "Mine" })).toBe(
      false,
    );
    expect(world.files.get(path)?.text).toContain("Theirs");
  });

  test("a remove against a changed file is refused, and one against the file as read goes", async () => {
    const world = fake();
    const versions = newVersions();
    const path = `${DIR}/agents-md--a-gap.md`;
    world.elsewhere(path, serialize(suggestion()));
    const [read] = await loadAll(world.host, versions, DIR);
    world.elsewhere(path, serialize(suggestion({ claim: "Theirs" })));
    expect(await removeSuggestion(world.host, versions, DIR, read!)).toBe(false);
    expect(world.files.has(path)).toBe(true);
    const [again] = await loadAll(world.host, versions, DIR);
    expect(await removeSuggestion(world.host, versions, DIR, again!)).toBe(true);
    expect(world.files.has(path)).toBe(false);
  });

  test("CHANGED names the file and says nothing was written", () => {
    expect(CHANGED(suggestion())).toBe(
      "agents-md--a-gap.md was changed by another session since it was read; nothing was written, so look again",
    );
  });
});

describe("a file the model names stays in the repository", () => {
  test("a path inside it is let through", async () => {
    const world = fake();
    world.elsewhere(`${ROOT}/docs/a.md`, "x");
    expect(await confineTarget(world.host, ROOT, "docs/a.md")).toBeUndefined();
  });

  test("a file not there yet is judged by its nearest folder", async () => {
    const world = fake();
    expect(await confineTarget(world.host, ROOT, "docs/new/a.md")).toBeUndefined();
  });

  test("a link out of the repository is refused, for the file and for a folder on its way", async () => {
    const world = fake();
    world.elsewhere("/outside/secret.md", "x");
    world.links.set(`${ROOT}/leak.md`, "/outside/secret.md");
    world.links.set(`${ROOT}/docs`, "/outside");
    expect(await confineTarget(world.host, ROOT, "leak.md")).toMatch(/leaves the repo/);
    expect(await confineTarget(world.host, ROOT, "docs/secret.md")).toMatch(/leaves the repo/);
    expect(await confineTarget(world.host, ROOT, "docs/new.md")).toMatch(/leaves the repo/);
  });

  test("a link inside the repository is fine", async () => {
    const world = fake();
    world.elsewhere(`${ROOT}/real.md`, "x");
    world.links.set(`${ROOT}/alias.md`, `${ROOT}/real.md`);
    expect(await confineTarget(world.host, ROOT, "alias.md")).toBeUndefined();
  });

  test("a repository whose own path is a link is judged by where it lands", async () => {
    const world = fake();
    world.links.set("/link", ROOT);
    world.elsewhere(`${ROOT}/a.md`, "x");
    expect(await confineTarget(world.host, "/link", "a.md")).toBeUndefined();
  });

  test("a stat that throws refuses, and so does a dangling link (no real path)", async () => {
    const world = fake();
    const throws: Host = {
      ...world.host,
      stat: async (path, o) => {
        if (path === `${ROOT}/docs/a.md`) throw new Error("EACCES");
        return world.host.stat(path, o);
      },
    };
    expect(await confineTarget(throws, ROOT, "docs/a.md")).toMatch(/leaves the repo/);
    const rootThrows: Host = {
      ...world.host,
      stat: async () => {
        throw new Error("EACCES");
      },
    };
    expect(await confineTarget(rootThrows, ROOT, "docs/a.md")).toMatch(/leaves the repo/);
    const dangling: Host = {
      ...world.host,
      stat: async (path, o) =>
        path === `${ROOT}/docs/a.md` ? { kind: "other", size: 0 } : world.host.stat(path, o),
    };
    expect(await confineTarget(dangling, ROOT, "docs/a.md")).toMatch(/leaves the repo/);
  });

  test("a host that cannot say where a path lands refuses", async () => {
    const world = fake();
    const blind: Host = {
      ...world.host,
      stat: async () => ({ kind: "file", size: 1 }),
    };
    expect(await confineTarget(blind, ROOT, "docs/a.md")).toMatch(/leaves the repo/);
  });

  test("the tool rejects ../x.md, an absolute path outside the repo, and a link out, and writes nothing", async () => {
    const world = fake({ tracked: ["AGENTS.md", "leak.md"] });
    world.elsewhere("/outside/secret.md", "x");
    world.links.set(`${ROOT}/leak.md`, "/outside/secret.md");
    const versions = newVersions();
    for (const file of [
      "../x.md",
      "/etc/x.md",
      "/outside/secret.md",
      "docs/../../x.md",
      "leak.md",
    ]) {
      const answer = await call(world, versions, { ...SUGGEST, file });
      expect(answer.ok, file).toBe(false);
      expect(answer.text, file).toMatch(/outside this repo|leaves the repo/);
    }
    expect([...world.files.keys()].filter((p) => p.startsWith(DIR))).toEqual([]);
  });
});

describe("the tool", () => {
  test("outside a repository it says so", async () => {
    const answer = await call(fake({ root: null }), newVersions(), SUGGEST);
    expect(answer).toEqual({
      ok: false,
      text: "not inside a git repository, so there are no repo docs to file against",
    });
  });

  test("a file named with pathspec magic or a control character is refused and nothing is written", async () => {
    const world = fake({
      tracked: ["AGENTS.md", "a.md\nstatus: dismissed\nid: y.md"],
    });
    world.elsewhere(`${ROOT}/AGENTS.md`, "x");
    const versions = newVersions();
    for (const file of [
      "*.md",
      ":(glob)**/*.md",
      ":(top)docs/x.md",
      "docs/",
      "x.md/",
      "a.md\nstatus: dismissed\nid: y.md",
      "a\u0000.md",
      "a\r.md",
      "a\t.md",
      "a\u007f.md",
    ]) {
      const answer = await call(world, versions, { ...SUGGEST, file });
      expect(answer.ok, JSON.stringify(file)).toBe(false);
    }
    expect([...world.files.keys()].filter((p) => p.startsWith(DIR))).toEqual([]);
  });

  test("a doc git does not track is refused", async () => {
    const world = fake();
    world.elsewhere(`${ROOT}/docs/nope.md`, "x");
    const answer = await call(world, newVersions(), { ...SUGGEST, file: "docs/nope.md" });
    expect(answer).toEqual({
      ok: false,
      text: "docs/nope.md is not a file git tracks in this repo",
    });
  });

  test("a call plan refuses is answered with its words", async () => {
    const answer = await call(fake(), newVersions(), { ...SUGGEST, claim: "" });
    expect(answer).toEqual({ ok: false, text: "claim is empty" });
  });

  test("a suggestion is filed and the answer is the plan's", async () => {
    const world = fake();
    world.elsewhere(`${ROOT}/AGENTS.md`, "x");
    const answer = await call(world, newVersions(), SUGGEST);
    expect(answer.ok).toBe(true);
    expect(answer.text).toMatch(/^Filed agents--a-gap: seen 1×/);
    expect(world.files.has(`${DIR}/agents--a-gap.md`)).toBe(true);
  });

  test("a call that files nothing answers ok", async () => {
    const world = fake();
    world.elsewhere(`${ROOT}/AGENTS.md`, "x");
    const versions = newVersions();
    await call(world, versions, SUGGEST);
    const again = await call(world, versions, { ...SUGGEST, claim: "Another" });
    expect(again.ok).toBe(true);
    expect(again.text).toMatch(/^Not filed yet: AGENTS.md already has/);
  });

  test("a resolve removes the file", async () => {
    const world = fake();
    world.elsewhere(`${ROOT}/AGENTS.md`, "x");
    const versions = newVersions();
    await call(world, versions, SUGGEST);
    const answer = await call(world, versions, { action: "resolve", id: "agents--a-gap" });
    expect(answer).toEqual({ ok: true, text: "Resolved agents--a-gap." });
    expect(world.files.has(`${DIR}/agents--a-gap.md`)).toBe(false);
  });

  test("a save over a suggestion another session changed since it was read is refused", async () => {
    const world = fake();
    world.elsewhere(`${ROOT}/AGENTS.md`, "x");
    const versions = newVersions();
    await call(world, versions, SUGGEST);
    const path = `${DIR}/agents--a-gap.md`;
    const mine = world.files.get(path)!.text;
    // Another session rewrites the file between this one's read and its write.
    const read = world.host.read.bind(world.host) as Host["read"];
    world.host.read = (async (p: string, o?: { version: string }) => {
      const text = o ? await read(p, o) : await read(p);
      if (p === path && o) world.elsewhere(path, mine.replace("status: open", "status: dismissed"));
      return text;
    }) as Host["read"];
    const answer = await call(world, versions, {
      ...SUGGEST,
      same_as: "agents--a-gap",
      evidence: "AGENTS.md:9 again",
    });
    expect(answer).toEqual({
      ok: false,
      text: "agents--a-gap.md was changed by another session since it was read; nothing was written, so look again",
    });
    expect(world.files.get(path)?.text).toContain("status: dismissed");
  });

  test("a resolve over a changed suggestion is refused and the file stays", async () => {
    const world = fake();
    world.elsewhere(`${ROOT}/AGENTS.md`, "x");
    const versions = newVersions();
    await call(world, versions, SUGGEST);
    const path = `${DIR}/agents--a-gap.md`;
    const read = world.host.read.bind(world.host) as Host["read"];
    world.host.read = (async (p: string, o?: { version: string }) => {
      const text = o ? await read(p, o) : await read(p);
      if (p === path && o) world.elsewhere(path, "theirs");
      return text;
    }) as Host["read"];
    const answer = await call(world, versions, { action: "resolve", id: "agents--a-gap" });
    expect(answer.ok).toBe(false);
    expect(answer.text).toContain("changed by another session");
    expect(world.files.get(path)?.text).toBe("theirs");
  });
});

describe("the first-read reminder", () => {
  const ask = (
    world: ReturnType<typeof fake>,
    reminded: Set<string>,
    paths: string[],
    session = "s1",
  ) => reminderFor(world.host, reminded, { cwd: ROOT, session, paths });

  test("the first read of a tracked doc names the tool; the second says nothing", async () => {
    const world = fake();
    world.dirs.add(`${ROOT}/.agents/store`);
    const reminded = new Set<string>();
    expect(await ask(world, reminded, [`${ROOT}/AGENTS.md`])).toContain("AGENTS.md");
    expect(await ask(world, reminded, ["AGENTS.md"])).toBeUndefined();
  });

  test("another session is reminded again", async () => {
    const world = fake();
    world.dirs.add(`${ROOT}/.agents/store`);
    const reminded = new Set<string>();
    await ask(world, reminded, ["AGENTS.md"], "s1");
    expect(await ask(world, reminded, ["AGENTS.md"], "s2")).toContain("AGENTS.md");
  });

  test("an untracked doc, a file that is no doc, and no paths say nothing", async () => {
    const world = fake();
    world.dirs.add(`${ROOT}/.agents/store`);
    expect(await ask(world, new Set(), ["docs/nope.md"])).toBeUndefined();
    expect(await ask(world, new Set(), ["src/a.ts"])).toBeUndefined();
    expect(await ask(world, new Set(), [])).toBeUndefined();
  });

  test("a checkout without a store, and a folder outside git, are left quiet", async () => {
    expect(await ask(fake(), new Set(), ["AGENTS.md"])).toBeUndefined();
    const outside = fake({ root: null });
    outside.dirs.add(`${ROOT}/.agents/store`);
    expect(await ask(outside, new Set(), ["AGENTS.md"])).toBeUndefined();
  });

  test("a host that throws is no reminder", async () => {
    const world = fake();
    world.host.run = async () => {
      throw new Error("boom");
    };
    expect(await ask(world, new Set(), ["AGENTS.md"])).toBeUndefined();
  });
});
