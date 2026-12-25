import { describe, expect, it } from "vitest";
import { importsOf, undeclaredImports } from "./imports.ts";

describe("importsOf", () => {
  it("names each package once, whatever path or form it is imported by", () => {
    expect(
      importsOf(
        [
          'import "typebox";',
          'import { a } from "@scope/pkg/deep.js";',
          'export { b } from "@scope/pkg";',
          "import {",
          "  c,",
          '} from "over-lines";',
          'import fs from "fs";',
          'import { d } from "./chunk.js";',
          '  const text = `import { e } from "in-a-string";`;',
        ].join("\n"),
      ),
    ).toEqual(["@scope/pkg", "over-lines", "typebox"]);
  });
});

describe("undeclaredImports", () => {
  it("leaves out what the package declares as a peer", () => {
    const code = 'import "typebox";\nimport "@earendil-works/pi-tui";\n';
    expect(undeclaredImports(code, { typebox: "*" })).toEqual(["@earendil-works/pi-tui"]);
    expect(undeclaredImports(code)).toEqual(["@earendil-works/pi-tui", "typebox"]);
  });
});
