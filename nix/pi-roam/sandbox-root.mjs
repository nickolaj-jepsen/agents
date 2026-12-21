// Preloaded into the tests in a nix build. Roam reads a config file only when root or its own user
// owns every folder above it, and nix's sandbox shows `/`, which is root's, as an unmapped user's.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const { lstat } = fs.promises;
fs.promises.lstat = async (path, options) => {
  const stats = await lstat(path, options);
  if (path === "/") {
    const root = typeof stats.uid === "bigint" ? 0n : 0;
    stats.uid = root;
    stats.gid = root;
  }
  return stats;
};
syncBuiltinESMExports();
