import { ABSENT } from "@agents/host/contract.ts";
import { describe, expect, it } from "vitest";

import { createWordState, forgetDraft, isShellDraft, wordsOver, wordsToAdd } from "./words.ts";
import type { WordHost } from "./words.ts";

const PERSONAL = "/home/x/.config/spellfix/personal.dic";

/** A host with a few files and a hunspell that rejects `rejects` and answers `-a` as it is told. */
function fake(files: Record<string, string> = {}, rejects: string[] = [], exitCode = 0) {
  const store = new Map(Object.entries(files));
  const versions = new Map<string, number>(Object.keys(files).map((p) => [p, 1]));
  const calls: string[] = [];
  const bump = (path: string) => versions.set(path, (versions.get(path) ?? 1) + 1);
  const host: WordHost = {
    run: async (argv, o) => {
      if (argv[0] === "missing") return undefined;
      calls.push(`run ${argv.slice(1).join(" ")} <<${JSON.stringify(o?.stdin)}`);
      if (exitCode !== 0) return { exitCode, stdout: "", stderr: "boom\n" };
      const lines = (o?.stdin ?? "").split("\n").filter(Boolean);
      if (argv[1] === "-l") {
        return {
          exitCode: 0,
          stdout: lines.filter((w) => rejects.includes(w)).join("\n"),
          stderr: "",
        };
      }
      const stdout = lines
        .filter((l) => l.startsWith("^") && rejects.includes(l.slice(1)))
        .map((l) => `& ${l.slice(1)} 3 0: the, then, thee\n`)
        .join("");
      return { exitCode: 0, stdout, stderr: "" };
    },
    read: (async (path: string, o?: { version?: string }) => {
      const text = store.get(path);
      if (text === undefined) throw new Error(`ENOENT ${path}`);
      return o?.version !== undefined && o.version !== String(versions.get(path) ?? 1)
        ? undefined
        : text;
    }) as WordHost["read"],
    write: async (path, text, o) => {
      calls.push(`write ${path}`);
      if (o?.version === ABSENT && store.has(path)) return false;
      if (
        o?.version !== undefined &&
        o.version !== ABSENT &&
        o.version !== String(versions.get(path) ?? 1)
      )
        return false;
      store.set(path, text);
      bump(path);
      return true;
    },
    stat: async (path) =>
      store.has(path)
        ? { kind: "file", size: 0, version: String(versions.get(path) ?? 1) }
        : undefined,
  };
  return { host, store, calls, bump };
}

function over(
  f: ReturnType<typeof fake>,
  o: { personal?: string; say?: (m: string) => void } = {},
) {
  const state = createWordState();
  const said: string[] = [];
  const words = wordsOver(
    f.host,
    {
      hunspell: "hunspell",
      dictionaries: "en_US",
      personal: o.personal ?? "",
      say: o.say ?? ((m) => void said.push(m)),
    },
    state,
  );
  return { words, state, said };
}

describe("findMisses", () => {
  it("sends the distinct candidates to hunspell -l on stdin and keeps the rejected ones", async () => {
    const f = fake({}, ["teh"]);
    const { words } = over(f);
    const misses = await words.findMisses("teh cat and teh dog");
    expect(misses.map((m) => [m.word, m.start])).toEqual([
      ["teh", 0],
      ["teh", 12],
    ]);
    expect(f.calls[0]).toBe('run -l -d en_US <<"teh\\ncat\\nand\\ndog\\n"');
  });

  it("passes the personal dictionary to hunspell with -p", async () => {
    const f = fake({ [PERSONAL]: "" }, ["teh"]);
    await over(f, { personal: PERSONAL }).words.findMisses("teh");
    expect(f.calls[0]).toContain(`-p ${PERSONAL}`);
  });

  it("leaves out words the person skipped", async () => {
    const f = fake({}, ["teh"]);
    const { words, state } = over(f);
    state.ignored.add("teh");
    expect(await words.findMisses("teh")).toEqual([]);
    expect(f.calls).toEqual([]);
  });

  it("does not check a draft that starts with !", async () => {
    const f = fake({}, ["teh"]);
    const { words } = over(f);
    expect(await words.findMisses("!echo teh")).toEqual([]);
    expect(await words.findMisses("  !!ls teh")).toEqual([]);
    expect(f.calls).toEqual([]);
    expect(isShellDraft("!x")).toBe(true);
    expect(isShellDraft("hello !")).toBe(false);
  });

  it("finds none and warns once when hunspell fails", async () => {
    const f = fake({}, ["teh"], 2);
    const { words, said } = over(f);
    expect(await words.findMisses("teh")).toEqual([]);
    expect(await words.findMisses("teh")).toEqual([]);
    expect(said).toEqual(["spellfix: hunspell failed: boom"]);
  });

  it("says hunspell could not run when it does not start, and warns again after a new session", async () => {
    const f = fake({}, ["teh"]);
    const said: string[] = [];
    const state = createWordState();
    const words = wordsOver(
      f.host,
      { hunspell: "missing", dictionaries: "en_US", personal: "", say: (m) => void said.push(m) },
      state,
    );
    expect(await words.findMisses("teh")).toEqual([]);
    expect(said).toEqual(["spellfix: hunspell failed: could not run missing"]);
    await words.findMisses("teh");
    expect(said).toHaveLength(1);
    state.warned = false;
    await words.findMisses("teh");
    expect(said).toHaveLength(2);
  });

  it("does not use up the warning when say reports it was not shown", async () => {
    const f = fake({}, ["teh"], 2);
    let shown = false;
    const said: string[] = [];
    const { words } = over(f, {
      say: (m) => {
        said.push(m);
        return shown;
      },
    });
    await words.findMisses("teh");
    shown = true;
    await words.findMisses("teh");
    await words.findMisses("teh");
    expect(said).toHaveLength(2);
  });
});

describe("knownWords", () => {
  it("answers the words hunspell accepts", async () => {
    const f = fake({}, ["Claude"]);
    const known = await over(f).words.knownWords(["Claude", "CLAUDE", "cat"]);
    expect([...known]).toEqual(["CLAUDE", "cat"]);
  });

  it("asks nothing for no words, and answers none when hunspell fails", async () => {
    const f = fake({}, [], 1);
    const { words } = over(f);
    expect((await words.knownWords([])).size).toBe(0);
    expect(f.calls).toEqual([]);
    expect((await words.knownWords(["a"])).size).toBe(0);
  });
});

describe("suggest", () => {
  it("answers hunspell's first suggestions, none for an accepted word", async () => {
    const f = fake({}, ["teh"]);
    const { words } = over(f);
    expect(await words.suggest("teh", 2)).toEqual(["the", "then"]);
    expect(await words.suggest("cat", 2)).toEqual([]);
  });
});

describe("addWords", () => {
  it("creates a missing personal dictionary before it adds the word, and says it was added", async () => {
    const f = fake();
    const { words, state } = over(f, { personal: PERSONAL });
    expect(await words.addWords(["Jepsen"])).toBe(true);
    expect(f.store.get(PERSONAL)).toBe("");
    expect(f.calls.map((c) => c.split(" ")[0])).toEqual(["write", "run"]);
    expect(f.calls[0]).toBe(`write ${PERSONAL}`);
    expect(f.calls[1]).toContain("*Jepsen");
    expect(state.ignored.has("Jepsen")).toBe(true);
  });

  it("leaves an existing personal dictionary as it is", async () => {
    const f = fake({ [PERSONAL]: "kept\n" });
    expect(await over(f, { personal: PERSONAL }).words.addWords(["Jepsen"])).toBe(true);
    expect(f.store.get(PERSONAL)).toBe("kept\n");
  });

  it("does not say added without a personal dictionary, and runs nothing", async () => {
    const f = fake();
    const { words, state } = over(f);
    expect(await words.addWords(["Jepsen"])).toBe(false);
    expect(f.calls).toEqual([]);
    // The word is still skipped for the draft.
    expect(state.ignored.has("Jepsen")).toBe(true);
  });

  it("does not say added for no words, or when hunspell failed", async () => {
    const f = fake({ [PERSONAL]: "" }, [], 1);
    const { words } = over(f, { personal: PERSONAL });
    expect(await words.addWords([])).toBe(false);
    expect(await words.addWords(["a"])).toBe(false);
  });
});

describe("removeWords", () => {
  it("takes the words out of the file, keeps the others and forgets they were skipped", async () => {
    const f = fake({ [PERSONAL]: "Jepsen\nkeep/S\nfoo\n" });
    const { words, state } = over(f, { personal: PERSONAL });
    state.ignored.add("Jepsen");
    await words.removeWords(["Jepsen", "foo"]);
    expect(f.store.get(PERSONAL)).toBe("keep/S\n");
    expect(state.ignored.has("Jepsen")).toBe(false);
    expect(state.unadded.has("Jepsen")).toBe(true);
  });

  it("writes nothing when the file holds none of the words", async () => {
    const f = fake({ [PERSONAL]: "keep\n" });
    await over(f, { personal: PERSONAL }).words.removeWords(["other"]);
    expect(f.calls).toEqual([]);
  });

  it("reads again and writes over the new text when the file changed in between", async () => {
    const f = fake({ [PERSONAL]: "a\nb\n" });
    const { host } = f;
    let first = true;
    const racing: WordHost = {
      ...host,
      read: (async (path: string, o?: { version?: string }) => {
        const text = await (host.read as (p: string, o?: object) => Promise<string | undefined>)(
          path,
          o,
        );
        if (first) {
          first = false;
          f.store.set(PERSONAL, "a\nb\nc\n");
          f.bump(PERSONAL);
        }
        return text;
      }) as WordHost["read"],
    };
    const state = createWordState();
    const words = wordsOver(
      racing,
      { hunspell: "hunspell", dictionaries: "en_US", personal: PERSONAL, say: () => undefined },
      state,
    );
    await words.removeWords(["a"]);
    expect(f.store.get(PERSONAL)).toBe("b\nc\n");
  });

  it("says it could not edit a dictionary it cannot read", async () => {
    const f = fake();
    const { words, said } = over(f, { personal: PERSONAL });
    await words.removeWords(["a"]);
    expect(said[0]).toMatch(`spellfix: couldn't edit ${PERSONAL}`);
  });

  it("only forgets the words without a personal dictionary", async () => {
    const f = fake();
    const { words, state, said } = over(f);
    await words.removeWords(["a"]);
    expect(state.unadded.has("a")).toBe(true);
    expect(said).toEqual([]);
  });
});

describe("session state", () => {
  it("forgets the draft's skipped and taken-back words, not the warning", () => {
    const state = createWordState();
    state.ignored.add("a");
    state.unadded.add("b");
    state.warned = true;
    forgetDraft(state);
    expect([state.ignored.size, state.unadded.size, state.warned]).toEqual([0, 0, true]);
  });
});

describe("readAnswer", () => {
  const flaggedOf = (text: string, ...ws: string[]) =>
    ws.map((word) => ({ word, start: text.indexOf(word), end: text.indexOf(word) + word.length }));

  it("reads an XML reply: a fix, a correct word and an extra outside the flagged words", async () => {
    const draft = "teh Jepsen form here";
    const reply = [
      `<word text="teh" verdict="fix">the</word>`,
      `<word text="Jepsen" verdict="correct"/>`,
      `<extra word="form" nth="1">from</extra>`,
    ].join("\n");
    const { words } = over(fake());
    const a = await words.readAnswer(reply, draft, flaggedOf(draft, "teh", "Jepsen"), false);
    expect(a.verdicts.get("teh")).toEqual({ kind: "fix", word: "the" });
    expect(a.verdicts.get("Jepsen")).toEqual({ kind: "correct" });
    expect(a.extras).toEqual([{ word: "form", start: 11, end: 15, fix: "from" }]);
  });

  it("reads a JSON reply the same way", async () => {
    const draft = "teh cat";
    const reply = JSON.stringify({
      words: [{ text: "teh", verdict: "fix", fix: "the" }],
      extras: [],
    });
    const { words } = over(fake());
    const a = await words.readAnswer(reply, draft, flaggedOf(draft, "teh"), true);
    expect(a.verdicts.get("teh")).toEqual({ kind: "fix", word: "the" });
  });

  it("turns a correct lowercase word into a fix when its capitalised form passes hunspell", async () => {
    const draft = "ask claude now";
    const reply = `<word text="claude" verdict="correct"/>`;
    // hunspell rejects the lowercase form only.
    const { words } = over(fake({}, ["claude"]));
    const a = await words.readAnswer(reply, draft, flaggedOf(draft, "claude"), false);
    expect(a.verdicts.get("claude")).toEqual({ kind: "fix", word: "Claude" });
  });

  it("reads no answer from an empty reply", async () => {
    const { words } = over(fake());
    const a = await words.readAnswer("", "teh", flaggedOf("teh", "teh"), true);
    expect([a.verdicts.size, a.extras.length]).toEqual([0, 0]);
  });
});

describe("wordsToAdd", () => {
  it("leaves out words that were skipped or taken back", () => {
    const state = createWordState();
    state.ignored.add("a");
    state.unadded.add("b");
    const verdicts = new Map<string, import("./spellfix.ts").Verdict>([
      ["a", { kind: "correct" }],
      ["b", { kind: "correct" }],
      ["c", { kind: "correct" }],
      ["d", { kind: "fix", word: "e" }],
    ]);
    expect(wordsToAdd(state, verdicts)).toEqual(["c"]);
  });
});
