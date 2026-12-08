import { describe, expect, it } from "vitest";
import { planWindows } from "./plan.ts";

describe("the plan windows the row is shown", () => {
  it("hands on the five-hour and weekly windows as the host measured them", () => {
    expect(
      planWindows([
        { kind: "five_hour", percentUsed: 82.4, resetsAt: "2026-11-30T18:00:00Z" },
        { kind: "seven_day", percentUsed: 12, resetsAt: "2026-12-07T09:30:00Z" },
      ]),
    ).toEqual({
      fiveHour: { percent: 82.4, resetsAt: 1796061600 },
      sevenDay: { percent: 12, resetsAt: 1796635800 },
    });
  });

  it("keeps a measured zero, and leaves a window the host never sent absent", () => {
    expect(planWindows([{ kind: "five_hour", percentUsed: 0 }])).toEqual({
      fiveHour: { percent: 0 },
    });
    // The weekly window is absent here, and is not drawn as a zero of its own.
    expect(planWindows([{ kind: "five_hour", percentUsed: 0 }])?.sevenDay).toBeUndefined();
    expect(planWindows([])).toBeUndefined();
    expect(planWindows(undefined)).toBeUndefined();
  });

  it("drops a gateway's spend limit and any window it does not know", () => {
    expect(planWindows([{ kind: "spend_limit", percentUsed: 91 }])).toBeUndefined();
    expect(planWindows([{ kind: "seven_day_opus", percentUsed: 91 }])).toBeUndefined();
    // A spend limit beside a real window does not stand in for one.
    expect(planWindows([{ kind: "spend_limit", percentUsed: 91 }])).not.toEqual({
      fiveHour: { percent: 91 },
    });
  });

  it("keeps a window whose reset time the host could not spell", () => {
    expect(planWindows([{ kind: "five_hour", percentUsed: 40, resetsAt: "soon" }])).toEqual({
      fiveHour: { percent: 40 },
    });
  });

  it("refuses a share that is not a number a plan reports", () => {
    expect(planWindows([{ kind: "five_hour", percentUsed: Number.NaN }])).toBeUndefined();
    expect(planWindows([{ kind: "five_hour", percentUsed: -1 }])).toBeUndefined();
    // A host may report above 100 once a limit is exceeded, which is a reading, not a refusal.
    expect(planWindows([{ kind: "seven_day", percentUsed: 104 }])).toEqual({
      sevenDay: { percent: 104 },
    });
  });
});
