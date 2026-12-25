// @ts-check
import { cpSync, createReadStream, existsSync, rmSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, fontProviders } from "astro/config";
import { mediaFolders, recordingAt } from "./src/lib/media.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const base = "/agents";
const fonts = "./src/assets/fonts";
const serif = "./node_modules/@fontsource-variable/source-serif-4/files";

const types = /** @type {Record<string, string>} */ ({
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".webp": "image/webp",
  ".json": "application/json",
});

/**
 * Serves every package's recordings (its `media/` folder) under `<base>/media/`: copied into the
 * build, and read in place by the dev server (with byte ranges, which a video needs to seek).
 * `src/lib/media.ts` says which repo path a URL serves.
 * @returns {import('astro').AstroIntegration}
 */
function mediaDir() {
  return {
    name: "agents:media",
    hooks: {
      "astro:server:setup": ({ server }) => {
        server.middlewares.use((req, res, next) => {
          const url = decodeURIComponent((req.url ?? "").split("?")[0] ?? "");
          // Vite hands a middleware the URL with the base already taken off.
          const path = recordingAt(url.replace(`${base}/`, "/").slice(1));
          if (!path || path.split("/").includes("..")) return next();
          const file = normalize(join(repo, path));
          if (!existsSync(file) || !statSync(file).isFile()) return next();
          const size = statSync(file).size;
          const type = types[extname(file)] ?? "application/octet-stream";
          const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
          if (range) {
            const start = range[1] ? Number(range[1]) : 0;
            const end = range[2] ? Number(range[2]) : size - 1;
            res.writeHead(206, {
              "Content-Type": type,
              "Content-Range": `bytes ${start}-${end}/${size}`,
              "Content-Length": end - start + 1,
              "Accept-Ranges": "bytes",
            });
            createReadStream(file, { start, end }).pipe(res);
          } else {
            res.writeHead(200, {
              "Content-Type": type,
              "Content-Length": size,
              "Accept-Ranges": "bytes",
            });
            createReadStream(file).pipe(res);
          }
        });
      },
      "astro:build:done": ({ dir }) => {
        const out = fileURLToPath(new URL("media/", dir));
        rmSync(out, { recursive: true, force: true });
        for (const { dir: from, served } of mediaFolders(repo))
          cpSync(from, fileURLToPath(new URL(`${served}/`, dir)), {
            recursive: true,
            filter: (f) => !f.endsWith(".json"),
          });
      },
    },
  };
}

// https://docs.astro.build/en/reference/configuration-reference/
export default defineConfig({
  site: "https://nickolaj-jepsen.github.io",
  base,
  // Static HTML redirects need the GitHub Pages project prefix in their destination.
  redirects: {
    "/dev/layout/": `${base}/dev/development/#change-or-add-a-plugin`,
    "/dev/testing-plugins/": `${base}/dev/development/#try-the-answer-form`,
    // Renamed plugins. READMEs that are released, or on npm, link to the old pages.
    "/plugins/chrome/": `${base}/plugins/prompt-frame/`,
    "/plugins/claude-compat/": `${base}/plugins/claude-commands/`,
  },
  // GitHub Pages serves a folder's index.html at the folder's URL with its slash.
  trailingSlash: "always",
  build: { format: "directory" },
  devToolbar: { enabled: false },
  integrations: [mediaDir()],
  fonts: [
    {
      provider: fontProviders.local(),
      name: "Source Serif 4",
      cssVariable: "--serif",
      fallbacks: ["Georgia", "serif"],
      display: "optional",
      options: {
        variants: [
          {
            src: [`${serif}/source-serif-4-latin-opsz-normal.woff2`],
            weight: "200 900",
            style: "normal",
          },
          {
            src: [`${serif}/source-serif-4-latin-opsz-italic.woff2`],
            weight: "200 900",
            style: "italic",
          },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: "Hack",
      cssVariable: "--mono",
      fallbacks: ["ui-monospace", "DejaVu Sans Mono", "Menlo", "monospace"],
      display: "optional",
      options: {
        variants: [
          { src: [`${fonts}/hack-regular.woff2`], weight: "400", style: "normal" },
          { src: [`${fonts}/hack-bold.woff2`], weight: "700", style: "normal" },
        ],
      },
    },
  ],
});
