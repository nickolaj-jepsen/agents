import { describe, expect, test } from "vitest";

import { hasImage, isMentioning, mentions, withImages, withoutImages } from "./files.ts";

describe("a pasted image", () => {
  test("becomes a mention of its file, in the order they were pasted", () => {
    expect(hasImage("like [Image #3]")).toBe(true);
    expect(withImages("like [Image #3], not [Image #5]", ["/t/a.png", "/t/b.png"])).toBe(
      'like @"/t/a.png", not @/t/b.png',
    );
    expect(withImages("[Image #10] over [Image #9]", ["/t/9.png", "/t/10.png"])).toBe(
      "@/t/10.png over @/t/9.png",
    );
    expect(withImages("like[Image #1][Image #2]", ["/t/a.png", "/t/b.png"])).toBe(
      "like @/t/a.png @/t/b.png",
    );
    expect(withImages("[Image #1] and [Image #1]", ["/t/a.png"])).toBe("@/t/a.png and @/t/a.png");
    expect(withImages("[Image #1]", ["/my files/a.png"])).toBe('@"/my files/a.png"');
  });

  test("with no file is left out, and the others keep theirs", () => {
    expect(withImages("[Image #1] or [Image #2]", [undefined, "/t/b.png"])).toBe(" or @/t/b.png");
    expect(withoutImages("like this [Image #1]")).toBe("like this");
    expect(withoutImages("[Image #1]")).toBe("");
    expect(withoutImages("  as typed ")).toBe("  as typed ");
    expect(hasImage("no picture")).toBe(false);
  });
});

describe("a mention", () => {
  test("is being typed while the caret stands in it", () => {
    expect(isMentioning("see @not", 8)).toBe(true);
    expect(isMentioning("@", 1)).toBe(true);
    expect(isMentioning('see @"my fi', 11)).toBe(true);
    expect(isMentioning("see @not ", 9)).toBe(false);
    expect(isMentioning("me@example.com", 14)).toBe(false);
  });

  test("gives its path, without lines or the punctuation after it", () => {
    expect(mentions('see @src/a.ts#L3-9, @"my file.md" and @b.md.')).toEqual([
      "src/a.ts",
      "my file.md",
      "b.md",
    ]);
    expect(mentions("mail me@example.com")).toEqual([]);
  });
});
