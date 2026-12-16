import { expect, test } from "vitest";
import {
  GROUPS,
  ownerOf,
  planFor,
  planTitle,
  plansOf,
  stepPlans as stepPlansRaw,
  stepsOf,
  waitingBadge,
} from "../mods/notes/lists/plans.pure.js";

// The Plans list over invented stores: a plan is a folder (or one file) under plans/, its steps come
// from the Items table of its PROGRESS.md and nothing is read out of prose. Fixtures are invented.

type Note = {
  id: string;
  file: string;
  name: string;
  path: string;
  at: number;
  type: string;
  kind: string;
};
// A step of the list's keys, read as a plain object.
const stepPlans = (...args: Parameters<typeof stepPlansRaw>): any => stepPlansRaw(...args);
const NOW = Date.UTC(2026, 11, 15, 12);

function store(files: Record<string, string>, { loaded = true } = {}) {
  const notes: Note[] = Object.keys(files).map((path, i) => ({
    id: `n${i}`,
    file: `/repo/.agents/store/${path}`,
    // A note's name is relative to its group (the top folder), as the catalogue gives it.
    name: path.split("/").slice(1).join("/"),
    path,
    at: NOW - i * 1000,
    type: path.startsWith("plans/") ? "plan" : "note",
    kind: "markdown",
  }));
  const text = (note: Note) => (loaded ? files[note.path] : undefined);
  return { snapshot: { groups: [{ label: "x", notes }] }, text, notes };
}

const table = (rows: string[], head = "| ID | Status | Commits | Findings |") =>
  ["## Items", "", head, head.replace(/[^|]/g, "-"), ...rows, "", "## Rulings", ""].join("\n");

const progress = (items: string, owner = "") =>
  `# Progress: x\n\n${items}\n${owner}\n## Surprises\n`;

const find = (files: Record<string, string>, slug: string, loaded = true) => {
  const s = store(files, { loaded });
  const all: any = plansOf(s.snapshot, s.text);
  const plan: any = all.plans.find((p: { slug: string }) => p.slug === slug);
  return { all, plan, s };
};

test("a table in the current format gives its steps, its progress, and the next step", () => {
  const { plan } = find(
    {
      "plans/alpha/HANDOFF.md":
        "# Alpha\n\n### 1 Build the thing (hard)\n\n### 2 Check the thing\n",
      "plans/alpha/PROGRESS.md": progress(
        table(["| 1 | done | `abc` | ok |", "| 2 | in flight | | |", "| 3 | todo | | |"]),
      ),
    },
    "alpha",
  );
  expect(plan.group).toBe("unfinished");
  expect([plan.done, plan.total]).toEqual([1, 3]);
  expect(plan.next).toMatchObject({ id: "2", title: "Check the thing", status: "in flight" });
  expect(plan.steps.map((s: { title: string }) => s.title)).toEqual([
    "Build the thing",
    "Check the thing",
    "Item 3",
  ]);
});

test("a table all green is finished, not 0 of N, and sits in Done", () => {
  const { plan } = find(
    {
      "plans/beta/HANDOFF.md": "# B\n",
      "plans/beta/PROGRESS.md": progress(
        table(["| 1 | green | | |", "| 2 | **Passed** | | |", "| 3 | integrated, see log | | |"]),
      ),
    },
    "beta",
  );
  expect(plan.group).toBe("done");
  expect([plan.done, plan.total]).toEqual([3, 3]);
  expect(plan.next).toBeNull();
});

test("a parked step means the plan waits on the owner, and its step comes first", () => {
  const { plan, all } = find(
    {
      "plans/gamma/PROGRESS.md": progress(
        table(["| 1 | todo | | |", "| 2 | Parked | | |", "| 3 | blocked | | |"]),
      ),
    },
    "gamma",
  );
  expect(plan.group).toBe("waiting");
  expect(plan.next.id).toBe("2");
  expect(all.waiting).toBe(1);
  const s = store({ "plans/gamma/PROGRESS.md": progress(table(["| 1 | parked | | |"])) });
  expect(waitingBadge(s.snapshot, s.text)).toBe(1);
});

test("a step blocked by another step of the plan does not wait on the owner", () => {
  const waiting = (status: string) =>
    stepsOf(progress(table([`| B1 | ${status} | | |`, "| A12 | todo | | |"])))[0]?.waiting;
  expect(waiting("blocked by A12")).toBe(false);
  expect(waiting("**blocked** on `A12` + landing")).toBe(false);
  expect(waiting("blocked")).toBe(true);
  expect(waiting("blocked by the vendor")).toBe(true);
  expect(waiting("parked: A12 is done, waits for the owner")).toBe(true);
});

test("an old plan with a list of questions and no parked step is not waiting", () => {
  const { plan } = find(
    {
      "plans/delta/HANDOFF.md": "# D\n",
      "plans/delta/PROGRESS.md": progress(
        table(["| 1 | done | | |", "| 2 | done | | |", "| 3 | todo | | |"]),
        "\n## Blocked on you\n\n- Which of the two? Options a or b.\n- Another one.\n",
      ),
    },
    "delta",
  );
  expect(plan.group).toBe("unfinished");
  expect(plan.owner).toMatchObject({ open: 0, notes: 2 });
  expect(plan.owner.questions).toEqual([]);
});

test("an unknown status word is shown as written and counted as unfinished", () => {
  const { plan } = find(
    {
      "plans/eps/PROGRESS.md": progress(
        table(["| 1 | done | | |", "| 2 | Shipped-ish (mostly) | | |"]),
      ),
    },
    "eps",
  );
  expect(plan.group).toBe("unfinished");
  expect(plan.done).toBe(1);
  expect(plan.next.status).toBe("Shipped-ish (mostly)");
});

test("the status column is found by its heading, else it is the second", () => {
  const { plan } = find(
    {
      "plans/zeta/PROGRESS.md": progress(
        table(
          ["| 1 | what | done | 1 |", "| 2 | more | todo | 2 |"],
          "| ID | Title | Status | N |",
        ),
      ),
      "plans/eta/PROGRESS.md": progress(
        table(["| 1 | done |", "| 2 | todo |"], "| Slice | Result |"),
      ),
    },
    "zeta",
  );
  expect(plan.steps.map((s: { status: string }) => s.status)).toEqual(["done", "todo"]);
  expect(plan.next.title).toBe("more");
  const eta = find(
    {
      "plans/eta/PROGRESS.md": progress(
        table(["| 1 | done |", "| 2 | todo |"], "| Slice | Result |"),
      ),
    },
    "eta",
  );
  expect(eta.plan.steps.map((s: { status: string }) => s.status)).toEqual(["done", "todo"]);
});

test("a first column headed Item or Step is the title, with an ID only where it starts with one", () => {
  const read = (head: string, rows: string[]) => {
    const { plan } = find({ "plans/t/PROGRESS.md": progress(table(rows, head)) }, "t");
    return plan.steps.map((s: any) => [s.id, s.title, s.status]);
  };
  expect(
    read("| Item | Status |", [
      "| Fix leak | parked |",
      "| A3 Fix leak | done |",
      "| 3. Paint | todo |",
      "| 3 retries of fetch | todo |",
    ]),
  ).toEqual([
    ["", "Fix leak", "parked"],
    ["A3", "Fix leak", "done"],
    ["3", "Paint", "todo"],
    ["", "3 retries of fetch", "todo"],
  ]);
  expect(read("| Step | Status | Notes |", ["| Fix leak | parked | x |"])).toEqual([
    ["", "Fix leak", "parked"],
  ]);
  // A State column is the status, and the title is never read as the status.
  expect(read("| ID | Title | State |", ["| 1 | foo | done |"])).toEqual([["1", "foo", "done"]]);
  expect(read("| ID | Title | Notes |", ["| 1 | foo | later |"])).toEqual([["1", "foo", "later"]]);
});

test("owner questions: only the current format counts, answered ones do not, unclear ones are not claimed", () => {
  const { plan } = find(
    {
      "plans/q/PROGRESS.md": progress(
        table(["| 1 | todo | | |"]),
        [
          "## For the owner",
          "",
          "- Q1 (2026-12-09) May it go? Options (a) yes (b) no.",
          "  Second line of Q1.",
          "- 2026-12-10 Q2 Keep it? **Answered by the owner: keep.**",
          "- Q3 Which way? Answer 2026-12-11: left.",
          "- Q4 The linter answers it later.",
          "- A note without an id.",
          "",
        ].join("\n"),
      ),
    },
    "q",
  );
  const byId: Record<string, any> = Object.fromEntries(
    plan.owner.questions.map((q: { id: string }) => [q.id, q]),
  );
  expect(Object.keys(byId)).toEqual(["Q1", "Q2", "Q3", "Q4"]);
  expect(byId.Q1.state).toBe("open");
  expect(byId.Q1.text).toContain("Second line of Q1.");
  expect(byId.Q2.state).toBe("answered");
  expect(byId.Q3.state).toBe("answered");
  expect(byId.Q4.state).toBe("unknown");
  expect(plan.owner.open).toBe(1);
  expect(plan.group).toBe("unfinished");
});

test("a question that merely mentions answering is not answered, one that says so of itself is", () => {
  const { plan } = find(
    {
      "plans/qa/PROGRESS.md": progress(
        table(["| 1 | todo | | |"]),
        [
          "## For the owner",
          "",
          "- Q10 Not answered yet",
          "- Q9 How should answered tickets be closed?",
          "- Q8 Answered, keep it.",
          "- Q7 (answered 2026-12-10: left)",
          "- Q6 Keep it? **Answered**, yes.",
          "- Q5 Which one? Answer: right.",
          "- Q4 (disk): answered by events for now.",
          "- Q3 (from the plan; **answered 2026-12-01 01:19: yes**, it runs): is it usable?",
          "- Q2 (open question from the plan), answered by item 1: yes.",
          "- Q1 When a customer writes back, how should",
          "  answered tickets be closed?",
          "- Q11 Left or right?",
          "  **Answered 2026-12-11:** left.",
          "",
        ].join("\n"),
      ),
    },
    "qa",
  );
  const states = plan.owner.questions.map((q: { id: string; state: string }) => [q.id, q.state]);
  expect(states).toEqual([
    ["Q10", "unknown"],
    ["Q9", "unknown"],
    ["Q8", "answered"],
    ["Q7", "answered"],
    ["Q6", "answered"],
    ["Q5", "answered"],
    ["Q4", "answered"],
    ["Q3", "answered"],
    ["Q2", "answered"],
    ["Q1", "unknown"],
    ["Q11", "answered"],
  ]);
});

test("without a table the plan shows its stage, from the files that are there", () => {
  const files = {
    "plans/a/HANDOFF.md": "# a",
    "plans/a/notes/x.md": "x",
    "plans/b/REQUIREMENTS.md": "# b",
    "plans/c/PLAN.md": "# c",
    "plans/d/notes/wiring.md": "# d",
    "plans/e.md": "# e",
    "plans/f/HANDOFF.md": "# f",
    "plans/f/PROGRESS.md": "# Progress: f\n\nNo table here.\n",
  };
  const { all } = find(files, "a");
  const stage = (slug: string) => all.plans.find((p: { slug: string }) => p.slug === slug);
  expect(stage("a").group).toBe("handoff");
  expect(stage("b").group).toBe("requirements");
  expect(stage("c").group).toBe("draft");
  expect(stage("d").group).toBe("research");
  expect(stage("e").group).toBe("draft");
  expect(stage("f").group).toBe("handoff");
  expect(stage("f").total).toBe(0);
  expect(all.groups.map((g: { id: string }) => g.id)).toEqual([
    "handoff",
    "requirements",
    "draft",
    "research",
  ]);
});

test("a plan under history/ or archive/ is Archive whatever its steps", () => {
  const { all } = find(
    {
      "plans/history/old/PROGRESS.md": progress(table(["| 1 | parked | | |"])),
      "plans/archive/older.md": "# older",
      "plans/live/HANDOFF.md": "# l",
    },
    "old",
  );
  const archived = all.plans.filter((p: { group: string }) => p.group === "archive");
  expect(archived.map((p: { slug: string }) => p.slug).sort()).toEqual(["old", "older"]);
  expect(all.waiting).toBe(0);
});

test("a plan whose PROGRESS.md has not arrived is placed by its files, and moves once", () => {
  const files = {
    "plans/p/HANDOFF.md": "# p",
    "plans/p/PROGRESS.md": progress(table(["| 1 | done | | |"])),
  };
  const before = find(files, "p", false).plan;
  const after = find(files, "p", true).plan;
  expect([before.group, before.loading]).toEqual(["handoff", true]);
  expect([after.group, after.loading]).toEqual(["done", false]);
});

test("every drawn string is cleaned", () => {
  const s = store({
    "plans/bad\u001b[2J/PROGRESS.md": progress(table(["| 1 | todo\u0007 | | |"])),
  });
  const row: any = plansOf(s.snapshot, s.text).plans[0];
  expect(row.title).not.toMatch(/\u001b/);
  expect(row.next.status).not.toMatch(/\u0007/);
});

test("the reader's status page holds the plan, with the question's file and id", () => {
  const files = {
    "plans/r/HANDOFF.md": "# R\n\n### 1 First\n",
    "plans/r/PROGRESS.md": progress(
      table(["| 1 | parked | | |", "| 2 | done | | |"]),
      "\n## For the owner\n\n- Q1 Shall we?\n",
    ),
  };
  const s = store(files);
  const note = s.notes.find((n) => n.path.endsWith("/PROGRESS.md")) as Note;
  const page: any = planFor(s.snapshot.groups, note, s.text);
  expect(
    page.steps.filter((x: { done: boolean }) => !x.done).map((x: { id: string }) => x.id),
  ).toEqual(["1"]);
  expect(page.owner.questions[0]).toMatchObject({ id: "Q1", file: note.file, state: "open" });
  expect(page.notes.map((n: { path: string }) => n.path).sort()).toEqual([
    "plans/r/HANDOFF.md",
    "plans/r/PROGRESS.md",
  ]);
  expect(ownerOf("## For the owner\n\n(nothing yet)\n").open).toBe(0);
});

test("the list's keys walk groups and rows, and folded groups hide theirs", () => {
  const files = {
    "plans/a/PROGRESS.md": progress(table(["| 1 | todo | | |"])),
    "plans/b/PROGRESS.md": progress(table(["| 1 | done | | |"])),
  };
  const s = store(files);
  const all = plansOf(s.snapshot, s.text);
  expect(GROUPS.map((g: { id: string }) => g.id)).toEqual([
    "waiting",
    "unfinished",
    "handoff",
    "requirements",
    "draft",
    "research",
    "done",
    "archive",
  ]);
  const down = stepPlans(all.groups, ["done"], null, "down");
  expect(down.cursor).toBe("group:unfinished");
  const next = stepPlans(all.groups, ["done"], "group:unfinished", "down");
  expect(next.cursor).toBe("plans/a");
  expect(stepPlans(all.groups, ["done"], "plans/a", "down").cursor).toBe("group:done");
  expect(stepPlans(all.groups, ["done"], "plans/a", "enter").open.slug).toBe("a");
  expect(stepPlans(all.groups, ["done"], "group:done", "enter").fold).toBe("done");
  expect(stepPlans(all.groups, [], "plans/a", "down").cursor).toBe("group:done");
  expect(stepPlans(all.groups, [], "group:done", "down").cursor).toBe("plans/b");
});

// A plan's title is its main note's heading without the words that only say what file it is.
test("a plan's title drops the words that only say which file it is, and never ends up empty", () => {
  const t = (heading: string, slug = "some-plan") => planTitle(heading, slug);
  expect(t("Harbour lights redesign: handoff")).toBe("Harbour lights redesign");
  expect(t("Sorting out the quay: improvement plan")).toBe("Sorting out the quay");
  expect(t("Handoff: Quay works")).toBe("Quay works");
  expect(t("Quay works (handoff)")).toBe("Quay works");
  expect(t("Quay works - requirements")).toBe("Quay works");
  // A word in a sentence stays: nothing sets it apart as a file's name.
  expect(t("Handoff follow-ups: handoff")).toBe("Handoff follow-ups");
  expect(t("Handoff follow-ups")).toBe("Handoff follow-ups");
  expect(t("Plan the harbour for winter")).toBe("Plan the harbour for winter");
  expect(t("Kit API stage 3: the remaining components, redesigned")).toBe(
    "Kit API stage 3: the remaining components, redesigned",
  );
  // Nothing left, or only a folder's name: the folder's name as words.
  expect(t("Handoff")).toBe("Some plan");
  expect(t("Progress: some-plan")).toBe("Some plan");
  expect(t("", "tide-tables_2026")).toBe("Tide tables 2026");
  expect(t("Plan: ")).toBe("Some plan");
});

test("a plan is titled by its handoff's heading, else its folder's name made readable", () => {
  const files = {
    "plans/alpha-beta/HANDOFF.md": "# Alpha and beta together: handoff\n",
    "plans/alpha-beta/PROGRESS.md": progress(table(["| 1 | done | | |"])),
    "plans/gamma-delta/PROGRESS.md": progress(table(["| 1 | todo | | |"])),
  };
  const s = store(files);
  const entryOf = (n: Note) => ({
    title: n.path.endsWith("PROGRESS.md")
      ? "Progress: gamma-delta"
      : ((files as Record<string, string>)[n.path]?.split("\n")[0]?.replace(/^# /, "") ?? n.path),
    pending: false,
  });
  const all: any = plansOf(s.snapshot, s.text, undefined, entryOf as never);
  const title = (slug: string) => all.plans.find((p: any) => p.slug === slug).title;
  expect(title("alpha-beta")).toBe("Alpha and beta together");
  expect(title("gamma-delta")).toBe("Gamma delta");
  // While nothing is read, the folder's name.
  const pending: any = plansOf(s.snapshot, s.text, undefined, ((n: Note) => ({
    title: n.path,
    pending: true,
  })) as never);
  expect(pending.plans.map((p: any) => p.title).sort()).toEqual(["Alpha beta", "Gamma delta"]);
});
