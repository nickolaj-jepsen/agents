/**
 * `node publish.ts --plan <plan.json> --built <folder> [--result <file>]`: appends one commit to the
 * `dist` branch with what the plan releases, and tags each released version on it.
 *
 * `dist` is what the marketplace, the skills CLI and a pi install read: `<name>/` per plugin (the
 * folder `nix build .#<name>` made, here `<built>/<name>`), `skills/<name>/` per skill (what git
 * tracks in the skill's folder, less its changelog), `roam/<name>/` per Pi Roam plugin (its source,
 * less its tests) with a `package.json` at the root that makes the branch their repository, each with the repo's `LICENSE` when it has no
 * licence of its own, `skills/.claude-plugin/plugin.json` (the
 * `skills` plugin Claude Code installs), `bundles/<name>/` per bundle (its skills, copied from
 * `skills/` as dist holds them once this run's skills are in, with a Claude plugin and a pi
 * package manifest) and `releases.json` (each unit's and bundle's version: the ledger the next
 * plan compares against). A bundle gets no tag and no GitHub Release: its version is made from
 * its skills', which have theirs.
 *
 * Only the planned folders change. A unit whose version did not move keeps the bytes it was
 * released with; a retired one is removed. The branch is created (an orphan) when it is missing and
 * only ever fast-forwarded, and the commit and its `<name>--v<version>` tags are pushed together or
 * not at all. A unit dist already holds at the planned version, or a later one, is skipped, so a
 * run that is repeated after a partial failure publishes nothing twice.
 *
 * The cutover (a dist with no `releases.json`) replaces the whole tree.
 *
 *   DIST_REMOTE   where to push (a URL or folder); default: this checkout's `origin`
 *   DIST_TOKEN    a token to push over https with (CI's GITHUB_TOKEN); default: none
 *   DIST_SOURCE   the commit of main it was built from; default: HEAD here
 *
 * `--result` writes `{ commit, tags, releases }`: `releases` are the GitHub Releases to make, one per
 * published unit with its tag, title, notes and prerelease flag, and none at the cutover.
 *
 * Runs on plain node: no imports beyond node and the files beside it that import nothing else.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  DIST_BRANCH,
  LEDGER_FILE,
  LICENSE_FILE,
  type Ledger,
  distFolder,
  filesUnder,
  hasLicense,
  readLedger,
  renderLedger,
  roamFiles,
  skillFiles,
  skillsVersion,
} from "./dist.ts";
import { git, rootOf } from "./git.ts";
import type { Plan, PlannedBundle, PlannedUnit } from "./plan.ts";
import { compareSemver } from "./version.ts";

export type GithubRelease = {
  tag: string;
  title: string;
  notes: string;
  prerelease: boolean;
};

export type PublishResult = {
  /** The dist commit, or undefined when dist already held everything. */
  commit?: string;
  tags: string[];
  releases: GithubRelease[];
};

export type PublishOptions = {
  /** The checkout of main: where the skills are read from. */
  root: string;
  /** The folder holding one `<name>/` build per planned plugin. */
  built: string;
  remote: string;
  /** The commit of main this was built from. */
  source: string;
  token?: string;
  /** `YYYY-MM-DD`; today when omitted. */
  date?: string;
};

/** The `skills` plugin's manifest on dist: its root is the folder of skill folders. */
const skillsManifest = (ledger: Ledger): string =>
  JSON.stringify(
    {
      name: "skills",
      version: skillsVersion(ledger),
      description: "Agent skills from nickolaj-jepsen/agents",
      author: { name: "Nickolaj Jepsen" },
      skills: "./",
    },
    null,
    2,
  ) + "\n";

/** A bundle's manifests: a Claude plugin and a pi package, each of the folder of skill folders. */
function bundleManifests(bundle: PlannedBundle): Record<string, string> {
  const json = (o: unknown) => JSON.stringify(o, null, 2) + "\n";
  return {
    ".claude-plugin/plugin.json": json({
      name: bundle.name,
      version: bundle.version,
      description: bundle.tagline,
      author: { name: "Nickolaj Jepsen" },
      skills: "./",
    }),
    "package.json": json({
      name: `@nickolaj-jepsen/bundle-${bundle.name}`,
      description: bundle.tagline,
      keywords: ["pi-package"],
      pi: { skills: ["./"] },
    }),
  };
}

/**
 * dist as a Pi Roam plugin repository: Roam installs a git source whole, so this lists where the
 * plugins are. Its plugins' own `package.json` files at the root's other folders are not Roam's.
 */
const roamManifest =
  JSON.stringify(
    {
      name: "agents-roam",
      private: true,
      type: "module",
      peerDependencies: { "@earendil-works/pi-roam": "*" },
      chord: { plugins: ["roam/*"] },
    },
    null,
    2,
  ) + "\n";

/**
 * Copies files as new ones that keep only their executable bit: a build comes out of the nix store
 * read-only, and the scratch clone is deleted afterwards.
 */
function copyFiles(from: string, to: string, files: string[]): void {
  for (const file of files) {
    const target = join(to, file);
    mkdirSync(dirname(target), { recursive: true });
    const executable = (statSync(join(from, file)).mode & 0o111) !== 0;
    writeFileSync(target, readFileSync(join(from, file)), { mode: executable ? 0o755 : 0o644 });
  }
}

/** git for the scratch clone: none of the machine's config or hooks, and CI's identity. */
function scratchEnv(token: string | undefined): NodeJS.ProcessEnv {
  const email = "41898282+github-actions[bot]@users.noreply.github.com";
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "github-actions[bot]",
    GIT_COMMITTER_NAME: "github-actions[bot]",
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_EMAIL: email,
  };
  if (token) {
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.https://github.com/.extraheader";
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
  }
  return env;
}

/** What the commit is called: the units by name while they fit on a line. */
function subject(plan: Plan, published: PlannedUnit[], bundles: PlannedBundle[]): string {
  if (plan.cutover) return `release: start gated releases with ${published.length} units`;
  const parts = [
    ...published.map((unit) => `${unit.name} ${unit.version}`),
    // A bundle that changed because one of its skills was released goes without saying.
    ...(published.length === 0 ? bundles.map((bundle) => `bundle ${bundle.name}`) : []),
    ...plan.retire.map((unit) => `retire ${unit.name}`),
  ];
  const text = `release: ${parts.join(", ")}`;
  return text.length <= 72 ? text : `release: ${parts.length} units`;
}

export function publish(plan: Plan, options: PublishOptions): PublishResult {
  if (plan.problems.length > 0)
    throw new Error(`the plan has problems:\n${plan.problems.map((p) => `  ${p}`).join("\n")}`);
  const built = resolve(options.built);
  const date = options.date ?? new Date().toISOString().slice(0, 10);
  const work = mkdtempSync(join(tmpdir(), "agents-publish-"));
  const env = scratchEnv(options.token);
  try {
    const run = (args: string[]) => git(work, args, env);
    run(["init", "--quiet"]);
    run(["config", "core.hooksPath", "/dev/null"]);
    run(["remote", "add", "origin", options.remote]);
    const exists = run(["ls-remote", "--heads", "origin", DIST_BRANCH]) !== "";
    if (exists) {
      run(["fetch", "--quiet", "--depth", "1", "origin", `refs/heads/${DIST_BRANCH}`]);
      run(["checkout", "--quiet", "-B", DIST_BRANCH, "FETCH_HEAD"]);
    } else {
      run(["checkout", "--quiet", "--orphan", DIST_BRANCH]);
    }

    const held = exists ? readLedger(work, "HEAD") : undefined;
    // A dist that gained its ledger since the plan was made is no cutover any more.
    const cutover = held === undefined;
    // The cutover replaces the whole tree, which only a plan of every unit may do: a plan made
    // against a ledger names the few units that moved, and would leave dist holding those alone.
    if (cutover && !plan.cutover)
      throw new Error(
        `${DIST_BRANCH} holds no ${LEDGER_FILE}, and the plan was made against one: plan again`,
      );
    const ledger: Ledger = { ...held };
    const remove = (path: string) => rmSync(join(work, path), { recursive: true, force: true });

    if (cutover) for (const entry of readdirSync(work)) if (entry !== ".git") remove(entry);

    // dist may have moved since the plan was made: a unit it holds at the planned version or a
    // later one is left as it is.
    const published = plan.publish.filter((unit) => {
      const now = ledger[unit.name];
      return !now || now.kind !== unit.kind || compareSemver(unit.version, now.version) > 0;
    });
    for (const unit of published) {
      const target = distFolder(unit);
      // A name that moved between plugin and skill leaves its old folder behind otherwise.
      const now = ledger[unit.name];
      if (now && now.kind !== unit.kind) remove(distFolder({ name: unit.name, kind: now.kind }));
      remove(target);
      const from =
        unit.kind === "plugin" ? join(built, unit.name) : join(options.root, unit.folder);
      if (unit.kind === "plugin" && !existsSync(from))
        throw new Error(`${unit.name}: no build at ${from}`);
      const files =
        unit.kind === "plugin"
          ? filesUnder(from)
          : (unit.kind === "roam" ? roamFiles : skillFiles)(options.root, unit.folder);
      copyFiles(from, join(work, target), files);
      // A unit is installed alone from here, so the repo's licence goes with one that has none.
      const licence = join(options.root, LICENSE_FILE);
      if (!hasLicense(files) && existsSync(licence))
        writeFileSync(join(work, target, LICENSE_FILE), readFileSync(licence));
      ledger[unit.name] = {
        kind: unit.kind,
        version: unit.version,
        source: options.source,
        date,
      };
    }
    for (const unit of plan.retire) {
      if (!ledger[unit.name]) continue;
      remove(distFolder(unit));
      delete ledger[unit.name];
    }

    // After the skills: a bundle holds its skills as dist does once they are in.
    const bundles = plan.bundles.filter((bundle) => {
      const now = ledger[bundle.name];
      return now?.kind !== "bundle" || now.version !== bundle.version;
    });
    for (const bundle of bundles) {
      const now = ledger[bundle.name];
      if (now && now.kind !== "bundle") remove(distFolder({ name: bundle.name, kind: now.kind }));
      const target = distFolder({ name: bundle.name, kind: "bundle" });
      remove(target);
      for (const skill of bundle.skills) {
        const from = join(work, distFolder({ name: skill, kind: "skill" }));
        if (ledger[skill]?.kind !== "skill" || !existsSync(from))
          throw new Error(`${bundle.name}: its skill ${skill} is not on ${DIST_BRANCH}`);
        copyFiles(from, join(work, target, skill), filesUnder(from));
      }
      for (const [file, text] of Object.entries(bundleManifests(bundle))) {
        mkdirSync(dirname(join(work, target, file)), { recursive: true });
        writeFileSync(join(work, target, file), text);
      }
      ledger[bundle.name] = {
        kind: "bundle",
        version: bundle.version,
        source: options.source,
        date,
      };
    }
    if (!Object.values(ledger).some((unit) => unit.kind === "bundle")) remove("bundles");

    const hasSkills = Object.values(ledger).some((unit) => unit.kind === "skill");
    if (hasSkills) {
      mkdirSync(join(work, "skills/.claude-plugin"), { recursive: true });
      writeFileSync(join(work, "skills/.claude-plugin/plugin.json"), skillsManifest(ledger));
    } else remove("skills");
    if (Object.values(ledger).some((unit) => unit.kind === "roam"))
      writeFileSync(join(work, "package.json"), roamManifest);
    else for (const path of ["package.json", "roam"]) remove(path);
    writeFileSync(join(work, LEDGER_FILE), renderLedger(ledger));

    run(["add", "-A"]);
    // A Release for each planned unit dist now holds at the planned version: the ones this run
    // published, and the ones an earlier run of the same plan did, whose Release it may not have
    // got to. A cutover plan names none, however often it is run.
    const releases: GithubRelease[] = plan.cutover
      ? []
      : plan.publish
          .filter((unit) => ledger[unit.name]?.version === unit.version)
          .map((unit) => ({
            tag: unit.tag,
            title: `${unit.name} ${unit.version}`,
            notes: unit.notes,
            prerelease: unit.prerelease,
          }));
    if (run(["status", "--porcelain"]) === "") return { tags: [], releases };

    run([
      "commit",
      "--quiet",
      "-m",
      subject({ ...plan, cutover }, published, bundles),
      "-m",
      `Built from ${options.source}.`,
    ]);
    const tags = published.map((unit) => unit.tag);
    for (const unit of published)
      run([
        "tag",
        "-a",
        unit.tag,
        "-m",
        `${unit.name} ${unit.version}`,
        "-m",
        `Built from ${options.source}.`,
      ]);
    run(["push", "--quiet", "--atomic", "origin", DIST_BRANCH, ...tags]);
    return { commit: run(["rev-parse", "HEAD"]), tags, releases };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function main(): void {
  const { values } = parseArgs({
    options: {
      plan: { type: "string" },
      built: { type: "string" },
      result: { type: "string" },
    },
  });
  const planFile = values.plan;
  const built = values.built;
  if (!planFile || !built) {
    console.error("usage: publish.ts --plan <plan.json> --built <folder> [--result <file>]");
    process.exit(1);
  }
  const root = rootOf();
  const plan = JSON.parse(readFileSync(planFile, "utf8")) as Plan;
  try {
    const result = publish(plan, {
      root,
      built,
      remote: process.env.DIST_REMOTE || git(root, ["remote", "get-url", "origin"]),
      source: process.env.DIST_SOURCE || git(root, ["rev-parse", "HEAD"]),
      ...(process.env.DIST_TOKEN ? { token: process.env.DIST_TOKEN } : {}),
    });
    if (values.result) writeFileSync(values.result, JSON.stringify(result, null, 2) + "\n");
    console.log(
      result.commit
        ? `publish: pushed ${result.commit.slice(0, 7)} to ${DIST_BRANCH} with ${result.tags.length} tags`
        : `publish: ${DIST_BRANCH} already holds this release`,
    );
  } catch (e) {
    console.error(`publish: ${(e as Error).message}`);
    process.exit(1);
  }
}

if (import.meta.main) main();
