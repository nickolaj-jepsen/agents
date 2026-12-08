#!/usr/bin/env node
// shellcheck at one named release, for `lint:sh`.
//
// The package fetches its binary on the first run and reads no release for that: whatever
// SHELLCHECKJS_RELEASE says, it asks GitHub's API for the latest one. A new upstream release then
// changes what the gate reports with no commit here (0.12.0 on Dec 3 2026 added SC2336 and
// SC2337), and the API refuses a runner's shared address once its rate is spent. Fetched by name
// here, neither happens; a binary of another release, left by an earlier run, is replaced.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildURL, download } from "shellcheck";

const RELEASE = "v0.12.0";

const bin = fileURLToPath(new URL("../bin/shellcheck", import.meta.resolve("shellcheck")));
const held = spawnSync(bin, ["--version"], { encoding: "utf8" }).stdout?.match(
  /^version: (\S+)$/m,
)?.[1];
if (`v${held}` !== RELEASE)
  await download({ destination: bin, url: await buildURL({ release: RELEASE }) });

process.exit(spawnSync(bin, process.argv.slice(2), { stdio: "inherit" }).status ?? 1);
