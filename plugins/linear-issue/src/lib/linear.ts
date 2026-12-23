/**
 * What both clients do around a Linear call and a key's effect, over what the client hands in:
 * reading a tool's result, opening a URL, and carrying out an `Effect`. No imports of a client's
 * API, no Node or DOM APIs.
 */
import type { Drafter, Filed, Form } from "./draft.ts";
import type { Effect } from "./screen.ts";

/** The value of JSON text, or `undefined` when it is not JSON. */
export function parseJson<T = unknown>(text: string): T | undefined {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

/**
 * What a Linear tool answered: its text blocks joined, parsed when they are JSON and the text
 * itself when not. An error throws the first 200 characters of what the server said.
 */
export function toolResult(tool: string, content: readonly object[], isError?: boolean): unknown {
  const text = content
    .map((block) => ("text" in block && typeof block.text === "string" ? block.text : ""))
    .join("\n");
  if (isError) throw new Error(text.slice(0, 200) || `${tool} failed`);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** Opens a URL with the platform's opener; `say` is told when none could. `run` gives an exit code. */
export async function openUrl(
  url: string,
  run: (command: string, args: string[], timeoutMs: number) => Promise<number>,
  say: (message: string) => void,
  platform?: string,
): Promise<void> {
  const candidates: [string, string[]][] =
    platform === "darwin" || platform === "mac"
      ? [
          ["open", [url]],
          ["xdg-open", [url]],
        ]
      : platform === "win32" || platform === "windows"
        ? [["rundll32.exe", ["url.dll,FileProtocolHandler", url]]]
        : [
            ["xdg-open", [url]],
            ["open", [url]],
            ["rundll32.exe", ["url.dll,FileProtocolHandler", url]],
          ];
  for (const [opener, args] of candidates) {
    try {
      if ((await run(opener, args, 5000)) === 0) return;
    } catch {}
  }
  say(`Couldn't open ${url}`);
}

/** What a client does for the effects that are its own, and after a filing. */
export type EffectPorts = {
  drafter(): Drafter;
  hide(): void | Promise<void>;
  discard(): void | Promise<void>;
  /** Merges `patch` into the open draft. */
  set(patch: Partial<Form>): void | Promise<void>;
  /** The draft was written to Linear; `undefined` when it was not (its page says why). */
  filed(
    filed: Filed | undefined,
    effect: { do: "create" | "comment"; open: boolean },
  ): void | Promise<void>;
  /** Opens a filed issue's URL, when the effect asked for it. */
  open(url: string): void | Promise<void>;
};

/**
 * Carries out effects. One runner holds the guard against a second filing while one is on its
 * way to Linear: two presses in a row both find the draft ready before either marks it as sent.
 */
export function effectRunner(): (effect: Effect, ports: EffectPorts) => Promise<void> {
  let isSending = false;
  return async (effect, ports) => {
    switch (effect.do) {
      case "hide":
        return void (await ports.hide());
      case "discard":
        return void (await ports.discard());
      case "retry":
        return ports.drafter().retry();
      case "team":
        return ports.drafter().switchTeam(effect.team);
      case "set":
        return void (await ports.set(effect.patch));
      case "create":
      case "comment": {
        if (isSending) return;
        isSending = true;
        const filed = await ports
          .drafter()
          .submit({ asComment: effect.do === "comment", open: effect.open })
          .finally(() => {
            isSending = false;
          });
        await ports.filed(filed, effect);
        if (filed && effect.open && filed.url) await ports.open(filed.url);
      }
    }
  };
}
