import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { scenarios } from "@agents/drive/lib/scenario.ts";
import { region } from "@agents/drive/lib/screen.ts";

import { picture } from "./picture.ts";
const png = picture(320, 80, [
  [255, 60, 60],
  [50, 210, 90],
  [60, 130, 255],
]);
export default scenarios({
  plugin: "image-preview",
  harness: "pi",
  start: {
    hermetic: true,
    plugins: ["image-preview"],
    turns: [{ text: "[Before](before.png), [After](after.png), [Animation](日本語.gif)" }],
    env: { PI_IMAGE_PROTOCOL: "kitty", PI_TUI_WRITE_LOG: "{run}/screen.ansi" },
  },
  scenarios: {
    gallery: {
      about: "A reply links two PNGs and a third original behind pi's expander",
      extreme: true,
      setup: ({ cwd }) => {
        for (const name of ["before.png", "after.png"]) writeFileSync(join(cwd, name), png);
      },
      steps: [
        { type: "Compare the images" },
        { press: "Enter" },
        { wait: "1 more" },
        {
          run: async ({ runDir }) => {
            const stream = await readFile(join(runDir, "screen.ansi"), "utf8");
            assert.ok(stream.includes(png.toString("base64")), "pi transmitted the fixture PNG");
            assert.match(stream, /\x1b\]8;;file:\/\/[^\x1b]*before\.png\x1b\\/);
          },
        },
      ],
      region: region.rows("1 more", "1 more"),
    },
    expanded: {
      about: "Expanding the gallery reveals the third file even without a drawable preview",
      from: "gallery",
      steps: [{ press: "Ctrl+o" }, { wait: "[image] 日本語.gif" }],
      region: region.rows("[image] 日本語.gif", "Open original"),
    },
  },
});
