// The tab's one guarded write: a note changed by the person from here (Dismiss, and Pick or Reject
// on ideas). Over a `Host` (`@agents/host/contract.ts`), imports nothing of Herdr, so specs run it
// on a fake host. It writes nothing when the file changed since the person's text was read, when
// the file is in Claude Code's memory (the note's own flag, or its real path lying in the memory
// folder's real path, which a settings file can point into the store), or when its real path is not `shelf` + its path below the
// store: a link anywhere on the way, in the file or in a folder above it, leads somewhere else.
import type { Condition, Stat, Version } from "@agents/host/contract.ts";

export type WriteRefusal = "memory" | "outside" | "gone" | "changed" | "damaged" | "failed";

export type Written = { ok: true; text: string } | { ok: false; why: WriteRefusal; text: string };

export interface WriteStat {
  kind: Stat["kind"];
  realPath?: string;
  version?: Version;
}

export interface WriteHost {
  stat(path: string, o?: { version?: boolean }): Promise<WriteStat | null | undefined>;
  read(path: string, o: Condition): Promise<string | undefined>;
  write(path: string, text: string, o?: Condition): Promise<boolean>;
}

export interface GuardedWriteOptions {
  shelf?: string;
  path?: string;
  file?: string;
  expected: string;
  text: string;
  memory?: boolean;
  /** The memory folder (`snapshot.memory`), null when there is none; its real path is compared with the file's. */
  memoryDir?: string | null;
}

const name = (path: string): string | undefined => path.split("/").pop();

/**
 * Replaces `expected` with `text` in the file at `file`, a note whose path below the store is
 * `path`, in the store whose real folder is `shelf`.
 */
export async function guardedWrite(
  host: WriteHost,
  { shelf, path, file, expected, text, memory = false, memoryDir = null }: GuardedWriteOptions,
): Promise<Written> {
  const refuse = (why: WriteRefusal, words: string): Written => ({
    ok: false,
    why,
    text: `${words} Nothing was written.`,
  });
  const label = name(path ?? file ?? "") || "The file";
  if (memory)
    return refuse("memory", `${label} is in Claude Code's memory, which is not changed from here.`);
  // A text holding U+FFFD may have lost bytes when it was read: writing it would make that final.
  if (expected.includes("\uFFFD") || text.includes("\uFFFD"))
    return refuse("damaged", `${label} holds text that could not be read as it is.`);
  const parts = String(path ?? "").split("/");
  if (!shelf || !file || parts.some((p) => !p || p === "." || p === ".."))
    return refuse("outside", `${label} is not a plain file of the store.`);
  const real = `${shelf}/${parts.join("/")}`;
  const leaves = (): Written => refuse("outside", `${label} leads outside the store.`);
  try {
    const at = await host.stat(file, { version: true });
    if (!at) return refuse("gone", `${label} is gone.`);
    if (memoryDir) {
      const home = (await host.stat(memoryDir))?.realPath ?? memoryDir;
      if (at.realPath === home || at.realPath?.startsWith(`${home}/`))
        return refuse(
          "memory",
          `${label} is in Claude Code's memory, which is not changed from here.`,
        );
    }
    if (at.kind !== "file" || at.realPath !== real) return leaves();
    if (at.version === undefined) return refuse("failed", `${label} can't be checked.`);
    if ((await host.read(file, { version: at.version })) !== expected)
      return refuse("changed", `${label} changed since it was read.`);
    // Looked at again as late as can be: a link put in since the first look is caught here, and
    // what can still slip in is whatever happens between this look and the write below.
    const again = await host.stat(file);
    if (again?.realPath !== real) return leaves();
    const done = await host.write(file, text, { version: at.version });
    return done ? { ok: true, text } : refuse("changed", `${label} changed while it was written.`);
  } catch {
    return refuse("failed", `${label} couldn't be written.`);
  }
}
