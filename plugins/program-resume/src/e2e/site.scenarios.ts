import { slashCommand } from "@agents/testkit/scenario.ts";
import { site } from "@agents/testkit/site.ts";

export default site({
  plugin: "program-resume",
  stills: {
    claude: {
      caption:
        "After the first message, /program-resume shows the command the terminal holds to bring the session back, with the flags it was started with.",
      project: "shop-api",
      // A short terminal: the exchange and status output are a few rows, and the rest would be empty.
      size: [120, 22],
      start: {
        hermetic: true,
        plugins: ["program-resume"],
        trusted: true,
        turns: [{ text: "Updated the retry helper to back off exponentially." }],
        env: {
          OSC7577_TOKEN: "dummy-token-replace-me",
          CLAUDE_PROGRAM_RESUME_ARGV: '["claude","--permission-mode","plan"]',
          TMUX: "",
          STY: "",
        },
      },
      steps: [
        { type: "Make the retry back off exponentially." },
        { press: "Enter" },
        { wait: /back off exponentially/, timeout: 60_000 },
        { sleep: 500 },
        slashCommand("program-resume", "Show the command"),
        { press: "Enter" },
        { wait: /The terminal was told/, timeout: 30_000 },
      ],
    },
  },
});
