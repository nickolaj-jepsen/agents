/**
 * `node scripts/sync-types.ts`: snapshots Herdr's generated `gpui-kit.d.ts` into
 * `src/types/herdr.d.ts`, stripping the Node-compatibility shims (`buffer`, `path`, `process`, …)
 * that collide with `@types/node` in this workspace's specs and scripts.
 *
 * `src/e2e/herdr-check.e2e.ts` imports `extractHerdrTypes` and asserts that the committed snapshot
 * still matches the installed `herdr-app`.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NODE_SHIM_START = '\ndeclare module "buffer" {';
const HERDR_MODULE_START = '\ndeclare module "herdr" {';
const HEADER = [
  "// Snapshot of Herdr's generated `gpui-kit.d.ts` (without the Node-compatibility shims that",
  "// collide with `@types/node`). Regenerate with `node apps/herdr-ui/scripts/sync-types.ts`.",
  "// Drift is checked by `apps/herdr-ui/src/e2e/herdr-check.e2e.ts`.",
  "",
].join("\n");

/** Extracts Herdr/GPUI module declarations and storage globals from raw `gpui-kit.d.ts`. */
export function extractHerdrTypes(raw: string): string {
  const start = raw.indexOf(NODE_SHIM_START);
  const herdr = raw.indexOf(HERDR_MODULE_START);
  if (start < 0 || herdr < 0 || herdr <= start) {
    throw new Error("sync-types: unexpected gpui-kit.d.ts layout; markers not found");
  }
  const gpui = raw.slice(0, start).trimEnd();
  const rest = raw.slice(herdr + 1);
  return `${HEADER}${gpui}\n\n${rest}`;
}

/** Finds `herdr-app` from `HERDR_APP` or `PATH`. */
export function findHerdrApp(): string | undefined {
  return (
    process.env.HERDR_APP ??
    (process.env.PATH ?? "")
      .split(delimiter)
      .map((dir) => join(dir, "herdr-app"))
      .find((file) => existsSync(file))
  );
}

/** Runs `herdr-app check` on a scratch copy of a built mod and returns its raw `gpui-kit.d.ts`. */
export function captureRawHerdrTypes(appBin: string, builtModDir: string): string {
  const scratch = mkdtempSync(join(tmpdir(), "herdr-types-"));
  try {
    const modDir = join(scratch, "mod");
    cpSync(builtModDir, modDir, { recursive: true });
    const res = spawnSync(appBin, ["check", modDir], { encoding: "utf8", timeout: 120_000 });
    const file = join(modDir, "gpui-kit.d.ts");
    if (!existsSync(file)) {
      throw new Error(
        `herdr-app check did not emit gpui-kit.d.ts (status ${res.status}): ${res.stdout}${res.stderr}`,
      );
    }
    return readFileSync(file, "utf8");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const appBin = findHerdrApp();
  if (!appBin) {
    console.error("sync-types: no herdr-app on PATH (or HERDR_APP)");
    process.exit(1);
  }
  const builtMod = join(appRoot, "dist/mods/nested-answer");
  if (!existsSync(builtMod)) {
    console.error(
      "sync-types: run `pnpm turbo run build --filter=@nickolaj-jepsen/herdr-ui` first",
    );
    process.exit(1);
  }
  const raw = captureRawHerdrTypes(appBin, builtMod);
  const extracted = extractHerdrTypes(raw);
  const out = join(appRoot, "src/types/herdr.d.ts");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, extracted);
  console.log(`wrote ${out} (${extracted.split("\n").length} lines)`);
}
