// The files a build copies from a package's folder beside its bundles: the README as it stands, and
// the changelog's released sections. A turbo `build` is keyed on neither (an edit to one changes no
// test or recording), so the copies in a `dist/` restored from the cache may be older than their
// sources: whatever compares a build to a release reads them here.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { publishedChangelog } from "./changelog.ts";

/** The paths a build gives them. */
export const DOC_FILES = ["README.md", "CHANGELOG.md"];

/** A package's shipped documents by their path in its build. Empty for a package that has none. */
export function shippedDocs(dir: string): Map<string, Buffer> {
  const docs = new Map<string, Buffer>();
  const readme = join(dir, "README.md");
  if (existsSync(readme)) docs.set("README.md", readFileSync(readme));
  // Without `[Unreleased]`: a line written there changes no build until a version releases it.
  const changelog = join(dir, "CHANGELOG.md");
  if (existsSync(changelog))
    docs.set("CHANGELOG.md", Buffer.from(publishedChangelog(readFileSync(changelog, "utf8"))));
  return docs;
}
