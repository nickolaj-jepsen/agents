/**
 * Spellfix's word layer, which both halves share: finding the words hunspell rejects, the personal
 * dictionary, the model's answer read once, and the state a session keeps about the words. It runs
 * `hunspell` and reads and writes the dictionary through a small host, a `Pick` of the host
 * contract, so a spec hands in a fake and each half hands in its own.
 */
import { ABSENT } from "@agents/host/contract.ts";
import type { Host } from "@agents/host/contract.ts";

import {
  addInput,
  autoAdds,
  candidates,
  caseVariants,
  hunspellArgs,
  parseJsonReply,
  parseReply,
  parseSuggestions,
  placeExtras,
  recase,
  suggestInput,
  withoutWords,
} from "./spellfix.ts";
import type { Extra, Miss, Verdict } from "./spellfix.ts";

/** What the word layer needs of a host. */
export type WordHost = Pick<Host, "run" | "read" | "write" | "stat">;

/** How long hunspell may take for one call. */
const HUNSPELL_MS = 5000;
/** How long a draft stands unedited before it is checked. */
export const CHECK_DELAY_MS = 300;
/** How long a flagged draft stands unedited before the model check is prefetched. */
export const PREFETCH_DELAY_MS = 1500;

export type WordConfig = {
  /** The hunspell executable. */
  hunspell: string;
  /** Comma-separated hunspell dictionaries, as `-d` takes them. */
  dictionaries: string;
  /** The personal word list, or empty for none. */
  personal: string;
  /**
   * Tells the person something went wrong. Answers `false` when it was not shown, which leaves the
   * warning about hunspell to be given again.
   */
  say(message: string): boolean | void;
};

/** What a session keeps about words: those skipped, those taken back, and whether hunspell was warned of. */
export type WordState = {
  /** Words skipped, forgotten once the draft is submitted or cleared. */
  ignored: Set<string>;
  /** Auto-added words taken back: the answer leaves them flagged for the rest of the draft. */
  unadded: Set<string>;
  /** Whether the person was told hunspell failed; a new session may be told again. */
  warned: boolean;
};

export function createWordState(): WordState {
  return { ignored: new Set(), unadded: new Set(), warned: false };
}

/** A submitted or cleared draft starts with no skipped and no taken-back words. */
export function forgetDraft(state: WordState) {
  state.ignored.clear();
  state.unadded.clear();
}

/** A draft the harness runs as a shell command (`!cmd`, `!!cmd`) is not prose to check. */
export function isShellDraft(text: string): boolean {
  return text.trimStart().startsWith("!");
}

/** The model's answer for a draft, once read: a verdict per word and the typos outside them. */
export type Answer = { verdicts: Map<string, Verdict>; extras: Extra[] };

export type Words = {
  /** The candidates hunspell rejects, skipped words excluded; none for a shell draft or when hunspell fails. */
  findMisses(text: string): Promise<Miss[]>;
  /** The words of `words` hunspell accepts; none when it fails. */
  knownWords(words: readonly string[]): Promise<Set<string>>;
  /** hunspell's first `limit` suggestions for `word`. */
  suggest(word: string, limit: number): Promise<string[]>;
  /** Skips the words for the draft and adds them to the personal dictionary; whether a dictionary took them. */
  addWords(words: readonly string[]): Promise<boolean>;
  /** Takes words back out of the personal dictionary, which hunspell itself cannot do. */
  removeWords(words: readonly string[]): Promise<void>;
  /** Makes the personal dictionary when there is none: hunspell neither creates nor saves into a missing one. */
  ensurePersonal(): Promise<void>;
  /**
   * Reads the model's `reply` to a check of `draft`: parses it, turns a casing slip into a fix
   * (`claude` passes as `Claude`) and places the typos outside the flagged words.
   */
  readAnswer(
    reply: string,
    draft: string,
    flagged: readonly Miss[],
    isJson: boolean,
  ): Promise<Answer>;
};

export function wordsOver(host: WordHost, config: WordConfig, state: WordState): Words {
  async function hunspell(mode: "-l" | "-a", stdin: string): Promise<string | undefined> {
    const ran = await host.run(
      [config.hunspell, ...hunspellArgs(mode, config.dictionaries, config.personal)],
      { stdin, timeoutMs: HUNSPELL_MS },
    );
    if (ran?.exitCode === 0) return ran.stdout;
    if (!state.warned) {
      const why = ran
        ? ran.stderr.trim() || `exit ${ran.exitCode}`
        : `could not run ${config.hunspell}`;
      state.warned = config.say(`spellfix: hunspell failed: ${why}`) !== false;
    }
    return undefined;
  }

  async function ensurePersonal() {
    if (!config.personal) return;
    // Only while there is none: an existing list is never written over.
    await host.write(config.personal, "", { version: ABSENT }).catch(() => false);
  }

  async function knownWords(words: readonly string[]): Promise<Set<string>> {
    if (words.length === 0) return new Set();
    const stdout = await hunspell("-l", `${words.join("\n")}\n`);
    if (stdout === undefined) return new Set();
    const bad = new Set(stdout.split("\n"));
    return new Set(words.filter((w) => !bad.has(w)));
  }

  return {
    async findMisses(text) {
      if (isShellDraft(text)) return [];
      const words = candidates(text).filter((w) => !state.ignored.has(w.word));
      if (words.length === 0) return [];
      const stdout = await hunspell("-l", `${[...new Set(words.map((w) => w.word))].join("\n")}\n`);
      if (stdout === undefined) return [];
      const bad = new Set(stdout.split("\n").filter(Boolean));
      return words.filter((w) => bad.has(w.word));
    },

    knownWords,

    async suggest(word, limit) {
      const stdout = await hunspell("-a", suggestInput(word));
      return stdout === undefined ? [] : parseSuggestions(stdout, limit);
    },

    async addWords(words) {
      for (const word of words) state.ignored.add(word);
      if (!config.personal || words.length === 0) return false;
      await ensurePersonal();
      return (await hunspell("-a", addInput(words))) !== undefined;
    },

    async removeWords(words) {
      for (const word of words) {
        state.ignored.delete(word);
        state.unadded.add(word);
      }
      const path = config.personal;
      if (!path) return;
      try {
        // Hunspell appends to this file from its own process: write only over the text read, and
        // read again when it changed in between.
        for (let attempt = 0; attempt < 3; attempt++) {
          const version = (await host.stat(path, { version: true }))?.version;
          const before =
            version === undefined ? await host.read(path) : await host.read(path, { version });
          if (before === undefined) continue;
          const after = withoutWords(before, words);
          if (after === before) return;
          if (await host.write(path, after, version === undefined ? undefined : { version }))
            return;
        }
        config.say(`spellfix: couldn't edit ${path}: it kept changing`);
      } catch (error) {
        config.say(`spellfix: couldn't edit ${path}: ${String(error)}`);
      }
    },

    ensurePersonal,

    async readAnswer(reply, draft, flagged, isJson) {
      const distinct = new Set(flagged.map((m) => m.word));
      const { verdicts, found } = (isJson ? parseJsonReply : parseReply)(reply, draft, distinct);
      const variants = [...verdicts].flatMap(([word, v]) =>
        v.kind === "correct" ? caseVariants(word) : [],
      );
      recase(verdicts, await knownWords(variants));
      return { verdicts, extras: placeExtras(draft, found, flagged) };
    },
  };
}

/** The words the model calls correct, for the personal dictionary: none a person skipped or took back. */
export function wordsToAdd(state: WordState, verdicts: ReadonlyMap<string, Verdict>): string[] {
  return autoAdds(verdicts, (word) => state.unadded.has(word) || state.ignored.has(word));
}
