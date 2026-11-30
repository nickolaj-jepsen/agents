import { expect, test } from "vitest";
import { repoNames } from "../mods/nested-spaces/repo-names.js";

const NOW = 100 * 86400000;
const space = (id: string, name: string, named = false) => ({ id, name, named });
const repos =
  (map: Record<string, string | null | undefined>) =>
  (s: { id: string }): string | null | undefined =>
    map[s.id];

test("a worktree space is renamed to its repo and remembered", () => {
  const r = repoNames([space("a", "footer-claude-compat")], repos({ a: "agents" }), {}, NOW);
  expect(r.renames).toEqual([{ id: "a", name: "agents" }]);
  expect(r.given).toEqual({ a: { name: "agents", day: 100 } });
});

test("a space Herdr already calls by its repo is left unnamed", () => {
  const r = repoNames([space("a", "agents")], repos({ a: "agents" }), {}, NOW);
  expect(r).toEqual({ renames: [], given: {} });
});

test("a name someone gave stays", () => {
  const r = repoNames([space("a", "proofread", true)], repos({ a: "sjuskeri" }), {}, NOW);
  expect(r).toEqual({ renames: [], given: {} });
});

test("a given name follows the space to another repo", () => {
  const given = { a: { name: "agents", day: 99 } };
  const r = repoNames([space("a", "agents", true)], repos({ a: "nixos" }), given, NOW);
  expect(r.renames).toEqual([{ id: "a", name: "nixos" }]);
  expect(r.given).toEqual({ a: { name: "nixos", day: 100 } });
});

test("a given name goes back to Herdr's when the space leaves every repo", () => {
  const given = { a: { name: "agents", day: 99 } };
  const r = repoNames([space("a", "agents", true)], repos({ a: null }), given, NOW);
  expect(r).toEqual({ renames: [{ id: "a", name: "" }], given: {} });
});

test("a rename by someone else takes the space over", () => {
  const given = { a: { name: "agents", day: 99 } };
  const r = repoNames([space("a", "mine", true)], repos({ a: "nixos" }), given, NOW);
  expect(r).toEqual({ renames: [], given: {} });
});

test("an unknown repo changes nothing", () => {
  const given = { a: { name: "agents", day: 99 } };
  const r = repoNames(
    [space("a", "agents", true), space("b", "wt")],
    repos({ a: undefined, b: undefined }),
    given,
    NOW,
  );
  expect(r).toEqual({ renames: [], given: { a: { name: "agents", day: 100 } } });
});

test("an unlisted space keeps its entry for a while", () => {
  const given = { gone: { name: "agents", day: 80 }, old: { name: "nixos", day: 60 } };
  const r = repoNames([], repos({}), given, NOW);
  expect(r.given).toEqual({ gone: { name: "agents", day: 80 } });
});
