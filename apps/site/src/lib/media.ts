/**
 * Where the recordings are, and where the site serves them. A package's media tasks write `media/`
 * in the package's own folder; a manifest lists a file by its repo path
 * (`plugins/answer/media/demo.mp4`), and the site serves it under `media/` at the package's folder
 * (`media/plugins/answer/demo.mp4`). Nothing here imports Astro: its config reads this too.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** The folders that hold a recording package each, and the catalogue, which is one itself. */
const PARENTS = ["plugins", "apps", "packages/ui/components"];
const PACKAGES = ["packages/ui/catalog"];

const escaped = (path: string) => path.replaceAll("/", "\\/");
/** A recording package's folder, as the start of a repo path. */
const PACKAGE = `((?:${PARENTS.map(escaped).join("|")})\\/[^/]+|${PACKAGES.map(escaped).join("|")})`;
const RECORDING = new RegExp(`^${PACKAGE}\\/media\\/(.+)$`);
const SERVED = new RegExp(`^media\\/${PACKAGE}\\/(.+)$`);

/** A recording's site path (`media/plugins/answer/demo.mp4`), or nothing for a repo path that is no recording. */
export function servedAt(repoPath: string): string | undefined {
  const m = RECORDING.exec(repoPath);
  return m ? `media/${m[1]}/${m[2]}` : undefined;
}

/** The repo path a site path under `media/` serves, or nothing when it names no package's recording. */
export function recordingAt(sitePath: string): string | undefined {
  const m = SERVED.exec(sitePath);
  return m ? `${m[1]}/media/${m[2]}` : undefined;
}

/** Every package's `media/` folder in the checkout `root`, with the site path it is served at. */
export function mediaFolders(root: string): { dir: string; served: string }[] {
  const packages = [
    ...PARENTS.flatMap((parent) =>
      existsSync(join(root, parent))
        ? readdirSync(join(root, parent), { withFileTypes: true })
            .filter((e) => e.isDirectory())
            .map((e) => `${parent}/${e.name}`)
        : [],
    ),
    ...PACKAGES,
  ];
  return packages
    .map((folder) => ({ dir: join(root, folder, "media"), served: `media/${folder}` }))
    .filter(({ dir }) => existsSync(dir));
}
