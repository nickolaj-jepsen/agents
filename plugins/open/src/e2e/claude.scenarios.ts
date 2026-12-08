import { region } from "@agents/drive/lib/screen.ts";
import { barOn, scenarios, slashCommand } from "@agents/drive/lib/scenario.ts";
import { checkout, LONG_BASE, start, withConfig, withCrowd } from "./fixture.ts";

const pane = region.any(region.sidebar, region.box());
const git = [slashCommand("git", "Open the git menu"), { press: "Enter" }];
const folder = [slashCommand("open", "Open the folder menu"), { press: "Enter" }];

export default scenarios({
  plugin: "open",
  harness: "claude",
  // Hermetic: its own config with this plugin alone, so nothing of the person's setup shows.
  start: { hermetic: true, plugins: ["open"], args: ["--model", "haiku"] },
  // Below 110 columns the pane is a box above the prompt, from 110 a column beside it.
  region: pane,
  scenarios: {
    git: {
      about: "/git on a pushed branch that has an open pull request",
      setup: checkout,
      start: start("pr"),
      steps: [...git, { wait: "Open pull request" }],
      extreme: true,
    },
    "git-new": {
      about: "/git on a pushed branch with no pull request yet: create is offered",
      setup: checkout,
      start: start("none"),
      steps: [...git, { wait: "Create pull request" }],
    },
    "git-long": {
      about: "/git where the pull request would go into a very long branch name",
      setup: (ctx) => checkout(ctx, "feature/retry-after", LONG_BASE),
      start: start("none"),
      steps: [...git, { wait: "Create pull request" }],
    },
    folder: {
      about: "/open: Code, the file manager and a terminal installed; Sublime Merge and Zed not",
      setup: checkout,
      start: start("pr"),
      steps: [...folder, { wait: "Open folder" }],
    },
    "folder-config": {
      about: "/open with an open.json: Neovim in a terminal first, the file manager hidden",
      setup: withConfig,
      start: start("pr"),
      steps: [...folder, { wait: "Neovim" }],
    },
    "folder-crowd": {
      about:
        "/open with more configured apps than a pane holds, long and wide labels, some missing",
      setup: withCrowd,
      start: start("pr"),
      steps: [...folder, { wait: "Open folder" }],
      extreme: true,
    },
    "git-move": {
      about: "/git: the focus bar is on the pull request, moves up a row, and is the only mark",
      test: "steps",
      setup: checkout,
      start: start("pr"),
      steps: [
        ...git,
        { wait: "Open pull request" },
        barOn(pane, "Open pull request"),
        { press: "Up" },
        barOn(pane, "Open branch"),
        { press: "Up" },
        barOn(pane, "Open repository"),
      ],
    },
    chord: {
      about: "ctrl+x g and ctrl+x o at the prompt open the menus /git and /open do",
      test: "steps",
      setup: checkout,
      start: start("pr"),
      steps: [
        // The plugin loads after the prompt shows: its command in the list says it has.
        { type: "/git" },
        { wait: "Open the git menu" },
        { press: "Ctrl+u" },
        { press: "Ctrl+x" },
        { press: "g" },
        { wait: "Open pull request" },
        { press: "Escape" },
        { wait: "Open pull request", gone: true },
        { press: "Ctrl+x" },
        { press: "o" },
        { wait: "Open folder" },
      ],
    },
  },
});
