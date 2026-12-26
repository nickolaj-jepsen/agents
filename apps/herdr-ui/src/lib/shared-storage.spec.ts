import { expect, test } from "vitest";
import {
  isArray,
  isObject,
  isObjectOfObjects,
  readStorage,
  writeStorage,
  type StorageLike,
} from "../shared/storage.ts";

function mem(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (Object.hasOwn(data, key) ? (data[key] ?? null) : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

test("readStorage returns parsed value when valid and fallback when absent, corrupt, or wrong shape", () => {
  const s = mem({
    list: '["a","b"]',
    obj: '{"a":1}',
    nested: '{"m":{"busy":false}}',
    badNested: '{"m":123}',
    corrupt: "{not json",
  });
  expect(readStorage(s, "list", [], isArray)).toEqual(["a", "b"]);
  expect(readStorage(s, "list", {}, isObject)).toEqual({});
  expect(readStorage(s, "obj", {}, isObject)).toEqual({ a: 1 });
  expect(readStorage(s, "nested", {}, isObjectOfObjects)).toEqual({ m: { busy: false } });
  expect(readStorage(s, "badNested", {}, isObjectOfObjects)).toEqual({});
  expect(readStorage(s, "corrupt", ["fallback"], isArray)).toEqual(["fallback"]);
  expect(readStorage(s, "missing", { x: 1 }, isObject)).toEqual({ x: 1 });
});

test("writeStorage serializes JSON round-tripping through readStorage", () => {
  const s = mem();
  writeStorage(s, "order.repos", ["r1", "r2"]);
  expect(readStorage(s, "order.repos", [], isArray)).toEqual(["r1", "r2"]);
});
