import { describe, expect, test } from "vitest";
import type { Line } from "@agents/kit-core/lines.ts";
import { scrollPane } from "@agents/kit-core/paint/claude.tsx";

describe("scrollPane", () => {
  test("a hit used in the head and the foot gets two addresses", () => {
    const Box = "Box" as never;
    const Button = "Button" as never;
    const k = { Box, Button, Text: "Text" as never, Markdown: "Markdown" as never };
    const row = (text: string): Line => ({ spans: [{ text, hit: "go" }] });
    const keys: unknown[] = [];
    const walk = (n: unknown): void => {
      if (Array.isArray(n)) return n.forEach(walk);
      const el = n as { type?: unknown; key?: unknown; props?: { children?: unknown } } | null;
      if (!el || typeof el !== "object") return;
      if (el.type === Button) keys.push(el.key);
      walk(el.props?.children);
    };
    walk(
      scrollPane(
        k,
        { head: [row("a")], body: [{ spans: [{ text: "b" }] }], foot: [row("c")] },
        { press: () => {} },
      ),
    );
    expect(keys).toEqual(["go", "go#1"]);
  });
});
