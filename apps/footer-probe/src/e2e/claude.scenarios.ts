import type { Region } from "@agents/drive/lib/screen.ts";
import { scenarios } from "@agents/drive/lib/scenario.ts";
import { checkout } from "./fixture.ts";

/**
 * The hint rows and the prompt above them, the rows the probe draws in: everything else on the
 * screen is the engine's, and at 70x24 the transcript above is empty.
 */
const footRows: Region = (grid) => ({
  x: 0,
  y: Math.max(0, grid.length - 4),
  w: grid[0]?.length ?? 0,
  h: 4,
});

/** The label's words: the checkout it is on. */
const LABEL = "probe-footer";

/** The whole screen, where the pane a press opened is the point. */
const whole: Region = (grid) => ({ x: 0, y: 0, w: grid[0]?.length ?? 0, h: grid.length });

export default scenarios({
  plugin: "footer-probe",
  harness: "claude",
  // Hermetic: its own config, the probe and the canonical `open` plugin, and no model turn.
  start: { hermetic: true, plugins: ["footer-probe", "open"], turns: [] },
  region: footRows,
  scenarios: {
    plain: {
      about: "the engine's own hint line, the probe turned off: the baseline the probe replaces",
      setup: checkout,
      start: { env: { FOOTER_PROBE: "off" } },
    },
    label: {
      about:
        "the status line's words under the engine's hint line: the model, and the checkout with its branch, as one control at the right edge",
      setup: checkout,
      steps: [{ wait: LABEL }],
      extreme: true,
    },
    draft: {
      extreme: true,
      about: "a draft in the prompt: the engine's hint gives way to it, the label stays",
      setup: checkout,
      steps: [{ wait: LABEL }, { type: "a draft" }],
    },
    clicked: {
      region: whole,
      extreme: true,
      about: "a click on the label opens the probe's menu in a pane, and the draft is kept",
      setup: checkout,
      steps: [{ wait: LABEL }, { type: "a draft" }, { click: LABEL }, { wait: "Folder menu" }],
    },
    closed: {
      region: whole,
      extreme: true,
      about: "the menu's Close row closes the pane and the label is there again",
      setup: checkout,
      steps: [
        { wait: LABEL },
        { click: LABEL },
        { wait: "Folder menu" },
        { click: "Close [c]" },
        { wait: "Folder menu", gone: true },
      ],
    },
    escapeClosed: {
      region: whole,
      about:
        "a click on the pane's body gives it the keyboard, and Escape then closes it; the draft stays",
      setup: checkout,
      steps: [
        { wait: LABEL },
        { type: "a draft" },
        { click: LABEL },
        { wait: "Folder menu" },
        { click: "Footer probe" },
        { press: "Escape" },
        { wait: "Folder menu", gone: true },
      ],
    },
    canonical: {
      region: whole,
      about: "the menu's first row runs /open: the engine's own folder menu takes the pane over",
      setup: checkout,
      steps: [
        { wait: LABEL },
        { click: LABEL },
        { wait: "Folder menu" },
        { click: "Folder menu [o]" },
        { wait: "Close ×" },
      ],
    },
    canonicalGit: {
      region: whole,
      about: "the menu's second row runs /git",
      setup: checkout,
      steps: [
        { wait: LABEL },
        { click: LABEL },
        { wait: "Folder menu" },
        { click: "Git menu [g]" },
        { wait: "Open repository" },
      ],
    },
    typed: {
      about: "typing after the label was drawn: the label keeps its place and the hint row redraws",
      setup: checkout,
      steps: [{ wait: LABEL }, { type: "some words" }, { type: " more" }],
    },
  },
});
