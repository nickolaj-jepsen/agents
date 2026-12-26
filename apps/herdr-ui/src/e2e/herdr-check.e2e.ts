// Herdr's own compile check of a mod: `herdr-app check <mod>` type-checks `main.js` and the files it
// imports against the kit the app hands a mod (`gpui-kit`, `gpui-base`, `herdr`). It writes
// `gpui-kit.d.ts` and `jsconfig.json` into the folder it checks, so it runs on a scratch copy: the
// artifact holds the mods and the layout and nothing else (see artifact.spec.ts).
//
// Also checks that the committed `src/types/herdr.d.ts` snapshot matches what `herdr-app` emits.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { extractHerdrTypes, findHerdrApp } from "../../scripts/sync-types.ts";

const mods = fileURLToPath(new URL("../../dist/mods", import.meta.url));
const snapshotPath = fileURLToPath(new URL("../types/herdr.d.ts", import.meta.url));

/** The Herdr app to check with: `HERDR_APP`, or the one on `PATH`. */
const app = findHerdrApp();

/** A copy of the mods to check, so nothing the app generates lands in the app's sources. */
const scratch = app ? mkdtempSync(join(tmpdir(), "herdr-ui-check-")) : "";

if (app) cpSync(mods, scratch, { recursive: true });

afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

describe.skipIf(!app)("herdr-app check", () => {
  for (const { name } of app ? readdirSync(mods, { withFileTypes: true }) : []) {
    test(`${name} compiles`, () => {
      // spawnSync, not execFileSync: the warnings are on stderr, which a passing check drops.
      const { stdout, stderr } = spawnSync(app as string, ["check", join(scratch, name)], {
        encoding: "utf8",
        timeout: 120_000,
      });
      const output = `${stdout}${stderr}`;
      // `init()` runs for real under check: it must start nothing (guard with `checking()`).
      expect(output).not.toContain("runs for real");
      expect(output).not.toContain("stranded script tasks");
      expect(output).toContain(`check passed: ${join(scratch, name)}`);
    });
  }

  test("committed src/types/herdr.d.ts matches the installed herdr-app", () => {
    const generated = join(scratch, "nested-answer", "gpui-kit.d.ts");
    if (!existsSync(generated)) {
      spawnSync(app as string, ["check", join(scratch, "nested-answer")], {
        encoding: "utf8",
        timeout: 120_000,
      });
    }
    const expected = extractHerdrTypes(readFileSync(generated, "utf8"));
    const committed = readFileSync(snapshotPath, "utf8");
    expect(committed, "Herdr types drifted: run `node apps/herdr-ui/scripts/sync-types.ts`").toBe(
      expected,
    );
  });
});
