/**
 * A recording hands its session an ffmpeg wrapper without touching the parent process's PATH.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { ffmpegBin } from "./record.ts";
import { pathWith } from "./term.ts";

it("hands a recording session its own ffmpeg and leaves the parent's PATH alone", async () => {
  // tui-test encodes with the `ffmpeg` on the session's PATH, so a fallback is the session's
  // environment, not the process's: a picture taken or a gate run beside it keeps the PATH it
  // started with.
  const before = process.env.PATH;
  const present = ffmpegBin({ found: true, built: "/nix/store/ffmpeg" });
  expect(present).toBeUndefined();
  const fallback = ffmpegBin({ found: false, built: "/nix/store/ffmpeg" });
  // A wrapper that clears LD_LIBRARY_PATH, which a dev shell may point at another glibc.
  expect(fallback).toBeDefined();
  expect(readFileSync(join(fallback!, "ffmpeg"), "utf8")).toContain(
    "unset LD_LIBRARY_PATH\nexec /nix/store/ffmpeg/bin/ffmpeg",
  );
  expect(process.env.PATH).toBe(before);
  // The session's PATH puts it first and still finds the parent's commands.
  expect(pathWith(fallback)).toBe(`${fallback}:${before}`);
  expect(pathWith(undefined)).toBeUndefined();
});
