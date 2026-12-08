import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { desktopScenarios } from "@agents/drive/lib/desktop-scenario.ts";
import { picture } from "./picture.ts";

const FILE = "pictures/banner.png";

/** A picture in the run folder, read in Claude Desktop: the one scenario of the owner's look. */
export default desktopScenarios({
  plugin: "image-preview",
  harness: "desktop",
  scenarios: {
    read: {
      about:
        "a PNG the session has read, in Claude Desktop (--draft: a draft for a real model to read it)",
      setup: (ctx) => {
        const full = join(ctx.cwd, FILE);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(
          full,
          picture(480, 270, [
            [58, 169, 159],
            [67, 133, 190],
            [206, 93, 151],
          ]),
        );
      },
      start: {
        plugins: ["image-preview"],
        turns: [
          { toolCall: { name: "Read", arguments: { file_path: FILE } } },
          { text: "That is the banner: three bands of colour." },
        ],
      },
      prompt: `Read ${FILE} and tell me what it shows.`,
      draft: `Read ${FILE} with the Read tool and tell me what the picture shows.`,
    },
  },
});
