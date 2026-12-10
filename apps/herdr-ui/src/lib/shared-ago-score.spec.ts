import { expect, test } from "vitest";
import { ago } from "../shared/ago.js";
import { score } from "../shared/score.js";

// Each caller keeps what it showed before the copies became one file: new-space's recent
// folders, the sidebar's agent rows and the work queue's card ages say "ago" three ways.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const cases: [string, number][] = [
  ["0 s", 0],
  ["59 s", 59_000],
  ["61 s", 61_000],
  ["59 min", 59 * MIN],
  ["60 min", 60 * MIN],
  ["23 h", 23 * HOUR],
  ["24 h", 24 * HOUR],
  ["59 d", 59 * DAY],
  ["60 d", 60 * DAY],
  ["400 d", 400 * DAY],
];

test("ago: new-space's, with neither option", () => {
  expect(cases.map(([, ms]) => ago(ms))).toEqual([
    "1m",
    "1m",
    "1m",
    "59m",
    "1h",
    "23h",
    "1d",
    "59d",
    "60d",
    "400d",
  ]);
});

test("ago: the sidebar's, under a minute is now", () => {
  expect(cases.map(([, ms]) => ago(ms, { now: true }))).toEqual([
    "now",
    "now",
    "1m",
    "59m",
    "1h",
    "23h",
    "1d",
    "59d",
    "60d",
    "400d",
  ]);
});

test("ago: the work queue's, from 60 days in months", () => {
  expect(cases.map(([, ms]) => ago(ms, { months: true }))).toEqual([
    "1m",
    "1m",
    "1m",
    "59m",
    "1h",
    "23h",
    "1d",
    "59d",
    "2mo",
    "13mo",
  ]);
});

const dir = { branch: "feature/login", name: "app", hint: "worktree" };
// new-space ranks a folder by its name and its path; only the name leads.
const newSpace = (name: string, folder: string, f: string) => score([name, folder], f, 1);
// open-from ranks a row by branch, name and hint; any of them leads.
const openFrom = (item: typeof dir, f: string) =>
  score(
    [item.branch, item.name, item.hint].map((s) => s.toLowerCase()),
    f,
  );

test("score: new-space looks for a prefix and an in-order match in the name only", () => {
  expect(newSpace("app", "/home/me/dev/app", "app")).toBe(0);
  expect(newSpace("app", "/home/me/dev/app", "dev")).toBe(1); // a word of the folder
  expect(newSpace("app", "/home/me/dev/app", "/home")).toBe(2); // inside the folder
  expect(newSpace("app", "/home/me/dev/app", "hom")).toBe(1);
  expect(newSpace("app", "/work/stuff", "work")).toBe(1); // a prefix of the folder, not the name
  expect(newSpace("application", "/x", "apn")).toBe(3); // in order in the name
  expect(newSpace("zz", "/home/me/dev/app", "hmd")).toBeNull(); // in order in the folder only
  expect(newSpace("zz", "/y", "q")).toBeNull();
});

test("score: open-from looks at every field for prefix and in-order matches", () => {
  expect(openFrom(dir, "feature")).toBe(0);
  expect(openFrom(dir, "app")).toBe(0);
  expect(openFrom(dir, "work")).toBe(0); // a prefix of the hint
  expect(openFrom(dir, "login")).toBe(1); // a word start
  expect(openFrom(dir, "ogin")).toBe(2);
  expect(openFrom(dir, "wtr")).toBe(3); // in order in the hint only
  expect(openFrom(dir, "zzz")).toBeNull();
});

test("score: the same row ranks differently by field set", () => {
  expect(score(["app", "work/app"], "work", 1)).toBe(1);
  expect(score(["app", "work/app"], "work")).toBe(0);
});
