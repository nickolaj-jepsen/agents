/**
 * What a UI artifact requires, against a machine the test answers for: no command is looked up and
 * no Herdr is asked, except in the one test of the real probe, which reads a temporary `PATH`.
 */
import { afterEach, test } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import {
  MANIFEST_FILE,
  type Probe,
  type UiRequires,
  machineProbe,
  olderThan,
  parseRequires,
  requirementProblems,
  unmet,
} from "./requires.ts";

const REQUIRES: UiRequires = {
  herdr: "0.1.20",
  mods: {
    "open-from": { programs: ["gh", "git", "wt"], mods: [] },
    sidebar: { programs: ["git"], mods: ["menu", "open-from"] },
    workqueue: { programs: ["gh", "wt"], mods: [] },
  },
  layouts: { nested: { mods: ["files", "sidebar", "workqueue"] } },
  shipped: ["files", "menu"],
};

const TARGET = "/config/herdr-app";

/** A machine with these commands and these files, and this Herdr. */
const probe = (programs: string[], files: string[], herdr?: string): Probe => ({
  has: (program) => programs.includes(program),
  exists: (path) => files.includes(path),
  herdrVersion: () => herdr,
});

const shippedFiles = ["files", "menu"].map((name) => join(TARGET, "mods", name, "mod.json"));

let temporary: string | undefined;
afterEach(() => {
  if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
  temporary = undefined;
});
const tmp = (): string => (temporary = fs.mkdtempSync(join(os.tmpdir(), "requires-")));

test("a machine with everything has nothing said about it", () => {
  assert.deepEqual(unmet(REQUIRES, TARGET, probe(["gh", "git", "wt"], shippedFiles, "0.1.20")), []);
});

test("a missing command is named once, with every mod that runs it", () => {
  assert.deepEqual(unmet(REQUIRES, TARGET, probe(["git"], shippedFiles, "0.2.0")), [
    "gh is not on PATH; open-from and workqueue run it",
    "wt is not on PATH; open-from and workqueue run it",
  ]);
  assert.deepEqual(unmet(REQUIRES, TARGET, probe(["gh", "wt"], shippedFiles)), [
    "git is not on PATH; open-from and sidebar run it",
  ]);
});

test("a mod of Herdr's own that is not deployed is named with what uses it", () => {
  const problems = unmet(REQUIRES, TARGET, probe(["gh", "git", "wt"], [shippedFiles[0]!]));
  assert.equal(problems.length, 1);
  assert.match(
    problems[0]!,
    /^Herdr's own mod menu is not in \/config\/herdr-app\/mods; sidebar uses it/,
  );
  const other = unmet(REQUIRES, TARGET, probe(["gh", "git", "wt"], [shippedFiles[1]!]));
  assert.deepEqual(other, [
    "Herdr's own mod files is not in /config/herdr-app/mods; the nested layout uses it",
  ]);
});

test("where Herdr has not started, its own mods are one line and not one each", () => {
  assert.deepEqual(unmet(REQUIRES, TARGET, probe(["gh", "git", "wt"], [])), [
    "none of Herdr's own mods (files and menu) are in /config/herdr-app/mods yet; " +
      "Herdr writes them there when it starts",
  ]);
});

test("an older Herdr is named, and one that cannot be asked is not", () => {
  const all = ["gh", "git", "wt"];
  assert.deepEqual(unmet(REQUIRES, TARGET, probe(all, shippedFiles, "0.1.19")), [
    "Herdr 0.1.19 is older than 0.1.20, the lowest version these mods are tested on",
  ]);
  assert.deepEqual(unmet(REQUIRES, TARGET, probe(all, shippedFiles, undefined)), []);
  assert.deepEqual(
    unmet({ ...REQUIRES, herdr: undefined }, TARGET, probe(all, shippedFiles, "0.0.1")),
    [],
  );
});

test("versions compare by their numbers, not as text", () => {
  assert.equal(olderThan("0.1.9", "0.1.20"), true);
  assert.equal(olderThan("0.1.20", "0.1.20"), false);
  assert.equal(olderThan("0.2", "0.1.20"), false);
  assert.equal(olderThan("1", "1.0.1"), true);
  assert.equal(olderThan("nightly", "0.1.20"), false);
});

test("a manifest of another shape is not read", () => {
  assert.equal(parseRequires(null), undefined);
  assert.equal(parseRequires({ mods: {}, layouts: {} }), undefined);
  assert.equal(
    parseRequires({ mods: { a: { programs: "git", mods: [] } }, layouts: {}, shipped: [] }),
    undefined,
  );
  assert.equal(parseRequires({ mods: {}, layouts: { n: {} }, shipped: [] }), undefined);
  assert.equal(parseRequires({ herdr: 1, mods: {}, layouts: {}, shipped: [] }), undefined);
  // What the build writes carries a version too, which this ignores.
  assert.deepEqual(parseRequires({ version: "0.1.0", ...REQUIRES }), REQUIRES);
});

test("an artifact with no manifest says nothing, and an unreadable one says so", () => {
  const source = tmp();
  const none = probe([], []);
  assert.deepEqual(requirementProblems(source, TARGET, none), []);
  fs.writeFileSync(join(source, MANIFEST_FILE), "{not json");
  const [unreadable, ...rest] = requirementProblems(source, TARGET, none);
  assert.match(unreadable!, /herdr-ui\.json is not a manifest this tool reads/);
  assert.deepEqual(rest, []);
  fs.writeFileSync(join(source, MANIFEST_FILE), JSON.stringify(REQUIRES));
  assert.equal(requirementProblems(source, TARGET, none).length, 4);
});

test("the machine's probe finds a command on PATH only when it can be run", () => {
  const dir = tmp();
  fs.writeFileSync(join(dir, "wt"), "#!/bin/sh\n", { mode: 0o755 });
  fs.writeFileSync(join(dir, "gh"), "not a program\n", { mode: 0o644 });
  fs.mkdirSync(join(dir, "git"));
  const machine = machineProbe({ PATH: `/nonexistent-dir${":"}${dir}` });
  assert.equal(machine.has("wt"), true);
  assert.equal(machine.has("gh"), false);
  assert.equal(machine.has("git"), false);
  assert.equal(machine.exists(join(dir, "wt")), true);
  // No herdr-app on this PATH: its version is unknown, which is not a problem to report.
  assert.equal(machine.herdrVersion(), undefined);
  fs.writeFileSync(join(dir, "herdr-app"), "#!/bin/sh\necho 'herdr-app 0.1.20'\n", { mode: 0o755 });
  assert.equal(machine.herdrVersion(), "0.1.20");
});
