/**
 * The two npm steps that ask for a person's second factor, each for as many plugins as you name:
 * `pnpm npm-first <plugin...>` and `pnpm npm-trust [<plugin...>]`. CI does the rest (npm.ts).
 *
 * `npm-first` publishes the first version of each package, which npm lets no CI do. It makes every
 * package from what `dist` holds before it publishes one, has npm take no token for them from then
 * on, waits until npm serves them, and marks each plugin: `"npm": true` in its package.json, and a
 * changelog line for those who have it from the `dist` clone. Run again after a failure, it
 * publishes only what npm lacks and finishes the rest. The commit is yours.
 *
 * `npm-trust` lets CI publish a package's versions after the first. npm drops a trust that has
 * published nothing within two days, so it belongs right before the push of a release; `pnpm
 * release` says when. Without names it takes every plugin that waits for one.
 *
 * Both hand the terminal to npm, which asks for the second factor there. Its page offers to skip
 * the question for five minutes: take that, and one approval does the whole list. `--dry-run` says
 * what would happen, needs no login and changes nothing.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { addNote } from "./changelog.ts";
import { npmInstall, npmName, SKILLS_REPO } from "./content.ts";
import { DIST_BRANCH, type Ledger } from "./dist.ts";
import { rootOf } from "./git.ts";
import {
  npmHas,
  type NpmPackage,
  npmPackage,
  npmPlugins,
  type Published,
  releasedFiles,
  served,
  stage,
} from "./npm.ts";
import { fetchState } from "./plan.ts";
import { readProducts } from "./products.ts";
import { findUnit } from "./units.ts";
import { compareSemver } from "./version.ts";

/** Below it a plugin is unfinished (version.ts), and what npm has cannot be taken back. */
const READY = "0.1.0";

/** What the steps need from outside: npm's public answers, and npm run in the person's terminal. */
export type Npm = {
  has: (name: string) => Promise<Published | undefined>;
  served: (name: string, version: string) => Promise<boolean>;
  /** Runs `npm <args>`, and says whether it succeeded. */
  run: (args: string[]) => boolean;
  pause: (ms: number) => Promise<unknown>;
  say: (line: string) => void;
};

/** npm asks for 2 seconds between calls when there are many. */
const BETWEEN = 2_000;
/** A new package has taken five minutes to be served. */
const SERVED = { every: 5_000, tries: 180 };

export type First = {
  plugin: string;
  pkg: NpmPackage;
  /** The package is on npm already: an earlier run published it, at this version or one before. */
  there: boolean;
};

const manifest = (root: string, plugin: string): { npm?: unknown } =>
  JSON.parse(readFileSync(join(root, `plugins/${plugin}/package.json`), "utf8"));

/** The first versions to publish, made from `dist` at `ref`. Throws with every reason one cannot be. */
export async function firstVersions(
  root: string,
  ref: string,
  ledger: Ledger,
  plugins: string[],
  has: Npm["has"],
): Promise<First[]> {
  const known = readProducts(root).plugins;
  const first: First[] = [];
  const problems: string[] = [];
  for (const plugin of new Set(plugins)) {
    try {
      const held = ledger[plugin];
      if (!known[plugin]) throw new Error(`${plugin}: no such plugin`);
      if (held?.kind !== "plugin") throw new Error(`${plugin}: not released yet`);
      if (manifest(root, plugin).npm === false)
        throw new Error(
          `${plugin}: \`"npm": false\` in its package.json; docs/releases.md says what it waits for`,
        );
      if (compareSemver(held.version, READY) < 0)
        throw new Error(`${plugin} ${held.version}: unfinished; npm is for ${READY} and up`);
      const pkg = npmPackage(plugin, releasedFiles(root, ref, plugin));
      first.push({ plugin, pkg, there: (await has(pkg.name)) !== undefined });
    } catch (e) {
      problems.push((e as Error).message);
    }
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return first;
}

/** Marks a plugin as being on npm, in its package.json and its changelog. Marks it once. */
export function mark(root: string, plugin: string): void {
  const file = join(root, `plugins/${plugin}/package.json`);
  if (manifest(root, plugin).npm !== true) {
    const text = readFileSync(file, "utf8");
    // Before `pi`, where the formatter keeps it.
    const next = text.replace(/^ {2}"pi": /m, `  "npm": true,\n$&`);
    if (JSON.parse(next).npm !== true)
      throw new Error(`${file}: found no \`pi\` to put \`"npm": true\` before`);
    writeFileSync(file, next);
  }
  const log = join(root, `plugins/${plugin}/CHANGELOG.md`);
  const changelog = readFileSync(log, "utf8");
  // A release made for npm says it already.
  if (changelog.includes(npmInstall(plugin))) return;
  const facts = readProducts(root).plugins[plugin];
  const pi = facts?.claude || facts?.agy ? "pi: on" : "On";
  writeFileSync(
    log,
    addNote(
      changelog,
      `${pi} npm: \`${npmInstall(plugin)}\`. If you installed it from \`~/.nickolaj-agents\` before, run \`pi remove ~/.nickolaj-agents/${plugin}\` first, or pi loads both.`,
    ),
  );
}

/** `npm.served`, for a while; a request that fails is asked again like one that finds nothing. */
async function waitServed({ pkg }: First, npm: Npm, tries: number): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (i > 0) await npm.pause(SERVED.every);
    if (await npm.served(pkg.name, pkg.version).catch(() => false)) return true;
  }
  return false;
}

/**
 * Publishes what npm lacks, from folders it writes in `out`, and marks what is on npm after it.
 * Every step can be taken twice, so a second run finishes what a first one left. Returns the
 * plugins it could not finish.
 */
export async function publishFirst(
  root: string,
  out: string,
  first: First[],
  npm: Npm,
): Promise<string[]> {
  // Every folder before the first publish: one that cannot be written then stops nothing halfway.
  const todo = first.filter((f) => !f.there).map((f) => ({ f, dir: join(out, stage(f.pkg, out)) }));
  const refused = new Set<First>();
  for (const { f, dir } of todo) {
    if (f !== todo[0]?.f) await npm.pause(BETWEEN);
    npm.say(`\n${f.pkg.name} ${f.pkg.version}`);
    if (!npm.run(["publish", dir])) refused.add(f);
  }

  // Before the wait, which can outlast the five minutes without a question. For those an earlier run
  // published too: it may have stopped before this. CI's trust is no token, so it keeps working.
  const open = first
    .filter((f) => !refused.has(f))
    .map((f) => ["access", "set", "mfa=publish", f.pkg.name]);
  while (open[0]) {
    await npm.pause(BETWEEN);
    if (!npm.run(open[0])) break;
    open.shift();
  }
  if (open.length > 0)
    npm.say(
      `\nTokens can still publish these. To turn that off:\n${open.map((args) => `  npm ${args.join(" ")}`).join("\n")}`,
    );

  const left: string[] = [];
  for (const f of first) {
    if (!f.there && !refused.has(f))
      npm.say(`waiting for npm to serve ${f.pkg.name} ${f.pkg.version}`);
    // npm also refuses a version that an earlier run published and that it did not serve until now.
    if (f.there || (await waitServed(f, npm, refused.has(f) ? 1 : SERVED.tries)))
      mark(root, f.plugin);
    else left.push(f.plugin);
  }
  return left;
}

/** Whether npm would refuse a version of a plugin from CI, because it never took one from there. */
export async function waitsForTrust(
  root: string,
  plugin: string,
  version: string,
  has: Npm["has"] = npmHas,
): Promise<boolean> {
  if (!npmPlugins(root).includes(plugin)) return false;
  const have = await has(npmName(plugin));
  return !!have && !have.byCi && !have.versions.has(version);
}

/** The plugins to trust CI for: those named, or each that waits for it. */
export async function toTrust(root: string, named: string[], has: Npm["has"]): Promise<string[]> {
  if (named.length === 0) {
    const waiting: string[] = [];
    for (const plugin of npmPlugins(root))
      if (await waitsForTrust(root, plugin, findUnit(root, plugin)!.version, has))
        waiting.push(plugin);
    return waiting;
  }
  const problems: string[] = [];
  for (const plugin of named) {
    const have = await has(npmName(plugin));
    if (!have) problems.push(`${plugin}: not on npm; \`pnpm npm-first ${plugin}\` comes first`);
    else if (have.byCi) problems.push(`${plugin}: CI has published it, so npm trusts it already`);
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return [...new Set(named)];
}

/** The workflow and the environment are ci.yml's own; npm checks both, and the repository. */
export const trustArgs = (plugin: string): string[] => [
  "trust",
  "github",
  npmName(plugin),
  "--repo",
  SKILLS_REPO,
  "--file",
  "ci.yml",
  "--env",
  "npm",
  "--allow-publish",
  "--yes",
];

/** Has npm trust CI for each plugin. Returns those it refused. */
export async function trust(plugins: string[], npm: Npm): Promise<string[]> {
  const refused: string[] = [];
  for (const plugin of plugins) {
    if (plugin !== plugins[0]) await npm.pause(BETWEEN);
    npm.say(`\n${npmName(plugin)}`);
    if (!npm.run(trustArgs(plugin))) refused.push(plugin);
  }
  return refused;
}

const real: Npm = {
  has: npmHas,
  served,
  run: (args) => spawnSync("npm", args, { stdio: "inherit" }).status === 0,
  pause: sleep,
  say: console.log,
};

function needLogin(): void {
  if (!process.stdin.isTTY)
    throw new Error(
      "npm asks the owner for a second factor here, so this needs their terminal; --dry-run does not",
    );
  if (spawnSync("npm", ["whoami"], { stdio: "ignore" }).status !== 0)
    throw new Error("not logged in to npm: run `npm login` first");
}

const SKIP =
  "On npm's page, choose to skip the question for five minutes: that covers the whole list.";

async function main(): Promise<void> {
  const [verb, ...rest] = process.argv.slice(2);
  const { values, positionals: plugins } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean", default: false },
      remote: { type: "string", default: "origin" },
    },
  });
  const root = rootOf();
  const dry = values["dry-run"];

  if (verb === "trust") {
    const list = await toTrust(root, plugins, npmHas);
    if (list.length === 0) return console.log("no release waits for a trust");
    if (dry) return console.log(list.map((p) => `npm ${trustArgs(p).join(" ")}`).join("\n"));
    needLogin();
    console.log(SKIP);
    const refused = await trust(list, real);
    if (refused.length > 0)
      throw new Error(
        `npm refused ${refused.join(", ")}. If it has a trust already, \`npm trust list <package>\` shows it: one that ran out is revoked first (\`npm trust revoke <package> --id <id>\`).`,
      );
    console.log(
      "\nPush the release within two days: npm drops a trust that has published nothing.",
    );
    return;
  }

  if (verb !== "first" || plugins.length === 0)
    throw new Error(
      "usage: pnpm npm-first <plugin...> [--dry-run], or pnpm npm-trust [<plugin...>] [--dry-run]",
    );
  const { ledger } = fetchState(root, values.remote);
  if (!ledger) throw new Error(`${DIST_BRANCH} holds no releases yet`);
  const first = await firstVersions(root, "FETCH_HEAD", ledger, plugins, npmHas);
  for (const { pkg, there } of first)
    console.log(`${pkg.name} ${pkg.version}${there ? " (on npm already)" : ""}`);
  if (dry) return;
  needLogin();
  console.log(SKIP);
  const left = await publishFirst(root, mkdtempSync(join(tmpdir(), "npm-first-")), first, real);
  if (left.length > 0)
    throw new Error(
      `not finished: ${left.join(", ")}. Run the same command again; npm can take minutes to serve what it was just given.`,
    );
  console.log(
    "\nAll on npm, and marked. Commit plugins/ and push it: the site then shows the npm install.",
  );
}

if (import.meta.main)
  await main().catch((e: unknown) => {
    for (const line of (e as Error).message.split("\n")) console.error(`npm: ${line}`);
    process.exit(1);
  });
