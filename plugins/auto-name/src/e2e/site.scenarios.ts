import type { Turn } from "@agents/testkit/harness.ts";
import type { Step } from "@agents/testkit/scenario.ts";
import { poster, site, slow } from "@agents/testkit/site.ts";

const PROMPT = "Why does the sync worker give up after a 429?";
const TITLE = "Fix sync worker 429 retries";

/** pi's replay gives the turns in order: the reply, then the one request for a name. */
const turns: Turn[] = [
  {
    text: "It reads `Retry-After` as milliseconds, so all five tries are over in a second. Reading it as seconds fixes the retry.",
  },
  { text: TITLE },
];
const start = { hermetic: true, plugins: ["auto-name"], turns };

/** pi's own footer shows the name once the session has one. */
const NAMED: Step = { wait: TITLE, timeout: 20_000 };
const REPLIED: Step = { wait: "fixes the retry", timeout: 20_000 };

export default site({
  plugin: "auto-name",
  demo: {
    caption:
      "The first reply names the session: the name shows in pi's footer, and in the list /resume opens.",
    harness: "pi",
    project: "sync-worker",
    start,
    steps: [
      { sleep: 600 },
      slow(PROMPT),
      { press: "Enter" },
      REPLIED,
      NAMED,
      { sleep: 3000 },
      slow("/resume"),
      { press: "Enter" },
      { wait: "Resume Session" },
      { sleep: 3000 },
      poster,
    ],
  },
  stills: {
    named: {
      caption: "The footer shows the name a moment after the first reply.",
      harness: "pi",
      project: "sync-worker",
      start,
      steps: [{ type: PROMPT }, { press: "Enter" }, REPLIED, NAMED],
    },
  },
});
