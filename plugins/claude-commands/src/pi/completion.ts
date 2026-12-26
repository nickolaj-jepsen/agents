import { CustomEditor, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { AutocompleteProvider } from "@earendil-works/pi-tui";

// The leading slash menu belongs to pi. Only complete a separate word in prose.
function inlinePrefix(lines: string[], line: number, col: number) {
  const first = lines[0]?.trimStart() ?? "";
  if (first.startsWith("/") || first.startsWith("!")) return;
  const row = lines[line] ?? "";
  if (!/^(?:$|[\s.,;:!?)])/.test(row.slice(col))) return;
  return row.slice(0, col).match(/(?<=^|\s)\/[a-z0-9-]*$/)?.[0];
}

type Applied = { lines: string[]; cursorLine: number; cursorCol: number };

function withSkills(
  current: AutocompleteProvider,
  onApplied?: (result: Applied) => void,
): AutocompleteProvider {
  return {
    ...(current.triggerCharacters && { triggerCharacters: current.triggerCharacters }),
    async getSuggestions(lines, line, col, options) {
      const prefix = inlinePrefix(lines, line, col);
      if (prefix) {
        // Ask pi's slash menu for its own ranking, descriptions and enabled skills.
        // Include the namespace so typing /s doesn't match the "s" in every "skill:".
        const query = "/skill:" + prefix.slice(1);
        const menu = await current.getSuggestions([query], 0, query.length, {
          signal: options.signal,
        });
        const items = menu?.items.flatMap((item) => {
          const name = item.value.match(/^skill:([a-z0-9-]+)$/)?.[1];
          return name ? [{ ...item, value: "/" + name, label: "/" + name, inlineSkill: true }] : [];
        });
        if (items?.length) return { prefix, items };
        if (!options.force) return null;
      }
      return current.getSuggestions(lines, line, col, options);
    },
    applyCompletion(lines, line, col, item, prefix) {
      if (!("inlineSkill" in item)) return current.applyCompletion(lines, line, col, item, prefix);
      const row = lines[line] ?? "";
      const before = row.slice(0, Math.max(0, col - prefix.length));
      const after = row.slice(col);
      const completed = before + item.value + (after ? "" : " ");
      const next = [...lines];
      next[line] = completed + after;
      const result: Applied = {
        lines: next,
        cursorLine: line,
        cursorCol: completed.length + (after.startsWith(" ") ? 1 : 0),
      };
      onApplied?.(result);
      return result;
    },
    shouldTriggerFileCompletion: (...args) =>
      current.shouldTriggerFileCompletion?.(...args) ?? true,
  };
}

type Draft = Pick<CustomEditor, "getCursor" | "getLines" | "isShowingAutocomplete">;

export default function completion(pi: ExtensionAPI) {
  // pi reserves "/" and drops it from provider.triggerCharacters. Nudge its
  // own menu on edits only; if the internal hook disappears, Tab still works.
  let previous: string | undefined;
  let previousText = "";
  function onApplied(result: Applied) {
    previous = inlinePrefix(result.lines, result.cursorLine, result.cursorCol);
    previousText = result.lines.join("\n");
  }
  function onEdit(editor: Draft) {
    const lines = editor.getLines();
    const text = lines.join("\n");
    const { line, col } = editor.getCursor();
    const prefix = inlinePrefix(lines, line, col);
    const textChanged = text !== previousText;
    const changed = prefix !== previous;
    previous = prefix;
    previousText = text;
    if (
      textChanged &&
      changed &&
      prefix &&
      !editor.isShowingAutocomplete?.() &&
      "tryTriggerAutocomplete" in editor &&
      typeof editor.tryTriggerAutocomplete === "function"
    )
      editor.tryTriggerAutocomplete();
  }

  // prompt-frame owns the editor when installed. Use its edit hook instead of replacing it.
  let bridge: unknown;
  pi.events.on("fireproof:editor-hooks:offer", (offer) => {
    if (
      !offer ||
      offer === bridge ||
      typeof offer !== "object" ||
      !("add" in offer) ||
      typeof offer.add !== "function"
    )
      return;
    bridge = offer;
    offer.add({ onEdit });
  });
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui" || !ctx.hasUI) return;
    previous = undefined;
    previousText = "";
    pi.events.emit("fireproof:editor-hooks:request", undefined);
    ctx.ui.addAutocompleteProvider((current) => withSkills(current, onApplied));
    if (bridge || ctx.ui.getEditorComponent()) return;
    class SkillEditor extends CustomEditor {
      override handleInput(data: string) {
        super.handleInput(data);
        onEdit(this);
      }
    }
    ctx.ui.setEditorComponent((...args) => new SkillEditor(...args));
  });
}
